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
import { useTranslation } from 'react-i18next';
import { getGameMetaMap } from '../../../constants/game.constants';
import { gamePost, withTurnstile } from '../common/api';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import Board from './Board';
import { MAX_MOVES, MAX_MOVES_PER_SECOND, newGame, place } from './engine';
import './colorlines.css';

const finishPayload = (run) => ({
  session_id: run.sessionId,
  moves: run.moves.map(([from, to]) => [from, to]),
});

export default function ColorLinesPage() {
  const { t } = useTranslation();
  const meta = getGameMetaMap(t).colorlines;
  const { info, patch, reload, loading, unavailable } =
    useGameInfo('colorlines');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [phase, setPhase] = useState('idle');
  const [game, setGame] = useState(null);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState(null);
  const runRef = useRef(null);
  const mountedRef = useRef(false);
  const playing = phase === 'playing';

  const replay = usePendingReplay('colorlines', {
    snapshot: () => {
      const run = runRef.current;
      return run && !run.submitted && run.moves.length
        ? finishPayload(run)
        : null;
    },
    onSettled: () => reload(true),
  });
  const sendReplay = replay.send;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const start = async () => {
    if (phase === 'starting' || !turnstile.ready) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    setPhase('starting');
    setNotice('');
    const response = await gamePost(
      withTurnstile('/api/game/colorlines/start', turnstile.take()),
      {},
      t,
    );
    if (!mountedRef.current) return;
    if (response.error) {
      setNotice(response.error);
      setPhase('idle');
      return;
    }
    const nextGame = newGame(response.data.seed);
    const run = {
      sessionId: response.data.session_id,
      game: nextGame,
      moves: [],
      submitted: false,
      previousBest: info?.best_score || 0,
    };
    runRef.current = run;
    replay.beginSession(run.sessionId);
    setGame(nextGame);
    setResult(null);
    setNotice('');
    setPhase('playing');
  };

  const finish = useCallback(async () => {
    const run = runRef.current;
    if (!run || run.submitting || run.submitted || !run.moves.length) return;
    run.submitting = true;
    setPhase('submitting');
    const response = await sendReplay(finishPayload(run));
    if (!mountedRef.current || runRef.current !== run) return;
    run.submitting = false;
    if (response.network || response.limited) {
      setNotice(response.error || t('games.colorlines.retry'));
      setPhase('playing');
      return;
    }
    run.submitted = true;
    if (response.error) {
      setResult({ rejected: response.error });
    } else {
      const data = response.data;
      setResult({ ...data, newRecord: data.score > run.previousBest });
      patch({
        balance: data.balance,
        progress: data.progress,
        best_score: data.best_score,
      });
    }
    setPhase('result');
  }, [patch, sendReplay, t]);

  const move = useCallback(
    (from, to) => {
      const run = runRef.current;
      if (!run || phase !== 'playing') return;
      const next = place(run.game, from, to);
      if (!next) return;
      run.game = next;
      run.moves.push([from, to]);
      setGame(next);
      if (next.over) setNotice(t('games.colorlines.over'));
    },
    [phase, t],
  );

  const abandon = () => {
    replay.release();
    runRef.current = null;
    setGame(null);
    setResult(null);
    setNotice('');
    setPhase('idle');
    reload(true);
  };

  const score = result?.score ?? game?.score ?? 0;
  return (
    <div className='colorlines-page'>
      <div className='colorlines-main'>
        <main className='colorlines-stage'>
          <div className='colorlines-heading'>
            <div>
              <h1>{meta.name}</h1>
              <p>{meta.description}</p>
            </div>
            <strong
              className='colorlines-score'
              aria-label={t('games.colorlines.score')}
            >
              {score}
            </strong>
          </div>
          {unavailable ? (
            <p className='colorlines-status' role='alert'>
              {unavailable}
            </p>
          ) : loading ? (
            <p className='colorlines-status' role='status'>
              {t('加载中')}
            </p>
          ) : game ? (
            <>
              <Board
                game={game}
                disabled={!playing}
                cleared={game.last?.cleared || []}
                spawned={game.last?.spawned || []}
                onMove={move}
              />
              <div
                className='colorlines-next'
                aria-label={t('games.colorlines.next')}
              >
                <span>{t('games.colorlines.next')}</span>
                <div className='colorlines-next-list'>
                  {game.next.map((color, index) => (
                    <span
                      className={`cl-gem cl-gem-${['', 'circle', 'diamond', 'triangle', 'square', 'star', 'ring', 'hex'][color]}`}
                      style={{
                        '--gem-color': [
                          '',
                          '#ff5470',
                          '#ff9f43',
                          '#ffd43b',
                          '#43d17a',
                          '#39b9ff',
                          '#8675ff',
                          '#e879f9',
                        ][color],
                      }}
                      key={`${color}-${index}`}
                      aria-label={t('games.colorlines.color', { n: color })}
                    />
                  ))}
                </div>
              </div>
              <div className='colorlines-controls'>
                {playing && (
                  <button
                    className='colorlines-button'
                    type='button'
                    disabled={!game.moves}
                    onClick={finish}
                  >
                    {t('games.colorlines.finish')}
                  </button>
                )}
                {phase === 'submitting' && (
                  <span role='status'>{t('结算中')}</span>
                )}
                {(phase === 'result' || !playing) && (
                  <button
                    className='colorlines-button'
                    type='button'
                    onClick={start}
                  >
                    {t('games.colorlines.playAgain')}
                  </button>
                )}
                {playing && (
                  <button
                    className='colorlines-button'
                    type='button'
                    onClick={abandon}
                  >
                    {t('games.colorlines.abandon')}
                  </button>
                )}
              </div>
              <p className='colorlines-status' role='status'>
                {notice || (result?.rejected ?? '')}
              </p>
            </>
          ) : (
            <div className='colorlines-controls'>
              <button
                className='colorlines-button'
                type='button'
                onClick={start}
                disabled={!turnstile.ready}
              >
                {t('games.colorlines.start')}
              </button>
              {turnstile.widget}
              <p className='colorlines-status' role='status'>
                {notice}
              </p>
            </div>
          )}
        </main>
        <aside className='colorlines-side'>
          <section className='colorlines-card'>
            <h2>{t('games.colorlines.how')}</h2>
            <p>{t('games.colorlines.rules')}</p>
            <p>{t('games.colorlines.points')}</p>
          </section>
          <section className='colorlines-card'>
            <h2>{t('games.colorlines.stats')}</h2>
            <p>
              {t('games.colorlines.moves')}: {game?.moves || 0} / {MAX_MOVES}
            </p>
            <p>
              {t('games.colorlines.combo')}: {game?.combo || 0}
            </p>
            <p>
              {t('games.colorlines.best')}: {info?.best_score || 0}
            </p>
            <p>
              {t('games.colorlines.speed', { count: MAX_MOVES_PER_SECOND })}
            </p>
          </section>
          {replay.pending.length > 0 && (
            <section className='colorlines-card'>
              <p>{t('games.colorlines.pending')}</p>
              {replay.pending.map((record) => (
                <button
                  className='colorlines-button'
                  type='button'
                  key={record.sessionId}
                  onClick={() => replay.retry(record)}
                  disabled={replay.busy}
                >
                  {t('games.colorlines.resume', { id: record.sessionId })}
                </button>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
