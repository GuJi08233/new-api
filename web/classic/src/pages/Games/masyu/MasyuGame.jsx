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

import React, { useEffect, useReducer, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  X,
  CircleCheck,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { initialDraft, editDraft, linesOnly } from './draft';
import Board from './Board';
import { useMounted } from './useMasyuSessions';
import { MasyuIcon } from '../common/GameIcons';
import { analyze, SIZES, validPuzzle } from './engine';

export default function MasyuGame({
  ready,
  verification,
  onStart,
  onResume,
  onMove,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).masyu, [t]);
  const mountedRef = useMounted();
  const beginRef = useRef(false);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  const begin = async (resume) => {
    if (
      !mountedRef.current ||
      beginRef.current ||
      busy ||
      (resume ? !onResume : !ready)
    )
      return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    beginRef.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mountedRef.current) return;
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.level !== level)
      ) {
        setError(response.error || t('games.masyu.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.draft : null });
    } catch {
      if (mountedRef.current) setError(t('games.masyu.invalid'));
    } finally {
      beginRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[level - 1]}
        onMove={onMove}
        onProgress={onProgress}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  return (
    <section className='masyu-stage masyu-intro'>
      <div className='masyu-intro-art' aria-hidden='true'>
        <MasyuIcon size={134} />
      </div>
      <h1>{t('games.masyu.name')}</h1>
      <p>{t('games.masyu.description')}</p>
      <div
        className='masyu-levels'
        role='group'
        aria-label={t('games.masyu.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <strong>
              {SIZES[i]}×{SIZES[i]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='masyu-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.masyu.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.masyu.cancel')}
            </button>
            <button
              type='button'
              className='masyu-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.masyu.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.masyu.resume')}
              </button>
            )}
            <button
              type='button'
              className='masyu-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.masyu.loading') : t('games.masyu.start')}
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
  name,
  onMove,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id } = puzzle;
  const [draft, dispatch] = useReducer(editDraft, null, () => ({
    marks: initialDraft(puzzle, saved),
    history: [],
  }));
  const [tool, setTool] = useState(1);
  const [overview, setOverview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const locked = busy || retry || !!result;
  const { marks, history } = draft;
  const lines = useMemo(() => linesOnly(marks), [marks]);
  const analysis = useMemo(() => analyze(puzzle, lines), [puzzle, lines]);
  const { branch, split, closed, satisfied, total, solved, conflicts } =
    analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useEffect(() => {
    if (!result)
      onProgress?.(session_id, { board: puzzle.pearls.flat().join(''), marks });
  }, [onProgress, puzzle, session_id, marks, result]);

  const edit = (action) => {
    if (locked || overview || submitting.current || !mounted.current) return;
    setError('');
    dispatch(action);
    onMove?.();
  };
  const submit = async () => {
    if (!mounted.current || !solved || submitting.current || result) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({ session_id, ...lines });
      if (!mounted.current) return;
      if (
        response.data?.session_id === session_id &&
        response.data.score === puzzle.level
      ) {
        setResult(response.data);
        return;
      }
      setRetry(
        !!(
          response.network ||
          response.auth ||
          response.limited ||
          response.data
        ),
      );
      setError(response.error || t('games.masyu.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.masyu.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let loopState = closed ? t('games.masyu.closed') : t('games.masyu.open');
  if (split) loopState = t('games.masyu.split');
  if (branch) loopState = t('games.masyu.branch');
  return (
    <section
      className='masyu-stage'
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === 'z' &&
          !event.shiftKey
        ) {
          event.preventDefault();
          edit({ type: 'undo' });
        }
      }}
    >
      <div className='masyu-round'>
        <button type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.masyu.again') : t('games.masyu.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='masyu-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>{loopState}</span>
        <span>{t('games.masyu.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='masyu-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.masyu.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        marks={marks}
        analysis={analysis}
        disabled={locked}
        overview={overview}
        setOverview={setOverview}
        tool={tool}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='masyu-tools'>
            <button
              type='button'
              disabled={locked || overview}
              aria-pressed={tool === 2}
              onClick={() => setTool(tool === 1 ? 2 : 1)}
            >
              <X size={17} />
              {t('games.masyu.cross')}
            </button>
            <button
              type='button'
              disabled={locked || overview || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.masyu.undo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                overview ||
                ![...marks.h_edges, ...marks.v_edges].some((row) =>
                  row.some(Boolean),
                )
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.masyu.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='masyu-primary'
              disabled={busy}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.masyu.loading')
                : retry
                  ? t('games.masyu.retry')
                  : t('games.masyu.finish')}
            </button>
          ) : (
            <p>
              {tool === 2 ? t('games.masyu.marking') : t('games.masyu.draw')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
