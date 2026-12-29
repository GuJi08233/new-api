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

import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useDailySeal,
  useSealBoard,
  useSealUserId,
  useSealPanel,
} from '../journey/useDailySeal';
import {
  emptyCell,
  lanternHallGrid,
  lanternHallLayout,
  lanternHallProgress,
  lanternHallPuzzle,
} from './lantern_hall';
import './lantern_hall.css';

async function defaultGet(url, t, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
}

async function defaultPost(url, body, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
}

const directions = {
  arrowup: [-1, 0],
  w: [-1, 0],
  arrowdown: [1, 0],
  s: [1, 0],
  arrowleft: [0, -1],
  a: [0, -1],
  arrowright: [0, 1],
  d: [0, 1],
};

function Lantern() {
  return (
    <svg
      width='26'
      height='26'
      viewBox='0 0 28 28'
      fill='none'
      aria-hidden='true'
    >
      <g
        stroke='currentColor'
        strokeWidth='2'
        strokeLinecap='round'
        strokeLinejoin='round'
      >
        <path d='M14 2v3M9 5h10M9 21h10M14 21v5M10 5c-7 3-7 13 0 16h8c7-3 7-13 0-16Z' />
        <path d='M14 8c-4 5-4 8 0 10 4-2 4-5 0-10Z' fill='currentColor' />
      </g>
    </svg>
  );
}

function LanternHallBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const {
    board: lamps,
    canUndo,
    canReset,
    editBoard,
    rewindBoard,
  } = useSealBoard(0, locked);
  const [focus, setFocus] = useState(() => view.initial.indexOf(emptyCell));
  const cells = useRef([]);
  const layout = useMemo(() => lanternHallLayout(view.initial), [view.initial]);
  const { lit, litCount, total, conflicts, counts, matched, excess, solved } =
    lanternHallProgress(layout, lamps);

  const focusCell = (index) => {
    setFocus(index);
    cells.current[index]?.focus();
  };
  const toggle = (index) => {
    if (locked || view.initial[index] !== emptyCell) return;
    focusCell(index);
    editBoard((current) => current ^ (1 << index));
  };
  const rewind = (reset) => {
    if (reset ? !canReset : !canUndo) return;
    focusCell(focus);
    rewindBoard(reset);
  };
  const handleKey = (event, index) => {
    const key = event.key.toLowerCase();
    if (event.altKey || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && key !== 'z') return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dr, dc] = directions[key];
      const row = Math.floor(index / 4) + dr;
      const col = (index % 4) + dc;
      if (row >= 0 && row < 4 && col >= 0 && col < 4) focusCell(row * 4 + col);
      return;
    }
    if (key === ' ' || key === 'enter') {
      event.preventDefault();
      if (!event.repeat) toggle(index);
    } else if (key === 'z' || key === 'backspace' || key === 'r') {
      event.preventDefault();
      rewind(key === 'r');
    }
  };

  return (
    <div className='wd-lantern-board'>
      <p>{t('games.wendao.lanternHall.rules')}</p>
      <div
        className='wd-lantern-grid'
        role='group'
        aria-label={t('games.wendao.lanternHall.board')}
      >
        {view.initial.map((value, index) => {
          const cell = {
            ref: (node) => {
              cells.current[index] = node;
            },
            'data-cell': index,
            tabIndex: focus === index ? 0 : -1,
            onFocus: () => setFocus(index),
            onKeyDown: (event) => handleKey(event, index),
          };
          const position = {
            row: Math.floor(index / 4) + 1,
            col: (index % 4) + 1,
          };
          if (value !== emptyCell) {
            const count = counts[index];
            return (
              <span
                key={index}
                {...cell}
                className='wd-lantern-wall'
                role='img'
                data-conflict={count > value}
                aria-label={
                  value < 0
                    ? t('games.wendao.lanternHall.wall', position)
                    : t('games.wendao.lanternHall.clue', {
                        ...position,
                        n: count,
                        need: value,
                      })
                }
              >
                {value >= 0 && value}
                {count === value && (
                  <Check size={14} strokeWidth={3} aria-hidden='true' />
                )}
                {count > value && <b aria-hidden='true'>!</b>}
              </span>
            );
          }
          const bit = 1 << index;
          const lamp = Boolean(lamps & bit);
          const bright = Boolean(lit & bit);
          const conflict = Boolean(conflicts & bit);
          const state = conflict
            ? t('games.wendao.lanternHall.conflict')
            : lamp
              ? t('games.wendao.lanternHall.lamp')
              : bright
                ? t('games.wendao.lanternHall.lit')
                : t('games.wendao.lanternHall.dark');
          return (
            <button
              key={index}
              {...cell}
              type='button'
              className='wd-lantern-cell'
              data-lit={bright}
              data-conflict={conflict}
              aria-pressed={lamp}
              aria-disabled={locked}
              aria-label={t('games.wendao.lanternHall.cell', {
                ...position,
                state,
              })}
              onClick={() => toggle(index)}
            >
              {lamp ? (
                <Lantern />
              ) : (
                <span aria-hidden='true'>{bright ? '✦' : '·'}</span>
              )}
              {conflict && <b aria-hidden='true'>!</b>}
            </button>
          );
        })}
      </div>
      <strong
        role='status'
        className='wd-lantern-progress'
        data-conflict={!!conflicts || excess}
      >
        {solved
          ? t('games.wendao.lanternHall.ready')
          : t('games.wendao.lanternHall.progress', {
              lit: litCount,
              total,
              matched,
              clues: layout.clues.length,
            })}
        {!!conflicts && <span>{t('games.wendao.lanternHall.conflict')}</span>}
        {excess && <span>{t('games.wendao.lanternHall.excess')}</span>}
      </strong>
      <p className='wd-lantern-keys'>{t('games.wendao.lanternHall.keys')}</p>
      <div className='wd-lantern-actions'>
        <button type='button' disabled={!canUndo} onClick={() => rewind(false)}>
          <Undo2 size={16} aria-hidden='true' />
          {t('games.wendao.lanternHall.undo')}
        </button>
        <button type='button' disabled={!canReset} onClick={() => rewind(true)}>
          <RotateCcw size={16} aria-hidden='true' />
          {t('games.wendao.lanternHall.reset')}
        </button>
      </div>
      <button
        type='button'
        className='wd-lantern-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved)
            submit(lanternHallGrid(lamps), event?.currentTarget);
        }}
      >
        {t('games.wendao.lanternHall.submit')}
      </button>
    </div>
  );
}

function LanternHallSession(props) {
  const { t } = useTranslation();
  const { view, loading, error, expired, session, focusProps, lastFocus } =
    useDailySeal(
      props,
      lanternHallPuzzle,
      t('games.wendao.lanternHall.retry'),
      props.onRollover,
    );
  const report = view?.done ? view : view?.history;
  return (
    <div
      className='wd-lantern-session'
      {...focusProps}
      aria-busy={loading && !expired}
    >
      {expired ? (
        <p role='alert' tabIndex={-1} data-recover>
          {t('登录已过期，请重新登录')}
        </p>
      ) : (
        <>
          {view && !view.done && !view.full && (
            <LanternHallBoard
              key={view.day}
              view={view}
              locked={loading || !!props.busy}
              submit={(grid, button) => {
                if (props.confirmed.current !== view) return;
                if (button) lastFocus.current = button;
                void session.current?.(grid);
              }}
            />
          )}
          {loading && (
            <p
              role='status'
              className='wd-lantern-loading'
              tabIndex={-1}
              data-recover
            >
              {t('games.wendao.lanternHall.loading')}
            </p>
          )}
          {view?.full && (
            <p role='alert'>{t('games.wendao.lanternHall.full')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
          {!loading && (error || view?.full) && (
            <button
              type='button'
              data-recover
              onClick={() => session.current?.()}
            >
              {t('games.wendao.lanternHall.refresh')}
            </button>
          )}
          {report && (
            <strong
              role='status'
              className='wd-lantern-receipt'
              tabIndex={-1}
              data-recover={(view.done && !loading && !error) || undefined}
            >
              {t('games.wendao.lanternHall.won', {
                day: report.day,
                exp: report.reward.exp,
              })}
            </strong>
          )}
          {view && (
            <p>{t('games.wendao.lanternHall.total', { n: view.solves })}</p>
          )}
        </>
      )}
    </div>
  );
}

function LanternHallPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps, collapse } =
    useSealPanel();
  return (
    <section
      ref={panel}
      className='wd-lantern'
      aria-label={t('games.wendao.lanternHall.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='wd-lantern-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <Lantern />
        <strong>{t('games.wendao.lanternHall.title')}</strong>
        <span>{t('games.wendao.lanternHall.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <LanternHallSession
            {...props}
            {...sessionProps}
            onRollover={collapse}
          />
        )}
      </div>
    </section>
  );
}

const LanternHallCard = React.memo(function LanternHallCard(props) {
  const userId = useSealUserId();
  if (userId === null) return null;
  return (
    <LanternHallPanel
      key={userId}
      {...props}
      userId={userId}
      get={props.get || defaultGet}
      post={props.post || defaultPost}
    />
  );
});

export default LanternHallCard;
