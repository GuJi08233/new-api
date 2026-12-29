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
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChevronDown,
  Eraser,
  MountainSnow,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { accountId } from '../../../../helpers/data';
import { puzzleResponseField } from '../dailyPuzzleResponse';
import { dailyPuzzleTransport } from '../world/qi_slide';
import { useDailySeal } from './useDailySeal';
import { peakSightProgress, peakSightPuzzle } from './peak_sight';
import './peak_sight.css';

const directions = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
const empty = Array.from({ length: 4 }, () => [0, 0, 0, 0]);

function PeakSightBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const id = useId();
  const [boards, setBoards] = useState([empty]);
  const [focus, setFocus] = useState(0);
  const cells = useRef([]);
  const grid = boards.at(-1);
  const { conflicts, clues, filled, matched, missed, solved } =
    peakSightProgress(view, grid);
  const canUndo = !locked && boards.length > 1;

  const focusCell = (index) => {
    setFocus(index);
    cells.current[index]?.focus();
  };
  const write = (index, value) => {
    if (locked) return;
    focusCell(index);
    const r = Math.floor(index / 4);
    const c = index % 4;
    setBoards((prev) => {
      const last = prev.at(-1);
      if (last[r][c] === value) return prev;
      const next = last.slice();
      next[r] = last[r].slice();
      next[r][c] = value;
      return [...prev, next];
    });
  };
  const rewind = (reset) => {
    if (!canUndo) return;
    focusCell(focus);
    setBoards((prev) => (reset ? [empty] : prev.slice(0, -1)));
  };
  const handleKey = (event, index) => {
    const { key } = event;
    if (locked || event.isComposing || event.altKey) return;
    if ((event.ctrlKey || event.metaKey) && key !== 'z') return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dr, dc] = directions[key];
      const row = Math.floor(index / 4) + dr;
      const col = (index % 4) + dc;
      if (row >= 0 && row < 4 && col >= 0 && col < 4) focusCell(row * 4 + col);
    } else if (/^[0-4]$/.test(key) || key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      write(index, key.length === 1 ? Number(key) : 0);
    } else if (key === 'z' || key === 'r') {
      event.preventDefault();
      rewind(key === 'r');
    }
  };

  return (
    <div className='jn-peak-board'>
      <p>{t('games.wendao.peakSight.rules')}</p>
      <div
        className='jn-peak-grid'
        role='group'
        aria-label={t('games.wendao.peakSight.board')}
      >
        {[0, 1, 2, 3].map((i) =>
          [
            [
              'top',
              1,
              i + 2,
              t('games.wendao.peakSight.top', { i: i + 1, n: view.top[i] }),
            ],
            [
              'bottom',
              6,
              i + 2,
              t('games.wendao.peakSight.bottom', {
                i: i + 1,
                n: view.bottom[i],
              }),
            ],
            [
              'left',
              i + 2,
              1,
              t('games.wendao.peakSight.left', { i: i + 1, n: view.left[i] }),
            ],
            [
              'right',
              i + 2,
              6,
              t('games.wendao.peakSight.right', { i: i + 1, n: view.right[i] }),
            ],
          ].map(([side, gridRow, gridColumn, label]) => {
            const n = view[side][i];
            if (!n) return null;
            const match = clues[side][i];
            return (
              <span
                key={side + i}
                id={id + side + i}
                role='img'
                aria-label={label}
                className='jn-peak-clue'
                data-match={match}
                style={{ gridRow, gridColumn }}
              >
                {n}
                {match !== undefined && (
                  <b aria-hidden='true'>{match ? '✓' : '!'}</b>
                )}
              </span>
            );
          }),
        )}
        {grid.flat().map((n, index) => {
          const r = Math.floor(index / 4);
          const c = index % 4;
          const conflict = conflicts.has(index);
          const described = ['top', 'bottom', 'left', 'right']
            .map((side, k) => {
              const i = k < 2 ? c : r;
              return view[side][i] ? id + side + i : '';
            })
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={index}
              ref={(node) => {
                cells.current[index] = node;
              }}
              type='button'
              className='jn-peak-cell'
              data-cell={index}
              data-conflict={conflict}
              style={{ gridRow: r + 2, gridColumn: c + 2 }}
              aria-label={t('games.wendao.peakSight.cell', {
                row: r + 1,
                col: c + 1,
                value: n || t('games.wendao.peakSight.empty'),
              })}
              aria-describedby={described || undefined}
              aria-invalid={conflict}
              aria-pressed={focus === index}
              tabIndex={focus === index ? 0 : -1}
              disabled={locked}
              onFocus={() => setFocus(index)}
              onClick={() => focusCell(index)}
              onKeyDown={(event) => handleKey(event, index)}
            >
              {n ? (
                <>
                  <svg
                    aria-hidden='true'
                    viewBox='0 0 40 16'
                    preserveAspectRatio='none'
                    height={3 + n * 3}
                  >
                    <path
                      d='M0 16 10 6l4 4L23 0l8 10 3-3 6 9Z'
                      fill='currentColor'
                    />
                  </svg>
                  {n}
                </>
              ) : (
                <span aria-hidden='true'>·</span>
              )}
              {conflict && <b aria-hidden='true'>!</b>}
            </button>
          );
        })}
      </div>
      <div className='jn-peak-choices'>
        {[1, 2, 3, 4].map((n) => (
          <button
            type='button'
            key={n}
            disabled={locked}
            onClick={() => write(focus, n)}
          >
            {n}
          </button>
        ))}
        <button
          type='button'
          disabled={locked || !grid[Math.floor(focus / 4)][focus % 4]}
          onClick={() => write(focus, 0)}
          aria-label={t('games.wendao.peakSight.clear')}
        >
          <Eraser size={18} aria-hidden='true' />
        </button>
      </div>
      <strong
        role='status'
        className='jn-peak-progress'
        data-conflict={!!conflicts.size || !!missed}
      >
        {solved
          ? t('games.wendao.peakSight.ready')
          : t('games.wendao.peakSight.progress', { filled, matched })}
        {!!conflicts.size && (
          <span>{t('games.wendao.peakSight.duplicate')}</span>
        )}
        {!!missed && <span>{t('games.wendao.peakSight.mismatch')}</span>}
      </strong>
      <p className='jn-peak-keys'>{t('games.wendao.peakSight.keys')}</p>
      <div className='jn-peak-actions'>
        <button type='button' disabled={!canUndo} onClick={() => rewind(false)}>
          <Undo2 size={16} aria-hidden='true' />
          {t('games.wendao.peakSight.undo')}
        </button>
        <button type='button' disabled={!canUndo} onClick={() => rewind(true)}>
          <RotateCcw size={16} aria-hidden='true' />
          {t('games.wendao.peakSight.reset')}
        </button>
      </div>
      <button
        type='button'
        className='jn-peak-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved) submit(grid, event?.currentTarget);
        }}
      >
        {t('games.wendao.peakSight.submit')}
      </button>
    </div>
  );
}

function PeakSightSession(props) {
  const { t } = useTranslation();
  const { get, post } = props;
  const transport = useMemo(
    () => dailyPuzzleTransport(get, post, peakSightPuzzle.result),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    peakSightPuzzle,
    t('games.wendao.peakSight.retry'),
    props.onRollover,
  );
  const panel = useRef(null);
  const lastFocus = useRef(null);
  // 仅当原焦点随提交、刷新或换日消失时接续，用户已移到其他位置时不抢焦点。
  useLayoutEffect(() => {
    const target = lastFocus.current;
    const root = panel.current;
    if (!target || !root) return;
    const { body, activeElement } = target.ownerDocument;
    if (activeElement !== body && activeElement !== target) {
      lastFocus.current = null;
      return;
    }
    if (root.contains(target) && !target.disabled) {
      if (activeElement === body && target.disabled === false) target.focus();
      return;
    }
    const next =
      root.querySelector('[data-recover]') ??
      root.querySelector('[data-cell][tabindex="0"]');
    // 换日时旧盘可能先卸载，等加载提示或新盘挂载后再接续焦点。
    if (!next || next.disabled) return;
    lastFocus.current = next;
    next.focus();
  }, [loading, expired, view, error, props.busy]);

  const report = view?.done ? view : view?.history;
  return (
    <div
      className='jn-peak-session'
      ref={panel}
      aria-busy={loading && !expired}
      onFocusCapture={(event) => {
        lastFocus.current = event.target;
      }}
      onBlurCapture={({ target }) => {
        // 点击卡外空白也会回到 body。只有禁用导致的失焦需要稍后接续。
        if (lastFocus.current === target && !target.disabled)
          lastFocus.current = null;
      }}
    >
      {expired ? (
        <p role='alert' tabIndex={-1} data-recover>
          {t('登录已过期，请重新登录')}
        </p>
      ) : (
        <>
          {view && !view.done && !view.full && (
            <PeakSightBoard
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
              className='jn-peak-loading'
              tabIndex={-1}
              data-recover
            >
              {t('games.wendao.peakSight.loading')}
            </p>
          )}
          {view?.full && <p role='alert'>{t('games.wendao.peakSight.full')}</p>}
          {error && <p role='alert'>{error}</p>}
          {!loading && (error || view?.full) && (
            <button
              type='button'
              data-recover
              onClick={() => session.current?.()}
            >
              {t('games.wendao.peakSight.refresh')}
            </button>
          )}
          {report && (
            <strong
              role='status'
              className='jn-peak-receipt'
              tabIndex={-1}
              data-recover={view.done ? true : undefined}
            >
              {t('games.wendao.peakSight.won', {
                day: report.day,
                exp: report.reward.exp,
              })}
            </strong>
          )}
          {view && (
            <p>{t('games.wendao.peakSight.total', { n: view.solves })}</p>
          )}
        </>
      )}
    </div>
  );
}

function PeakSightPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  const panel = useRef(null);
  const toggle = useRef(null);
  const collapseForNewDay = useCallback(() => {
    const root = panel.current;
    if (root?.contains(root.ownerDocument.activeElement))
      toggle.current?.focus();
    setOpen(false);
  }, []);
  return (
    <section
      ref={panel}
      className='jn-peak'
      aria-label={t('games.wendao.peakSight.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='jn-peak-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <MountainSnow size={28} aria-hidden='true' />
        <strong>{t('games.wendao.peakSight.title')}</strong>
        <span>{t('games.wendao.peakSight.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <PeakSightSession
            {...props}
            pending={pending}
            confirmed={confirmed}
            firstOpenEpoch={firstOpenEpoch}
            onRollover={collapseForNewDay}
          />
        )}
      </div>
    </section>
  );
}

const PeakSightCard = React.memo(function PeakSightCard(props) {
  const context = useContext(UserContext);
  const state = puzzleResponseField(context, '0');
  const userId = accountId(puzzleResponseField(state, 'user'));
  if (!userId && (state || puzzleResponseField(context, 'length'))) return null;
  return (
    <PeakSightPanel key={userId} {...props} userId={userId ?? undefined} />
  );
});

export default PeakSightCard;
