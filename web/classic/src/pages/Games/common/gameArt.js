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

// 游戏中心统一静态插画与素材路径注册表（全部预压缩为轻量 WebP，放在 public/games/art/）。
const ART_BASE = '/games/art';

export const HUB_ART = {
  heroBanner: `${ART_BASE}/hub/hero-banner.webp`,
  wendaoSpotlight: `${ART_BASE}/hub/wendao-spotlight.webp`,
  trophyBadge: `${ART_BASE}/hub/trophy-badge.webp`,
  cardBack: `${ART_BASE}/hub/card-back.webp`,
  tableFelt: `${ART_BASE}/hub/table-felt.webp`,
};

export const SECTION_BANNERS = {
  arcade: `${ART_BASE}/sections/arcade.webp`,
  adventure: HUB_ART.wendaoSpotlight,
  puzzles: `${ART_BASE}/sections/puzzles.webp`,
  board: `${ART_BASE}/sections/board.webp`,
  cards: `${ART_BASE}/sections/cards.webp`,
  chance: `${ART_BASE}/sections/chance.webp`,
  jackpot: `${ART_BASE}/sections/jackpot.webp`,
};

export const WENDAO_ART = {
  scenes: [
    `${ART_BASE}/wendao/scenes/ch1.webp`,
    `${ART_BASE}/wendao/scenes/ch2.webp`,
    `${ART_BASE}/wendao/scenes/ch3.webp`,
    `${ART_BASE}/wendao/scenes/ch4.webp`,
    `${ART_BASE}/wendao/scenes/ch5.webp`,
  ],
  cave: `${ART_BASE}/wendao/cave-sanctuary.webp`,
  portraits: {
    hero_warrior: `${ART_BASE}/wendao/portraits/hero_warrior.webp`,
    hero_mage: `${ART_BASE}/wendao/portraits/hero_mage.webp`,
    hero_ranger: `${ART_BASE}/wendao/portraits/hero_ranger.webp`,
    master: `${ART_BASE}/wendao/portraits/master.webp`,
    master_soul: `${ART_BASE}/wendao/portraits/master.webp`,
    qinghe: `${ART_BASE}/wendao/portraits/qinghe.webp`,
    linmu: `${ART_BASE}/wendao/portraits/linmu.webp`,
    laohan: `${ART_BASE}/wendao/portraits/laohan.webp`,
    taixu: `${ART_BASE}/wendao/portraits/taixu.webp`,
    taixu_fallen: `${ART_BASE}/wendao/portraits/taixu.webp`,
    chiyan: `${ART_BASE}/wendao/enemies/chiyan.webp`,
    yaohuang: `${ART_BASE}/wendao/enemies/fox_emperor.webp`,
    patriarch: `${ART_BASE}/wendao/enemies/patriarch.webp`,
  },
  enemies: {
    slime_king: `${ART_BASE}/wendao/enemies/slime_king.webp`,
    fire_lord: `${ART_BASE}/wendao/enemies/chiyan.webp`,
    chiyan: `${ART_BASE}/wendao/enemies/chiyan.webp`,
    bone_lord: `${ART_BASE}/wendao/enemies/bone_lord.webp`,
    fox_emperor: `${ART_BASE}/wendao/enemies/fox_emperor.webp`,
    taixu: `${ART_BASE}/wendao/portraits/taixu.webp`,
    patriarch: `${ART_BASE}/wendao/enemies/patriarch.webp`,
  },
  beasts: {
    baihu: `${ART_BASE}/wendao/beasts/baihu.webp`,
    lu: `${ART_BASE}/wendao/beasts/lu.webp`,
    gui: `${ART_BASE}/wendao/beasts/gui.webp`,
    que: `${ART_BASE}/wendao/beasts/que.webp`,
    yuan: `${ART_BASE}/wendao/beasts/yuan.webp`,
    hu: `${ART_BASE}/wendao/beasts/hu.webp`,
  },
};

export const FLAGSHIP_ART = {
  klotski: {
    cao: `${ART_BASE}/klotski/cao.webp`,
    guan: `${ART_BASE}/klotski/guan.webp`,
    general: `${ART_BASE}/klotski/general.webp`,
    soldier: `${ART_BASE}/klotski/soldier.webp`,
  },
  horserace: {
    track: `${ART_BASE}/horserace/track-banner.webp`,
    steed: `${ART_BASE}/horserace/steed.webp`,
  },
  crash: {
    spaceBg: `${ART_BASE}/crash/space-bg.webp`,
    rocket: `${ART_BASE}/crash/rocket.webp`,
  },
  mines: {
    gem: `${ART_BASE}/mines/gem.webp`,
    bomb: `${ART_BASE}/mines/bomb.webp`,
  },
  jackpot: {
    vault: `${ART_BASE}/jackpot/vault.webp`,
  },
};

export const STAGE_THEMES = ['default', 'arcade', 'wood', 'cosmos'];

export const getStageThemeNames = (t) => ({
  default: t('默认台面'),
  arcade: t('霓虹街机'),
  wood: t('典雅木韵'),
  cosmos: t('暗夜星河'),
});
