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
import { Clock3, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StageMessage } from '../common/SideBox';
import { skillResultMessage } from '../common/skillRules';
import { analyze, generate } from './engine';
import Board from './Board';

const previews = [1, 2, 3].map((level) => {
  const { puzzle, bridges } = generate(level, 1);
  return { puzzle, initial: bridges.slice(0, Math.ceil(bridges.length / 2)) };
});

export default function BridgesRound({
  levels,
  symbol,
  pending,
  ready,
  verification,
  requestStart,
  onSettled,
  GameClock,
}) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState(1);
  const [phase, setPhase] = useState('idle');
  const [run, setRun] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const choosing = phase === 'choose';
  const playing = phase === 'playing';
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useEffect(
    () => () => {
      busy.current = false;
    },
    [],
  );

  async function start() {
    if (!ready || busy.current || pending.busy) return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    busy.current = true;
    setPhase('starting');
    setError('');
    const response = await requestStart({ difficulty });
    if (!busy.current) return;
    busy.current = false;
    const { session_id, difficulty: level, puzzle } = response.data ?? {};
    if (
      response.error ||
      !Number.isSafeInteger(session_id) ||
      session_id <= 0 ||
      level !== difficulty ||
      puzzle?.size !== 5 + 2 * level ||
      !analyze(puzzle, [])
    ) {
      setError(response.error || t('加载失败，请刷新重试'));
      setPhase(phase);
      return;
    }
    pending.beginSession(session_id);
    setResult(null);
    setRun({ session_id, puzzle, level, since: Date.now() });
    setPhase('playing');
  }

  async function finish(payload) {
    if (busy.current) return;
    busy.current = true;
    setPhase('submitting');
    setError('');
    const response = await pending.send(payload);
    if (!busy.current) return;
    busy.current = false;
    if (response.network || response.limited) {
      setError(response.error || t('网络异常，结算没有完成，可以重新提交'));
      setPhase('retry');
      return;
    }
    setPhase('finished');
    if (response.error || !response.data) {
      setError(response.error || t('本局未能结算'));
      return;
    }
    setResult(response.data);
    onSettled(response.data);
  }

  function solve(bridges) {
    if (!playing || busy.current) return;
    const payload = { session_id: run.session_id, bridges };
    setRun({ ...run, end: Date.now(), payload });
    finish(payload);
  }

  return (
    <>
      <section className='hashi-stage'>
        {pending.storageWarning && (
          <p role='alert'>
            {t(
              '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
            )}
          </p>
        )}
        {pending.pending.map((record) => (
          <button
            key={record.sessionId}
            type='button'
            disabled={pending.busy}
            onClick={() => pending.retry(record)}
          >
            {t('恢复提交对局 #{{id}}', { id: record.sessionId })}
          </button>
        ))}
        {pending.message && <p role='status'>{pending.message}</p>}
        {error && <p role='alert'>{error}</p>}
        {phase === 'submitting' && <p role='status'>{t('正在结算…')}</p>}
        {phase === 'retry' && (
          <button
            type='button'
            className='hashi-primary'
            onClick={() => finish(run.payload)}
          >
            {t('games.bridges.retry')}
          </button>
        )}
        {['idle', 'starting', 'choose', 'finished'].includes(phase) && (
          <>
            {choosing && <p>{t('games.bridges.replace')}</p>}
            <div className='hashi-tools'>
              <div className='hashi-levels' role='group' aria-label={t('难度')}>
                {levels.map((name, i) => (
                  <button
                    key={name}
                    type='button'
                    disabled={phase === 'starting'}
                    aria-pressed={difficulty === i + 1}
                    onClick={() => setDifficulty(i + 1)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type='button'
                className='hashi-primary'
                onClick={start}
                disabled={
                  !ready ||
                  phase === 'starting' ||
                  pending.busy ||
                  pending.pending.length > 0
                }
              >
                <Play size={15} fill='currentColor' />
                {t('games.bridges.start')}
              </button>
              {choosing && (
                <button
                  type='button'
                  onClick={() => {
                    setDifficulty(run.level);
                    setError('');
                    setPhase('playing');
                  }}
                >
                  {t('取消')}
                </button>
              )}
            </div>
            {verification}
          </>
        )}
        <Board
          key={run?.session_id ?? 'preview' + difficulty}
          puzzle={run?.puzzle ?? previews[difficulty - 1].puzzle}
          initial={run ? [] : previews[difficulty - 1].initial}
          active={playing}
          onSolved={solve}
          onChange={() => setPhase('choose')}
          clock={
            run ? (
              <span>
                <Clock3 size={16} />
                {levels[run.level - 1]}
                <GameClock since={run.since} stoppedAt={run.end} />
              </span>
            ) : (
              <span>{t('games.bridges.preview')}</span>
            )
          }
        />
      </section>
      {message && (
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
      )}
    </>
  );
}
