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

// 斗法的画面：水墨淡彩，颜色全取 wendao.css 的 --wd-* 变量，浅色深色跟着主题走。只读规则的状态，不改它；
// 飞溅、飘字、拖影这些只在画面里，和规则无关。房间比画面大时镜头跟着主角。
import { DIRS, SCALE, TILE_PX, bladePoints, content } from './engine';

const rad = (a) => (a * Math.PI * 2) / DIRS;
const toPx = (v) => v / SCALE;

export function readPalette(el) {
  const cs = getComputedStyle(el);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    paper: v('--wd-paper', '#f5f0e5'),
    ink: v('--wd-ink', '#2b2824'),
    red: v('--wd-red', '#b23a2a'),
    green: v('--wd-acc-green', '#6f8f5a'),
    jade: v('--wd-jade', '#3f7a5a'),
    gold: v('--wd-gold', '#b8882a'),
    fire: v('--wd-acc-fire', '#c2542f'),
    ice: v('--wd-acc-ice', '#6c97b3'),
    violet: v('--wd-acc-violet', '#6c5a8e'),
    stone: v('--wd-acc-stone', '#7b7d78'),
    bone: v('--wd-bone', '#e8e0cf'),
    skin: v('--wd-skin', '#ecdcc3'),
    tint: v('--wd-tint', '#6e8f78'),
    brown: v('--wd-robe-brown', '#8a7356'),
    robe: {
      warrior: v('--wd-robe-red', '#8e3326'),
      mage: v('--wd-robe-blue', '#4d6577'),
      ranger: v('--wd-robe-green', '#5f7d63'),
    },
    serif: v('--wd-serif', 'serif'),
    dark:
      document.documentElement.classList.contains('dark') ||
      document.body.getAttribute('theme-mode') === 'dark',
  };
}

const FOE_COLORS = {
  slime: 'green',
  goblin: 'brown',
  goblin_chief: 'brown',
  werewolf: 'stone',
  shade_mage: 'violet',
  lava_elemental: 'fire',
  beetle: 'brown',
  troll: 'brown',
  flame_lord: 'fire',
  skeleton: 'bone',
  moth: 'violet',
  gargoyle: 'stone',
  slime_king: 'tint',
  death_knight: 'bone',
  abyss_guard: 'ice',
  void_walker: 'violet',
  soul_eater: 'violet',
  crystal_golem: 'ice',
  lich: 'bone',
  abyss_drake: 'ice',
  treant: 'green',
  viper: 'green',
  fox_guard: 'fire',
  bear: 'brown',
  spider: 'violet',
  fox_emperor: 'fire',
  nether_hound: 'violet',
  hungry_ghost: 'bone',
  judge: 'red',
  soul_lord: 'violet',
  taixu: 'ice',
  patriarch: 'violet',
  array_node: 'jade',
  array_warden: 'jade',
  mirror_cultivator: 'ice',
  leviathan: 'ice',
  training_dummy: 'brown',
};
const foeColor = (pal, kind) => pal[FOE_COLORS[kind]] || pal.stone;

const BEAST_COLORS = {
  baihu: 'gold',
  lu: 'jade',
  gui: 'ice',
  que: 'fire',
  yuan: 'brown',
  hu: 'violet',
};
const beastColor = (pal, kind) => pal[BEAST_COLORS[kind]] || pal.gold;

const SIDES = [-1, 1];
const clamp = (v, lo, hi) =>
  hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi);

// 每局独立的特效池。只在达到新的峰值时分配；存活对象保持绘制顺序，
// 过期项移到尾部供下一次复用。所有限制仅用于画面，不截断引擎事件或回放输入。
class EffectPool {
  constructor(limit) {
    this.limit = limit;
    this.items = [];
    this.length = 0;
  }

  take() {
    if (this.length === this.limit) return null;
    const index = this.length++;
    return (this.items[index] ??= {});
  }

  age() {
    let live = 0;
    for (let i = 0; i < this.length; i++) {
      const item = this.items[i];
      if (--item.life <= 0) continue;
      if (live !== i) {
        this.items[i] = this.items[live];
        this.items[live] = item;
      }
      live++;
    }
    this.length = live;
  }
}

const isHit = (event) => event.k === 'hit';

const hitTargetKey = (f, event) => {
  const explicitId = event.foeId ?? event.targetId;
  if (explicitId !== undefined && explicitId !== null) {
    return `foe:${explicitId}`;
  }
  const target = (f.foes || []).find(
    (foe) => foe.x === event.x && foe.y === event.y,
  );
  if (target?.id !== undefined) return `foe:${target.id}`;
  return `position:${event.x},${event.y}`;
};

export const aggregateHitEvents = (
  f,
  events,
  limit = Infinity,
  output = [],
  hits = new Map(),
) => {
  for (const event of events) {
    if (event.k !== 'hit') {
      output.push(event);
      continue;
    }
    if (limit === 0) continue;
    const key = hitTargetKey(f, event);
    const previous = hits.get(key);
    if (previous) {
      previous.n += Number(event.n) || 0;
    } else if (hits.size < limit) {
      const combined = { ...event, n: Number(event.n) || 0 };
      hits.set(key, combined);
      output.push(combined);
    }
  }
  return output;
};

// 同一格子每次画出同样的笔触。
const tileNoise = (x, y) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) / 4294967296;
};

export function createRenderer(canvas, options) {
  const ctx = canvas.getContext('2d');
  let pal = readPalette(canvas);
  let labels = options.labels;
  let reduced;
  const portraitMode = Boolean(options.portrait);
  const dockedControls = Boolean(options.dockedControls);
  const externalHud = Boolean(options.externalHud);
  const hideBossBar = Boolean(options.hideBossBar || options.externalHud);
  const view = { w: 1, h: 1, dpr: 1, zoom: 1, camX: 0, camY: 0, follow: false };
  let room = null;
  let roomZoom = 0;
  const bits = new EffectPool(0);
  const floats = new EffectPool(32);
  const trail = new EffectPool(0);
  const batch = [];
  const hits = new Map();
  let shake = 0;
  let hurtFlash = 0;
  let clock = 0;

  function setReducedMotion(value) {
    if (reduced === Boolean(value)) return;
    reduced = Boolean(value);
    bits.limit = reduced ? 64 : 192;
    trail.limit = reduced ? 8 : 16;
    if (reduced) {
      shake = 0;
      bits.length = 0;
      trail.length = 0;
    }
  }
  setReducedMotion(options.reduced);

  function resize(w, h) {
    const width = Math.max(1, w);
    const height = Math.max(1, h);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelsX = Math.round(width * dpr);
    const pixelsY = Math.round(height * dpr);
    if (
      view.w === width &&
      view.h === height &&
      view.dpr === dpr &&
      canvas.width === pixelsX &&
      canvas.height === pixelsY
    )
      return false;
    if (canvas.width !== pixelsX) canvas.width = pixelsX;
    if (canvas.height !== pixelsY) canvas.height = pixelsY;
    if (view.dpr !== dpr) room = null;
    view.w = width;
    view.h = height;
    view.dpr = dpr;
    return true;
  }

  function layout(f) {
    const worldW = f.w * TILE_PX;
    const worldH = f.h * TILE_PX;
    const fit = Math.min(view.w / worldW, view.h / worldH);
    const portrait = portraitMode || view.h > view.w * 0.9;
    // 整间房缩到六成以上还看得清就整间放下(电脑宽屏一般如此)；竖屏手机壳内提前进入镜头跟随，保持角色、首领与弹幕预警清晰。
    view.follow = fit < (portrait ? 0.72 : 0.6);
    const targetTiles = portrait ? 14 : 15;
    view.zoom = view.follow
      ? Math.min(
          1,
          Math.max(
            portrait ? 0.68 : 0.62,
            Math.min(view.w, view.h) / (targetTiles * TILE_PX),
          ),
        )
      : fit;
    const vw = view.w / view.zoom;
    const vh = view.h / view.zoom;
    // 触控按键停靠在画布外时镜头紧贴场地边界，不留空白；旧悬浮按键模式下才多留两成边距避免主角被按键遮挡。
    const edgePad = view.follow && !dockedControls;
    const padX = edgePad ? vw * 0.2 : 0;
    const padY = edgePad ? vh * 0.2 : 0;
    const tx = clamp(toPx(f.p.x) - vw / 2, -padX, worldW - vw + padX);
    const ty = clamp(toPx(f.p.y) - vh / 2, -padY, worldH - vh + padY);
    if (!view.follow || room === null) {
      view.camX = tx;
      view.camY = ty;
    } else {
      view.camX += (tx - view.camX) * 0.18;
      view.camY += (ty - view.camY) * 0.18;
    }
  }

  // 房间不动的部分(地面、墙、柱、石头)先画到一张离屏画布上，缩放变了才重画。
  function paintRoom(f) {
    const scale = view.zoom * view.dpr;
    const layer = document.createElement('canvas');
    layer.width = Math.ceil(f.w * TILE_PX * scale);
    layer.height = Math.ceil(f.h * TILE_PX * scale);
    const g = layer.getContext('2d');
    g.scale(scale, scale);
    g.fillStyle = pal.paper;
    g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
    // 按地貌铺一层淡彩底色与意境装饰：赤炎赭红、幽冥玄紫、翠竹青翠、古坛淡金、寒渊霜蓝。
    if (f.room === 'cavern') {
      g.globalAlpha = 0.07;
      g.fillStyle = pal.fire;
      g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
      g.globalAlpha = 1;
    } else if (f.room === 'ruins') {
      g.globalAlpha = 0.06;
      g.fillStyle = pal.violet;
      g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
      g.globalAlpha = 1;
    } else if (f.room === 'bamboo') {
      g.globalAlpha = 0.07;
      g.fillStyle = pal.jade;
      g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
      g.globalAlpha = 1;
    } else if (f.room === 'altar') {
      g.globalAlpha = 0.06;
      g.fillStyle = pal.gold;
      g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
      // 祭坛中央蚀刻古朴八卦符环与八方星线。
      const mx = (f.w * TILE_PX) / 2;
      const my = (f.h * TILE_PX) / 2;
      g.strokeStyle = pal.gold;
      g.globalAlpha = 0.2;
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(mx, my, TILE_PX * 3.1, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([7, 6]);
      g.beginPath();
      g.arc(mx, my, TILE_PX * 2.1, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        g.beginPath();
        g.moveTo(
          mx + Math.cos(ang) * TILE_PX * 1.4,
          my + Math.sin(ang) * TILE_PX * 1.4,
        );
        g.lineTo(
          mx + Math.cos(ang) * TILE_PX * 3.4,
          my + Math.sin(ang) * TILE_PX * 3.4,
        );
        g.stroke();
      }
      g.globalAlpha = 1;
    } else if (f.room === 'frost') {
      g.globalAlpha = 0.09;
      g.fillStyle = pal.ice;
      g.fillRect(0, 0, f.w * TILE_PX, f.h * TILE_PX);
      // 四角寒雾淡晕与冰裂纹。
      const rw = f.w * TILE_PX;
      const rh = f.h * TILE_PX;
      g.globalAlpha = 0.14;
      g.fillStyle = pal.ice;
      for (const [fx, fy] of [
        [TILE_PX * 2.5, TILE_PX * 2.5],
        [rw - TILE_PX * 2.5, TILE_PX * 2.5],
        [TILE_PX * 2.5, rh - TILE_PX * 2.5],
        [rw - TILE_PX * 2.5, rh - TILE_PX * 2.5],
      ]) {
        g.beginPath();
        g.arc(fx, fy, TILE_PX * 2.4, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    g.strokeStyle = pal.ink;
    g.lineCap = 'round';
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const i = y * f.w + x;
        const cx = x * TILE_PX;
        const cy = y * TILE_PX;
        if (!f.solid[i]) {
          const n = tileNoise(x, y);
          if (f.room === 'bamboo' && n < 0.24) {
            // 零星飘落竹叶。
            g.save();
            g.translate(cx + 8 + n * 48, cy + 8 + ((n * 73) % 1) * 16);
            g.rotate(n * 18);
            g.globalAlpha = 0.2;
            g.fillStyle = pal.jade;
            g.beginPath();
            g.ellipse(0, 0, 5.5, 1.8, 0, 0, Math.PI * 2);
            g.fill();
            g.restore();
          } else if (f.room === 'frost' && n < 0.22) {
            // 冰面霜晶脉络。
            g.globalAlpha = 0.22;
            g.strokeStyle = pal.ice;
            g.lineWidth = 1;
            const ox = cx + 6 + n * 40;
            const oy = cy + 8 + ((n * 61) % 1) * 16;
            g.beginPath();
            g.moveTo(ox - 5, oy);
            g.lineTo(ox + 5, oy);
            g.moveTo(ox, oy - 4);
            g.lineTo(ox + 3, oy + 4);
            g.stroke();
            g.strokeStyle = pal.ink;
          } else if (n < 0.28) {
            g.globalAlpha = 0.07 + n * 0.12;
            g.lineWidth = 1.2;
            g.beginPath();
            const ox = cx + 6 + n * 18;
            const oy = cy + 10 + ((n * 97) % 1) * 14;
            g.moveTo(ox, oy);
            g.quadraticCurveTo(ox + 4, oy - 5, ox + 9, oy - 2);
            g.stroke();
          }
          continue;
        }
        if (f.rocks[i]) {
          if (f.room === 'bamboo') {
            // 翠竹丛：三竿青竹配竹节与竹叶。
            g.globalAlpha = 0.22;
            g.fillStyle = pal.jade;
            g.beginPath();
            g.ellipse(cx + 16, cy + 22, 13, 7, 0, 0, Math.PI * 2);
            g.fill();
            g.globalAlpha = 0.9;
            g.strokeStyle = pal.jade;
            g.lineWidth = 2.6;
            for (const [bx, h] of [
              [cx + 10, 22],
              [cx + 16, 26],
              [cx + 22, 20],
            ]) {
              g.beginPath();
              g.moveTo(bx, cy + 25);
              g.lineTo(bx, cy + 25 - h);
              g.stroke();
              g.lineWidth = 1.2;
              g.strokeStyle = pal.ink;
              g.beginPath();
              g.moveTo(bx - 2.5, cy + 16);
              g.lineTo(bx + 2.5, cy + 16);
              g.stroke();
              g.strokeStyle = pal.jade;
              g.lineWidth = 2.6;
            }
            g.fillStyle = pal.jade;
            g.globalAlpha = 0.72;
            g.beginPath();
            g.ellipse(cx + 20, cy + 7, 6, 2.2, -0.4, 0, Math.PI * 2);
            g.ellipse(cx + 11, cy + 9, 5.5, 2, 0.5, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = pal.ink;
            continue;
          }
          if (f.room === 'frost') {
            // 寒冰棱柱：棱角分明的冰晶簇。
            g.globalAlpha = 0.52;
            g.fillStyle = pal.ice;
            g.beginPath();
            g.moveTo(cx + 16, cy + 3);
            g.lineTo(cx + 27, cy + 13);
            g.lineTo(cx + 23, cy + 27);
            g.lineTo(cx + 9, cy + 27);
            g.lineTo(cx + 5, cy + 13);
            g.closePath();
            g.fill();
            g.globalAlpha = 0.85;
            g.strokeStyle = pal.ink;
            g.lineWidth = 1.4;
            g.stroke();
            g.globalAlpha = 0.55;
            g.strokeStyle = pal.paper;
            g.beginPath();
            g.moveTo(cx + 16, cy + 6);
            g.lineTo(cx + 13, cy + 22);
            g.moveTo(cx + 16, cy + 6);
            g.lineTo(cx + 21, cy + 18);
            g.stroke();
            g.strokeStyle = pal.ink;
            continue;
          }
          if (f.room === 'altar') {
            // 古道石碑：刻着淡金符文的石柱。
            g.globalAlpha = 0.55;
            g.fillStyle = pal.stone;
            g.fillRect(cx + 6, cy + 4, 20, 24);
            g.globalAlpha = 0.9;
            g.strokeStyle = pal.ink;
            g.lineWidth = 1.6;
            g.strokeRect(cx + 6, cy + 4, 20, 24);
            g.globalAlpha = 0.7;
            g.strokeStyle = pal.gold;
            g.lineWidth = 1.4;
            g.beginPath();
            g.moveTo(cx + 16, cy + 9);
            g.lineTo(cx + 16, cy + 23);
            g.moveTo(cx + 11, cy + 14);
            g.lineTo(cx + 21, cy + 14);
            g.stroke();
            g.strokeStyle = pal.ink;
            continue;
          }
          g.globalAlpha = 0.45;
          g.fillStyle = pal.stone;
          g.beginPath();
          g.ellipse(cx + 16, cy + 17, 14, 12, 0.2, 0, Math.PI * 2);
          g.fill();
          g.globalAlpha = 0.9;
          g.lineWidth = 1.6;
          g.stroke();
          g.globalAlpha = 0.35;
          g.beginPath();
          g.moveTo(cx + 9, cy + 13);
          g.quadraticCurveTo(cx + 14, cy + 8, cx + 21, cy + 10);
          g.stroke();
          continue;
        }
        const edge = x === 0 || y === 0 || x === f.w - 1 || y === f.h - 1;
        // 深色主题的墨是浅色，墙照浅色铺满会太亮，压淡一些。
        g.globalAlpha = (edge ? 0.86 : 0.8) * (pal.dark ? 0.5 : 1);
        g.fillStyle = pal.ink;
        g.fillRect(cx, cy, TILE_PX, TILE_PX);
        if (!edge) {
          g.globalAlpha = 0.22;
          g.fillStyle = pal.paper;
          g.fillRect(cx + 6, cy + 6, TILE_PX - 12, TILE_PX - 12);
        } else {
          const n = tileNoise(x + 31, y + 17);
          g.globalAlpha = 0.18;
          g.fillStyle = pal.paper;
          g.fillRect(cx + 4 + n * 16, cy + 6 + ((n * 53) % 1) * 16, 6, 2);
        }
      }
    }
    // 墙脚一道淡墨，让地面和墙分开。
    g.globalAlpha = 0.16;
    g.lineWidth = 3;
    g.strokeStyle = pal.ink;
    g.strokeRect(
      TILE_PX + 1.5,
      TILE_PX + 1.5,
      (f.w - 2) * TILE_PX - 3,
      (f.h - 2) * TILE_PX - 3,
    );
    g.globalAlpha = 1;
    room = layer;
    roomZoom = view.zoom;
  }

  function effect(kind, x, y, life, size, color, spread = 0, angle = 0) {
    const bit = bits.take();
    if (!bit) return;
    bit.kind = kind;
    bit.x = x;
    bit.y = y;
    bit.life = bit.max = life;
    bit.size = size;
    bit.color = color;
    bit.spread = spread;
    bit.a = angle;
  }

  function burst(x, y, n, color, speed, life) {
    if (reduced) n = Math.min(n, 2);
    for (let i = 0; i < n; i++) {
      const bit = bits.take();
      if (!bit) break;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      bit.kind = 'spark';
      bit.x = x;
      bit.y = y;
      bit.vx = Math.cos(a) * s;
      bit.vy = Math.sin(a) * s;
      bit.life = bit.max = life;
      bit.color = color;
      bit.size = 1.5 + Math.random() * 2;
    }
  }

  function float(x, y, text, color) {
    const item = floats.take();
    if (!item) return;
    item.x = x;
    item.y = y;
    item.text = text;
    item.color = color;
    item.life = 40;
  }

  function absorb(f, events) {
    // 同一帧同一目标的合击继续累加。只为仍有显示空间的目标建聚合记录。
    const sparks = reduced ? 2 : 4;
    const limit = Math.max(
      Math.ceil((bits.limit - bits.length) / sparks),
      floats.limit - floats.length,
    );
    const visible =
      events.length === 1 || !events.some(isHit)
        ? events
        : aggregateHitEvents(f, events, limit, batch, hits);
    for (const e of visible) {
      const x = toPx(e.x);
      const y = toPx(e.y);
      switch (e.k) {
        case 'hit': {
          burst(x, y, 4, pal.ink, 1.6, 14);
          float(x, y - 12, String(e.n), pal.ink);
          if (bits.length === bits.limit) break;
          const hitDummy = f.foes.some(
            (foe) =>
              foe.kind === 'training_dummy' && foe.x === e.x && foe.y === e.y,
          );
          if (hitDummy) {
            effect('dummyRipple', x, y, 20, 20, pal.jade, 44);
          }
          break;
        }
        case 'die':
          effect('blot', x, y, 26, 12, pal.ink);
          burst(x, y, 9, pal.ink, 2.2, 22);
          break;
        case 'pick':
          burst(x, y, 5, pal.green, 1.2, 16);
          break;
        case 'hurt':
          hurtFlash = 1;
          if (!reduced) shake = 8;
          float(x, y - 16, `-${e.n}`, pal.red);
          break;
        case 'blast':
          effect('ring', x, y, 16, 6, pal.violet);
          burst(x, y, 6, pal.violet, 1.8, 14);
          break;
        case 'ward':
          effect('ring', x, y, 18, 12, pal.ice);
          if (labels.wardBlocked) float(x, y - 20, labels.wardBlocked, pal.ice);
          break;
        case 'deflect':
          burst(x, y, 3, pal.paper, 1.8, 10);
          break;
        case 'cast':
          effect('ring', x, y, 22, 10, pal.robe[f.p.cls]);
          break;
        case 'frost':
          effect('ring', x, y, 24, 14, pal.ice, Math.max(70, e.n || 120));
          burst(x, y, 10, pal.ice, 2.5, 22);
          break;
        case 'strike':
          effect('bolt', x, y, 16, 0, pal.violet);
          effect('ring', x, y, 18, 8, pal.gold, 48);
          burst(x, y, 8, pal.gold, 2.2, 16);
          break;
        case 'lotus':
          effect('lotus', x, y, 28, 14, pal.jade);
          burst(x, y, 8, pal.jade, 1.8, 20);
          if (e.n > 0) float(x, y - 22, `+${e.n}`, pal.jade);
          break;
        case 'meteor_mark':
          burst(x, y, 3, pal.gold, 1.1, 14);
          break;
        case 'meteor':
          if (!reduced) shake = Math.max(shake, 10);
          effect('blot', x, y, 32, Math.min(28, (e.n || 56) * 0.45), pal.fire);
          effect('ring', x, y, 20, 10, pal.fire, Math.max(46, e.n || 56));
          effect(
            'ring',
            x,
            y,
            14,
            6,
            pal.gold,
            Math.max(28, (e.n || 56) * 0.65),
          );
          burst(x, y, 12, pal.fire, 2.8, 22);
          burst(x, y, 6, pal.gold, 2.1, 18);
          break;
        case 'shadow':
          burst(x, y, 6, pal.violet, 2.0, 16);
          break;
        case 'shadow_slash':
          effect('slash', x, y, 14, 36, pal.violet, 0, rad(e.n));
          burst(x, y, 6, pal.ink, 2.2, 14);
          break;
        case 'sword_rain':
          effect('ring', x, y, 18, 12, pal.jade, 54);
          burst(x, y, 8, pal.jade, 2.2, 16);
          burst(x, y, 4, pal.gold, 1.8, 14);
          break;
        case 'void_nova':
          if (!reduced) shake = Math.max(shake, 8);
          effect(
            'voidNova',
            x,
            y,
            28,
            16,
            pal.violet,
            Math.max(120, e.n || 150),
          );
          burst(x, y, 12, pal.violet, 2.6, 22);
          burst(x, y, 8, pal.gold, 2.1, 18);
          break;
        case 'phase':
          if (!reduced) shake = 14;
          effect('ring', x, y, 30, 30, pal.red);
          break;
        case 'dry':
          float(x, y - 22, labels.noMana, pal.ice);
          break;
        case 'spawn':
          burst(x, y, 6, pal.ink, 1.4, 18);
          break;
        case 'beast_cast': {
          const bCol = f.beast ? beastColor(pal, f.beast.kind) : pal.gold;
          effect('ring', x, y, 18, 8, bCol, 38);
          burst(x, y, 7, bCol, 2.0, 16);
          break;
        }
        case 'beast_heal':
          effect('ring', x, y, 22, 10, pal.jade, 44);
          burst(x, y, 8, pal.jade, 1.7, 18);
          if (e.n > 0) float(x, y - 22, `+${e.n}`, pal.jade);
          break;
        case 'beast_guard':
          effect('ring', x, y, 20, 12, pal.ice, Math.max(52, e.n || 64));
          burst(x, y, 8, pal.ice, 2.1, 18);
          break;
        case 'beast_slam':
          if (!reduced) shake = Math.max(shake, 7);
          effect('blot', x, y, 26, 20, pal.brown);
          effect('ring', x, y, 20, 12, pal.gold, Math.max(68, e.n || 80));
          burst(x, y, 10, pal.brown, 2.5, 20);
          break;
        default:
      }
    }
    // 批次可能同时包含大量非命中事件，绘制后就释放对原始事件的引用。
    batch.length = 0;
    hits.clear();
  }

  function drawTethers(f) {
    for (const boss of f.foes) {
      if (boss.hp <= 0) continue;
      const spec = content.foes[boss.kind];
      if (spec?.ai !== 'boss' || !(spec.boss?.summon?.shield_pct > 0)) continue;
      const bx = toPx(boss.x);
      const by = toPx(boss.y);
      for (const node of f.foes) {
        if (node.hp <= 0 || node.kind !== spec.boss.summon.kind) continue;
        const nx = toPx(node.x);
        const ny = toPx(node.y);
        const pulse = reduced
          ? 0.5
          : 0.5 + 0.5 * Math.sin(clock * 0.12 + node.id);
        ctx.save();
        // 玉金阵脉连线：让玩家一眼看清阵眼正为古尊供盾。
        ctx.strokeStyle = pal.jade;
        ctx.globalAlpha = 0.2 + pulse * 0.14;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = 0.65 + pulse * 0.25;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 5]);
        if (!reduced) ctx.lineDashOffset = -(clock * 0.7);
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!reduced) {
          for (let k = 0; k < 2; k++) {
            const prog = (clock * 0.018 + k * 0.5 + node.id * 0.17) % 1;
            const px0 = nx + (bx - nx) * prog;
            const py0 = ny + (by - ny) * prog;
            ctx.fillStyle = pal.gold;
            ctx.globalAlpha = 0.85;
            ctx.beginPath();
            ctx.arc(px0, py0, 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }
  }

  function drawStrikes(f) {
    if (!f.strikes?.length) return;
    for (const st of f.strikes) {
      const x = toPx(st.x);
      const y = toPx(st.y);
      const r = toPx(st.r);
      const progress = Math.max(
        0,
        Math.min(1, 1 - st.delay / Math.max(1, st.max)),
      );
      ctx.save();
      // 地面星陨预警圈：外环朱砂虚线 + 内缩金环 + 四芒星印。
      ctx.fillStyle = pal.fire;
      ctx.globalAlpha = 0.08 + progress * 0.14;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.red;
      ctx.globalAlpha = 0.5 + progress * 0.4;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = pal.gold;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(4, r * (1 - progress * 0.82)), 0, Math.PI * 2);
      ctx.stroke();

      // 中心星印。
      const star = 6 + progress * 4;
      ctx.beginPath();
      ctx.moveTo(x - star, y);
      ctx.lineTo(x + star, y);
      ctx.moveTo(x, y - star);
      ctx.lineTo(x, y + star);
      ctx.stroke();

      // 坠落星体轨迹（最后 14 帧自天际斜坠）。
      if (st.delay <= 14) {
        const left = st.delay / 14;
        if (reduced) {
          ctx.fillStyle = pal.gold;
          ctx.globalAlpha = 0.55 + (1 - left) * 0.4;
          ctx.beginPath();
          ctx.arc(x, y, 5 + (1 - left) * 5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const sx = x + left * 52;
          const sy = y - left * 138;
          ctx.strokeStyle = pal.fire;
          ctx.globalAlpha = 0.75;
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx + 14, sy - 36);
          ctx.lineTo(sx, sy);
          ctx.stroke();

          ctx.fillStyle = pal.gold;
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal.paper;
          ctx.beginPath();
          ctx.arc(sx, sy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawFoe(e, f) {
    const spec = content.foes[e.kind];
    const x = toPx(e.x);
    const y = toPx(e.y);
    const r = toPx(e.r);
    const color = foeColor(pal, e.kind);
    const look = Math.atan2(f.p.y - e.y, f.p.x - e.x);
    // 出手的预兆：蓄力放弹画一截朝向的朱砂线，冲撞画出要冲的路线，炮台快放时外圈收紧。
    ctx.save();
    ctx.strokeStyle = pal.red;
    if (spec.ai === 'shoot' && e.state === 1) {
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const len = r + 10 + (1 - e.t / spec.windup) * 26;
      ctx.lineTo(x + Math.cos(rad(e.a)) * len, y + Math.sin(rad(e.a)) * len);
      ctx.stroke();
    }
    const charging =
      (spec.ai === 'charge' && e.state === 1) ||
      (spec.ai === 'boss' && e.state === 3);
    if (charging) {
      const dash =
        spec.ai === 'boss'
          ? spec.boss.charge
          : { dash: spec.dash, ticks: spec.dash_ticks };
      const len = (dash.dash / 60) * dash.ticks;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = r * 1.4;
      ctx.lineCap = 'round';
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(rad(e.a)) * len, y + Math.sin(rad(e.a)) * len);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (spec.ai === 'turret' && e.cool < 30) {
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 4 + e.cool * 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    const bob =
      spec.ai === 'chase' || spec.ai === 'boss'
        ? Math.sin(clock / 9 + e.id) * 1.2
        : 0;
    if (e.kind === 'mirror_cultivator') {
      ctx.save();
      ctx.translate(x, y + (reduced ? 0 : bob));
      const rot = reduced ? 0 : clock * 0.03;
      // 外圈道韵虚影灵环：二阶化作赤金剑气法轮。
      ctx.strokeStyle = e.phase > 0 ? pal.red : pal.ice;
      ctx.globalAlpha = e.phase > 0 ? 0.72 : 0.48;
      ctx.lineWidth = e.phase > 0 ? 2.2 : 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 7, rot, rot + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (e.state === 5) {
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 道袍剪影（青玄虚影长袍 + 襟带）。
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = e.phase > 0 ? pal.violet : pal.ice;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.95);
      ctx.quadraticCurveTo(r * 1.05, -r * 0.2, r * 0.92, r * 1.02);
      ctx.quadraticCurveTo(0, r * 1.18, -r * 0.92, r * 1.02);
      ctx.quadraticCurveTo(-r * 1.05, -r * 0.2, 0, -r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 道冠与面部。
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.skin;
      ctx.beginPath();
      ctx.arc(
        Math.cos(look) * 2.5,
        -r * 0.22 + Math.sin(look) * 2.5,
        r * 0.44,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.arc(0, -r * 0.52, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.56);
      ctx.lineTo(r * 0.42, -r * 0.56);
      ctx.stroke();
      // 身侧悬停飞剑（蓄力/突进时化作凌厉剑芒，二阶双剑护身）。
      const dashGlow = e.state === 3 || e.state === 4;
      const swords = e.phase > 0 ? [-1, 1] : [1];
      for (const side of swords) {
        const sx = Math.cos(look + side * 1.25) * (r + 5);
        const sy = Math.sin(look + side * 1.25) * (r + 5);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(look);
        ctx.strokeStyle = dashGlow ? pal.red : pal.gold;
        ctx.lineCap = 'round';
        ctx.lineWidth = dashGlow ? 3 : 2.1;
        ctx.beginPath();
        ctx.moveTo(-9, 0);
        ctx.lineTo(dashGlow ? 16 : 11, 0);
        ctx.stroke();
        ctx.strokeStyle = pal.paper;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(dashGlow ? 13 : 8, 0);
        ctx.stroke();
        ctx.restore();
      }
      if (e.flash > 0) {
        ctx.globalAlpha = (e.flash / 6) * 0.6;
        ctx.fillStyle = pal.paper;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.slow > 0) {
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = pal.ice;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      return;
    }
    if (e.kind === 'leviathan') {
      ctx.save();
      ctx.translate(x, y + (reduced ? 0 : bob * 1.4));
      const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 0.08 + e.id);
      // 沧溟潮汐光晕：外层深海冰墨波纹。
      ctx.strokeStyle = pal.ice;
      ctx.globalAlpha = 0.24 + pulse * 0.16;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 8 + (reduced ? 0 : pulse * 4), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = pal.ice;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.fill();
      // 二阶狂潮双星涡环：顺逆双环交错旋转（减动效模式下静置虚环）。
      if (e.phase > 0) {
        const spin = reduced ? 0 : clock * 0.032;
        ctx.strokeStyle = pal.violet;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 13, spin, spin + Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = pal.red;
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 19, -spin * 1.25, -spin * 1.25 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.gold;
        ctx.globalAlpha = 0.85;
        for (let k = 0; k < 4; k++) {
          const ang = spin + (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(
            Math.cos(ang) * (r + 16),
            Math.sin(ang) * (r + 16),
            2.4,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
      if (e.state === 5) {
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = 0.8;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 沧溟古鲲本体：水墨与星辉交织的巨鲸轮廓，朝向主角游弋。
      const sway = reduced ? 0 : Math.sin(clock * 0.09 + e.id) * 0.08;
      ctx.rotate(look + sway);
      // 宽翼双鳍。
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = e.phase > 0 ? pal.violet : pal.ice;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 2;
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.moveTo(r * 0.25, side * r * 0.48);
        ctx.quadraticCurveTo(
          -r * 0.15,
          side * r * 1.38,
          -r * 0.78,
          side * r * 1.12,
        );
        ctx.quadraticCurveTo(
          -r * 0.45,
          side * r * 0.72,
          -r * 0.28,
          side * r * 0.42,
        );
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 鳍脉星纹。
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(r * 0.05, side * r * 0.58);
        ctx.lineTo(-r * 0.56, side * r * 1.04);
        ctx.stroke();
        ctx.strokeStyle = pal.ink;
        ctx.globalAlpha = 0.88;
        ctx.lineWidth = 2;
      }
      // 巨鲲新月尾鳍。
      const tailWag = reduced ? 0 : Math.sin(clock * 0.14 + e.id) * 4;
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, 0);
      ctx.quadraticCurveTo(
        -r * 1.35,
        -r * 0.58 + tailWag,
        -r * 1.56,
        -r * 0.72 + tailWag,
      );
      ctx.quadraticCurveTo(
        -r * 1.26,
        tailWag * 0.5,
        -r * 1.56,
        r * 0.72 + tailWag,
      );
      ctx.quadraticCurveTo(-r * 1.35, r * 0.58 + tailWag, -r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 流线巨鲲躯干。
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.moveTo(r * 1.12, 0);
      ctx.bezierCurveTo(
        r * 1.04,
        -r * 0.78,
        -r * 0.15,
        -r * 0.82,
        -r * 1.02,
        -r * 0.24,
      );
      ctx.quadraticCurveTo(-r * 1.12, 0, -r * 1.02, r * 0.24);
      ctx.bezierCurveTo(-r * 0.15, r * 0.82, r * 1.04, r * 0.78, r * 1.12, 0);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // 背脊淡青沧溟灵辉。
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = pal.ice;
      ctx.beginPath();
      ctx.ellipse(r * 0.08, 0, r * 0.76, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      // 背部星图连珠纹。
      const stars = [
        [r * 0.45, 0],
        [r * 0.12, -r * 0.18],
        [-r * 0.18, r * 0.14],
        [-r * 0.52, -r * 0.06],
      ];
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      stars.forEach(([sx, sy], idx) => {
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.fillStyle = pal.paper;
      ctx.globalAlpha = 0.95;
      for (const [sx, sy] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // 额前双古眸。
      ctx.fillStyle = e.phase > 0 ? pal.red : pal.gold;
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.arc(r * 0.66, side * r * 0.34, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.paper;
        ctx.beginPath();
        ctx.arc(r * 0.7, side * r * 0.34, 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = e.phase > 0 ? pal.red : pal.gold;
      }
      if (e.flash > 0) {
        ctx.globalAlpha = (e.flash / 6) * 0.58;
        ctx.fillStyle = pal.paper;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.slow > 0) {
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = pal.ice;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      return;
    }
    if (e.kind === 'training_dummy') {
      ctx.save();
      const wobble =
        !reduced && e.flash > 0 ? Math.sin(e.flash * 1.4) * 2.4 : 0;
      ctx.translate(x + wobble, y);
      // 玉纹八角演武基座 + 淡青灵气外环。
      ctx.strokeStyle = pal.jade;
      ctx.globalAlpha = e.flash > 0 ? 0.55 : 0.28;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.paper;
      ctx.strokeStyle = pal.jade;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4 + Math.PI / 8;
        const px0 = Math.cos(ang) * r;
        const py0 = Math.sin(ang) * r;
        if (k === 0) ctx.moveTo(px0, py0);
        else ctx.lineTo(px0, py0);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 内部淡墨八卦定位十字线。
      ctx.strokeStyle = pal.ink;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, 0);
      ctx.lineTo(r * 0.72, 0);
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(0, r * 0.72);
      ctx.stroke();
      // 玄木横臂与玉带缠绕。
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = pal.brown;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.6;
      ctx.fillRect(-r * 0.88, -3.5, r * 1.76, 7);
      ctx.strokeRect(-r * 0.88, -3.5, r * 1.76, 7);
      ctx.fillStyle = pal.jade;
      ctx.fillRect(-r * 0.76, -4, 4.5, 8);
      ctx.fillRect(r * 0.76 - 4.5, -4, 4.5, 8);
      // 木桩主干与束腰玉带。
      ctx.fillStyle = pal.brown;
      ctx.beginPath();
      ctx.roundRect?.(-8, -r * 0.62, 16, r * 1.24, 4);
      if (!ctx.roundRect) ctx.rect(-8, -r * 0.62, 16, r * 1.24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.jade;
      ctx.fillRect(-8.5, 1, 17, 5);
      ctx.strokeRect(-8.5, 1, 17, 5);
      ctx.fillStyle = pal.gold;
      ctx.beginPath();
      ctx.arc(0, 3.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      // 玉冠木首与眉心镇心朱砂符。
      ctx.fillStyle = pal.skin;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -r * 0.42, 8.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.skin;
      ctx.strokeStyle = pal.red;
      ctx.lineWidth = 1.1;
      ctx.fillRect(-3, -r * 0.64, 6, 9.5);
      ctx.strokeRect(-3, -r * 0.64, 6, 9.5);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(0, -r * 0.28);
      ctx.stroke();
      if (e.flash > 0) {
        ctx.globalAlpha = (e.flash / 6) * 0.65;
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = (e.flash / 6) * 0.4;
        ctx.fillStyle = pal.paper;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.slow > 0) {
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = pal.ice;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.lineWidth = spec.ai === 'boss' ? 2.4 : 1.6;
    ctx.strokeStyle = pal.ink;
    ctx.fillStyle = color;
    if (e.kind === 'moth') {
      const flap = reduced
        ? 0.8
        : 0.6 + Math.abs(Math.sin(clock / 4 + e.id)) * 0.5;
      ctx.globalAlpha = 0.55;
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.ellipse(
          side * r * 0.9,
          -2,
          r * flap,
          r * 0.7,
          side * 0.5,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    if (e.kind === 'array_node') {
      // 阵眼：菱形玉晶碑体。
      ctx.moveTo(0, -r * 1.18);
      ctx.lineTo(r * 0.96, 0);
      ctx.lineTo(0, r * 1.18);
      ctx.lineTo(-r * 0.96, 0);
      ctx.closePath();
    } else if (spec.ai === 'turret') {
      ctx.rect(-r, -r, r * 2, r * 2);
    } else if (spec.ai === 'chase' || spec.ai === 'boss') {
      ctx.ellipse(0, 0, r * 1.08, r * 0.92, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    if (e.kind === 'array_node') {
      const pulse = reduced ? 1 : 0.72 + 0.28 * Math.sin(clock * 0.14 + e.id);
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = 0.85 * pulse;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.56);
      ctx.lineTo(r * 0.45, 0);
      ctx.lineTo(0, r * 0.56);
      ctx.lineTo(-r * 0.45, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r + 4 + (reduced ? 0 : pulse * 2.5), 0, Math.PI * 2);
      ctx.globalAlpha = 0.38 * pulse;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = pal.ink;
    }
    if (
      e.kind === 'goblin' ||
      e.kind === 'goblin_chief' ||
      e.kind === 'troll' ||
      e.kind === 'werewolf' ||
      e.kind === 'fox_guard' ||
      e.kind === 'nether_hound' ||
      e.kind === 'bear'
    ) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, -r * 0.7);
      ctx.lineTo(-r * 0.9, -r * 1.35);
      ctx.moveTo(r * 0.6, -r * 0.7);
      ctx.lineTo(r * 0.9, -r * 1.35);
      ctx.stroke();
    }
    if (e.kind === 'treant') {
      ctx.beginPath();
      for (const side of SIDES) {
        ctx.moveTo(side * r * 0.6, -r * 0.5);
        ctx.lineTo(side * r * 1.35, -r * 1.1);
        ctx.lineTo(side * r * 1.15, -r * 1.55);
      }
      ctx.stroke();
    } else if (e.kind === 'spider') {
      ctx.beginPath();
      for (const side of SIDES) {
        for (let k = -1; k <= 1; k++) {
          ctx.moveTo(side * r * 0.7, k * r * 0.5);
          ctx.lineTo(side * r * 1.5, k * r * 0.9);
          ctx.lineTo(side * r * 1.7, k * r * 0.9 + r * 0.35);
        }
      }
      ctx.stroke();
    } else if (e.kind === 'crystal_golem' || e.kind === 'abyss_guard') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(r * 0.45, 0);
      ctx.lineTo(0, r * 0.65);
      ctx.lineTo(-r * 0.45, 0);
      ctx.closePath();
      ctx.stroke();
    }
    if (spec.ai === 'boss') {
      ctx.beginPath();
      for (let k = -1; k <= 1; k++) {
        ctx.moveTo(k * r * 0.45, -r * 0.82);
        ctx.lineTo(k * r * 0.45 + k * 2, -r * 1.25 + Math.abs(k) * 4);
      }
      ctx.stroke();
      if (e.kind === 'array_warden') {
        // 守阵古尊：青铜玉纹八卦阵轮 + 二阶金玉法环 + 阵眼护盾圈 + 冲锋后回气破绽提示。
        ctx.save();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        if (e.phase > 0) {
          const rot = reduced ? 0 : clock * 0.02;
          ctx.strokeStyle = pal.gold;
          ctx.globalAlpha = 0.82;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([8, 5]);
          ctx.beginPath();
          ctx.arc(0, 0, r + 9, rot, rot + Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (f.armorPct > 0) {
          ctx.strokeStyle = pal.ice;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = 3;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (Math.PI * k) / 4;
            ctx.moveTo((r + 12) * Math.cos(a), (r + 12) * Math.sin(a));
            ctx.arc(0, 0, r + 12, a, a + Math.PI / 4 - 0.12);
          }
          ctx.stroke();
        }
        let liveNodes = 0;
        for (const node of f.foes) {
          if (node.hp > 0 && node.kind === spec.boss?.summon?.kind) liveNodes++;
        }
        if (liveNodes > 0) {
          ctx.strokeStyle = pal.jade;
          ctx.globalAlpha = 0.55 + Math.min(liveNodes, 2) * 0.16;
          ctx.lineWidth = 2.6 + liveNodes * 0.8;
          ctx.beginPath();
          ctx.arc(0, 0, r + 15, 0, Math.PI * 2);
          ctx.stroke();
          if (liveNodes >= 2) {
            ctx.strokeStyle = pal.gold;
            ctx.globalAlpha = 0.68;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(0, 0, r + 20, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        if (e.state === 5) {
          // 冲锋后回气破绽：柔和金虚环提示可乘之机。
          ctx.strokeStyle = pal.gold;
          ctx.globalAlpha = 0.78;
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      } else if (e.phase > 0) {
        ctx.strokeStyle = pal.red;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.22, r * 1.06, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // 眼睛看着主角。
    const ex = Math.cos(look) * r * 0.35;
    const ey = Math.sin(look) * r * 0.35;
    ctx.globalAlpha = 1;
    ctx.fillStyle = e.kind === 'skeleton' ? pal.ink : pal.paper;
    for (const side of SIDES) {
      ctx.beginPath();
      ctx.arc(
        ex + side * r * 0.32 * Math.cos(look + Math.PI / 2),
        ey + side * r * 0.32 * Math.sin(look + Math.PI / 2),
        Math.max(1.6, r * 0.16),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    if (e.flash > 0) {
      ctx.globalAlpha = (e.flash / 6) * 0.6;
      ctx.fillStyle = pal.paper;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
    if (e.slow > 0) {
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = pal.ice;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    if (e.hp < e.maxHp && spec.ai !== 'boss') {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = pal.ink;
      ctx.fillRect(x - r, y - r - 7, r * 2, 3);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = pal.red;
      ctx.fillRect(x - r, y - r - 7, (r * 2 * Math.max(e.hp, 0)) / e.maxHp, 3);
      ctx.restore();
    }
  }

  function drawShot(s) {
    const x = toPx(s.x);
    const y = toPx(s.y);
    const r = toPx(s.r);
    ctx.save();
    if (s.hostile && s.kind === 'mirror_cultivator') {
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.fillStyle = pal.red;
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(r + 4, 0);
      ctx.lineTo(-r - 2, -r * 0.72);
      ctx.lineTo(-r * 0.4, 0);
      ctx.lineTo(-r - 2, r * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (s.hostile && s.kind === 'leviathan') {
      // 沧溟古鲲海潮星弹：赤红敌弹警示外环 + 冰青星辉核心。
      ctx.fillStyle = pal.red;
      ctx.globalAlpha = 0.94;
      ctx.beginPath();
      ctx.arc(x, y, r + 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.ice;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.paper;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.hostile) {
      ctx.fillStyle = pal.red;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.paper;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'beast_baihu') {
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.strokeStyle = pal.gold;
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(-2, 0, r + 3, -0.9, 0.9);
      ctx.stroke();
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(-1, 0, r + 2, -0.65, 0.65);
      ctx.stroke();
    } else if (s.kind === 'beast_lu') {
      ctx.fillStyle = pal.jade;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.kind === 'beast_que') {
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.fillStyle = pal.fire;
      ctx.beginPath();
      ctx.moveTo(r + 4, 0);
      ctx.lineTo(-r - 3, -r * 0.65);
      ctx.lineTo(-r * 0.4, 0);
      ctx.lineTo(-r - 3, r * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.gold;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'beast_hu') {
      ctx.fillStyle = pal.violet;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, r + 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.paper;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'fire') {
      ctx.fillStyle = pal.fire;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'thunder') {
      ctx.fillStyle = pal.violet;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y - r * 0.6);
      ctx.lineTo(x + r * 0.1, y);
      ctx.lineTo(x - r * 0.2, y + r * 0.1);
      ctx.lineTo(x + r * 0.5, y + r * 0.6);
      ctx.stroke();
    } else if (s.kind === 'talisman') {
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.fillStyle = pal.skin;
      ctx.strokeStyle = pal.red;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-5, -3.5, 10, 7);
      ctx.strokeRect(-5, -3.5, 10, 7);
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(3, 0);
      ctx.stroke();
    } else if (s.kind === 'fan') {
      // 清风扇灵风弧波：一弯翠青月牙风刃带淡尾波。
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.strokeStyle = pal.jade;
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(-2, 0, r + 3, -0.85, 0.85);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.arc(-7, 0, r + 1.5, -0.7, 0.7);
      ctx.stroke();
    } else if (s.kind === 'chakram') {
      // 日月双轮：金阳与银月双色回旋飞轮。
      const spin = reduced ? rad(s.a) : clock * 0.38 + s.id;
      ctx.translate(x, y);
      ctx.rotate(spin);
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r + 1, -Math.PI * 0.15, Math.PI * 0.95);
      ctx.stroke();
      ctx.strokeStyle = pal.ice;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 1, Math.PI * 0.85, Math.PI * 1.95);
      ctx.stroke();
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.kind === 'sword_rain') {
      // 万剑归宗：青玉灵剑齐射，金格玉锋带剑芒拖尾。
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      if (!reduced) {
        ctx.strokeStyle = pal.jade;
        ctx.globalAlpha = 0.36;
        ctx.lineCap = 'round';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-22, 0);
        ctx.lineTo(-6, 0);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = pal.jade;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-4, -3.2);
      ctx.lineTo(-8, 0);
      ctx.lineTo(-4, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-5, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, -4.5);
      ctx.lineTo(-6, 4.5);
      ctx.stroke();
    } else {
      ctx.translate(x, y);
      ctx.rotate(rad(s.a));
      ctx.strokeStyle = pal.ink;
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(7, 0);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(-9, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDrop(d) {
    const x = toPx(d.x);
    const y = toPx(d.y) + Math.sin(clock / 10 + d.id) * (reduced ? 0 : 1.5);
    ctx.save();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = pal.ink;
    if (d.kind === 'stone') {
      ctx.fillStyle = pal.green;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 4.5, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 4.5, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = d.kind === 'heal' ? pal.red : pal.ice;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function afterimage(x, y, shadow) {
    const image = trail.take();
    if (!image) return;
    image.x = x;
    image.y = y;
    image.shadow = shadow;
    image.life = image.max = shadow ? 16 : 12;
  }

  function drawPlayer(f) {
    const p = f.p;
    const x = toPx(p.x);
    const y = toPx(p.y);
    const r = toPx(p.r);
    const face = rad(p.face);
    const robe = pal.robe[p.cls] || pal.ink;
    if (p.dash > 0) afterimage(x, y, false);
    if (p.shadow > 0) afterimage(x, y, true);
    for (let i = 0; i < trail.length; i++) {
      const t = trail.items[i];
      const k = t.life / (t.max || 12);
      ctx.globalAlpha = k * (t.shadow ? 0.42 : 0.25);
      ctx.fillStyle = t.shadow ? pal.violet : pal.ink;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.shadow ? r * (0.88 + k * 0.18) : r, 0, Math.PI * 2);
      ctx.fill();
      if (t.shadow) {
        ctx.strokeStyle = pal.paper;
        ctx.globalAlpha = k * 0.5;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    const weaponId = p.weapons[p.slot];
    const weapon = content.weapons[weaponId];
    if (p.swing > 0) {
      const reach = weapon.range || 50;
      const arc = rad(weapon.arc || 8);
      ctx.save();
      ctx.globalAlpha = (p.swing / 10) * 0.65;
      ctx.strokeStyle = pal.ink;
      ctx.lineCap = 'round';
      if (weaponId === 'spear') {
        const thrust = reach * (0.68 + (1 - p.swing / 10) * 0.32);
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * r, y + Math.sin(face) * r);
        ctx.lineTo(x + Math.cos(face) * thrust, y + Math.sin(face) * thrust);
        ctx.stroke();
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x, y, thrust * 0.9, face - arc, face + arc);
        ctx.stroke();
      } else if (weaponId === 'bell') {
        // 镇魂钟：周身震荡金色波环。
        const progress = 1 - p.swing / 10;
        const ringR = r + (reach - r) * (0.45 + progress * 0.55);
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(x, y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = (p.swing / 10) * 0.35;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, ringR * 0.68, 0, Math.PI * 2);
        ctx.stroke();
      } else if (weaponId === 'halberd') {
        // 玄天戟：长柄重劈与大弧月牙斩。
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * r, y + Math.sin(face) * r);
        ctx.lineTo(
          x + Math.cos(face) * (reach * 0.92),
          y + Math.sin(face) * (reach * 0.92),
        );
        ctx.stroke();
        ctx.strokeStyle = pal.red;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.86, face - arc, face + arc);
        ctx.stroke();
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.94, face - arc * 0.85, face + arc * 0.85);
        ctx.stroke();
      } else if (weaponId === 'whip') {
        // 捆仙索：宽幅灵索弧鞭与金玉尾梢裂光。
        const prog = 1 - p.swing / 10;
        const sweepStart = face - arc;
        const sweepEnd = face + arc;
        const tipAng =
          sweepStart + (sweepEnd - sweepStart) * Math.min(1, prog * 1.25);
        ctx.strokeStyle = pal.jade;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.86, sweepStart, sweepEnd);
        ctx.stroke();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * r, y + Math.sin(face) * r);
        const ctrlAng = face + (tipAng - face) * 0.35;
        ctx.quadraticCurveTo(
          x + Math.cos(ctrlAng) * (reach * 0.56),
          y + Math.sin(ctrlAng) * (reach * 0.56),
          x + Math.cos(tipAng) * (reach * 0.94),
          y + Math.sin(tipAng) * (reach * 0.94),
        );
        ctx.stroke();
        ctx.fillStyle = pal.gold;
        ctx.globalAlpha = (p.swing / 10) * 0.9;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(tipAng) * (reach * 0.94),
          y + Math.sin(tipAng) * (reach * 0.94),
          3.2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      } else if (weaponId === 'staff') {
        // 降魔禅杖：重杖宽弧横扫与金色震荡气浪。
        const prog = 1 - p.swing / 10;
        const sweepStart = face - arc;
        const sweepEnd = face + arc;
        const shaftAng = reduced
          ? face
          : sweepStart + (sweepEnd - sweepStart) * prog;
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.84, sweepStart, sweepEnd);
        ctx.stroke();
        ctx.strokeStyle = pal.paper;
        ctx.globalAlpha = (p.swing / 10) * 0.75;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(
          x,
          y,
          reach * (0.9 + (reduced ? 0.04 : prog * 0.08)),
          sweepStart * 0.96 + face * 0.04,
          sweepEnd * 0.96 + face * 0.04,
        );
        ctx.stroke();
        ctx.globalAlpha = (p.swing / 10) * 0.9;
        ctx.strokeStyle = pal.brown;
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(shaftAng) * r, y + Math.sin(shaftAng) * r);
        ctx.lineTo(
          x + Math.cos(shaftAng) * (reach * 0.92),
          y + Math.sin(shaftAng) * (reach * 0.92),
        );
        ctx.stroke();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(shaftAng) * (reach * 0.92),
          y + Math.sin(shaftAng) * (reach * 0.92),
          5.5,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      } else {
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.78, face - arc, face + arc);
        ctx.stroke();
      }
      ctx.restore();
    }
    const blink = p.hurt > 0 && !reduced && Math.floor(p.hurt / 4) % 2 === 0;
    ctx.save();
    ctx.globalAlpha = blink ? 0.35 : 1;
    // 护心未耗尽时在主角外圈画一道淡青护环，方便直觉判断还能挡几次伤。
    if (p.ward > 0) {
      ctx.save();
      ctx.strokeStyle = pal.ice;
      ctx.globalAlpha = blink ? 0.3 : 0.72;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      const spin = reduced ? 0 : clock * 0.025;
      ctx.beginPath();
      ctx.arc(x, y, r + 5, spin, spin + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (p.ward > 1) {
        ctx.fillStyle = pal.ice;
        for (let i = 0; i < Math.min(p.ward, 5); i++) {
          const a = -Math.PI / 2 + (i - (Math.min(p.ward, 5) - 1) / 2) * 0.45;
          ctx.beginPath();
          ctx.arc(
            x + Math.cos(a) * (r + 5),
            y + Math.sin(a) * (r + 5),
            2.1,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
      ctx.restore();
    }
    // 手里的法宝：剑是一道墨线，长枪/画戟更长，镇魂钟是淡金钟影，清风扇是一弯翠扇。
    ctx.strokeStyle = pal.ink;
    ctx.lineCap = 'round';
    if (weapon.kind === 'melee' && p.swing === 0) {
      if (weaponId === 'bell') {
        ctx.fillStyle = pal.gold;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(face) * (r + 7),
          y + Math.sin(face) * (r + 7),
          4.2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (weaponId === 'whip') {
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(face) * (r + 6),
          y + Math.sin(face) * (r + 6),
          4.5,
          0,
          Math.PI * 1.65,
        );
        ctx.stroke();
        ctx.strokeStyle = pal.ink;
      } else if (weaponId === 'staff') {
        const len = 23;
        ctx.strokeStyle = pal.brown;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * (r - 2), y + Math.sin(face) * (r - 2));
        ctx.lineTo(
          x + Math.cos(face) * (r + len),
          y + Math.sin(face) * (r + len),
        );
        ctx.stroke();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(face) * (r + len + 2),
          y + Math.sin(face) * (r + len + 2),
          4,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        ctx.strokeStyle = pal.ink;
      } else {
        const len =
          weaponId === 'halberd' ? 24 : weaponId === 'spear' ? 21 : 15;
        ctx.lineWidth = weaponId === 'halberd' ? 2.8 : 2.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * (r - 2), y + Math.sin(face) * (r - 2));
        ctx.lineTo(
          x + Math.cos(face) * (r + len),
          y + Math.sin(face) * (r + len),
        );
        ctx.stroke();
        if (weaponId === 'halberd') {
          ctx.strokeStyle = pal.red;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(
            x + Math.cos(face) * (r + len - 4),
            y + Math.sin(face) * (r + len - 4),
            5,
            face - 1.1,
            face + 1.1,
          );
          ctx.stroke();
          ctx.strokeStyle = pal.ink;
        }
      }
    } else if (weapon.kind === 'shot') {
      if (weaponId === 'fan') {
        ctx.fillStyle = pal.jade;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(face) * r, y + Math.sin(face) * r);
        ctx.arc(
          x + Math.cos(face) * r,
          y + Math.sin(face) * r,
          8,
          face - 0.65,
          face + 0.65,
        );
        ctx.closePath();
        ctx.fill();
      } else if (weaponId === 'chakram') {
        for (const [side, col] of [
          [-1, pal.gold],
          [1, pal.ice],
        ]) {
          const ang = face + side * 0.55;
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(
            x + Math.cos(ang) * (r + 5),
            y + Math.sin(ang) * (r + 5),
            3.5,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
        }
        ctx.strokeStyle = pal.ink;
      } else {
        ctx.fillStyle =
          weaponId === 'talisman'
            ? pal.skin
            : weaponId === 'thunder'
              ? pal.violet
              : pal.ink;
        ctx.beginPath();
        ctx.arc(
          x + Math.cos(face) * (r + 5),
          y + Math.sin(face) * (r + 5),
          3,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.fillStyle = robe;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.skin;
    ctx.beginPath();
    ctx.arc(
      x + Math.cos(face) * 3,
      y + Math.sin(face) * 3,
      r * 0.48,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(
      x + Math.cos(face) * 1.5,
      y + Math.sin(face) * 1.5,
      r * 0.26,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    if (p.hurt > 0 && reduced) {
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    if (p.blades > 0) {
      for (const [bx, by, a] of bladePoints(f)) {
        ctx.save();
        ctx.translate(toPx(bx), toPx(by));
        ctx.rotate(rad(a) + Math.PI / 2);
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawBeast(f) {
    const b = f.beast;
    if (!b) return;
    const bx = toPx(b.x);
    const by = toPx(b.y) + (reduced ? 0 : Math.sin(clock * 0.14) * 1.6);
    const px0 = toPx(f.p.x);
    const py0 = toPx(f.p.y);
    const col = beastColor(pal, b.kind);
    const r = 6.5 + b.stage * 1.25;
    ctx.save();
    // 淡墨灵犀牵引弧线。
    ctx.strokeStyle = b.resonance ? pal.gold : col;
    ctx.globalAlpha = b.resonance ? 0.22 : 0.14;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(px0, py0);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.translate(bx, by);
    // 五行共鸣激活时的流光金环。
    if (b.resonance) {
      const spin = reduced ? 0 : clock * 0.04;
      ctx.strokeStyle = pal.gold;
      ctx.globalAlpha = 0.82;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 7.5, spin, spin + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // 释放本命主动技时的脉冲扩散光环。
    if (b.flash > 0) {
      const prog = 1 - b.flash / 24;
      ctx.strokeStyle = b.resonance ? pal.gold : col;
      ctx.globalAlpha = (b.flash / 24) * 0.85;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3 + (reduced ? 4 : prog * 16), 0, Math.PI * 2);
      ctx.stroke();
    }
    // 九尾灵狐尾焰 / 赤雀双翼（画在身体后方）。
    ctx.globalAlpha = 0.88;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.2;
    if (b.kind === 'hu') {
      ctx.fillStyle = pal.violet;
      for (const ang of [-2.4, -Math.PI, 2.4]) {
        ctx.beginPath();
        ctx.ellipse(
          Math.cos(ang) * (r * 0.9),
          Math.sin(ang) * (r * 0.9),
          r * 0.62,
          r * 0.28,
          ang,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.stroke();
      }
    } else if (b.kind === 'que') {
      ctx.fillStyle = pal.fire;
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.ellipse(
          side * r * 0.92,
          0,
          r * 0.65,
          r * 0.32,
          side * 0.45,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.stroke();
      }
    }
    // 灵兽本体。
    ctx.fillStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    // 物种特征饰纹。
    if (b.kind === 'baihu') {
      ctx.fillStyle = pal.paper;
      ctx.beginPath();
      ctx.moveTo(-r * 0.65, -r * 0.55);
      ctx.lineTo(-r * 0.95, -r * 1.15);
      ctx.lineTo(-r * 0.25, -r * 0.85);
      ctx.moveTo(r * 0.65, -r * 0.55);
      ctx.lineTo(r * 0.95, -r * 1.15);
      ctx.lineTo(r * 0.25, -r * 0.85);
      ctx.fill();
      ctx.stroke();
    } else if (b.kind === 'lu') {
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.4;
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.35, -r * 0.8);
        ctx.lineTo(side * r * 0.72, -r * 1.45);
        ctx.moveTo(side * r * 0.55, -r * 1.12);
        ctx.lineTo(side * r * 0.95, -r * 1.18);
        ctx.stroke();
      }
    } else if (b.kind === 'gui') {
      ctx.strokeStyle = pal.paper;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(r * 0.58, 0);
      ctx.lineTo(0, r * 0.65);
      ctx.lineTo(-r * 0.58, 0);
      ctx.closePath();
      ctx.stroke();
    } else if (b.kind === 'yuan') {
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, -r * 0.1, r * 0.55, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    // 灵动双眼。
    const look = rad(f.p.face);
    ctx.fillStyle = pal.paper;
    for (const side of SIDES) {
      ctx.beginPath();
      ctx.arc(
        Math.cos(look) * r * 0.26 +
          side * r * 0.28 * Math.cos(look + Math.PI / 2),
        Math.sin(look) * r * 0.26 +
          side * r * 0.28 * Math.sin(look + Math.PI / 2),
        1.4,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMarks(f) {
    for (const m of f.marks) {
      const x = toPx(m.x);
      const y = toPx(m.y);
      const k = 1 - f.markT / 50;
      const r = toPx(content.foes[m.kind].radius * SCALE);
      ctx.save();
      ctx.strokeStyle = pal.red;
      ctx.globalAlpha = 0.35 + k * 0.4;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.4 + k * 0.8), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + 4, y);
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x, y + 4);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBits() {
    bits.age();
    floats.age();
    trail.age();
    if (bits.length) ctx.save();
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits.items[i];
      const k = b.life / b.max;
      if (b.kind === 'spark') {
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.9;
        b.vy *= 0.9;
        ctx.globalAlpha = k * 0.8;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size * k + 0.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.save();
      if (b.kind === 'blot') {
        ctx.globalAlpha = k * 0.35;
        ctx.fillStyle = b.color || pal.ink;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size * (1.6 - k * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'slash') {
        // 踏影连斩残影弧光。
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.a);
        ctx.globalAlpha = k * 0.85;
        ctx.strokeStyle = b.color || pal.violet;
        ctx.lineCap = 'round';
        ctx.lineWidth = 4.2 * k + 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, b.size * (0.82 + (1 - k) * 0.25), -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = pal.paper;
        ctx.lineWidth = 1.6 * k + 0.6;
        ctx.beginPath();
        ctx.arc(0, 0, b.size * (0.86 + (1 - k) * 0.25), -0.85, 0.85);
        ctx.stroke();
        ctx.restore();
      } else if (b.kind === 'voidNova') {
        // 归墟星爆：暗星玄紫冲击波环 + 八芒星辉光芒（减动效模式下定格渐变扩散圈）。
        const prog = reduced ? 0.85 : 1 - k;
        const radLen = b.size + prog * (b.spread - b.size);
        ctx.fillStyle = pal.ink;
        ctx.globalAlpha = k * 0.2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = b.color || pal.violet;
        ctx.globalAlpha = k * 0.88;
        ctx.lineWidth = 4.2 * k + 1.4;
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = k * 0.72;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen * 0.72, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const rot = reduced ? 0 : prog * 0.6;
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = k * 0.65;
        ctx.lineWidth = 1.4;
        for (let rIdx = 0; rIdx < 8; rIdx++) {
          const ang = rot + (rIdx * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(
            b.x + Math.cos(ang) * radLen * 0.22,
            b.y + Math.sin(ang) * radLen * 0.22,
          );
          ctx.lineTo(
            b.x + Math.cos(ang) * radLen * 0.96,
            b.y + Math.sin(ang) * radLen * 0.96,
          );
          ctx.stroke();
        }
      } else if (b.kind === 'dummyRipple') {
        // 心魔木桩受击浮光玉涟漪：减动效模式下定格柔光环。
        const prog = reduced ? 0.35 : 1 - k;
        const radLen = b.size + prog * (b.spread - b.size);
        ctx.strokeStyle = b.color || pal.jade;
        ctx.globalAlpha = k * 0.72;
        ctx.lineWidth = 2.2 * k + 0.8;
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = pal.gold;
        ctx.globalAlpha = k * 0.45;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen * 0.76, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (b.kind === 'ring') {
        ctx.globalAlpha = k * 0.6;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size + (1 - k) * (b.spread || 70), 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'bolt') {
        // 九霄雷印落雷：自天而降的紫金锯齿雷弧。
        ctx.globalAlpha = k * 0.92;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x + 6, b.y - 96);
        ctx.lineTo(b.x - 9, b.y - 62);
        ctx.lineTo(b.x + 8, b.y - 34);
        ctx.lineTo(b.x - 4, b.y - 12);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = pal.paper;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (b.kind === 'lotus') {
        // 青莲护体：八瓣青莲法阵向周身绽开。
        const radLen = b.size + (1 - k) * 76;
        ctx.globalAlpha = k * 0.65;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, radLen, 0, Math.PI * 2);
        ctx.stroke();
        for (let pIdx = 0; pIdx < 8; pIdx++) {
          const ang = (pIdx * Math.PI) / 4 + (1 - k) * 0.6;
          ctx.beginPath();
          ctx.ellipse(
            b.x + Math.cos(ang) * radLen * 0.55,
            b.y + Math.sin(ang) * radLen * 0.55,
            radLen * 0.28,
            radLen * 0.12,
            ang,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (bits.length) ctx.restore();
    if (!floats.length) return;
    ctx.save();
    ctx.font = `600 11px ${pal.serif}`;
    ctx.textAlign = 'center';
    for (let i = floats.length - 1; i >= 0; i--) {
      const t = floats.items[i];
      if (!reduced) t.y -= 0.45;
      ctx.globalAlpha = Math.min(1, t.life / 15);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  function bar(x, y, w, h, value, max, color, text) {
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = pal.ink;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, (w * Math.max(0, value)) / max, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (text) {
      ctx.fillStyle = pal.ink;
      ctx.font = `600 11px ${pal.serif}`;
      ctx.textAlign = 'left';
      ctx.fillText(text, x + 4, y + h - 3);
    }
  }

  function drawHud(f) {
    const p = f.p;
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    if (!externalHud) {
      const w = Math.min(170, view.w * 0.42);
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = pal.paper;
      ctx.fillRect(6, 6, w + 12, 40);
      bar(12, 11, w, 14, p.hp, p.maxHp, pal.red, labels.hp(p.hp, p.maxHp));
      bar(
        12,
        28,
        w,
        12,
        p.mp,
        p.maxMp,
        pal.ice,
        labels.mp(Math.floor(p.mp / 100)),
      );
      const boss = f.foes.find((e) => content.foes[e.kind].ai === 'boss');
      ctx.font = `600 12px ${pal.serif}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.ink;
      if (boss && !hideBossBar) {
        const bw = Math.min(280, view.w - 40);
        const bx = (view.w - bw) / 2;
        const by = view.h - 24;
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = pal.paper;
        ctx.fillRect(bx - 6, by - 20, bw + 12, 38);
        ctx.globalAlpha = 1;
        ctx.fillStyle = boss.phase > 0 ? pal.red : pal.ink;
        ctx.textAlign = 'center';
        const title =
          boss.phase > 0 && labels.enraged
            ? `${labels.foe(boss.kind)} · ${labels.enraged}`
            : labels.foe(boss.kind);
        ctx.fillText(title, view.w / 2, by - 6);
        bar(
          bx,
          by,
          bw,
          13,
          boss.hp,
          boss.maxHp,
          pal.red,
          `${Math.max(boss.hp, 0)}/${boss.maxHp}`,
        );
      } else if (!boss) {
        const shown = Math.min(
          f.wave + (f.marks.length > 0 ? 1 : 0),
          f.waves.length,
        );
        const left = f.foes.length + f.marks.length;
        const text =
          left > 0 && labels.waveLeft
            ? labels.waveLeft(Math.max(shown, 1), f.waves.length, left)
            : labels.wave(Math.max(shown, 1), f.waves.length);
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = pal.paper;
        const tw = ctx.measureText(text).width;
        ctx.fillRect(view.w - tw - 18, 6, tw + 12, 22);
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.ink;
        ctx.fillText(text, view.w - 12, 22);
      }
    }
    if (view.follow) {
      // 屏外的敌人：在画面边上朝它的方向画一个朱砂小三角；首领标得更醒目。
      const cx = view.w / 2;
      const cy = view.h / 2;
      for (const e of f.foes) {
        const sx = (toPx(e.x) - view.camX) * view.zoom;
        const sy = (toPx(e.y) - view.camY) * view.zoom;
        if (sx >= 0 && sx <= view.w && sy >= 0 && sy <= view.h) continue;
        const isBoss = content.foes[e.kind]?.ai === 'boss';
        const tip = isBoss ? 11 : 8;
        const wing = isBoss ? 9 : 7;
        const a = Math.atan2(sy - cy, sx - cx);
        const k = Math.min(
          Math.abs((cx - 14) / (Math.cos(a) || 1e-6)),
          Math.abs((cy - 14) / (Math.sin(a) || 1e-6)),
        );
        const ex = cx + Math.cos(a) * k;
        const ey = cy + Math.sin(a) * k;
        ctx.globalAlpha = isBoss ? 0.95 : 0.85;
        ctx.fillStyle = pal.red;
        ctx.beginPath();
        ctx.moveTo(ex + Math.cos(a) * tip, ey + Math.sin(a) * tip);
        ctx.lineTo(
          ex + Math.cos(a + 2.4) * wing,
          ey + Math.sin(a + 2.4) * wing,
        );
        ctx.lineTo(
          ex + Math.cos(a - 2.4) * wing,
          ey + Math.sin(a - 2.4) * wing,
        );
        ctx.closePath();
        ctx.fill();
        if (isBoss) {
          ctx.fillStyle = pal.gold;
          ctx.beginPath();
          ctx.arc(ex, ey, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    if (hurtFlash > 0) {
      ctx.globalAlpha = hurtFlash * 0.35;
      ctx.strokeStyle = pal.red;
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, view.w - 10, view.h - 10);
      hurtFlash = Math.max(0, hurtFlash - 0.08);
    }
    ctx.restore();
  }

  function draw(f, events) {
    clock++;
    if (events.length) absorb(f, events);
    layout(f);
    if (room === null || roomZoom !== view.zoom) paintRoom(f);
    const sx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    shake = Math.max(0, shake - 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const s = view.zoom * view.dpr;
    ctx.setTransform(s, 0, 0, s, (-view.camX + sx) * s, (-view.camY + sy) * s);
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.drawImage(
      room,
      (-view.camX + sx) * view.zoom,
      (-view.camY + sy) * view.zoom,
      room.width / view.dpr,
      room.height / view.dpr,
    );
    ctx.restore();
    drawMarks(f);
    drawStrikes(f);
    for (const d of f.drops) drawDrop(d);
    drawTethers(f);
    for (const e of f.foes) drawFoe(e, f);
    drawPlayer(f);
    drawBeast(f);
    for (const sh of f.shots) drawShot(sh);
    drawBits();
    drawHud(f);
  }

  return {
    view,
    resize,
    draw,
    setReducedMotion,
    setLabels(next) {
      labels = next;
    },
    refreshPalette() {
      pal = readPalette(canvas);
      room = null;
    },
  };
}
