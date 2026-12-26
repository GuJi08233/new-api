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
import { restoreMarks, editDraft, publicBoard, linesOnly } from './draft';
import Board, { isComposing } from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { BalanceLoopIcon } from '../common/GameIcons';
import { analyze, SIZES, validSession, validReceipt } from './engine';

export default function BalanceLoopGame({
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
  const names = useMemo(() => getGameLevelNames(t).balanceloop, [t]);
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
        setError(response.error || t('games.balanceloop.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.balanceloop.invalid'));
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
    <section className='balanceloop-stage balanceloop-intro'>
      <div className='balanceloop-intro-art' aria-hidden='true'>
        <BalanceLoopIcon size={134} />
      </div>
      <h1>{t('games.balanceloop.name')}</h1>
      <p>{t('games.balanceloop.description')}</p>
      <div
        className='balanceloop-levels'
        role='group'
        aria-label={t('games.balanceloop.levelLabel')}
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
      <div className='balanceloop-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.balanceloop.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.balanceloop.cancel')}
            </button>
            <button
              type='button'
              className='balanceloop-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.balanceloop.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.balanceloop.resume')}
              </button>
            )}
            <button
              type='button'
              className='balanceloop-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.balanceloop.loading')
                : t('games.balanceloop.start')}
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
  const [preview, setPreview] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const stage = useRef(null);
  const again = useRef(null);
  const finishButton = useRef(null);
  const locked = busy || retry || preview || !!result;
  const { marks, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const edges = useMemo(() => linesOnly(marks), [marks]);
  const analysis = useMemo(() => analyze(puzzle, edges), [puzzle, edges]);
  const { branch, open, split, violated, satisfied, total, solved, conflicts } =
    analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  // The menu and submit button may be several screens below the top of
  // the scroll container. Reveal the board or receipt when replacing them.
  useLayoutEffect(() => {
    stage.current?.scrollIntoView({ block: 'start' });
    if (result) again.current?.focus({ preventScroll: true });
  }, [result]);

  useLayoutEffect(() => {
    if (solved) finishButton.current?.scrollIntoView({ block: 'nearest' });
  }, [solved, t]);

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, ...marks });
  }, [onProgress, board, session_id, marks, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    setError('');
    dispatch(action);
    onMove?.();
  };
  const submit = async () => {
    if (!mounted.current || !solved || submitting.current || result || preview)
      return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, ...edges };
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
      setError(response.error || t('games.balanceloop.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.balanceloop.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved
    ? t('games.balanceloop.complete')
    : t('games.balanceloop.draw');
  if (open) status = t('games.balanceloop.open');
  if (violated) status = t('games.balanceloop.violation');
  if (split) status = t('games.balanceloop.split');
  if (branch) status = t('games.balanceloop.branch');
  return (
    <section
      ref={stage}
      className='balanceloop-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='balanceloop-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.balanceloop.again') : t('games.balanceloop.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='balanceloop-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>{status}</span>
        <span>{t('games.balanceloop.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='balanceloop-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.balanceloop.won')}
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
        overview={preview}
        setOverview={setPreview}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='balanceloop-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.balanceloop.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.balanceloop.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                ![...marks.hEdges, ...marks.vEdges].some((row) =>
                  row.some(Boolean),
                )
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.balanceloop.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='balanceloop-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.balanceloop.loading')
                : retry
                  ? t('games.balanceloop.retry')
                  : t('games.balanceloop.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.balanceloop.overview')
                : t('games.balanceloop.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
