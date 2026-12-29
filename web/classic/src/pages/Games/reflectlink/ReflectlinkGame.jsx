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
import { ReflectlinkIcon } from '../common/GameIcons';
import {
  restoreMarks,
  editDraft,
  publicBoard,
  linesOnly,
  analyze,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function ReflectlinkGame({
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
  const names = useMemo(() => getGameLevelNames(t).reflectlink, [t]);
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
        setError(response.error || t('games.reflectlink.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.reflectlink.invalid'));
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
    <section className='reflectlink-stage reflectlink-intro'>
      <div className='reflectlink-intro-art' aria-hidden='true'>
        <ReflectlinkIcon size={134} />
      </div>
      <h1>{t('games.reflectlink.name')}</h1>
      <p>{t('games.reflectlink.description')}</p>
      <div
        className='reflectlink-levels'
        role='group'
        aria-label={t('games.reflectlink.levelLabel')}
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
      <div className='reflectlink-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.reflectlink.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.reflectlink.cancel')}
            </button>
            <button
              type='button'
              className='reflectlink-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.reflectlink.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.reflectlink.resume')}
              </button>
            )}
            <button
              type='button'
              className='reflectlink-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.reflectlink.loading')
                : t('games.reflectlink.start')}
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
  const stopStroke = useRef(null);
  const again = useRef(null);
  const finishButton = useRef(null);
  const locked = busy || retry || preview || !!result;
  const { marks, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const edges = useMemo(() => linesOnly(marks), [marks]);
  const analysis = useMemo(() => analyze(puzzle, edges), [puzzle, edges]);
  const {
    branch,
    open,
    split,
    missing,
    direction,
    lengthError,
    satisfied,
    total,
    solved,
    conflicts,
  } = analysis;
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
    if (action.type) stopStroke.current?.();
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
      setError(response.error || t('games.reflectlink.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.reflectlink.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved
    ? t('games.reflectlink.complete')
    : t('games.reflectlink.draw');
  if (missing) status = t('games.reflectlink.missing');
  if (open) status = t('games.reflectlink.open');
  if (branch) status = t('games.reflectlink.branch');
  if (lengthError) status = t('games.reflectlink.lengthError');
  if (direction) status = t('games.reflectlink.direction');
  if (split) status = t('games.reflectlink.split');
  return (
    <section
      ref={stage}
      className='reflectlink-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='reflectlink-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.reflectlink.again') : t('games.reflectlink.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='reflectlink-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>{status}</span>
        <span>{t('games.reflectlink.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='reflectlink-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.reflectlink.won')}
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
        stopStroke={stopStroke}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='reflectlink-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.reflectlink.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.reflectlink.redo')}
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
              {t('games.reflectlink.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='reflectlink-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.reflectlink.loading')
                : retry
                  ? t('games.reflectlink.retry')
                  : t('games.reflectlink.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.reflectlink.overview')
                : t('games.reflectlink.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
