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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  Waves,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import Valley from './Valley';
import { analyze, blankGrid, SIZES, validSession, validMarks } from './engine';
import { useMounted } from './useCreekStorage';

function binaryGrid(marks) {
  return marks.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
}

export default function CreekGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).creek, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useMounted();

  const begin = async (resume) => {
    if (inFlight.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response?.error || t('games.creek.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.creek.invalid'));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (round) {
    return (
      <Round
        key={round.puzzle.session_id}
        puzzle={round.puzzle}
        saved={round.saved}
        onProgress={onProgress}
        onEdit={onEdit}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  }

  return (
    <section className='creek-stage creek-intro'>
      <Valley />
      <h1>{t('games.creek.name')}</h1>
      <p>{t('games.creek.description')}</p>
      <details className='creek-rules'>
        <summary>{t('games.creek.ruleTitle')}</summary>
        <p>{t('games.creek.ruleClue')}</p>
        <p>{t('games.creek.ruleConnected')}</p>
        <p>{t('games.creek.help')}</p>
      </details>
      <div
        className='creek-levels'
        role='group'
        aria-label={t('games.creek.levelLabel')}
      >
        {names.map((name, index) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={level === index + 1}
            onClick={() => setLevel(index + 1)}
          >
            <strong>
              {SIZES[index]}×{SIZES[index]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='creek-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.creek.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.creek.cancel')}
            </button>
            <button
              type='button'
              className='creek-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.creek.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.creek.resume')}
              </button>
            )}
            <button
              type='button'
              className='creek-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.creek.loading') : t('games.creek.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({
  puzzle,
  saved,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id: sessionId } = puzzle;
  const mounted = useMounted();
  const [{ marks, history, future }, setBoard] = useState(() => ({
    marks: validMarks(saved, size) ? saved : blankGrid(size),
    history: [],
    future: [],
  }));
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const binary = useMemo(() => binaryGrid(marks), [marks]);
  const report = useMemo(() => analyze(puzzle, binary), [puzzle, binary]);
  const locked = sending || !!receipt || retry;

  useEffect(() => {
    if (!receipt) onProgress?.(sessionId, marks);
  }, [marks, onProgress, receipt, sessionId]);

  // Store one undo snapshot per stroke. Keep updater functions pure even
  // when React replays several pointer moves together.
  const edit = (indices, value, stroke) => {
    if (locked || submitting.current) return;
    setMessage('');
    setBoard((old) => {
      const next = old.marks.map((row) => [...row]);
      let changed = false;
      for (const i of indices) {
        const r = Math.floor(i / size);
        const c = i % size;
        const mark = value ?? (next[r][c] + 1) % 3;
        if (next[r][c] === mark) continue;
        next[r][c] = mark;
        changed = true;
      }
      if (!changed) return old;
      return {
        marks: next,
        history:
          stroke && old.stroke === stroke
            ? old.history
            : [...old.history.slice(-49), old.marks],
        future: [],
        stroke,
      };
    });
    onEdit?.();
  };

  const undo = () => {
    if (history.length && !locked)
      setBoard({
        marks: history.at(-1),
        history: history.slice(0, -1),
        future: [marks, ...future],
      });
  };
  const redo = () => {
    if (future.length && !locked)
      setBoard({
        marks: future[0],
        history: [...history, marks],
        future: future.slice(1),
      });
  };
  const reset = () => {
    if (!locked)
      setBoard({
        marks: blankGrid(size),
        history: [...history.slice(-49), marks],
        future: [],
      });
  };

  const submit = async () => {
    if (!report.solved || submitting.current || sending || receipt) return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const response = await onFinish(
        { session_id: sessionId, grid: binary },
        retry ? 'retry' : 'submit',
      );
      if (!mounted.current) return;
      if (response?.data?.session_id === sessionId) {
        setRetry(false);
        setReceipt(response.data);
        return;
      }
      setRetry(!!response?.network);
      setMessage(response?.error || t('games.creek.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.creek.retry'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setSending(false);
    }
  };

  return (
    <section className='creek-stage creek-play'>
      <div className='creek-round-head'>
        <button type='button' disabled={sending} onClick={onLeave}>
          <ChevronLeft size={18} />
          {t('games.creek.leave')}
        </button>
        <strong>{t('games.creek.board', { size })}</strong>
        <div
          className='creek-toolbar'
          role='toolbar'
          aria-label={t('games.creek.tools')}
        >
          <button
            type='button'
            onClick={undo}
            disabled={!history.length || locked}
            aria-label={t('games.creek.undo')}
          >
            <Undo2 size={17} />
          </button>
          <button
            type='button'
            onClick={redo}
            disabled={!future.length || locked}
            aria-label={t('games.creek.redo')}
          >
            <Redo2 size={17} />
          </button>
          <button type='button' onClick={reset} disabled={locked}>
            <RotateCcw size={17} />
            {t('games.creek.reset')}
          </button>
        </div>
      </div>
      <div className='creek-layout'>
        <Board
          puzzle={puzzle}
          marks={marks}
          report={report}
          locked={locked}
          edit={edit}
        />
        <aside className='creek-assist'>
          <div className='creek-status' role='status'>
            <strong>
              <Waves size={20} />
              {report.solved
                ? t('games.creek.ready')
                : t('games.creek.progress', {
                    done: report.cluesSatisfied,
                    total: report.cluesTotal,
                  })}
            </strong>
            <progress
              value={report.cluesSatisfied}
              max={report.cluesTotal}
              aria-label={t('games.creek.progress', {
                done: report.cluesSatisfied,
                total: report.cluesTotal,
              })}
            />
            {report.excess.size > 0 && (
              <span>
                {t('games.creek.excess', { count: report.excess.size })}
              </span>
            )}
            {report.white === 0 ? (
              <span>{t('games.creek.dry')}</span>
            ) : (
              report.islands.size > 0 && (
                <span>
                  {t('games.creek.islands', { count: report.islands.size })}
                </span>
              )
            )}
          </div>
          <button
            type='button'
            className='creek-primary creek-submit'
            disabled={!report.solved || sending || !!receipt}
            onClick={submit}
          >
            <Check size={17} />
            {sending
              ? t('games.creek.submitting')
              : retry
                ? t('games.creek.retrySubmit')
                : t('games.creek.submit')}
          </button>
          {receipt && (
            <div className='creek-receipt' role='status'>
              <strong>{t('games.creek.won')}</strong>
              <span>
                {t('games.creek.reward', { coins: receipt.reward, symbol })}
              </span>
            </div>
          )}
          {message && <p role='alert'>{message}</p>}
          <section className='creek-guide'>
            <h2>{t('games.creek.ruleTitle')}</h2>
            <p>{t('games.creek.ruleClue')}</p>
            <p>{t('games.creek.ruleConnected')}</p>
            <p>{t('games.creek.help')}</p>
            <p className='creek-keys'>{t('games.creek.tip')}</p>
          </section>
        </aside>
      </div>
    </section>
  );
}
