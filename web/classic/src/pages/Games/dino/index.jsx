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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Modal, Spin } from '@douyinfe/semi-ui';
import { ArrowDown, ArrowUp, Flag, Pause, Play, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameMetaMap } from '../../../constants';
import { useActualTheme } from '../../../context/Theme';
import GameLayout from '../common/GameLayout';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { formatNumber, gamePost, withTurnstile } from '../common/api';
import {
  ReplayRunControls,
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import {
  Floaters,
  spawnBurst,
  triggerScreenShake,
  useFloaters,
} from '../common/effects';
import { playSound } from '../common/sound';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import {
  BASE_SPEED,
  DINO_DUCK_HEIGHT,
  DINO_DUCK_WIDTH,
  DINO_HEIGHT,
  DINO_WIDTH,
  DINO_X,
  DinoGame,
  GROUND_Y,
  HUMAN_PRESS_LIMIT,
  INPUT_DUCK,
  INPUT_JUMP,
  INPUT_NONE,
  InputRecorder,
  MAX_TICKS,
  SCALE,
  SCREEN_HEIGHT,
  SCREEN_WIDTH,
  TICKS_PER_SECOND,
} from './engine';
import './dino.css';

const START_URL = '/api/game/dino/start';
const TICK_MS = 1000 / TICKS_PER_SECOND;
const MAX_FRAME_MS = 250;

const JUMP_KEYS = ['Space', 'ArrowUp', 'KeyW'];
const DUCK_KEYS = ['ArrowDown', 'KeyS'];
const PAUSE_KEYS = ['KeyP', 'Escape'];

const CLOUDS = [
  [90, 42, 1.0],
  [275, 28, 0.8],
  [470, 52, 1.15],
];

const STARS = [
  [64, 28, 1.4],
  [148, 46, 1.0],
  [230, 22, 1.6],
  [318, 38, 1.1],
  [410, 24, 1.5],
  [512, 44, 1.2],
  [566, 26, 1.0],
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpHex(hexA, hexB, t) {
  const pa = parseInt(hexA.slice(1), 16);
  const pb = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((pa >> 16) & 255, (pb >> 16) & 255, t));
  const g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t));
  const b = Math.round(lerp(pa & 255, pb & 255, t));
  return `rgb(${r}, ${g}, ${b})`;
}

// 根据分数计算昼夜系数：0 为晴朗白昼，1 为星夜。每 700 分切换一次，60 分平滑过渡。
function nightFactor(score, isDarkTheme) {
  const base = isDarkTheme ? 0.35 : 0;
  const cycle = score % 1400;
  let phase = 0;
  if (cycle >= 640 && cycle < 700) {
    phase = (cycle - 640) / 60;
  } else if (cycle >= 700 && cycle < 1340) {
    phase = 1;
  } else if (cycle >= 1340) {
    phase = 1 - (cycle - 1340) / 60;
  }
  return Math.max(base, phase);
}

function prepareCanvas(canvas, width, height) {
  const ratio =
    (window.devicePixelRatio || 1) * ((canvas.clientWidth || width) / width);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

function drawCactus(ctx, x, y, w, h, kind, night) {
  const main = lerpHex('#15803d', '#34d399', night * 0.55);
  const shade = lerpHex('#166534', '#059669', night * 0.55);
  const stems = kind === 2 ? 2 : kind === 3 ? 3 : 1;
  const stemW = Math.max(8, Math.floor(w / stems) - 3);

  for (let i = 0; i < stems; i++) {
    const sx = x + i * (stemW + 3) + (stems === 1 ? (w - stemW) / 2 : 1);
    const sh = i === 1 && stems === 3 ? h - 6 : h - (i % 2) * 5;
    const sy = y + (h - sh);
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.roundRect(sx, sy, stemW, sh, [stemW / 2, stemW / 2, 2, 2]);
    ctx.fill();

    // 左右小枝杈
    if (stems === 1 || i === 0) {
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.roundRect(sx - 5, sy + sh * 0.34, 6, 4, 2);
      ctx.roundRect(sx - 5, sy + sh * 0.18, 4, sh * 0.2, 2);
      ctx.fill();
    }
    if (stems === 1 || i === stems - 1) {
      ctx.fillStyle = main;
      ctx.beginPath();
      ctx.roundRect(sx + stemW - 1, sy + sh * 0.44, 6, 4, 2);
      ctx.roundRect(sx + stemW + 1, sy + sh * 0.26, 4, sh * 0.22, 2);
      ctx.fill();
    }
  }
}

function drawBird(ctx, x, y, w, h, ticks, night) {
  const wingUp = Math.floor(ticks / 10) % 2 === 0;
  const bodyColor = lerpHex('#7c2d12', '#fb923c', night * 0.7);
  const wingColor = lerpHex('#c2410c', '#fdba74', night * 0.7);
  ctx.save();
  ctx.translate(x, y);
  // 喙与头
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.48);
  ctx.lineTo(12, h * 0.24);
  ctx.lineTo(16, h * 0.56);
  ctx.closePath();
  ctx.fill();
  // 躯干与尾
  ctx.beginPath();
  ctx.ellipse(w * 0.55, h * 0.56, w * 0.34, h * 0.22, -0.08, 0, Math.PI * 2);
  ctx.fill();
  // 扇动翅膀
  ctx.fillStyle = wingColor;
  ctx.beginPath();
  if (wingUp) {
    ctx.moveTo(w * 0.34, h * 0.48);
    ctx.lineTo(w * 0.56, 0);
    ctx.lineTo(w * 0.76, h * 0.5);
  } else {
    ctx.moveTo(w * 0.34, h * 0.58);
    ctx.lineTo(w * 0.52, h);
    ctx.lineTo(w * 0.76, h * 0.58);
  }
  ctx.closePath();
  ctx.fill();
  // 眼睛
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(10, h * 0.42, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDino(ctx, game, night) {
  const x = DINO_X;
  const y = game ? game.y / SCALE : GROUND_Y - DINO_HEIGHT;
  const ducking = game?.ducking || false;
  const over = game?.over || false;
  const ticks = game?.ticks || 0;
  const onGround = game ? game.onGround : true;
  const body = lerpHex('#059669', '#34d399', night * 0.65);
  const belly = lerpHex('#a7f3d0', '#d1fae5', night * 0.5);
  const dark = lerpHex('#065f46', '#047857', night * 0.5);

  ctx.save();
  if (ducking) {
    const w = DINO_DUCK_WIDTH;
    const h = DINO_DUCK_HEIGHT;
    // 低身冲刺躯干
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 4, w - 12, h - 10, 6);
    ctx.fill();
    // 前伸头部
    ctx.beginPath();
    ctx.roundRect(x + w - 18, y, 18, 13, 4);
    ctx.fill();
    // 尾巴
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 7);
    ctx.lineTo(x - 7, y + 3);
    ctx.lineTo(x + 4, y + 13);
    ctx.closePath();
    ctx.fill();
    // 腹部高光
    ctx.fillStyle = belly;
    ctx.fillRect(x + 10, y + 13, 18, 4);
    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + w - 8, y + 5, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(x + w - 7.3, y + 5, 1.1, 0, Math.PI * 2);
    ctx.fill();
    // 交替奔跑的脚
    ctx.fillStyle = dark;
    const step = Math.floor(ticks / 5) % 2;
    ctx.fillRect(x + 12, y + h - 6, 5, step === 0 ? 6 : 3);
    ctx.fillRect(x + 24, y + h - 6, 5, step === 1 ? 6 : 3);
  } else {
    const w = DINO_WIDTH;
    const h = DINO_HEIGHT;
    // 尾巴
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 20);
    ctx.lineTo(x - 6, y + 14);
    ctx.lineTo(x + 4, y + 29);
    ctx.closePath();
    ctx.fill();
    // 躯干
    ctx.beginPath();
    ctx.roundRect(x + 3, y + 15, w - 10, h - 22, 6);
    ctx.fill();
    // 头部
    ctx.beginPath();
    ctx.roundRect(x + 11, y, 22, 16, 5);
    ctx.fill();
    // 小前爪
    ctx.fillStyle = dark;
    ctx.fillRect(x + w - 9, y + 22, 7, 3);
    // 腹部
    ctx.fillStyle = belly;
    ctx.beginPath();
    ctx.roundRect(x + 15, y + 19, 8, 12, 3);
    ctx.fill();
    // 眼睛(撞上后变 X 眼)
    if (over) {
      ctx.strokeStyle = '#fef2f2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 18, y + 4);
      ctx.lineTo(x + 23, y + 9);
      ctx.moveTo(x + 23, y + 4);
      ctx.lineTo(x + 18, y + 9);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + 20, y + 6, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(x + 20.8, y + 6, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 腿部奔跑动画
    ctx.fillStyle = dark;
    const step = onGround && ticks > 0 ? Math.floor(ticks / 6) % 2 : -1;
    ctx.fillRect(x + 8, y + h - 8, 5, step === 0 ? 5 : 8);
    ctx.fillRect(x + 18, y + h - 8, 5, step === 1 ? 5 : 8);
  }
  ctx.restore();
}

function drawScene(canvas, game, particles, bestScore, isDarkTheme) {
  if (!canvas) return;
  const ctx = prepareCanvas(canvas, SCREEN_WIDTH, SCREEN_HEIGHT);
  const ticks = game?.ticks || 0;
  const score = game?.score || 0;
  const distPx = (game?.distance || 0) / SCALE;
  const night = nightFactor(score, isDarkTheme);

  // 天空渐变
  const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  skyGrad.addColorStop(0, lerpHex('#bae6fd', '#0f172a', night));
  skyGrad.addColorStop(1, lerpHex('#fef3c7', '#1e293b', night));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, SCREEN_WIDTH, GROUND_Y);

  // 太阳 / 月亮与星辰
  if (night > 0.25) {
    ctx.fillStyle = `rgba(248, 250, 252, ${Math.min(1, (night - 0.25) * 1.2)})`;
    for (const [sx, sy, sr] of STARS) {
      const twinkle = 0.65 + 0.35 * Math.sin(ticks * 0.08 + sx);
      ctx.globalAlpha = twinkle * night;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 弯月
    ctx.fillStyle = `rgba(254, 249, 195, ${night})`;
    ctx.beginPath();
    ctx.arc(520, 42, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lerpHex('#bae6fd', '#0f172a', night);
    ctx.beginPath();
    ctx.arc(526, 39, 11, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = `rgba(253, 224, 71, ${1 - night * 2})`;
    ctx.beginPath();
    ctx.arc(520, 42, 15, 0, Math.PI * 2);
    ctx.fill();
  }

  // 飘动云朵
  ctx.fillStyle =
    night > 0.5 ? 'rgba(148, 163, 184, 0.16)' : 'rgba(255, 255, 255, 0.78)';
  for (const [cx, cy, size] of CLOUDS) {
    const span = SCREEN_WIDTH + 120;
    const x = ((((cx - distPx * 0.12) % span) + span) % span) - 60;
    ctx.beginPath();
    ctx.arc(x, cy, 11 * size, 0, Math.PI * 2);
    ctx.arc(x + 13 * size, cy - 5 * size, 14 * size, 0, Math.PI * 2);
    ctx.arc(x + 28 * size, cy, 10 * size, 0, Math.PI * 2);
    ctx.fill();
  }

  // 远景沙丘剪影
  ctx.fillStyle = lerpHex('#fde68a', '#334155', night);
  const duneOffset = (distPx * 0.25) % 240;
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  for (let x = -duneOffset - 120; x <= SCREEN_WIDTH + 240; x += 240) {
    ctx.quadraticCurveTo(x + 60, GROUND_Y - 22, x + 120, GROUND_Y);
    ctx.quadraticCurveTo(x + 180, GROUND_Y - 14, x + 240, GROUND_Y);
  }
  ctx.lineTo(SCREEN_WIDTH, GROUND_Y);
  ctx.closePath();
  ctx.fill();

  // 沙漠地面
  ctx.fillStyle = lerpHex('#f3d5a5', '#1e293b', night);
  ctx.fillRect(0, GROUND_Y, SCREEN_WIDTH, SCREEN_HEIGHT - GROUND_Y);
  ctx.fillStyle = lerpHex('#d97706', '#475569', night);
  ctx.fillRect(0, GROUND_Y, SCREEN_WIDTH, 2);

  // 滚动碎石纹理
  ctx.fillStyle = lerpHex(
    'rgba(146, 64, 14, 0.26)',
    'rgba(148, 163, 184, 0.28)',
    night,
  );
  const pebbleOffset = distPx % 48;
  for (let x = -pebbleOffset; x < SCREEN_WIDTH + 48; x += 48) {
    ctx.fillRect(x, GROUND_Y + 8, 12, 2);
    ctx.fillRect(x + 22, GROUND_Y + 15, 7, 2);
    ctx.fillRect(x + 36, GROUND_Y + 10, 4, 2);
  }

  // 障碍物
  for (const obs of game?.obstacles || []) {
    const ox = obs.x / SCALE;
    const oy = obs.y / SCALE;
    const ow = obs.width / SCALE;
    const oh = obs.height / SCALE;
    if (obs.kind < 4) {
      drawCactus(ctx, ox, oy, ow, oh, obs.kind, night);
    } else {
      drawBird(ctx, ox, oy, ow, oh, ticks, night);
    }
  }

  // 扬尘粒子
  for (const p of particles) {
    ctx.fillStyle = `rgba(${night > 0.5 ? '203,213,225' : '180,120,60'}, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 恐龙
  drawDino(ctx, game, night);

  // 顶部 HUD：最高分、当前分、速度倍率
  const speedRatio = ((game?.speed || BASE_SPEED) / BASE_SPEED).toFixed(1);
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle =
    night > 0.5 ? 'rgba(226, 232, 240, 0.72)' : 'rgba(71, 85, 105, 0.78)';
  const hiText = `HI ${String(Math.max(bestScore, score)).padStart(5, '0')}`;
  const scoreText = String(score).padStart(5, '0');
  ctx.fillText(
    `${speedRatio}x   ${hiText}   ${scoreText}`,
    SCREEN_WIDTH - 14,
    24,
  );
}

function finishPayload(run) {
  return {
    session_id: run.sessionId,
    ticks: run.game.ticks,
    events: run.recorder.events,
  };
}

const Dino = () => {
  const { t } = useTranslation();
  const meta = getGameMetaMap(t).dino;
  const { loading, unavailable, info, patch, reload } = useGameInfo('dino');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const isDark = useActualTheme() === 'dark';

  const [phase, setPhase] = useState('idle');
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(null);
  const [touchState, setTouchState] = useState({ jump: false, duck: false });
  const canvasRef = useRef(null);
  const runRef = useRef(null);
  const keysRef = useRef({ jump: new Set(), duck: new Set() });
  const touchRef = useRef({ jump: false, duck: false, swipeStartY: null });
  const isDarkRef = useRef(isDark);
  const confirmingRef = useRef(false);
  const mountedRef = useRef(false);
  const [floaters, float] = useFloaters();

  const replay = usePendingReplay('dino', {
    snapshot: () => {
      const run = runRef.current;
      return run && !run.submitted && run.game.ticks > 0
        ? finishPayload(run)
        : null;
    },
    onSettled: () => reload(true),
  });
  const sendReplay = replay.send;
  const symbol = info?.symbol || '';
  const running = phase === 'ready' || phase === 'playing';
  const active = running || phase === 'paused';

  const submit = useCallback(async () => {
    const run = runRef.current;
    if (!run || run.submitting || run.submitted) return;
    run.submitting = true;
    setPhase('submitting');
    const response = await sendReplay(finishPayload(run));
    run.submitting = false;
    if (!mountedRef.current || runRef.current !== run) return;
    if (response.network || response.limited) {
      setPhase('error');
      return;
    }
    run.submitted = true;
    if (response.error) {
      setResult({ rejected: response.error });
      setPhase('result');
      return;
    }
    const data = response.data;
    const newRecord = data.score > 0 && data.score > run.previousBest;
    setResult({
      ...data,
      over: run.game.over,
      localScore: run.game.score,
      newRecord,
    });
    playSkillFeedback(data, newRecord);
    patch({
      balance: data.balance,
      progress: data.progress,
      best_score: data.best_score,
    });
    setPhase('result');
  }, [patch, sendReplay]);

  const pause = useCallback(() => {
    keysRef.current.jump.clear();
    keysRef.current.duck.clear();
    touchRef.current.jump = false;
    touchRef.current.duck = false;
    setTouchState({ jump: false, duck: false });
    setPhase((current) => (current === 'playing' ? 'paused' : current));
  }, []);

  const triggerJump = useCallback(() => {
    const run = runRef.current;
    if (!run || run.game.over) return;
    run.queuedJump = true;
    setPhase((current) => (current === 'ready' ? 'playing' : current));
  }, []);

  const start = async () => {
    if (phase === 'starting' || !turnstile.ready) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    setPhase('starting');
    setNotice(null);
    const response = await gamePost(
      withTurnstile(START_URL, turnstile.take()),
      {},
      t,
    );
    if (!mountedRef.current) return;
    if (response.error) {
      setNotice({ kind: 'error', text: response.error });
      setPhase(result ? 'result' : 'idle');
      return;
    }
    keysRef.current.jump.clear();
    keysRef.current.duck.clear();
    touchRef.current = { jump: false, duck: false, swipeStartY: null };
    runRef.current = {
      sessionId: response.data.session_id,
      game: new DinoGame(response.data.seed),
      recorder: new InputRecorder(),
      queuedJump: false,
      elapsed: 0,
      particles: [],
      lastMilestone: 0,
      previousBest: info?.best_score || 0,
    };
    replay.beginSession(response.data.session_id);
    setResult(null);
    document.activeElement?.blur?.();
    setPhase('ready');
  };

  const endGame = () => {
    pause();
    confirmingRef.current = true;
    Modal.confirm({
      title: t('结束本局'),
      content: t('结束后按当前成绩结算，不能继续。'),
      onOk: () => submit(),
      afterClose: () => {
        confirmingRef.current = false;
      },
    });
  };

  const abandon = () => {
    replay.release();
    runRef.current = null;
    setPhase('idle');
    reload(true);
  };

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  // 60 FPS 固定步长主循环
  useEffect(() => {
    if (!running) return undefined;
    const run = runRef.current;
    let frame = 0;
    let last = performance.now();

    const spawnDust = (count, spreadY = 3) => {
      for (let i = 0; i < count; i++) {
        run.particles.push({
          x: DINO_X + 6 + Math.random() * 14,
          y: GROUND_Y - 2 - Math.random() * spreadY,
          vx: -1.8 - Math.random() * 1.8,
          vy: -0.4 - Math.random() * 1.4,
          r: 1.5 + Math.random() * 2,
          alpha: 0.75,
        });
      }
    };

    const loop = (now) => {
      const { game } = run;
      // 准备时间不参与回放，首次起跳只消费第 0 帧。
      if (!game.started) {
        run.elapsed = run.queuedJump ? TICK_MS : 0;
      } else {
        run.elapsed += Math.min(now - last, MAX_FRAME_MS);
      }
      last = now;

      while (run.elapsed >= TICK_MS && !game.over && game.ticks < MAX_TICKS) {
        run.elapsed -= TICK_MS;
        const jumpPressed =
          run.queuedJump ||
          keysRef.current.jump.size > 0 ||
          touchRef.current.jump;
        const duckPressed =
          keysRef.current.duck.size > 0 || touchRef.current.duck;
        run.queuedJump = false;

        let mask = INPUT_NONE;
        if (jumpPressed) mask |= INPUT_JUMP;
        if (duckPressed) mask |= INPUT_DUCK;

        const wasOnGround = game.onGround;
        const prevJumps = game.jumps;
        run.recorder.record(game.ticks, mask);
        game.tick(mask);

        if (game.jumps > prevJumps) {
          playSound('flap');
          spawnDust(6, 4);
        } else if (!wasOnGround && game.onGround) {
          playSound('drop');
          spawnDust(7, 3);
        } else if (game.onGround && game.ticks % 12 === 0) {
          spawnDust(1, 2);
        }

        const milestone = Math.floor(game.score / 100);
        if (milestone > run.lastMilestone) {
          run.lastMilestone = milestone;
          playSound('levelUp');
          float(`${milestone * 100}`, { x: 18, y: 22 });
          if (milestone % 5 === 0) {
            spawnBurst({
              count: 22,
              colors: ['#fbbf24', '#34d399', '#38bdf8', '#ffffff'],
            });
          }
        }
        if (game.over) {
          playSound('hit');
          triggerScreenShake(null, 'heavy');
        }

        // 更新扬尘粒子
        for (const p of run.particles) {
          p.x += p.vx;
          p.y += p.vy;
          p.alpha -= 0.04;
        }
        run.particles = run.particles.filter((p) => p.alpha > 0.02);
      }

      drawScene(
        canvasRef.current,
        game,
        run.particles,
        run.previousBest,
        isDarkRef.current,
      );
      if (game.over || game.ticks >= MAX_TICKS) {
        submit();
        return;
      }
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [running, submit, float]);

  // 静止画面重绘
  useEffect(() => {
    if (loading || running) return undefined;
    const draw = () =>
      drawScene(
        canvasRef.current,
        runRef.current?.game,
        runRef.current?.particles || [],
        info?.best_score || 0,
        isDark,
      );
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [loading, running, phase, isDark, info?.best_score]);

  // 键盘控制：Space/↑/W 跳跃，↓/S 下蹲/速降，P/Esc 暂停
  useEffect(() => {
    if (phase === 'idle') return undefined;
    const onKeyDown = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const isJump = JUMP_KEYS.includes(event.code);
      const isDuck = DUCK_KEYS.includes(event.code);
      const isPause = PAUSE_KEYS.includes(event.code);
      if (!isJump && !isDuck && !isPause) return;

      if (!active) {
        if (event.target === document.body) event.preventDefault();
        return;
      }
      if (
        event.target.closest?.('input, textarea, select, [contenteditable]')
      ) {
        return;
      }
      event.preventDefault();
      if (confirmingRef.current) return;

      if (isJump) {
        keysRef.current.jump.add(event.code);
        if (!event.repeat && running) triggerJump();
        return;
      }
      if (isDuck) {
        keysRef.current.duck.add(event.code);
        return;
      }
      if (event.repeat) return;
      if (event.code === 'KeyP' && phase === 'paused') {
        setPhase('playing');
        return;
      }
      pause();
    };

    const onKeyUp = (event) => {
      keysRef.current.jump.delete(event.code);
      keysRef.current.duck.delete(event.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [phase, active, running, triggerJump, pause]);

  // 切后台自动暂停，离开页面提醒
  useEffect(() => {
    if (!active) return undefined;
    const onVisibilityChange = () => {
      if (document.hidden) pause();
    };
    const onBeforeUnload = (event) => {
      if (!runRef.current?.game.ticks) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('blur', pause);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', pause);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [active, pause]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  let message = notice;
  if (!message) {
    if (phase === 'error') {
      message = {
        kind: 'error',
        text: t('网络异常，结算没有完成，可以重新提交'),
      };
    } else if (phase === 'result') {
      message = result.rejected
        ? { kind: 'error', text: result.rejected }
        : skillResultMessage(result, t, symbol);
    } else if (active || phase === 'submitting') {
      message = {
        kind: '',
        text: t('按空格 / ↑ / W 跳跃，按住 ↓ / S 下蹲或空中速降'),
      };
    } else {
      message = {
        kind: '',
        text: skillRuleSummary(info, t, symbol, meta.scoreName),
      };
    }
  }

  let overlay = null;
  if (phase === 'ready') {
    overlay = (
      <div className='dino-overlay is-hint'>
        <div className='dino-overlay-title'>{t('准备起跑')}</div>
        <div className='dino-overlay-text'>
          {t('点击画面或按空格起跳，计时从第一跳开始')}
        </div>
      </div>
    );
  } else if (phase === 'paused') {
    overlay = (
      <div className='dino-overlay'>
        <div className='dino-overlay-title'>{t('已暂停')}</div>
      </div>
    );
  } else if (phase === 'submitting') {
    overlay = (
      <div className='dino-overlay'>
        <Spin />
        <div className='dino-overlay-text'>{t('正在结算…')}</div>
      </div>
    );
  } else if (phase === 'error') {
    overlay = (
      <div className='dino-overlay'>
        <div className='dino-overlay-title'>{t('结算未完成')}</div>
      </div>
    );
  } else if (phase === 'result' && result.rejected) {
    overlay = (
      <div className='dino-overlay'>
        <div className='dino-overlay-title'>{t('本局未能结算')}</div>
      </div>
    );
  } else if (phase === 'result') {
    overlay = (
      <div className='dino-overlay is-result'>
        <div className='dino-overlay-title'>
          {result.over ? t('游戏结束') : t('本局结束')}
        </div>
        {result.newRecord && (
          <div className='dino-record'>
            <Trophy size={14} />
            {t('新纪录')}
          </div>
        )}
        <div className='dino-overlay-score'>{formatNumber(result.score)}</div>
        <div className='dino-overlay-text'>{meta.scoreName}</div>
        {result.score !== result.localScore && (
          <div className='dino-overlay-text'>
            {t('成绩以服务器重放结果为准')}
          </div>
        )}
      </div>
    );
  }

  let controls = null;
  if (running) {
    controls = (
      <Button
        icon={<Pause size={14} />}
        disabled={phase === 'ready'}
        onClick={pause}
      >
        {t('暂停')}
      </Button>
    );
  } else if (phase === 'paused') {
    controls = (
      <>
        <Button
          theme='solid'
          icon={<Play size={14} />}
          onClick={() => setPhase('playing')}
        >
          {t('继续游戏')}
        </Button>
        <Button icon={<Flag size={14} />} onClick={endGame}>
          {t('结束本局')}
        </Button>
      </>
    );
  } else if (phase !== 'submitting' && replay.pending.length === 0) {
    controls = (
      <ReplayRunControls
        phase={phase}
        info={info}
        turnstile={turnstile}
        onStart={start}
        onResubmit={submit}
        onAbandon={abandon}
      />
    );
  }

  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('空格、↑、W 或点击画面起跳，第一跳开始计时'),
              t('按住 ↓ 或 S 可低身躲避中空翼龙，在空中按住可快速落地'),
              t('速度会随时间逐渐加快，每 700 分切换昼夜天色'),
              t('P 或 Esc 暂停；1 秒内按键超过 {{limit}} 次将判定为脚本', {
                limit: HUMAN_PRESS_LIMIT,
              }),
            ]}
          />
        </SideBox>
      }
    />
  );

  return (
    <GameLayout
      title={meta.name}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
      className='dino-page'
    >
      <PendingReplay replay={replay} />
      <div className='games-stage'>
        <div
          className={running ? 'dino-board is-running' : 'dino-board'}
          onPointerDown={(event) => {
            if (!running || event.isPrimary === false) return;
            event.preventDefault();
            touchRef.current.swipeStartY = event.clientY;
            triggerJump();
          }}
          onPointerMove={(event) => {
            if (!running || touchRef.current.swipeStartY == null) return;
            if (event.clientY - touchRef.current.swipeStartY > 28) {
              touchRef.current.duck = true;
              setTouchState((s) => (s.duck ? s : { ...s, duck: true }));
            }
          }}
          onPointerUp={() => {
            touchRef.current.swipeStartY = null;
            if (touchRef.current.duck) {
              touchRef.current.duck = false;
              setTouchState((s) => (s.duck ? { ...s, duck: false } : s));
            }
          }}
          onPointerCancel={() => {
            touchRef.current.swipeStartY = null;
            touchRef.current.duck = false;
            setTouchState({ jump: false, duck: false });
          }}
        >
          <canvas ref={canvasRef} />
          <Floaters items={floaters} />
          {overlay}
        </div>

        {running && (
          <div className='dino-touch-bar'>
            <button
              type='button'
              className={
                touchState.duck
                  ? 'dino-touch-btn is-duck is-pressed'
                  : 'dino-touch-btn is-duck'
              }
              onPointerDown={(event) => {
                event.preventDefault();
                touchRef.current.duck = true;
                setTouchState((s) => ({ ...s, duck: true }));
              }}
              onPointerUp={() => {
                touchRef.current.duck = false;
                setTouchState((s) => ({ ...s, duck: false }));
              }}
              onPointerLeave={() => {
                touchRef.current.duck = false;
                setTouchState((s) => ({ ...s, duck: false }));
              }}
              onPointerCancel={() => {
                touchRef.current.duck = false;
                setTouchState((s) => ({ ...s, duck: false }));
              }}
            >
              <ArrowDown size={16} />
              {t('下蹲 / 速降')}
            </button>
            <button
              type='button'
              className={
                touchState.jump ? 'dino-touch-btn is-pressed' : 'dino-touch-btn'
              }
              onPointerDown={(event) => {
                event.preventDefault();
                touchRef.current.jump = true;
                setTouchState((s) => ({ ...s, jump: true }));
                triggerJump();
              }}
              onPointerUp={() => {
                touchRef.current.jump = false;
                setTouchState((s) => ({ ...s, jump: false }));
              }}
              onPointerLeave={() => {
                touchRef.current.jump = false;
                setTouchState((s) => ({ ...s, jump: false }));
              }}
              onPointerCancel={() => {
                touchRef.current.jump = false;
                setTouchState((s) => ({ ...s, jump: false }));
              }}
            >
              <ArrowUp size={16} />
              {t('跳跃')}
            </button>
          </div>
        )}

        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
        <div className='game-controls'>{controls}</div>
      </div>
    </GameLayout>
  );
};

export default Dino;
