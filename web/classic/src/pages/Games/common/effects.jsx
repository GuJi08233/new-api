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
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Button, Tooltip } from '@douyinfe/semi-ui';
import { Coins, Palette, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatCoins } from './api';
import { playSound, useGameSound } from './sound';
import { HUB_ART, STAGE_THEMES, getStageThemeNames } from './gameArt';
import {
  ACHIEVEMENT_UNLOCK_EVENT,
  getAchievementCatalog,
  recordGameResult,
} from './gameAchievements';

// 游戏页共用的反馈效果：顶栏的音效开关、台面氛围切换、获胜时的彩带/粒子爆发、屏幕震动、飘字与成就解锁横幅。
// 彩带、震动、粒子和飘字只是装饰，系统开启了减少动态效果时不播放；表现游戏过程的动画(转盘、发牌、落子)不在这里。

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

const STAGE_THEME_KEY = 'game_stage_theme';
const stageThemeListeners = new Set();

function readStageTheme() {
  try {
    const saved = localStorage.getItem(STAGE_THEME_KEY);
    return STAGE_THEMES.includes(saved) ? saved : 'default';
  } catch {
    return 'default';
  }
}

export function useStageTheme() {
  const theme = useSyncExternalStore(
    (cb) => {
      stageThemeListeners.add(cb);
      return () => stageThemeListeners.delete(cb);
    },
    readStageTheme,
    () => 'default',
  );
  const cycle = useCallback(() => {
    const current = readStageTheme();
    const next =
      STAGE_THEMES[(STAGE_THEMES.indexOf(current) + 1) % STAGE_THEMES.length];
    try {
      localStorage.setItem(STAGE_THEME_KEY, next);
    } catch {
      // 浏览器禁存时静默降级
    }
    stageThemeListeners.forEach((cb) => cb());
    playSound('click', { pitch: 1.1 });
  }, []);
  return [theme, cycle];
}

// 顶栏台面氛围切换按钮：在默认、霓虹街机、典雅木韵、暗夜星河四套台面视觉间循环切换。
export const StageThemeToggle = ({ tooltipPosition } = {}) => {
  const { t } = useTranslation();
  const [theme, cycle] = useStageTheme();
  const names = useMemo(() => getStageThemeNames(t), [t]);
  const label = t('切换台面风格（当前：{{name}}）', {
    name: names[theme] || names.default,
  });
  return (
    <Tooltip content={label} position={tooltipPosition}>
      <Button
        className={`game-theme-toggle is-theme-${theme}`}
        theme='borderless'
        type='tertiary'
        aria-label={label}
        icon={<Palette size={16} />}
        onClick={cycle}
      />
    </Tooltip>
  );
};

// 短促屏幕震动反馈：爆炸、大奖、四行消行等高光时刻触发，减少动态效果时跳过。
export function triggerScreenShake(target, intensity = 'normal') {
  if (reducedMotion() || typeof document === 'undefined') return;
  const el =
    target instanceof Element
      ? target
      : document.querySelector('.games-stage, .game-main');
  if (!el || !el.classList) return;
  const cls = intensity === 'heavy' ? 'is-shaking-heavy' : 'is-shaking';
  el.classList.remove('is-shaking', 'is-shaking-heavy');
  // 强制重排以重播关键帧动画
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => {
    el.classList.remove(cls);
  }, 460);
}

// 轻量粒子爆发：围绕中心点或指定屏幕坐标迸射星光/金币火花，约 900ms 自动移除。
export function spawnBurst({
  x = 0.5,
  y = 0.42,
  colors = ['#fbbf24', '#34d399', '#38bdf8', '#f472b6', '#ffffff'],
  count = 28,
} = {}) {
  if (reducedMotion() || typeof document === 'undefined') return;
  const host = defaultCelebrateContainer?.() || document.body;
  if (!host) return;
  const isContained = host !== document.body;
  const rect = isContained ? host.getBoundingClientRect?.() : null;
  const width = isContained
    ? host.clientWidth || rect?.width || 0
    : window.innerWidth;
  const height = isContained
    ? host.clientHeight || rect?.height || 0
    : window.innerHeight;
  if (!(width > 0 && height > 0)) return;
  const canvas = document.createElement('canvas');
  canvas.className = isContained
    ? 'game-confetti is-contained'
    : 'game-confetti';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  const ratio = window.devicePixelRatio || 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const ox = x <= 1 ? width * x : x;
  const oy = y <= 1 ? height * y : y;
  const sparks = Array.from({ length: count }, (_, idx) => {
    const angle =
      (Math.PI * 2 * idx) / count + (Math.random() - 0.5) * (Math.PI / 8);
    const speed = 2.6 + Math.random() * 5.2;
    return {
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.4,
      r: 2.2 + Math.random() * 3.4,
      color: colors[idx % colors.length],
    };
  });
  const started = performance.now();
  const duration = 880;
  const frame = (now) => {
    const elapsed = now - started;
    const progress = Math.min(1, elapsed / duration);
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = Math.max(0, 1 - progress * progress);
    for (const s of sparks) {
      s.x += s.vx;
      s.y += s.vy;
      s.vy += 0.14;
      s.vx *= 0.96;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (1 - progress * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    if (elapsed < duration) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// 顶栏里的音效开关，所有游戏共用一个设置。
export const SoundToggle = ({ tooltipPosition } = {}) => {
  const { t } = useTranslation();
  const [on, toggle] = useGameSound();
  const label = on ? t('关闭音效') : t('打开音效');
  return (
    <Tooltip content={label} position={tooltipPosition}>
      <Button
        className='game-sound-toggle'
        theme='borderless'
        type='tertiary'
        aria-label={label}
        aria-pressed={on}
        icon={on ? <Volume2 size={16} /> : <VolumeX size={16} />}
        onClick={toggle}
      />
    </Tooltip>
  );
};

const CONFETTI_COLORS = [
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#ec4899',
  '#8b5cf6',
  '#f43f5e',
];

let defaultCelebrateContainer = null;

// 注册默认的彩带容器(例如问道手机壳的 .wd-phone-portals)；返回卸载清理函数，离开时自动还原到整屏。
export function setCelebrateContainer(getter) {
  defaultCelebrateContainer = getter || null;
  return () => {
    if (defaultCelebrateContainer === getter) {
      defaultCelebrateContainer = null;
    }
  };
}

// 从屏幕或容器上方撒一阵彩带，约两秒后自己清理。支持 celebrate(1.5) 或 celebrate({ strength, container })。
export function celebrate(strengthOrOpts = 1, extraOpts) {
  if (reducedMotion() || typeof document === 'undefined') return;
  const opts =
    strengthOrOpts && typeof strengthOrOpts === 'object'
      ? strengthOrOpts
      : { strength: strengthOrOpts, ...(extraOpts || {}) };
  const strength = opts.strength ?? 1;
  const rawContainer =
    typeof opts.container === 'function' ? opts.container() : opts.container;
  const scoped = rawContainer || defaultCelebrateContainer?.() || null;
  const isContained = Boolean(scoped && scoped !== document.body);
  const host = isContained ? scoped : document.body;
  if (!host) return;
  const canvas = document.createElement('canvas');
  canvas.className = isContained
    ? 'game-confetti is-contained'
    : 'game-confetti';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  const ratio = window.devicePixelRatio || 1;
  const rect = isContained ? host.getBoundingClientRect?.() : null;
  const width = isContained
    ? host.clientWidth || rect?.width || 0
    : window.innerWidth;
  const height = isContained
    ? host.clientHeight || rect?.height || 0
    : window.innerHeight;
  const ctx = width > 0 && height > 0 ? canvas.getContext('2d') : null;
  if (!ctx) {
    canvas.remove();
    return;
  }
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const count = Math.round(110 * strength);
  const pieces = Array.from({ length: count }, () => ({
    x: width * (0.15 + Math.random() * 0.7),
    y: -20 - Math.random() * height * 0.25,
    vx: (Math.random() - 0.5) * 6,
    vy: 2 + Math.random() * 4,
    size: 5 + Math.random() * 6,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.3,
    color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
  }));
  const started = performance.now();
  const frame = (now) => {
    const elapsed = now - started;
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = Math.max(0, Math.min(1, (2200 - elapsed) / 600));
    for (const piece of pieces) {
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.vy += 0.08;
      piece.vx *= 0.99;
      piece.angle += piece.spin;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.angle);
      ctx.fillStyle = piece.color;
      ctx.fillRect(
        -piece.size / 2,
        -piece.size / 4,
        piece.size,
        piece.size / 2,
      );
      ctx.restore();
    }
    if (elapsed < 2200) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// 盘面上飘起来的得分字(+128、四消！)。add(text, { x, y, kind }) 在相对容器的百分比位置 x、y 飘出一行字，kind 换颜色
// (gain 绿、gold 金、bad 红)；约一秒后自动移除。容器要是 position: relative。
export function useFloaters() {
  const [items, setItems] = useState([]);
  const idRef = useRef(0);
  const timers = useRef(new Set());
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );
  const add = useCallback((text, { x = 50, y = 40, kind = 'gain' } = {}) => {
    if (reducedMotion()) return;
    idRef.current += 1;
    const id = idRef.current;
    setItems((previous) => [...previous.slice(-6), { id, text, x, y, kind }]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setItems((previous) => previous.filter((item) => item.id !== id));
    }, 1000);
    timers.current.add(timer);
  }, []);
  return [items, add];
}

export const Floaters = ({ items }) => (
  <div className='game-floaters' aria-hidden>
    {items.map((item) => (
      <span
        key={item.id}
        className={`game-floater is-${item.kind}`}
        style={{ left: `${item.x}%`, top: `${item.y}%` }}
      >
        {item.text}
      </span>
    ))}
  </div>
);

// 对局结果的音效与彩带：同一局(id 不变)从没有结果变成 win、loss、draw 时播放一次。刷新页面看到已经结束的一局、换了一局
// 都不播放。big 为真时(押注对局赢了)彩带撒得多一些。
export function useOutcomeFeedback(id, outcome, { big = false } = {}) {
  const seen = useRef({ id: null, outcome: null });
  useEffect(() => {
    const previous = seen.current;
    seen.current = { id, outcome };
    if (previous.id !== id || previous.outcome || !outcome) return;
    if (outcome === 'win') {
      playSound(big ? 'bigWin' : 'win');
      celebrate(big ? 1.5 : 1);
      spawnBurst();
      recordGameResult({ eventId: id, won: true, bigWin: big });
    } else if (outcome === 'loss') {
      playSound('lose');
      recordGameResult({ eventId: id, lost: true });
    } else {
      playSound('clear');
    }
  }, [id, outcome, big]);
}

// 赢得多时在台面中央亮出的一张结果卡：下注游戏派彩达到下注的 NICE_WIN_MULTIPLIER 倍是"大赢"，达到 BIG_WIN_MULTIPLIER 倍
// 是"大奖"；免费游戏领到奖励时是"奖励到账"(reward)。数字从 0 滚到最终值。卡片用站点的主题色，不闪烁、不抖动；减少动态
// 效果时直接显示最终值。由 announceWin 发出、GameLayout 里的 WinBanner 接收，各游戏照常调用 playWagerFeedback、
// playSkillFeedback 就有。
export const NICE_WIN_MULTIPLIER = 3;
const WIN_EVENT = 'game-win-banner';

export function announceWin({ win, bet = 0, big = false, reward = false }) {
  if (typeof window === 'undefined' || !(win > 0)) return;
  window.dispatchEvent(
    new CustomEvent(WIN_EVENT, { detail: { win, bet, big, reward } }),
  );
}

export const WinBanner = ({ symbol, contained = false, getContainer } = {}) => {
  const { t } = useTranslation();
  const [banner, setBanner] = useState(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    let timer = 0;
    const onWin = (event) => {
      const detail = event.detail;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      setBanner({ ...detail, id: Date.now() });
      const duration = detail.big ? 1400 : 800;
      if (reducedMotion()) setShown(detail.win);
      else {
        const started = performance.now();
        const step = (now) => {
          const u = Math.min(1, (now - started) / duration);
          setShown(detail.win * (1 - Math.pow(1 - u, 3)));
          if (u < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      }
      timer = setTimeout(() => setBanner(null), detail.big ? 3200 : 2000);
    };
    window.addEventListener(WIN_EVENT, onWin);
    return () => {
      window.removeEventListener(WIN_EVENT, onWin);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  if (!banner) return null;
  const multiplier = banner.bet > 0 ? banner.win / banner.bet : 0;
  const host =
    typeof getContainer === 'function' ? getContainer() : getContainer || null;
  const isContained =
    contained ||
    Boolean(
      host && (typeof document === 'undefined' || host !== document.body),
    );
  const node = (
    <div
      key={banner.id}
      className={`game-win-banner ${isContained ? 'is-contained' : ''} ${banner.big ? 'is-big' : ''} ${banner.reward ? 'is-reward' : ''}`}
      role='status'
      onClick={() => setBanner(null)}
    >
      <div className='game-win-card'>
        <span className='game-win-rays' aria-hidden />
        <img
          src={HUB_ART.trophyBadge}
          alt=''
          aria-hidden='true'
          className='game-win-emblem'
        />
        <span className='game-win-title'>
          {banner.reward
            ? t('奖励到账')
            : banner.big
              ? t('大奖')
              : t('大赢一把')}
        </span>
        <strong className='game-win-amount'>
          <Coins size={22} />
          {formatCoins(Math.round(shown * 100) / 100)}
          <small>{symbol}</small>
        </strong>
        {multiplier > 0 && (
          <span className='game-win-multiplier'>
            {t('{{multiplier}} 倍下注', {
              multiplier: Number(multiplier.toFixed(2)),
            })}
          </span>
        )}
      </div>
    </div>
  );
  if (typeof Element !== 'undefined' && host instanceof Element) {
    return createPortal(node, host);
  }
  return node;
};

// 顶栏的余额：数字变化时从旧值滚到新值，旁边飘出这次的增减(+12、-3)，增加为绿色、减少为红色。
export const AnimatedBalance = ({ value, animated = true }) => {
  const [shown, setShown] = useState(value);
  const [delta, setDelta] = useState(null);
  const previous = useRef(value);
  useEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (
      !animated ||
      from === undefined ||
      value === undefined ||
      from === value
    ) {
      setShown(value);
      return undefined;
    }
    const change = Math.round((value - from) * 1e6) / 1e6;
    setDelta({ change, id: Date.now() });
    if (reducedMotion()) {
      setShown(value);
      return undefined;
    }
    let frame = 0;
    const started = performance.now();
    const step = (now) => {
      const u = Math.min(1, (now - started) / 600);
      const eased = 1 - Math.pow(1 - u, 3);
      setShown(u < 1 ? from + (value - from) * eased : value);
      if (u < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [animated, value]);
  const rounded = shown === value ? value : Math.round(shown * 100) / 100;
  return (
    <span className='game-balance-value'>
      <strong
        key={delta?.id}
        className={delta ? (delta.change > 0 ? 'is-up' : 'is-down') : ''}
      >
        {formatCoins(rounded)}
      </strong>
      {delta && (
        <span
          key={`d${delta.id}`}
          className={`game-balance-delta ${delta.change > 0 ? 'is-up' : 'is-down'}`}
          aria-hidden
        >
          {delta.change > 0 ? '+' : ''}
          {formatCoins(delta.change)}
        </span>
      )}
    </span>
  );
};

// 成就解锁浮窗：全局监听客户端成就解锁事件，带金色徽章插画与清脆解锁音效，不阻塞当前操作。
export const AchievementToast = ({ animated = true }) => {
  const { t } = useTranslation();
  const [queue, setQueue] = useState([]);
  const catalog = useMemo(() => getAchievementCatalog(t), [t]);
  const byId = useMemo(
    () => Object.fromEntries(catalog.map((item) => [item.id, item])),
    [catalog],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onUnlock = (event) => {
      const id = event?.detail?.id;
      if (!id) return;
      setQueue((prev) =>
        prev.some((entry) => entry.id === id)
          ? prev
          : [...prev, { id, key: `${id}-${Date.now()}` }],
      );
      playSound('achievement');
      if (!animated) return;
      spawnBurst({
        x: 0.86,
        y: 0.14,
        count: 18,
        colors: ['#fbbf24', '#fde68a', '#38bdf8', '#ffffff'],
      });
    };
    window.addEventListener(ACHIEVEMENT_UNLOCK_EVENT, onUnlock);
    return () => window.removeEventListener(ACHIEVEMENT_UNLOCK_EVENT, onUnlock);
  }, [animated]);

  const current = queue[0] ? byId[queue[0].id] : null;
  const activeKey = queue[0]?.key || '';

  useEffect(() => {
    if (!activeKey) return undefined;
    const timer = setTimeout(() => {
      setQueue((prev) => prev.slice(1));
    }, 4200);
    return () => clearTimeout(timer);
  }, [activeKey]);

  if (!current) return null;

  return (
    <div
      key={activeKey}
      className={`game-achievement-toast is-tier-${current.tier}`}
      role='status'
      onClick={() => setQueue((prev) => prev.slice(1))}
    >
      <img
        src={HUB_ART.trophyBadge}
        alt=''
        aria-hidden='true'
        className='game-achievement-toast-badge'
      />
      <div className='game-achievement-toast-body'>
        <span className='game-achievement-toast-eyebrow'>{t('成就解锁')}</span>
        <strong className='game-achievement-toast-title'>
          {current.title}
        </strong>
        <span className='game-achievement-toast-desc'>
          {current.description}
        </span>
      </div>
    </div>
  );
};
