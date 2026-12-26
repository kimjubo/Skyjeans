// 상위 10명 리더보드. config.js에 프로젝트 ID가 있으면 Firestore, 없으면 localStorage를 쓴다.
import { projectId, endpoint } from './config.js';

const KEY = 'skyjeans.board.v1', BEST = 'skyjeans.best.v1', MAX = 10;
const DB = `projects/${projectId}/databases/(default)/documents`;
export const online = !!projectId;

export const cleanName = s => Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, 8).join('');
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

let list = null; // 마지막으로 받아온 순위. null이면 아직 모름
export const topTen = () => list;
export const qualifies = m => m > 0 && (!list || list.length < MAX || m > list[MAX - 1].m);

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장소를 쓸 수 없는 환경 */ } };
export const myBest = () => Number(read(BEST)) || 0;
export const setMyBest = m => { if (m > myBest()) write(BEST, m); };

async function post(method, body) {
  const r = await fetch(`${endpoint}/${DB}:${method}`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  // 응답을 못 받아 같은 id로 다시 보낸 경우(409)는 이미 저장된 것이다
  if (!r.ok && !(method === 'commit' && r.status === 409)) throw new Error(`leaderboard ${method} ${r.status}`);
  return r.json();
}

export async function refresh() {
  if (!online) {
    const a = read(KEY);
    if (Array.isArray(a)) list = a.filter(r => r && typeof r.n === 'string' && Number.isFinite(r.m));
    return list ??= [];
  }
  const rows = await post('runQuery', { structuredQuery: {
    from: [{ collectionId: 'scores' }], orderBy: [{ field: { fieldPath: 'm' }, direction: 'DESCENDING' }], limit: MAX
  } });
  return list = rows.filter(r => r.document).map(({ document: d }) => ({
    id: d.name.split('/').pop(), n: cleanName(d.fields.n.stringValue), m: Number(d.fields.m.integerValue)
  }));
}

export async function addScore(id, name, m) {
  const n = cleanName(name);
  if (!online) {
    await refresh();
    list = [...list, { id, n, m }].sort((a, b) => b.m - a.m).slice(0, MAX);
    write(KEY, list);
    return;
  }
  await post('commit', { writes: [{
    update: { name: `${DB}/scores/${id}`, fields: { n: { stringValue: n }, m: { integerValue: String(m) } } },
    updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: { exists: false }
  }] });
}
