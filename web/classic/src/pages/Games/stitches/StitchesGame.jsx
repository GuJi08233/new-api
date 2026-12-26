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
  Redo2,
  CircleCheck,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { restoreMarks, editDraft, publicBoard } from './draft';
import Board from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { StitchesIcon } from '../common/GameIcons';
import { analyze, SIZES, validSession } from './engine';

export default function StitchesGame({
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
  const names = useMemo(() => getGameLevelNames(t).stitches, [t]);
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
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response.error || t('games.stitches.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.stitches.invalid'));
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
    <section className='stitches-stage stitches-intro'>
      <div className='stitches-intro-art' aria-hidden='true'>
        <StitchesIcon size={134} />
      </div>
      <h1>{t('games.stitches.name')}</h1>
      <p>{t('games.stitches.description')}</p>
      <div
        className='stitches-levels'
        role='group'
        aria-label={t('games.stitches.levelLabel')}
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
      <div className='stitches-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.stitches.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.stitches.cancel')}
            </button>
            <button
              type='button'
              className='stitches-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.stitches.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.stitches.resume')}
              </button>
            )}
            <button
              type='button'
              className='stitches-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.stitches.loading') : t('games.stitches.start')}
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
    marks: restoreMarks(puzzle, saved),
    history: [],
    future: [],
  }));
  const [busy, setBusy] = useState(false);
  const [selected, select] = useState(null);
  const [preview, setPreview] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const locked = busy || retry || preview || !!result;
  const { marks, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(
    () => analyze(puzzle, marks.stitches),
    [puzzle, marks.stitches],
  );
  const { duplicate, overlap, excess, satisfied, total, solved, conflicts } =
    analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, ...marks });
  }, [onProgress, board, session_id, marks, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    setError('');
    select(null);
    dispatch(action);
    onMove?.();
  };
  const submit = async () => {
    if (!mounted.current || !solved || submitting.current || result) return;
    select(null);
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish(
        { session_id, size, stitches: marks.stitches },
        { retry },
      );
      if (!mounted.current) return;
      if (response.expired) {
        onLeave();
        return;
      }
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
      setError(response.error || t('games.stitches.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.stitches.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved ? t('games.stitches.complete') : t('games.stitches.open');
  if (excess) status = t('games.stitches.excess');
  if (duplicate) status = t('games.stitches.duplicate');
  if (overlap) status = t('games.stitches.overlap');
  return (
    <section
      className='stitches-stage'
      onKeyDown={(event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='stitches-round'>
        <button type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.stitches.again') : t('games.stitches.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='stitches-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>{status}</span>
        <span>{t('games.stitches.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='stitches-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.stitches.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        marks={marks}
        analysis={analysis}
        disabled={busy || retry || !!result}
        selected={selected}
        select={select}
        preview={preview}
        setPreview={setPreview}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='stitches-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.stitches.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.stitches.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked || (!marks.stitches.length && !marks.dots.length)
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.stitches.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='stitches-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.stitches.loading')
                : retry
                  ? t('games.stitches.retry')
                  : t('games.stitches.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.stitches.overview')
                : t('games.stitches.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
