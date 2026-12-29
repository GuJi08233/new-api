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
import { RegionalyajilinIcon } from '../common/GameIcons';
import {
  restoreMarks,
  draftAnswer,
  editDraft,
  publicBoard,
  analyze,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function RegionalyajilinGame({
  ready,
  offline,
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
  const names = useMemo(() => getGameLevelNames(t).regionalyajilin, [t]);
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
        setError(response.error || t('games.regionalyajilin.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.regionalyajilin.invalid'));
    } finally {
      beginRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        offline={offline}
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
    <section className='regionalyajilin-stage regionalyajilin-intro'>
      <div className='regionalyajilin-intro-art' aria-hidden='true'>
        <RegionalyajilinIcon size={134} />
      </div>
      <h1>{t('games.regionalyajilin.name')}</h1>
      <p>{t('games.regionalyajilin.description')}</p>
      <div
        className='regionalyajilin-levels'
        role='group'
        aria-label={t('games.regionalyajilin.levelLabel')}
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
      <div className='regionalyajilin-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.regionalyajilin.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.regionalyajilin.cancel')}
            </button>
            <button
              type='button'
              className='regionalyajilin-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.regionalyajilin.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.regionalyajilin.resume')}
              </button>
            )}
            <button
              type='button'
              className='regionalyajilin-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.regionalyajilin.loading') : t('games.regionalyajilin.start')}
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
  offline,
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
  const answer = useMemo(() => draftAnswer(marks), [marks]);
  const analysis = useMemo(() => analyze(puzzle, answer), [puzzle, answer]);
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
    if (
      !mounted.current ||
      !solved ||
      submitting.current ||
      result ||
      preview ||
      offline
    )
      return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, ...answer };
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
      setError(response.error || t('games.regionalyajilin.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.regionalyajilin.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved
    ? t('games.regionalyajilin.complete')
    : t('games.regionalyajilin.draw');
  if (open && analysis.count) status = t('games.regionalyajilin.open');
  if (violated) status = t('games.regionalyajilin.violation');
  if (analysis.premature) status = t('games.regionalyajilin.missed');
  if (split) status = t('games.regionalyajilin.split');
  if (analysis.adjacent) status=t('games.regionalyajilin.adjacent');
  if (analysis.touched) status=t('games.regionalyajilin.touched');
  if (branch) status = t('games.regionalyajilin.branch');
  return (
    <section
      ref={stage}
      className='regionalyajilin-stage'
      onKeyDown={(event) => {
        if (
          isComposing(event) ||
          event.altKey ||
          (!event.ctrlKey && !event.metaKey)
        )
          return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='regionalyajilin-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.regionalyajilin.again') : t('games.regionalyajilin.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='regionalyajilin-status'
        role='status'
        data-state={
          conflicts.size || violated ? 'bad' : solved ? 'good' : 'open'
        }
      >
        <span>{status}</span>
        <span>{t('games.regionalyajilin.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='regionalyajilin-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.regionalyajilin.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        marks={marks}
        analysis={analysis}
        stroke={draft.stroke}
        disabled={busy || retry || !!result}
        overview={preview}
        setOverview={setPreview}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='regionalyajilin-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.regionalyajilin.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.regionalyajilin.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                ![...marks.shaded,...marks.hEdges, ...marks.vEdges].some((row) =>
                  row.some(Boolean),
                )
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.regionalyajilin.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='regionalyajilin-primary'
              disabled={busy || preview || offline}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.regionalyajilin.loading')
                : retry
                  ? t('games.regionalyajilin.retry')
                  : t('games.regionalyajilin.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.regionalyajilin.overview')
                : t('games.regionalyajilin.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
