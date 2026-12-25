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
const LEVELS = {
  1: { key: 'pagoda', tiles: 48, layers: [24, 16, 8] },
  2: { key: 'pyramid', tiles: 72, layers: [32, 20, 12, 8] },
  3: { key: 'tortoise', tiles: 108, layers: [48, 28, 16, 12, 4] },
};

export const MAX_SHUFFLES = 2;
export const MAX_ACTIONS = 256;
export const MAX_ACTIONS_PER_SECOND = 8;

const initialDealState = (seed, difficulty) =>
  ((seed >>> 0) ^ ((0x9e3779b9 + difficulty * 0x85ebca6b) >>> 0)) >>> 0;

const nextRandom = (state) => (Math.imul(state, 1664525) + 1013904223) >>> 0;

const randomIndex = (state, length) => {
  state.value = nextRandom(state.value);
  return Math.floor((state.value * length) / 2 ** 32);
};

const abs = (n) => Math.abs(n);

export const canPair = (a, b) => {
  if (a === b) return true;
  const season = (kind) => kind >= 14 && kind <= 17;
  const flower = (kind) => kind >= 18 && kind <= 21;
  return (season(a) && season(b)) || (flower(a) && flower(b));
};

const covers = (higher, lower) =>
  higher.layer > lower.layer &&
  abs(higher.x - lower.x) < 2 &&
  abs(higher.y - lower.y) < 2;

const sideTouch = (a, b) =>
  a.layer === b.layer && abs(a.y - b.y) < 2 && abs(a.x - b.x) === 2;

// Row widths for each layer in pkg/mahjong, centered on a half-tile grid.
const layouts = {
  1: [
    [8, 8, 8],
    [5, 6, 5],
    [4, 4],
  ],
  2: [
    [8, 8, 8, 8],
    [6, 8, 6],
    [6, 6],
    [4, 4],
  ],
  3: [
    [6, 8, 10, 10, 8, 6],
    [6, 8, 8, 6],
    [5, 6, 5],
    [4, 4, 4],
    [2, 2],
  ],
};

// Only local seeded deals know the solution. Live games receive the public
// board and shuffle seed, never the state used to choose the pairs.
const deal = (difficulty, seed) => {
  const layout = layouts[difficulty];
  if (!layout) return null;
  const tiles = [];
  layout.forEach((rows, layer) => {
    rows.forEach((width, row) => {
      for (let col = 0; col < width; col++) {
        tiles.push({
          id: tiles.length + 1,
          layer,
          x: 2 * col + 1 - width,
          y: 2 * row + 1 - rows.length,
          removed: false,
        });
      }
    });
  });
  const state = { value: initialDealState(seed, difficulty) };
  const witness = [];
  while (witness.length < tiles.length / 2) {
    const free = layout.map(() => []);
    for (const tile of tiles) {
      if (isFree({ tiles }, tile.id)) free[tile.layer].push(tile.id);
    }
    // Taking pairs on one layer keeps the highest nonempty layer even.
    const layers = free.filter((ids) => ids.length >= 2);
    if (!layers.length) return null;
    const ids = layers[randomIndex(state, layers.length)];
    const i = randomIndex(state, ids.length);
    [ids[0], ids[i]] = [ids[i], ids[0]];
    const first = ids[0];
    const second = ids[1 + randomIndex(state, ids.length - 1)];
    tiles[first - 1].removed = tiles[second - 1].removed = true;
    witness.push({ type: 'match', first, second });
  }

  const kinds = witness.map((_, index) => Math.floor(index / 2));
  for (let i = witness.length - 1; i >= 0; i--) {
    const j = randomIndex(state, i + 1);
    const { first, second } = witness[i];
    for (const id of [first, second]) {
      tiles[id - 1].kind = kinds[j];
      tiles[id - 1].removed = false;
    }
    kinds[j] = kinds[i];
  }
  const shuffleState = tiles.reduce(
    (value, tile) => nextRandom(value ^ tile.kind),
    0,
  );
  return { tiles, witness, shuffleState };
};

const cloneTiles = (tiles) => tiles.map((tile) => ({ ...tile }));

export const isFree = (game, id) => {
  const tile = game.tiles.find((item) => item.id === id);
  if (!tile || tile.removed) return false;
  let left = false;
  let right = false;
  for (const other of game.tiles) {
    if (other.removed) continue;
    if (covers(other, tile)) return false;
    if (sideTouch(other, tile)) {
      if (other.x < tile.x) left = true;
      else right = true;
    }
  }
  return !left || !right;
};

export const freeTileIds = (game) =>
  game.tiles.filter((tile) => isFree(game, tile.id)).map((tile) => tile.id);

export const findPair = (game, id) => {
  const tile = game.tiles.find((item) => item.id === id);
  if (!tile || !isFree(game, id)) return null;
  return (
    game.tiles.find(
      (other) =>
        other.id !== id &&
        !other.removed &&
        canPair(tile.kind, other.kind) &&
        isFree(game, other.id),
    ) || null
  );
};

export const hint = (game) => {
  for (const action of game.witness || []) {
    if (
      isFree(game, action.first) &&
      isFree(game, action.second) &&
      canPair(
        game.tiles[action.first - 1].kind,
        game.tiles[action.second - 1].kind,
      )
    ) {
      return { first: action.first, second: action.second };
    }
  }
  for (const id of freeTileIds(game)) {
    const pair = findPair(game, id);
    if (pair) return { first: id, second: pair.id };
  }
  return null;
};

export const isWon = (game) => game.matches * 2 === game.tiles.length;
export const isDeadlocked = (game) => !isWon(game) && !hint(game);
export const isOver = (game) =>
  isWon(game) || game.actionCount >= MAX_ACTIONS || isDeadlocked(game);
export const remaining = (game) =>
  game.tiles.filter((tile) => !tile.removed).length;

const shuffleRemaining = (game) => {
  const tiles = game.tiles.filter((tile) => !tile.removed);
  const state = { value: game.shuffleState };
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = randomIndex(state, i + 1);
    [tiles[i].kind, tiles[j].kind] = [tiles[j].kind, tiles[i].kind];
  }
  game.shuffleState = state.value;
  if (!hint(game)) {
    const [first, second] = tiles.filter((tile) => isFree(game, tile.id));
    const source = tiles.find(
      (tile) => tile !== first && canPair(tile.kind, first.kind),
    );
    if (source) [second.kind, source.kind] = [source.kind, second.kind];
  }
  return game;
};

export const createGame = (data = {}) => {
  const difficulty = Number(data.difficulty ?? 1);
  const seed = Number(data.seed ?? data.game_seed ?? 0) >>> 0;
  const generated = data.tiles ? null : deal(difficulty, seed);
  const tiles = cloneTiles(data.tiles || generated?.tiles || []);
  const source = generated || {
    witness: [],
    shuffleState: Number(data.shuffle_seed ?? seed) >>> 0,
  };
  return {
    difficulty,
    tiles,
    score: Number(data.score || 0),
    combo: Number(data.combo || 0),
    matches: Number(data.matches || 0),
    shuffles: Number(data.shuffles || 0),
    actions: [],
    actionCount: Number(data.action_count || 0),
    history: [],
    witness: source.witness,
    shuffleState: Number(data.shuffle_seed ?? source.shuffleState) >>> 0,
  };
};

export const canUndo = (game) =>
  !isWon(game) && game.actionCount < MAX_ACTIONS && game.history.length > 0;
export const canShuffle = (game) =>
  game.actionCount < MAX_ACTIONS &&
  game.shuffles < MAX_SHUFFLES &&
  freeTileIds(game).length >= 2;

export const applyAction = (game, action) => {
  if (!action || game.actionCount >= MAX_ACTIONS || isWon(game)) return game;
  const type = action.type;
  const hasPair = action.first != null || action.second != null;
  const hasIds = action.tile_id != null || action.pair_id != null;
  const hasTiles = action.tiles != null;
  if (type === 'match') {
    if (Number(hasPair) + Number(hasIds) + Number(hasTiles) !== 1) return game;
    if (hasTiles && (!Array.isArray(action.tiles) || action.tiles.length !== 2))
      return game;
  } else {
    if (hasPair || hasIds || hasTiles) return game;
    if (
      type === 'undo' ? !canUndo(game) : type !== 'shuffle' || !canShuffle(game)
    )
      return game;
  }
  const next = {
    ...game,
    tiles: cloneTiles(game.tiles),
    actions: [...game.actions, action],
    actionCount: game.actionCount + 1,
    history: [...game.history],
  };
  if (type === 'match') {
    const first = action.first ?? action.tile_id ?? action.tiles?.[0];
    const second = action.second ?? action.pair_id ?? action.tiles?.[1];
    const a = next.tiles.find((tile) => tile.id === first);
    const b = next.tiles.find((tile) => tile.id === second);
    if (
      !a ||
      !b ||
      a.id === b.id ||
      !isFree(next, first) ||
      !isFree(next, second) ||
      !canPair(a.kind, b.kind)
    )
      return game;
    a.removed = true;
    b.removed = true;
    next.matches += 1;
    next.combo += 1;
    next.score += 100 * next.combo;
    next.history.push({ first, second, score: next.score, combo: next.combo });
    return next;
  }
  if (type === 'undo') {
    const last = next.history.pop();
    next.tiles.find((tile) => tile.id === last.first).removed = false;
    next.tiles.find((tile) => tile.id === last.second).removed = false;
    next.matches -= 1;
    const previous = next.history[next.history.length - 1];
    next.score = previous?.score || 0;
    next.combo = previous?.combo || 0;
    return next;
  }
  next.shuffles += 1;
  return shuffleRemaining(next);
};

export const getLevels = () => Object.values(LEVELS);
export { LEVELS };
