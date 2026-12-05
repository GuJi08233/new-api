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
import { Button, Tooltip } from '@douyinfe/semi-ui';
import {
  Crown,
  Maximize2,
  Minimize2,
  Pause,
  Shield,
  Sparkles,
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
import { createRenderer } from './render';
import { getBlessingText, getSkillNames, getWeaponNames } from './text';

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
  phase: 'bomb',
};
const STICK_RADIUS = 44;

const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const coarsePointer = () =>
  window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false;

const bossIntentLabel = (boss, t) => {
  if (!boss) return '';
  if (boss.state === 1) return t('弹幕齐发');
  if (boss.state === 2) return t('灵环散射');
  if (boss.state === 3) return t('蓄力冲锋');
  if (boss.state === 4) return t('疾冲突袭');
  return boss.phase > 0 ? t('狂暴') : t('蓄势待发');
};

// Fight 打一间房：画布、逐帧取样操作、固定 60 帧走规则、画画面。打完把要点和逐帧输入交给 onEnd(交给服务端核对)。
// 切到后台自动暂停；Esc 暂停；手机上左边摇杆、右边四个键。暂停层上的退出键叫 exitLabel(秘境里是「撤退」)。
export default function Fight({
  setup,
  seed,
  onEnd,
  onExit,
  exitLabel,
  blessings: activeBlessings,
}) {
  const { t } = useTranslation();
  const stageRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const controlsRef = useRef(null);
  const pausedRef = useRef(false);
  const stickRef = useRef(null);
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState({
    skill: 0,
    skillPct: 100,
    dodge: 0,
    dodgePct: 100,
    slot: 0,
    mp: setup.mp || content.classes[setup.cls]?.mp || 0,
    ward: setup.mods?.ward || 0,
    boss: null,
  });
  const [knob, setKnob] = useState(null);
  const [full, setFull] = useState(false);
  const [touch] = useState(coarsePointer);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const setPause = useCallback((next) => {
    pausedRef.current = next;
    setPaused(next);
    controlsRef.current?.reset();
    stickRef.current = null;
    setKnob(null);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const arena = arenaRef.current;
    const fight = createFight(seed, setup);
    if (!fight) return undefined;
    const names = getEnemyNames(t);
    const skillCoolMax = Math.max(
      1,
      div(fight.p.skill.cooldown * (100 - fight.mods.focus), 100),
    );
    const dodgeCoolMax = Math.max(
      1,
      div(content.player.dodge.cooldown * (100 - fight.mods.dodge), 100),
    );
    const renderer = createRenderer(canvas, {
      reduced: reducedMotion(),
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
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let frames = 0;
    let done = false;
    let endTimer = null;
    let shown = {
      skill: -1,
      skillPct: -1,
      dodge: -1,
      dodgePct: -1,
      slot: -1,
      mp: -1,
      ward: -1,
      bossKey: '',
    };

    const size = () => {
      const box = arena.getBoundingClientRect();
      renderer.resize(box.width, box.height);
      renderer.draw(fight, []);
    };
    size();
    const resizeObserver = new ResizeObserver(size);
    resizeObserver.observe(arena);
    const themeObserver = new MutationObserver(() => {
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
    const onVisibility = () => {
      if (document.hidden && !done) setPause(true);
    };
    const onBlur = () => {
      if (!done) setPause(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = now - last;
      last = now;
      if (pausedRef.current) return;
      const events = [];
      if (!done) {
        acc += Math.min(dt, 250);
        while (acc >= STEP_MS && !fight.over) {
          const input = controls.sample(fight, renderer.view);
          inputs.push(input);
          step(fight, input);
          if (fight.events.length) events.push(...fight.events);
          acc -= STEP_MS;
        }
      }
      for (const e of events) if (SOUNDS[e.k]) playSound(SOUNDS[e.k]);
      renderer.draw(fight, events);
      if (frames === 0 || ++frames % 6 === 0) {
        if (frames === 0) frames = 1;
        const activeBoss = fight.foes.find(
          (e) => content.foes[e.kind]?.ai === 'boss',
        );
        const boss = activeBoss
          ? {
              kind: activeBoss.kind,
              hp: Math.max(activeBoss.hp, 0),
              maxHp: activeBoss.maxHp,
              phase: activeBoss.phase,
              state: activeBoss.state,
            }
          : null;
        const bossKey = boss
          ? `${boss.kind}:${boss.hp}:${boss.phase}:${boss.state}`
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
        const next = {
          skill: Math.ceil(fight.p.skillCool / FPS),
          skillPct,
          dodge:
            fight.p.dodgeCool > 0
              ? Math.ceil((fight.p.dodgeCool * 10) / FPS) / 10
              : 0,
          dodgePct,
          slot: fight.p.slot,
          mp: Math.floor(fight.p.mp / 100),
          ward: fight.p.ward,
          boss,
        };
        if (
          next.skill !== shown.skill ||
          next.skillPct !== shown.skillPct ||
          next.dodge !== shown.dodge ||
          next.dodgePct !== shown.dodgePct ||
          next.slot !== shown.slot ||
          next.mp !== shown.mp ||
          next.ward !== shown.ward ||
          bossKey !== shown.bossKey
        ) {
          shown = { ...next, bossKey };
          setHud(next);
        }
      }
      if (fight.over && !done) {
        done = true;
        playSound(fight.won ? 'win' : 'lose');
        endTimer = setTimeout(
          () => onEndRef.current({ ...summary(fight), inputs }),
          900,
        );
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(endTimer);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      controls.dispose();
      controlsRef.current = null;
    };
    // 一局只在种子变了时重开；setup 与文案在一局里不变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  useEffect(() => {
    const onChange = () =>
      setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else stageRef.current?.requestFullscreen?.().catch(() => {});
  };

  const stickDown = (e) => {
    if (pausedRef.current || stickRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    stickRef.current = {
      id: e.pointerId,
      x: e.clientX - box.left,
      y: e.clientY - box.top,
    };
    setKnob({ x: stickRef.current.x, y: stickRef.current.y, dx: 0, dy: 0 });
  };
  const stickMove = (e) => {
    const s = stickRef.current;
    if (!s || s.id !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    let dx = e.clientX - box.left - s.x;
    let dy = e.clientY - box.top - s.y;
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
  const button = (bit) => ({
    onPointerDown: (e) => {
      if (pausedRef.current) return;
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

  const weapons = getWeaponNames(t);
  const skills = getSkillNames(t);
  const enemyNames = getEnemyNames(t);
  const blessingText = getBlessingText(t);
  const skill = skillOf(setup);
  const other = setup.weapons.length > 1 ? setup.weapons[1 - hud.slot] : null;
  const skillCooling = !skill || hud.skill > 0 || hud.mp < skill.cost;
  const bossPct = hud.boss
    ? Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100))
    : 0;

  return (
    <>
      <div className='df-hud' aria-label={t('战斗态势')}>
        {hud.boss && (
          <div className='df-boss-bar'>
            <div className='df-boss-head'>
              <span>
                <Crown size={14} />{' '}
                <strong>{enemyNames[hud.boss.kind] || hud.boss.kind}</strong>
              </span>
              <span className='df-boss-intent'>
                {bossIntentLabel(hud.boss, t)}
              </span>
              <span className='na-tabular-nums'>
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
        <div className='df-hud-row'>
          {setup.weapons.map((id, idx) => {
            const spec = content.weapons[id];
            const active = idx === hud.slot;
            const lowMp = spec?.cost > 0 && hud.mp < spec.cost;
            return (
              <span
                key={`${id}-${idx}`}
                className={`df-cd-pill ${active && !lowMp ? 'is-ready' : lowMp ? 'is-cooling' : ''}`}
              >
                {!touch && !active && <kbd className='df-kbd'>Q</kbd>}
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
              {!touch && <kbd className='df-kbd'>{t('右键/K')}</kbd>}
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
            {!touch && <kbd className='df-kbd'>{t('空格')}</kbd>}
            <strong>{t('身法')}</strong>
            {hud.dodge > 0 && <small>{hud.dodge}s</small>}
          </span>
          {hud.ward > 0 && (
            <span className='df-cd-pill is-ready'>
              <Shield size={13} />
              <strong>{t('护心 ×{{n}}', { n: hud.ward })}</strong>
            </span>
          )}
          {activeBlessings?.length > 0 && (
            <div className='df-hud-blessings'>
              <Sparkles size={12} />
              {activeBlessings.map((b) => (
                <Tooltip
                  key={b}
                  content={blessingText[b]?.desc || b}
                  position='top'
                >
                  <span className='df-hud-blessing'>
                    {blessingText[b]?.name || b}
                  </span>
                </Tooltip>
              ))}
            </div>
          )}
        </div>
      </div>

      <div
        ref={stageRef}
        className={`df-stage ${full ? 'is-full' : ''} ${touch ? 'is-touch' : ''}`}
      >
        <div ref={arenaRef} className='df-arena'>
          <canvas
            ref={canvasRef}
            className='df-canvas'
            aria-label={t('斗法')}
          />
          <div className='df-tools'>
            <button
              type='button'
              className='df-tool'
              onClick={() => setPause(true)}
              aria-label={t('暂停')}
            >
              <Pause size={16} />
            </button>
            {document.fullscreenEnabled && (
              <button
                type='button'
                className='df-tool'
                onClick={toggleFull}
                aria-label={full ? t('退出全屏') : t('全屏')}
              >
                {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
          </div>
          {touch && hud.ward > 0 && (
            <div className='df-touch-ward'>
              <Shield size={12} />
              {t('护心 ×{{n}}', { n: hud.ward })}
            </div>
          )}
          {touch && (
            <>
              <div
                className='df-stick-zone'
                onPointerDown={stickDown}
                onPointerMove={stickMove}
                onPointerUp={stickUp}
                onPointerCancel={stickUp}
                onLostPointerCapture={stickUp}
              >
                {knob && (
                  <div
                    className='df-stick'
                    style={{ left: knob.x, top: knob.y }}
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
              <div className='df-pad'>
                <button
                  type='button'
                  className='df-btn df-btn-attack'
                  {...button(BTN_ATTACK)}
                >
                  {t('攻击')}
                </button>
                <button
                  type='button'
                  className={`df-btn df-btn-skill ${skillCooling ? 'is-cooling' : ''}`}
                  {...button(BTN_SKILL)}
                >
                  {hud.skill > 0
                    ? hud.skill
                    : skills[skill?.kind] || skill?.kind}
                </button>
                <button
                  type='button'
                  className={`df-btn df-btn-dodge ${hud.dodge > 0 ? 'is-cooling' : ''}`}
                  {...button(BTN_DODGE)}
                >
                  {hud.dodge > 0 ? `${hud.dodge}s` : t('身法')}
                </button>
                {other && (
                  <button
                    type='button'
                    className='df-btn df-btn-swap'
                    {...button(BTN_SWAP)}
                  >
                    {weapons[other] || other}
                  </button>
                )}
              </div>
            </>
          )}
          {paused && (
            <div className='df-overlay'>
              <div className='df-overlay-card'>
                <div className='df-overlay-title'>{t('已暂停')}</div>
                <p className='df-overlay-help'>
                  {touch
                    ? t(
                        '左半屏拖动移动 · 右下攻击(自动瞄准)、法术、身法与换法宝',
                      )
                    : t(
                        'WASD/方向键移动 · 鼠标/J攻击 · 右键/K法术 · 空格/Shift身法 · Q换法宝 · Esc暂停',
                      )}
                </p>
                <div className='df-overlay-actions'>
                  <Button theme='solid' onClick={() => setPause(false)}>
                    {t('继续')}
                  </Button>
                  <Button onClick={onExit}>{exitLabel || t('退出')}</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
