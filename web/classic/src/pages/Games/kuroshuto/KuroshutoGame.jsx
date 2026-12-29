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
import { KuroshutoIcon } from '../common/GameIcons';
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

export default function KuroshutoGame({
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
  const names = useMemo(() => getGameLevelNames(t).kuroshuto, [t]);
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
        setError(response.error || t('games.kuroshuto.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.kuroshuto.invalid'));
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
    <section className='kuroshuto-stage kuroshuto-intro'>
      <div className='kuroshuto-intro-art' aria-hidden='true'>
        <KuroshutoIcon size={134} />
      </div>
      <h1>{t('games.kuroshuto.name')}</h1>
      <p>{t('games.kuroshuto.description')}</p>
      <div
        className='kuroshuto-levels'
        role='group'
        aria-label={t('games.kuroshuto.levelLabel')}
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
      <div className='kuroshuto-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.kuroshuto.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.kuroshuto.cancel')}
            </button>
            <button
              type='button'
              className='kuroshuto-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.kuroshuto.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.kuroshuto.resume')}
              </button>
            )}
            <button
              type='button'
              className='kuroshuto-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.kuroshuto.loading') : t('games.kuroshuto.start')}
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
  const { satisfied, total, solved, conflicts, adjacent, disconnected, over } =
    analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  // The menu and submit button may be several screens below the top of
  // the scroll container. Reveal the board or receipt when replacing them.
  useLayoutEffect(() => {
    stage.current?.scrollIntoView?.({ block: 'start' });
    if (result) again.current?.focus({ preventScroll: true });
  }, [result]);

  useLayoutEffect(() => {
    if (solved && !painting)
      finishButton.current?.scrollIntoView?.({ block: 'nearest' });
  }, [solved, painting, t]);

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
      setError(response.error || t('games.kuroshuto.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.kuroshuto.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const hints = {
    place: t('games.kuroshuto.place'),
    complete: t('games.kuroshuto.complete'),
    adjacent: t('games.kuroshuto.adjacent'),
    over: t('games.kuroshuto.over'),
    under: t('games.kuroshuto.under'),
    disconnected: t('games.kuroshuto.disconnected'),
  };
  let status = solved ? 'complete' : 'place';
  if (!solved && grid.some((row) => row.includes(1))) status = 'under';
  if (over) status = 'over';
  if (disconnected) status = 'disconnected';
  if (adjacent) status = 'adjacent';
  return (
    <section
      ref={stage}
      className='kuroshuto-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='kuroshuto-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.kuroshuto.again') : t('games.kuroshuto.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='kuroshuto-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <div className='kuroshuto-hints'>
          {Object.entries(hints).map(([key, hint]) => (
            <span key={key} aria-hidden={status !== key}>
              {hint}
            </span>
          ))}
        </div>
        <span>{t('games.kuroshuto.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='kuroshuto-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.kuroshuto.won')}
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
          <div className='kuroshuto-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.kuroshuto.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.kuroshuto.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !grid.some((row) => row.some(Boolean))}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.kuroshuto.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='kuroshuto-primary'
              disabled={busy || painting}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.kuroshuto.loading')
                : retry
                  ? t('games.kuroshuto.retry')
                  : t('games.kuroshuto.finish')}
            </button>
          ) : (
            <p>{t('games.kuroshuto.gestures')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
