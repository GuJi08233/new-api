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
import { UserContext } from '../../../../context/User';
import { readGameStorage } from '../../common/gameStorage';
import './beast_lure.css';

const path = '/api/game/wendao/beast-lure';
const dayMs = 86400000;
const thresholds = [1, 5, 15];
const symbols = [
  'M3 9 8 3H16L21 9 12 21ZM3 9H21M8 3 12 9 16 3M12 9V21',
  'M5 18Q1 6 20 3Q21 20 5 18ZM3 21 15 9M10 14V10',
  'M12 2C10 6 4 11 5 15A7 7 0 0 0 19 15C20 11 14 6 12 2ZM9 14Q9 17 12 18',
  'M12 21C3 20 3 12 8 8Q8 12 10 12Q13 8 11 2Q20 8 19 15Q18 20 12 21ZM12 21Q8 18 13 14Q16 18 12 21',
  'M2 19 9 5 14 14 17 9 22 19ZM6 12 9 14 12 12',
];

function validRecipe(recipe) {
  return (
    Array.isArray(recipe) &&
    recipe.length === 4 &&
    recipe.every((n) => Number.isInteger(n) && n >= 0 && n < 5) &&
    new Set(recipe).size === 4
  );
}

function validView(view, previous) {
  if (typeof view?.day !== 'string') return false;
  const { day, done, full, solves, milestones, probes, tier, reward } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) => m?.at === thresholds[i] && m.lit === solves >= m.at,
    ) ||
    !Array.isArray(probes) ||
    probes.length > 3
  )
    return false;
  // 联网补读不能退回前一日、抹掉已确认的试投或重新开放已定契的食盒。
  if (previous && (day < previous.day || solves < previous.solves))
    return false;
  if (previous?.day === day) {
    if (solves !== previous.solves + Number(done && !previous.done))
      return false;
    if (
      previous.done &&
      (!done ||
        tier !== previous.tier ||
        reward?.stone !== previous.reward.stone ||
        reward?.herb !== previous.reward.herb ||
        reward?.exp !== previous.reward.exp)
    )
      return false;
    if (
      !done &&
      previous.probes.some((p, i) => {
        const next = probes[i];
        return (
          !validRecipe(next?.recipe) ||
          next.recipe.join() !== p.recipe.join() ||
          next.exact !== p.exact ||
          next.misplaced !== p.misplaced
        );
      })
    )
      return false;
  }
  if (!done) {
    return (
      tier === undefined &&
      reward === undefined &&
      probes.every((p) => {
        if (!validRecipe(p?.recipe)) return false;
        const { exact, misplaced, matched } = p;
        return (
          Number.isInteger(exact) &&
          exact >= 0 &&
          Number.isInteger(misplaced) &&
          misplaced >= 0 &&
          [3, 4].includes(exact + misplaced) &&
          !(exact === 3 && misplaced === 1) &&
          matched === (exact === 4)
        );
      })
    );
  }
  const rank = ['steady', 'refined', 'supreme'].indexOf(tier) + 1;
  return (
    !full &&
    solves > 0 &&
    probes.length === 0 &&
    rank > 0 &&
    reward?.stone === rank * 12 &&
    reward.herb === rank * 6 &&
    Number.isFinite(reward.exp) &&
    reward.exp >= 0 &&
    reward.exp <= rank * 10
  );
}

function LureTile({ index, name }) {
  return (
    <>
      <svg viewBox='0 0 24 24' width='24' height='24' aria-hidden='true'>
        <path d={symbols[index]} />
      </svg>
      <span>{name}</span>
    </>
  );
}

function LureBox({ view, locked, submit }) {
  const { t } = useTranslation();
  const [recipe, setRecipe] = useState([]);
  const names = [
    t('games.wendao.beastLure.metal'),
    t('games.wendao.beastLure.wood'),
    t('games.wendao.beastLure.water'),
    t('games.wendao.beastLure.fire'),
    t('games.wendao.beastLure.earth'),
  ];
  const canSubmit = !locked && !view.full && recipe.length === 4;
  const toggle = (n) =>
    setRecipe((prev) => {
      if (prev.includes(n)) return prev.filter((v) => n !== v);
      return prev.length < 4 ? [...prev, n] : prev;
    });

  return (
    <>
      <p>{t('games.wendao.beastLure.rules')}</p>
      <div className='wd-lure-body'>
        <div className='wd-lure-kit'>
          <div className='wd-lure-line'>
            <strong>{t('games.wendao.beastLure.tray')}</strong>
            <button
              type='button'
              className='wd-lure-clear'
              disabled={locked || !recipe.length}
              onClick={() => setRecipe([])}
            >
              {t('games.wendao.beastLure.clear')}
            </button>
          </div>
          <div
            className='wd-lure-tray'
            role='group'
            aria-label={t('games.wendao.beastLure.tray')}
          >
            {[0, 1, 2, 3].map((slot) => {
              const n = recipe[slot];
              return (
                <button
                  type='button'
                  key={slot}
                  data-slot={slot}
                  data-element={n}
                  aria-label={
                    n == null
                      ? t('games.wendao.beastLure.empty', { n: slot + 1 })
                      : t('games.wendao.beastLure.remove', {
                          n: slot + 1,
                          name: names[n],
                        })
                  }
                  disabled={locked || n == null}
                  onClick={() => toggle(n)}
                >
                  <small aria-hidden='true'>{slot + 1}</small>
                  {n != null ? (
                    <LureTile index={n} name={names[n]} />
                  ) : (
                    <span aria-hidden='true'>＋</span>
                  )}
                </button>
              );
            })}
          </div>
          <div
            className='wd-lure-tiles'
            role='group'
            aria-label={t('games.wendao.beastLure.palette')}
          >
            {names.map((name, n) => (
              <button
                type='button'
                key={n}
                data-element={n}
                aria-pressed={recipe.includes(n)}
                disabled={
                  locked || (recipe.length === 4 && !recipe.includes(n))
                }
                onClick={() => toggle(n)}
              >
                <LureTile index={n} name={name} />
              </button>
            ))}
          </div>
          <div className='wd-lure-actions'>
            <button
              type='button'
              disabled={!canSubmit || view.probes.length >= 3}
              onClick={() => submit('probe', recipe)}
            >
              {t('games.wendao.beastLure.probe')}
            </button>
            <button
              type='button'
              disabled={!canSubmit}
              onClick={() => submit('settle', recipe)}
            >
              {t('games.wendao.beastLure.settle')}
            </button>
          </div>
        </div>
        <div className='wd-lure-notes' aria-live='polite'>
          <strong>
            {t('games.wendao.beastLure.history', { n: view.probes.length })}
          </strong>
          <ol>
            {view.probes.map((p, i) => (
              <li key={i}>
                <div>{p.recipe.map((n) => names[n]).join(' → ')}</div>
                <span data-match={p.matched}>
                  {t('games.wendao.beastLure.feedback', {
                    exact: p.exact,
                    misplaced: p.misplaced,
                  })}
                </span>
              </li>
            ))}
          </ol>
          {view.probes.some((p) => p.matched) && (
            <strong>{t('games.wendao.beastLure.matched')}</strong>
          )}
          <p>{t('games.wendao.beastLure.grades')}</p>
        </div>
      </div>
    </>
  );
}

function LureReport({ view }) {
  const { t } = useTranslation();
  const labels = {
    supreme: t('games.wendao.beastLure.supreme'),
    refined: t('games.wendao.beastLure.refined'),
    steady: t('games.wendao.beastLure.steady'),
  };
  return (
    <div className='wd-lure-report' role='status'>
      <span>{t('games.wendao.beastLure.report', { day: view.day })}</span>
      <strong>{labels[view.tier]}</strong>
      <p>{t('games.wendao.beastLure.reward', view.reward)}</p>
    </div>
  );
}

function LureSession({ userId, get, post, onRefresh, busy, pending }) {
  const { t } = useTranslation();
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const session = useRef(null);
  const confirmed = useRef(null);
  const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / dayMs));

  useLayoutEffect(() => {
    if (expired) return;
    const abort = new AbortController();
    const { signal } = abort;
    const config = { signal, timeout: 15000 };
    const expires = (epoch + 1) * dayMs;
    let timer;
    // API 在发请求时读取本地账号。跨标签页的 storage 通知可能晚于点击或回包。
    const ownsSession = () => {
      if (signal.aborted) return false;
      if (readGameStorage('user').value?.id === userId) return true;
      abort.abort();
      clearTimeout(timer);
      pending.current = '';
      setExpired(true);
      return false;
    };
    const current = {
      locked: false,
      reconnect: false,
      async run(kind, recipe) {
        const start = confirmed.current;
        if (current.locked || Date.now() >= expires || !ownsSession()) return;
        if (
          kind &&
          (!start ||
            start.done ||
            start.full ||
            !validRecipe(recipe) ||
            (kind === 'probe' && start.probes.length >= 3))
        )
          return;
        current.locked = true;
        setLoading(true);
        setError('');
        const active = () => Date.now() < expires && ownsSession();
        try {
          let next;
          if (kind) {
            const body = {
              expected_day: start.day,
              recipe,
              request_id: [
                'lure',
                start.day,
                kind,
                start.probes.length,
                recipe.join(''),
              ].join(':'),
            };
            if (kind === 'settle') pending.current = start.day;
            try {
              const response = await post(path + '/' + kind, body, config);
              if (!active()) return;
              const result = response.data?.beast_lure_result;
              if (
                validView(result, start) &&
                result.day === start.day &&
                (kind === 'settle'
                  ? result.done
                  : !result.done &&
                    !response.data.replayed &&
                    result.probes.length === start.probes.length + 1 &&
                    result.probes.at(-1).recipe.join() === recipe.join())
              )
                next = result;
            } catch {
              // 回包丢失时仅回读。玩家重试同一步仍带原编号。
            }
          }
          if (!active()) return;
          if (!next) {
            const response = await get(path, t, config);
            if (!active()) return;
            next = response.data;
            if (!validView(next, start)) {
              setError(t('games.wendao.beastLure.retry'));
              return;
            }
            if (
              kind &&
              next.day === start.day &&
              !next.done &&
              !next.full &&
              (kind === 'settle' || next.probes.length === start.probes.length)
            ) {
              setError(t('games.wendao.beastLure.retry'));
            }
          }
          confirmed.current = next;
          setView(next);
          if (pending.current && (next.done || next.day > pending.current)) {
            const synced = await onRefresh?.({ signal });
            if (!active()) return;
            if (synced === false) setError(t('同步失败，请重试'));
            else pending.current = '';
          }
        } catch {
          if (active()) setError(t('games.wendao.beastLure.retry'));
        } finally {
          if (!signal.aborted) {
            current.locked = false;
            setLoading(false);
            if (current.reconnect) {
              current.reconnect = false;
              void current.run();
            }
          }
        }
      },
    };
    session.current = current;
    const refresh = () => {
      if (current.locked) current.reconnect = true;
      else void current.run();
    };
    const rollover = () => {
      clearTimeout(timer);
      if (signal.aborted) return;
      const time = Date.now();
      if (time >= expires) {
        abort.abort();
        confirmed.current = null;
        setView(null);
        setEpoch(Math.floor(time / dayMs));
        return;
      }
      timer = setTimeout(rollover, expires - time);
    };
    const checkOwner = (event) => {
      if (event.key === 'user' || event.key === null) ownsSession();
    };
    rollover();
    refresh();
    globalThis.window?.addEventListener?.('online', refresh);
    globalThis.window?.addEventListener?.('storage', checkOwner);
    globalThis.document?.addEventListener?.('visibilitychange', rollover);
    return () => {
      abort.abort();
      clearTimeout(timer);
      globalThis.window?.removeEventListener?.('online', refresh);
      globalThis.window?.removeEventListener?.('storage', checkOwner);
      globalThis.document?.removeEventListener?.('visibilitychange', rollover);
      session.current = null;
    };
  }, [epoch, expired, get, post, onRefresh, pending, t, userId]);

  if (expired) return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  const seals = [
    t('games.wendao.beastLure.first'),
    t('games.wendao.beastLure.friend'),
    t('games.wendao.beastLure.kin'),
  ];
  const submit = (kind, recipe) => {
    if (!busy && confirmed.current === view)
      return session.current?.run(kind, recipe);
  };
  return (
    <div className='wd-lure-session' aria-busy={loading}>
      {view &&
        (view.done ? (
          <LureReport view={view} />
        ) : (
          <LureBox
            key={view.day}
            view={view}
            locked={busy || loading}
            submit={submit}
          />
        ))}
      {loading && <p role='status'>{t('games.wendao.beastLure.loading')}</p>}
      {view?.full && <p role='alert'>{t('games.wendao.beastLure.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' onClick={() => session.current?.run()}>
          {t('games.wendao.beastLure.refresh')}
        </button>
      )}
      {view && (
        <div className='wd-lure-seals'>
          <strong>
            {t('games.wendao.beastLure.seals', { n: view.solves })}
          </strong>
          {view.milestones.map(({ at, lit }, i) => (
            <span key={at} data-lit={lit}>
              <span aria-hidden='true'>{lit ? '◆' : '◇'}</span> {seals[i]} ·{' '}
              {at}{' '}
              {lit
                ? t('games.wendao.beastLure.lit')
                : t('games.wendao.beastLure.locked')}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// 折叠时只保留开关和待同步标记，读盘、换日与联网监听随食盒一起卸载。
function LurePanel({ userId, get, post, onRefresh, busy, solves }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const pending = useRef('');
  return (
    <section className='wd-lure'>
      <button
        type='button'
        className='wd-lure-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((prev) => !prev)}
      >
        <strong>
          <span aria-hidden='true'>🐾</span> {t('games.wendao.beastLure.title')}
        </strong>
        <span>
          {!open && Number.isSafeInteger(solves) && solves > 0
            ? t('games.wendao.beastLure.seals', { n: solves })
            : t('games.wendao.beastLure.daily')}
        </span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <LureSession
            userId={userId}
            get={get}
            post={post}
            onRefresh={onRefresh}
            busy={busy}
            pending={pending}
          />
        )}
      </div>
    </section>
  );
}

const BeastLureCard = React.memo(function BeastLureCard(props) {
  const account = React.useContext(UserContext)?.[0];
  const userId = account?.user?.id;
  if (account && !userId) return null;
  return <LurePanel key={userId} {...props} userId={userId} />;
});

export default BeastLureCard;
