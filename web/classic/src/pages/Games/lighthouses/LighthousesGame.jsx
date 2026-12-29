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
import { LighthousesIcon } from '../common/GameIcons';
import {
  restoreMarks,
  editDraft,
  publicBoard,
  analyze,
  answerGrid,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function LighthousesGame({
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
  const names = useMemo(() => getGameLevelNames(t).lighthouses, [t]);
  const mountedRef = useMounted();
  const beginRef = useRef(false);
  const selected = useRef(null);
  const cancel = useRef(null);
  const restoreFocus = useRef(false);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    if (round || busy) return;
    if (confirm) {
      cancel.current?.focus?.();
    } else if (restoreFocus.current) {
      selected.current?.focus?.();
      restoreFocus.current = false;
    }
  }, [round, busy, confirm]);

  const begin = async (resume) => {
    if (
      !mountedRef.current ||
      beginRef.current ||
      busy ||
      (resume ? !onResume : !ready)
    )
      return;
    restoreFocus.current = true;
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
        setError(response.error || t('games.lighthouses.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.lighthouses.invalid'));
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
    <section className='lighthouses-stage lighthouses-intro'>
      <div className='lighthouses-intro-art' aria-hidden='true'>
        <LighthousesIcon size={134} />
      </div>
      <h1>{t('games.lighthouses.name')}</h1>
      <p>{t('games.lighthouses.description')}</p>
      <div
        className='lighthouses-levels'
        role='group'
        aria-label={t('games.lighthouses.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            ref={level === i + 1 ? selected : null}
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
      <div className='lighthouses-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.lighthouses.newPrompt')}</p>
            <button
              type='button'
              ref={cancel}
              onClick={() => setConfirm(false)}
            >
              {t('games.lighthouses.cancel')}
            </button>
            <button
              type='button'
              className='lighthouses-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.lighthouses.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.lighthouses.resume')}
              </button>
            )}
            <button
              type='button'
              className='lighthouses-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.lighthouses.loading')
                : t('games.lighthouses.start')}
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
    grid: restoreMarks(puzzle, saved),
    history: [],
    future: [],
  }));
  const [painting, setPainting] = useState(false);
  const [busy, setBusy] = useState(false);

  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const stage = useRef(null);
  const again = useRef(null);
  const finishButton = useRef(null);
  const locked = busy || retry || !!result;
  const { grid, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const { satisfied, total, solved, conflicts, adjacent, nearTower, over } =
    analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  // Keep keyboard focus inside the new view when a menu or receipt replaces the board.
  useLayoutEffect(() => {
    stage.current?.scrollIntoView?.({ block: 'start' });
    if (result) again.current?.focus?.({ preventScroll: true });
  }, [result]);

  useLayoutEffect(() => {
    if (error && !busy) finishButton.current?.focus?.();
  }, [error, busy]);

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, grid });
  }, [onProgress, board, session_id, grid, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    setError('');
    dispatch(action);
    onMove?.();
  };
  const submit = async () => {
    if (!mounted.current || !solved || painting || submitting.current || result)
      return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, grid: answerGrid(grid) };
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
      setError(response.error || t('games.lighthouses.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.lighthouses.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const hints = {
    place: t('games.lighthouses.place'),
    complete: t('games.lighthouses.complete'),
    adjacent: t('games.lighthouses.adjacent'),
    over: t('games.lighthouses.over'),
    under: t('games.lighthouses.under'),
    nearTower: t('games.lighthouses.nearTower'),
  };
  let status = solved ? 'complete' : 'place';
  if (!solved && grid.some((row) => row.includes(1))) status = 'under';
  if (over) status = 'over';
  if (nearTower) status = 'nearTower';
  if (adjacent) status = 'adjacent';
  return (
    <section
      ref={stage}
      className='lighthouses-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='lighthouses-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.lighthouses.again') : t('games.lighthouses.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='lighthouses-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <div className='lighthouses-hints'>
          {Object.entries(hints).map(([key, hint]) => (
            <span key={key} aria-hidden={status !== key}>
              {hint}
            </span>
          ))}
        </div>
        <span>{t('games.lighthouses.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='lighthouses-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.lighthouses.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        grid={grid}
        stroke={draft.stroke}
        analysis={analysis}
        disabled={locked}
        onEdit={edit}
        onPainting={setPainting}
      />
      {!result && (
        <>
          <div className='lighthouses-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.lighthouses.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.lighthouses.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !grid.some((row) => row.some(Boolean))}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.lighthouses.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='lighthouses-primary'
              disabled={busy || painting}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.lighthouses.loading')
                : retry
                  ? t('games.lighthouses.retry')
                  : t('games.lighthouses.finish')}
            </button>
          ) : (
            <p>{t('games.lighthouses.gestures')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
