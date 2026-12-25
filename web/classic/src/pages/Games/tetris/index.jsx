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

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { UNSAFE_NavigationContext, useNavigate } from 'react-router-dom';
import { Button, Empty, Modal, Spin } from '@douyinfe/semi-ui';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronsDown,
  Flag,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../../helpers';
import { UserContext } from '../../../context/User';
import {
  ACTION,
  HEIGHT,
  InputRecorder,
  LOCK_DELAY,
  MAX_LOCK_RESETS,
  MAX_TICKS,
  PIECE_CELLS,
  PREVIEW_SIZE,
  TICKS_PER_SECOND,
  TetrisGame,
  WIDTH,
} from './engine';
import {
  playSkillFeedback,
  playTimeNote,
  rewardsLeftText,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skill';
import {
  AchievementToast,
  Floaters,
  SoundToggle,
  spawnBurst,
  triggerScreenShake,
  useFloaters,
} from '../common/effects';
import {
  recordGameVisit,
  setActiveGameUserId,
  setGameCalendar,
} from '../common/gameAchievements';
import { playSound } from '../common/sound';
import { withTurnstile } from '../common/api';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import '../games.css';
import './tetris.css';

const TICK_MS = 1000 / TICKS_PER_SECOND;
// 页面卡顿或切回前台时，一帧最多补推 0.25 秒，多出的时间直接丢弃：游戏内时长只会慢于真实时间，
// 服务端据此拒绝快于真实时间的记录。
const MAX_FRAME_MS = 250;
// 按住左右键 10 帧后开始连续移动，之后每 2 帧一格；按住下键每 2 帧软降一格。
const DAS_TICKS = 10;
const ARR_TICKS = 2;
const SOFT_DROP_TICKS = 2;

const CELL = 30;
const PREVIEW_CELL = 16;
const PREVIEW_SLOT_HEIGHT = PREVIEW_CELL * 3;
const PREVIEW_WIDTH = PREVIEW_CELL * 5;
// 依次为 I O T S Z J L，沿用各方块约定俗成的色相，取游戏中心共用的配色。
const PIECE_COLORS = [
  '#06b6d4',
  '#f59e0b',
  '#8b5cf6',
  '#10b981',
  '#f43f5e',
  '#3b82f6',
  '#f97316',
];

// 按 KeyboardEvent.code 匹配，不受输入法和键盘布局影响。
const KEY_BINDINGS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowUp: 'rotateCW',
  KeyW: 'rotateCW',
  KeyX: 'rotateCW',
  KeyQ: 'rotateCCW',
  KeyZ: 'rotateCCW',
  ControlLeft: 'rotateCCW',
  ControlRight: 'rotateCCW',
  Space: 'hardDrop',
  KeyE: 'hold',
  KeyC: 'hold',
  ShiftLeft: 'hold',
  ShiftRight: 'hold',
};

const PRESS_ACTIONS = {
  rotateCW: ACTION.ROTATE_CW,
  rotateCCW: ACTION.ROTATE_CCW,
  hardDrop: ACTION.HARD_DROP,
  hold: ACTION.HOLD,
};

const ILLUSTRATION_SIZE = { width: 150, height: 150 };

// 按下一个控制键：单次操作排到下一帧执行；左右和下键同时开始计算按住的帧数，由 advanceTick 自动重复。
function pressControl(run, control, sourceId = control) {
  if (control === 'left' || control === 'right') {
    if (run.heldSources[control].has(sourceId)) return;
    run.heldSources[control].add(sourceId);
    if (run.held[control]) return;
    run.held[control] = true;
    const dir = control === 'left' ? -1 : 1;
    run.shift = { dir, ticks: 0 };
    run.pending.push(dir < 0 ? ACTION.LEFT : ACTION.RIGHT);
    return;
  }
  if (control === 'down') {
    if (run.heldSources.down.has(sourceId)) return;
    run.heldSources.down.add(sourceId);
    if (run.softDrop.held) return;
    run.softDrop = { held: true, ticks: 0 };
    run.pending.push(ACTION.SOFT_DROP);
    return;
  }
  run.pending.push(PRESS_ACTIONS[control]);
}

// 松开一个控制键。松开当前方向时另一个方向仍按着，就改为向那一边移动。
function releaseControl(run, control, sourceId = control) {
  if (control === 'down') {
    run.heldSources.down.delete(sourceId);
    if (run.heldSources.down.size === 0) {
      run.softDrop = { held: false, ticks: 0 };
    }
    return;
  }
  if (control !== 'left' && control !== 'right') return;
  run.heldSources[control].delete(sourceId);
  if (run.heldSources[control].size > 0) return;
  run.held[control] = false;
  const dir = control === 'left' ? -1 : 1;
  if (run.shift.dir !== dir) return;
  const other = control === 'left' ? 'right' : 'left';
  if (!run.held[other]) {
    run.shift = { dir: 0, ticks: 0 };
    return;
  }
  run.shift = { dir: -dir, ticks: 0 };
  run.pending.push(-dir < 0 ? ACTION.LEFT : ACTION.RIGHT);
}

function releaseAllControls(run, touchPointers = null) {
  run.pending = [];
  run.held = { left: false, right: false };
  run.heldSources = { left: new Set(), right: new Set(), down: new Set() };
  run.shift = { dir: 0, ticks: 0 };
  run.softDrop = { held: false, ticks: 0 };
  touchPointers?.clear();
}

// 推进一帧：先执行这一帧新按下的操作，再加上按住键的自动重复，全部写进上传给服务端的操作记录。
function advanceTick(run) {
  const actions = run.pending.splice(0);
  const { shift, softDrop } = run;
  if (shift.dir !== 0) {
    shift.ticks++;
    if (
      shift.ticks >= DAS_TICKS &&
      (shift.ticks - DAS_TICKS) % ARR_TICKS === 0
    ) {
      actions.push(shift.dir < 0 ? ACTION.LEFT : ACTION.RIGHT);
    }
  }
  if (softDrop.held) {
    softDrop.ticks++;
    if (softDrop.ticks % SOFT_DROP_TICKS === 0) {
      actions.push(ACTION.SOFT_DROP);
    }
  }
  for (const action of actions) {
    run.recorder.record(run.game.ticks, action);
  }
  run.game.tick(actions);
}

// 按设备像素比设置画布分辨率并清空，返回按 CSS 像素绘制的上下文。
function prepareCanvas(canvas, width, height) {
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== width * ratio || canvas.height !== height * ratio) {
    canvas.width = width * ratio;
    canvas.height = height * ratio;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

// 方块画成圆角小块，顶部一道高光，与游戏中心其他游戏的图标块一致。
function drawCell(ctx, x, y, size, color, alpha) {
  const radius = size * 0.2;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, size - 2, size - 2, radius);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, size - 2, Math.max(2, Math.round(size * 0.2)), [
    radius,
    radius,
    0,
    0,
  ]);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function createFx() {
  return {
    particles: [],
    flashRows: [],
    combo: 0,
    backToBack: false,
    lastActionWasRotate: false,
    shakeY: 0,
  };
}

function spawnClearParticles(fx, clearedRows, boardSnapshot) {
  for (const row of clearedRows) {
    fx.flashRows.push({
      row,
      timer: 14,
      maxTimer: 14,
      isTetris: clearedRows.length >= 4,
    });
    for (let col = 0; col < WIDTH; col++) {
      const cell = boardSnapshot[row]?.[col] || 0;
      const color = cell > 0 ? PIECE_COLORS[cell - 1] : '#f8fafc';
      for (let i = 0; i < 3; i++) {
        const angle = (Math.random() - 0.5) * Math.PI * 1.4 - Math.PI / 2;
        const speed = 1.4 + Math.random() * 3.4;
        fx.particles.push({
          x: (col + 0.5) * CELL + (Math.random() - 0.5) * 10,
          y: (row + 0.5) * CELL + (Math.random() - 0.5) * 8,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.6,
          size: 3 + Math.random() * 4,
          color,
          life: 24 + Math.floor(Math.random() * 14),
          maxLife: 38,
        });
      }
    }
  }
}

function spawnDropSparks(fx, cells, color) {
  for (const [col, row] of cells) {
    for (let i = 0; i < 2; i++) {
      fx.particles.push({
        x: (col + 0.5) * CELL + (Math.random() - 0.5) * 12,
        y: (row + 0.9) * CELL,
        vx: (Math.random() - 0.5) * 2.2,
        vy: -0.6 - Math.random() * 1.6,
        size: 2 + Math.random() * 2.5,
        color,
        life: 14 + Math.floor(Math.random() * 8),
        maxLife: 22,
      });
    }
  }
}

function stepFx(fx) {
  if (!fx) return;
  if (fx.shakeY > 0.1) {
    fx.shakeY *= 0.72;
  } else {
    fx.shakeY = 0;
  }
  for (let i = fx.flashRows.length - 1; i >= 0; i--) {
    fx.flashRows[i].timer--;
    if (fx.flashRows[i].timer <= 0) fx.flashRows.splice(i, 1);
  }
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.16;
    p.life--;
    if (p.life <= 0) fx.particles.splice(i, 1);
  }
}

// 画出盘面、落点虚影、当前方块、落地锁定进度反馈与消行特效；game 为空时只画网格。
function drawBoard(canvas, game, fx) {
  const width = WIDTH * CELL;
  const height = HEIGHT * CELL;
  const ctx = prepareCanvas(canvas, width, height);
  if (fx && fx.shakeY > 0) {
    ctx.translate(0, fx.shakeY);
  }
  ctx.strokeStyle = 'rgba(127, 127, 127, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let col = 1; col < WIDTH; col++) {
    ctx.moveTo(col * CELL + 0.5, 0);
    ctx.lineTo(col * CELL + 0.5, height);
  }
  for (let row = 1; row < HEIGHT; row++) {
    ctx.moveTo(0, row * CELL + 0.5);
    ctx.lineTo(width, row * CELL + 0.5);
  }
  ctx.stroke();
  if (!game) return;

  game.board.forEach((line, row) => {
    line.forEach((cell, col) => {
      if (cell !== 0) {
        drawCell(ctx, col * CELL, row * CELL, CELL, PIECE_COLORS[cell - 1], 1);
      }
    });
  });

  if (fx) {
    for (const flash of fx.flashRows) {
      const alpha = flash.timer / flash.maxTimer;
      ctx.fillStyle = flash.isTetris
        ? `rgba(251, 191, 36, ${alpha * 0.72})`
        : `rgba(255, 255, 255, ${alpha * 0.65})`;
      ctx.fillRect(0, flash.row * CELL, width, CELL);
    }
  }

  if (!game.over) {
    const color = PIECE_COLORS[game.piece];
    const ghostY = game.ghostY();
    const grounded = ghostY === game.y;
    const lockProgress = grounded
      ? Math.min(1, game.lockTimer / LOCK_DELAY)
      : 0;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    for (const [x, y] of game.cells(ghostY)) {
      ctx.beginPath();
      ctx.roundRect(
        x * CELL + 1.5,
        y * CELL + 1.5,
        CELL - 3,
        CELL - 3,
        CELL * 0.2,
      );
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const [x, y] of game.cells()) {
      drawCell(ctx, x * CELL, y * CELL, CELL, color, 1);
      if (grounded) {
        // 落地后随锁定计时递增高亮脉冲，让玩家直观感受到贴地微调的剩余窗口。
        const pulse =
          0.18 + lockProgress * 0.42 + Math.sin(game.ticks * 0.45) * 0.08;
        ctx.save();
        ctx.globalAlpha = Math.max(0.08, Math.min(0.75, pulse));
        ctx.fillStyle = lockProgress > 0.72 ? '#fda4af' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(
          x * CELL + 1,
          y * CELL + 1,
          CELL - 2,
          CELL - 2,
          CELL * 0.2,
        );
        ctx.fill();
        ctx.restore();
      }
    }

    if (grounded) {
      const barMargin = 10;
      const barWidth = width - barMargin * 2;
      const barHeight = 5;
      const barY = height - 10;
      const remain = Math.max(0, 1 - lockProgress);
      const resetsLeft = Math.max(0, MAX_LOCK_RESETS - game.lockResets);

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
      ctx.beginPath();
      ctx.roundRect(barMargin - 4, barY - 12, barWidth + 8, 20, 6);
      ctx.fill();

      // 剩余可重置次数小点（最多 15 颗）
      const pipGap = 4;
      const pipWidth =
        (barWidth - pipGap * (MAX_LOCK_RESETS - 1)) / MAX_LOCK_RESETS;
      for (let i = 0; i < MAX_LOCK_RESETS; i++) {
        const active = i < resetsLeft;
        ctx.fillStyle = active
          ? resetsLeft <= 4
            ? '#f59e0b'
            : '#38bdf8'
          : 'rgba(148, 163, 184, 0.25)';
        ctx.beginPath();
        ctx.roundRect(
          barMargin + i * (pipWidth + pipGap),
          barY - 8,
          pipWidth,
          3.5,
          2,
        );
        ctx.fill();
      }

      // 锁定倒计时进度条
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.beginPath();
      ctx.roundRect(barMargin, barY, barWidth, barHeight, 3);
      ctx.fill();

      if (remain > 0) {
        ctx.fillStyle =
          lockProgress > 0.75
            ? '#f43f5e'
            : lockProgress > 0.45
              ? '#f59e0b'
              : '#10b981';
        ctx.beginPath();
        ctx.roundRect(barMargin, barY, barWidth * remain, barHeight, 3);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  if (fx && fx.particles.length > 0) {
    ctx.save();
    for (const p of fx.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.restore();
  }
}

// 在竖排的格位里逐个居中画出方块，暂存区与预览队列共用；负数表示空位。
function drawPreview(canvas, pieces, slots, dimmed) {
  const ctx = prepareCanvas(canvas, PREVIEW_WIDTH, PREVIEW_SLOT_HEIGHT * slots);
  pieces.forEach((piece, index) => {
    if (piece < 0) return;
    const cells = PIECE_CELLS[piece][0];
    const xs = cells.map(([x]) => x);
    const ys = cells.map(([, y]) => y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const spanX = Math.max(...xs) - minX + 1;
    const spanY = Math.max(...ys) - minY + 1;
    const offsetX = (PREVIEW_WIDTH - spanX * PREVIEW_CELL) / 2;
    const offsetY =
      index * PREVIEW_SLOT_HEIGHT +
      (PREVIEW_SLOT_HEIGHT - spanY * PREVIEW_CELL) / 2;
    for (const [x, y] of cells) {
      drawCell(
        ctx,
        offsetX + (x - minX) * PREVIEW_CELL,
        offsetY + (y - minY) * PREVIEW_CELL,
        PREVIEW_CELL,
        PIECE_COLORS[piece],
        dimmed ? 0.35 : 1,
      );
    }
  });
}

const formatNumber = (value) => Number(value || 0).toLocaleString();

function isTSpinPlacement(board, piece, x, y, lastActionWasRotate) {
  if (piece !== 2 || !lastActionWasRotate) return false;
  const cx = x + 1;
  const cy = y + 1;
  const corners = [
    [cx - 1, cy - 1],
    [cx + 1, cy - 1],
    [cx - 1, cy + 1],
    [cx + 1, cy + 1],
  ];
  let blocked = 0;
  for (const [col, row] of corners) {
    if (
      col < 0 ||
      col >= WIDTH ||
      row < 0 ||
      row >= HEIGHT ||
      board[row][col] !== 0
    ) {
      blocked++;
    }
  }
  return blocked >= 3;
}

// 一帧推进之后和上一帧比较，给这一帧发生的事配上音效、特效与飘字：移动、旋转、暂存、落下、消行、连击、T-Spin 与升级。
// 只读取引擎状态，不改动引擎与上传的操作记录。
function tickFeedback(previous, game, fx, float, t, hadHardDrop, preBoard) {
  if (game.pieces !== previous.pieces) {
    const cleared = game.lines - previous.lines;
    const lock = game.lastLock || previous;
    const isTSpin =
      preBoard &&
      isTSpinPlacement(
        preBoard,
        lock.piece,
        lock.x,
        lock.y,
        lock.rotated ?? fx.lastActionWasRotate,
      );

    if (hadHardDrop) {
      fx.shakeY = 3.5;
      const dropCells = PIECE_CELLS[lock.piece][lock.rotation].map(
        ([cx, cy]) => [lock.x + cx, lock.ghostY + cy],
      );
      spawnDropSparks(fx, dropCells, PIECE_COLORS[lock.piece]);
    }

    if (cleared > 0) {
      fx.combo++;
      const difficult = cleared >= 4 || isTSpin;
      const b2b = difficult && fx.backToBack;
      fx.backToBack = difficult;

      // 找出刚刚消除的行号用于精准闪烁与粒子碎裂
      if (preBoard) {
        const merged = preBoard.map((row) => row.slice());
        const lockY = lock.ghostY;
        for (const [cx, cy] of PIECE_CELLS[lock.piece][lock.rotation]) {
          const r = lockY + cy;
          const c = lock.x + cx;
          if (r >= 0 && r < HEIGHT && c >= 0 && c < WIDTH) {
            merged[r][c] = lock.piece + 1;
          }
        }
        const clearedRows = [];
        for (let r = 0; r < HEIGHT; r++) {
          if (merged[r].every((v) => v !== 0)) clearedRows.push(r);
        }
        spawnClearParticles(fx, clearedRows, merged);
      }

      const names = [t('单消'), t('双消'), t('三消'), t('四消！')];
      const label = isTSpin
        ? t('T旋转 {{lines}}', { lines: names[cleared - 1] })
        : names[cleared - 1];
      const pitch = Math.min(1.5, 1 + (fx.combo - 1) * 0.08);
      playSound(difficult || fx.combo >= 2 ? 'combo' : 'clear', { pitch });
      if (cleared >= 4 || isTSpin) {
        triggerScreenShake(null, cleared >= 4 ? 'heavy' : 'normal');
        spawnBurst({
          count: cleared >= 4 ? 28 : 16,
          colors: ['#22d3ee', '#fbbf24', '#a855f7', '#ffffff'],
        });
      }
      float(`${label} +${formatNumber(game.score - previous.score)}`, {
        y: 45,
        kind: difficult ? 'gold' : 'gain',
      });
      if (b2b) {
        float(t('连续全消！'), { y: 36, kind: 'gold' });
      }
      if (fx.combo >= 2) {
        float(t('{{count}} 连击!', { count: fx.combo }), {
          y: 54,
          kind: 'gold',
        });
      }
    } else {
      fx.combo = 0;
      if (isTSpin) {
        playSound('sparkle');
        float(t('T旋转！'), { y: 45, kind: 'gold' });
      } else {
        playSound(hadHardDrop ? 'drop' : 'place');
      }
    }
    fx.lastActionWasRotate = false;
    if (game.level > previous.level) {
      playSound('levelUp');
      float(t('升到 {{level}} 级', { level: game.level }), {
        y: 28,
        kind: 'gold',
      });
    }
  } else if (game.hold !== previous.hold) {
    fx.lastActionWasRotate = false;
    playSound('click');
  } else if (game.rotation !== previous.rotation) {
    fx.lastActionWasRotate = true;
    playSound('rotate');
  } else if (game.x !== previous.x) {
    fx.lastActionWasRotate = false;
    playSound('move');
  } else if (game.y !== previous.y) {
    fx.lastActionWasRotate = false;
  }
  return {
    pieces: game.pieces,
    lines: game.lines,
    score: game.score,
    level: game.level,
    hold: game.hold,
    piece: game.piece,
    rotation: game.rotation,
    x: game.x,
    y: game.y,
    ghostY: game.over ? game.y : game.ghostY(),
  };
}

const Tetris = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id || 0;
  const boardRef = useRef(null);
  const holdRef = useRef(null);
  const nextRef = useRef(null);
  // 当前一局的全部可变状态：引擎、操作记录与按键状态。渲染循环直接读写它，不经过 React 状态。
  const runRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState('');
  const [rule, setRule] = useState(null);
  const [symbol, setSymbol] = useState('');
  const [phase, setPhase] = useState('idle');
  const [stats, setStats] = useState({ score: 0, lines: 0, level: 1 });
  const [result, setResult] = useState(null);
  const [submitError, setSubmitError] = useState('');
  // 开局人机验证：每局用一个新令牌。
  const turnstile = usePlayTurnstile(rule?.play_turnstile);
  // 结束、离开的确认框打开期间忽略游戏按键，免得在确认框后面按 P 继续玩。
  const confirmingRef = useRef(false);
  const touchPointersRef = useRef(new Map());
  useEffect(() => () => touchPointersRef.current.clear(), []);
  const [floaters, float] = useFloaters();
  const replay = usePendingReplay('tetris', {
    snapshot: () => {
      const run = runRef.current;
      return run && !run.submitted && run.game.ticks > 0
        ? {
            session_id: run.sessionId,
            ticks: run.game.ticks,
            inputs: run.recorder.inputs,
          }
        : null;
    },
    onSettled: (data) => setRule((previous) => ({ ...previous, ...data })),
  });
  const sendReplay = replay.send;

  useEffect(() => {
    setActiveGameUserId(userId);
    const load = async () => {
      try {
        const res = await API.get('/api/game/tetris');
        if (res.data.success) {
          setGameCalendar(res.data.data);
          recordGameVisit('tetris', userId);
        }
        if (!res.data.success) {
          setUnavailable(res.data.message);
          return;
        }
        // rule 是游戏页信息：领奖规则 rule、今日进度 progress、最高分 best_score 等。
        setRule(res.data.data);
        setSymbol(res.data.data.symbol || '');
      } catch (error) {
        // 被风控封禁的 IP 收到 403，显示服务端给出的原因。
        setUnavailable(
          error?.response?.data?.message || t('加载失败，请刷新重试'),
        );
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [t, userId]);

  // 还没开局或放弃本局后，画出空盘面。
  useEffect(() => {
    if (phase !== 'idle' || !boardRef.current) return;
    drawBoard(boardRef.current, null);
    drawPreview(holdRef.current, [], 1, false);
    drawPreview(nextRef.current, [], PREVIEW_SIZE, false);
  }, [loading, rule, phase]);

  const submitResult = useCallback(async () => {
    const run = runRef.current;
    if (!run || run.submitting || run.submitted) return;
    run.submitting = true;
    releaseAllControls(run, touchPointersRef.current);
    setPhase('submitting');
    setSubmitError('');
    const response = await sendReplay({
      session_id: run.sessionId,
      ticks: run.game.ticks,
      inputs: run.recorder.inputs,
    });
    run.submitting = false;
    if (runRef.current !== run) return;
    if (response.network || response.limited) {
      setSubmitError(response.error);
      setPhase('error');
      return;
    }
    run.submitted = true;
    if (response.error) {
      setResult({ rejected: response.error });
    } else {
      const data = response.data;
      const newRecord = data.score > 0 && data.score > run.previousBest;
      setResult({
        ...data,
        lines: data.detail?.lines || 0,
        level: data.detail?.level || 1,
        over: run.game.over,
        localScore: run.game.score,
        newRecord,
      });
      playSkillFeedback(data, newRecord);
      setRule((previous) => ({ ...previous, ...data }));
    }
    setPhase('result');
  }, [sendReplay]);

  const startGame = async () => {
    if (!turnstile.ready || phase === 'starting') return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    setPhase('starting');
    // 令牌只能用一次，无论开局成败都换一个新的。
    const token = turnstile.take();
    try {
      const res = await API.post(
        withTurnstile('/api/game/tetris/start', token),
      );
      if (!res.data.success) {
        showError(res.data.message);
        setPhase('idle');
        return;
      }
      const { session_id: sessionId, seed } = res.data.data;
      runRef.current = {
        sessionId,
        game: new TetrisGame(seed),
        recorder: new InputRecorder(),
        pending: [],
        held: { left: false, right: false },
        heldSources: { left: new Set(), right: new Set(), down: new Set() },
        shift: { dir: 0, ticks: 0 },
        softDrop: { held: false, ticks: 0 },
        fx: createFx(),
        previousBest: rule?.best_score || 0,
      };
      replay.beginSession(sessionId);
      playSound('start');
      setStats({ score: 0, lines: 0, level: 1 });
      setResult(null);
      // 开始按钮保留焦点时，空格键会再次触发它。
      document.activeElement?.blur?.();
      setPhase('playing');
    } catch (error) {
      setPhase('idle');
    }
  };

  const pauseGame = useCallback(() => {
    if (runRef.current)
      releaseAllControls(runRef.current, touchPointersRef.current);
    else touchPointersRef.current.clear();
    setPhase((current) => (current === 'playing' ? 'paused' : current));
  }, []);

  // 暂停后弹出确认框，确认框关闭前游戏按键不起作用。
  const confirmWhilePaused = useCallback(
    (options) => {
      pauseGame();
      confirmingRef.current = true;
      Modal.confirm({
        ...options,
        afterClose: () => {
          confirmingRef.current = false;
        },
      });
    },
    [pauseGame],
  );

  const endGame = () => {
    confirmWhilePaused({
      title: t('结束本局'),
      content: t('结束后按当前成绩结算，不能继续。'),
      onOk: () => {
        submitResult();
      },
    });
  };

  // 对局进行中离开本页，先保存录像供返回后提交：返回按钮、顶栏和侧栏的站内链接、浏览器的后退与前进都先确认一次。
  // 站点用的是 BrowserRouter，没有 useBlocker，对局期间由这里接管路由的跳转；浏览器后退、前进时地址已经变了，
  // 先把本页压回去，确认离开再退到玩家要去的那一页。刷新和关闭页面由 beforeunload 确认。
  const inProgress = phase === 'playing' || phase === 'paused';
  useEffect(() => {
    if (!inProgress) return undefined;
    const { push, replace, go } = navigator;
    const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    let leaving = false;
    const confirmLeave = (leave) => {
      if (confirmingRef.current) return;
      confirmWhilePaused({
        title: t('离开游戏'),
        content: t('本局尚未结算，离开后可返回这里恢复提交。'),
        onOk: () => {
          leaving = true;
          leave();
        },
      });
    };
    navigator.push = (...args) => confirmLeave(() => push(...args));
    navigator.replace = (...args) => confirmLeave(() => replace(...args));
    navigator.go = (delta) => confirmLeave(() => go(delta));
    const onPopState = () => {
      if (leaving) return;
      push(here);
      confirmLeave(() => go(-1));
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      navigator.push = push;
      navigator.replace = replace;
      navigator.go = go;
      window.removeEventListener('popstate', onPopState);
    };
  }, [inProgress, navigator, confirmWhilePaused, t]);

  // 渲染循环：按真实时间以每秒 60 帧推进，游戏结束或到达时长上限时提交结算。
  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const run = runRef.current;
    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    let previousHold = '';
    let previousNext = '';
    let previewsResized = true;
    let feedback = tickFeedback({}, run.game, run.fx, () => {}, t, false, null);
    const onResize = () => {
      previewsResized = true;
    };
    window.addEventListener('resize', onResize);
    const loop = (now) => {
      elapsed += Math.min(now - last, MAX_FRAME_MS);
      last = now;
      const { game, fx } = run;
      while (elapsed >= TICK_MS && !game.over && game.ticks < MAX_TICKS) {
        const hadHardDrop = run.pending.includes(ACTION.HARD_DROP);
        const preBoard = game.board.map((row) => row.slice());
        advanceTick(run);
        elapsed -= TICK_MS;
        feedback = tickFeedback(
          feedback,
          game,
          fx,
          float,
          t,
          hadHardDrop,
          preBoard,
        );
        stepFx(fx);
      }
      drawBoard(boardRef.current, game, fx);
      const holdKey = `${game.hold}:${game.holdUsed}`;
      if (holdKey !== previousHold || previewsResized) {
        drawPreview(holdRef.current, [game.hold], 1, game.holdUsed);
        previousHold = holdKey;
      }
      const preview = game.preview();
      const nextKey = preview.join(',');
      if (nextKey !== previousNext || previewsResized) {
        drawPreview(nextRef.current, preview, PREVIEW_SIZE, false);
        previousNext = nextKey;
      }
      previewsResized = false;
      setStats((previous) =>
        previous.score === game.score &&
        previous.lines === game.lines &&
        previous.level === game.level
          ? previous
          : { score: game.score, lines: game.lines, level: game.level },
      );
      if (game.over || game.ticks >= MAX_TICKS) {
        submitResult();
        return;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [phase, submitResult, float, t]);

  useEffect(() => {
    if (phase !== 'playing' && phase !== 'paused') return undefined;
    const onKeyDown = (event) => {
      if (confirmingRef.current) return;
      if ((event.code === 'KeyP' || event.code === 'Escape') && !event.repeat) {
        event.preventDefault();
        setPhase((current) => (current === 'playing' ? 'paused' : 'playing'));
        releaseAllControls(runRef.current, touchPointersRef.current);
        return;
      }
      const control = KEY_BINDINGS[event.code];
      if (!control) return;
      event.preventDefault();
      if (event.repeat || phase !== 'playing') return;
      pressControl(runRef.current, control, event.code);
    };
    const onKeyUp = (event) => {
      const control = KEY_BINDINGS[event.code];
      if (!control) return;
      event.preventDefault();
      releaseControl(runRef.current, control, event.code);
    };
    // 切到别的窗口或标签页时自动暂停，暂停期间盘面被遮住。
    const onVisibilityChange = () => {
      if (document.hidden) pauseGame();
    };
    // 游戏进行中关闭或刷新页面时先保存检查点，并让浏览器确认一次。
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', pauseGame);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', pauseGame);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [phase, pauseGame]);

  // 一局刚结束时玩家常常还在按方向键和空格，这些键不能把页面滚走；焦点在按钮上时保留按钮自己的行为。
  useEffect(() => {
    if (phase === 'idle' || phase === 'playing' || phase === 'paused') {
      return undefined;
    }
    const onKeyDown = (event) => {
      if (KEY_BINDINGS[event.code] && event.target === document.body) {
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase]);

  if (loading || unavailable) {
    return (
      <div className='games-page'>
        <div className='games-container game-page tetris-page'>
          {loading ? (
            <Spin spinning size='large' />
          ) : (
            <Empty
              image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
              darkModeImage={
                <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
              }
              title={unavailable}
            >
              <Button onClick={() => navigate('/games')}>
                {t('返回游戏中心')}
              </Button>
            </Empty>
          )}
        </div>
      </div>
    );
  }

  const ruleText = skillRuleSummary(rule, t, symbol, t('分数'));
  const leftText = rewardsLeftText(rule.rule, rule.progress, t);
  const timeNote = playTimeNote(rule.rule, rule.progress, t);
  const rewardMessage =
    result && !result.rejected ? skillResultMessage(result, t, symbol) : null;

  const waitingTurnstile = !turnstile.ready;
  let turnstileHint = '';
  if (turnstile.failed) {
    turnstileHint = t('人机验证加载失败，请刷新页面重试');
  } else if (waitingTurnstile) {
    turnstileHint = t(
      '开局前需要完成人机验证，需要操作时验证框会出现在页面下方',
    );
  }

  let overlay = null;
  if (phase === 'idle') {
    overlay = (
      <div className='tetris-overlay'>
        <div className='tetris-overlay-title'>{t('俄罗斯方块')}</div>
        <p className='tetris-overlay-text'>{ruleText}</p>
        <Button
          theme='solid'
          size='large'
          icon={<Play size={16} />}
          disabled={waitingTurnstile || replay.pending.length > 0}
          onClick={startGame}
        >
          {t('开始游戏')}
        </Button>
        {turnstileHint && (
          <div className='tetris-overlay-note'>{turnstileHint}</div>
        )}
      </div>
    );
  } else if (phase === 'starting' || phase === 'submitting') {
    overlay = (
      <div className='tetris-overlay'>
        <Spin size='large' />
        <p className='tetris-overlay-text'>
          {phase === 'starting' ? t('正在开局…') : t('正在结算…')}
        </p>
      </div>
    );
  } else if (phase === 'paused') {
    overlay = (
      <div className='tetris-overlay tetris-overlay-solid'>
        <div className='tetris-overlay-title'>{t('已暂停')}</div>
        <Button
          theme='solid'
          icon={<Play size={16} />}
          onClick={() => setPhase('playing')}
        >
          {t('继续游戏')}
        </Button>
        <Button icon={<Flag size={16} />} onClick={endGame}>
          {t('结束本局')}
        </Button>
      </div>
    );
  } else if (phase === 'error') {
    overlay = (
      <div className='tetris-overlay'>
        <div className='tetris-overlay-title'>{t('结算未完成')}</div>
        <p className='tetris-overlay-text'>{submitError}</p>
        <Button theme='solid' onClick={submitResult}>
          {t('重新提交')}
        </Button>
        <Button
          onClick={() => {
            replay.release();
            runRef.current = null;
            setPhase('idle');
          }}
        >
          {t('稍后恢复提交')}
        </Button>
      </div>
    );
  } else if (phase === 'result') {
    overlay = (
      <div className='tetris-overlay'>
        {result.rejected ? (
          <>
            <div className='tetris-overlay-title'>{t('本局未能结算')}</div>
            <p className='tetris-overlay-text'>{result.rejected}</p>
          </>
        ) : (
          <>
            <div className='tetris-overlay-title'>
              {result.over ? t('游戏结束') : t('本局结束')}
            </div>
            {result.newRecord && (
              <div className='tetris-record'>
                <Trophy size={14} />
                {t('新纪录')}
              </div>
            )}
            <div className='tetris-result-score'>
              {formatNumber(result.score)}
            </div>
            <div className='tetris-overlay-text'>
              {t('消除 {{lines}} 行 · 等级 {{level}}', {
                lines: result.lines,
                level: result.level,
              })}
            </div>
            <div
              className={
                result.reward > 0
                  ? 'tetris-result-reward is-earned'
                  : 'tetris-result-reward'
              }
            >
              {rewardMessage.text}
            </div>
            {rewardMessage.note && (
              <div className='tetris-overlay-note'>{rewardMessage.note}</div>
            )}
            {result.score !== result.localScore && (
              <div className='tetris-overlay-note'>
                {t('成绩以服务器重放结果为准')}
              </div>
            )}
          </>
        )}
        <Button
          theme='solid'
          size='large'
          icon={<Play size={16} />}
          disabled={waitingTurnstile || replay.pending.length > 0}
          onClick={startGame}
        >
          {t('再来一局')}
        </Button>
        {turnstileHint && (
          <div className='tetris-overlay-note'>{turnstileHint}</div>
        )}
      </div>
    );
  }

  const touchControls = [
    ['left', <ArrowLeft size={22} />, t('左移')],
    ['down', <ArrowDown size={22} />, t('软降')],
    ['right', <ArrowRight size={22} />, t('右移')],
    ['hardDrop', <ChevronsDown size={22} />, t('硬降')],
    ['rotateCCW', <RotateCcw size={22} />, t('逆时针旋转')],
    ['rotateCW', <RotateCw size={22} />, t('顺时针旋转')],
    ['hold', <Archive size={22} />, t('暂存')],
  ];

  return (
    <div className='games-page'>
      <div className='games-glow' aria-hidden />
      <div className='games-container game-page tetris-page'>
        <div className='tetris-topbar'>
          <Button
            theme='borderless'
            icon={<ArrowLeft size={16} />}
            onClick={() => navigate('/games')}
          >
            {t('游戏中心')}
          </Button>
          <h1 className='tetris-title'>{t('俄罗斯方块')}</h1>
          <SoundToggle />
        </div>

        <PendingReplay replay={replay} />
        <div className='tetris-layout'>
          <div className='tetris-panel tetris-left'>
            <div className='tetris-box'>
              <div className='tetris-box-label'>{t('暂存')}</div>
              <canvas ref={holdRef} className='tetris-preview' />
            </div>
            <div className='tetris-box tetris-stats'>
              <div>
                <span>{t('分数')}</span>
                <strong>{formatNumber(stats.score)}</strong>
              </div>
              <div>
                <span>{t('消除行数')}</span>
                <strong>{stats.lines}</strong>
              </div>
              <div>
                <span>{t('等级')}</span>
                <strong>{stats.level}</strong>
              </div>
              <div>
                <span>{t('最高分')}</span>
                <strong>{formatNumber(rule.best_score)}</strong>
              </div>
            </div>
          </div>

          <div className='tetris-board'>
            <canvas ref={boardRef} />
            <Floaters items={floaters} />
            {overlay}
          </div>

          <div className='tetris-panel tetris-right'>
            <div className='tetris-box'>
              <div className='tetris-box-label'>{t('下一个')}</div>
              <canvas ref={nextRef} className='tetris-preview' />
            </div>
            <div className='tetris-box'>
              <div className='tetris-box-label'>{t('今日奖励')}</div>
              <div className='tetris-reward-value'>
                {rule.progress?.earned_today || 0}
                <span>{symbol}</span>
              </div>
              <div className='tetris-reward-rule'>{leftText}</div>
              {timeNote && <div className='tetris-reward-rule'>{timeNote}</div>}
              <div className='tetris-reward-rule'>{ruleText}</div>
            </div>
            {phase === 'playing' && (
              <div className='tetris-actions'>
                <Button icon={<Pause size={14} />} onClick={pauseGame}>
                  {t('暂停')}
                </Button>
                <Button icon={<Flag size={14} />} onClick={endGame}>
                  {t('结束本局')}
                </Button>
              </div>
            )}
            <div className='tetris-box tetris-keys'>
              <div className='tetris-box-label'>{t('操作说明')}</div>
              <ul>
                <li>
                  <span>
                    <kbd>A</kbd>
                    <kbd>D</kbd>
                    <kbd>←</kbd>
                    <kbd>→</kbd>
                  </span>
                  {t('左右移动')}
                </li>
                <li>
                  <span>
                    <kbd>S</kbd>
                    <kbd>↓</kbd>
                  </span>
                  {t('软降')}
                </li>
                <li>
                  <span>
                    <kbd>{t('空格')}</kbd>
                  </span>
                  {t('硬降')}
                </li>
                <li>
                  <span>
                    <kbd>W</kbd>
                    <kbd>↑</kbd>
                    <kbd>X</kbd>
                  </span>
                  {t('顺时针旋转')}
                </li>
                <li>
                  <span>
                    <kbd>Q</kbd>
                    <kbd>Z</kbd>
                    <kbd>Ctrl</kbd>
                  </span>
                  {t('逆时针旋转')}
                </li>
                <li>
                  <span>
                    <kbd>E</kbd>
                    <kbd>C</kbd>
                    <kbd>Shift</kbd>
                  </span>
                  {t('暂存')}
                </li>
                <li>
                  <span>
                    <kbd>P</kbd>
                    <kbd>Esc</kbd>
                  </span>
                  {t('暂停')}
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className='tetris-touch'>
          {touchControls.map(([control, icon, label]) => (
            <button
              key={control}
              type='button'
              className='tetris-touch-button'
              aria-label={label}
              onPointerDown={(event) => {
                event.preventDefault();
                if (
                  phase !== 'playing' ||
                  touchPointersRef.current.has(event.pointerId)
                )
                  return;
                touchPointersRef.current.set(event.pointerId, control);
                event.currentTarget.setPointerCapture?.(event.pointerId);
                pressControl(
                  runRef.current,
                  control,
                  `touch:${event.pointerId}`,
                );
              }}
              onPointerUp={(event) => {
                if (touchPointersRef.current.get(event.pointerId) !== control)
                  return;
                touchPointersRef.current.delete(event.pointerId);
                if (runRef.current)
                  releaseControl(
                    runRef.current,
                    control,
                    `touch:${event.pointerId}`,
                  );
              }}
              onPointerCancel={(event) => {
                if (touchPointersRef.current.get(event.pointerId) !== control)
                  return;
                touchPointersRef.current.delete(event.pointerId);
                if (runRef.current)
                  releaseControl(
                    runRef.current,
                    control,
                    `touch:${event.pointerId}`,
                  );
              }}
              onContextMenu={(event) => event.preventDefault()}
            >
              {icon}
            </button>
          ))}
        </div>

        {/* 平时不可见，Cloudflare 需要玩家操作时才在这里展开。 */}
        {turnstile.required && (
          <div className='tetris-turnstile'>{turnstile.widget}</div>
        )}
      </div>
      <AchievementToast />
    </div>
  );
};

export default Tetris;
