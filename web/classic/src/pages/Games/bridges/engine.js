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

// Each lane stops at the first island on a ray. Only its intervening water
// cells conflict with other lanes, so any number of lanes may meet on land.
function lanesFor({ size, islands }) {
  const grid = new Map();
  for (const [i, island] of islands.entries()) {
    const { x, y } = island ?? {};
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x >= size ||
      y < 0 ||
      y >= size ||
      grid.has(y * size + x)
    )
      return null;
    grid.set(y * size + x, i);
  }
  const lanes = [];
  for (const [start, from] of grid) {
    for (const step of [1, size]) {
      const cells = [];
      for (let cell = start + step; cell < size * size; cell += step) {
        if (step === 1 && cell % size === 0) break;
        if (grid.has(cell)) {
          lanes.push({ from, to: grid.get(cell), cells });
          break;
        }
        cells.push(cell);
      }
    }
  }
  return lanes;
}

class Network {
  constructor(islands) {
    this.groups = islands.map((_, i) => i);
    this.components = islands.length;
    this.occupied = new Set();
  }

  crosses(lane) {
    return lane.cells.some((cell) => this.occupied.has(cell));
  }

  connect({ from, to, cells }) {
    for (const cell of cells) this.occupied.add(cell);
    const a = this.groups[from];
    const b = this.groups[to];
    if (a === b) return;
    this.groups = this.groups.map((id) => (id === b ? a : id));
    this.components--;
  }
}

// Matches pkg/bridges. Seeds are for offline previews and shared fixtures.
// A live session only receives the server's public puzzle.
export function generate(difficulty, seed) {
  if (
    ![1, 2, 3].includes(difficulty) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  function pick(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  }
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [items[i], items[j]] = [items[j], items[i]];
    }
  }
  const size = 5 + 2 * difficulty;
  const sites = [];
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) sites.push(y * size + x);
  }
  shuffle(sites);
  for (let n = Math.floor((sites.length * 3) / 4); n <= sites.length; n++) {
    const islands = sites
      .slice(0, n)
      .sort((a, b) => a - b)
      .map((cell) => ({
        x: cell % size,
        y: Math.floor(cell / size),
        degree: 0,
      }));
    const puzzle = { size, islands };
    const lanes = lanesFor(puzzle);
    const network = new Network(islands);
    const bridges = [];
    shuffle(lanes);
    for (const lane of lanes) {
      const { from, to } = lane;
      if (network.groups[from] === network.groups[to] || network.crosses(lane))
        continue;
      network.connect(lane);
      const count = 1 + pick(2);
      islands[from].degree += count;
      islands[to].degree += count;
      bridges.push({ from, to, count });
      if (network.components === 1) return { puzzle, bridges };
    }
  }
  return null;
}

export function analyze(puzzle, bridges) {
  const { size, islands } = puzzle ?? {};
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    size > 11 ||
    !Array.isArray(islands) ||
    islands.length < 2 ||
    islands.length > size * size ||
    !Array.isArray(bridges) ||
    bridges.length > 2 * islands.length ||
    islands.some(
      (i) => !Number.isInteger(i?.degree) || i.degree < 1 || i.degree > 8,
    )
  )
    return null;
  const lanes = lanesFor(puzzle);
  if (!lanes) return null;
  const network = new Network(islands);
  const degrees = islands.map(() => 0);
  for (const bridge of bridges) {
    const { from, to, count } = bridge ?? {};
    const lane = lanes.find(
      (l) =>
        (l.from === from && l.to === to) || (l.from === to && l.to === from),
    );
    if (
      !lane ||
      lane.count ||
      (count !== 1 && count !== 2) ||
      network.crosses(lane)
    )
      return null;
    network.connect(lane);
    lane.count = count;
    degrees[from] += count;
    degrees[to] += count;
  }
  for (const lane of lanes) {
    lane.count ??= 0;
    lane.blocked = !lane.count && network.crosses(lane);
  }
  const satisfied = islands.filter(
    (island, i) => degrees[i] === island.degree,
  ).length;
  return {
    lanes,
    degrees,
    satisfied,
    components: network.components,
    solved: satisfied === islands.length && network.components === 1,
  };
}

export function verify(puzzle, bridges) {
  return analyze(puzzle, bridges)?.solved === true;
}

export function cycleBridge(bridges, lane) {
  if (!lane || lane.blocked) return bridges;
  const { from, to, count } = lane;
  const next = bridges.filter(
    (edge) =>
      !(edge.from === from && edge.to === to) &&
      !(edge.from === to && edge.to === from),
  );
  if (count < 2) next.push({ from, to, count: count + 1 });
  return next;
}
