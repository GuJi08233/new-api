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
import { Button } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { ChevronsDown, FastForward, Play } from 'lucide-react';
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
import { createRenderer } from './canvas';
import {
  createGame,
  launch,
  step,
  recall,
  WIDTH,
  HEIGHT,
  FLOOR,
  MAX_ANGLE,
  MAX_TURNS,
  TICKS_PER_SECOND,
} from './engine';
import './ballz.css';

const AIM_ANIMATION_MS = 1200;
const stats = ({ turn, score, balls, broken, flying, bonus }) => ({
  turn,
  score,
  balls,
  broken,
  flying,
  bonus,
});

export default function Ballz() {
  const { t } = useTranslation();
  const { info, loading, unavailable, reload, patch } = useGameInfo('ballz');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [phase, setPhase] = useState('idle');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [fast, setFast] = useState(false);
  const canvas = useRef(null);
  const game = useRef(null);
  if (!game.current) game.current = createGame(0);
  const [hud, setHud] = useState(() => stats(game.current));
  const shot = useRef(null);
  const angle = useRef(0);
  const wakeCanvas = useRef(null);
  const speed = useRef(1);
  const readyAt = useRef(0);
  const recalling = useRef(false);
  const record = useRef(null);
  const sending = useRef(false);
  const finishRef = useRef(null);
  const playing = phase === 'playing';
  const pending = usePendingReplay('ballz', {
    snapshot: () => (record.current?.angles.length ? record.current : null),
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
      withTurnstile('/api/game/ballz/start', turnstile.take()),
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
    record.current = { session_id, angles: [] };
    game.current = createGame(seed);
    shot.current = null;
    angle.current = 0;
    readyAt.current = 0;
    recalling.current = false;
    setResult(null);
    setHud(stats(game.current));
    setPhase('playing');
    playSound('start');
    canvas.current?.focus({ preventScroll: true });
  };

  const finish = async () => {
    if (
      sending.current ||
      !record.current?.angles.length ||
      game.current.flying
    )
      return;
    sending.current = true;
    shot.current = null;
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
    const { draw, impact, motion } = createRenderer(canvas.current);
    const g = game.current;
    draw(g, angle.current, performance.now(), phase === 'idle');
    if (phase !== 'playing') return;
    let frame = null,
      last,
      animateUntil,
      budget = 0;
    const animate = (now) => {
      frame = null;
      const dt = Math.max(0, Math.min(100, now - last));
      last = now;
      if (g.flying) {
        const score = g.score,
          bonus = g.bonus;
        budget += (dt * speed.current * TICKS_PER_SECOND) / 1000;
        if (recalling.current && now >= readyAt.current) recall(g);
        while (budget >= 1 && g.flying) {
          step(g, impact);
          budget--;
        }
        if (!g.flying) {
          budget = 0;
          recalling.current = false;
          animateUntil = now + AIM_ANIMATION_MS;
        }
        if (!g.flying || score !== g.score || bonus !== g.bonus)
          setHud(stats(g));
      }
      draw(g, angle.current, now);
      if (g.over) {
        finishRef.current();
        return;
      }
      if (g.flying || (!motion?.matches && now < animateUntil)) {
        frame = requestAnimationFrame(animate);
      }
    };
    // Only flight needs continuous frames. Let the guide and the last
    // shards settle, then sleep until input or a motion preference change.
    const wake = () => {
      const now = performance.now();
      animateUntil = now + AIM_ANIMATION_MS;
      if (frame !== null) return;
      last = now;
      frame = requestAnimationFrame(animate);
    };
    wakeCanvas.current = wake;
    motion?.addEventListener?.('change', wake);
    if (g.flying || !motion?.matches) wake();
    return () => {
      wakeCanvas.current = null;
      motion?.removeEventListener?.('change', wake);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [phase, loading, unavailable]);

  const setAim = (degrees) => {
    const next = Math.min(MAX_ANGLE, Math.max(-MAX_ANGLE, degrees));
    if (next === angle.current) return;
    angle.current = next;
    wakeCanvas.current?.();
  };

  const fire = () => {
    const now = performance.now();
    if (
      !playing ||
      sending.current ||
      now < readyAt.current ||
      !launch(game.current, angle.current)
    )
      return;
    record.current.angles.push(angle.current);
    readyAt.current = now + 250;
    wakeCanvas.current?.();
    setHud(stats(game.current));
    playSound('drop');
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
    if (!['ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) return;
    event.preventDefault();
    if (game.current.flying || shot.current) return;
    if (event.code === 'Space') {
      if (!event.repeat) fire();
    } else {
      setAim(angle.current + (event.code === 'ArrowLeft' ? -1 : 1));
    }
  };

  const aim = (event) => {
    if (!playing || game.current.flying || event.isPrimary === false) return;
    const target = event.currentTarget;
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return;
      target.focus({ preventScroll: true });
      target.setPointerCapture(event.pointerId);
      shot.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
    }
    const anchor = shot.current;
    if (anchor && anchor.id !== event.pointerId) return;
    if (!anchor && event.pointerType !== 'mouse') return;
    const bounds = target.getBoundingClientRect();
    // Point directly at the board, or pull down from any anchor to aim up.
    const pull = anchor && event.clientY - anchor.y >= 16;
    const dx = pull
      ? anchor.x - event.clientX
      : event.clientX -
        bounds.left -
        (game.current.launchX / WIDTH) * bounds.width;
    const dy = pull
      ? event.clientY - anchor.y
      : bounds.top + (FLOOR / HEIGHT) * bounds.height - event.clientY;
    setAim(Math.round((Math.atan2(dx, Math.max(1, dy)) * 180) / Math.PI));
    if (event.type === 'pointerup' && anchor) {
      shot.current = null;
      fire();
    }
  };
  const cancel = (event) => {
    if (shot.current?.id === event.pointerId) shot.current = null;
  };
  const reward = result && skillResultMessage(result, t, info?.symbol);
  const rules = (
    <SideBox label={t('操作说明')}>
      <RuleList
        items={[
          t('games.ballz.aim'),
          t('games.ballz.orb'),
          t('games.ballz.landing'),
          t('games.ballz.scoring', { limit: MAX_TURNS }),
          t('games.ballz.recallHint'),
        ]}
      />
    </SideBox>
  );

  return (
    <GameLayout
      title={t('games.ballz.name')}
      className='ballz-page'
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.ballz.score')}
            extra={rules}
          />
        )
      }
    >
      <PendingReplay replay={pending} />
      <div className='games-stage ballz-stage'>
        <div className='ballz-field'>
          <div className='ballz-hud'>
            <span>
              {t('games.ballz.score')}
              <strong>{hud.score}</strong>
            </span>
            <span>
              {t('games.ballz.turn')}
              <strong>{hud.turn}</strong>
            </span>
            <span>
              {t('games.ballz.balls')}
              <strong>
                {hud.balls}
                {hud.bonus > 0 && <small> +{hud.bonus}</small>}
              </strong>
            </span>
            <span>
              {t('games.ballz.broken')}
              <strong>{hud.broken}</strong>
            </span>
          </div>
          <div className='ballz-board'>
            <canvas
              ref={canvas}
              tabIndex={playing ? 0 : -1}
              aria-label={t('games.ballz.board')}
              aria-describedby='ballz-controls'
              onKeyDown={keyDown}
              onPointerDown={aim}
              onPointerMove={aim}
              onPointerUp={aim}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
            />
            {!playing && (
              <div
                className={
                  'ballz-overlay' + (phase === 'idle' ? ' is-cover' : '')
                }
              >
                <strong>
                  {phase === 'idle'
                    ? t('games.ballz.name')
                    : t('games.ballz.final', {
                        score: result?.score ?? hud.score,
                      })}
                </strong>
                {phase === 'idle' && <p>{t('games.ballz.description')}</p>}
                {phase === 'ended' ? (
                  <Button theme='solid' loading={busy} onClick={finish}>
                    {t('提交成绩')}
                  </Button>
                ) : (
                  <Button
                    theme='solid'
                    size='large'
                    loading={busy}
                    disabled={!turnstile.ready || pending.pending.length > 0}
                    icon={<Play size={16} fill='currentColor' />}
                    onClick={start}
                  >
                    {phase === 'idle' ? t('开始游戏') : t('games.ballz.again')}
                  </Button>
                )}
              </div>
            )}
          </div>
          {playing && (
            <div className='ballz-actions'>
              <button
                type='button'
                aria-pressed={fast}
                aria-label={t('games.ballz.speed')}
                title={t('games.ballz.speed')}
                onClick={() => {
                  speed.current = fast ? 1 : 2;
                  setFast(!fast);
                  canvas.current?.focus({ preventScroll: true });
                }}
              >
                <FastForward size={16} />
                ×2
              </button>
              <button
                type='button'
                disabled={!hud.flying}
                title={t('games.ballz.recallHint')}
                onClick={() => {
                  recalling.current = true;
                  canvas.current?.focus({ preventScroll: true });
                }}
              >
                <ChevronsDown size={17} />
                {t('games.ballz.recall')}
              </button>
              <button
                type='button'
                disabled={hud.flying || !record.current?.angles.length}
                onClick={finish}
              >
                {t('结束并结算')}
              </button>
            </div>
          )}
          <div id='ballz-controls'>{t('games.ballz.aim')}</div>
        </div>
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
