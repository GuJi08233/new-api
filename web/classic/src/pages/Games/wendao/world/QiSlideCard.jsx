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
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { gameContextUserId } from '../../common/gameStorage';
import { useDailySeal } from '../journey/useDailySeal';
import {
  dailyPuzzleTransport,
  qiSlideAdjacent,
  qiSlideDistance,
  qiSlidePuzzle,
  qiSlideSolved,
  replayQiSlide,
} from './qi_slide';
import './qi_slide.css';

async function defaultGet(url, t, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
}

async function defaultPost(url, body, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
}

function QiSlideBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([]);
  const first = qiSlideAdjacent[view.initial.indexOf(0)][0];
  const [focus, setFocus] = useState(first);
  const controls = useRef(null);
  const focusPending = useRef(false);
  const board = replayQiSlide(view.initial, moves);
  const blank = board.indexOf(0);
  const remaining = view.par - moves.length;
  const solved = remaining === 0 && qiSlideSolved(board);
  const distance = qiSlideDistance(board);
  const over = distance < 0 || distance > remaining;

  const play = (next, cell) => {
    focusPending.current = true;
    setFocus(cell);
    setMoves(next);
  };
  const move = (cell) => {
    if (locked || !remaining || !qiSlideAdjacent[blank].includes(cell)) return;
    play([...moves, cell], blank);
  };

  // 只跟随主动操作移动焦点。读盘和其他组件更新时不抢焦点。
  useLayoutEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    const target = remaining
      ? "[data-cell='" + focus + "']"
      : solved
        ? '.cv-qi-slide-submit'
        : '.cv-qi-slide-undo';
    controls.current?.querySelector(target)?.focus();
  }, [moves, focus, remaining, solved]);

  return (
    <div className='cv-qi-slide-board' ref={controls}>
      <p>{t('games.wendao.qiSlide.rules')}</p>
      <div className='cv-qi-slide-progress' role='status'>
        <strong>
          {t('games.wendao.qiSlide.steps', {
            used: moves.length,
            par: view.par,
          })}
        </strong>
        <span>{t('games.wendao.qiSlide.shortest', { n: view.par })}</span>
      </div>
      <div
        className='cv-qi-slide-grid'
        role='group'
        aria-label={t('games.wendao.qiSlide.board')}
      >
        {board.map((value, index) => {
          const movable = qiSlideAdjacent[blank].includes(index);
          return (
            <button
              type='button'
              className='cv-qi-slide-cell'
              key={index}
              data-cell={index}
              data-empty={value === 0}
              data-movable={movable}
              aria-label={
                value === 0
                  ? t('games.wendao.qiSlide.empty')
                  : t('games.wendao.qiSlide.tile', {
                      n: value,
                      index: index + 1,
                    })
              }
              disabled={locked || !remaining || !movable}
              tabIndex={index === focus ? 0 : -1}
              onFocus={() => setFocus(index)}
              onClick={() => move(index)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  move(index);
                  return;
                }
                const row = Math.floor(blank / 3);
                const col = blank % 3;
                const delta = {
                  __proto__: null,
                  ArrowUp: [-1, 0],
                  ArrowDown: [1, 0],
                  ArrowLeft: [0, -1],
                  ArrowRight: [0, 1],
                }[event.key];
                if (!delta) return;
                event.preventDefault();
                const nextRow = row + delta[0];
                const nextCol = col + delta[1];
                if (nextRow >= 0 && nextRow < 3 && nextCol >= 0 && nextCol < 3)
                  move(nextRow * 3 + nextCol);
              }}
            >
              {value || ''}
            </button>
          );
        })}
      </div>
      <p className='cv-qi-slide-hint' role='status'>
        {solved
          ? t('games.wendao.qiSlide.ready')
          : over
            ? t('games.wendao.qiSlide.over')
            : t('games.wendao.qiSlide.hint')}
      </p>
      <div className='cv-qi-slide-actions'>
        <button
          type='button'
          disabled={locked || !moves.length}
          className='cv-qi-slide-undo'
          onClick={() =>
            !locked &&
            moves.length > 0 &&
            play(moves.slice(0, -1), moves.at(-1))
          }
        >
          <Undo2 size={16} aria-hidden='true' />{' '}
          {t('games.wendao.qiSlide.undo')}
        </button>
        <button
          type='button'
          disabled={locked || !moves.length}
          onClick={() => !locked && moves.length > 0 && play([], first)}
        >
          <RotateCcw size={16} aria-hidden='true' />{' '}
          {t('games.wendao.qiSlide.reset')}
        </button>
      </div>
      <button
        type='button'
        className='cv-qi-slide-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved)
            submit(moves, event?.detail === 0 ? event.currentTarget : null);
        }}
      >
        {t('games.wendao.qiSlide.submit')}
      </button>
    </div>
  );
}

function QiSlideSession(props) {
  const { t } = useTranslation();
  const submitter = useRef(null);
  const focused = useRef(null);
  const waiting = useRef(null);
  const root = useRef(null);
  const result = useRef(null);
  const { get, post } = props;
  const transport = useMemo(
    () => dailyPuzzleTransport(get, post, qiSlidePuzzle.result),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    qiSlidePuzzle,
    t('games.wendao.qiSlide.retry'),
  );
  useLayoutEffect(() => {
    const submitted = submitter.current;
    const button = submitted ?? focused.current;
    if (!button) return;
    const { body, activeElement } = button.ownerDocument;
    // At rollover the seal can show yesterday's receipt before GET starts.
    // It is historical context, not the result of the pending submission.
    const awaitingBoard = !view || view === props.confirmed.current?.history;
    if (!expired && (loading || props.busy || (awaitingBoard && !error))) {
      if (
        awaitingBoard &&
        loading &&
        waiting.current &&
        activeElement === body &&
        !button.isConnected
      ) {
        submitter.current = null;
        focused.current = waiting.current;
        waiting.current.focus();
      }
      return;
    }
    submitter.current = null;
    if (activeElement !== body && activeElement !== button) {
      focused.current = null;
      return;
    }
    if (!submitted && button.isConnected && !button.disabled) {
      if (activeElement === body) button.focus();
      return;
    }
    const next =
      result.current ??
      root.current?.querySelector(
        '[data-cell][tabindex="0"]:enabled, .cv-qi-slide-undo:enabled',
      );
    if (next) {
      focused.current = next;
      next.focus();
    }
  }, [loading, expired, view, error, props.busy, props.confirmed]);

  if (expired)
    return (
      <p role='alert' tabIndex={-1} ref={result}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  const report = view?.done ? view : view?.history;
  return (
    <div
      className='cv-qi-slide-session'
      aria-busy={loading}
      ref={root}
      onFocusCapture={(event) => {
        focused.current = event.target;
      }}
      onBlurCapture={(event) => {
        if (event.relatedTarget) focused.current = null;
      }}
    >
      {view && !view.done && !view.full && (
        <QiSlideBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          submit={(moves, button) => {
            if (props.confirmed.current !== view) return;
            submitter.current = button;
            void session.current?.(moves);
          }}
        />
      )}
      {loading && (
        <p role='status' tabIndex={-1} ref={waiting}>
          {t('games.wendao.qiSlide.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.qiSlide.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' ref={result} onClick={() => session.current?.()}>
          {t('games.wendao.qiSlide.refresh')}
        </button>
      )}
      {report && (
        <strong
          role='status'
          className='cv-qi-slide-receipt'
          tabIndex={-1}
          ref={view.done && !error ? result : null}
        >
          {t('games.wendao.qiSlide.won', {
            day: report.day,
            steps: report.steps,
            exp: report.reward.exp,
          })}
        </strong>
      )}
      {view && <p>{t('games.wendao.qiSlide.total', { n: view.solves })}</p>}
    </div>
  );
}

function QiSlidePanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  return (
    <section
      className='cv-qi-slide'
      aria-label={t('games.wendao.qiSlide.title')}
    >
      <button
        type='button'
        className='cv-qi-slide-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <strong>{t('games.wendao.qiSlide.title')}</strong>
        <span>{t('games.wendao.qiSlide.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <QiSlideSession
            {...props}
            pending={pending}
            confirmed={confirmed}
            firstOpenEpoch={firstOpenEpoch}
          />
        )}
      </div>
    </section>
  );
}

const QiSlideCard = React.memo(function QiSlideCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return (
    <QiSlidePanel
      key={userId}
      {...props}
      userId={userId ?? undefined}
      get={props.get || defaultGet}
      post={props.post || defaultPost}
    />
  );
});

export default QiSlideCard;
