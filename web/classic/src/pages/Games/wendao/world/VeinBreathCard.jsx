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
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Droplet, Flame, Gem, Leaf, Mountain } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './vein_breath.css';

const path = '/api/game/wendao/vein-breath';
const maxMoves = 10;
const requestTimeout = 15000;
const dayMs = 86400000;
const glyphs = [Gem, Leaf, Droplet, Flame, Mountain];

function preview(initial, moves) {
  const board = [...initial];
  for (const i of moves) {
    board[i] = (board[i] + 1) % 3;
    board[(i + 1) % 5] = (board[(i + 1) % 5] + 1) % 3;
    board[(i + 2) % 5] = (board[(i + 2) % 5] + 2) % 3;
  }
  return board;
}

function validView(view) {
  if (!view || typeof view.day !== 'string') return false;
  const {
    day,
    initial,
    par,
    solves,
    milestones,
    full,
    done,
    moves,
    reference_moves: reference,
    tier,
    reward,
  } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    !Array.isArray(initial) ||
    initial.length !== 5 ||
    !initial.every((n) => [0, 1, 2].includes(n)) ||
    initial.every((n) => n === 1) ||
    ![2, 3, 4].includes(par) ||
    // 每步总压模 3 加一，五窍全衡时总压为 5。
    (initial.reduce((sum, n) => sum + n, par) - 5) % 3 !== 0 ||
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
    solves === 0 ||
    !Array.isArray(reference) ||
    reference.length !== par ||
    !Array.isArray(moves) ||
    moves.length < par ||
    moves.length > maxMoves ||
    (moves.length - par) % 3 !== 0 ||
    reference.some((m) => reference.filter((n) => n === m).length > 2)
  )
    return false;
  for (const seq of [moves, reference]) {
    if (
      !seq.every((m) => Number.isInteger(m) && m >= 0 && m < 5) ||
      !preview(initial, seq).every((n) => n === 1)
    )
      return false;
  }
  const [grade, stone, exp] =
    moves.length === par
      ? ['supreme', 48, 36]
      : moves.length <= par + 3
        ? ['fine', 32, 24]
        : ['plain', 16, 12];
  return (
    tier === grade &&
    reward?.stone === stone &&
    reward.qi === 1 &&
    Number.isFinite(reward.exp) &&
    reward.exp >= 0 &&
    reward.exp <= exp
  );
}

function BreathBoard({ view, locked, submit }) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState([]);
  const { initial, par, done, tier, reward, full } = view;
  const moves = done ? view.moves : draft;
  const board = preview(initial, moves);
  const balanced = board.filter((n) => n === 1).length;
  const names = [
    t('games.wendao.veinBreath.metal'),
    t('games.wendao.veinBreath.wood'),
    t('games.wendao.veinBreath.water'),
    t('games.wendao.veinBreath.fire'),
    t('games.wendao.veinBreath.earth'),
  ];
  const pressures = [
    t('games.wendao.veinBreath.low'),
    t('games.wendao.veinBreath.even'),
    t('games.wendao.veinBreath.high'),
  ];
  const grades = {
    supreme: t('games.wendao.veinBreath.supreme'),
    fine: t('games.wendao.veinBreath.fine'),
    plain: t('games.wendao.veinBreath.plain'),
  };
  return (
    <>
      {!done && <p>{t('games.wendao.veinBreath.rules')}</p>}
      <div className='wd-breath-body'>
        <div
          className='wd-breath-ring'
          role='group'
          aria-label={t('games.wendao.veinBreath.ring')}
        >
          <svg aria-hidden='true' viewBox='0 0 100 100' fill='none'>
            <circle
              cx='50'
              cy='50'
              r='46'
              strokeDasharray='0.6 2.29'
              strokeWidth='2'
            />
            <circle cx='50' cy='50' r='35' />
            <path d='M50 15 71 78 17 39 83 39 29 78Z' />
          </svg>
          <strong aria-hidden='true' data-ready={balanced === 5}>
            {balanced}/5
          </strong>
          {glyphs.map((Glyph, i) => (
            <button
              type='button'
              key={i}
              data-node={i}
              data-pressure={board[i]}
              aria-label={t('games.wendao.veinBreath.node', {
                name: names[i],
                level: pressures[board[i]],
                n: board[i],
              })}
              disabled={done || locked || moves.length >= maxMoves}
              onClick={() =>
                setDraft((prev) =>
                  prev.length < maxMoves ? [...prev, i] : prev,
                )
              }
            >
              <span>
                <Glyph size={15} aria-hidden='true' />
                {board[i]}
              </span>
              {names[i]}
            </button>
          ))}
        </div>
        <div className='wd-breath-play'>
          <p className='wd-breath-legend'>
            {pressures.map((name, i) => i + ' ' + name).join(' · ')}
          </p>
          <div aria-live='polite' aria-atomic='true'>
            <strong>
              {t('games.wendao.veinBreath.steps', {
                n: moves.length,
                max: maxMoves,
                par,
              })}
            </strong>
            <p>
              {moves.length
                ? moves.map((i) => names[i]).join(' → ')
                : t('games.wendao.veinBreath.start')}
            </p>
          </div>
          {done ? (
            <div className='wd-breath-report' role='status'>
              <b>{grades[tier]}</b>
              <p>
                {t('games.wendao.veinBreath.reward', {
                  stone: reward.stone,
                  qi: reward.qi,
                  exp: reward.exp.toLocaleString(i18n.language, {
                    maximumSignificantDigits: 6,
                  }),
                })}
              </p>
              <p>
                {t('games.wendao.veinBreath.reference', {
                  moves: view.reference_moves.map((i) => names[i]).join(' → '),
                })}
              </p>
            </div>
          ) : (
            <>
              <div className='wd-breath-tools'>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => setDraft((prev) => prev.slice(0, -1))}
                >
                  {t('games.wendao.veinBreath.undo')}
                </button>
                <button
                  type='button'
                  disabled={locked || !moves.length}
                  onClick={() => setDraft([])}
                >
                  {t('games.wendao.veinBreath.clear')}
                </button>
              </div>
              <button
                className='wd-breath-submit'
                type='button'
                disabled={locked || full || balanced !== 5}
                onClick={() => submit(moves)}
              >
                {t('games.wendao.veinBreath.submit')}
              </button>
              <p>
                {full
                  ? t('games.wendao.veinBreath.full')
                  : balanced === 5
                    ? t('games.wendao.veinBreath.ready')
                    : moves.length === maxMoves
                      ? t('games.wendao.veinBreath.limit', { max: maxMoves })
                      : t('games.wendao.veinBreath.goal')}
              </p>
            </>
          )}
        </div>
      </div>
      <div className='wd-breath-seals'>
        <span>{t('games.wendao.veinBreath.seals', { n: view.solves })}</span>
        {view.milestones.map(({ at, lit }) => (
          <span key={at} data-lit={lit}>
            {lit ? '◆' : '◇'} {at}
          </span>
        ))}
      </div>
    </>
  );
}

// 整盘只允许一个进行中的操作。断线先查当天战报，再由玩家决定是否原样重交。
function BreathSession({ utcDay, expiresAt, get, post, busy, onRefresh }) {
  const { t } = useTranslation();
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const session = useRef(null);
  const locked = useRef(false);
  const pendingDay = useRef('');
  const reconnect = useRef(false);

  const read = useCallback(
    async (message = '') => {
      const signal = session.current?.signal;
      if (!signal || locked.current || Date.now() >= expiresAt) return;
      locked.current = true;
      setLoading(true);
      reconnect.current = false;
      try {
        const { data } = await get(path, t, {
          signal,
          timeout: requestTimeout,
        });
        if (signal.aborted || Date.now() >= expiresAt) return;
        if (!validView(data) || data.day < utcDay) {
          setError(t('games.wendao.veinBreath.retry'));
          return;
        }
        reconnect.current = false;
        setView((current) => {
          if (
            current?.day > data.day ||
            (current?.day === data.day && current.done)
          )
            return current;
          return data;
        });
        if (data.day > pendingDay.current) pendingDay.current = '';
        setError(data.done || data.day !== pendingDay.current ? '' : message);
        if (data.done && pendingDay.current === data.day) {
          await onRefresh?.({ signal });
          if (!signal.aborted) pendingDay.current = '';
        }
      } catch {
        if (!signal.aborted) setError(t('games.wendao.veinBreath.retry'));
      } finally {
        if (!signal.aborted) {
          locked.current = false;
          setLoading(false);
          // 恢复网络时旧 GET 可能还在等待超时。补查一次，不并发读写或重发 POST。
          if (reconnect.current) void read();
        }
      }
    },
    [get, utcDay, t, onRefresh, expiresAt],
  );

  useLayoutEffect(() => {
    session.current = new AbortController();
    const online = () => {
      if (locked.current) reconnect.current = true;
      else void read();
    };
    read();
    globalThis.window?.addEventListener?.('online', online);
    return () => {
      globalThis.window?.removeEventListener?.('online', online);
      session.current.abort();
      session.current = null;
      locked.current = false;
    };
  }, [read]);

  const submit = async (moves) => {
    const signal = session.current?.signal;
    if (
      !signal ||
      locked.current ||
      Date.now() >= expiresAt ||
      busy ||
      view.done ||
      view.full ||
      !moves.length ||
      moves.length > maxMoves ||
      !preview(view.initial, moves).every((n) => n === 1)
    )
      return;
    locked.current = true;
    setLoading(true);
    setError('');
    pendingDay.current = view.day;
    const body = {
      expected_day: view.day,
      moves,
      request_id: 'vein:' + view.day + ':' + moves.join(''),
    };
    let message = t('games.wendao.veinBreath.retry');
    try {
      const res = await post(path + '/settle', body, {
        signal,
        timeout: requestTimeout,
      });
      if (signal.aborted || Date.now() >= expiresAt) return;
      const result = res.data?.vein_breath_result;
      if (
        validView(result) &&
        result.done &&
        result.day === view.day &&
        result.par === view.par &&
        result.solves === view.solves + 1 &&
        result.moves.join() === moves.join() &&
        result.initial.join() === view.initial.join()
      ) {
        setView(result);
        await onRefresh?.({ signal });
        if (!signal.aborted) pendingDay.current = '';
        return;
      }
      if (res.error && !res.network) message = res.error;
    } catch {
      // 响应可能在服务端提交后丢失。
    } finally {
      if (!signal.aborted) {
        locked.current = false;
        setLoading(false);
      }
    }
    if (!signal.aborted) await read(message);
  };

  return (
    <section className='wd-breath' aria-busy={loading}>
      <header>
        <h3>
          <span aria-hidden='true'>🌀</span>{' '}
          {t('games.wendao.veinBreath.title')}
        </h3>
        <span>{t('games.wendao.veinBreath.daily')}</span>
      </header>
      {view && view.day >= utcDay && (
        <BreathBoard
          key={view.day}
          view={view}
          locked={busy || loading}
          submit={submit}
        />
      )}
      {loading && <p role='status'>{t('games.wendao.veinBreath.loading')}</p>}
      {!loading && error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' onClick={() => read()}>
          {t('games.wendao.veinBreath.refresh')}
        </button>
      )}
    </section>
  );
}

const VeinBreathCard = React.memo(function VeinBreathCard({
  utcDay = '',
  ...props
}) {
  // 后台标签页的定时器可能晚于网络回调，回包时也要检查本盘是否已经跨日。
  const [{ midnight, expiresAt }, setClock] = useState(() => ({
    midnight: utcDay,
    expiresAt: (Math.floor(Date.now() / dayMs) + 1) * dayMs,
  }));
  useEffect(() => {
    let timer;
    const rollover = () => {
      clearTimeout(timer);
      const now = Date.now();
      if (now < expiresAt) {
        timer = setTimeout(rollover, expiresAt - now);
        return;
      }
      const today = new Date(now).toISOString().slice(0, 10);
      setClock((previous) => ({
        midnight: today > previous.midnight ? today : previous.midnight,
        expiresAt: (Math.floor(now / dayMs) + 1) * dayMs,
      }));
    };
    rollover();
    globalThis.document?.addEventListener?.('visibilitychange', rollover);
    return () => {
      clearTimeout(timer);
      globalThis.document?.removeEventListener?.('visibilitychange', rollover);
    };
  }, [expiresAt]);
  // 日键只前进。按 GET 返回的实际日期重建棋盘，补齐同一天的 now 时保留预演。
  const day = midnight > utcDay ? midnight : utcDay;
  useLayoutEffect(() => {
    if (utcDay > midnight) setClock({ midnight: utcDay, expiresAt });
  }, [utcDay, midnight, expiresAt]);
  return <BreathSession utcDay={day} expiresAt={expiresAt} {...props} />;
});

export default VeinBreathCard;
