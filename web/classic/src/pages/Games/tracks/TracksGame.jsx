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
import Board, { composing } from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { analyze, SIZES, validSession, initialLinks } from './engine';

const railway = (
  <svg viewBox='0 0 700 225' fill='none' aria-hidden='true'>
    <path fill='#9fd5ce' d='M0 0H700V225H0Z' />
    <circle cx='520' cy='76' r='59' fill='#fff0ac' />
    <path
      d='M0 72H92q-5-15-20-13-15-36-49-9L0 47ZM537 58h180V36h-53q-9-14-26-10-33-26-58 17-20-4-43 15Z'
      fill='#fff4cc'
    />
    <path
      d='M0 104 82 68l35 18L235 19l112 95L449 68l109 46L656 53l44 21v127H0Z'
      fill='#6da3a1'
    />
    <path d='m167 58 68-39 57 48-42-14-21 13-8-17-33 16 8-15Z' fill='#fff4d3' />
    <path
      d='M0 125 128 74l86 34 81-37 106 50 91-35 66 28 142-36V225H0Z'
      fill='#448281'
    />
    <path
      d='M0 120Q120 81 236 133T441 137Q576 79 700 124V225H0Z'
      fill='#aec279'
    />
    <path d='M0 128q130-29 244 21t217-8q131-37 239-24v108H0Z' fill='#5c9871' />
    <path d='M0 147H700v75H0Z' fill='#9c623e' />
    <path
      d='M0 155H700M0 173H700M0 194H700M0 212H700'
      stroke='#75422d'
      strokeWidth='2'
    />
    {Array.from({ length: 8 }, (_, i) => (
      <g key={i} transform={`translate(${i * 97 - 25} 0)`}>
        <path
          d='M0 225v-19a40 40 0 0 1 80 0v19'
          fill='#284f4a'
          stroke='#e7ae69'
          strokeWidth='7'
        />
        <path d='M6 225v-18q0-38 38-40-30 12-29 40v18Z' fill='#153634' />
      </g>
    ))}
    <path d='M0 149H700' stroke='#f6cf8c' strokeWidth='8' />
    <path d='M0 144H700' stroke='#3a3331' strokeWidth='5' />
    <path d='M0 140H700' stroke='#f7e0a7' strokeWidth='2' />
    <path d='M0 124H525' stroke='#342f30' strokeWidth='7' />
    {[24, 165].map((x) => (
      <g key={x} transform={`translate(${x} 0)`}>
        <rect y='82' width='129' height='48' rx='4' fill='#a33926' />
        <path d='M0 86H129v28H0Z' fill='#ffd484' />
        <path d='M-3 87v-2q2-8 10-8H122q9 0 10 10Z' fill='#243f42' />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={7 + 24 * i}
            y='91'
            width='18'
            height='18'
            rx='3'
            fill='#30545a'
          />
        ))}
        <path d='M3 121H126' stroke='#ed9656' strokeWidth='3' />
      </g>
    ))}
    <path d='M313 77H383V129H313Z' fill='#b23f28' />
    <path d='M306 79V70H390V79Z' fill='#233b3a' />
    <path
      d='M323 86H343V107H323ZM351 86H373V107H351Z'
      fill='#203e3d'
      stroke='#ffce76'
      strokeWidth='3'
    />
    <path
      d='M450 93L444 60H473L467 93ZM399 92V82a11 11 0 0 1 22 0V92'
      fill='#193635'
    />
    <path d='M441 59H476V65H441Z' fill='#c85431' />
    <rect x='380' y='89' width='109' height='33' rx='10' fill='#214847' />
    <path
      d='M391 95H481M441 89V119M470 89V119'
      stroke='#64938a'
      strokeWidth='4'
    />
    <path d='M475 122H499L514 139H488Z' fill='#bd432b' />
    <path d='M311 120H501' stroke='#e66d37' strokeWidth='6' />
    <circle
      cx='490'
      cy='101'
      r='9'
      fill='#ffdd75'
      stroke='#73412b'
      strokeWidth='3'
    />
    {[46, 128, 187, 270, 330, 365, 406, 447, 476].map((x, i) => (
      <g key={x}>
        <circle
          cx={x}
          cy={i < 4 || i > 7 ? 131 : 125}
          r={i < 4 || i > 7 ? 9 : 15}
          fill='#1a3434'
          stroke='#e8a557'
          strokeWidth='3'
        />
        <circle cx={x} cy={i < 4 || i > 7 ? 131 : 125} r='4' fill='#db5e32' />
      </g>
    ))}
    <path
      d='M330 125H447'
      stroke='#ffdf97'
      strokeLinecap='round'
      strokeWidth='4'
    />
    <path
      d='M459 52q-4-19-30-14-27 7-44-5t-42-8q-23 6-40-17 12 7 33 2t43 4q20 6 37 3t28 4q25 1 15 31'
      fill='#fffbe1'
    />
    <path d='M584 140V77' stroke='#2b4140' strokeWidth='7' />
    <rect
      x='570'
      y='53'
      width='28'
      height='51'
      rx='13'
      fill='#273a38'
      stroke='#ffe2a7'
      strokeWidth='3'
    />
    <circle cx='584' cy='68' r='8' fill='#86412e' />
    <circle cx='584' cy='89' r='8' fill='#95f9a9' />
    {[
      [19, 192, 106],
      [69, 223, 66],
      [115, 225, 39],
      [565, 225, 50],
      [624, 213, 101],
      [672, 219, 163],
    ].map(([x, y, h]) => (
      <g key={x} transform={`translate(${x} ${y}) scale(${h / 100})`}>
        <path d='M0 10V-50' stroke='#5d4130' strokeWidth='10' />
        <path
          d='M0-100-26-56H-17L-34-31H-22L-42-5H42L22-31H34L17-56H26Z'
          fill='#123e3b'
        />
        <path d='M0-100-26-56H-17L-34-31H-22L-42-5 0-19Z' fill='#286257' />
      </g>
    ))}
    <path
      d='M0 181Q71 215 185 213T375 225H0ZM700 164Q614 198 539 200T393 225H700Z'
      fill='#153e3e'
    />
  </svg>
);

export default function TracksGame({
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
  const names = useMemo(() => getGameLevelNames(t).tracks, [t]);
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
        setError(response.error || t('games.tracks.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mountedRef.current) setError(t('games.tracks.invalid'));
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
    <section className='tracks-stage tracks-intro'>
      <div className='tracks-intro-art' aria-hidden='true'>
        {railway}
      </div>
      <h1>{t('games.tracks.name')}</h1>
      <p>{t('games.tracks.description')}</p>
      <div
        className='tracks-levels'
        role='group'
        aria-label={t('games.tracks.levelLabel')}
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
      <div className='tracks-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.tracks.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.tracks.cancel')}
            </button>
            <button
              type='button'
              className='tracks-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.tracks.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.tracks.resume')}
              </button>
            )}
            <button
              type='button'
              className='tracks-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.tracks.loading') : t('games.tracks.start')}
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
    cycle,
    deadEnd,
    excess,

    single,
    satisfied,
    total,
    solved,
  } = analysis;
  const dirty = useMemo(() => {
    const initial = initialLinks(puzzle);
    return ['hLinks', 'vLinks'].some((key) =>
      marks[key].some((row, r) =>
        row.some((edge, c) => edge !== initial[key][r][c]),
      ),
    );
  }, [puzzle, marks]);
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
    dispatch({ ...action, puzzle });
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
      setError(response.error || t('games.tracks.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.tracks.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  let status = solved ? t('games.tracks.complete') : t('games.tracks.open');
  if (single && !solved) status = t('games.tracks.incomplete');
  if (deadEnd && dirty) status = t('games.tracks.broken');
  if (excess) status = t('games.tracks.excess');
  if (cycle) status = t('games.tracks.cycle');
  if (branch) status = t('games.tracks.branch');
  return (
    <section
      className='tracks-stage'
      onKeyDown={(event) => {
        if (composing(event) || (!event.ctrlKey && !event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='tracks-round'>
        <button ref={leaveRef} type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.tracks.again') : t('games.tracks.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='tracks-status'
        role='status'
        data-state={
          branch || cycle || excess ? 'bad' : solved ? 'good' : 'open'
        }
      >
        <span>{status}</span>
        <span>{t('games.tracks.progress', { satisfied, total })}</span>
      </div>
      {result && (
        <div className='tracks-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.tracks.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      {!result && (
        <div className='tracks-modes'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!cross}
            onClick={() => setCross(false)}
          >
            <Route size={17} />
            {t('games.tracks.draw')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={cross}
            onClick={() => setCross(true)}
          >
            <X size={17} />
            {t('games.tracks.cross')}
          </button>
          <button
            type='button'
            disabled={busy || retry}
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            <Scan size={17} />
            {preview ? t('games.tracks.edit') : t('games.tracks.fit')}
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
          <div className='tracks-tools'>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.tracks.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.tracks.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.tracks.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='tracks-primary'
              disabled={busy || preview}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.tracks.loading')
                : retry
                  ? t('games.tracks.retry')
                  : t('games.tracks.finish')}
            </button>
          ) : (
            <p>
              {preview
                ? t('games.tracks.overview')
                : t('games.tracks.gestures')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
