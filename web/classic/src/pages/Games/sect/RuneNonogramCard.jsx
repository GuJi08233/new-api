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
import { Check, ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { gameContextUserId } from '../common/gameStorage';
import { dailyPuzzleTransport } from '../wendao/world/qi_slide';
import { useDailySeal } from '../wendao/journey/useDailySeal';
import { runeNonogramProgress, runeNonogramPuzzle } from './rune_nonogram';
import './rune_nonogram.css';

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

function RuneSymbol() {
  return (
    <svg width='24' height='24' viewBox='0 0 24 24' aria-hidden='true'>
      <path
        fill='currentColor'
        fillRule='evenodd'
        d='M12 0 22 12 12 24 2 12ZM12 5 6 12l6 7 6-7Z'
      />
      <path
        fill='currentColor'
        d='m12 8 3 4-3 4-3-4Z M2 2h4v2H4v2H2Zm20 20h-4v-2h2v-2h2Z'
      />
    </svg>
  );
}

function Clue({ runs, complete, column }) {
  return (
    <span
      className='sc-rune-clue'
      data-column={column}
      data-complete={complete}
      aria-hidden='true'
    >
      {runs.map((n, i) => (
        <span key={i}>{n}</span>
      ))}
      {complete && <Check size={13} strokeWidth={3} />}
    </span>
  );
}

function RuneNonogramBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [boards, setBoards] = useState([0]);
  const [focus, setFocus] = useState(0);
  const cells = useRef([]);
  const mask = boards.at(-1);
  const grid = view.rowClues.map((_, r) =>
    view.colClues.map((_, c) => (mask >> (r * 4 + c)) & 1),
  );
  const { rows, cols, count, solved } = runeNonogramProgress(view, grid);
  const canUndo = !locked && boards.length > 1;
  const describeClue = (runs, complete) => {
    const clue = runs.join(' · ');
    return complete ? t('games.wendao.runeNonogram.matched', { clue }) : clue;
  };
  const rowLabels = view.rowClues.map((runs, r) => describeClue(runs, rows[r]));
  const colLabels = view.colClues.map((runs, c) => describeClue(runs, cols[c]));

  const focusCell = (index) => {
    setFocus(index);
    cells.current[index]?.focus();
  };
  const toggle = (index) => {
    if (locked) return;
    focusCell(index);
    setBoards((prev) => [...prev, prev.at(-1) ^ (1 << index)]);
  };
  const rewind = (reset) => {
    if (!canUndo) return;
    focusCell(focus);
    setBoards((prev) => (reset ? [0] : prev.slice(0, -1)));
  };
  const handleKey = (event, r, c) => {
    const key = event.key.toLowerCase();
    if (event.altKey || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && key !== 'z') return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dr, dc] = directions[key];
      const row = r + dr;
      const col = c + dc;
      if (row >= 0 && row < 4 && col >= 0 && col < 4) focusCell(row * 4 + col);
      return;
    }
    if (key === ' ' || key === 'enter') {
      event.preventDefault();
      if (!event.repeat) toggle(r * 4 + c);
    } else if (key === 'z' || key === 'backspace' || key === 'r') {
      event.preventDefault();
      rewind(key === 'r');
    }
  };

  return (
    <div className='sc-rune-board'>
      <p>{t('games.wendao.runeNonogram.rules')}</p>
      <div
        className='sc-rune-grid'
        role='group'
        aria-label={t('games.wendao.runeNonogram.board')}
      >
        <span className='sc-rune-count' aria-hidden='true'>
          {count}/8
        </span>
        {view.colClues.map((clue, c) => (
          <Clue key={c} runs={clue} complete={cols[c]} column />
        ))}
        {grid.map((row, r) => (
          <React.Fragment key={r}>
            <Clue runs={view.rowClues[r]} complete={rows[r]} />
            {row.map((value, c) => {
              const index = r * 4 + c;
              return (
                <button
                  key={index}
                  ref={(node) => {
                    cells.current[index] = node;
                  }}
                  type='button'
                  className='sc-rune-cell'
                  data-cell={index}
                  aria-pressed={value === 1}
                  aria-disabled={locked}
                  aria-label={t('games.wendao.runeNonogram.cell', {
                    row: r + 1,
                    rowClue: rowLabels[r],
                    col: c + 1,
                    colClue: colLabels[c],
                  })}
                  tabIndex={focus === index ? 0 : -1}
                  onFocus={() => setFocus(index)}
                  onClick={() => toggle(index)}
                  onKeyDown={(event) => handleKey(event, r, c)}
                >
                  {value ? <RuneSymbol /> : <span aria-hidden='true'>·</span>}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <strong role='status' className='sc-rune-progress'>
        {solved
          ? t('games.wendao.runeNonogram.ready')
          : t('games.wendao.runeNonogram.progress', { n: count })}
      </strong>
      <p className='sc-rune-keys'>{t('games.wendao.runeNonogram.keys')}</p>
      <div className='sc-rune-actions'>
        <button type='button' disabled={!canUndo} onClick={() => rewind(false)}>
          <Undo2 size={16} aria-hidden='true' />
          {t('games.wendao.runeNonogram.undo')}
        </button>
        <button type='button' disabled={!canUndo} onClick={() => rewind(true)}>
          <RotateCcw size={16} aria-hidden='true' />
          {t('games.wendao.runeNonogram.reset')}
        </button>
      </div>
      <button
        type='button'
        className='sc-rune-submit'
        disabled={locked || !solved}
        onClick={(event) => {
          if (!locked && solved) submit(grid, event?.currentTarget);
        }}
      >
        {t('games.wendao.runeNonogram.submit')}
      </button>
    </div>
  );
}

function RuneNonogramSession(props) {
  const { t } = useTranslation();
  const { get, post } = props;
  const transport = useMemo(
    () => dailyPuzzleTransport(get, post, runeNonogramPuzzle.result),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    runeNonogramPuzzle,
    t('games.wendao.runeNonogram.retry'),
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
    // 换日时会先显示昨日战报，等加载提示挂载后再接续焦点。
    if (!loading && !error && view === props.confirmed.current?.history) return;
    const next =
      root.querySelector('[data-recover]') ??
      root.querySelector('[data-cell][tabindex="0"]');
    if (!next) return;
    lastFocus.current = next;
    next.focus();
  }, [loading, expired, view, error, props.busy, props.confirmed]);

  const report = view?.done ? view : view?.history;
  return (
    <div
      className='sc-rune-session'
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
            <RuneNonogramBoard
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
              className='sc-rune-loading'
              tabIndex={-1}
              data-recover
            >
              {t('games.wendao.runeNonogram.loading')}
            </p>
          )}
          {view?.full && (
            <p role='alert'>{t('games.wendao.runeNonogram.full')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
          {!loading && (error || view?.full) && (
            <button
              type='button'
              data-recover
              onClick={() => session.current?.()}
            >
              {t('games.wendao.runeNonogram.refresh')}
            </button>
          )}
          {report && (
            <strong
              role='status'
              className='sc-rune-receipt'
              tabIndex={-1}
              data-recover={view.done ? true : undefined}
            >
              {t('games.wendao.runeNonogram.won', {
                day: report.day,
                exp: report.reward.exp,
              })}
            </strong>
          )}
          {view && (
            <p>{t('games.wendao.runeNonogram.total', { n: view.solves })}</p>
          )}
        </>
      )}
    </div>
  );
}

function RuneNonogramPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  return (
    <section
      className='sc-rune'
      aria-label={t('games.wendao.runeNonogram.title')}
    >
      <button
        type='button'
        className='sc-rune-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <RuneSymbol />
        <strong>{t('games.wendao.runeNonogram.title')}</strong>
        <span>{t('games.wendao.runeNonogram.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <RuneNonogramSession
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

const RuneNonogramCard = React.memo(function RuneNonogramCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return (
    <RuneNonogramPanel
      key={userId}
      {...props}
      userId={userId ?? undefined}
      get={props.get || defaultGet}
      post={props.post || defaultPost}
    />
  );
});

export default RuneNonogramCard;
