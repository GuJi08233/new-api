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

import { lazy } from 'react';
import { BESPOKE_GAME_ICONS } from './common/GameIcons';

// 每个游戏的页面组件(按需加载)与在游戏中心里的图标。键与 constants/game.constants.js 的游戏标识一致，
// 页面目录名不一定等于标识(2048 放在 g2048 目录里，免得目录名以数字开头)。
export const GAME_PAGES = {
  tetris: lazy(() => import('./tetris')),
  2048: lazy(() => import('./g2048')),
  hex2048: lazy(() => import('./hex2048')),
  suika: lazy(() => import('./suika')),
  blockblast: lazy(() => import('./blockblast')),
  colorlines: lazy(() => import('./colorlines')),
  snake: lazy(() => import('./snake')),
  flappy: lazy(() => import('./flappy')),
  minesweeper: lazy(() => import('./minesweeper')),
  sudoku: lazy(() => import('./sudoku')),
  kenken: lazy(() => import('./kenken')),
  memory: lazy(() => import('./memory')),
  puzzle15: lazy(() => import('./puzzle15')),
  pairlink: lazy(() => import('./pairlink')),
  breakout: lazy(() => import('./breakout')),
  ballz: lazy(() => import('./ballz')),
  pegball: lazy(() => import('./pegball')),
  towerdefense: lazy(() => import('./towerdefense')),
  survivor: lazy(() => import('./survivor')),
  bubble: lazy(() => import('./bubble')),
  sokoban: lazy(() => import('./sokoban')),
  lightsout: lazy(() => import('./lightsout')),
  hanoi: lazy(() => import('./hanoi')),
  twentyfour: lazy(() => import('./twentyfour')),
  bulls: lazy(() => import('./bulls')),
  nonogram: lazy(() => import('./nonogram')),
  slitherlink: lazy(() => import('./slitherlink')),
  kakuro: lazy(() => import('./kakuro')),
  nurikabe: lazy(() => import('./nurikabe')),
  futoshiki: lazy(() => import('./futoshiki')),
  mosaic: lazy(() => import('./mosaic')),
  hitori: lazy(() => import('./hitori')),
  queens: lazy(() => import('./queens')),
  aquarium: lazy(() => import('./aquarium')),
  takuzu: lazy(() => import('./takuzu')),
  tents: lazy(() => import('./tents')),
  starbattle: lazy(() => import('./starbattle')),
  skyscrapers: lazy(() => import('./skyscrapers')),
  akari: lazy(() => import('./akari')),
  battleship: lazy(() => import('./battleship')),
  dominosa: lazy(() => import('./dominosa')),
  magnets: lazy(() => import('./magnets')),
  yajilin: lazy(() => import('./yajilin')),
  masyu: lazy(() => import('./masyu')),
  galaxies: lazy(() => import('./galaxies')),
  fillomino: lazy(() => import('./fillomino')),
  slant: lazy(() => import('./slant')),
  shikaku: lazy(() => import('./shikaku')),
  shakashaka: lazy(() => import('./shakashaka')),
  heyawake: lazy(() => import('./heyawake')),
  kurodoko: lazy(() => import('./kurodoko')),
  yinyang: lazy(() => import('./yinyang')),
  thermometers: lazy(() => import('./thermometers')),
  numberlink: lazy(() => import('./numberlink')),
  tapa: lazy(() => import('./tapa')),
  hidato: lazy(() => import('./hidato')),
  norinori: lazy(() => import('./norinori')),
  lits: lazy(() => import('./lits')),
  stitches: lazy(() => import('./stitches')),
  kakurasu: lazy(() => import('./kakurasu')),
  kropki: lazy(() => import('./kropki')),
  creek: lazy(() => import('./creek')),
  ripple: lazy(() => import('./ripple')),
  shingoki: lazy(() => import('./shingoki')),
  watersort: lazy(() => import('./watersort')),
  onestroke: lazy(() => import('./onestroke')),
  triplematch: lazy(() => import('./triplematch')),
  match3: lazy(() => import('./match3')),
  flood: lazy(() => import('./flood')),
  pipes: lazy(() => import('./pipes')),
  bridges: lazy(() => import('./bridges')),
  wordle: lazy(() => import('./wordle')),
  spellingbee: lazy(() => import('./spellingbee')),
  yahtzee: lazy(() => import('./yahtzee')),
  dino: lazy(() => import('./dino')),
  spire: lazy(() => import('./spire')),
  solitaire: lazy(() => import('./solitaire')),
  spider: lazy(() => import('./spider')),
  tripeaks: lazy(() => import('./tripeaks')),
  golf: lazy(() => import('./golf')),
  acesup: lazy(() => import('./acesup')),
  mahjong: lazy(() => import('./mahjong')),
  shisen: lazy(() => import('./shisen')),
  pegsolitaire: lazy(() => import('./pegsolitaire')),
  knightstour: lazy(() => import('./knightstour')),
  freecell: lazy(() => import('./freecell')),
  pyramid: lazy(() => import('./pyramid')),
  klotski: lazy(() => import('./klotski')),
  wendao: lazy(() => import('./wendao')),
  gomoku: lazy(() => import('./gomoku')),
  connect4: lazy(() => import('./connect4')),
  reversi: lazy(() => import('./reversi')),
  xiangqi: lazy(() => import('./xiangqi')),
  rps: lazy(() => import('./rps')),
  landlord: lazy(() => import('./landlord')),
  dots: lazy(() => import('./dots')),
  mancala: lazy(() => import('./mancala')),
  slots: lazy(() => import('./slots')),
  wheel: lazy(() => import('./wheel')),
  plinko: lazy(() => import('./plinko')),
  dice: lazy(() => import('./dice')),
  roulette: lazy(() => import('./roulette')),
  blackjack: lazy(() => import('./blackjack')),
  mines: lazy(() => import('./mines')),
  hilo: lazy(() => import('./hilo')),
  crash: lazy(() => import('./crash')),
  scratch: lazy(() => import('./scratch')),
  baccarat: lazy(() => import('./baccarat')),
  keno: lazy(() => import('./keno')),
  horserace: lazy(() => import('./horserace')),
  jackpot: lazy(() => import('./jackpot')),
};

export const GAME_ICONS = BESPOKE_GAME_ICONS;
