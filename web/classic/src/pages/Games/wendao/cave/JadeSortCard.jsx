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
  useRef,
  useState,
} from 'react';
import { ArrowLeftRight, ChevronDown, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { gameContextUserId } from '../../common/gameStorage';
import { useDailySeal } from '../journey/useDailySeal';
import {
  jadeSortInversions,
  jadeSortPuzzle,
  replayJadeSort,
} from './jade_sort';
import './jade_sort.css';

async function defaultGet(url, t, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
}

async function defaultPost(url, body, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
}

function JadeSortBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [swaps, setSwaps] = useState([]);
  const controls = useRef(null);
  const board = replayJadeSort(view.initial, swaps);
  const remaining = view.par - swaps.length;
  const minimum = jadeSortInversions(board);
  const solved = minimum === 0 && remaining === 0;
  useLayoutEffect(() => {
    const root = controls.current;
    if (!root || locked || (remaining && swaps.length)) return;
    // 步数用尽或撤销到初盘时，原按钮会被禁用。
    const current = root.querySelector('button:disabled:focus-visible');
    if (current)
      root
        .querySelector(solved ? '.cv-jade-submit' : 'button:enabled')
        ?.focus();
  }, [locked, remaining, solved, swaps.length]);
  return (
    <div className='cv-jade-board' ref={controls}>
      <p>{t('games.wendao.jadeSort.rules')}</p>
      <div className='cv-jade-progress' role='status'>
        <strong>
          {t('games.wendao.jadeSort.steps', {
            used: swaps.length,
            par: view.par,
          })}
        </strong>
        <span>{t('games.wendao.jadeSort.remaining', { n: remaining })}</span>
      </div>
      <ol
        className='cv-jade-slips'
        aria-label={t('games.wendao.jadeSort.order')}
        aria-live='polite'
        aria-atomic='true'
      >
        {board.map((value) => (
          <li key={value}>{value}</li>
        ))}
      </ol>
      <div className='cv-jade-swaps'>
        {board.slice(0, -1).map((left, i) => (
          <button
            type='button'
            key={i}
            aria-label={t('games.wendao.jadeSort.swap', {
              left,
              right: board[i + 1],
            })}
            disabled={locked || !remaining}
            onClick={() => {
              if (!locked && remaining) setSwaps([...swaps, i]);
            }}
          >
            <ArrowLeftRight size={19} aria-hidden='true' />
          </button>
        ))}
      </div>
      <p
        role='status'
        className={minimum > remaining ? 'cv-jade-warning' : 'cv-jade-hint'}
      >
        {solved
          ? t('games.wendao.jadeSort.ready')
          : minimum > remaining
            ? t('games.wendao.jadeSort.over')
            : t('games.wendao.jadeSort.hint')}
      </p>
      <div className='cv-jade-actions'>
        <button
          type='button'
          disabled={locked || !swaps.length}
          onClick={() => setSwaps(swaps.slice(0, -1))}
        >
          {t('games.wendao.jadeSort.undo')}
        </button>
        <button
          type='button'
          disabled={locked || !swaps.length}
          onClick={() => setSwaps([])}
        >
          {t('games.wendao.jadeSort.reset')}
        </button>
      </div>
      <button
        type='button'
        className='cv-jade-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved)
            submit(swaps, event?.detail === 0 ? event.currentTarget : null);
        }}
      >
        {t('games.wendao.jadeSort.submit')}
      </button>
    </div>
  );
}

function JadeSortSession(props) {
  const { t } = useTranslation();
  const keyboardSubmitter = useRef(null);
  const result = useRef(null);
  const { view, loading, error, expired, session } = useDailySeal(
    props,
    jadeSortPuzzle,
    t('games.wendao.jadeSort.retry'),
  );
  // 键盘提交会禁用并移除焦点所在的按钮。等待期间用户若已移到别处，不夺回焦点。
  useLayoutEffect(() => {
    const button = keyboardSubmitter.current;
    if (!button || (loading && !expired)) return;
    keyboardSubmitter.current = null;
    const { activeElement, body } = button.ownerDocument;
    if (activeElement === body || activeElement === button)
      result.current?.focus();
  }, [loading, expired, view, error]);
  if (expired)
    return (
      <p role='alert' tabIndex={-1} ref={result}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  // 离线重开时仅有最后确认的战报，始终显示战报本身的 UTC 日期。
  const report = view?.done ? view : view?.history;
  return (
    <div className='cv-jade-session' aria-busy={loading}>
      {view && !view.done && !view.full && (
        <JadeSortBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          submit={(swaps, button) => {
            if (props.confirmed.current !== view) return;
            keyboardSubmitter.current = button;
            void session.current?.(swaps);
          }}
        />
      )}
      {loading && <p role='status'>{t('games.wendao.jadeSort.loading')}</p>}
      {view?.full && <p role='alert'>{t('games.wendao.jadeSort.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' ref={result} onClick={() => session.current?.()}>
          {t('games.wendao.jadeSort.refresh')}
        </button>
      )}
      {report && (
        <strong
          role='status'
          className='cv-jade-receipt'
          tabIndex={-1}
          ref={view.done && !error ? result : null}
        >
          {t('games.wendao.jadeSort.won', {
            day: report.day,
            steps: report.steps,
            exp: report.reward.exp,
          })}
        </strong>
      )}
      {view && <p>{t('games.wendao.jadeSort.total', { n: view.solves })}</p>}
    </div>
  );
}

function JadeSortPanel({
  userId,
  get = defaultGet,
  post = defaultPost,
  onRefresh,
  busy = false,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  return (
    <section className='cv-jade' aria-label={t('games.wendao.jadeSort.title')}>
      <button
        type='button'
        className='cv-jade-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <ScrollText size={22} aria-hidden='true' />
        <strong>{t('games.wendao.jadeSort.title')}</strong>
        <span>{t('games.wendao.jadeSort.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <JadeSortSession
            {...{
              userId,
              get,
              post,
              onRefresh,
              busy,
              pending,
              confirmed,
              firstOpenEpoch,
            }}
          />
        )}
      </div>
    </section>
  );
}

const JadeSortCard = React.memo(function JadeSortCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return <JadeSortPanel key={userId} {...props} userId={userId ?? undefined} />;
});

export default JadeSortCard;
