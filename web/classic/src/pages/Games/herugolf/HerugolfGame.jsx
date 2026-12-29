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
  CornerUpLeft,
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
import { HerugolfIcon } from '../common/GameIcons';
import {
  restoreMarks,
  editDraft,
  publicBoard,
  analyze,
  SIZES,
  validSession,
  validReceipt,
} from './engine';

export default function HerugolfGame({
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
  const names = useMemo(() => getGameLevelNames(t).herugolf, [t]);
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
        setError(response.error || t('games.herugolf.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.herugolf.invalid'));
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
    <section className='herugolf-stage herugolf-intro'>
      <div className='herugolf-intro-art' aria-hidden='true'>
        <HerugolfIcon size={134} />
      </div>
      <h1>{t('games.herugolf.name')}</h1>
      <p>{t('games.herugolf.description')}</p>
      <div
        className='herugolf-levels'
        role='group'
        aria-label={t('games.herugolf.levelLabel')}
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
      <div className='herugolf-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.herugolf.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.herugolf.cancel')}
            </button>
            <button
              type='button'
              className='herugolf-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.herugolf.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.herugolf.resume')}
              </button>
            )}
            <button
              type='button'
              className='herugolf-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.herugolf.loading') : t('games.herugolf.start')}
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
    paths: restoreMarks(puzzle, saved),
    history: [],
    future: [],
  }));
  const [selected, setSelected] = useState(null);
  const [warning, setWarning] = useState(null);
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
  const { paths, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(() => analyze(puzzle, paths), [puzzle, paths]);
  const { solved, conflicts, finished } = analysis;
  const total = paths.length;
  const satisfied = finished.size;
  const active = paths[selected];
  const distance = active
    ? puzzle.balls[selected].value - active.length + 1
    : 0;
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

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, paths });
  }, [onProgress, board, session_id, paths, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    setError('');
    setWarning(null);
    if (action.type === 'reset') setSelected(null);
    if (action.index != null) setSelected(action.index);
    dispatch({ ...action, paths });
    onMove?.();
  };
  const submit = async () => {
    if (!mounted.current || !solved || submitting.current || result) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id, size, paths };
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
      setError(response.error || t('games.herugolf.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.herugolf.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const hints = {
    select: t('games.herugolf.select'),
    next: t('games.herugolf.next', { distance }),
    blocked: t('games.herugolf.blocked'),
    illegal: t('games.herugolf.illegal'),
    complete: t('games.herugolf.complete'),
  };
  let status = active && !finished.has(selected) ? 'next' : 'select';
  if (conflicts.size) status = 'blocked';
  if (warning !== null) status = 'illegal';
  if (solved) status = 'complete';
  return (
    <section
      ref={stage}
      className='herugolf-stage'
      onKeyDown={(event) => {
        if (isComposing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='herugolf-round'>
        <button
          ref={result ? again : null}
          type='button'
          disabled={busy && !result}
          onClick={onLeave}
        >
          <ChevronLeft size={18} />
          {result ? t('games.herugolf.again') : t('games.herugolf.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='herugolf-status'
        role='status'
        data-state={
          conflicts.size || warning !== null ? 'bad' : solved ? 'good' : 'open'
        }
      >
        <div className='herugolf-hints'>
          {Object.entries(hints).map(([key, hint]) => (
            <span key={key} aria-hidden={status !== key}>
              {hint}
            </span>
          ))}
        </div>
        <span>{t('games.herugolf.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='herugolf-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.herugolf.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        paths={paths}
        selected={selected}
        warning={warning}
        onSelect={(index) => {
          setSelected(index);
          setWarning(null);
        }}
        onInvalid={setWarning}
        analysis={analysis}
        disabled={locked}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='herugolf-tools'>
            <button
              type='button'
              disabled={locked || !active || active.length < 2}
              onClick={() => edit({ type: 'back', index: selected })}
            >
              <CornerUpLeft size={17} />
              {t('games.herugolf.back')}
            </button>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.herugolf.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.herugolf.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !paths.some((path) => path.length > 1)}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.herugolf.reset')}
            </button>
          </div>
          {solved ? (
            <button
              ref={finishButton}
              type='button'
              className='herugolf-primary'
              disabled={busy}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.herugolf.loading')
                : retry
                  ? t('games.herugolf.retry')
                  : t('games.herugolf.finish')}
            </button>
          ) : (
            <p>{t('games.herugolf.gestures')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
