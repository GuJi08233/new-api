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
import { Heart, Pause, Play, Sparkles, Timer, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { skillResultMessage } from '../common/skillRules';
import { playSound } from '../common/sound';
import { choose, createGame, DURATION, HZ, step } from './engine';
import { createRenderer } from './canvas';

const TICK_MS = 1000 / HZ;
const PAD = [
  [8, 'nw', '↖'],
  [1, 'n', '↑'],
  [2, 'ne', '↗'],
  [7, 'w', '←'],
  [0, 'stop', '·'],
  [3, 'e', '→'],
  [6, 'sw', '↙'],
  [5, 's', '↓'],
  [4, 'se', '↘'],
];
const KEY_DIR = {
  w: [0, -1],
  ArrowUp: [0, -1],
  d: [1, 0],
  ArrowRight: [1, 0],
  s: [0, 1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  ArrowLeft: [-1, 0],
};
const DIR_BY_VECTOR = {
  '0,0': 0,
  '0,-1': 1,
  '1,-1': 2,
  '1,0': 3,
  '1,1': 4,
  '0,1': 5,
  '-1,1': 6,
  '-1,0': 7,
  '-1,-1': 8,
};
const CARD_NAMES = [
  'blades',
  'bolts',
  'boomerang',
  'nova',
  'haste',
  'magnet',
  'fury',
  'vital',
];
const readHud = (g) => ({
  tick: g.tick,
  hp: g.hp,
  maxHp: g.maxHp,
  xp: g.xp,
  xpNext: g.xpNext,
  level: g.level,
  score: g.score,
  kills: g.kills,
  pending: g.pending,
});

function directionFromKeys(keys) {
  let x = 0,
    y = 0;
  for (const key of keys) {
    const vector = KEY_DIR[key];
    if (vector) {
      x += vector[0];
      y += vector[1];
    }
  }
  x = Math.max(-1, Math.min(1, x));
  y = Math.max(-1, Math.min(1, y));
  return DIR_BY_VECTOR[`${x},${y}`] ?? 0;
}

// A checkpoint taken while the upgrade menu is open must replay without
// guessing the player's choice. Commit that tick only once a card is chosen.
function recordTick(record, g, dir) {
  const last = record.moves.at(-1);
  if (last && last[0] === dir) last[1]++;
  else record.moves.push([dir, 1]);
  record.ticks = g.tick;
  record.score = g.score;
}

export default function Arena({
  ready,
  symbol,
  record,
  pendingReplay,
  startSession,
  onSettled,
}) {
  const { t } = useTranslation();
  const canvas = useRef(null);
  const renderer = useRef(null);
  const game = useRef(null);
  if (!game.current) game.current = createGame(0);
  const pendingDir = useRef(0);
  const direction = useRef(0);
  const sending = useRef(false);
  const finishRef = useRef(null);
  const [phase, setPhase] = useState('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [hud, setHud] = useState(() => readHud(game.current));
  const playing = phase === 'playing';
  const paused = phase === 'paused';
  const running = playing && !hud.pending;

  const start = async () => {
    if (sending.current || !ready) return;
    if (pendingReplay.hasPending()) {
      pendingReplay.release();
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
    if (!renderer.current) return;
    const { seed, session_id: sessionId } = response.data;
    game.current = createGame(seed);
    record.current = {
      session_id: sessionId,
      moves: [],
      picks: [],
      ticks: 0,
      score: 0,
    };
    pendingReplay.beginSession(sessionId);
    direction.current = 0;
    setResult(null);
    setHud(readHud(game.current));
    renderer.current.draw(game.current);
    setPhase('playing');
    playSound('start');
    canvas.current?.focus({ preventScroll: true });
  };

  const finish = async () => {
    const payload = record.current;
    if (!payload?.ticks || sending.current || game.current.pending) return;
    sending.current = true;
    setPhase('ended');
    setBusy(true);
    setError('');
    const response = await pendingReplay.send(payload);
    sending.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      if (response.network || response.limited) return;
    } else {
      setResult(response.data);
      onSettled(response.data, game.current.won);
    }
    record.current = null;
    setPhase('done');
  };
  finishRef.current = finish;

  useEffect(() => {
    renderer.current = createRenderer(canvas.current);
    renderer.current.draw(game.current, true);
    return () => {
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const view = canvas.current.ownerDocument.defaultView;
    const g = game.current;
    const scene = renderer.current;
    let frame;
    let last = view.performance.now();
    let budget = 0;
    const advance = (now) => {
      if (sending.current || !record.current) return;
      budget += Math.min(250, Math.max(0, now - last));
      last = now;
      const before = g.tick;
      while (budget >= TICK_MS && !g.over && !g.pending) {
        const dir = direction.current;
        if (!step(g, dir)) break;
        if (g.pending) pendingDir.current = dir;
        else recordTick(record.current, g, dir);
        budget -= TICK_MS;
      }
      if (g.tick !== before) {
        scene.age(now);
        scene.draw(g);
        setHud(readHud(g));
      }
      if (g.over) finishRef.current();
      else if (!g.pending) frame = view.requestAnimationFrame(advance);
    };
    frame = view.requestAnimationFrame(advance);
    return () => view.cancelAnimationFrame(frame);
  }, [running, record]);

  useEffect(() => {
    if (!running) return;
    const target = canvas.current.ownerDocument.defaultView;
    const keys = new Set();
    const reset = () => {
      keys.clear();
      direction.current = 0;
    };
    const down = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (!KEY_DIR[key]) return;
      event.preventDefault();
      keys.add(key);
      direction.current = directionFromKeys(keys);
    };
    const up = (event) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (keys.delete(key)) direction.current = directionFromKeys(keys);
    };
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', reset);
    return () => {
      reset();
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      target.removeEventListener('blur', reset);
    };
  }, [running]);

  const chooseCard = (index) => {
    if (!choose(game.current, index)) return;
    record.current.picks.push(index);
    recordTick(record.current, game.current, pendingDir.current);
    setHud(readHud(game.current));
    renderer.current.impact(
      game.current.offer[index],
      game.current.x,
      game.current.y,
    );
    renderer.current.draw(game.current);
    playSound('levelUp');
  };

  const stopMoving = () => {
    direction.current = 0;
  };
  const resultMessage = result && skillResultMessage(result, t, symbol);
  const remaining = DURATION - Math.floor(hud.tick / HZ);
  return (
    <div className='games-stage survivor-stage'>
      <div className='survivor-hud'>
        <span>
          <Heart size={16} /> {hud.hp}/{hud.maxHp}
        </span>
        <span>
          <Sparkles size={16} /> Lv.{hud.level} · {hud.kills}
        </span>
        <span>
          <Trophy size={16} /> {hud.score}
        </span>
        <span>
          <Timer size={16} /> {remaining}s
        </span>
      </div>
      <div className='survivor-xp'>
        <i
          style={{ width: `${Math.min(100, (hud.xp / hud.xpNext) * 100)}%` }}
        />
      </div>
      <div className='survivor-board'>
        <canvas
          ref={canvas}
          tabIndex={running ? 0 : -1}
          aria-label={t('games.survivor.board')}
        />
        {!playing && !paused && !hud.pending && (
          <div className='survivor-cover'>
            <div className='survivor-banner'>
              <strong>
                {phase === 'idle'
                  ? t('games.survivor.name')
                  : game.current.won
                    ? t('games.survivor.won')
                    : t('games.survivor.ended')}
              </strong>
              <span>
                {phase === 'idle'
                  ? t('games.survivor.description')
                  : t('games.survivor.final', {
                      score: result?.score ?? hud.score,
                      kills: hud.kills,
                    })}
              </span>
              {error && <span role='alert'>{error}</span>}
              {phase === 'ended' ? (
                <button
                  className='survivor-primary'
                  disabled={busy}
                  onClick={finish}
                >
                  {t('提交成绩')}
                </button>
              ) : (
                <button
                  className='survivor-primary'
                  disabled={busy || !ready}
                  onClick={start}
                >
                  <Play size={16} />{' '}
                  {phase === 'idle' ? t('开始游戏') : t('games.survivor.again')}
                </button>
              )}
              {resultMessage && <span role='status'>{resultMessage.text}</span>}
              {resultMessage?.note && <small>{resultMessage.note}</small>}
            </div>
          </div>
        )}
        {paused && (
          <div className='survivor-cover'>
            <div className='survivor-banner'>
              <strong>{t('games.survivor.paused')}</strong>
              <button
                className='survivor-primary'
                onClick={() => setPhase('playing')}
              >
                <Play size={16} /> {t('games.survivor.resume')}
              </button>
            </div>
          </div>
        )}
        {hud.pending && playing && (
          <div className='survivor-upgrade'>
            <h3>{t('games.survivor.levelUp', { level: hud.level + 1 })}</h3>
            <div className='survivor-cards'>
              {game.current.offer.map((card, index) => (
                <button
                  className='survivor-card'
                  key={`${card}-${index}`}
                  onClick={() => chooseCard(index)}
                >
                  <b>{t(`games.survivor.card.${CARD_NAMES[card]}`)}</b>
                  <small>{t('games.survivor.choose')}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className='survivor-controls'>
        <div
          className='survivor-joystick'
          role='group'
          aria-label={t('games.survivor.joystick')}
          onPointerUp={stopMoving}
          onPointerCancel={stopMoving}
          onPointerLeave={stopMoving}
        >
          {PAD.map(([dir, name, arrow]) => (
            <button
              key={dir}
              disabled={!running}
              onPointerDown={() => {
                direction.current = dir;
              }}
              aria-label={t(`games.survivor.${name}`)}
            >
              {arrow}
            </button>
          ))}
        </div>
        {running && (
          <>
            <button className='survivor-end' onClick={() => setPhase('paused')}>
              <Pause size={15} /> {t('games.survivor.pause')}
            </button>
            <button
              className='survivor-end'
              disabled={!hud.tick}
              onClick={finish}
            >
              {t('结束并结算')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
