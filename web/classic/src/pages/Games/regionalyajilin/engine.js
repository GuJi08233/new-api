/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export const SIZES = [5, 6, 7];
const matrix = (rows, cols) =>
  Array.from({ length: rows }, () => Array(cols).fill(0));
export const emptyEdges = (n) => ({
  shaded: matrix(n,n),
  hEdges: matrix(n, n - 1),
  vEdges: matrix(n - 1, n),
});
function validMatrix(values, rows, cols, max) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        value < 0 ||
        Object.is(value, -0) ||
        value > max
      )
        return false;
    }
  }
  return true;
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

function validMarks(n, edges, edgeMax) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.shaded, n, n, 1) &&
    validMatrix(edges?.hEdges, n, n - 1, edgeMax) &&
    validMatrix(edges?.vEdges, n - 1, n, edgeMax)
  );
}

export function validEdges(n, edges) {
  return validMarks(n, edges, 1);
}

// Crosses are pencil marks. Keep them in the draft, never in the answer.
export function draftAnswer({ shaded, hEdges, vEdges }) {
  const lines = (row) => row.map((mark) => (mark === 2 ? 0 : mark));
  return { shaded, hEdges: hEdges.map(lines), vEdges: vEdges.map(lines) };
}

function neighbors(v,n) {
  const result = [];
  if(v>=n) result.push(v-n);
  if(v%n) result.push(v-1);
  if(v%n<n-1) result.push(v+1);
  if(v<n*(n-1)) result.push(v+n);
  return result;
}

export function validPuzzle(p) {
  const n=p?.size, clues=p?.regionClues;
  if (!SIZES.includes(n) || !unsigned(p.level) || SIZES[p.level-1]!==n ||
    !Array.isArray(clues) || !clues.length || clues.length>n*n ||
    !validMatrix(p.regions,n,n,clues.length-1)) return false;
  const ids=p.regions.flat();
  const seen=new Set(), regions=new Set();
  for(let i=0;i<ids.length;i++){
    if(seen.has(i)) continue;
    const id=ids[i];
    if(regions.has(id)) return false;
    regions.add(id);
    const queue=[i];
    seen.add(i);
    for(const v of queue){
      for(const w of neighbors(v,n)){
        if(seen.has(w) || ids[w]!==id) continue;
        seen.add(w);
        queue.push(w);
      }
    }
    if(clues[id]!==-1 && !unsigned(clues[id],queue.length)) return false;
  }
  return regions.size===clues.length;
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 5
  );
}
export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}
const progressCounts = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'seconds_today',
];
const progressCoins = [
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'pending_reward',
];

function nonnegative(value) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validRewardView(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  if (
    rule === null ||
    typeof rule !== 'object' ||
    Array.isArray(rule) ||
    progress === null ||
    typeof progress !== 'object' ||
    Array.isArray(progress)
  )
    return false;
  return (
    nonnegative(data?.balance) &&
    unsigned(data.best_score, SIZES.length) &&
    unsigned(data.free_daily_limit) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        unsigned(tier?.score, SIZES.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (!index ||
          (tier.score > tiers[index - 1].score &&
            tier.coins >= tiers[index - 1].coins)),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length ===
      progressCounts.length + progressCoins.length &&
    progressCounts.every((key) => unsigned(progress[key])) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validRewardView(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'regionalyajilin' &&
    data.kind === 'skill' &&
    data.enabled === true &&
    typeof data.symbol === 'string' &&
    typeof data.game_day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.game_day) &&
    Number.isSafeInteger(data.server_time) &&
    Number.isSafeInteger(data.day_ends_at) &&
    data.day_ends_at > data.server_time &&
    typeof turnstile?.required === 'boolean' &&
    typeof turnstile.site_key === 'string' &&
    Object.keys(turnstile).length === 2 &&
    Array.isArray(data.levels) &&
    data.levels.length === SIZES.length &&
    SIZES.every((size, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === i + 1 &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.size) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

function graph(n, edges) {
  const adj = Array.from({ length: n * n }, () => []);
  let count = 0;
  const add = (a, b) => {
    adj[a].push(b);
    adj[b].push(a);
    count++;
  };
  edges.hEdges.forEach((row, r) =>
    row.forEach((v, c) => v && add(r * n + c, r * n + c + 1)),
  );
  edges.vEdges.forEach((row, r) =>
    row.forEach((v, c) => v && add(r * n + c, (r + 1) * n + c)),
  );
  // Track complete components separately. Two loose paths can still join.
  const seen = new Set();
  const cycle = new Set();
  let branch = false,
    open = !count,
    components = 0;
  for (let i = 0; i < adj.length; i++) {
    if (!adj[i].length || seen.has(i)) continue;
    components++;
    const queue = [i];
    seen.add(i);
    let complete = true;
    for (const cell of queue) {
      const degree = adj[cell].length;
      if (degree > 2) branch = true;
      if (degree === 1) open = true;
      if (degree !== 2) complete = false;
      for (const next of adj[cell]) {
        if (seen.has(next)) continue;
        queue.push(next);
        seen.add(next);
      }
    }
    if (complete) for (const cell of queue) cycle.add(cell);
  }
  const split = components > 1 && cycle.size > 0;
  const closed = count >= 4 && !branch && !open && components === 1;
  return { adj, cycle, closed, branch, open, split, count };
}
// A replay has no puzzle attached. Enforce all puzzle-independent
// constraints here. The server rechecks region counts against its round.
function inspectLoop(n, marks) {
  const loop=graph(n,marks);
  const {adj,cycle,closed,split}=loop;
  const shaded=marks.shaded.flat();
  const conflicts=new Set(),ends=new Set(),badEdges=new Set();
  let adjacent=false, touched=false, uncovered=false;
  for(let i=0;i<adj.length;i++){
    const degree=adj[i].length;
    if(shaded[i]){
      if(neighbors(i,n).some(w=>shaded[w])){
        adjacent=true;
        conflicts.add(i);
      }
      if(degree){
        touched=true;
        conflicts.add(i);
      }
    }else if(!degree){
      uncovered=true;
      if(cycle.size) conflicts.add(i);
    }
    if(degree===1) ends.add(i);
    if(degree>2 || (split && cycle.has(i))) conflicts.add(i);
    if(conflicts.has(i)) for(const w of adj[i]) badEdges.add(edgeKey(i,w));
  }
  return {...loop,conflicts,ends,badEdges,adjacent,touched,
    premature:closed && uncovered, complete:closed && !uncovered && !conflicts.size};
}

export function analyze(puzzle, marks) {
  const n=puzzle?.size;
  if(!validPuzzle(puzzle) || !validEdges(n,marks))
    return {solved:false,violated:true,conflicts:new Set(),ends:new Set(),badEdges:new Set(),status:[],total:0,satisfied:0};
  const loop=inspectLoop(n,marks);
  const shaded=marks.shaded.flat(), ids=puzzle.regions.flat();
  const counts=Array(puzzle.regionClues.length).fill(0);
  const available=counts.slice();
  ids.forEach((id,i)=>{
    if(shaded[i]) counts[id]++;
    else if(!loop.adj[i].length && !neighbors(i,n).some(w=>shaded[w])) available[id]++;
  });
  let total=0,satisfied=0,violated=false;
  const status=puzzle.regionClues.map((clue,id)=>{
    if(clue===-1) return 'hidden';
    total++;
    if(counts[id]===clue){
      satisfied++;
      return 'satisfied';
    }
    if(counts[id]>clue || counts[id]+available[id]<clue){
      violated=true;
      return 'violated';
    }
    return 'pending';
  });
  return {...loop,total,satisfied,status,violated,solved:loop.complete && satisfied===total};
}

export function edgeKey(a, b) {
  return Math.min(a, b) + '-' + Math.max(a, b);
}

// The server never sends a seed. This mirror is used by the parity fixtures.
function random(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
}
// Replace an edge by a two-cell detour, then flip corners to separate holes.
function growLoop(n,pick,used) {
  const first=pick(n-1)*n+pick(n-1);
  const path=[first,first+1,first+n+1,first+n];
  for(const v of path) used[v]=1;
  while(path.length<n*n-(n-2)){
    const m=path.length,offset=pick(m),side=1-2*pick(2);
    for(let k=0;k<2*m;k++){
      const i=(offset+(k>>1))%m,a=path[i],b=path[(i+1)%m];
      let delta=k%2?-side:side;
      if(Math.floor(a/n)===Math.floor(b/n)) delta*=n;
      else if(a%n+delta<0 || a%n+delta>=n) continue;
      const u=a+delta,v=b+delta;
      if(u<0 || u>=n*n || v<0 || v>=n*n || used[u] || used[v]) continue;
      path.splice(i+1,0,u,v);
      used[u]=used[v]=1;
      break;
    }
    if(path.length===m) break;
  }
  const m=path.length;
  if(n*n-m>Math.floor(n*n/4)) return null;
  for(let j=0;j<5*m;j++){
    const i=pick(m),v=path[i],across=path[(i+m-1)%m]+path[(i+1)%m]-v;
    if(!used[across] && neighbors(v,n).every(w=>used[w])){
      used[v]=0;
      used[across]=1;
      path[i]=across;
    }
  }
  if(used.some((taken,v)=>!taken && ((v>=n&&!used[v-n]) || (v%n&&!used[v-1])))) return null;
  return path;
}

function partition(n,level,used,pick){
  const k=Math.floor(n*n/4)+1;
  const queue=Array.from({length:n*n},(_,i)=>i),ids=Array(n*n).fill(-1);
  for(let i=0;i<k;i++){
    const j=i+pick(n*n-i);
    [queue[i],queue[j]]=[queue[j],queue[i]];
    ids[queue[i]]=i;
  }
  queue.length=k;
  for(const v of queue){
    for(const w of neighbors(v,n)){
      if(ids[w]>=0) continue;
      ids[w]=ids[v];
      queue.push(w);
    }
  }
  const regions=matrix(n,n),regionClues=Array(k).fill(0);
  ids.forEach((id,v)=>{
    regions[Math.floor(v/n)][v%n]=id;
    if(!used[v]) regionClues[id]++;
  });
  const zero=regionClues.indexOf(0),positive=regionClues.findIndex(x=>x>0);
  const optional=regionClues.map((_,id)=>id).filter(id=>id!==zero && id!==positive);
  for(let j=0;j<level;j++){
    const [id]=optional.splice(pick(optional.length),1);
    regionClues[id]=-1;
  }
  return {level,size:n,regions,regionClues};
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 3 ||
    !unsigned(seed, 2 ** 32 - 1)
  )
    return null;
  const n = SIZES[level - 1];
  const pick = random(seed);
  for(let attempt=0;attempt<=48;attempt++){
    const used=new Uint8Array(n*n);
    const path=growLoop(n,attempt===48?random([1,0,17][level-1]):pick,used);
    if(!path) continue;
    const solution=emptyEdges(n);
    used.forEach((taken,v)=>{
      if(!taken) solution.shaded[Math.floor(v/n)][v%n]=1;
    });
    path.forEach((v,i)=>{
      const w=path[(i+1)%path.length],u=Math.min(v,w);
      const axis=Math.abs(v-w)===1?'hEdges':'vEdges';
      solution[axis][Math.floor(u/n)][u%n]=1;
    });
    return {puzzle:partition(n,level,used,pick),solution};
  }
  return null;
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}

function validRecord(value, fields) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === fields
  );
}

export function validReplay(payload) {
  return validRecord(payload, 5) && validEdges(payload.size,payload) && inspectLoop(payload.size,payload).complete;
}

export function publicBoard({ level, size, regions, regionClues }) {
  return { level, size, regions, regionClues };
}

export function parseDraft(value) {
  if (!validRecord(value, 2)) return null;
  const { marks } = value;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 4 ||
    Object.keys(marks).length !== 4 ||
    !validMarks(board.size, marks, 2)
  )
    return null;
  return value;
}

// The server can reuse a session ID after a database switch.
export function restoreMarks(puzzle, saved) {
  if (
    !parseDraft({ session_id: puzzle.session_id, marks: saved }) ||
    JSON.stringify(publicBoard(saved.board)) !==
      JSON.stringify(publicBoard(puzzle))
  )
    return emptyEdges(puzzle.size);
  return {shaded:saved.shaded,hEdges:saved.hEdges,vEdges:saved.vEdges};
}

// On the doubled coordinate grid both even means a cell, otherwise
// the odd coordinate identifies the axis of the edge.
function markAxis(x,y){
  return y%2?'vEdges':x%2?'hEdges':'shaded';
}
export function markValue(marks,{x,y}){
  return marks[markAxis(x,y)][y>>1][x>>1];
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  const { type } = action;
  if (type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;

  if (type === 'reset')
    return {
      marks: emptyEdges(marks.hEdges.length),
      history: [...history.slice(-199), marks],
      future: [],
    };
  const { points, stroke, tool } = action;
  const current = markValue(marks, points[0]);
  const axis = markAxis(points[0].x, points[0].y);
  const value = tool ?? (axis === 'shaded' ? 1 - current : (current + 1) % 3);
  if (points.every((point) => markValue(marks, point) === value)) return state;
  const next = {
    shaded: marks.shaded.slice(),
    hEdges: marks.hEdges.slice(),
    vEdges: marks.vEdges.slice(),
  };
  for (const { x, y } of points) {
    const axis=markAxis(x,y);
    const row = y >> 1;
    if (next[axis][row] === marks[axis][row])
      next[axis][row] = marks[axis][row].slice();
    next[axis][row][x >> 1] = value;
  }
  return {
    marks: next,
    stroke,
    history:
      stroke && stroke === state.stroke
        ? history
        : [...history.slice(-199), marks],
    future: [],
  };
}
