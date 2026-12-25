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
import {
  Bomb,
  Castle,
  ChevronsUp,
  Crown,
  FastForward,
  Flag,
  Gem,
  Heart,
  MapPin,
  Pause,
  Play,
  Snowflake,
  Swords,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
} from '../common/skill';
import { gamePost, withTurnstile } from '../common/api';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { playSound } from '../common/sound';
import { createRenderer } from './canvas';
import {
  COLUMNS,
  ROWS,
  HZ,
  WAVES,
  TOWERS,
  MAX_ACTIONS,
  applyAction,
  bonus,
  createGame,
  refund,
  step,
  towerAt,
  waveSize,
} from './engine';
import './towerdefense.css';

const icons = { sword: Swords, frost: Snowflake, thunder: Zap, cannon: Bomb };
const readHud = (g) => ({
  wave: g.wave,
  gold: g.gold,
  score: g.score,
  lives: g.lives,
  wait: g.wait,
  passed: g.spawned - g.enemies.length,
});

export default function TowerDefense() {
  const { t } = useTranslation();
  const { info, loading, unavailable, reload, patch } =
    useGameInfo('towerdefense');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const canvas = useRef(null);
  const renderer = useRef(null);
  const game = useRef(null);
  if (!game.current) game.current = createGame(0);
  const record = useRef(null);
  const sending = useRef(false);
  const finishRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [hud, setHud] = useState(() => readHud(game.current));
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [kind, setKind] = useState('sword');
  const [cell, setCell] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const selection = useRef(null);
  const playing = phase === 'playing';
  const activeWave = playing && !paused ? hud.wave : 0;
  // Keep the unfinished part of a tick across speed changes and pauses.
  // Only the wall-clock reference resets when the scheduler restarts.
  const tickBudget = useRef(0);
  const snapshot = () => {
    const g = game.current;
    if (!record.current || !g.tick) return null;
    return { ...record.current, ticks: g.tick, score: g.score };
  };
  const pending = usePendingReplay('towerdefense', {
    snapshot,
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
      withTurnstile('/api/game/towerdefense/start', turnstile.take()),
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
    tickBudget.current = 0;
    game.current = createGame(seed);
    pending.beginSession(session_id);
    record.current = { session_id, actions: [] };
    setResult(null);
    setPaused(false);
    setSpeed(1);
    setCell(null);
    setBlocked(false);
    setKind('sword');
    setHud(readHud(game.current));
    setPhase('playing');
    playSound('start');
    canvas.current?.focus({ preventScroll: true });
  };

  const finish = async () => {
    const payload = snapshot();
    if (!payload || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    setPhase('ended');
    const response = await pending.send(payload);
    sending.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      if (response.network || response.limited) return;
    } else {
      const { balance, progress, best_score } = response.data;
      patch({ balance, progress, best_score });
      setResult(response.data);
      playSkillFeedback(response.data, game.current.won);
    }
    record.current = null;
    setPhase('done');
  };
  finishRef.current = finish;

  useEffect(() => {
    if (!canvas.current) return;
    const view = createRenderer(canvas.current, game.current);
    renderer.current = view;
    const redraw = () => {
      view.clear();
      view.draw(selection.current, phase === 'idle');
    };
    const visibility = () => {
      if (doc.hidden && game.current.wave && !game.current.over)
        setPaused(true);
    };
    view.motion?.addEventListener('change', redraw);
    const doc = canvas.current.ownerDocument;
    doc.addEventListener('visibilitychange', visibility);
    return () => {
      view.motion?.removeEventListener('change', redraw);
      doc.removeEventListener('visibilitychange', visibility);
      renderer.current = null;
    };
  }, [loading, unavailable, phase]);

  useEffect(() => {
    selection.current = cell && playing ? { ...cell, kind } : null;
    renderer.current?.draw(selection.current, phase === 'idle');
  }, [cell, kind, playing, phase, loading, unavailable, hud.gold]);

  useEffect(() => {
    const view = renderer.current;
    if (!activeWave || !view) return;
    const g = game.current;
    let frame,
      timer,
      last = performance.now();
    const advance = () => {
      const now = performance.now();
      tickBudget.current += Math.min(250, Math.max(0, now - last)) * speed;
      last = now;
      const tickMs = 1000 / HZ;
      const before = g.tick;
      const { score, lives, spawned, wait, wave } = g;
      while (tickBudget.current >= tickMs && !g.over) {
        view.age();
        step(g, view.impact);
        tickBudget.current -= tickMs;
      }
      if (g.tick !== before) {
        if (g.wait && !wait) view.clear();
        if (!wait || !g.wait) view.draw(selection.current);
        if (
          score !== g.score ||
          lives !== g.lives ||
          spawned !== g.spawned ||
          wave !== g.wave ||
          wait !== g.wait ||
          g.over
        )
          setHud(readHud(g));
      }
      if (g.over) {
        finishRef.current();
        return;
      }
      // Between waves only the countdown changes. The board sleeps until
      // an input or the next spawn. A paused or unstarted game schedules nothing.
      if (g.wait) timer = setTimeout(advance, 100);
      else frame = requestAnimationFrame(advance);
    };
    advance();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [activeWave, speed, loading, unavailable]);

  const command = (op) => {
    const g = game.current;
    if (
      !playing ||
      sending.current ||
      record.current.actions.length >= MAX_ACTIONS
    )
      return;
    const a = { tick: g.tick, op };
    if (op !== 'call_wave') Object.assign(a, cell);
    if (op === 'build') a.kind = kind;
    if (!applyAction(g, a)) return;
    record.current.actions.push(a);
    setHud(readHud(g));
    setCell(null);
    setBlocked(false);
    playSound(op === 'build' ? 'drop' : 'click');
  };

  const choose = (x, y) => {
    if (!playing || x < 0 || y < 0 || x >= COLUMNS || y >= ROWS) return;
    const road = game.current.road[y * COLUMNS + x];
    setBlocked(road);
    setCell(road ? null : { x, y });
  };
  const tap = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) * COLUMNS) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * ROWS) / rect.height);
    if (cell?.x === x && cell.y === y && !towerAt(game.current, x, y))
      command('build');
    else choose(x, y);
  };
  const keyDown = (event) => {
    if (!playing || event.altKey || event.ctrlKey || event.metaKey) return;
    const { x = 0, y = 0 } = cell ?? {};
    const shifts = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const delta = shifts[event.key];
    if (delta) {
      event.preventDefault();
      let col = x,
        row = y;
      do {
        col = (col + delta[0] + COLUMNS) % COLUMNS;
        row = (row + delta[1] + ROWS) % ROWS;
      } while (game.current.road[row * COLUMNS + col]);
      choose(col, row);
    } else if (event.key === 'Enter' && cell && !event.repeat) {
      event.preventDefault();
      command(towerAt(game.current, x, y) ? 'upgrade' : 'build');
    } else if (event.key === 'Escape') {
      setCell(null);
    }
  };

  const names = {
    sword: t('games.towerdefense.sword'),
    frost: t('games.towerdefense.frost'),
    thunder: t('games.towerdefense.thunder'),
    cannon: t('games.towerdefense.cannon'),
  };
  const tips = {
    sword: t('games.towerdefense.swordTip'),
    frost: t('games.towerdefense.frostTip'),
    thunder: t('games.towerdefense.thunderTip'),
    cannon: t('games.towerdefense.cannonTip'),
  };
  const maps = [
    t('games.towerdefense.cloud'),
    t('games.towerdefense.ice'),
    t('games.towerdefense.lava'),
  ];
  const tower = cell && towerAt(game.current, cell.x, cell.y);
  const price = tower
    ? TOWERS[tower.kind].cost[tower.level]
    : TOWERS[kind].cost[0];
  const canCall = !hud.wave || hud.wait > 0;
  const wave = canCall ? hud.wave + 1 : hud.wave;
  const boss = wave % 5 === 0;
  const reward = result && skillResultMessage(result, t, info?.symbol);
  const rules = (
    <SideBox label={t('操作说明')}>
      <RuleList
        items={[
          t('games.towerdefense.how'),
          t('games.towerdefense.economy'),
          t('games.towerdefense.timing'),
          t('games.towerdefense.enemies'),
        ]}
      />
    </SideBox>
  );
  return (
    <GameLayout
      title={t('games.towerdefense.name')}
      className='td-page'
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.towerdefense.score')}
            extra={rules}
          />
        )
      }
    >
      <PendingReplay replay={pending} />
      <div className='games-stage td-stage'>
        <div className='td-field'>
          <div className='td-header'>
            <strong>
              <MapPin size={16} />
              {maps[game.current.map - 1]}
            </strong>
            <div className='td-waves' aria-hidden='true'>
              {Array.from({ length: WAVES }, (_, i) => (
                <i
                  key={i}
                  className={
                    i < hud.wave - (canCall || game.current.won ? 0 : 1)
                      ? 'is-clear'
                      : i === wave - 1
                        ? 'is-current'
                        : ''
                  }
                />
              ))}
            </div>
            <strong className={boss ? 'td-boss' : ''}>
              {boss ? (
                <>
                  <Crown size={17} />
                  {t('games.towerdefense.boss')}
                </>
              ) : (
                t('games.towerdefense.wave')
              )}{' '}
              {wave}/{WAVES}
            </strong>
          </div>
          <div className='td-hud'>
            <span>
              <Heart size={17} />
              {t('games.towerdefense.lives')}
              <b>{hud.lives}</b>
            </span>
            <span>
              <Gem size={17} />
              {t('games.towerdefense.gold')}
              <b>{hud.gold}</b>
            </span>
            <span>
              <Trophy size={17} />
              {t('games.towerdefense.score')}
              <b>{hud.score}</b>
            </span>
          </div>
          <div className='td-board'>
            <canvas
              ref={canvas}
              tabIndex={playing ? 0 : -1}
              aria-label={t('games.towerdefense.board')}
              onClick={tap}
              onKeyDown={keyDown}
            />
            {!playing && (
              <div className='td-cover'>
                <div className='td-banner'>
                  <Castle size={25} />
                  <strong>
                    {phase === 'idle'
                      ? t('games.towerdefense.name')
                      : game.current.won
                        ? t('games.towerdefense.won')
                        : game.current.over
                          ? t('games.towerdefense.lost')
                          : t('games.towerdefense.ended')}
                  </strong>
                  <span>
                    {phase === 'idle'
                      ? t('games.towerdefense.description')
                      : t('games.towerdefense.final', {
                          score: result?.score ?? hud.score,
                          kills: game.current.kills,
                        })}
                  </span>
                  {phase === 'ended' ? (
                    <button
                      className='td-primary'
                      disabled={busy}
                      onClick={finish}
                    >
                      {t('提交成绩')}
                    </button>
                  ) : (
                    <button
                      className='td-primary'
                      disabled={
                        busy || !turnstile.ready || pending.pending.length > 0
                      }
                      onClick={start}
                    >
                      <Play size={16} fill='currentColor' />
                      {phase === 'idle'
                        ? t('开始游戏')
                        : t('games.towerdefense.again')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          {playing && (
            <>
              <div className='td-controls'>
                <button
                  aria-label={t('games.towerdefense.speed')}
                  aria-pressed={speed === 2}
                  onClick={() => setSpeed(speed === 1 ? 2 : 1)}
                >
                  <FastForward size={17} />
                  {speed}×
                </button>
                <button
                  aria-label={
                    paused
                      ? t('games.towerdefense.resume')
                      : t('games.towerdefense.pause')
                  }
                  disabled={!hud.wave}
                  onClick={() => setPaused(!paused)}
                >
                  {paused ? (
                    <>
                      <Play size={16} />
                      {t('games.towerdefense.resume')}
                    </>
                  ) : (
                    <Pause size={16} />
                  )}
                </button>
                {paused ? (
                  <button disabled={!game.current.tick} onClick={finish}>
                    {t('结束并结算')}
                  </button>
                ) : canCall ? (
                  <button
                    className='td-primary'
                    onClick={() => command('call_wave')}
                  >
                    <Flag size={16} />
                    {hud.wait
                      ? t('games.towerdefense.early', {
                          seconds: Math.ceil(hud.wait / HZ),
                          bonus: bonus(hud),
                        })
                      : t('games.towerdefense.call')}
                  </button>
                ) : (
                  <span className='td-progress'>
                    {t('games.towerdefense.progress', {
                      count: hud.passed,
                      total: waveSize(wave),
                    })}
                  </span>
                )}
              </div>
              <div className='td-deck'>
                {Object.entries(icons).map(([key, Icon]) => (
                  <button
                    key={key}
                    className={'td-' + key}
                    aria-pressed={!tower && kind === key}
                    title={tips[key]}
                    onClick={() => {
                      setBlocked(false);
                      setKind(key);
                      if (tower) setCell(null);
                    }}
                  >
                    <Icon size={22} />
                    <b>{names[key]}</b>
                    <small>
                      <Gem size={12} />
                      {TOWERS[key].cost[0]}
                    </small>
                  </button>
                ))}
              </div>
              <div className='td-tools' aria-live='polite'>
                {cell ? (
                  <>
                    <span>
                      {names[tower?.kind ?? kind]}{' '}
                      {tower &&
                        t('games.towerdefense.level', { level: tower.level })}
                    </span>
                    <button
                      className='td-primary'
                      disabled={!price || price > hud.gold}
                      onClick={() => command(tower ? 'upgrade' : 'build')}
                    >
                      {tower && <ChevronsUp size={15} />}
                      {tower
                        ? price
                          ? t('games.towerdefense.upgrade')
                          : t('games.towerdefense.max')
                        : t('games.towerdefense.build')}
                      {price && (
                        <>
                          <Gem size={13} />
                          {price}
                        </>
                      )}
                    </button>
                    {tower && (
                      <button
                        className='td-sell'
                        onClick={() => command('sell')}
                      >
                        {t('games.towerdefense.sell')} +{refund(tower)}
                      </button>
                    )}
                    <button
                      aria-label={t('games.towerdefense.cancel')}
                      onClick={() => setCell(null)}
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <span>
                    {blocked
                      ? t('games.towerdefense.blocked')
                      : t('games.towerdefense.choose')}
                  </span>
                )}
              </div>
              <div className='td-tip'>
                {price > hud.gold && cell
                  ? t('games.towerdefense.poor')
                  : tips[tower?.kind ?? kind]}
              </div>
            </>
          )}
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
