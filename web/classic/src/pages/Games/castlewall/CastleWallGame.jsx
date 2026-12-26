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
  useId,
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

export default function CastleWallGame({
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
  const uid = useId();
  const names = useMemo(() => getGameLevelNames(t).castlewall, [t]);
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
        setError(response.error || t('games.castlewall.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.castlewall.invalid'));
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
    <section className='castlewall-stage castlewall-intro'>
      <div className='castlewall-intro-art' aria-hidden='true'>
        <svg viewBox='0 0 660 208' fill='none'>
          <defs>
            <linearGradient id={uid + 'sky'} x2='0' y2='1'>
              <stop stopColor='#193958' />
              <stop offset='.5' stopColor='#7e91a5' />
              <stop offset='.86' stopColor='#f7bd83' />
              <stop offset='1' stopColor='#f6d699' />
            </linearGradient>
            <linearGradient id={uid + 'tower'} x2='.85' y2='.2'>
              <stop stopColor='#fae6b6' />
              <stop offset='.62' stopColor='#dcc599' />
              <stop offset='.63' stopColor='#ae9378' />
              <stop offset='1' stopColor='#948074' />
            </linearGradient>
            <pattern
              id={uid + 'brick'}
              width='24'
              height='12'
              patternUnits='userSpaceOnUse'
            >
              <path
                d='M0 0H24M0 6H24M6 0V6M18 6V12'
                stroke='#624836'
                strokeOpacity='.3'
                strokeWidth='.8'
              />
            </pattern>
          </defs>
          <rect width='660' height='208' fill={`url(#${uid}sky)`} />
          <circle cx='251' cy='78' r='62' fill='#ffdd9f' opacity='.16' />
          <circle cx='251' cy='78' r='43' fill='#ffebbb' />
          <path
            d='M0 99L86 54 129 94 168 78 272 132 454 97 500 62 529 84 570 47 660 103V200H0Z'
            fill='#677689'
          />
          <path
            d='M0 86L42 76 136 129 209 90 329 143 490 105 535 124 627 71 660 76V208H0Z'
            fill='#415770'
          />
          <path
            d='M0 116Q113 92 209 133T437 133T660 116V208H0Z'
            fill='#263e54'
          />
          <g stroke='#fff2c5' strokeWidth='1.4' strokeLinecap='round'>
            <path d='M108 23v8m-4-4h8m420-4v8m-4-4h8M461 54v5m-2.5-2.5h5M172 51h3M60 65h2M393 26h2M279 18h2' />
          </g>
          <path
            d='M121 61q8-2 16 4 3-7 13-8m7-12q6-1 10 3 3-5 9-6'
            stroke='#293d53'
            strokeWidth='2.4'
          />
          <path d='M330 59V11' stroke='#d9b57d' strokeWidth='3' />
          <path
            d='M332 13q14-6 26 0t25 0l-9 9 4 7q-12 4-24-2t-22 2Z'
            fill='#d5593e'
            stroke='#ffb464'
          />
          {[
            { x: 330, y: 81, s: 1.15 },
            { x: 263, y: 109, s: 0.8 },
            { x: 397, y: 109, s: 0.8 },
          ].map(({ x, y, s }) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
              <rect x='-22' width='44' height='72' fill={`url(#${uid}tower)`} />
              <rect x='-22' width='44' height='72' fill={`url(#${uid}brick)`} />
              <path
                d='M-29 1L0-39 29 1Z'
                fill='#822f35'
                stroke='#df985b'
                strokeWidth='2'
              />
              <path d='M0-39L9-1H-28Z' fill='#c9583e' />
              <path
                d='M-13 25V14a3 3 0 0 1 6 0v11Zm20 0V14a3 3 0 0 1 6 0v11Z'
                fill='#304358'
              />
            </g>
          ))}
          <path d='M154 149H506V194H154Z' fill='#aa8c6f' />
          <path d='M154 149H506V194H154Z' fill={`url(#${uid}brick)`} />
          <path
            d='M154 144H506'
            stroke='#d8bf8c'
            strokeWidth='11'
            strokeDasharray='13 7'
          />
          {[183, 289, 371, 477].map((x) => (
            <g key={x} transform={`translate(${x} 114)`}>
              <path
                d='M-19 70V17L-23 11V0H-13V7H-5V0H5V7H13V0H23V11L19 17V70Z'
                fill={`url(#${uid}tower)`}
                stroke='#fcd9a2'
              />
              <rect
                x='-19'
                y='18'
                width='38'
                height='52'
                fill={`url(#${uid}brick)`}
              />
              <path d='M-21 14H21' stroke='#78594a' strokeWidth='3' />
              <path d='M-4 43V30a4 4 0 0 1 8 0v13Z' fill='#273750' />
              <path d='M-2 41V31' stroke='#ffe4a2' strokeWidth='2' />
            </g>
          ))}
          <path
            d='M311 188V169a19 19 0 0 1 38 0v19Z'
            fill='#1e3044'
            stroke='#f4cf8c'
            strokeWidth='5'
          />
          <path
            d='M0 148Q138 138 316 183H344Q490 145 660 147V208H0Z'
            fill='#192d42'
          />
          <path
            d='M0 175Q132 154 317 184L263 208H0ZM660 175Q528 154 343 184L397 208H660Z'
            fill='#355269'
          />
          <path d='M317 183H343L401 208H259Z' fill='#d3a360' />
          <path d='M312 189H348M297 197H363' stroke='#efcb87' strokeWidth='3' />
          <path
            d='M0 192Q127 216 259 199L277 208H0ZM660 192Q533 216 401 199L383 208H660Z'
            fill='#ffedcd'
          />
        </svg>
      </div>
      <h1>{t('games.castlewall.name')}</h1>
      <p>{t('games.castlewall.description')}</p>
      <div
        className='castlewall-levels'
        role='group'
        aria-label={t('games.castlewall.levelLabel')}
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
      <div className='castlewall-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.castlewall.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.castlewall.cancel')}
            </button>
            <button
              type='button'
              className='castlewall-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.castlewall.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.castlewall.resume')}
              </button>
            )}
            <button
              type='button'
              className='castlewall-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.castlewall.loading')
                : t('games.castlewall.start')}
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
    misplaced,
    excess,
    open,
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
      setError(response.error || t('games.castlewall.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.castlewall.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const statuses = [
    [branch, t('games.castlewall.branch')],
    [multiple, t('games.castlewall.multiple')],
    [misplaced, t('games.castlewall.misplaced')],
    [excess, t('games.castlewall.excess')],
    [open, t('games.castlewall.broken')],
    [solved, t('games.castlewall.complete')],
    [single, t('games.castlewall.incomplete')],
    [true, t('games.castlewall.open')],
  ];
  const status = statuses.findIndex(([active]) => active);
  return (
    <section
      className='castlewall-stage'
      onKeyDown={(event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='castlewall-round'>
        <button ref={leaveRef} type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.castlewall.again') : t('games.castlewall.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='castlewall-status'
        role='status'
        data-state={conflicts.size ? 'bad' : solved ? 'good' : 'open'}
      >
        {statuses.map(([, text], index) => (
          <span key={index} aria-hidden={index !== status}>
            {text}
          </span>
        ))}
        <strong aria-hidden='true'>
          {t('games.castlewall.progress', { satisfied: total, total })}
        </strong>
        <strong>{t('games.castlewall.progress', { satisfied, total })}</strong>
      </div>
      {result && (
        <div className='castlewall-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.castlewall.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      {!result && (
        <div className='castlewall-modes'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!cross}
            onClick={() => setCross(false)}
          >
            <Route size={17} />
            {t('games.castlewall.draw')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={cross}
            onClick={() => setCross(true)}
          >
            <X size={17} />
            {t('games.castlewall.cross')}
          </button>
          <button
            type='button'
            disabled={busy || retry}
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            <Scan size={17} />
            {preview ? t('games.castlewall.edit') : t('games.castlewall.fit')}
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
          <div className='castlewall-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.castlewall.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.castlewall.redo')}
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
              {t('games.castlewall.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='castlewall-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.castlewall.loading')
                : retry
                  ? t('games.castlewall.retry')
                  : t('games.castlewall.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.castlewall.overview')
                : t('games.castlewall.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
