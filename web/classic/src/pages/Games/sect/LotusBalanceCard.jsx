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
  Flower2,
  Lock,
  Moon,
  RotateCcw,
  Sun,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { gameContextUserId } from '../common/gameStorage';
import { useDailySeal } from '../wendao/journey/useDailySeal';
import { dailyPuzzleTransport } from '../wendao/world/qi_slide';
import { lotusBalanceProgress, lotusBalancePuzzle } from './lotus_balance';
import './lotus_balance.css';

async function defaultGet(url, t, config, active) {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
}

async function defaultPost(url, body, config, active) {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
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

function LotusBalanceBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const { initial } = view;
  const [boards, setBoards] = useState([initial]);
  const [focus, setFocus] = useState(() => initial.flat().indexOf(-1));
  const cells = useRef([]);
  const grid = boards.at(-1);
  const { filled, conflicts, excess, duplicate, solved } = lotusBalanceProgress(
    initial,
    grid,
  );
  const canUndo = !locked && boards.length > 1;
  const focusCell = (index) => {
    setFocus(index);
    cells.current[index]?.focus();
  };
  const edit = (index, value) => {
    const row = Math.floor(index / 4);
    const col = index % 4;
    if (locked || initial[row][col] !== -1) return;
    focusCell(index);
    setBoards((prev) => {
      const current = prev.at(-1);
      const old = current[row][col];
      const next = value ?? (old === 1 ? -1 : old + 1);
      if (next === old) return prev;
      const changed = current.slice();
      changed[row] = current[row].slice();
      changed[row][col] = next;
      return [...prev, changed];
    });
  };
  const rewind = (reset) => {
    if (!canUndo) return;
    focusCell(focus);
    setBoards((prev) => (reset ? [initial] : prev.slice(0, -1)));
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
      if (!event.repeat) edit(index);
    } else if (key === '0' || key === '1') {
      event.preventDefault();
      edit(index, Number(key));
    } else if (key === 'backspace' || key === 'delete') {
      event.preventDefault();
      edit(index, -1);
    } else if (key === 'z' || key === 'r') {
      event.preventDefault();
      rewind(key === 'r');
    }
  };

  return (
    <div className='sc-lotus-board'>
      <p>{t('games.wendao.lotusBalance.rules')}</p>
      <div
        className='sc-lotus-grid'
        role='group'
        aria-label={t('games.wendao.lotusBalance.board')}
      >
        {grid.flat().map((value, index) => {
          const row = Math.floor(index / 4);
          const col = index % 4;
          const fixed = initial[row][col] !== -1;
          const conflict = Boolean(conflicts & (1 << index));
          const state =
            value === -1
              ? t('games.wendao.lotusBalance.empty')
              : value === 0
                ? t('games.wendao.lotusBalance.yin')
                : t('games.wendao.lotusBalance.yang');
          const position = { row: row + 1, col: col + 1, state };
          return (
            <button
              type='button'
              key={index}
              ref={(node) => {
                cells.current[index] = node;
              }}
              className='sc-lotus-cell'
              data-cell={index}
              data-value={value}
              data-fixed={fixed}
              data-conflict={conflict}
              tabIndex={focus === index ? 0 : -1}
              aria-disabled={fixed || locked}
              aria-invalid={conflict}
              aria-label={
                fixed
                  ? t('games.wendao.lotusBalance.fixed', position)
                  : t('games.wendao.lotusBalance.cell', position)
              }
              onFocus={() => setFocus(index)}
              onKeyDown={(event) => handleKey(event, index)}
              onClick={() => edit(index)}
            >
              {fixed && (
                <Lock
                  className='sc-lotus-lock'
                  size={12}
                  strokeWidth={2.5}
                  aria-hidden='true'
                />
              )}
              {value === 0 && <Moon size={16} aria-hidden='true' />}
              {value === 1 && <Sun size={16} aria-hidden='true' />}
              {value === -1 ? '·' : value}
              {conflict && <b aria-hidden='true'>!</b>}
            </button>
          );
        })}
      </div>
      <strong
        role='status'
        className='sc-lotus-progress'
        data-conflict={!!conflicts}
      >
        {solved
          ? t('games.wendao.lotusBalance.ready')
          : t('games.wendao.lotusBalance.progress', { n: filled })}
        {excess && <span>{t('games.wendao.lotusBalance.excess')}</span>}
        {duplicate && <span>{t('games.wendao.lotusBalance.duplicate')}</span>}
      </strong>
      <p className='sc-lotus-keys'>{t('games.wendao.lotusBalance.keys')}</p>
      <div className='sc-lotus-actions'>
        <button type='button' disabled={!canUndo} onClick={() => rewind(false)}>
          <Undo2 size={16} aria-hidden='true' />
          {t('games.wendao.lotusBalance.undo')}
        </button>
        <button type='button' disabled={!canUndo} onClick={() => rewind(true)}>
          <RotateCcw size={16} aria-hidden='true' />
          {t('games.wendao.lotusBalance.reset')}
        </button>
      </div>
      <button
        type='button'
        className='sc-lotus-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved) submit(grid, event?.currentTarget);
        }}
      >
        {t('games.wendao.lotusBalance.submit')}
      </button>
    </div>
  );
}

function LotusBalanceSession(props) {
  const { t } = useTranslation();
  const { get, post } = props;
  const transport = useMemo(
    () => dailyPuzzleTransport(get, post, lotusBalancePuzzle.result),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    lotusBalancePuzzle,
    t('games.wendao.lotusBalance.retry'),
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
      className='sc-lotus-session'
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
            <LotusBalanceBoard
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
              className='sc-lotus-loading'
              tabIndex={-1}
              data-recover
            >
              {t('games.wendao.lotusBalance.loading')}
            </p>
          )}
          {view?.full && (
            <p role='alert'>{t('games.wendao.lotusBalance.full')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
          {!loading && (error || view?.full) && (
            <button
              type='button'
              data-recover
              onClick={() => session.current?.()}
            >
              {t('games.wendao.lotusBalance.refresh')}
            </button>
          )}
          {report && (
            <strong
              role='status'
              className='sc-lotus-receipt'
              tabIndex={-1}
              data-recover={view.done ? true : undefined}
            >
              {t('games.wendao.lotusBalance.won', {
                day: report.day,
                exp: report.reward.exp,
              })}
            </strong>
          )}
          {view && (
            <p>{t('games.wendao.lotusBalance.total', { n: view.solves })}</p>
          )}
        </>
      )}
    </div>
  );
}

function LotusBalancePanel(props) {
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
      className='sc-lotus'
      aria-label={t('games.wendao.lotusBalance.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='sc-lotus-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <Flower2 size={26} aria-hidden='true' />
        <strong>{t('games.wendao.lotusBalance.title')}</strong>
        <span>{t('games.wendao.lotusBalance.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <LotusBalanceSession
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

const LotusBalanceCard = React.memo(function LotusBalanceCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return (
    <LotusBalancePanel
      key={userId}
      {...props}
      userId={userId ?? undefined}
      get={props.get || defaultGet}
      post={props.post || defaultPost}
    />
  );
});

export default LotusBalanceCard;
