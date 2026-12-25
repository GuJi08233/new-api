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
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ArrowLeft, Coins, Lightbulb, Play, Undo2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { useGameInfo } from '../common/useGameInfo';
import {
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import { usePendingReplay } from '../common/usePendingReplay';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import { skillResultMessage } from '../common/skillRules';
import {
  validDraftGrid,
  validPuzzle,
  analyze,
  EMPTY,
  BULB,
  MARK,
  SIZES,
} from './engine';
import './akari.css';

function Round({ puzzle, saved, onFinish, onProgress, onLeave, symbol }) {
  const { t } = useTranslation();
  const [grid, setGrid] = useState(() =>
    validDraftGrid(puzzle, saved)
      ? saved
      : Array(puzzle.size * puzzle.size).fill(EMPTY),
  );
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [markMode, setMarkMode] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const state = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const toggle = (index, forceMark = false) => {
    if (busy || busyRef.current || result || puzzle.walls[index] !== -2) return;
    setSelected(index);
    setHistory((items) => [...items.slice(-79), grid]);
    setGrid((current) => {
      const next = current.slice();
      const mode = forceMark || markMode;
      next[index] = mode
        ? next[index] === MARK
          ? EMPTY
          : MARK
        : next[index] === EMPTY
          ? BULB
          : next[index] === BULB
            ? MARK
            : EMPTY;
      return next;
    });
  };
  useEffect(() => {
    if (!result) onProgress?.(puzzle.session_id, grid);
  }, [grid, onProgress, puzzle.session_id, result]);
  useEffect(() => {
    const onKey = (event) => {
      if (busy || busyRef.current || result) return;
      const step = {
        ArrowUp: -puzzle.size,
        ArrowDown: puzzle.size,
        ArrowLeft: -1,
        ArrowRight: 1,
      }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        const row = Math.floor(selected / puzzle.size),
          col = selected % puzzle.size;
        const valid =
          event.key === 'ArrowUp'
            ? row > 0
            : event.key === 'ArrowDown'
              ? row + 1 < puzzle.size
              : event.key === 'ArrowLeft'
                ? col > 0
                : col + 1 < puzzle.size;
        const next = selected + step;
        if (valid) setSelected(next);
      } else if (event.key === ' ' || event.key.toLowerCase() === 'x') {
        event.preventDefault();
        toggle(selected);
      } else if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (history.length) {
          setGrid(history.at(-1));
          setHistory((items) => items.slice(0, -1));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const finish = async () => {
    if (busy || busyRef.current || !state.solved) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const response = await onFinish(
        puzzle.session_id,
        grid.map((value) => (value === BULB ? BULB : EMPTY)),
      );
      if (!mountedRef.current) return;
      if (response?.data) setResult(response.data);
      else setError(response?.error || t('games.akari.invalid'));
    } catch {
      if (mountedRef.current) setError(t('games.akari.invalid'));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };
  if (result)
    return (
      <section className='akari-stage akari-result'>
        <Lightbulb size={42} />
        <h1>{t('games.akari.complete')}</h1>
        <p>{skillResultMessage(result, t, symbol)}</p>
        <button type='button' onClick={() => onLeave?.()}>
          {t('games.akari.back')}
        </button>
      </section>
    );
  const floorCount = puzzle.walls.filter((value) => value === -2).length;
  return (
    <section className='akari-stage'>
      <div className='akari-toolbar'>
        <span>
          {t('games.akari.progress', {
            lit: state.litCount,
            total: floorCount,
          })}
        </span>
        <button
          type='button'
          aria-pressed={markMode}
          disabled={busy}
          onClick={() => setMarkMode((value) => !value)}
        >
          {t('games.akari.mark')}
        </button>
        <button
          type='button'
          disabled={busy}
          onClick={() => {
            setHistory((items) => [...items.slice(-79), grid]);
            setGrid(Array(grid.length).fill(EMPTY));
          }}
        >
          {t('games.akari.reset')}
        </button>
        <button
          type='button'
          disabled={busy || !history.length}
          onClick={() => {
            setGrid(history.at(-1));
            setHistory((items) => items.slice(0, -1));
          }}
        >
          <Undo2 size={17} />
          {t('games.akari.undo')}
        </button>
      </div>
      <div
        className='akari-board'
        style={{ '--akari-size': puzzle.size }}
        role='grid'
        aria-label={t('games.akari.name')}
      >
        {puzzle.walls.map((wall, index) => {
          const clue = wall >= 0,
            lit = state.lit[index],
            conflict = state.conflicts[index],
            count = state.clueCounts[index] ?? 0;
          return (
            <button
              key={index}
              type='button'
              className={`akari-cell ${wall === -2 ? 'akari-floor' : 'akari-wall'} ${lit ? 'is-lit' : ''} ${conflict ? 'is-conflict' : ''} ${clue && count === wall ? 'is-clue-good' : ''} ${clue && count > wall ? 'is-clue-over' : ''}`}
              disabled={clue}
              aria-label={
                clue
                  ? `${t('games.akari.wall')} ${count}/${wall}`
                  : t('games.akari.cell', {
                      row: Math.floor(index / puzzle.size) + 1,
                      col: (index % puzzle.size) + 1,
                    })
              }
              onClick={() => toggle(index)}
              onContextMenu={(event) => {
                event.preventDefault();
                toggle(index, true);
              }}
              onFocus={() => setSelected(index)}
            >
              {clue ? (
                <>
                  <b>{wall}</b>
                  <small>{count}</small>
                </>
              ) : grid[index] === BULB ? (
                <Lightbulb size='58%' fill='currentColor' />
              ) : grid[index] === MARK ? (
                '·'
              ) : (
                ''
              )}
            </button>
          );
        })}
      </div>
      <div className='akari-actions'>
        <button type='button' disabled={busy || !state.solved} onClick={finish}>
          <Play size={16} />
          {busy ? t('games.akari.submitting') : t('games.akari.submit')}
        </button>
        <button
          type='button'
          onClick={() => onLeave?.(puzzle.session_id, grid)}
        >
          {t('games.akari.leave')}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

export function AkariGame({
  ready,
  onStart,
  onResume,
  onFinish,
  onProgress,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).akari, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const begin = async (resume) => {
    if (busy || busyRef.current || (!resume && !ready) || (resume && !onResume))
      return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      const data = response?.data;
      const puzzle = data && {
        ...data,
        level: data.level ?? SIZES.indexOf(data.size) + 1,
      };
      if (!mountedRef.current) return;
      if (
        !puzzle ||
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0
      )
        setError(response?.error || t('games.akari.invalid'));
      else {
        setLevel(puzzle.level);
        setRound({ puzzle, saved: response.marks });
      }
    } catch {
      if (mountedRef.current) setError(t('games.akari.invalid'));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };
  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        onFinish={onFinish}
        onProgress={onProgress}
        onLeave={(id, grid) => {
          onLeave?.(id, grid);
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  return (
    <section className='akari-stage akari-intro'>
      <div className='akari-hero'>
        <Lightbulb size={44} fill='currentColor' />
      </div>
      <h1>{t('games.akari.name')}</h1>
      <p>{t('games.akari.description')}</p>
      <div className='akari-levels'>
        {names.map((name, index) => (
          <button
            key={name}
            type='button'
            aria-pressed={level === index + 1}
            onClick={() => setLevel(index + 1)}
            disabled={busy}
          >
            <strong>
              {SIZES[index]}×{SIZES[index]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='akari-actions'>
        {onResume && (
          <button type='button' disabled={busy} onClick={() => begin(true)}>
            {t('games.akari.resume')}
          </button>
        )}
        <button
          type='button'
          disabled={busy || !ready}
          onClick={() => begin(false)}
        >
          <Play size={16} />
          {busy ? t('games.akari.loading') : t('games.akari.start')}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

export default function AkariPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <AkariSession key={state.user.id} userId={state.user.id} />
  ) : null;
}

function AkariSession({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('akari');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const key = `akari:v1:${userId}`;
  const [draft, setDraft] = useState(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    const syncDraft = (event) => {
      if (event.key !== key && event.key !== null) return;
      const loaded = readGameStorage(key);
      const value = loaded.value;
      if (!loaded.ok) {
        removeGameStorage(key);
        setStorageWarning(true);
        return;
      }
      if (!value) {
        setDraft(null);
        return;
      }
      const valid =
        Number.isSafeInteger(value.session_id) &&
        value.session_id > 0 &&
        Array.isArray(value.marks) &&
        value.marks.length <= SIZES.at(-1) ** 2 &&
        value.marks.every(
          (mark) => mark === EMPTY || mark === BULB || mark === MARK,
        );
      if (valid) setDraft(value);
      else {
        removeGameStorage(key);
        setStorageWarning(true);
        setDraft(null);
      }
    };
    syncDraft({ key });
    window.addEventListener('storage', syncDraft);
    return () => window.removeEventListener('storage', syncDraft);
  }, [key]);
  const clearDraft = useCallback(
    (id) => {
      if (!mountedRef.current) return;
      if (readGameStorage(key).value?.session_id === id) removeGameStorage(key);
      setDraft((current) => (current?.session_id === id ? null : current));
    },
    [key],
  );
  const settled = useCallback(
    (data) => {
      if (!mountedRef.current) return;
      clearDraft(data.session_id);
      patch({
        balance: data.balance,
        best_score: data.best_score,
        progress: data.progress,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
      });
    },
    [clearDraft, patch],
  );
  const replay = usePendingReplay('akari', { onSettled: settled });
  const saveDraft = useCallback(
    (id, marks) => {
      const value = { session_id: id, marks };
      const saved = writeGameStorage(key, value);
      if (!mountedRef.current) return;
      if (saved.ok) setDraft(value);
      else setStorageWarning(true);
    },
    [key],
  );
  const openRound = async (level) => {
    if (level === undefined) {
      const response = await gameGet('/api/game/akari/state', t);
      if (!mountedRef.current) return response;
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('已过期') };
      }
      replay.beginSession(session.session_id);
      return { data: session, marks: draft?.marks };
    }
    const response = await gamePost(
      withTurnstile('/api/game/akari/start', turnstile.take()),
      { level },
      t,
    );
    if (response.data && mountedRef.current) {
      replay.beginSession(response.data.session_id);
      setDraft(null);
    }
    return response;
  };
  const finish = async (id, bulbs) => {
    const response = await replay.send({ session_id: id, bulbs });
    if (response.data) settled(response.data);
    return response;
  };
  const available = !!info && !unavailable;
  return (
    <div className='akari-page'>
      <header className='akari-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('游戏中心')}
        </Link>
        <Lightbulb size={26} />
        <span>
          {available && (
            <>
              <Coins size={16} />
              {formatCoins(info.balance)} {info.symbol}
            </>
          )}
        </span>
      </header>
      {loading && <p role='status'>{t('加载中')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <AkariGame
          ready={!replay.pending.length && !replay.busy}
          symbol={info.symbol}
          onStart={openRound}
          onResume={() => openRound()}
          onFinish={finish}
          onProgress={saveDraft}
          onLeave={(id, marks) => {
            if (id && marks) saveDraft(id, marks);
          }}
        />
      )}
      {(storageWarning || replay.storageWarning) && (
        <p role='alert'>
          {t(
            '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
          )}
        </p>
      )}
    </div>
  );
}
