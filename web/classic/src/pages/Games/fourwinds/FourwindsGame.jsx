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
import { FourwindsIcon } from '../common/GameIcons';
import {
  restoreMarks,
  editDraft,
  publicBoard,
  analyze,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function FourwindsGame({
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
  const names = useMemo(() => getGameLevelNames(t).fourwinds, [t]);
  const mountedRef = useMounted();
  const beginRef = useRef(false);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const menu = useRef(null);
  const restoreMenuFocus = useRef(false);

  // Replacing or disabling the active button drops keyboard focus to body.
  // Leave initial page focus alone and prefer Cancel over discarding a draft.
  useLayoutEffect(() => {
    if (round || busy || !restoreMenuFocus.current) return;
    restoreMenuFocus.current = false;
    const target =
      menu.current?.querySelector('.fourwinds-actions button:enabled') ??
      menu.current?.querySelector('[aria-pressed="true"]');
    target?.focus();
    menu.current
      ?.querySelector(confirm ? '.fourwinds-actions' : '[role="alert"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [round, busy, confirm]);

  const begin = async (resume) => {
    if (
      !mountedRef.current ||
      beginRef.current ||
      busy ||
      (resume ? !onResume : !ready)
    )
      return;
    restoreMenuFocus.current = true;
    setError('');
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    beginRef.current = true;
    setBusy(true);
    setConfirm(false);
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mountedRef.current) return;
      const puzzle = response.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response.error || t('games.fourwinds.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.fourwinds.invalid'));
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
    <section ref={menu} className='fourwinds-stage fourwinds-intro'>
      <div className='fourwinds-intro-art' aria-hidden='true'>
        <FourwindsIcon size={134} />
      </div>
      <h1>{t('games.fourwinds.name')}</h1>
      <p>{t('games.fourwinds.description')}</p>
      <div
        className='fourwinds-levels'
        role='group'
        aria-label={t('games.fourwinds.levelLabel')}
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
      <div className='fourwinds-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.fourwinds.newPrompt')}</p>
            <button
              type='button'
              onClick={() => {
                restoreMenuFocus.current = true;
                setConfirm(false);
              }}
            >
              {t('games.fourwinds.cancel')}
            </button>
            <button
              type='button'
              className='fourwinds-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.fourwinds.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.fourwinds.resume')}
              </button>
            )}
            <button
              type='button'
              className='fourwinds-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.fourwinds.loading') : t('games.fourwinds.start')}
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
  const { marks, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const { satisfied, total, solved, conflicts, covered } = analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  // The menu and submit button may be several screens below the top of
  // the scroll container. Reveal the board or receipt when replacing them.
  useLayoutEffect(() => {
    stage.current?.scrollIntoView?.({ block: 'start' });
    (again.current ?? finishButton.current)?.focus();
  }, [result]);

  // Enter the grid on a fresh board. Keep shortcuts working if an edit
  // disables the focused tool or removes the submit button.
  useLayoutEffect(() => {
    const root = stage.current;
    if (!root?.ownerDocument) return;
    const { activeElement, body } = root.ownerDocument;
    if (activeElement === body || activeElement?.disabled)
      root.querySelector('[role="gridcell"][tabindex="0"]')?.focus();
  }, [marks]);

  useLayoutEffect(() => {
    const button = finishButton.current;
    if (!solved || painting || busy || !button) return;
    if (error) {
      const { activeElement, body } = button.ownerDocument;
      if (activeElement === body) button.focus();
      stage.current?.querySelector('[role="alert"]')?.scrollIntoView({
        block: 'nearest',
      });
      return;
    }
    if (!stage.current?.querySelector('[role="gridcell"]:focus-visible'))
      button.scrollIntoView?.({ block: 'nearest' });
  }, [solved, painting, busy, error, t]);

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
    if (!mounted.current || !solved || painting || submitting.current || result)
      return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, ...marks };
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
      setError(response.error || t('games.fourwinds.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.fourwinds.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const hints = {
    place: t('games.fourwinds.place'),
    complete: t('games.fourwinds.complete'),
    over: t('games.fourwinds.over'),
    under: t('games.fourwinds.under'),
  };
  const status = solved
    ? 'complete'
    : conflicts.size
      ? 'over'
      : covered
        ? 'under'
        : 'place';
  return (
    <section
      ref={stage}
      className='fourwinds-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='fourwinds-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.fourwinds.again') : t('games.fourwinds.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='fourwinds-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <div className='fourwinds-hints'>
          {Object.entries(hints).map(([key, hint]) => (
            <span key={key} aria-hidden={status !== key}>
              {hint}
            </span>
          ))}
        </div>
        <span>{t('games.fourwinds.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='fourwinds-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.fourwinds.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        analysis={analysis}
        disabled={locked}
        onEdit={edit}
        onPainting={setPainting}
      />
      {!result && (
        <>
          <div className='fourwinds-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.fourwinds.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.fourwinds.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !covered}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.fourwinds.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='fourwinds-primary'
              disabled={busy || painting}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.fourwinds.loading')
                : retry
                  ? t('games.fourwinds.retry')
                  : t('games.fourwinds.finish')}
            </button>
          ) : (
            <p>{t('games.fourwinds.gestures')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
