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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './talisman_seal.css';

const cells = [0, 1, 2, 3, 4, 5, 6, 7, 8];
// 每个格子的位掩码包含自身与十字邻格，位 0 对应左上角。
const cross = [11, 23, 38, 89, 186, 308, 200, 464, 416];
const payouts = {
  supreme: [68, 34, 9],
  fine: [40, 20, 5],
  plain: [20, 10, 2],
};
const replay = (mask, moves) => moves.reduce((m, i) => m ^ cross[i], mask);
const validMoves = (moves) =>
  Array.isArray(moves) &&
  moves.length > 0 &&
  moves.length <= 9 &&
  moves.every((i) => cells.includes(i));

function validBoard(view) {
  if (!view || typeof view.day !== 'string') return false;
  const {
    day,
    initial_mask,
    par,
    solves,
    milestones,
    done,
    moves,
    grade,
    reference_moves,
    reward,
  } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    !Number.isInteger(initial_mask) ||
    initial_mask < 0 ||
    initial_mask >= 511 ||
    ![3, 4].includes(par) ||
    view.solution !== undefined ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 4 ||
    !milestones.every(
      (m, i) => m?.at === [1, 3, 7, 15][i] && m.lit === solves >= m.at,
    )
  )
    return false;
  if (done === false) {
    return (
      moves === undefined &&
      grade === undefined &&
      reward === undefined &&
      reference_moves === undefined
    );
  }
  if (
    done !== true ||
    !validMoves(moves) ||
    !validMoves(reference_moves) ||
    new Set(reference_moves).size !== par ||
    reference_moves.length !== par ||
    replay(initial_mask, reference_moves) !== 511 ||
    !reward
  )
    return false;
  const solved = replay(initial_mask, moves) === 511;
  const expected = !solved ? 'plain' : moves.length <= par ? 'supreme' : 'fine';
  const amounts = [reward.stone, reward.herb, reward.essence];
  const limits = payouts[expected];
  return (
    grade === expected &&
    (grade !== 'supreme' || solves > 0) &&
    amounts.every((n, i) => Number.isInteger(n) && n >= 0 && n <= limits[i]) &&
    amounts.some((n) => n > 0) &&
    (reward.capped === undefined ? false : reward.capped) ===
      amounts.some((n, i) => n < limits[i])
  );
}

function utcDay(ms) {
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

function followsBoard(next, previous, earliest) {
  if (!validBoard(next) || next.day < earliest) return false;
  if (!previous) return true;
  if (next.day < previous.day || next.solves < previous.solves) return false;
  if (next.day > previous.day) return true;
  if (next.initial_mask !== previous.initial_mask || next.par !== previous.par)
    return false;
  if (previous.done) {
    return (
      next.done &&
      next.moves.join() === previous.moves.join() &&
      next.solves === previous.solves &&
      next.reference_moves.join() === previous.reference_moves.join() &&
      ['stone', 'herb', 'essence'].every(
        (key) => next.reward[key] === previous.reward[key],
      )
    );
  }
  return next.solves === previous.solves + Number(next.grade === 'supreme');
}

function SealGlyph({ cell }) {
  return (
    <svg
      viewBox='0 0 40 48'
      aria-hidden='true'
      fill='none'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d='M20 2 36 11V36L20 46 4 36V11Z' strokeOpacity='.5' />
      <path
        d='M9 15 20 8 31 15M12 23 28 17 22 25 31 24 15 35M9 28 20 24M20 11V37L15 33'
        strokeWidth='2.3'
      />
      <path d='M11 17 14 18M26 14 29 12M25 35 29 32' strokeWidth='1.5' />
      <circle cx='20' cy='40' r='1.3' fill='currentColor' />
      <path
        d={`M${9 + (cell % 3) * 4} 12v6M${23 + Math.floor(cell / 3) * 4} 30v6`}
        strokeWidth='2'
      />
    </svg>
  );
}

// 以日期和初盘为 key，断线重读同一盘保留试演，跨日自然清空。
function SealBoard({ view, locked, inBattle, onSubmit }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [step, setStep] = useState(null);
  const { done, initial_mask, par, reference_moves: reference, reward } = view;
  const moves = done ? view.moves : draft;
  const showing = step !== null ? reference.slice(0, step) : moves;
  const mask = replay(initial_mask, showing);
  const lit = cells.filter((i) => mask & (1 << i)).length;
  const edit = (next) => {
    setConfirming(false);
    setDraft(next);
  };
  const gridLabel = t('games.wendao.talismanSeal.grid');
  return (
    <>
      <div className='wd-seal-stats' role='status'>
        <strong>{t('games.wendao.talismanSeal.lit', { n: lit })}</strong>
        <span>
          {t('games.wendao.talismanSeal.steps', { n: showing.length })}
        </span>
        <span>{t('games.wendao.talismanSeal.par', { n: par })}</span>
      </div>
      <div className='wd-seal-play'>
        <div className='wd-seal-grid' role='group' aria-label={gridLabel}>
          {cells.map((cell) => {
            const order = done ? reference.indexOf(cell) + 1 : 0;
            const label = t('games.wendao.talismanSeal.cell', { cell });
            return (
              <button
                key={cell}
                type='button'
                data-cell={cell}
                aria-pressed={Boolean(mask & (1 << cell))}
                aria-label={
                  order
                    ? label +
                      ' · ' +
                      t('games.wendao.talismanSeal.order', { n: order })
                    : label
                }
                disabled={done || locked || moves.length === 9}
                className={order ? 'is-reference' : ''}
                onClick={() => edit([...draft, cell])}
              >
                <small aria-hidden='true'>{cell}</small>
                <SealGlyph cell={cell} />
                {order > 0 && <b aria-hidden='true'>{order}</b>}
              </button>
            );
          })}
        </div>
        <div className='wd-seal-notes'>
          {!done && <p>{t('games.wendao.talismanSeal.rule')}</p>}
          {moves.length > 0 && (
            <p className='wd-seal-sequence'>
              {t('games.wendao.talismanSeal.moves', {
                moves: moves.join(' → '),
              })}
            </p>
          )}
          {done ? (
            <div className='wd-seal-report' role='status'>
              <strong>
                {t(`games.wendao.talismanSeal.grade.${view.grade}`)}
              </strong>
              <p>
                {t('games.wendao.talismanSeal.reward', {
                  stone: reward.stone,
                  herb: reward.herb,
                  essence: reward.essence,
                })}
              </p>
              {reward.capped && <p>{t('games.wendao.talismanSeal.capped')}</p>}
              <p>
                {t('games.wendao.talismanSeal.reference', {
                  moves: reference.join(' → '),
                })}
              </p>
              <button
                type='button'
                onClick={() =>
                  setStep(step === par ? null : step === null ? 0 : step + 1)
                }
              >
                {step === null
                  ? t('games.wendao.talismanSeal.review')
                  : step === par
                    ? t('games.wendao.talismanSeal.back')
                    : t('games.wendao.talismanSeal.next', {
                        cell: reference[step],
                      })}
              </button>
            </div>
          ) : (
            <>
              <div className='wd-seal-actions'>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => edit(draft.slice(0, -1))}
                >
                  <Undo2 size={16} aria-hidden='true' />
                  {t('games.wendao.talismanSeal.undo')}
                </button>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => edit([])}
                >
                  <RotateCcw size={16} aria-hidden='true' />
                  {t('games.wendao.talismanSeal.reset')}
                </button>
              </div>
              {inBattle && (
                <p role='status'>{t('games.wendao.talismanSeal.battle')}</p>
              )}
              {confirming && (
                <p role='status'>
                  {lit === 9
                    ? t('games.wendao.talismanSeal.final')
                    : t('games.wendao.talismanSeal.partial')}
                </p>
              )}
              <div className='wd-seal-actions'>
                {confirming && (
                  <button
                    type='button'
                    disabled={locked}
                    onClick={() => setConfirming(false)}
                  >
                    {t('games.wendao.talismanSeal.cancel')}
                  </button>
                )}
                <button
                  type='button'
                  className='wd-seal-submit'
                  disabled={locked || !moves.length || inBattle}
                  onClick={() => {
                    if (!confirming) return setConfirming(true);
                    setConfirming(false);
                    return onSubmit(moves);
                  }}
                >
                  {confirming
                    ? t('games.wendao.talismanSeal.confirm')
                    : t('games.wendao.talismanSeal.submit')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <div className='wd-seal-marks'>
        <span>
          {t('games.wendao.talismanSeal.progress', { n: view.solves })}
        </span>
        {view.milestones.map(({ at, lit }) => {
          const label = lit
            ? t('games.wendao.talismanSeal.unlocked', { n: at })
            : t('games.wendao.talismanSeal.locked', { n: at });
          return (
            <b
              key={at}
              role='img'
              aria-label={label}
              title={label}
              className={lit ? 'is-lit' : ''}
            >
              {at}
            </b>
          );
        })}
      </div>
    </>
  );
}

const TalismanSealCard = React.memo(function TalismanSealCard({
  load,
  settle,
  busy = false,
  inBattle = false,
  serverDay = '',
  onUpdate,
  onRecover,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);
  const earliest = useRef(serverDay);
  const aligned = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
      active.current = null;
    };
  }, []);

  // 后台页的换日定时器可能晚于网络回调。只在本机日期与读盘日期对齐后使用本机时钟。
  const advanceDay = useCallback(
    (day = '') => {
      if (day > earliest.current) earliest.current = day;
      if (aligned.current) {
        const local = utcDay(Date.now());
        if (local > earliest.current) earliest.current = local;
      }
      if (!view || view.day >= earliest.current) return false;
      setView(null);
      return true;
    },
    [view],
  );

  // 同一时间只允许一个操作。取消信号只交给 GET，已发出的 POST 由服务端完成。
  const request = useCallback(
    async (moves) => {
      if (
        !mounted.current ||
        active.current ||
        (moves && (busy || inBattle || view?.done))
      )
        return;
      const controller = new AbortController();
      const { signal } = controller;
      active.current = controller;
      setPending(true);
      setError('');
      try {
        let message = '';
        if (moves) {
          const body = {
            expected_day: view.day,
            request_id: `seal:${view.day}:${moves.join('')}`,
            moves,
          };
          let reply;
          try {
            reply = await settle(body, t);
          } catch {
            // 提交可能已入账，继续通过只读接口核对。
          }
          if (signal.aborted) return;
          const data = reply?.data;
          const result = data?.talisman_seal_result;
          const live = data?.talisman_seal;
          const replyDay = utcDay(data?.hero?.now * 1000);
          advanceDay(replyDay);
          // 即使当前盘的其他字段损坏，回拉也不能接受早于已知日期的缓存。
          if (
            typeof live?.day === 'string' &&
            utcDay(Date.parse(live.day)) === live.day
          ) {
            advanceDay(live.day);
          }
          // 跨日重放中原战报只用于核对收据。当前盘缺失或损坏时也不能退回昨日战报。
          if (
            live !== undefined &&
            followsBoard(live, view, earliest.current) &&
            live.day > view.day
          ) {
            earliest.current = live.day;
            aligned.current = live.day === utcDay(Date.now());
            setView(live);
            await onRecover?.();
            return;
          }
          if (
            live === undefined &&
            (!data?.replayed || replyDay === view.day) &&
            followsBoard(result, view, earliest.current) &&
            result.done &&
            result.day === view.day &&
            result.moves.join() === moves.join()
          ) {
            setView(result);
            onUpdate?.(data);
            return;
          }
          if (reply?.auth || reply?.limited) {
            setError(reply.error);
            return;
          }
          if (!reply?.network) message = reply?.error;
        }
        const readDay = utcDay(Date.now());
        const reply = await load(t, { signal });
        if (signal.aborted) return;
        const fresh = reply?.data;
        if (fresh?.day === readDay) aligned.current = true;
        advanceDay();
        if (!followsBoard(fresh, view, earliest.current)) {
          setError(
            message ||
              (!reply?.network && reply?.error) ||
              t('games.wendao.talismanSeal.failed'),
          );
          return;
        }
        earliest.current = fresh.day;
        aligned.current = fresh.day === utcDay(Date.now());
        setView(fresh);
        if (
          view &&
          !view.done &&
          (fresh.done || (moves && fresh.day !== view.day))
        ) {
          await onRecover?.();
        } else if (moves && !fresh.done && fresh.day === view.day) {
          setError(message || t('games.wendao.talismanSeal.failed'));
        }
      } catch {
        if (!signal.aborted) setError(t('games.wendao.talismanSeal.failed'));
      } finally {
        if (active.current === controller) {
          active.current = null;
          setPending(false);
        }
      }
    },
    [advanceDay, busy, inBattle, load, onRecover, onUpdate, settle, t, view],
  );

  useLayoutEffect(() => {
    if (advanceDay(serverDay) && open && !active.current) request();
  }, [advanceDay, open, request, serverDay]);

  // 折叠时也丢弃过期战报，避免再次展开时闪现昨日答案。
  useLayoutEffect(() => {
    const refresh = () => request();
    const target = globalThis.window;
    if (open) target?.addEventListener?.('online', refresh);
    let timer;
    const now = Date.now();
    if (view?.day === utcDay(now)) {
      timer = setTimeout(
        () => {
          if (advanceDay(utcDay(Date.now())) && open) refresh();
        },
        Date.parse(view.day) + 86400000 - now,
      );
    }
    return () => {
      if (open) target?.removeEventListener?.('online', refresh);
      clearTimeout(timer);
    };
  }, [advanceDay, open, request, view]);

  const title = t('games.wendao.talismanSeal.title');
  return (
    <section className='wd-seal' aria-label={title} aria-busy={pending}>
      <button
        type='button'
        className='wd-seal-toggle'
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) return request();
        }}
      >
        <span aria-hidden='true'>🏮</span>
        <span>
          <strong>{title}</strong>
          <small>{t('games.wendao.talismanSeal.daily')}</small>
        </span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div hidden={!open} className='wd-seal-body'>
        {view && (
          <SealBoard
            key={view.day + ':' + view.initial_mask}
            view={view}
            locked={pending || busy}
            inBattle={inBattle}
            onSubmit={request}
          />
        )}
        {pending && (
          <p role='status'>{t('games.wendao.talismanSeal.checking')}</p>
        )}
        {error && <p role='alert'>{error}</p>}
        <div className='wd-seal-footer'>
          <span>{view?.day}</span>
          <button type='button' disabled={pending} onClick={() => request()}>
            {t('games.wendao.talismanSeal.refresh')}
          </button>
        </div>
      </div>
    </section>
  );
});

export default TalismanSealCard;
