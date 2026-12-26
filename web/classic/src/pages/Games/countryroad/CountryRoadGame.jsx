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
  X,
  Route,
  Scan,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { restoreMarks, editDraft, publicBoard, answerLinks } from './draft';
import Board from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { analyze, SIZES, validSession } from './engine';

export default function CountryRoadGame({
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
  const names = useMemo(() => getGameLevelNames(t).countryroad, [t]);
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
        setError(response.error || t('games.countryroad.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.countryroad.invalid'));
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
    <section className='countryroad-stage countryroad-intro'>
      <div className='countryroad-intro-art' aria-hidden='true'>
        <svg viewBox='0 0 660 186' fill='none'>
          <rect width='660' height='186' fill='#bbdfe7' />
          <circle cx='349' cy='95' r='70' fill='#ffecc2' opacity='.42' />
          <circle cx='349' cy='95' r='49' fill='#fff2ba' />
          <path
            fill='#fffbe5'
            d='M56 58a17 17 0 0 1 18-12 25 25 0 0 1 46 0 16 16 0 0 1 18 12zM450 35a10 10 0 0 1 12-8 23 23 0 0 1 44 0 14 14 0 0 1 20 8z'
          />
          <path d='M0 64Q110 34 236 102T498 88T660 74V186H0Z' fill='#83b99e' />
          <path
            d='M0 110Q147 35 294 92Q394 130 508 80T660 58V186H0Z'
            fill='#559777'
          />
          <path d='M0 94Q122 62 310 106T660 79V186H0Z' fill='#c9d677' />
          <path d='M0 117Q145 63 331 124L0 173Z' fill='#efba59' />
          <path d='M660 99Q535 68 279 131L660 183Z' fill='#ebc96c' />
          <g stroke='#fff0a1' strokeWidth='3'>
            <path d='M0 144L130 96M48 144L164 96M107 144L192 98M167 140L217 100M660 139L560 93M611 144L531 93M553 146L505 94M493 138L469 96' />
          </g>
          <path
            d='M0 117Q160 107 279 131Q435 99 660 125V186H0Z'
            fill='#93b95f'
          />
          <path
            d='M0 136Q178 113 329 156Q495 124 660 142V186H0Z'
            fill='#539865'
          />
          <path
            d='M211 93Q431 99 317 122C176 151 399 153 350 186H444C451 145 214 145 339 123Q462 100 211 89Z'
            fill='#ffedba'
          />
          <path d='M177 94V66H225V97Z' fill='#fff8da' />
          <path
            d='M209 68H224V45H215V58L200 42L169 71H233L217 58Z'
            fill='#a34d31'
          />
          <path d='M169 71L200 42L232 71Z' fill='#d96039' />
          <path d='M185 78H194V86H185ZM206 78H216V96H206Z' fill='#664436' />
          <g fill='#24644c'>
            {[
              [145, 98, 32],
              [163, 98, 19],
              [245, 96, 25],
              [544, 112, 36],
              [568, 116, 51],
              [584, 119, 28],
              [76, 154, 49],
              [49, 160, 66],
            ].map(([x, y, h]) => (
              <g key={x}>
                <path d={`M${x} ${y}v-${h}`} stroke='#725437' strokeWidth='5' />
                <ellipse cx={x} cy={y - h} rx={h * 0.38} ry={h * 0.81} />
              </g>
            ))}
          </g>
          <path
            d='M456 147L672 115M456 157L672 125M485 165V135M539 159V127M593 151V119M647 141V111'
            stroke='#fff3d4'
            strokeWidth='6'
          />
          <path
            d='M0 166Q117 137 267 186H0ZM660 134Q494 144 457 186H660Z'
            fill='#357651'
          />
          <path
            d='M0 176Q178 154 313 184Q511 154 660 169V186H0Z'
            fill='#fff9dd'
          />
          <path
            d='M279 42q6 -1 10 6q3 -8 10 -9m-36 -9q5 0 7 5q2 -6 7 -7'
            stroke='#376358'
            strokeWidth='2.5'
            strokeLinecap='round'
          />
        </svg>
      </div>
      <h1>{t('games.countryroad.name')}</h1>
      <p>{t('games.countryroad.description')}</p>
      <div
        className='countryroad-levels'
        role='group'
        aria-label={t('games.countryroad.levelLabel')}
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
      <div className='countryroad-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.countryroad.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.countryroad.cancel')}
            </button>
            <button
              type='button'
              className='countryroad-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.countryroad.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.countryroad.resume')}
              </button>
            )}
            <button
              type='button'
              className='countryroad-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.countryroad.loading')
                : t('games.countryroad.start')}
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
  const [cross, setCross] = useState(false);
  const [preview, setPreview] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const boardRef = useRef(null);
  const leaveRef = useRef(null);
  const locked = busy || retry || preview || !!result;
  const { marks, history, future } = draft;
  const board = useMemo(() => publicBoard(puzzle), [puzzle]);
  const analysis = useMemo(() => analyze(puzzle, marks, true), [puzzle, marks]);
  const {
    branch,
    multiple,
    reentry,
    excess,
    emptyPair,
    single,
    satisfied,
    total,
    solved,
    conflicts,
  } = analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useLayoutEffect(() => {
    if (result) {
      // The submit button disappears below the board. Bring the receipt
      // and the new game action back into the mobile viewport.
      leaveRef.current?.focus({ preventScroll: true });
      leaveRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (!locked) {
      boardRef.current?.focus({ preventScroll: true });
    }
  }, [locked, result, cross]);

  useEffect(() => {
    if (!result) onProgress?.(session_id, { board, ...marks });
  }, [onProgress, board, session_id, marks, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
    // Undo, redo and reset can disable the button that had keyboard focus.
    if (action.type) boardRef.current?.focus({ preventScroll: true });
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
      const response = await onFinish(
        { session_id, size, ...answerLinks(marks) },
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
      setError(response.error || t('games.countryroad.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.countryroad.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved
    ? t('games.countryroad.complete')
    : t('games.countryroad.open');
  if (excess) status = t('games.countryroad.excess');
  else if (single && !solved) status = t('games.countryroad.incomplete');
  if (emptyPair) status = t('games.countryroad.emptyPair');
  if (reentry) status = t('games.countryroad.reentry');
  if (multiple) status = t('games.countryroad.multiple');
  if (branch) status = t('games.countryroad.branch');
  return (
    <section
      className='countryroad-stage'
      onKeyDown={(event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='countryroad-round'>
        <button ref={leaveRef} type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.countryroad.again') : t('games.countryroad.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='countryroad-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>{status}</span>
        <span>{t('games.countryroad.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='countryroad-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.countryroad.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      {!result && (
        <div className='countryroad-modes'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!cross}
            onClick={() => setCross(false)}
          >
            <Route size={17} />
            {t('games.countryroad.draw')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={cross}
            onClick={() => setCross(true)}
          >
            <X size={17} />
            {t('games.countryroad.cross')}
          </button>
          <button
            type='button'
            disabled={busy || retry}
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            <Scan size={17} />
            {preview ? t('games.countryroad.edit') : t('games.countryroad.fit')}
          </button>
        </div>
      )}
      <Board
        boardRef={boardRef}
        puzzle={puzzle}
        marks={marks}
        analysis={analysis}
        disabled={locked}
        cross={cross}
        preview={preview || !!result}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='countryroad-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.countryroad.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.countryroad.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                ![...marks.hLinks, ...marks.vLinks].some((row) =>
                  row.some(Boolean),
                )
              }
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.countryroad.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='countryroad-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.countryroad.loading')
                : retry
                  ? t('games.countryroad.retry')
                  : t('games.countryroad.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.countryroad.overview')
                : t('games.countryroad.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
