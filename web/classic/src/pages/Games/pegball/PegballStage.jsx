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
import { useTranslation } from 'react-i18next';
import { Play, Orbit, Sparkles } from 'lucide-react';
import { StageMessage } from '../common/SideBox';
import { skillResultMessage } from '../common/skillRules';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { playSound } from '../common/sound';
import {
  createGame,
  HEIGHT,
  launch,
  LAUNCH_Y,
  LEVELS,
  MAX_ANGLE,
  multiplier,
  step,
  TICKS_PER_SECOND,
  WIDTH,
} from './engine';
import { createRenderer } from './canvas';

const stats = (g) => ({
  score: g.score,
  balls: g.balls,
  oranges: g.oranges,
  level: Math.min(LEVELS, g.cleared + 1),
  mult: multiplier(g),
  caught: g.last?.caught || 0,
  flying: g.flying,
  shots: g.shots,
});

export default function PegballStage({
  ready,
  startSession,
  pending,
  record,
  onSettled,
  symbol,
  children,
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState('idle');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const game = useRef(null);
  if (!game.current) game.current = createGame(7);
  const [hud, setHud] = useState(() => stats(game.current));
  const canvas = useRef(null);
  const angle = useRef(0);
  const pointer = useRef(null);
  const sessionId = useRef(null);
  const sending = useRef(false);
  const finishRef = useRef(null);
  const redraw = useRef(null);
  const playing = phase === 'playing';

  const start = async () => {
    if (sending.current || !ready) return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    const response = await startSession();
    sending.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      return;
    }
    const { seed, session_id } = response.data;
    pending.beginSession(session_id);
    sessionId.current = session_id;
    record.current = null;
    game.current = createGame(seed);
    angle.current = 0;
    setHud(stats(game.current));
    setResult(null);
    setPhase('playing');
    playSound('start');
    canvas.current?.focus({ preventScroll: true });
  };

  const finish = async () => {
    if (sending.current || game.current.flying || !record.current) return;
    sending.current = true;
    pointer.current = null;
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
      setResult(response.data);
      onSettled(response.data);
    }
    record.current = null;
    setPhase('done');
  };
  finishRef.current = finish;

  useEffect(() => {
    if (!canvas.current) return;
    const view = canvas.current.ownerDocument.defaultView;
    const { draw, impact } = createRenderer(canvas.current);
    const g = game.current;
    draw(g, angle.current, playing);
    if (!playing) return;
    let frame = null,
      last = 0,
      budget = 0;
    const hit = (x, y, kind, points) => {
      impact(x, y, kind, points, g.ticks);
      playSound('peg', { pitch: 1 + Math.min(g.last.hits.length, 12) / 16 });
    };
    const animate = (now) => {
      frame = null;
      budget += Math.max(0, Math.min(100, now - last)) * TICKS_PER_SECOND;
      last = Math.max(last, now);
      const score = g.score,
        caught = g.caught;
      while (budget >= 1000 && g.flying) {
        step(g, hit);
        budget -= 1000;
      }
      if (caught !== g.caught) playSound('score');
      if (!g.flying || score !== g.score || caught !== g.caught)
        setHud(stats(g));
      draw(g, angle.current, !g.over);
      if (g.flying) {
        frame = view.requestAnimationFrame(animate);
        return;
      }
      // Only finished flights are eligible for replay on page hide or retry.
      record.current = {
        session_id: sessionId.current,
        angles: [...(record.current?.angles ?? []), angle.current],
      };
      if (g.over) finishRef.current();
    };
    // Aim changes are single, synchronous repaints. No idle animation timer.
    redraw.current = () => {
      if (!g.flying) {
        draw(g, angle.current, true);
        return;
      }
      last = view.performance.now();
      budget = 0;
      frame = view.requestAnimationFrame(animate);
    };
    if (g.flying) redraw.current();
    return () => {
      redraw.current = null;
      if (frame !== null) view.cancelAnimationFrame(frame);
    };
  }, [playing, record]);

  const aim = (next) => {
    const degrees = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, next));
    if (angle.current === degrees) return;
    angle.current = degrees;
    redraw.current?.();
  };
  const fire = () => {
    if (
      !playing ||
      pointer.current !== null ||
      sending.current ||
      !launch(game.current, angle.current)
    )
      return;
    setHud(stats(game.current));
    redraw.current?.();
    playSound('drop');
  };
  const keyDown = (e) => {
    if (
      !playing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      shouldIgnoreGameKey(e)
    )
      return;
    if (!['ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) return;
    e.preventDefault();
    if (game.current.flying || pointer.current !== null) return;
    if (e.code === 'Space') {
      if (!e.repeat) fire();
    } else aim(angle.current + (e.code === 'ArrowLeft' ? -1 : 1));
  };
  const point = (e) => {
    if (!playing || game.current.flying || e.isPrimary === false) return;
    const target = e.currentTarget;
    if (e.type === 'pointerdown') {
      if (e.button !== 0 || pointer.current !== null) return;
      target.focus({ preventScroll: true });
      target.setPointerCapture(e.pointerId);
      pointer.current = e.pointerId;
    }
    if (
      pointer.current !== e.pointerId &&
      !(
        pointer.current === null &&
        e.pointerType === 'mouse' &&
        e.type === 'pointermove'
      )
    )
      return;
    const rect = target.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * WIDTH) / rect.width - WIDTH / 2;
    const y = ((e.clientY - rect.top) * HEIGHT) / rect.height - LAUNCH_Y;
    aim(Math.round((Math.atan2(x, Math.max(1, y)) * 180) / Math.PI));
    if (e.type === 'pointerup') {
      pointer.current = null;
      fire();
    }
  };
  const cancel = (e) => {
    if (pointer.current === e.pointerId) pointer.current = null;
  };
  const reward = result && skillResultMessage(result, t, symbol);
  return (
    <div className='games-stage pegball-stage'>
      <div className='pegball-machine'>
        <div className='pegball-hud'>
          <span>
            {t('games.pegball.score')}
            <strong>{hud.score}</strong>
          </span>
          <span>
            {t('games.pegball.level')}
            <strong>
              {hud.level}
              <small> / {LEVELS}</small>
            </strong>
          </span>
          <span>
            {t('games.pegball.oranges')}
            <strong>{hud.oranges}</strong>
          </span>
          <span>
            {t('games.pegball.balls')}
            <strong>{hud.balls}</strong>
          </span>
        </div>
        <div className='pegball-board'>
          <canvas
            ref={canvas}
            tabIndex={playing ? 0 : -1}
            aria-label={t('games.pegball.board')}
            aria-describedby='pegball-controls'
            onKeyDown={keyDown}
            onPointerDown={point}
            onPointerMove={point}
            onPointerUp={point}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
          />
          {!playing && (
            <div className='pegball-overlay'>
              <div className='pegball-card'>
                <Orbit size={32} aria-hidden='true' />
                <strong>
                  {phase === 'idle'
                    ? t('games.pegball.name')
                    : t('games.pegball.final', {
                        score: result?.score ?? hud.score,
                      })}
                </strong>
                <p>
                  {phase === 'idle'
                    ? t('games.pegball.description')
                    : t('games.pegball.summary', {
                        cleared:
                          result?.detail?.cleared ?? game.current.cleared,
                        caught: result?.detail?.caught ?? game.current.caught,
                      })}
                </p>
                {phase === 'ended' ? (
                  <button type='button' disabled={busy} onClick={finish}>
                    {t('提交成绩')}
                  </button>
                ) : (
                  <button
                    type='button'
                    disabled={busy || !ready || pending.pending.length > 0}
                    onClick={start}
                  >
                    <Play size={16} fill='currentColor' aria-hidden='true' />
                    {phase === 'idle'
                      ? t('开始游戏')
                      : t('games.pegball.again')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        {playing && (
          <div className='pegball-actions'>
            <strong>
              <Sparkles size={16} aria-hidden='true' />×{hud.mult}
            </strong>
            <span role='status'>
              {hud.caught > 0 &&
                t('games.pegball.caught', { balls: hud.caught })}
            </span>
            <button
              type='button'
              disabled={hud.flying || !hud.shots}
              onClick={finish}
            >
              {t('结束并结算')}
            </button>
          </div>
        )}
        <p id='pegball-controls'>{t('games.pegball.aim')}</p>
      </div>
      {(phase === 'idle' || phase === 'done') && children}
      {(error || reward) && (
        <StageMessage kind={error ? 'error' : reward.kind} note={reward?.note}>
          {error || reward.text}
        </StageMessage>
      )}
    </div>
  );
}
