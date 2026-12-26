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
import { analyze, editTube, SIZES, restoreMarks, validSession } from './engine';
import Board, { Instruments } from './Board';

export default function ThermometersGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).thermometers, [t]);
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
        setError(response.error || t('games.thermometers.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.thermometers.invalid'));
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
    <section className='thm-stage thm-intro'>
      <Instruments />
      <h1>{t('games.thermometers.name')}</h1>
      <p>{t('games.thermometers.description')}</p>
      <div
        className='thm-levels'
        role='group'
        aria-label={t('games.thermometers.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='thm-rank' aria-hidden='true'>
              {String(i + 1).padStart(2, '0')}
            </span>
            {name}
            <small>
              {SIZES[i]} × {SIZES[i]}
            </small>
          </button>
        ))}
      </div>
      <div className='thm-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.thermometers.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.thermometers.cancel')}
            </button>
            <button
              type='button'
              className='thm-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.thermometers.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.thermometers.resume')}
              </button>
            )}
            <button
              type='button'
              className='thm-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy
                ? t('games.thermometers.loading')
                : t('games.thermometers.start')}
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

  const apply = (cell, action, base) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    if (!base) onEdit?.(action === 'dot');
    setHistory(({ steps, index }) => {
      // Sliding replaces the initial tap and keeps the pre-gesture notes.
      const next =
        action === 'reset'
          ? marks.map(() => 0)
          : editTube(base ?? steps[index], stats.owner[cell], cell, action);
      const past = steps.slice(Math.max(0, index - 99), index + (base ? 0 : 1));
      return { steps: [...past, next], index: past.length };
    });
  };
  const travel = (delta) => {
    if (locked || sending.current) return;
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
      const response = await onFinish(
        { session_id: id, grid: stats.grid },
        { retry },
      );
      if (!mounted.current) return;
      if (response.expired) {
        onLeave();
        return;
      }
      if (
        response.data?.session_id === id &&
        response.data.score === puzzle.level
      ) {
        setResult(response.data);
      } else {
        setRetry(
          !!(
            response.network ||
            response.auth ||
            response.limited ||
            response.data
          ),
        );
        setError(response.error || t('games.thermometers.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.thermometers.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='thm-stage thm-play'>
      <header className='thm-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.thermometers.change')}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={17} />
          {name} · {puzzle.size}×{puzzle.size}
        </button>
        <strong role='status'>
          {t('games.thermometers.matched', {
            count: stats.matched,
            total: puzzle.size * 2,
          })}
        </strong>
      </header>
      <Board {...{ puzzle, marks, stats, locked, dotMode, apply, travel }} />
      {result ? (
        <div className='thm-result' role='status'>
          <strong>
            <Check size={20} />
            {t('games.thermometers.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='thm-primary' onClick={onLeave}>
            {t('games.thermometers.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='thm-tools'>
            <button
              type='button'
              aria-pressed={dotMode}
              disabled={locked}
              onClick={() => setDotMode((v) => !v)}
            >
              <CircleDot size={16} />
              {t('games.thermometers.dotMode')}
            </button>
            <button
              type='button'
              disabled={locked || !history.index}
              onClick={() => travel(-1)}
            >
              <Undo2 size={17} />
              {t('games.thermometers.undo')}
            </button>
            <button
              type='button'
              disabled={locked || history.index === history.steps.length - 1}
              onClick={() => travel(1)}
            >
              <Redo2 size={17} />
              {t('games.thermometers.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some(Boolean)}
              onClick={() => apply(null, 'reset')}
            >
              <RotateCcw size={16} />
              {t('games.thermometers.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='thm-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.thermometers.submitting')
                : retry
                  ? t('games.thermometers.retry')
                  : t('games.thermometers.finish')}
            </button>
          ) : (
            <div className='thm-feedback' role='status'>
              {stats.over ? (
                <span>{t('games.thermometers.excess')}</span>
              ) : dotMode ? (
                t('games.thermometers.markHint')
              ) : (
                t('games.thermometers.incomplete')
              )}
            </div>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
