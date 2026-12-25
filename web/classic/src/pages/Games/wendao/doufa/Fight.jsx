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
} from 'react';
import {
  Crown,
  Flame,
  Gamepad2,
  LogOut,
  Maximize2,
  Minimize2,
  Pause,
  Shield,
  Sparkles,
  Square,
  Timer,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { playSound } from '../../common/sound';
import { getEnemyNames } from '../../dungeon/text';
import { createControls } from './controls';
import {
  BTN_ATTACK,
  BTN_DODGE,
  BTN_SKILL,
  BTN_SWAP,
  FPS,
  angleOf,
  content,
  createFight,
  div,
  skillOf,
  step,
  summary,
} from './engine';
import { countPracticeHitsTaken } from './practice_targets';
import { createRenderer } from './render';
import DamageBreakdown from './DamageBreakdown';
import DoufaButton from './DoufaButton';
import {
  getBeastNames,
  getBeastSkillNames,
  getBlessingText,
  getDoufaEnemyNames,
  getSkillNames,
  getWeaponNames,
} from './text';

const STEP_MS = 1000 / FPS;
const SOUNDS = {
  swing: 'whoosh',
  shoot: 'flip',
  hit: 'hit',
  die: 'break',
  pick: 'coin',
  hurt: 'drop',
  dodge: 'flap',
  cast: 'sparkle',
  frost: 'sparkle',
  strike: 'bomb',
  lotus: 'coin',
  meteor_mark: 'sparkle',
  meteor: 'bomb',
  shadow: 'flap',
  shadow_slash: 'whoosh',
  sword_rain: 'whoosh',
  void_nova: 'bomb',
  phase: 'bomb',
  beast_cast: 'sparkle',
  beast_heal: 'coin',
  beast_guard: 'sparkle',
  beast_slam: 'bomb',
};
const STICK_RADIUS = 40;

const coarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false);

const initialTouchState = () =>
  coarsePointer() ||
  (typeof window !== 'undefined' &&
    window.innerWidth > 0 &&
    window.innerWidth < 600);

const bossIntentLabel = (boss, t) => {
  if (!boss) return '';
  if (boss.state === 1) return t('弹幕齐发');
  if (boss.state === 2) return t('灵环散射');
  if (boss.state === 3) return t('蓄力冲锋');
  if (boss.state === 4) return t('疾冲突袭');
  if (boss.state === 5) return t('回气破绽');
  return boss.phase > 0 ? t('狂暴') : t('蓄势待发');
};

// 触摸移动只刷新摇杆，暂停或换局时释放当前指针。
const FightStick = React.memo(function FightStick({
  controlsRef,
  pausedRef,
  finishedRef,
}) {
  const stickRef = useRef(null);
  const [knob, setKnob] = useState(null);
  const stickDown = (e) => {
    if (pausedRef.current || finishedRef.current || stickRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    stickRef.current = {
      id: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      x: e.clientX - box.left,
      y: e.clientY - box.top,
    };
    setKnob({ x: stickRef.current.x, y: stickRef.current.y, dx: 0, dy: 0 });
  };
  const stickMove = (e) => {
    const s = stickRef.current;
    if (!s || s.id !== e.pointerId) return;
    let dx = e.clientX - s.clientX;
    let dy = e.clientY - s.clientY;
    const d = Math.hypot(dx, dy);
    controlsRef.current?.setStick(
      d > 8 ? angleOf(Math.round(dx * 100), Math.round(dy * 100)) : -1,
    );
    if (d > STICK_RADIUS) {
      dx = (dx / d) * STICK_RADIUS;
      dy = (dy / d) * STICK_RADIUS;
    }
    setKnob({ x: s.x, y: s.y, dx, dy });
  };
  const stickUp = (e) => {
    if (stickRef.current?.id !== e.pointerId) return;
    stickRef.current = null;
    controlsRef.current?.setStick(-1);
    setKnob(null);
  };

  return (
    <div
      className='df-deck-stick'
      data-testid='doufa-joystick'
      onPointerDown={stickDown}
      onPointerMove={stickMove}
      onPointerUp={stickUp}
      onPointerCancel={stickUp}
      onLostPointerCapture={stickUp}
    >
      {!knob && (
        <div className='df-stick-guide' aria-hidden='true'>
          <div className='df-stick-guide-dot' />
        </div>
      )}
      {knob && (
        <div
          className='df-stick'
          style={{ left: knob.x, top: knob.y }}
          aria-hidden='true'
        >
          <div
            className='df-knob'
            style={{
              transform: `translate(${knob.dx}px, ${knob.dy}px)`,
            }}
          />
        </div>
      )}
    </div>
  );
});

// Fight 打一间房：竖屏适配画布、顶部精简态势与单一首领血条、底部停靠式摇杆按键(桌面可一键显隐，键鼠始终生效)。
// 固定 60 帧步进 engine.js，不改任何仿真坐标与判定；打完把要点与逐帧输入交给 onFinish/onEnd 供服务端重放核对。
export default function Fight({
  setup,
  seed,
  title,
  subtitle,
  onFinish,
  onEnd,
  onRetreat,
  retreatLabel,
  onExit,
  exitLabel,
  blessings: activeBlessings,
  synergyBar,
  durationTicks = 0,
  showHitsTaken = false,
  compact = false,
  phoneMode,
}) {
  const { t } = useTranslation();
  const inPhone = phoneMode === true;

  const stageRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const controlsRef = useRef(null);
  const pausedRef = useRef(false);
  const pauseFramesRef = useRef(null);
  const finishedRef = useRef(false);
  const stopEarlyRef = useRef(null);

  const classSpec = content.classes[setup.cls];
  const initMaxHp = setup.max_hp || setup.hp || classSpec?.hp || 100;
  const initHp = setup.hp || initMaxHp;
  const initMp = setup.mp || classSpec?.mp || 0;

  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState({
    hp: initHp,
    maxHp: initMaxHp,
    mp: initMp,
    maxMp: initMp,
    wave: 1,
    waveTotal: setup.waves?.length || 1,
    foesLeft: 0,
    skill: 0,
    skillPct: 100,
    dodge: 0,
    dodgePct: 100,
    slot: 0,
    ward: setup.mods?.ward || 0,
    tick: 0,
    dealt: 0,
    hits: 0,
    hitsTaken: 0,
    maxHit: 0,
    kills: 0,
    weaponDmg: 0,
    skillDmg: 0,
    beastDmg: 0,
    combo: 0,
    peakCombo: 0,
    beast: setup.beast
      ? {
          kind: setup.beast.kind,
          stage: setup.beast.stage || 0,
          resonance: Boolean(setup.beast.resonance),
          cd: 0,
          pct: 50,
          flash: false,
        }
      : null,
    boss: null,
  });
  const [full, setFull] = useState(false);
  const [showTouchPad, setShowTouchPad] = useState(initialTouchState);

  const finishRef = useRef(onFinish || onEnd);
  finishRef.current = onFinish || onEnd;
  const exitHandler = onRetreat || onExit;
  const resolvedExitLabel = retreatLabel || exitLabel || t('退出');

  const setPause = useCallback((next) => {
    if (finishedRef.current || (!next && document.hidden)) return;
    pausedRef.current = next;
    pauseFramesRef.current?.(next);
    setPaused(next);
    controlsRef.current?.reset();
  }, []);

  useEffect(() => {
    finishedRef.current = false;
    const canvas = canvasRef.current;
    const arena = arenaRef.current;
    if (!canvas || !arena) return undefined;
    const fight = createFight(seed, setup);
    if (!fight) return undefined;
    const names = { ...getEnemyNames(t), ...getDoufaEnemyNames(t) };
    const skillCoolMax = Math.max(
      1,
      div(fight.p.skill.cooldown * (100 - fight.mods.focus), 100),
    );
    const dodgeCoolMax = Math.max(
      1,
      div(content.player.dodge.cooldown * (100 - fight.mods.dodge), 100),
    );
    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reducedMotion = () =>
      Boolean(motionQuery?.matches || canvas.closest?.('[data-motion="lite"]'));
    const renderer = createRenderer(canvas, {
      reduced: reducedMotion(),
      portrait: inPhone,
      dockedControls: true,
      externalHud: true,
      hideBossBar: true,
      labels: {
        hp: (hp, max) => t('生命 {{hp}}/{{max}}', { hp, max }),
        mp: (n) => t('灵力 {{n}}', { n }),
        noMana: t('灵力不足'),
        wave: (n, total) => t('第 {{n}}/{{total}} 波', { n, total }),
        waveLeft: (n, total, left) =>
          t('第 {{n}}/{{total}} 波 · 余 {{left}} 敌', { n, total, left }),
        enraged: t('狂暴'),
        wardBlocked: t('护心'),
        foe: (kind) => names[kind] || kind,
      },
    });
    const controls = createControls({
      canvas,
      onPause: () => setPause(!pausedRef.current),
    });
    controlsRef.current = controls;
    const inputs = [];
    const events = [];
    let raf = null;
    let activeFrame = null;
    let last = 0;
    let acc = 0;
    let frames = 0;
    let hitsTaken = 0;
    let endTimer = null;
    let shown = {
      hp: -1,
      maxHp: -1,
      mp: -1,
      maxMp: -1,
      wave: -1,
      waveTotal: -1,
      foesLeft: -1,
      skill: -1,
      skillPct: -1,
      dodge: -1,
      dodgePct: -1,
      slot: -1,
      ward: -1,
      tick: -1,
      dealt: -1,
      combo: -1,
      peakCombo: -1,
      beastKey: '',
      bossKey: '',
    };

    const stopFrames = () => {
      activeFrame = null;
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
    };

    const emitFinish = (timedOut = false, stoppedEarly = false) => {
      stopFrames();
      finishRef.current?.({
        ...summary(fight),
        weaponDmg: fight.weaponDmg,
        skillDmg: fight.skillDmg,
        beastDmg: fight.beastDmg,
        hits: fight.hits,
        ...(showHitsTaken && { hitsTaken }),
        maxHit: fight.maxHit,
        combo: fight.combo,
        peakCombo: fight.peakCombo,
        timedOut,
        stoppedEarly,
        inputs,
      });
    };

    stopEarlyRef.current = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      pausedRef.current = true;
      playSound('win');
      emitFinish(false, true);
    };

    const size = (box) => {
      if (document.hidden || !(box.width > 0 && box.height > 0)) return;
      if (renderer.resize(box.width, box.height)) renderer.draw(fight, []);
    };
    const measure = () => {
      if (!document.hidden) size(arena.getBoundingClientRect());
    };
    measure();
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(([entry]) => size(entry.contentRect));
      resizeObserver.observe(arena);
    }
    const onWindowResize = () => {
      // 仅切换屏幕像素比时，ResizeObserver 的 CSS 尺寸可能不变。
      if (
        !resizeObserver ||
        renderer.view.dpr !== Math.min(window.devicePixelRatio || 1, 2)
      )
        measure();
    };
    window.addEventListener('resize', onWindowResize);
    // 只在偏好变化时读取 DOM，切换动效不重开战斗。
    const updateMotion = () => renderer.setReducedMotion(reducedMotion());
    motionQuery?.addEventListener?.('change', updateMotion);
    let motionObserver = null;
    let themeObserver = null;
    let paletteDirty = false;
    if (typeof MutationObserver !== 'undefined') {
      motionObserver = new MutationObserver(updateMotion);
      const motionOptions = { attributeFilter: ['data-motion'] };
      for (let node = canvas; node; node = node.parentElement) {
        motionObserver.observe(node, motionOptions);
      }
      themeObserver = new MutationObserver(() => {
        if (document.hidden) {
          paletteDirty = true;
          return;
        }
        renderer.refreshPalette();
        renderer.draw(fight, []);
      });
      themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['theme-mode'],
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme-preset', 'class'],
      });
    }
    const onVisibility = () => {
      if (document.hidden) {
        stopFrames();
        setPause(true);
        return;
      }
      measure();
      if (paletteDirty) {
        paletteDirty = false;
        renderer.refreshPalette();
        renderer.draw(fight, []);
      }
    };
    const onBlur = () => setPause(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);

    const frame = (now) => {
      const dt = Math.max(0, now - last);
      last = now;
      events.length = 0;
      if (!finishedRef.current) {
        acc += Math.min(dt, 250);
        while (
          acc >= STEP_MS &&
          !fight.over &&
          !(durationTicks > 0 && fight.tick >= durationTicks)
        ) {
          const input = controls.sample(fight, renderer.view);
          inputs.push(input);
          step(fight, input);
          if (fight.events.length) events.push(...fight.events);
          acc -= STEP_MS;
        }
      }
      if (showHitsTaken && events.length)
        hitsTaken += countPracticeHitsTaken(events);
      for (const e of events) if (SOUNDS[e.k]) playSound(SOUNDS[e.k]);
      renderer.draw(fight, events);
      const timedOut = durationTicks > 0 && fight.tick >= durationTicks;
      const finishing = !finishedRef.current && (fight.over || timedOut);
      frames++;
      if (frames === 1 || frames % 6 === 0 || finishing) {
        const activeBoss = fight.foes.find(
          (e) => content.foes[e.kind]?.ai === 'boss',
        );
        let shieldNodes = 0;
        let shieldPct = 0;
        if (activeBoss) {
          const bossSpec = content.foes[activeBoss.kind]?.boss;
          if (bossSpec?.summon?.shield_pct > 0) {
            for (const foe of fight.foes) {
              if (foe.hp > 0 && foe.kind === bossSpec.summon.kind)
                shieldNodes++;
            }
            shieldPct = Math.min(shieldNodes * bossSpec.summon.shield_pct, 75);
          }
        }
        const boss = activeBoss
          ? {
              kind: activeBoss.kind,
              hp: Math.max(activeBoss.hp, 0),
              maxHp: activeBoss.maxHp,
              phase: activeBoss.phase,
              state: activeBoss.state,
              nodes: shieldNodes,
              shieldPct: fight.armorPct || shieldPct,
            }
          : null;
        const bossKey = boss
          ? `${boss.kind}:${boss.hp}:${boss.phase}:${boss.state}:${boss.nodes}`
          : '';
        const skillPct =
          fight.p.skillCool > 0
            ? Math.max(
                0,
                Math.min(
                  100,
                  Math.round((1 - fight.p.skillCool / skillCoolMax) * 100),
                ),
              )
            : 100;
        const dodgePct =
          fight.p.dodgeCool > 0
            ? Math.max(
                0,
                Math.min(
                  100,
                  Math.round((1 - fight.p.dodgeCool / dodgeCoolMax) * 100),
                ),
              )
            : 100;
        const wave = Math.max(
          1,
          Math.min(
            fight.wave + (fight.marks.length > 0 ? 1 : 0),
            fight.waves.length,
          ),
        );
        const foesLeft = fight.foes.length + fight.marks.length;
        const beast = fight.beast
          ? {
              kind: fight.beast.kind,
              stage: fight.beast.stage,
              resonance: fight.beast.resonance,
              cd: fight.beast.cd > 0 ? Math.ceil(fight.beast.cd / FPS) : 0,
              pct:
                fight.beast.cd > 0
                  ? Math.max(
                      0,
                      Math.min(
                        100,
                        Math.round(
                          (1 -
                            fight.beast.cd / Math.max(1, fight.beast.maxCd)) *
                            100,
                        ),
                      ),
                    )
                  : 100,
              flash: fight.beast.flash > 0,
            }
          : null;
        const beastKey = beast
          ? `${beast.kind}:${beast.cd}:${beast.pct}:${beast.resonance ? 1 : 0}:${beast.flash ? 1 : 0}`
          : '';
        const next = {
          hp: Math.max(0, fight.p.hp),
          maxHp: fight.p.maxHp,
          mp: Math.floor(fight.p.mp / 100),
          maxMp: Math.max(1, Math.floor(fight.p.maxMp / 100)),
          wave,
          waveTotal: fight.waves.length,
          foesLeft,
          skill: Math.ceil(fight.p.skillCool / FPS),
          skillPct,
          dodge:
            fight.p.dodgeCool > 0
              ? Math.ceil((fight.p.dodgeCool * 10) / FPS) / 10
              : 0,
          dodgePct,
          slot: fight.p.slot,
          ward: fight.p.ward,
          tick: fight.tick,
          dealt: fight.dealt,
          hits: fight.hits,
          hitsTaken,
          maxHit: fight.maxHit,
          kills: fight.kills,
          weaponDmg: fight.weaponDmg,
          skillDmg: fight.skillDmg,
          beastDmg: fight.beastDmg,
          combo: fight.combo,
          peakCombo: fight.peakCombo,
          beast,
          boss,
        };
        if (
          finishing ||
          next.hp !== shown.hp ||
          next.maxHp !== shown.maxHp ||
          next.mp !== shown.mp ||
          next.maxMp !== shown.maxMp ||
          next.wave !== shown.wave ||
          next.waveTotal !== shown.waveTotal ||
          next.foesLeft !== shown.foesLeft ||
          next.skill !== shown.skill ||
          next.skillPct !== shown.skillPct ||
          next.dodge !== shown.dodge ||
          next.dodgePct !== shown.dodgePct ||
          next.slot !== shown.slot ||
          next.ward !== shown.ward ||
          (durationTicks > 0 && next.tick !== shown.tick) ||
          next.dealt !== shown.dealt ||
          next.combo !== shown.combo ||
          next.peakCombo !== shown.peakCombo ||
          beastKey !== shown.beastKey ||
          bossKey !== shown.bossKey
        ) {
          shown = { ...next, beastKey, bossKey };
          setHud(next);
        }
      }
      if (finishing) {
        finishedRef.current = true;
        playSound(fight.won || timedOut ? 'win' : 'lose');
        endTimer = setTimeout(
          () => emitFinish(timedOut, false),
          timedOut ? 350 : 900,
        );
      }
    };
    // 保留切后台后手动继续的约定，恢复时只重置帧时间戳，不补跑暂停期间的步数。
    pauseFramesRef.current = (pause) => {
      stopFrames();
      if (pause || document.hidden) return;
      last = performance.now();
      // 每次继续只创建一个回调。已取消的帧即使迟到，也不能推进旧局或另开循环。
      const run = (now) => {
        if (run !== activeFrame) return;
        if (document.hidden) {
          onVisibility();
          return;
        }
        raf = requestAnimationFrame(run);
        frame(now);
      };
      activeFrame = run;
      raf = requestAnimationFrame(run);
    };
    setPause(Boolean(document.hidden));
    return () => {
      pauseFramesRef.current = null;
      stopFrames();
      window.removeEventListener('resize', onWindowResize);
      clearTimeout(endTimer);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      motionObserver?.disconnect();
      motionQuery?.removeEventListener?.('change', updateMotion);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      controls.dispose();
      controlsRef.current = null;
      stopEarlyRef.current = null;
    };
    // 一局只在种子变了时重开；setup 与文案在一局里不变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  useEffect(() => {
    if (inPhone || typeof document === 'undefined') return undefined;
    const onChange = () =>
      setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [inPhone]);

  const toggleFull = () => {
    if (inPhone) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else stageRef.current?.requestFullscreen?.().catch(() => {});
  };

  const handleExitClick = () => {
    if (finishedRef.current) return;
    setPause(true);
    exitHandler?.();
  };

  const toggleTouchPad = () => {
    if (showTouchPad) {
      controlsRef.current?.resetTouch();
    }
    setShowTouchPad(!showTouchPad);
  };

  const button = (bit) => ({
    onPointerDown: (e) => {
      if (pausedRef.current || finishedRef.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      controlsRef.current?.press(bit, e.pointerId);
    },
    onPointerUp: (e) => controlsRef.current?.release(bit, e.pointerId),
    onPointerCancel: (e) =>
      controlsRef.current?.release(bit, e.pointerId, true),
    onLostPointerCapture: (e) =>
      controlsRef.current?.release(bit, e.pointerId, true),
    onContextMenu: (e) => e.preventDefault(),
  });

  const { weapons, skills, enemyNames, beastNames, beastSkills, blessingText } =
    useMemo(
      () => ({
        weapons: getWeaponNames(t),
        skills: getSkillNames(t),
        enemyNames: { ...getEnemyNames(t), ...getDoufaEnemyNames(t) },
        beastNames: getBeastNames(t),
        beastSkills: getBeastSkillNames(t),
        blessingText: getBlessingText(t),
      }),
      [t],
    );
  const skill = skillOf(setup);
  const activeWeaponId = setup.weapons[hud.slot] || setup.weapons[0];
  const other = setup.weapons.length > 1 ? setup.weapons[1 - hud.slot] : null;
  const skillCooling = !skill || hud.skill > 0 || hud.mp < skill.cost;
  const hpPct =
    hud.maxHp > 0 ? Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100)) : 0;
  const mpPct =
    hud.maxMp > 0 ? Math.max(0, Math.min(100, (hud.mp / hud.maxMp) * 100)) : 0;
  const bossPct = hud.boss
    ? Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100))
    : 0;
  const timedMode = durationTicks > 0;
  const remainSec = timedMode
    ? Math.max(0, (durationTicks - hud.tick) / FPS)
    : 0;
  const liveDps = hud.tick > 0 ? hud.dealt / (hud.tick / FPS) : 0;
  const liveDpsText =
    liveDps >= 100 ? String(Math.round(liveDps)) : liveDps.toFixed(1);
  const waveText =
    hud.foesLeft > 0
      ? t('第 {{n}}/{{total}} 波 · 余 {{left}} 敌', {
          n: hud.wave,
          total: hud.waveTotal,
          left: hud.foesLeft,
        })
      : t('第 {{n}}/{{total}} 波', { n: hud.wave, total: hud.waveTotal });
  const canFullscreen =
    !inPhone &&
    typeof document !== 'undefined' &&
    Boolean(document.fullscreenEnabled) &&
    (typeof window === 'undefined' || window.innerWidth >= 768);

  return (
    <div
      ref={stageRef}
      className={`df-combat-shell ${timedMode ? 'is-timed' : ''} ${inPhone ? 'is-phone' : ''} ${compact ? 'is-compact' : ''} ${full ? 'is-full' : ''}`.trim()}
      data-testid='doufa-fight'
    >
      <div
        className='df-hud df-combat-hud'
        aria-label={t('战斗态势')}
        aria-hidden={paused || undefined}
      >
        <div className='df-combat-bar'>
          <div className='df-combat-meta'>
            {title && <strong className='df-combat-title'>{title}</strong>}
            {!hud.boss && !timedMode && (
              <span className='df-wave-chip na-tabular-nums'>{waveText}</span>
            )}
            {subtitle && <span className='df-combat-sub'>{subtitle}</span>}
            {!timedMode && hud.combo >= 3 && (
              <span
                className='df-combo-chip na-tabular-nums'
                data-testid='doufa-combo-chip'
              >
                <Flame size={11} aria-hidden />
                {t('{{n}} 连击', { n: hud.combo })}
              </span>
            )}
            {hud.ward > 0 && (
              <span className='df-ward-chip na-tabular-nums'>
                <Shield size={11} aria-hidden />
                {t('护心 ×{{n}}', { n: hud.ward })}
              </span>
            )}
            {hud.beast && (
              <span
                title={
                  hud.beast.resonance
                    ? t(
                        '{{name}} · {{skill}}（五行共鸣：冷却缩短、威力 +20%）',
                        {
                          name: beastNames[hud.beast.kind] || hud.beast.kind,
                          skill: beastSkills[hud.beast.kind] || '',
                        },
                      )
                    : t('{{name}} · {{skill}}', {
                        name: beastNames[hud.beast.kind] || hud.beast.kind,
                        skill: beastSkills[hud.beast.kind] || '',
                      })
                }
                className={`df-beast-chip na-tabular-nums ${hud.beast.resonance ? 'is-resonant' : ''} ${hud.beast.flash ? 'is-casting' : ''}`.trim()}
                data-testid='doufa-beast-pill'
              >
                <span
                  className='df-beast-chip-fill'
                  style={{ width: `${hud.beast.pct}%` }}
                  aria-hidden='true'
                />
                <Sparkles size={11} aria-hidden />
                <strong>{beastNames[hud.beast.kind] || hud.beast.kind}</strong>
                {hud.beast.resonance && (
                  <span className='df-beast-res-tag'>{t('共鸣')}</span>
                )}
                <small>
                  {hud.beast.cd > 0 ? `${hud.beast.cd}s` : t('就绪')}
                </small>
              </span>
            )}
          </div>
          <div className='df-combat-tools'>
            <button
              type='button'
              className={`df-tool ${showTouchPad ? 'is-active' : ''}`}
              aria-pressed={showTouchPad}
              aria-label={t('触控手柄')}
              data-testid='doufa-touchpad-toggle'
              tabIndex={paused ? -1 : undefined}
              onClick={toggleTouchPad}
            >
              <Gamepad2 size={15} aria-hidden />
            </button>
            <button
              type='button'
              className='df-tool'
              aria-label={t('暂停')}
              data-testid='doufa-pause-btn'
              tabIndex={paused ? -1 : undefined}
              onClick={() => setPause(true)}
            >
              <Pause size={15} aria-hidden />
            </button>
            {canFullscreen && (
              <button
                type='button'
                className='df-tool'
                aria-label={full ? t('退出全屏') : t('全屏')}
                tabIndex={paused ? -1 : undefined}
                onClick={toggleFull}
              >
                {full ? (
                  <Minimize2 size={15} aria-hidden />
                ) : (
                  <Maximize2 size={15} aria-hidden />
                )}
              </button>
            )}
            {exitHandler && !paused && (
              <button
                type='button'
                className='df-tool df-tool-exit'
                aria-label={resolvedExitLabel}
                data-testid='doufa-retreat-btn'
                onClick={handleExitClick}
              >
                <LogOut size={14} aria-hidden />
                <span>{resolvedExitLabel}</span>
              </button>
            )}
          </div>
        </div>

        <div className='df-vitals-row'>
          <div className='df-vital-bar is-hp'>
            <span
              className='df-vital-fill'
              style={{ width: `${hpPct}%` }}
              aria-hidden='true'
            />
            <span className='df-vital-text na-tabular-nums'>
              {t('生命 {{hp}}/{{max}}', { hp: hud.hp, max: hud.maxHp })}
            </span>
          </div>
          <div className='df-vital-bar is-mp'>
            <span
              className='df-vital-fill'
              style={{ width: `${mpPct}%` }}
              aria-hidden='true'
            />
            <span className='df-vital-text na-tabular-nums'>
              {t('灵力 {{n}}', { n: hud.mp })}
            </span>
          </div>
        </div>

        {timedMode && (
          <div className='df-dps-bar' data-testid='doufa-dps-hud'>
            <div className='df-dps-metrics na-tabular-nums'>
              <span className='df-dps-pill is-timer'>
                <Timer size={12} aria-hidden />
                <strong>
                  {t('剩余 {{sec}}s', { sec: remainSec.toFixed(1) })}
                </strong>
              </span>
              <span className='df-dps-pill'>
                <small>{t('总伤')}</small>
                <strong>{hud.dealt}</strong>
              </span>
              <span className='df-dps-pill is-dps'>
                <small>{t('秒伤')}</small>
                <strong>{liveDpsText}</strong>
              </span>
              <span
                className={`df-dps-pill ${hud.combo >= 5 ? 'is-combo-hot' : ''}`}
              >
                <Flame size={11} aria-hidden />
                <strong>{t('{{n}} 连击', { n: hud.combo })}</strong>
                {hud.peakCombo > 0 && (
                  <small>{t('最高 {{n}}', { n: hud.peakCombo })}</small>
                )}
              </span>
              <span className='df-dps-pill'>
                {showHitsTaken ? (
                  <strong>
                    {t('wendao.masteryTrials.hitsTaken', { n: hud.hitsTaken })}
                  </strong>
                ) : (
                  <>
                    <small>{t('总命中')}</small>
                    <strong>{hud.hits}</strong>
                  </>
                )}
              </span>
              <span className='df-dps-pill'>
                <small>{t('wendao.practiceTarget.maxHit')}</small>
                <strong>{hud.maxHit}</strong>
              </span>
              {setup.practiceTarget === 'swarm' && (
                <strong>{t('击败 {{n}}', { n: hud.kills })}</strong>
              )}
            </div>
            <button
              type='button'
              className='df-dps-stop'
              data-testid='doufa-dummy-stop'
              tabIndex={paused ? -1 : undefined}
              onClick={() => stopEarlyRef.current?.()}
            >
              <Square size={11} aria-hidden />
              <span>{t('结束测伤')}</span>
            </button>
            <DamageBreakdown
              compact
              weaponDmg={hud.weaponDmg}
              skillDmg={hud.skillDmg}
              beastDmg={hud.beastDmg}
            />
          </div>
        )}

        {hud.boss && (
          <div className='df-boss-bar' data-testid='doufa-boss-bar'>
            <div className='df-boss-head'>
              {setup.practiceTarget !== 'armored' && (
                <span className='df-boss-name'>
                  <Crown size={13} aria-hidden />
                  <strong>{enemyNames[hud.boss.kind] || hud.boss.kind}</strong>
                </span>
              )}
              <span className='df-boss-intent'>
                {bossIntentLabel(hud.boss, t)}
              </span>
              {setup.practiceTarget === 'armored' && (
                <span className='df-boss-shield na-tabular-nums'>
                  <Shield size={11} aria-hidden />
                  {hud.boss.shieldPct > 0
                    ? t('wendao.practiceTarget.guard', {
                        pct: hud.boss.shieldPct,
                      })
                    : t('wendao.practiceTarget.open')}
                </span>
              )}
              {hud.boss.nodes > 0 && (
                <span
                  className='df-boss-shield na-tabular-nums'
                  data-testid='doufa-boss-shield'
                >
                  <Shield size={11} aria-hidden />
                  {t('阵眼 ×{{n}} (-{{pct}}%)', {
                    n: hud.boss.nodes,
                    pct: hud.boss.shieldPct,
                  })}
                </span>
              )}
              <span className='df-boss-num na-tabular-nums'>
                {hud.boss.hp} / {hud.boss.maxHp}
              </span>
            </div>
            <div className='df-boss-hp'>
              <div
                className='df-boss-hp-fill'
                style={{ width: `${bossPct}%` }}
              />
            </div>
          </div>
        )}

        {activeBlessings?.length > 0 && (
          <div className='df-hud-blessings'>
            {synergyBar}
            <Sparkles size={12} aria-hidden />
            {activeBlessings.map((b) => (
              <span
                key={b}
                className='df-hud-blessing'
                title={blessingText[b]?.desc || b}
              >
                {blessingText[b]?.name || b}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className={`df-stage ${showTouchPad ? 'is-touch' : ''}`}>
        <div ref={arenaRef} className='df-arena' data-testid='doufa-arena'>
          <canvas
            ref={canvasRef}
            className='df-canvas'
            aria-label={t('斗法')}
          />
        </div>
      </div>

      {showTouchPad ? (
        <div className='df-touch-deck' data-testid='doufa-touch-deck'>
          <FightStick
            key={`${seed}-${paused}`}
            controlsRef={controlsRef}
            pausedRef={pausedRef}
            finishedRef={finishedRef}
          />
          <div className='df-deck-pad'>
            {skill && (
              <button
                type='button'
                className={`df-btn df-btn-skill ${skillCooling ? 'is-cooling' : ''}`}
                {...button(BTN_SKILL)}
              >
                <span className='df-btn-label'>
                  {hud.skill > 0
                    ? `${hud.skill}s`
                    : skills[skill.kind] || skill.kind}
                </span>
                {hud.skill === 0 && hud.mp < skill.cost && (
                  <small className='df-btn-sub'>{t('缺灵')}</small>
                )}
              </button>
            )}
            {other && (
              <button
                type='button'
                className='df-btn df-btn-swap'
                {...button(BTN_SWAP)}
              >
                <span className='df-btn-label'>{weapons[other] || other}</span>
              </button>
            )}
            <button
              type='button'
              className={`df-btn df-btn-dodge ${hud.dodge > 0 ? 'is-cooling' : ''}`}
              {...button(BTN_DODGE)}
            >
              <span className='df-btn-label'>
                {hud.dodge > 0 ? `${hud.dodge}s` : t('身法')}
              </span>
            </button>
            <button
              type='button'
              className='df-btn df-btn-attack'
              {...button(BTN_ATTACK)}
            >
              <span className='df-btn-label'>{t('攻击')}</span>
              {activeWeaponId && (
                <small className='df-btn-sub'>
                  {weapons[activeWeaponId] || activeWeaponId}
                </small>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className='df-hud-row df-key-bar'>
          {setup.weapons.map((id, idx) => {
            const spec = content.weapons[id];
            const active = idx === hud.slot;
            const lowMp = spec?.cost > 0 && hud.mp < spec.cost;
            return (
              <span
                key={`${id}-${idx}`}
                className={`df-cd-pill ${active && !lowMp ? 'is-ready' : lowMp ? 'is-cooling' : ''}`}
              >
                {!active && <kbd className='df-kbd'>Q</kbd>}
                <strong>{weapons[id] || id}</strong>
                {spec?.cost > 0 && (
                  <small>{t('{{n}} 灵', { n: spec.cost })}</small>
                )}
              </span>
            );
          })}
          {skill && (
            <span
              className={`df-cd-pill ${skillCooling ? 'is-cooling' : 'is-ready'}`}
            >
              <span
                className='df-cd-fill'
                style={{ width: `${hud.skillPct}%` }}
                aria-hidden='true'
              />
              <kbd className='df-kbd'>{t('右键/K')}</kbd>
              <strong>{skills[skill.kind] || skill.kind}</strong>
              <small>
                {hud.skill > 0
                  ? t('{{n}}秒', { n: hud.skill })
                  : hud.mp < skill.cost
                    ? t('缺灵')
                    : t('{{n}} 灵', { n: skill.cost })}
              </small>
            </span>
          )}
          <span
            className={`df-cd-pill ${hud.dodge > 0 ? 'is-cooling' : 'is-ready'}`}
          >
            <span
              className='df-cd-fill'
              style={{ width: `${hud.dodgePct}%` }}
              aria-hidden='true'
            />
            <kbd className='df-kbd'>{t('空格')}</kbd>
            <strong>{t('身法')}</strong>
            {hud.dodge > 0 && <small>{hud.dodge}s</small>}
          </span>
        </div>
      )}

      {paused && (
        <div className='df-overlay' data-testid='doufa-pause-overlay'>
          <div className='df-overlay-card'>
            <div className='df-overlay-title'>{t('已暂停')}</div>
            <p className='df-overlay-help'>
              {showTouchPad
                ? t('左半屏拖动移动 · 右下攻击(自动瞄准)、法术、身法与换法宝')
                : t(
                    'WASD/方向键移动 · 鼠标/J攻击 · 右键/K法术 · 空格/Shift身法 · Q换法宝 · Esc暂停',
                  )}
            </p>
            <div className='df-overlay-actions'>
              <DoufaButton theme='solid' onClick={() => setPause(false)}>
                {t('继续')}
              </DoufaButton>
              {timedMode && (
                <DoufaButton onClick={() => stopEarlyRef.current?.()}>
                  {t('结束测伤')}
                </DoufaButton>
              )}
              {exitHandler && (
                <DoufaButton onClick={handleExitClick}>
                  {resolvedExitLabel}
                </DoufaButton>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
