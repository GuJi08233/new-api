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
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  CircleDot,
  Redo2,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { useMounted } from '../common/usePuzzleStorage';
import {
  analyze,
  validReceipt,
  SIZES,
  restoreMarks,
  validSession,
} from './engine';
import Board from './Board';

export default function KakurasuGame({
  ready,
  verification,
  recovery,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).kakurasu, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opening = useRef(false);
  const mounted = useMounted();

  const begin = async (resume) => {
    if (opening.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    opening.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response.error || t('games.kakurasu.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.kakurasu.invalid'));
    } finally {
      opening.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        {...props}
        {...round}
        name={names[level - 1]}
        onLeave={() => {
          props.onLeave?.();
          setRound(null);
        }}
      />
    );

  return (
    <section className='kakurasu-stage kakurasu-intro'>
      <CountingFrame />
      {recovery}
      <h1>{t('games.kakurasu.name')}</h1>
      <p>{t('games.kakurasu.description')}</p>
      <div
        className='kakurasu-levels'
        role='group'
        aria-label={t('games.kakurasu.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='kakurasu-rank' aria-hidden='true'>
              {String(i + 1).padStart(2, '0')}
            </span>
            {name}
            <small>
              {SIZES[i]} × {SIZES[i]}
            </small>
          </button>
        ))}
      </div>
      <div className='kakurasu-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.kakurasu.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.kakurasu.cancel')}
            </button>
            <button
              type='button'
              className='kakurasu-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.kakurasu.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.kakurasu.resume')}
              </button>
            )}
            <button
              type='button'
              className='kakurasu-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.kakurasu.loading') : t('games.kakurasu.start')}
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
  symbol,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
}) {
  const { t } = useTranslation();
  const id = puzzle.session_id;
  const [history, setHistory] = useState(() => ({
    steps: [restoreMarks(puzzle, saved)],
    index: 0,
  }));
  const marks = history.steps[history.index];
  const stats = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const [busy, setBusy] = useState(false);
  const [dotMode, setDotMode] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted(),
    sending = useRef(false),
    editing = useRef(false);
  const locked = busy || retry || !!result;
  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  useEffect(() => {
    if (!result) onProgress?.(id, marks);
  }, [id, marks, result, onProgress]);

  const apply = (cells, mark, sliding = false) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    if (!sliding) onEdit?.(mark);
    setHistory(({ steps, index }) => {
      const next = steps[index].slice();
      if (cells) {
        for (const i of cells) next[i] = mark;
      } else next.fill(0);
      // All samples in the same stroke replace its last snapshot.
      const past = steps.slice(
        Math.max(0, index - 99),
        index + (sliding ? 0 : 1),
      );
      return { steps: [...past, next], index: past.length };
    });
  };
  const travel = (delta) => {
    if (locked || sending.current || !history.steps[history.index + delta])
      return;
    editing.current = true;
    setError('');
    setHistory(({ steps, index }) => ({
      steps,
      index: Math.max(0, Math.min(index + delta, steps.length - 1)),
    }));
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = { session_id: id, grid: stats.grid };
      const response = await onFinish(payload, { retry });
      if (!mounted.current) return;
      if (response.expired) {
        onLeave();
        return;
      }
      if (validReceipt(response.data, payload)) {
        setResult(response.data);
      } else {
        setRetry(
          !!(
            response.network ||
            response.auth ||
            response.limited ||
            !response.error
          ),
        );
        setError(response.error || t('games.kakurasu.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.kakurasu.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='kakurasu-stage kakurasu-play'>
      <header className='kakurasu-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.kakurasu.change')}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={17} />
          {name} · {puzzle.size}×{puzzle.size}
        </button>
        <strong role='status'>
          {t('games.kakurasu.matched', {
            count: stats.matched,
            total: puzzle.size * 2,
          })}
        </strong>
      </header>
      <Board {...{ puzzle, marks, stats, locked, dotMode, apply, travel }} />
      {result ? (
        <div className='kakurasu-result' role='status'>
          <strong>
            <Check size={20} />
            {t('games.kakurasu.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='kakurasu-primary' onClick={onLeave}>
            {t('games.kakurasu.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='kakurasu-tools'>
            <button
              type='button'
              aria-pressed={dotMode}
              disabled={locked}
              onClick={() => setDotMode((v) => !v)}
            >
              <CircleDot size={16} />
              {t('games.kakurasu.dotMode')}
            </button>
            <button
              type='button'
              disabled={locked || !history.index}
              onClick={() => travel(-1)}
            >
              <Undo2 size={17} />
              {t('games.kakurasu.undo')}
            </button>
            <button
              type='button'
              disabled={locked || history.index === history.steps.length - 1}
              onClick={() => travel(1)}
            >
              <Redo2 size={17} />
              {t('games.kakurasu.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some(Boolean)}
              onClick={() => apply(null, 0)}
            >
              <RotateCcw size={16} />
              {t('games.kakurasu.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='kakurasu-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.kakurasu.submitting')
                : retry
                  ? t('games.kakurasu.retry')
                  : t('games.kakurasu.finish')}
            </button>
          ) : (
            <div className='kakurasu-feedback' role='status'>
              {stats.over ? (
                <span>{t('games.kakurasu.excess')}</span>
              ) : dotMode ? (
                t('games.kakurasu.markHint')
              ) : (
                t('games.kakurasu.incomplete')
              )}
            </div>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

// A worked row on a counting frame. The two dark beads weigh 1 and 4.
function CountingFrame() {
  const id = React.useId();
  return (
    <svg viewBox='0 0 392 182' className='kakurasu-plan' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'wood'} x2='0.3' y2='1'>
          <stop stopColor='#a5663c' />
          <stop offset='.5' stopColor='#834529' />
          <stop offset='1' stopColor='#55301f' />
        </linearGradient>
        <linearGradient id={id + 'bead'} x2='.1' y2='1'>
          <stop stopColor='#686259' />
          <stop offset='.32' stopColor='#302f2b' />
          <stop offset='.88' stopColor='#151413' />
          <stop offset='1' stopColor='#463d32' />
        </linearGradient>
        <linearGradient id={id + 'ivory'} x2='0' y2='1'>
          <stop stopColor='#fff3d1' />
          <stop offset='.45' stopColor='#edc783' />
          <stop offset='1' stopColor='#ad692f' />
        </linearGradient>
      </defs>
      <rect x='28' y='17' width='336' height='127' rx='13' fill='#160f09' />
      <rect
        x='28'
        y='10'
        width='336'
        height='127'
        rx='13'
        fill={`url(#${id}wood)`}
        stroke='#dca56c'
        strokeWidth='2'
      />
      <rect
        x='39'
        y='22'
        width='314'
        height='103'
        rx='7'
        fill='#271d16'
        stroke='#532f1b'
        strokeWidth='3'
      />
      <path
        d='M50 58h292M50 97h292'
        stroke='#bd935a'
        strokeWidth='1'
        opacity='.45'
      />
      {[1, 2, 3, 4, 5].map((weight) => {
        const selected = weight === 1 || weight === 4;
        return (
          <g key={weight} transform={`translate(${weight * 60 + 16} 0)`}>
            <text
              y='48'
              fill={selected ? '#ffda8d' : '#c49c70'}
              textAnchor='middle'
              fontSize='20'
              fontWeight='700'
            >
              {weight}
            </text>
            <path d='M0 58v66' stroke='#d8ac64' strokeWidth='4' />
            <path d='M-1 58v66' stroke='#f7dc9e' />
            <g transform={`translate(0 ${selected ? 76 : 110})`}>
              <path
                d='M-12 -12h24l10 8v8l-10 8h-24l-10 -8v-8Z'
                fill={`url(#${id}${selected ? 'bead' : 'ivory'})`}
                stroke={selected ? '#d7a667' : '#67452b'}
                strokeWidth='1.6'
              />
              <path
                d='M-14 -6h20'
                stroke='#fff'
                strokeOpacity='.38'
                strokeWidth='2'
                strokeLinecap='round'
              />
            </g>
          </g>
        );
      })}
      <path d='M64 165h60m144 0h60' stroke='#dba15c' />
      <text
        x='196'
        y='172'
        fill='#f8cd88'
        textAnchor='middle'
        fontSize='22'
        letterSpacing='2'
        fontFamily='Georgia, serif'
      >
        1 + 4 = 5
      </text>
    </svg>
  );
}
