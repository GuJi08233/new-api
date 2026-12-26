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

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './heart_lamp.css';

const path = '/api/game/wendao/heart-lamp';
const allLit = 0x1ff;
const maxTaps = 15;
const dayMs = 86400000;
const cells = Array.from({ length: 9 }, (_, i) => i);
const crosses = cells.map((i) => {
  let mask = 1 << i;
  if (i >= 3) mask |= 1 << (i - 3);
  if (i < 6) mask |= 1 << (i + 3);
  if (i % 3 !== 0) mask |= 1 << (i - 1);
  if (i % 3 !== 2) mask |= 1 << (i + 1);
  return mask;
});

function preview(initial, taps) {
  return taps.reduce((mask, i) => mask ^ crosses[i], initial);
}

function validView(view) {
  if (typeof view?.day !== 'string') return false;
  const {
    day,
    initial_mask: initial,
    par,
    probes_used: used,
    done,
    full,
    hints = [],
    milestones,
    solves,
    steps,
    tier,
    reward,
  } = view;
  if (
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day ||
    !Number.isInteger(initial) ||
    initial < 0 ||
    initial >= allLit ||
    ![3, 4, 5].includes(par) ||
    ![0, 1, 2, 3].includes(used) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Array.isArray(hints) ||
    hints.length !== (done ? 0 : used) ||
    !hints.every((i) => cells.includes(i)) ||
    new Set(hints).size !== hints.length ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) => m?.at === [1, 5, 15][i] && m.lit === solves >= m.at,
    )
  )
    return false;
  if (!done)
    return steps === undefined && tier === undefined && reward === undefined;
  if (
    full ||
    !solves ||
    !Number.isInteger(steps) ||
    steps < par ||
    steps > maxTaps ||
    (steps - par) % 2 !== 0
  )
    return false;
  const [grade, stone] =
    steps === par && !used
      ? ['supreme', 36]
      : steps <= par + 2 && used <= 1
        ? ['refined', 24]
        : ['steady', 12];
  return (
    tier === grade &&
    reward?.stone === stone &&
    reward.herb === stone / 2 &&
    Number.isFinite(reward.exp) &&
    reward.exp >= 0 &&
    reward.exp <= stone
  );
}

// 火焰与余烟有不同轮廓，点亮状态也逐格以文字标明。
function BronzeLamp({ lit }) {
  return (
    <svg viewBox='0 0 64 60' fill='none' aria-hidden='true'>
      {lit ? (
        <>
          <path
            d='M32 3c4 11-15 14-9 26 4 8 16 7 19-1 3-9-5-18-10-25Z'
            fill='#c84a12'
          />
          <path d='M33 15c0 6-10 10-4 16 6 4 13-4 4-16Z' fill='#fff4a8' />
          <path
            d='M15 21l-5-3m10-5-3-5m30 13 5-3M44 13l3-5'
            stroke='currentColor'
            strokeWidth='2'
            strokeLinecap='round'
          />
        </>
      ) : (
        <path
          d='M32 29c-10-7 10-12 1-21M26 23c-8-6 3-9 1-14'
          stroke='currentColor'
          strokeWidth='2'
          strokeDasharray='4 4'
          strokeLinecap='round'
        />
      )}
      <g stroke='currentColor' strokeWidth='2' strokeLinejoin='round'>
        <path
          d='M30 42v7l-12 5h28l-12-5v-7M9 32q23 5 46 0-5 13-23 13T9 32Z'
          fill='#a36934'
        />
        <path d='M17 37q15 6 30 0M24 49h16' stroke='#ffe1a1' />
        <path d='M21 32h22M32 28v5' />
      </g>
    </svg>
  );
}

function LampBoard({ view, locked, submit, draft }) {
  const { t } = useTranslation();
  const {
    day,
    initial_mask: initial,
    done,
    par,
    full,
    probes_used: used,
    hints = [],
    reward,
  } = view;
  // 收起时仅保留本地手顺。重新读到同一天、同一初盘才能继续推演。
  const [taps, setTaps] = useState(() => {
    const saved = draft.current;
    return !done && saved?.day === day && saved.initial === initial
      ? saved.taps
      : [];
  });
  useLayoutEffect(() => {
    draft.current = done ? null : { day, initial, taps };
  }, [draft, done, day, initial, taps]);
  const mask = done ? allLit : preview(initial, taps);
  const litCount = cells.filter((i) => mask & (1 << i)).length;
  const lastCross = crosses[taps.at(-1)] ?? 0;
  const labels = {
    supreme: t('games.wendao.heartLamp.supreme'),
    refined: t('games.wendao.heartLamp.refined'),
    steady: t('games.wendao.heartLamp.steady'),
  };
  return (
    <>
      {!done && <p>{t('games.wendao.heartLamp.rules')}</p>}
      <div className='wd-lamp-body'>
        <div
          className='wd-lamp-grid'
          role='group'
          aria-label={t('games.wendao.heartLamp.board')}
        >
          {cells.map((i) => {
            const lit = Boolean(mask & (1 << i));
            const hint = hints.includes(i);
            const state = lit
              ? t('games.wendao.heartLamp.lit')
              : t('games.wendao.heartLamp.dark');
            return (
              <button
                key={i}
                type='button'
                aria-pressed={lit}
                aria-label={
                  t('games.wendao.heartLamp.cell', { n: i + 1, state }) +
                  (hint ? ' · ' + t('games.wendao.heartLamp.key') : '')
                }
                data-hint={hint}
                data-cross={!done && Boolean(lastCross & (1 << i))}
                disabled={done || locked || taps.length === maxTaps}
                onClick={() =>
                  setTaps((list) =>
                    list.length < maxTaps ? [...list, i] : list,
                  )
                }
              >
                <span className='wd-lamp-number' aria-hidden='true'>
                  {i + 1}
                </span>
                {hint && (
                  <span className='wd-lamp-star' aria-hidden='true'>
                    ✦
                  </span>
                )}
                <BronzeLamp key={String(lit)} lit={lit} />
                <span>{state}</span>
              </button>
            );
          })}
        </div>
        <div className='wd-lamp-play'>
          <div aria-live='polite' aria-atomic='true'>
            <strong>
              {t('games.wendao.heartLamp.progress', { n: litCount })}
            </strong>
            <p>
              {t('games.wendao.heartLamp.steps', {
                n: done ? view.steps : taps.length,
                max: maxTaps,
                par,
              })}
            </p>
            <p>{t('games.wendao.heartLamp.used', { n: used })}</p>
            {!done && hints.length > 0 && (
              <p className='wd-lamp-hints'>
                ✦{' '}
                {t('games.wendao.heartLamp.hints', {
                  cells: hints.map((i) => i + 1).join(' · '),
                })}
              </p>
            )}
          </div>
          {done ? (
            <div className='wd-lamp-report' role='status'>
              <p>{t('games.wendao.heartLamp.report', { day: view.day })}</p>
              <strong>{labels[view.tier]}</strong>
              <p>
                {t('games.wendao.heartLamp.reward', {
                  stone: reward.stone,
                  herb: reward.herb,
                  exp: reward.exp,
                })}
              </p>
            </div>
          ) : (
            <>
              {taps.length > 0 && (
                <p className='wd-lamp-sequence'>
                  {taps.map((i) => i + 1).join(' → ')}
                </p>
              )}
              <div className='wd-lamp-tools'>
                <button
                  type='button'
                  disabled={locked || !taps.length}
                  onClick={() => setTaps((list) => list.slice(0, -1))}
                >
                  {t('games.wendao.heartLamp.undo')}
                </button>
                <button
                  type='button'
                  disabled={locked || !taps.length}
                  onClick={() => setTaps([])}
                >
                  {t('games.wendao.heartLamp.reset')}
                </button>
              </div>
              <p>{t('games.wendao.heartLamp.grades')}</p>
              <button
                type='button'
                className='wd-lamp-probe'
                disabled={locked || full || used === 3 || mask === allLit}
                onClick={() => submit()}
              >
                {t('games.wendao.heartLamp.probe')}
              </button>
              <button
                type='button'
                className='wd-lamp-settle'
                disabled={locked || full || mask !== allLit}
                onClick={() => submit(taps)}
              >
                {t('games.wendao.heartLamp.settle')}
              </button>
              <p role='status'>
                {full
                  ? t('games.wendao.heartLamp.full')
                  : mask === allLit
                    ? t('games.wendao.heartLamp.ready')
                    : taps.length === maxTaps
                      ? t('games.wendao.heartLamp.limit')
                      : null}
              </p>
            </>
          )}
        </div>
      </div>
      <div className='wd-lamp-marks'>
        <span>{t('games.wendao.heartLamp.marks', { n: view.solves })}</span>
        {view.milestones.map(({ at, lit }) => (
          <span
            key={at}
            data-lit={lit}
            aria-label={
              lit
                ? t('games.wendao.heartLamp.earned', { at })
                : t('games.wendao.heartLamp.locked', { at })
            }
          >
            {lit ? '◆' : '◇'} {at}
          </span>
        ))}
      </div>
    </>
  );
}

// 每次展开或 UTC 换日重读。照影只合并本步，断网只补 GET，手顺留在本地。
function LampSession({ utcDay, get, post, onRefresh, busy, draft, pending }) {
  const { t } = useTranslation();
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [midnight, setMidnight] = useState('');
  const day = midnight > utcDay ? midnight : utcDay;
  const session = useRef(null);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const expires = (Math.floor(Date.now() / dayMs) + 1) * dayMs;
    let timer;
    const rollover = () => {
      clearTimeout(timer);
      const now = Date.now();
      if (now < expires) {
        timer = setTimeout(rollover, expires - now);
        return;
      }
      setMidnight(new Date(now).toISOString().slice(0, 10));
    };
    rollover();
    const current = {
      active: () => !signal.aborted && Date.now() < expires,
      signal,
      locked: false,
      reconnect: false,
      async refresh() {
        try {
          const ok = await onRefresh?.({ signal });
          if (!current.active()) return;
          if (ok !== false) {
            pending.current = '';
            return;
          }
        } catch {
          if (!current.active()) return;
        }
        setError(t('games.wendao.heartLamp.sync'));
      },
      async read(message = '', attemptedProbe) {
        if (current.locked || !current.active()) return;
        current.locked = true;
        current.reconnect = false;
        setLoading(true);
        try {
          const { data } = await get(path, t, { signal, timeout: 15000 });
          if (!current.active()) return;
          if (!validView(data) || data.day < day) {
            setError(t('games.wendao.heartLamp.retry'));
            return;
          }
          setView((prev) => {
            if (
              prev?.day > data.day ||
              (prev?.day === data.day &&
                (prev.done || prev.probes_used > data.probes_used))
            )
              return prev;
            return data;
          });
          const recovered =
            attemptedProbe &&
            (data.day > attemptedProbe.day ||
              data.probes_used > attemptedProbe.probes_used);
          setError(data.done || recovered ? '' : message);
          if (data.done && pending.current === data.day)
            await current.refresh();
        } catch {
          if (current.active()) setError(t('games.wendao.heartLamp.retry'));
        } finally {
          if (current.active()) {
            current.locked = false;
            setLoading(false);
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
    globalThis.document?.addEventListener?.('visibilitychange', rollover);
    return () => {
      clearTimeout(timer);
      controller.abort();
      session.current = null;
      globalThis.window?.removeEventListener?.('online', online);
      globalThis.document?.removeEventListener?.('visibilitychange', rollover);
    };
  }, [day, get, onRefresh, pending, t]);

  const submit = async (taps) => {
    const current = session.current;
    if (
      !current?.active() ||
      current.locked ||
      busy ||
      view.done ||
      view.full ||
      view.day < day
    )
      return;
    const settle = taps !== undefined;
    if (
      settle
        ? !taps.length ||
          taps.length > maxTaps ||
          preview(view.initial_mask, taps) !== allLit
        : view.probes_used >= 3
    )
      return;
    current.locked = true;
    setLoading(true);
    setError('');
    if (settle) pending.current = view.day;
    const id = settle ? 's' + taps.join('') : 'p' + view.probes_used;
    const body = {
      expected_day: view.day,
      request_id: 'lamp:' + view.day + ':' + id,
      ...(settle ? { taps } : {}),
    };
    let message = t('games.wendao.heartLamp.retry');
    let confirmed = false;
    try {
      const res = await post(path + (settle ? '/settle' : '/probe'), body, {
        signal: current.signal,
        timeout: 15000,
      });
      if (!current.active()) return;
      const result = res.data?.heart_lamp_result;
      if (
        result?.day === view.day &&
        result.initial_mask === view.initial_mask &&
        result.par === view.par
      ) {
        if (
          settle &&
          validView(result) &&
          result.done &&
          result.steps === taps.length &&
          result.solves === view.solves + 1 &&
          result.probes_used === view.probes_used
        ) {
          setView(result);
          confirmed = true;
          await current.refresh();
        } else if (
          !settle &&
          !result.done &&
          result.solves === view.solves &&
          result.probes_used === view.probes_used + 1 &&
          Array.isArray(result.hints) &&
          result.hints.length === 1
        ) {
          const next = {
            ...result,
            hints: [...(view.hints ?? []), ...result.hints],
          };
          if (validView(next)) {
            setView(next);
            confirmed = true;
          }
        }
      } else if (res.error && !res.network) message = res.error;
    } catch {
      // 丢包时不能自动重发或消耗下一次照影。
    }
    if (!current.active()) return;
    current.locked = false;
    if (!confirmed || current.reconnect)
      await current.read(message, settle ? undefined : view);
    else setLoading(false);
  };

  return (
    <div aria-busy={loading}>
      {view && view.day >= day && (
        <LampBoard
          key={view.day + ':' + view.initial_mask}
          view={view}
          draft={draft}
          locked={busy || loading}
          submit={submit}
        />
      )}
      {loading && <p role='status'>{t('games.wendao.heartLamp.loading')}</p>}
      {!loading && error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' onClick={() => session.current?.read()}>
          {t('games.wendao.heartLamp.refresh')}
        </button>
      )}
    </div>
  );
}

const HeartLampCard = React.memo(function HeartLampCard({
  utcDay = '',
  ...props
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const draft = useRef(null);
  const pending = useRef('');
  const id = useId();
  return (
    <section className='wd-lamp'>
      <h3>
        <button
          type='button'
          className='wd-lamp-toggle'
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <span>
            <span aria-hidden='true'>🏮</span>{' '}
            {t('games.wendao.heartLamp.title')}
          </span>
          <small>{t('games.wendao.heartLamp.daily')}</small>
          <span aria-hidden='true'>{open ? '−' : '+'}</span>
        </button>
      </h3>
      <div id={id} hidden={!open}>
        {open && (
          <LampSession
            utcDay={utcDay}
            draft={draft}
            pending={pending}
            {...props}
          />
        )}
      </div>
    </section>
  );
});

export default HeartLampCard;
