// 상위 10명 기록. 이 브라우저의 localStorage에 저장한다.
const KEY = 'skyjeans.board.v1', MAX = 10;
let memory = []; // 저장소를 쓸 수 없는 환경(시크릿 모드 등)용

export const cleanName = s => Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, 8).join('');

export function topTen() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(a)) memory = a.filter(r => r && typeof r.n === 'string' && Number.isFinite(r.m));
  } catch { /* 저장소 없음 → 메모리 기록 사용 */ }
  return memory.slice().sort((a, b) => b.m - a.m).slice(0, MAX);
}
export function qualifies(m) {
  const t = topTen();
  return m > 0 && (t.length < MAX || m > t[MAX - 1].m);
}
// 등록된 순위(0부터)를 돌려준다. 순위 밖이면 -1
export function addScore(name, m) {
  const r = { n: cleanName(name), m };
  const list = [...topTen(), r].sort((a, b) => b.m - a.m).slice(0, MAX);
  memory = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 메모리에만 유지 */ }
  return list.indexOf(r);
}
