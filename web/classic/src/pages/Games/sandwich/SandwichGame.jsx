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

import React, {
  useEffect,
  useLayoutEffect,
  useReducer,
  useMemo,
  useRef,
  useState,
} from 'react';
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
import Board, { isComposing } from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { SandwichIcon } from '../common/GameIcons';
import {
  restoreMarks,
  editDraft,
  publicBoard,
  analyze,
  verify,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function SandwichGame({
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
  const names = useMemo(() => getGameLevelNames(t).sandwich, [t]);
  const mountedRef = useMounted();
  const beginRef = useRef(false);
  const selectedLevel = useRef(null);
  const returning = useRef(false);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    if (round || !returning.current) return;
    returning.current = false;
    selectedLevel.current?.focus();
  }, [round]);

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
        setError(response.error || t('games.sandwich.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.sandwich.invalid'));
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
          returning.current = true;
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  return (
    <section className='sandwich-stage sandwich-intro'>
      <div className='sandwich-intro-art' aria-hidden='true'>
        <SandwichIcon size={134} />
      </div>
      <h1>{t('games.sandwich.name')}</h1>
      <p>{t('games.sandwich.description')}</p>
      <div
        className='sandwich-levels'
        role='group'
        aria-label={t('games.sandwich.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            ref={level === i + 1 ? selectedLevel : null}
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
      <div className='sandwich-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.sandwich.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.sandwich.cancel')}
            </button>
            <button
              type='button'
              className='sandwich-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.sandwich.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.sandwich.resume')}
              </button>
            )}
            <button
              type='button'
              className='sandwich-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.sandwich.loading') : t('games.sandwich.start')}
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
    ...restoreMarks(puzzle, saved),
    history: [],
    future: [],
  }));
  const [pencil, setPencil] = useState(false);
  const [busy, setBusy] = useState(false);

  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const stage = useRef(null);
  const again = useRef(null);
  const finishButton = useRef(null);
  const submitError = useRef(null);
  const locked = busy || retry || !!result;
  const { grid, notes, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const { filled, solved, conflicts, duplicate } = analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  // The menu and submit button may be several screens below the top of
  // the scroll container. Reveal the board or receipt when replacing them.
  useLayoutEffect(() => {
    stage.current?.scrollIntoView?.({ block: 'start' });
    if (result) again.current?.focus({ preventScroll: true });
  }, [result]);

  useLayoutEffect(() => {
    if (solved) finishButton.current?.scrollIntoView?.({ block: 'nearest' });
  }, [solved, t]);

  useLayoutEffect(() => {
    if (busy || !error) return;
    // Disabling submit during the request drops keyboard focus in Chrome.
    finishButton.current?.focus({ preventScroll: true });
    submitError.current?.scrollIntoView?.({ block: 'nearest' });
  }, [busy, error]);

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, grid, notes });
  }, [onProgress, board, session_id, grid, notes, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    setError('');
    dispatch({ ...action, clues: puzzle.clues });
    onMove?.();
  };
  const submit = async () => {
    if (
      !mounted.current ||
      !solved ||
      !verify(puzzle, grid) ||
      submitting.current ||
      result
    )
      return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, grid };
      const response = await onFinish(payload, { retry });
      if (!mounted.current) return;
      if (response.expired) {
        onLeave();
        return;
      }
      if (validReceipt(response.data, payload)) {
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
      setError(response.error || t('games.sandwich.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.sandwich.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const hints = {
    place: t('games.sandwich.place'),
    duplicate: t('games.sandwich.duplicate'),
    impossible: t('games.sandwich.impossible'),
    complete: t('games.sandwich.complete'),
  };
  const status = solved
    ? 'complete'
    : duplicate
      ? 'duplicate'
      : conflicts.size
        ? 'impossible'
        : 'place';
  return (
    <section
      ref={stage}
      className='sandwich-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='sandwich-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.sandwich.again') : t('games.sandwich.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='sandwich-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <div className='sandwich-hints'>
          {Object.entries(hints).map(([key, hint]) => (
            <span key={key} aria-hidden={status !== key}>
              {hint}
            </span>
          ))}
        </div>
        <span>
          {t('games.sandwich.progress', { filled, total: size * size })}
        </span>
      </div>
      {result && (
        <div className='sandwich-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.sandwich.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        grid={grid}
        notes={notes}
        pencil={pencil}
        onPencil={() => setPencil((value) => !value)}
        analysis={analysis}
        disabled={locked}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='sandwich-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.sandwich.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.sandwich.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                (!notes.some((row) => row.some(Boolean)) &&
                  filled === puzzle.clues.flat().filter(Boolean).length)
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.sandwich.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='sandwich-primary'
              disabled={busy}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.sandwich.loading')
                : retry
                  ? t('games.sandwich.retry')
                  : t('games.sandwich.finish')}
            </button>
          ) : (
            <p>{t('games.sandwich.gestures')}</p>
          )}
          {error && (
            <p ref={submitError} role='alert'>
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
