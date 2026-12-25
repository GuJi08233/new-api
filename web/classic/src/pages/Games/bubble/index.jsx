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

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Play, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
} from '../common/skill';
import { gamePost, withTurnstile } from '../common/api';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import {
  CLEAR_BONUS,
  HEIGHT,
  LAUNCH_Y,
  MAX_ANGLE,
  MAX_SHOTS,
  MIN_ANGLE,
  MISS_LIMIT,
  TICKS_PER_SECOND,
  WIDTH,
  createGame,
  shoot,
} from './engine';
import { createRenderer } from './canvas';
import './bubble.css';

const ACTION_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'Enter',
  'Space',
  'KeyS',
]);

export default function Bubble() {
  const { t } = useTranslation();
  const { info, loading, unavailable, reload, patch } = useGameInfo('bubble');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [phase, setPhase] = useState('idle');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [hud, setHud] = useState(() => createGame(39));
  const [last, setLast] = useState(null);
  const [flying, setFlying] = useState(false);
  const canvas = useRef(null);
  const game = useRef(hud);
  const control = useRef({ angle: 90, swapped: false });
  const pointer = useRef(null);
  const flight = useRef(null);
  const wake = useRef(null);
  const record = useRef(null);
  const sending = useRef(false);
  const finishRef = useRef(null);
  const playing = phase === 'playing';
  const pending = usePendingReplay('bubble', {
    snapshot: () => (record.current?.shots.length ? record.current : null),
    onSettled: () => reload(true),
  });

  const start = async () => {
    if (sending.current || !turnstile.ready) return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/bubble/start', turnstile.take()),
      {},
      t,
    );
    sending.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      return;
    }
    const { seed, session_id } = response.data;
    pending.beginSession(session_id);
    record.current = { session_id, shots: [], score: 0 };
    game.current = createGame(seed);
    control.current = { angle: 90, swapped: false };
    pointer.current = null;
    setHud(game.current);
    setLast(null);
    setResult(null);
    setPhase('playing');
    playSound('start');
    canvas.current?.focus({ preventScroll: true });
  };

  const finish = async () => {
    if (sending.current || flight.current || !record.current?.shots.length)
      return;
    sending.current = true;
    setPhase('ended');
    setBusy(true);
    setError('');
    const response = await pending.send(record.current);
    sending.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      if (response.network || response.limited) return;
    } else {
      const { balance, progress, best_score } = response.data;
      patch({ balance, progress, best_score });
      setResult(response.data);
      playSkillFeedback(
        response.data,
        response.data.score > (info?.best_score || 0),
      );
    }
    record.current = null;
    setPhase('done');
  };
  finishRef.current = finish;

  useEffect(() => {
    if (!canvas.current) return;
    const { motion, draw, impact } = createRenderer(canvas.current);
    let frame = null,
      timer = null;
    const animate = (now) => {
      frame = null;
      const f = flight.current;
      if (f && now >= f.start + f.duration) {
        // A page-hide snapshot must never claim a shot still in flight.
        const before = game.current;
        const { next, code, result } = f;
        impact(before, f, now);
        game.current = next;
        control.current.swapped = false;
        record.current.shots.push(code);
        record.current.score = next.score;
        flight.current = null;
        setFlying(false);
        setHud(next);
        const cleared = next.round !== before.round;
        const pushed = !cleared && next.offset !== before.offset;
        setLast({
          cleared,
          pushed,
          points: next.score - before.score,
          fall: result.dropped.length,
        });
        if (cleared) playSound('levelUp');
        else if (result.dropped.length) playSound('combo');
        else if (next.combo) playSound('clear');
        else playSound(pushed ? 'hit' : 'place');
        if (next.over) {
          finishRef.current();
          return;
        }
      }
      const effects = draw(
        game.current,
        control.current,
        flight.current,
        now,
        playing,
      );
      if (flight.current && motion?.matches) {
        const end = flight.current.start + flight.current.duration;
        timer = setTimeout(
          () => {
            timer = null;
            animate(performance.now());
          },
          Math.ceil(end - now),
        );
      } else if (flight.current || effects) {
        frame = requestAnimationFrame(animate);
      }
    };
    const redraw = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (frame === null) frame = requestAnimationFrame(animate);
    };
    animate(performance.now());
    if (!playing) return;
    wake.current = redraw;
    motion?.addEventListener?.('change', redraw);
    return () => {
      wake.current = null;
      motion?.removeEventListener?.('change', redraw);
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
    };
  }, [playing, loading, unavailable]);

  const aim = (angle) => {
    const degrees = Math.max(MIN_ANGLE, Math.min(MAX_ANGLE, angle));
    if (degrees === control.current.angle) return;
    control.current.angle = degrees;
    wake.current?.();
  };
  const swap = () => {
    if (
      !playing ||
      flight.current ||
      sending.current ||
      pointer.current !== null
    )
      return;
    control.current.swapped = !control.current.swapped;
    playSound('rotate');
    canvas.current.focus({ preventScroll: true });
    wake.current?.();
  };
  const fire = () => {
    if (!playing || flight.current || sending.current) return;
    const { angle, swapped } = control.current;
    const code = swapped ? -angle : angle;
    const next = { ...game.current, board: game.current.board.slice() };
    const result = shoot(next, code);
    if (!result) return;
    flight.current = {
      code,
      result,
      next,
      start: performance.now(),
      duration: (result.ticks * 1000) / TICKS_PER_SECOND,
    };
    setFlying(true);
    playSound('drop');
    wake.current?.();
  };
  const keyDown = (event) => {
    if (
      !playing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      shouldIgnoreGameKey(event)
    )
      return;
    const { code } = event;
    if (!ACTION_KEYS.has(code)) return;
    event.preventDefault();
    if (flight.current || pointer.current !== null) return;
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      aim(control.current.angle + (code === 'ArrowLeft' ? 1 : -1));
    } else if (!event.repeat) {
      if (code === 'Space' || code === 'KeyS') swap();
      else fire();
    }
  };
  const point = (event) => {
    if (!playing || flight.current || event.isPrimary === false) return;
    const el = event.currentTarget;
    if (event.type === 'pointerdown') {
      if (event.button !== 0 || pointer.current !== null) return;
      el.focus({ preventScroll: true });
      el.setPointerCapture(event.pointerId);
      pointer.current = event.pointerId;
    }
    const hover =
      pointer.current === null &&
      event.pointerType === 'mouse' &&
      event.type === 'pointermove';
    if (!hover && pointer.current !== event.pointerId) return;
    const rect = el.getBoundingClientRect();
    const dx = ((event.clientX - rect.left) * WIDTH) / rect.width - WIDTH / 2;
    const dy = LAUNCH_Y - ((event.clientY - rect.top) * HEIGHT) / rect.height;
    if (dy > 0) aim(Math.round((Math.atan2(dy, dx) * 180) / Math.PI));
    if (event.type === 'pointerup') {
      pointer.current = null;
      if (dy > 0) fire();
    }
  };
  const cancel = (event) => {
    if (pointer.current === event.pointerId) pointer.current = null;
  };
  const reward = result && skillResultMessage(result, t, info?.symbol);
  let status = t('games.bubble.aim');
  if (last?.cleared) {
    status = t('games.bubble.cleared', { bonus: CLEAR_BONUS });
  } else if (last?.pushed) {
    status = t('games.bubble.pushed');
  } else if (last?.fall) {
    status = t('games.bubble.avalanche', {
      fallen: last.fall,
      points: last.points,
    });
  } else if (last?.points) {
    status = '+' + last.points;
  }
  const rules = (
    <SideBox label={t('操作说明')}>
      <RuleList
        items={[
          t('games.bubble.aim'),
          t('games.bubble.keys'),
          t('games.bubble.scoring'),
          t('games.bubble.pressure'),
          t('games.bubble.bonus', { bonus: CLEAR_BONUS, limit: MAX_SHOTS }),
        ]}
      />
    </SideBox>
  );

  return (
    <GameLayout
      title={t('games.bubble.name')}
      className='bubble-page'
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.bubble.score')}
            extra={rules}
          />
        )
      }
    >
      <PendingReplay replay={pending} />
      <div className='games-stage bubble-stage'>
        <div className='bubble-field'>
          <div className='bubble-hud'>
            <span>
              {t('games.bubble.score')}
              <strong>{hud.score}</strong>
            </span>
            <span>
              {t('games.bubble.round')}
              <strong>{hud.round}</strong>
            </span>
            <span>
              {t('games.bubble.combo')}
              <strong>×{hud.combo || 1}</strong>
            </span>
          </div>
          <div className='bubble-board'>
            <canvas
              ref={canvas}
              tabIndex={playing ? 0 : -1}
              aria-label={t('games.bubble.board')}
              aria-describedby='bubble-controls'
              onKeyDown={keyDown}
              onPointerDown={point}
              onPointerMove={point}
              onPointerUp={point}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
            />
            {playing ? (
              <>
                <button
                  type='button'
                  className='bubble-swap'
                  onClick={swap}
                  title={t('games.bubble.keys')}
                  disabled={flying}
                >
                  <ArrowLeftRight size={17} />
                  {t('games.bubble.swap')}
                </button>
                <div
                  className={
                    'bubble-meter' +
                    (hud.misses === MISS_LIMIT - 1 ? ' is-hot' : '')
                  }
                  title={t('games.bubble.pressure')}
                >
                  {t('games.bubble.misses')} {hud.misses}/{MISS_LIMIT}
                  <div>
                    {Array.from({ length: MISS_LIMIT }, (_, i) => (
                      <i key={i} className={i < hud.misses ? 'is-lit' : ''} />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div
                className={
                  'bubble-overlay' + (phase === 'idle' ? ' is-cover' : '')
                }
              >
                <strong>
                  {phase === 'idle'
                    ? t('games.bubble.name')
                    : t('games.bubble.final', {
                        score: result?.score ?? hud.score,
                      })}
                </strong>
                <p>
                  {phase === 'idle'
                    ? t('games.bubble.description')
                    : t('games.bubble.summary', {
                        popped: hud.popped,
                        dropped: hud.dropped,
                      })}
                </p>
                {phase === 'ended' ? (
                  <button type='button' disabled={busy} onClick={finish}>
                    {t('提交成绩')}
                  </button>
                ) : (
                  <button
                    type='button'
                    disabled={
                      busy || !turnstile.ready || pending.pending.length > 0
                    }
                    onClick={start}
                  >
                    {phase === 'idle' ? (
                      <Play size={16} fill='currentColor' />
                    ) : (
                      <RotateCcw size={17} />
                    )}
                    {phase === 'idle' ? t('开始游戏') : t('games.bubble.again')}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className='bubble-actions'>
            <span role='status'>{status}</span>
            {playing && (
              <button
                type='button'
                onClick={finish}
                disabled={flying || !hud.shots}
              >
                {t('结束并结算')}
              </button>
            )}
          </div>
        </div>
        <div id='bubble-controls'>{t('games.bubble.keys')}</div>
        {(phase === 'idle' || phase === 'done') && (
          <PlayTurnstile turnstile={turnstile} />
        )}
        {(error || reward) && (
          <StageMessage
            kind={error ? 'error' : reward.kind}
            note={reward?.note}
          >
            {error || reward.text}
          </StageMessage>
        )}
      </div>
    </GameLayout>
  );
}
