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

import React, { useId, useRef, useState } from 'react';
import { Grid2X2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDailySeal, useSealUserId, useSealPanel } from './useDailySeal';
import { fourPalaceConflicts, fourPalacePuzzle } from './four_palace';
import './four_palace.css';

const directions = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

function groupNumbers(flags) {
  return flags.flatMap((bad, i) => (bad ? [i + 1] : [])).join(', ');
}

function FourPalaceBoard({ view, locked, submit, showFeedback }) {
  const { t } = useTranslation();
  const { clues } = view;
  const [grid, setGrid] = useState(clues);
  const [selected, setSelected] = useState(() => clues.flat().indexOf(0));
  const buttons = useRef([]);
  const attempt = useRef(null);
  const { cells, conflicts } = fourPalaceConflicts(grid);
  const values = grid.flat();
  const count = values.filter(Boolean).length;
  const feedback = showFeedback && view.retryable && attempt.current === grid;
  const row = Math.floor(selected / 4);
  const col = selected % 4;
  const fixed = clues[row][col] !== 0;

  function write(pos, n) {
    const r = Math.floor(pos / 4);
    const c = pos % 4;
    if (locked || clues[r][c]) return;
    setGrid((prev) =>
      prev.map((line, i) =>
        i === r ? line.map((v, j) => (j === c ? n : v)) : line,
      ),
    );
  }

  function handleKey(event, pos) {
    if (locked || event.ctrlKey || event.altKey || event.metaKey) return;
    const { key } = event;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dr, dc] = directions[key];
      const r = Math.floor(pos / 4) + dr;
      const c = (pos % 4) + dc;
      if (r < 0 || c < 0 || r >= 4 || c >= 4) return;
      setSelected(r * 4 + c);
      buttons.current[r * 4 + c]?.focus();
    } else if (/^[1-4]$/.test(key) || key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      write(pos, key.length === 1 ? Number(key) : 0);
    }
  }

  return (
    <div className='jn-palace-board'>
      <p>{t('games.wendao.fourPalace.rules')}</p>
      <p className='jn-palace-help'>{t('games.wendao.fourPalace.keys')}</p>
      <div
        className='jn-palace-grid'
        role='group'
        aria-label={t('games.wendao.fourPalace.title')}
      >
        {values.map((value, pos) => {
          const r = Math.floor(pos / 4);
          const c = pos % 4;
          const given = clues[r][c] !== 0;
          const label = t('games.wendao.fourPalace.cell', {
            row: r + 1,
            col: c + 1,
            value: value || t('games.wendao.fourPalace.empty'),
          });
          return (
            <button
              type='button'
              key={pos}
              ref={(node) => {
                buttons.current[pos] = node;
              }}
              data-given={given}
              aria-label={
                given
                  ? t('games.wendao.fourPalace.fixed', { cell: label })
                  : label
              }
              aria-pressed={selected === pos}
              aria-invalid={cells.has(pos)}
              tabIndex={selected === pos ? 0 : -1}
              disabled={locked}
              onFocus={() => setSelected(pos)}
              onClick={() => setSelected(pos)}
              onKeyDown={(event) => handleKey(event, pos)}
            >
              {value || ''}
            </button>
          );
        })}
      </div>
      <div className='jn-palace-choices'>
        {[1, 2, 3, 4].map((n) => (
          <button
            type='button'
            key={n}
            disabled={locked || fixed}
            onClick={() => write(selected, n)}
          >
            {n}
          </button>
        ))}
        <button
          type='button'
          className='jn-palace-clear'
          disabled={locked || fixed || !values[selected]}
          onClick={() => write(selected, 0)}
        >
          {t('games.wendao.fourPalace.clear')}
        </button>
      </div>
      <div role='status' className='jn-palace-status'>
        <span>{t('games.wendao.fourPalace.count', { n: count })}</span>
        {cells.size > 0 && (
          <strong className='jn-palace-conflicts'>
            {[
              conflicts.rows.some(Boolean) &&
                t('games.wendao.fourPalace.rows', {
                  n: groupNumbers(conflicts.rows),
                }),
              conflicts.columns.some(Boolean) &&
                t('games.wendao.fourPalace.columns', {
                  n: groupNumbers(conflicts.columns),
                }),
              conflicts.boxes.some(Boolean) &&
                t('games.wendao.fourPalace.boxes', {
                  n: groupNumbers(conflicts.boxes),
                }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </strong>
        )}
        {feedback && <p>{t('games.wendao.fourPalace.again')}</p>}
      </div>
      <button
        type='button'
        className='jn-palace-submit'
        disabled={locked || count !== 16}
        onClick={() => {
          if (locked || count !== 16) return;
          attempt.current = grid;
          submit(grid);
        }}
      >
        {t('games.wendao.fourPalace.submit')}
      </button>
    </div>
  );
}

function FourPalaceSession(props) {
  const { t } = useTranslation();
  const { view, loading, error, expired, session, focusProps } = useDailySeal(
    props,
    fourPalacePuzzle,
    t('games.wendao.fourPalace.retry'),
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} {...focusProps}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  return (
    <div className='jn-palace-session' aria-busy={loading} {...focusProps}>
      {view && !view.done && !view.full && (
        <FourPalaceBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          showFeedback={!loading && !error}
          submit={(grid) => {
            if (props.confirmed.current === view) void session.current?.(grid);
          }}
        />
      )}
      {loading && (
        <p role='status' tabIndex={-1} data-recover>
          {t('games.wendao.fourPalace.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.fourPalace.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.fourPalace.refresh')}
        </button>
      )}
      {view?.done && (
        <strong
          role='status'
          tabIndex={-1}
          data-recover={(!loading && !error) || undefined}
          className='jn-palace-hit'
        >
          {t('games.wendao.fourPalace.won', {
            day: view.day,
            exp: view.reward.exp,
          })}
        </strong>
      )}
      {view?.history && (
        <p>{t('games.wendao.fourPalace.history', view.history.reward)}</p>
      )}
      {view && <p>{t('games.wendao.fourPalace.total', { n: view.solves })}</p>}
    </div>
  );
}

function FourPalacePanel({ userId, get, post, onRefresh, busy = false }) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps } = useSealPanel();
  return (
    <section
      ref={panel}
      className='jn-palace'
      aria-label={t('games.wendao.fourPalace.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='jn-palace-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <Grid2X2 size={22} aria-hidden='true' />
        <strong>{t('games.wendao.fourPalace.title')}</strong>
        <span>{t('games.wendao.fourPalace.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <FourPalaceSession
            {...{
              userId,
              get,
              post,
              onRefresh,
              busy,
              ...sessionProps,
            }}
          />
        )}
      </div>
    </section>
  );
}

const FourPalaceCard = React.memo(function FourPalaceCard(props) {
  const userId = useSealUserId();
  if (userId === null) return null;
  return <FourPalacePanel key={userId} {...props} userId={userId} />;
});

export default FourPalaceCard;
