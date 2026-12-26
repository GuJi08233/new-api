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
  SIZES,
  restorePaths,
  initialPaths,
  validSession,
} from './engine';
import Board, { Preview } from './Board';

export default function NumberlinkGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).numberlink, [t]);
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
        setError(response.error || t('games.numberlink.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.numberlink.invalid'));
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
    <section className='nl-stage nl-intro'>
      <Preview />
      <h1>{t('games.numberlink.name')}</h1>
      <p>{t('games.numberlink.description')}</p>
      <div
        className='nl-levels'
        role='group'
        aria-label={t('games.numberlink.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='nl-rank' aria-hidden='true'>
              {String(i + 1).padStart(2, '0')}
            </span>
            {name}
            <small>
              {SIZES[i]} × {SIZES[i]}
            </small>
          </button>
        ))}
      </div>
      <div className='nl-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.numberlink.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.numberlink.cancel')}
            </button>
            <button
              type='button'
              className='nl-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.numberlink.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.numberlink.resume')}
              </button>
            )}
            <button
              type='button'
              className='nl-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy
                ? t('games.numberlink.loading')
                : t('games.numberlink.start')}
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
    steps: [restorePaths(puzzle, saved)],
    revision: 0,
    index: 0,
  }));
  const paths = history.steps[history.index];
  const stats = useMemo(() => analyze(puzzle, paths), [puzzle, paths]);
  const [busy, setBusy] = useState(false);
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
    if (!result) onProgress?.(id, { clues: puzzle.clues, paths });
  }, [id, puzzle, paths, result, onProgress]);

  const apply = (next, extend = false, reset = false) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    if (!extend) onEdit?.(!reset);
    setHistory(({ steps, index, revision }) => {
      const past = steps.slice(
        Math.max(0, index - 99),
        index + (extend ? 0 : 1),
      );
      return {
        steps: [...past, next],
        index: past.length,
        revision: reset ? revision + 1 : revision,
      };
    });
  };
  const travel = (delta) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    setHistory(({ steps, index, revision }) => ({
      steps,
      index: Math.max(0, Math.min(index + delta, steps.length - 1)),
      revision: revision + 1,
    }));
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({ session_id: id, paths }, { retry });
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
        setError(response.error || t('games.numberlink.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.numberlink.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='nl-stage nl-play'>
      <header className='nl-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.numberlink.change')}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={17} />
          {name} · {puzzle.size}×{puzzle.size}
        </button>
        <div className='nl-meters' role='status'>
          <strong>
            {t('games.numberlink.matched', {
              count: stats.connected,
              total: paths.length,
            })}
          </strong>
          <span>
            {t('games.numberlink.covered', {
              count: stats.covered,
              total: puzzle.size ** 2,
            })}
          </span>
        </div>
      </header>
      <Board
        revision={history.revision}
        {...{ puzzle, paths, stats, locked, apply, travel }}
      />
      {result ? (
        <div className='nl-result' role='status'>
          <strong>
            <Check size={20} />
            {t('games.numberlink.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='nl-primary' onClick={onLeave}>
            {t('games.numberlink.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='nl-tools'>
            <button
              type='button'
              disabled={locked || !history.index}
              onClick={() => travel(-1)}
            >
              <Undo2 size={17} />
              {t('games.numberlink.undo')}
            </button>
            <button
              type='button'
              disabled={locked || history.index === history.steps.length - 1}
              onClick={() => travel(1)}
            >
              <Redo2 size={17} />
              {t('games.numberlink.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !paths.some((path) => path.length)}
              onClick={() => apply(initialPaths(puzzle), false, true)}
            >
              <RotateCcw size={16} />
              {t('games.numberlink.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='nl-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.numberlink.submitting')
                : retry
                  ? t('games.numberlink.retry')
                  : t('games.numberlink.finish')}
            </button>
          ) : (
            <div className='nl-feedback' role='status'>
              {stats.connected === paths.length
                ? t('games.numberlink.gaps')
                : t('games.numberlink.incomplete')}
            </div>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
