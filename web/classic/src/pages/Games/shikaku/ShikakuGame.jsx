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

import React, { useEffect, useReducer, useMemo, useRef, useState } from 'react';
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
import { initialDraft, editDraft } from './draft';
import Board from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { ShikakuIcon } from '../common/GameIcons';
import { analyze, SIZES, validPuzzle } from './engine';

export default function ShikakuGame({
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
  const names = useMemo(() => getGameLevelNames(t).shikaku, [t]);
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
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.level !== level)
      ) {
        setError(response.error || t('games.shikaku.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.draft : null });
    } catch {
      if (mountedRef.current) setError(t('games.shikaku.invalid'));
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
    <section className='shikaku-stage shikaku-intro'>
      <div className='shikaku-intro-art' aria-hidden='true'>
        <ShikakuIcon size={134} />
      </div>
      <h1>{t('games.shikaku.name')}</h1>
      <p>{t('games.shikaku.description')}</p>
      <div
        className='shikaku-levels'
        role='group'
        aria-label={t('games.shikaku.levelLabel')}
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
      <div className='shikaku-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.shikaku.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.shikaku.cancel')}
            </button>
            <button
              type='button'
              className='shikaku-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.shikaku.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.shikaku.resume')}
              </button>
            )}
            <button
              type='button'
              className='shikaku-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.shikaku.loading') : t('games.shikaku.start')}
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
    rects: initialDraft(puzzle, saved),
    past: [],
    future: [],
  }));
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const locked = busy || retry || !!result;
  const { rects, past, future } = draft;
  const analysis = useMemo(() => analyze(puzzle, rects), [puzzle, rects]);
  const { covered, conflicts, solved } = analysis;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useEffect(() => {
    if (!result)
      onProgress?.(session_id, { board: JSON.stringify(puzzle.clues), rects });
  }, [onProgress, puzzle, session_id, rects, result]);

  const edit = (action) => {
    if (locked || submitting.current || !mounted.current) return;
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
      const response = await onFinish({
        session_id,
        level: puzzle.level,
        rects,
      });
      if (!mounted.current) return;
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
      setError(response.error || t('games.shikaku.pending'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.shikaku.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <section
      className='shikaku-stage'
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        edit({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }}
    >
      <div className='shikaku-round'>
        <button type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.shikaku.again') : t('games.shikaku.leave')}
        </button>
        <strong>
          {name} · {size}×{size}
        </strong>
      </div>
      <div
        className='shikaku-status'
        role='status'
        data-state={conflicts ? 'bad' : solved ? 'good' : 'open'}
      >
        <span>
          {conflicts
            ? t('games.shikaku.conflicts', { count: conflicts })
            : solved
              ? t('games.shikaku.solved')
              : t('games.shikaku.partition')}
        </span>
        <span>
          {t('games.shikaku.progress', { covered, total: size * size })}
        </span>
      </div>
      {result && (
        <div className='shikaku-win' role='status'>
          <h2>
            <CircleCheck size={22} />
            {t('games.shikaku.won')}
          </h2>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        rects={rects}
        analysis={analysis}
        disabled={locked}
        onEdit={edit}
      />
      {!result && (
        <>
          <div className='shikaku-tools'>
            <button
              type='button'
              disabled={locked || !past.length}
              onClick={() => edit({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.shikaku.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={() => edit({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.shikaku.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !rects.length}
              onClick={() => edit({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.shikaku.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='shikaku-primary'
              disabled={busy}
              onClick={submit}
            >
              <Check size={18} />
              {busy
                ? t('games.shikaku.loading')
                : retry
                  ? t('games.shikaku.retry')
                  : t('games.shikaku.finish')}
            </button>
          ) : (
            <p>{t('games.shikaku.draw')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}
