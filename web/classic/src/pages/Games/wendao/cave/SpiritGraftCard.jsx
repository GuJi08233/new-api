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

import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './spirit_graft.css';

const path = '/api/game/wendao/spirit-graft';
const maxMoves = 24;
const dayMs = 86400000;
const directions = ['↑', '→', '↓', '←'];
const branches = Array.from({ length: 15 }, (_, mask) =>
  directions.filter((_, i) => mask & (1 << i)),
);

// 与服务端相同的四位掩码，依次表示上、右、下、左。仅沿双向对接的枝干导流。
function trace(initial, moves) {
  const board = [...initial];
  for (const i of moves) board[i] = ((board[i] << 1) & 15) | (board[i] >> 3);
  const fed = new Set();
  if (board[7] & 4) fed.add(7);
  let leaks = false;
  for (const i of fed) {
    const neighbors = [
      i - 3,
      i % 3 === 2 ? -1 : i + 1,
      i + 3,
      i % 3 === 0 ? -1 : i - 1,
    ];
    for (const [dir, j] of neighbors.entries()) {
      if (!(board[i] & (1 << dir))) continue;
      if ((dir === 0 && i < 3) || (dir === 2 && i === 7)) continue;
      if (board[j] & (1 << ((dir + 2) % 4))) fed.add(j);
      else leaks = true;
    }
  }
  const fruits = [0, 1, 2].map((i) => fed.has(i) && Boolean(board[i] & 1));
  return {
    board,
    fed,
    fruits,
    solved: fed.size === 9 && fruits.every(Boolean) && !leaks,
  };
}

function validView(view) {
  if (!view || typeof view.day !== 'string') return false;
  const {
    day,
    initial,
    par,
    done,
    full,
    moves,
    reference_moves: reference,
    solves,
    milestones,
    tier,
    reward,
  } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    !Array.isArray(initial) ||
    initial.length !== 9 ||
    !initial.every((n) => Number.isInteger(n) && n >= 1 && n <= 14) ||
    !initial.some((m) => m === 5 || m === 10) ||
    initial.reduce((sum, m) => sum + branches[m].length, 0) !== 20 ||
    trace(initial, []).solved ||
    !Number.isInteger(par) ||
    par < 4 ||
    par > 12 ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) => m?.at === [3, 10, 25][i] && m.lit === solves >= m.at,
    )
  )
    return false;
  if (!done) return true;
  if (
    full ||
    !solves ||
    !Array.isArray(reference) ||
    reference.length !== par ||
    !Array.isArray(moves) ||
    moves.length < par ||
    moves.length > maxMoves
  )
    return false;
  for (const seq of [moves, reference]) {
    if (
      !seq.every((n) => Number.isInteger(n) && n >= 0 && n < 9) ||
      !trace(initial, seq).solved
    )
      return false;
  }
  const [grade, stone] =
    moves.length === par
      ? ['supreme', 36]
      : moves.length <= par + 2
        ? ['fine', 24]
        : ['plain', 12];
  return (
    tier === grade &&
    reward?.stone === stone &&
    reward.herb === stone / 2 &&
    reward.qi === 1
  );
}

// 每个方向用同一条缓弯枝脉，旋转后在格边中点相接。
const Branch = React.memo(function Branch({ mask }) {
  return (
    <svg viewBox='0 0 72 72' fill='none' aria-hidden='true'>
      {directions.map((arrow, i) =>
        mask & (1 << i) ? (
          <g key={arrow} transform={`rotate(${90 * i} 36 36)`}>
            <path
              d='M36 0 C36 16 29 19 36 36'
              stroke='currentColor'
              strokeWidth='8'
            />
            <path
              d='M36 0 C36 16 29 19 36 36'
              className='wd-graft-sap'
              strokeWidth='2'
            />
            <path d='M34 23Q35 11 49 11Q46 24 34 23' fill='currentColor' />
          </g>
        ) : null,
      )}
      <circle cx='36' cy='36' r='8' fill='currentColor' />
      <circle cx='36' cy='36' r='4' className='wd-graft-bud' />
    </svg>
  );
});

function GraftBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState([]);
  const { initial, par, done, full, tier, reward } = view;
  const moves = done ? view.moves : draft;
  const { board, fed, fruits, solved } = trace(initial, moves);
  const grades = {
    supreme: t('games.wendao.spiritGraft.supreme'),
    fine: t('games.wendao.spiritGraft.fine'),
    plain: t('games.wendao.spiritGraft.plain'),
  };
  const shapes = {
    cap: t('games.wendao.spiritGraft.cap'),
    straight: t('games.wendao.spiritGraft.straight'),
    elbow: t('games.wendao.spiritGraft.elbow'),
    tee: t('games.wendao.spiritGraft.tee'),
  };
  return (
    <>
      {!done && <p>{t('games.wendao.spiritGraft.rules')}</p>}
      <div className='wd-graft-body'>
        <div
          className='wd-graft-tree'
          role='group'
          aria-label={t('games.wendao.spiritGraft.board')}
        >
          <div className='wd-graft-fruits' aria-hidden='true'>
            {fruits.map((lit, i) => (
              <svg viewBox='0 0 60 32' key={i} data-fruit={lit}>
                <path
                  d='M30 32V16Q28 8 16 7Q26 2 30 10Q36 1 45 4Q42 12 30 13'
                  fill='currentColor'
                  stroke='currentColor'
                  strokeWidth='2'
                />
                <circle cx='30' cy='19' r='10' fill='currentColor' />
                <path
                  d='M25 17Q25 14 29 14'
                  fill='none'
                  stroke='var(--wd-paper)'
                  strokeWidth='2.5'
                  strokeLinecap='round'
                />
              </svg>
            ))}
          </div>
          <div className='wd-graft-grid'>
            {board.map((mask, i) => {
              const ports = branches[mask];
              const shape =
                mask === 5 || mask === 10
                  ? 'straight'
                  : [null, 'cap', 'elbow', 'tee'][ports.length];
              return (
                <button
                  key={i}
                  type='button'
                  data-mask={mask}
                  data-fed={fed.has(i)}
                  aria-label={t('games.wendao.spiritGraft.cell', {
                    n: i + 1,
                    shape: shapes[shape],
                    ports: ports.join(' '),
                    state: fed.has(i)
                      ? t('games.wendao.spiritGraft.wet')
                      : t('games.wendao.spiritGraft.dry'),
                  })}
                  disabled={locked || done || moves.length >= maxMoves}
                  onClick={() =>
                    setDraft((prev) =>
                      prev.length < maxMoves ? [...prev, i] : prev,
                    )
                  }
                >
                  <Branch mask={mask} />
                  <span aria-hidden='true'>{i + 1}</span>
                </button>
              );
            })}
          </div>
          <svg
            className='wd-graft-root'
            viewBox='0 0 96 32'
            aria-hidden='true'
            fill='none'
          >
            <path
              d='M48 0V14M48 11Q37 17 28 15M48 11Q59 17 68 15'
              stroke='currentColor'
              strokeWidth='4'
            />
            <ellipse
              cx='48'
              cy='21'
              rx='37'
              ry='7'
              stroke='currentColor'
              opacity='.45'
            />
            <ellipse cx='48' cy='20' rx='22' ry='4' stroke='currentColor' />
            <path d='M48 4Q35 18 48 21Q61 18 48 4' fill='currentColor' />
          </svg>
        </div>
        <div className='wd-graft-play'>
          <div aria-live='polite' aria-atomic='true'>
            <strong>
              {t('games.wendao.spiritGraft.flow', {
                n: fed.size,
                fruits: fruits.filter(Boolean).length,
              })}
            </strong>
            <p>
              {t('games.wendao.spiritGraft.steps', {
                n: moves.length,
                max: maxMoves,
                par,
              })}
            </p>
            {moves.length > 0 && (
              <p className='wd-graft-moves'>
                {moves.map((i) => i + 1).join(' → ')}
              </p>
            )}
          </div>
          {done ? (
            <div className='wd-graft-report' role='status'>
              <b>{grades[tier]}</b>
              <p>{t('games.wendao.spiritGraft.reward', reward)}</p>
              <p>
                {t('games.wendao.spiritGraft.reference', {
                  moves: view.reference_moves.map((i) => i + 1).join(' → '),
                })}
              </p>
            </div>
          ) : (
            <>
              <div className='wd-graft-tools'>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => setDraft((prev) => prev.slice(0, -1))}
                >
                  {t('games.wendao.spiritGraft.undo')}
                </button>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => setDraft([])}
                >
                  {t('games.wendao.spiritGraft.reset')}
                </button>
              </div>
              <button
                type='button'
                className='wd-graft-submit'
                disabled={locked || full || !solved}
                onClick={() => submit(moves)}
              >
                {t('games.wendao.spiritGraft.submit')}
              </button>
              <p>
                {full
                  ? t('games.wendao.spiritGraft.full')
                  : solved
                    ? t('games.wendao.spiritGraft.ready')
                    : moves.length === maxMoves
                      ? t('games.wendao.spiritGraft.limit')
                      : t('games.wendao.spiritGraft.grades')}
              </p>
            </>
          )}
        </div>
      </div>
      <div className='wd-graft-seals'>
        <span>{t('games.wendao.spiritGraft.seals', { n: view.solves })}</span>
        {view.milestones.map(({ at, lit }) => (
          <span key={at} data-lit={lit}>
            {lit ? '◆' : '◇'} {at}
          </span>
        ))}
      </div>
    </>
  );
}

// 每次换日或卸载都取消旧请求。后台标签页可能暂停定时器，收到回包时再检查一次期限。
const SpiritGraftCard = React.memo(function SpiritGraftCard({
  utcDay = '',
  get,
  post,
  onRefresh,
  onView,
  busy,
}) {
  const { t } = useTranslation();
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const session = useRef(null);
  const pendingDay = useRef('');
  const [clock, setClock] = useState(() => ({
    day: utcDay,
    expires: (Math.floor(Date.now() / dayMs) + 1) * dayMs,
  }));
  const day = utcDay > clock.day ? utcDay : clock.day;
  const expires = clock.expires;

  // Share only the validated daily snapshot, never a local move draft.
  useLayoutEffect(() => {
    onView?.(view?.day >= day ? view : null);
  }, [onView, view, day]);

  useLayoutEffect(() => {
    if (day > clock.day) setClock({ day, expires });
    let timer;
    const rollover = () => {
      clearTimeout(timer);
      const now = Date.now();
      if (now < expires) {
        timer = setTimeout(rollover, expires - now);
        return;
      }
      const today = new Date(now).toISOString().slice(0, 10);
      setClock({
        day: today > day ? today : day,
        expires: (Math.floor(now / dayMs) + 1) * dayMs,
      });
    };
    rollover();
    globalThis.document?.addEventListener?.('visibilitychange', rollover);
    return () => {
      clearTimeout(timer);
      globalThis.document?.removeEventListener?.('visibilitychange', rollover);
    };
  }, [day, clock.day, expires]);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const current = {
      signal,
      day,
      locked: false,
      reconnect: false,
      active: () => !signal.aborted && Date.now() < expires,
      async refreshHero() {
        // 战报已确认，库房读盘失败只需补同步，不再提交领奖。
        try {
          const synced = await onRefresh?.({ signal });
          if (!current.active()) return;
          if (synced !== false) {
            pendingDay.current = '';
            current.reconnect = false;
            return;
          }
        } catch {
          if (!current.active()) return;
        }
        setError(t('同步失败，请重试'));
      },
      async read(message = '') {
        if (!current.active() || current.locked) return;
        current.locked = true;
        current.reconnect = false;
        setLoading(true);
        try {
          const { data } = await get(path, t, { signal, timeout: 15000 });
          if (!current.active()) return;
          if (!validView(data) || data.day < day) {
            setError(t('games.wendao.spiritGraft.retry'));
            return;
          }
          current.reconnect = false;
          setView((prev) =>
            prev?.day > data.day || (prev?.day === data.day && prev.done)
              ? prev
              : data,
          );
          setError(
            !data.done && pendingDay.current === data.day ? message : '',
          );
          if (data.done && pendingDay.current === data.day) {
            await current.refreshHero();
          }
        } catch {
          if (current.active()) setError(t('games.wendao.spiritGraft.retry'));
        } finally {
          if (current.active()) {
            current.locked = false;
            setLoading(false);
            // 恢复联网时，失败的 GET 可能尚未超时。合并多次通知，只补查一次。
            if (current.reconnect) void current.read();
          }
        }
      },
    };
    session.current = current;
    const online = () => {
      if (current.locked) current.reconnect = true;
      else void current.read();
    };
    void current.read();
    globalThis.window?.addEventListener?.('online', online);
    return () => {
      globalThis.window?.removeEventListener?.('online', online);
      controller.abort();
      session.current = null;
    };
  }, [day, expires, get, t, onRefresh]);

  const submit = async (moves) => {
    const current = session.current;
    if (
      !current?.active() ||
      current.locked ||
      busy ||
      view.done ||
      view.full ||
      view.day < current.day ||
      moves.length < view.par ||
      moves.length > maxMoves ||
      !trace(view.initial, moves).solved
    )
      return;
    current.locked = true;
    setLoading(true);
    setError('');
    pendingDay.current = view.day;
    const body = {
      expected_day: view.day,
      moves,
      request_id: 'graft:' + view.day + ':' + moves.join(''),
    };
    let message = t('games.wendao.spiritGraft.retry');
    let confirmed = false;
    try {
      const res = await post(path + '/settle', body, {
        signal: current.signal,
        timeout: 15000,
      });
      if (!current.active()) return;
      const result = res.data?.spirit_graft_result;
      if (
        validView(result) &&
        result.done &&
        result.day === view.day &&
        result.par === view.par &&
        result.solves === view.solves + 1 &&
        result.moves.join() === moves.join() &&
        result.initial.join() === view.initial.join()
      ) {
        confirmed = true;
        setView(result);
        await current.refreshHero();
      } else if (res.error && !res.network) {
        message = res.error;
      }
    } catch {
      // 写入可能已经成功，只回拉战报，保留原手顺供玩家决定是否重试。
    }
    if (!current.active()) return;
    current.locked = false;
    if (!confirmed || current.reconnect) await current.read(message);
    else setLoading(false);
  };

  return (
    <section className='wd-graft' aria-busy={loading}>
      <header>
        <h3>
          <span aria-hidden='true'>🌳</span>{' '}
          {t('games.wendao.spiritGraft.title')}
        </h3>
        <span>{t('games.wendao.spiritGraft.daily')}</span>
      </header>
      {view && view.day >= day && (
        <GraftBoard
          key={view.day}
          view={view}
          locked={busy || loading}
          submit={submit}
        />
      )}
      {loading && <p role='status'>{t('games.wendao.spiritGraft.loading')}</p>}
      {!loading && error && <p role='alert'>{error}</p>}
      {!loading && (error || (view?.day >= day && view?.full)) && (
        <button type='button' onClick={() => session.current?.read()}>
          {t('games.wendao.spiritGraft.refresh')}
        </button>
      )}
    </section>
  );
});

export default SpiritGraftCard;
