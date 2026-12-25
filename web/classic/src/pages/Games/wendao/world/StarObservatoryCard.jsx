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

import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Eclipse, MoonStar, Orbit, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WendaoClockContext } from '../context';
import './star_observatory.css';

const cells = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const seals = [MoonStar, Eclipse, Orbit, Sun];
const rowOf = (cell) => Math.floor(cell / 3);
const colOf = (cell) => cell % 3;

function validCounts(counts) {
  return (
    Array.isArray(counts) &&
    counts.length === 3 &&
    counts.every((n) => Number.isInteger(n) && n >= 0 && n <= 2) &&
    counts[0] + counts[1] + counts[2] === 3
  );
}

function validBoard(view) {
  if (!view || typeof view.day !== 'string') return false;
  const {
    day,
    row_counts,
    col_counts,
    attempts,
    hits,
    done,
    solves,
    milestones,
    full,
    stars,
    reward,
  } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    !validCounts(row_counts) ||
    !validCounts(col_counts) ||
    (!row_counts.every((n) => n === 1) && !col_counts.every((n) => n === 1)) ||
    !Array.isArray(attempts) ||
    attempts.length > 4 ||
    ![0, 1, 2, 3].includes(hits) ||
    !Number.isInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 4 ||
    !milestones.every(
      (m, i) => m?.at === [1, 3, 7, 15][i] && m.lit === solves >= m.at,
    ) ||
    (full !== undefined && typeof full !== 'boolean') ||
    done !== (hits === 3 || attempts.length === 4)
  )
    return false;

  // 开局和中途只读公开线索。终局还要核对三颗星、每一步反馈和实收。
  if (done) {
    const stone = [20, 32, 48, 68][hits];
    const exp = [10, 20, 30, 50][hits];
    if (
      full ||
      !Array.isArray(stars) ||
      stars.length !== 3 ||
      new Set(stars).size !== 3 ||
      !stars.every((cell) => cells.includes(cell)) ||
      !row_counts.every(
        (n, i) => stars.filter((cell) => rowOf(cell) === i).length === n,
      ) ||
      !col_counts.every(
        (n, i) => stars.filter((cell) => colOf(cell) === i).length === n,
      ) ||
      !Number.isInteger(reward?.stone) ||
      reward.stone < 1 ||
      reward.stone > stone ||
      !Number.isFinite(reward.exp) ||
      reward.exp < 0 ||
      reward.exp > exp ||
      (reward.capped !== undefined && typeof reward.capped !== 'boolean') ||
      Boolean(reward.capped) !== (reward.stone < stone || reward.exp < exp)
    )
      return false;
  }
  const rows = [...row_counts];
  const cols = [...col_counts];
  const seen = new Set();
  let found = 0;
  for (const a of attempts) {
    if (
      !cells.includes(a?.cell) ||
      seen.has(a.cell) ||
      found === 3 ||
      typeof a.hit !== 'boolean' ||
      (done && a.hit !== stars.includes(a.cell))
    )
      return false;
    const row = rowOf(a.cell);
    const col = colOf(a.cell);
    if (a.hit) {
      if (
        rows[row] === 0 ||
        cols[col] === 0 ||
        a.nearest_dist != null ||
        a.line_hint !== 0
      )
        return false;
      rows[row]--;
      cols[col]--;
      found++;
    } else {
      if (
        ![1, 2, 3, 4].includes(a.nearest_dist) ||
        a.line_hint !== rows[row] + cols[col] ||
        a.line_hint > 3 - found ||
        (a.line_hint === 0 && a.nearest_dist === 1) ||
        (a.line_hint > 0 && a.nearest_dist > 2)
      )
        return false;
      if (done) {
        const distances = stars
          .filter((s) => !seen.has(s))
          .map((s) => Math.abs(rowOf(s) - row) + Math.abs(colOf(s) - col));
        if (a.nearest_dist !== Math.min(...distances)) return false;
      }
    }
    seen.add(a.cell);
  }
  return hits === found && (hits !== 3 || solves > 0);
}

function PoleStar() {
  return (
    <svg
      viewBox='0 0 48 48'
      width='36'
      height='36'
      fill='none'
      stroke='currentColor'
      aria-hidden='true'
    >
      <circle cx='24' cy='24' r='18' strokeOpacity='.58' />
      <circle cx='24' cy='24' r='21' strokeDasharray='1 4.5' />
      <path
        d='M9 9 24 19 39 9 29 24 39 39 24 29 9 39 19 24Z'
        strokeOpacity='.75'
      />
      <path
        d='M24 1 29 19 47 24 29 29 24 47 19 29 1 24 19 19Z'
        fill='currentColor'
      />
      <path d='M24 13 27 24 24 35 21 24Z' fill='#172244' stroke='none' />
    </svg>
  );
}

async function refreshObservatory(onRefresh) {
  try {
    await onRefresh?.({ summary: true });
  } catch {
    // 刷新也断网时保留原盘，下一次感应仍可同号重试。
  }
}

function StarChart({ open, view, act, busy, onRefresh }) {
  const { t } = useTranslation();
  const clock = useContext(WendaoClockContext);
  const { day, row_counts, col_counts, attempts, done, full, reward } = view;
  const pending = useRef(false);
  const [probing, setProbing] = useState(null);
  // 折叠保留在途锁，换日或卸载则作废旧请求的回调。
  useLayoutEffect(
    () => () => {
      pending.current = false;
    },
    [],
  );
  if (!open) return null;
  const locked = Boolean(done || full || busy || !act || probing !== null);
  const explored = new Map(attempts.map((a) => [a.cell, a]));
  const position = (cell) =>
    t('wendao.starObservatory.cell', {
      row: rowOf(cell) + 1,
      col: colOf(cell) + 1,
    });
  const clue = (a) =>
    a.hit
      ? t('wendao.starObservatory.hit')
      : t('wendao.starObservatory.clue', {
          dist: a.nearest_dist,
          line: a.line_hint,
        });

  const observe = async (cell) => {
    if (locked || pending.current || explored.has(cell)) return;
    pending.current = true;
    setProbing(cell);
    try {
      // 仅在交互时读取共享时钟。跨 UTC 零点但摘要还未到达时不提交旧盘。
      if (clock?.getSnapshot() >= Date.parse(day) / 1000 + 86400) {
        await refreshObservatory(onRefresh);
        return;
      }
      // 一格一天只探一次，断网、腾仓或刷新后重试沿用同一张收据。
      await act('star_observatory', {
        cell,
        expected_day: day,
        request_id: `stars:${day}:${cell}`,
      });
    } catch {
      if (pending.current) await refreshObservatory(onRefresh);
    } finally {
      if (pending.current) {
        pending.current = false;
        setProbing(null);
      }
    }
  };

  return (
    <div className='wd-observatory-body'>
      <div
        className='wd-observatory-chart'
        role='group'
        aria-label={t('wendao.starObservatory.grid')}
        aria-busy={probing !== null}
      >
        <span aria-hidden='true'>✧</span>
        {col_counts.map((n, i) => (
          <span
            className='wd-observatory-count'
            role='img'
            aria-label={t('wendao.starObservatory.column', { index: i + 1, n })}
            key={i}
          >
            {n}
          </span>
        ))}
        {row_counts.map((n, row) => (
          <React.Fragment key={row}>
            <span
              className='wd-observatory-count'
              role='img'
              aria-label={t('wendao.starObservatory.row', {
                index: row + 1,
                n,
              })}
            >
              {n}
            </span>
            {[0, 1, 2].map((col) => {
              const cell = row * 3 + col;
              const a = explored.get(cell);
              let kind, hint;
              if (a) {
                kind = a.hit ? 'hit' : 'miss';
                hint = clue(a);
              } else if (!done) {
                kind = 'unknown';
                hint = t('wendao.starObservatory.probe');
              } else if (view.stars.includes(cell)) {
                kind = 'revealed';
                hint = t('wendao.starObservatory.revealed');
              } else {
                kind = 'empty';
                hint = t('wendao.starObservatory.empty');
              }
              return (
                <button
                  type='button'
                  key={cell}
                  data-cell={cell}
                  data-kind={kind}
                  aria-label={`${position(cell)} · ${hint}`}
                  disabled={locked || Boolean(a)}
                  onClick={() => observe(cell)}
                >
                  {kind === 'hit' || kind === 'revealed' ? (
                    <PoleStar />
                  ) : a ? (
                    <span className='wd-observatory-signal' aria-hidden='true'>
                      <b>◇ {a.nearest_dist}</b>
                      <small>＋ {a.line_hint}</small>
                    </span>
                  ) : (
                    <span aria-hidden='true'>
                      {probing === cell ? '…' : '✧'}
                    </span>
                  )}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div className='wd-observatory-notes'>
        <strong className='wd-observatory-score'>
          {t('wendao.starObservatory.hits', { n: view.hits })}
        </strong>
        {done ? (
          <div className='wd-observatory-report' role='status'>
            <strong>{t(`wendao.starObservatory.tier.${view.hits}`)}</strong>
            <p>
              {t('wendao.starObservatory.reward', {
                stone: reward.stone,
                exp: Number(reward.exp.toFixed(2)),
              })}
            </p>
            {reward.capped && (
              <small>{t('wendao.starObservatory.capped')}</small>
            )}
            {view.hits < 3 && <p>{t('wendao.starObservatory.revealHint')}</p>}
          </div>
        ) : (
          <p>{t('wendao.starObservatory.rule')}</p>
        )}
        <p className='wd-observatory-key'>{t('wendao.starObservatory.hint')}</p>
        {full && <p role='status'>{t('wendao.starObservatory.full')}</p>}
        {probing !== null && (
          <p role='status'>{t('wendao.starObservatory.scanning')}</p>
        )}
        <ol aria-live='polite' aria-label={t('wendao.starObservatory.history')}>
          {attempts.map((a) => (
            <li key={a.cell}>
              <span>{position(a.cell)}</span>
              <b className={a.hit ? 'is-gold' : ''}>{clue(a)}</b>
            </li>
          ))}
        </ol>
        {(full || done) && onRefresh && (
          <button
            type='button'
            className='wd-observatory-refresh'
            disabled={busy}
            onClick={() => refreshObservatory(onRefresh)}
          >
            {t('wendao.starObservatory.refresh')}
          </button>
        )}
      </div>
    </div>
  );
}

const StarObservatoryCard = React.memo(function StarObservatoryCard({
  view,
  act,
  busy = false,
  onRefresh,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!validBoard(view)) return null;
  const { done, day, attempts, milestones, solves } = view;
  const title = t('wendao.starObservatory.title');
  return (
    <section className='wd-observatory' aria-label={title}>
      <button
        type='button'
        className='wd-observatory-toggle'
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <PoleStar />
        <span className='wd-observatory-title'>
          <strong>{title}</strong>
          <span>
            {done
              ? t(`wendao.starObservatory.tier.${view.hits}`)
              : t('wendao.starObservatory.daily')}
          </span>
        </span>
        <span
          className='wd-observatory-progress'
          role='img'
          aria-label={t('wendao.starObservatory.used', { n: attempts.length })}
        >
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={i < attempts.length ? 'is-lit' : ''} />
          ))}
        </span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <StarChart
        key={day}
        open={open}
        view={view}
        act={act}
        busy={busy}
        onRefresh={onRefresh}
      />
      {open && (
        <div className='wd-observatory-seals'>
          <span>{t('wendao.starObservatory.progress', { n: solves })}</span>
          {milestones.map(({ at, lit }, i) => {
            const Seal = seals[i];
            const label = lit
              ? t('wendao.starObservatory.lit', { n: at })
              : t('wendao.starObservatory.locked', { n: at });
            return (
              <span
                role='img'
                aria-label={label}
                title={label}
                key={at}
                className={lit ? 'is-lit' : ''}
              >
                <Seal size={16} aria-hidden='true' />
                {at}
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
});

export default StarObservatoryCard;
