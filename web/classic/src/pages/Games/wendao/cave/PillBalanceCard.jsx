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
import { ChevronDown, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { gameContextUserId } from '../../common/gameStorage';
import { dailyPuzzleTransport } from '../world/qi_slide';
import { useDailySeal } from '../journey/useDailySeal';
import {
  canWeigh,
  pillBalancePuzzle,
  pillCandidates,
  pills,
} from './pill_balance';
import './pill_balance.css';

async function defaultGet(url, t, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
}

async function defaultPost(url, body, config, active) {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
}

const numbers = (indices) => indices.map((n) => n + 1).join(' · ') || '—';

function Scales({ left, right, result }) {
  const { t } = useTranslation();
  return (
    <div className='cv-balance-scale' data-result={result}>
      <svg
        viewBox='0 0 260 112'
        aria-hidden='true'
        fill='none'
        stroke='currentColor'
        strokeWidth='2'
        strokeLinejoin='round'
        strokeLinecap='round'
      >
        <path d='M88 102h84M100 102l8-8h44l8 8M114 94l16-72 16 72M130 50v29' />
        <path d='M108 14q22-13 44 0M113 13l2 4m15-10v5m17 1-2 4' />
        <g className='cv-balance-beam'>
          <path
            d='M48 32q41 6 82-5 41 11 82 5l-5 6q-41 1-77-5-36 6-77 5Z'
            fill='currentColor'
          />
          <path d='M130 32V13' />
          {[left, right].map((pan, i) => {
            const x = i ? 212 : 48;
            return (
              <g key={i} transform={`translate(${x} 32)`}>
                <g className='cv-balance-pan'>
                  <circle r='3' fill='var(--pb-paper)' />
                  <path d='M0 4l-32 40h64ZM0 4v40' strokeWidth='1.5' />
                  <path
                    d='M-34 44h68q-9 13-34 13t-34-13Z'
                    fill='var(--pb-wash)'
                  />
                  {pan.map((n, j) => (
                    <circle
                      key={n}
                      cx={(j - (pan.length - 1) / 2) * 12}
                      cy='38'
                      r='5'
                      fill='currentColor'
                    />
                  ))}
                </g>
              </g>
            );
          })}
        </g>
        <circle cx='130' cy='32' r='8' fill='var(--pb-paper)' />
        <path d='M130 28l4 4-4 4-4-4Z' fill='currentColor' />
      </svg>
      <div className='cv-balance-pans'>
        <span>
          {t('games.wendao.pillBalance.left')}
          <b>{numbers(left)}</b>
        </span>
        <span>
          {t('games.wendao.pillBalance.right')}
          <b>{numbers(right)}</b>
        </span>
      </div>
    </div>
  );
}

function BalanceBoard({ view, locked, submit, focusTarget }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(null);
  const step = view.probes.length;
  // 只有服务器确认新读数才清空盘面，超时或重新读到同一步都保留选择。
  const current =
    draft?.step === step
      ? draft
      : {
          step,
          mode: step === 2 ? 'pick' : 'left',
          left: [],
          right: [],
          pick: null,
        };
  const { mode, left, right, pick } = current;
  const choosing = mode === 'pick';
  const candidates = pillCandidates(view.probes);
  const last = view.probes.at(-1);
  const showLast =
    last && (view.done || choosing || (!left.length && !right.length));
  const ready = choosing ? pick !== null : canWeigh(current, view.probes);
  const labels = {
    left: t('games.wendao.pillBalance.left'),
    right: t('games.wendao.pillBalance.right'),
    pick: t('games.wendao.pillBalance.pick', { keySeparator: false }),
    tray: t('games.wendao.pillBalance.tray'),
  };

  function place(n) {
    if (locked) return;
    if (choosing) {
      setDraft({ ...current, pick: n === pick ? null : n });
      return;
    }
    const other = mode === 'left' ? 'right' : 'left';
    const pan = current[mode];
    if (!pan.includes(n) && pan.length >= 4) return;
    setDraft({
      ...current,
      [mode]: pan.includes(n) ? pan.filter((p) => p !== n) : [...pan, n],
      [other]: current[other].filter((p) => p !== n),
    });
  }

  function navigate(event) {
    const buttons = event.currentTarget.querySelectorAll('button');
    const i = Array.from(buttons).indexOf(event.target);
    const next = {
      __proto__: null,
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i - 3,
      ArrowDown: i + 3,
      Home: 0,
      End: 8,
    }[event.key];
    if (next === undefined || i < 0) return;
    event.preventDefault();
    buttons[(next + 9) % 9].focus();
  }

  return (
    <div className='cv-balance-board'>
      {(!view.done || last) && (
        <div className='cv-balance-display'>
          <Scales {...(showLast ? last : { left, right })} />
          <p>
            {showLast
              ? t('games.wendao.pillBalance.last')
              : t('games.wendao.pillBalance.draft')}
          </p>
        </div>
      )}
      {!view.done && (
        <div className='cv-balance-kit'>
          {step < 2 && (
            <div
              className='cv-balance-modes'
              role='group'
              aria-label={t('games.wendao.pillBalance.mode')}
            >
              {['left', 'right', 'pick'].map((key) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={mode === key}
                  disabled={locked}
                  onClick={() => setDraft({ ...current, mode: key })}
                >
                  {labels[key]}
                </button>
              ))}
            </div>
          )}
          <p className='cv-balance-tip'>
            {choosing
              ? t('games.wendao.pillBalance.choose')
              : t('games.wendao.pillBalance.place', { side: labels[mode] })}
          </p>
          <div
            className='cv-balance-pills'
            role='group'
            aria-label={t('games.wendao.pillBalance.pills')}
            onKeyDown={navigate}
          >
            {pills.map((n) => {
              const location = choosing
                ? pick === n
                  ? 'pick'
                  : 'tray'
                : left.includes(n)
                  ? 'left'
                  : right.includes(n)
                    ? 'right'
                    : 'tray';
              const blocked =
                !choosing && current[mode].length === 4 && mode !== location;
              return (
                <button
                  type='button'
                  key={n}
                  ref={n === candidates[0] ? focusTarget : null}
                  aria-label={t('games.wendao.pillBalance.pill', {
                    n: n + 1,
                    where: labels[location],
                  })}
                  aria-pressed={location === mode}
                  data-location={location}
                  aria-disabled={blocked || undefined}
                  disabled={locked}
                  onClick={() => place(n)}
                >
                  <span aria-hidden='true'>
                    {location === 'left' ? '◀' : ''}
                  </span>
                  <b>{n + 1}</b>
                  <span aria-hidden='true'>
                    {location === 'right'
                      ? '▶'
                      : location === 'pick'
                        ? '✓'
                        : ''}
                  </span>
                </button>
              );
            })}
          </div>
          {!choosing &&
            left.length > 0 &&
            left.length === right.length &&
            !ready && (
              <p role='alert'>{t('games.wendao.pillBalance.repeat')}</p>
            )}
          <div className='cv-balance-actions'>
            {!choosing && (
              <button
                type='button'
                disabled={locked || (!left.length && !right.length)}
                onClick={(event) => {
                  setDraft({ ...current, left: [], right: [] });
                  if (event?.detail === 0) focusTarget.current?.focus();
                }}
              >
                {t('games.wendao.pillBalance.clear')}
              </button>
            )}
            <button
              type='button'
              className='cv-balance-submit'
              disabled={locked || !ready}
              onClick={(event) => {
                if (locked || !ready) return;
                submit(choosing ? { pick } : { left, right }, event);
              }}
            >
              {choosing
                ? pick === null
                  ? labels.pick
                  : t('games.wendao.pillBalance.settle', { n: pick + 1 })
                : t('games.wendao.pillBalance.probe', { n: 2 - step })}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BalanceSession(props) {
  const { t } = useTranslation();
  const submitter = useRef(null);
  const focused = useRef(null);
  const waiting = useRef(null);
  const focusTarget = useRef(null);
  const { get, post } = props;
  const transport = useMemo(
    () => dailyPuzzleTransport(get, post, pillBalancePuzzle.result),
    [get, post],
  );
  const { view, loading, error, expired, session } = useDailySeal(
    { ...props, ...transport },
    pillBalancePuzzle,
    t('games.wendao.pillBalance.retry'),
  );
  useLayoutEffect(() => {
    const submitted = submitter.current;
    const button = submitted ?? focused.current;
    if (!button) return;
    const { body, activeElement } = button.ownerDocument;
    // UTC rollover may remove the board before the next GET settles.
    if (!expired && (loading || props.busy || (!view && !error))) {
      if (
        !view &&
        loading &&
        waiting.current &&
        activeElement === body &&
        !button.isConnected
      ) {
        submitter.current = null;
        focused.current = waiting.current;
        waiting.current.focus();
      }
      return;
    }
    submitter.current = null;
    if (activeElement !== body && activeElement !== button) {
      focused.current = null;
      return;
    }
    if ((!submitted || error) && button.isConnected && !button.disabled) {
      button.focus();
    } else {
      focusTarget.current?.focus();
    }
  }, [view, loading, expired, error, props.busy]);

  if (expired)
    return (
      <p role='alert' tabIndex={-1} ref={focusTarget}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  const results = {
    left: t('games.wendao.pillBalance.heavyLeft'),
    right: t('games.wendao.pillBalance.heavyRight'),
    balanced: t('games.wendao.pillBalance.balanced'),
  };
  return (
    <div
      className='cv-balance-session'
      aria-busy={loading}
      onFocusCapture={(event) => {
        focused.current = event.target;
      }}
      onBlurCapture={(event) => {
        // 后台读盘会暂时禁用控件。只有主动离开时才放弃恢复焦点。
        if (event.relatedTarget) focused.current = null;
      }}
    >
      {view && !view.done && <p>{t('games.wendao.pillBalance.rules')}</p>}
      {view && !view.full && (
        <BalanceBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          focusTarget={focusTarget}
          submit={(move, event) => {
            if (props.confirmed.current !== view) return;
            submitter.current =
              event?.detail === 0 ? event.currentTarget : null;
            void session.current?.(move);
          }}
        />
      )}
      <div className='cv-balance-notes' aria-live='polite' aria-atomic='true'>
        {view && (
          <>
            <strong>
              {t('games.wendao.pillBalance.history', { n: view.probes.length })}
            </strong>
            <ol>
              {view.probes.map((p, i) => (
                <li key={i}>
                  {t('games.wendao.pillBalance.record', {
                    left: numbers(p.left),
                    right: numbers(p.right),
                    result: results[p.result],
                  })}
                </li>
              ))}
            </ol>
            {view.done ? (
              <div
                className='cv-balance-report'
                tabIndex={-1}
                ref={focusTarget}
              >
                <strong>
                  {view.pick === view.target
                    ? t('games.wendao.pillBalance.hit')
                    : t('games.wendao.pillBalance.miss')}
                </strong>
                <p>
                  {t('games.wendao.pillBalance.reveal', {
                    day: view.day,
                    pick: view.pick + 1,
                    target: view.target + 1,
                  })}
                </p>
                <p>{t('games.wendao.pillBalance.reward', view.reward)}</p>
              </div>
            ) : (
              <p>
                {t('games.wendao.pillBalance.candidates', {
                  list: numbers(pillCandidates(view.probes)),
                })}
              </p>
            )}
          </>
        )}
      </div>
      {loading && (
        <p role='status' tabIndex={-1} ref={waiting}>
          {t('games.wendao.pillBalance.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.pillBalance.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (view?.full || error) && (
        <button
          type='button'
          ref={view?.full || !view ? focusTarget : null}
          onClick={(event) => {
            submitter.current =
              event?.detail === 0 ? event.currentTarget : null;
            void session.current?.();
          }}
        >
          {t('games.wendao.pillBalance.refresh')}
        </button>
      )}
    </div>
  );
}

function BalancePanel({
  userId,
  get = defaultGet,
  post = defaultPost,
  onRefresh,
  busy,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const confirmed = useRef(null);
  const pending = useRef('');
  const firstOpenEpoch = useRef(null);
  return (
    <section
      className='cv-balance'
      aria-label={t('games.wendao.pillBalance.title')}
    >
      <button
        type='button'
        className='cv-balance-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <Scale size={22} aria-hidden='true' />
        <strong>{t('games.wendao.pillBalance.title')}</strong>
        <span>{t('games.wendao.pillBalance.daily')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <BalanceSession
            {...{
              userId,
              get,
              post,
              onRefresh,
              busy,
              confirmed,
              pending,
              firstOpenEpoch,
            }}
          />
        )}
      </div>
    </section>
  );
}

const PillBalanceCard = React.memo(function PillBalanceCard(props) {
  const context = useContext(UserContext);
  const userId = gameContextUserId(context);
  if (context?.[0] && !userId) return null;
  return <BalancePanel key={userId} {...props} userId={userId ?? undefined} />;
});

export default PillBalanceCard;
