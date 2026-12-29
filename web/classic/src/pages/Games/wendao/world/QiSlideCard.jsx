/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
import { ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { gameContextUserId } from '../../common/gameStorage';
import { useDailySeal } from '../journey/useDailySeal';
import { qiSlidePuzzle, replayQiSlide } from './qi_slide';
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
  const [focus, setFocus] = useState(() => {
    const blank = view.initial.indexOf(0);
    return [
      [1, 3],
      [0, 2, 4],
      [1, 5],
      [0, 4, 6],
      [1, 3, 5, 7],
      [2, 4, 8],
      [3, 7],
      [4, 6, 8],
      [5, 7],
    ][blank][0];
  });
  const controls = useRef(null);
  const board = replayQiSlide(view.initial, moves) || view.initial;
  const blank = board.indexOf(0);
  const solved =
    moves.length === view.par &&
    board.every((value, i) => value === [1, 2, 3, 4, 5, 6, 7, 8, 0][i]);

  const move = (cell) => {
    if (locked || ![...Array(9).keys()].includes(cell)) return;
    if (
      ![
        [1, 3],
        [0, 2, 4],
        [1, 5],
        [0, 4, 6],
        [1, 3, 5, 7],
        [2, 4, 8],
        [3, 7],
        [4, 6, 8],
        [5, 7],
      ][blank].includes(cell)
    )
      return;
    setMoves((current) => [...current, cell]);
    setFocus(blank);
  };

  useLayoutEffect(() => {
    controls.current?.querySelector(`[data-cell='${focus}']`)?.focus();
  }, [board, focus]);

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
        role='grid'
        aria-label={t('games.wendao.qiSlide.board')}
      >
        {board.map((value, index) => {
          const movable =
            value !== 0 &&
            [
              [1, 3],
              [0, 2, 4],
              [1, 5],
              [0, 4, 6],
              [1, 3, 5, 7],
              [2, 4, 8],
              [3, 7],
              [4, 6, 8],
              [5, 7],
            ][blank].includes(index);
          return (
            <button
              type='button'
              role='button'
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
              disabled={locked || value === 0 || !movable}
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
          : t('games.wendao.qiSlide.hint')}
      </p>
      <div className='cv-qi-slide-actions'>
        <button
          type='button'
          disabled={locked || !moves.length}
          onClick={() => setMoves((current) => current.slice(0, -1))}
        >
          <Undo2 size={16} aria-hidden='true' />{' '}
          {t('games.wendao.qiSlide.undo')}
        </button>
        <button
          type='button'
          disabled={locked || !moves.length}
          onClick={() => setMoves([])}
        >
          <RotateCcw size={16} aria-hidden='true' />{' '}
          {t('games.wendao.qiSlide.reset')}
        </button>
      </div>
      <button
        type='button'
        className='cv-qi-slide-submit'
        disabled={locked || !solved}
        onClick={() => !locked && solved && submit(moves)}
      >
        {t('games.wendao.qiSlide.submit')}
      </button>
    </div>
  );
}

function QiSlideSession(props) {
  const { t } = useTranslation();
  const result = useRef(null);
  const { view, loading, error, expired, session } = useDailySeal(
    props,
    qiSlidePuzzle,
    t('games.wendao.qiSlide.retry'),
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} ref={result}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  const report = view?.done ? view : view?.history;
  return (
    <div className='cv-qi-slide-session' aria-busy={loading}>
      {view && !view.done && !view.full && (
        <QiSlideBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          submit={(moves) =>
            props.confirmed.current === view && void session.current?.(moves)
          }
        />
      )}
      {loading && <p role='status'>{t('games.wendao.qiSlide.loading')}</p>}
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

function QiSlidePanel({ pending, confirmed, firstOpenEpoch, ...props }) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const localPending = useRef(pending || '');
  const localConfirmed = useRef(confirmed?.current || null);
  const localFirstOpen = useRef(firstOpenEpoch || null);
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
            pending={localPending}
            confirmed={localConfirmed}
            firstOpenEpoch={localFirstOpen}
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
