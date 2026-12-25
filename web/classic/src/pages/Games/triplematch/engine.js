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

// IDs follow the immutable deal order. Compute all higher-layer intersections
// once so an undo immediately restores the same occlusion graph.
export const CAPACITY = 7;

export function createGame({ tiles, shuffle_seed }) {
  return {
    tiles: tiles.map((tile) => ({
      ...tile,
      zone: 'board',
      above: tiles
        .filter(
          (other) =>
            other.layer > tile.layer &&
            Math.abs(other.x - tile.x) < 2 &&
            Math.abs(other.y - tile.y) < 2,
        )
        .map((other) => other.id),
    })),
    shuffleSeed: shuffle_seed,
    tray: [],
    stash: [],
    used: { undo: false, stash: false, shuffle: false },
    score: 0,
    combo: 0,
    picks: 0,
    lastMatch: 0,
    remaining: tiles.length,
    actions: [],
  };
}

export function isCovered(game, tile) {
  return tile.above.some((id) => game.tiles[id - 1].zone === 'board');
}

export function isOver(game) {
  return game.remaining === 0 || game.tray.length === CAPACITY;
}

export function canUse(game, tool) {
  if (isOver(game) || game.used[tool]) return false;
  switch (tool) {
    case 'undo':
      return game.tray.length > 0;
    case 'stash':
      return game.tray.length >= 3;
    case 'shuffle':
      return game.remaining - game.tray.length - game.stash.length >= 2;
    default:
      return false;
  }
}

// Mirror pkg/triplematch. Return the same state for rejected input so it
// never enters the final replay or triggers an animation.
export function applyAction(game, action) {
  if (!action || isOver(game)) return game;
  const { type, tile_id: id } = action;
  const tiles = game.tiles.slice();
  const tray = game.tray.slice();
  const stash = game.stash.slice();
  const next = { ...game, tiles, tray, stash };
  if (type === 'pick') {
    if (!Number.isInteger(id)) return game;
    const tile = tiles[id - 1];
    if (!tile || tile.id !== id) return game;
    if (tile.zone === 'stash') {
      stash.splice(stash.indexOf(id), 1);
    } else if (tile.zone !== 'board' || isCovered(game, tile)) {
      return game;
    }
    next.picks++;
    tiles[id - 1] = { ...tile, zone: 'tray', pickedAt: next.picks };
    const first = tray.findIndex(
      (other) => tiles[other - 1].kind === tile.kind,
    );
    if (first < 0) {
      tray.push(id);
    } else if (
      first + 1 < tray.length &&
      tiles[tray[first + 1] - 1].kind === tile.kind
    ) {
      const match = [...tray.splice(first, 2), id];
      match.forEach((key, i) => {
        tiles[key - 1] = {
          ...tiles[key - 1],
          zone: 'cleared',
          slot: first + i,
        };
      });
      next.combo++;
      next.score += next.combo * 100;
      next.remaining -= 3;
      next.lastMatch = next.picks;
    } else {
      tray.splice(first + 1, 0, id);
    }
    if (next.picks - next.lastMatch >= 3) next.combo = 0;
  } else {
    if (!canUse(game, type) || id != null) return game;
    next.used = { ...game.used, [type]: true };
    if (type === 'undo') {
      const latest = tray.reduce((a, b) =>
        tiles[a - 1].pickedAt > tiles[b - 1].pickedAt ? a : b,
      );
      tray.splice(tray.indexOf(latest), 1);
      const tile = tiles[latest - 1];
      tiles[latest - 1] = {
        ...tile,
        zone: tile.stashOrder ? 'stash' : 'board',
      };
      if (tile.stashOrder) {
        stash.push(latest);
        stash.sort((a, b) => tiles[a - 1].stashOrder - tiles[b - 1].stashOrder);
      }
    } else if (type === 'stash') {
      stash.push(...tray.splice(0, 3));
      stash.forEach((key, i) => {
        tiles[key - 1] = {
          ...tiles[key - 1],
          zone: 'stash',
          stashOrder: i + 1,
        };
      });
    } else {
      // Fisher-Yates over board faces only, using the same unsigned LCG.
      const board = tiles.filter((tile) => tile.zone === 'board');
      const kinds = board.map((tile) => tile.kind);
      let state = game.shuffleSeed;
      for (let i = kinds.length - 1; i > 0; i--) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const j = Math.floor((state * (i + 1)) / 2 ** 32);
        [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
      }
      board.forEach((tile, i) => {
        tiles[tile.id - 1] = { ...tile, kind: kinds[i] };
      });
    }
  }
  next.actions = [...game.actions, action];
  return next;
}
