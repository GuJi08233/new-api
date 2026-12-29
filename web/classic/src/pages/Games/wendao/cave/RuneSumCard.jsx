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
  Calculator,
  Eraser,
  ChevronDown,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { gameContextUserId } from '../../common/gameStorage';
import { useDailySeal } from '../journey/useDailySeal';
import { dailyPuzzleTransport } from '../world/qi_slide';
import { runeSumLayout, runeSumProgress, runeSumPuzzle } from './rune_sum';
import './rune_sum.css';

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

function RuneSumBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const boardId = useId();
  const layout = useMemo(() => runeSumLayout(view.cages), [view.cages]);
  const [boards, setBoards] = useState(() => [
    Array.from({ length: 4 }, (_, row) =>
      layout
        .slice(4 * row, 4 * row + 4)
        .map((cage) => (cage.op === '=' ? cage.target : 0)),
    ),
  ]);
  const [focus, setFocus] = useState(() =>
    layout.findIndex((cage) => cage.op !== '='),
  );
  const cells = useRef([]);
  const grid = boards.at(-1);
  const { repeats, wrong, filled, matched, solved } = runeSumProgress(
    view.cages,
    grid,
  );
  const fixed = layout[focus].op === '=';
  const value = grid[focus >> 2][focus % 4];
  const canUndo = !locked && boards.length > 1;

  const focusCell = (index) => {
    setFocus(index);
    cells.current[index]?.focus();
  };
  const enter = (index, n) => {
    if (locked || layout[index].op === '=') return;
    focusCell(index);
    setBoards((prev) => {
      const current = prev.at(-1);
      if (current[index >> 2][index % 4] === n) return prev;
      const next = current.map((row) => [...row]);
      next[index >> 2][index % 4] = n;
      return [...prev, next];
    });
  };
  const rewind = (reset) => {
    if (!canUndo) return;
    focusCell(focus);
    setBoards((prev) =>
      reset || prev.length === 1 ? [prev[0]] : prev.slice(0, -1),
    );
  };
  const handleKey = (event, index) => {
    const key = event.key.toLowerCase();
    if (event.altKey || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && key !== 'z') return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dr, dc] = directions[key];
      const row = (index >> 2) + dr;
      const col = (index % 4) + dc;
      if (row >= 0 && row < 4 && col >= 0 && col < 4) focusCell(row * 4 + col);
    } else if (/^[0-4]$/.test(key) || key === 'delete' || key === 'backspace') {
      event.preventDefault();
      enter(index, Number(key) || 0);
    } else if (key === 'z' || key === 'r') {
      event.preventDefault();
      if (!event.repeat) rewind(key === 'r');
    }
  };

  return (
    <div className='cv-rune-sum-board'>
      <p>{t('games.wendao.runeSum.rules')}</p>
      <div
        className='cv-rune-sum-grid'
        role='group'
        aria-label={t('games.wendao.runeSum.board')}
      >
        {layout.map((cage, i) => {
          const row = i >> 2,
            col = i % 4;
          const digit = grid[row][col];
          const clue = cage.target + (cage.op === '-' ? '−' : cage.op);
          const conflict = Boolean((repeats | wrong) & (1 << i));
          return (
            <button
              key={i}
              id={`${boardId}-${i}`}
              type='button'
              className='cv-rune-sum-cell'
              data-cell={i}
              data-top={layout[i - 4] !== cage}
              data-bottom={layout[i + 4] !== cage}
              data-left={col === 0 || layout[i - 1] !== cage}
              data-right={col === 3 || layout[i + 1] !== cage}
              data-active={layout[focus] === cage}
              data-fixed={cage.op === '='}
              data-conflict={conflict}
              aria-pressed={focus === i}
              aria-invalid={conflict}
              aria-disabled={locked}
              aria-describedby={
                cage.cells
                  .filter((peer) => peer !== i)
                  .map((peer) => `${boardId}-${peer}`)
                  .join(' ') || undefined
              }
              aria-label={t('games.wendao.runeSum.cell', {
                row: row + 1,
                col: col + 1,
                clue,
                value: digit || t('games.wendao.runeSum.empty'),
              })}
              tabIndex={focus === i ? 0 : -1}
              ref={(node) => {
                cells.current[i] = node;
              }}
              onFocus={() => setFocus(i)}
              onClick={() => focusCell(i)}
              onKeyDown={(event) => handleKey(event, i)}
            >
              {cage.cells[0] === i && (
                <span className='cv-rune-sum-clue' aria-hidden='true'>
                  {clue}
                </span>
              )}
              {digit || ''}
              {conflict && <b aria-hidden='true'>!</b>}
            </button>
          );
        })}
      </div>
      <div className='cv-rune-sum-digits'>
        {[1, 2, 3, 4].map((n) => (
          <button
            key={n}
            type='button'
            disabled={locked || fixed}
            onClick={() => enter(focus, n)}
          >
            {n}
          </button>
        ))}
      </div>
      <strong
        role='status'
        className='cv-rune-sum-progress'
        data-conflict={!!(repeats || wrong)}
      >
        {solved
          ? t('games.wendao.runeSum.ready')
          : t('games.wendao.runeSum.progress', {
              filled,
              matched,
              total: view.cages.length,
            })}
        {!!repeats && <span>{t('games.wendao.runeSum.repeated')}</span>}
        {!!wrong && <span>{t('games.wendao.runeSum.wrong')}</span>}
        {fixed && !solved && <span>{t('games.wendao.runeSum.fixed')}</span>}
      </strong>
      <div className='cv-rune-sum-actions'>
        <button
          type='button'
          disabled={locked || fixed || !value}
          onClick={() => enter(focus, 0)}
        >
          <Eraser size={16} aria-hidden='true' />
          {t('games.wendao.runeSum.clear')}
        </button>
        <button type='button' disabled={!canUndo} onClick={() => rewind(false)}>
          <Undo2 size={16} aria-hidden='true' />
          {t('games.wendao.runeSum.undo')}
        </button>
        <button type='button' disabled={!canUndo} onClick={() => rewind(true)}>
          <RotateCcw size={16} aria-hidden='true' />
          {t('games.wendao.runeSum.reset')}
        </button>
      </div>
      <p className='cv-rune-sum-keys'>{t('games.wendao.runeSum.keys')}</p>
      <button
        type='button'
        className='cv-rune-sum-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved) submit(grid, event?.currentTarget);
        }}
      >
        {t('games.wendao.runeSum.submit')}
      </button>
    </div>
  );
}

function RuneSumSession(props) {
  const { t } = useTranslation();
  const { get, post } = props;
  const transport = useMemo(
    () =>
      dailyPuzzleTransport(
        get,
        post,
        runeSumPuzzle.result,
        runeSumPuzzle.snapshot,
      ),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    runeSumPuzzle,
    t('games.wendao.runeSum.retry'),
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
    if (root.contains(target) && !target.disabled) return;
    const next =
      root.querySelector('[data-recover]') ??
      root.querySelector('[data-cell][tabindex="0"]');
    // 换日时旧盘可能先卸载，等加载提示或新盘挂载后再接续焦点。
    if (!next) return;
    lastFocus.current = next;
    next.focus();
  }, [loading, expired, view, error, props.busy]);

  const report = view?.done ? view : view?.history;
  return (
    <div
      className='cv-rune-sum-session'
      ref={panel}
      aria-busy={loading && !expired}
      onFocusCapture={(event) => {
        lastFocus.current = event.target;
      }}
    >
      {expired ? (
        <p role='alert' tabIndex={-1} data-recover>
          {t('登录已过期，请重新登录')}
        </p>
      ) : (
        <>
          {view && !view.done && !view.full && (
            <RuneSumBoard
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
              className='cv-rune-sum-loading'
              tabIndex={-1}
              data-recover
            >
              {t('games.wendao.runeSum.loading')}
            </p>
          )}
          {view?.full && <p role='alert'>{t('games.wendao.runeSum.full')}</p>}
          {error && <p role='alert'>{error}</p>}
          {!loading && (error || view?.full) && (
            <button
              type='button'
              data-recover
              onClick={() => session.current?.()}
            >
              {t('games.wendao.runeSum.refresh')}
            </button>
          )}
          {report && (
            <strong
              role='status'
              className='cv-rune-sum-receipt'
              tabIndex={-1}
              data-recover={view.done ? true : undefined}
            >
              {t('games.wendao.runeSum.won', {
                day: report.day,
                exp: report.reward.exp,
              })}
            </strong>
          )}
          {view && <p>{t('games.wendao.runeSum.total', { n: view.solves })}</p>}
        </>
      )}
    </div>
  );
}

function RuneSumPanel(props) {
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
      className='cv-rune-sum'
      aria-label={t('games.wendao.runeSum.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='cv-rune-sum-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <Calculator size={26} aria-hidden='true' />
        <strong>{t('games.wendao.runeSum.title')}</strong>
        <span>{t('games.wendao.runeSum.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <RuneSumSession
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

const RuneSumCard = React.memo(function RuneSumCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return (
    <RuneSumPanel
      key={userId}
      {...props}
      userId={userId ?? undefined}
      get={props.get || defaultGet}
      post={props.post || defaultPost}
    />
  );
});

export default RuneSumCard;
