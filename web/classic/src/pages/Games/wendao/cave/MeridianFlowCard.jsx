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
import { MERIDIAN_CHANNELS, MERIDIAN_IDS } from './meridian_codex';
import './meridian_flow.css';

const channels = MERIDIAN_CHANNELS.map((ends) =>
  ends.map((id) => MERIDIAN_IDS.indexOf(id)),
);
const points = [
  [160, 280],
  [160, 40],
  [82, 160],
  [238, 160],
  [38, 64],
  [282, 64],
  [38, 256],
  [282, 256],
];
const edgeOf = (a, b) =>
  channels.findIndex(([x, y]) => (a === x && b === y) || (a === y && b === x));
const valueOf = (view, edge) =>
  view.weights[edge] + (view.resonance.includes(edge) ? view.bonus : 0);
const gradeOf = (view, score) =>
  score >= view.best_score
    ? 'supreme'
    : score >= view.good_score
      ? 'fine'
      : 'plain';

function pathScore(view, path) {
  if (
    !Array.isArray(path) ||
    path[0] !== view.start ||
    new Set(path).size !== path.length
  )
    return null;
  let score = 0;
  for (let i = 1; i < path.length; i++) {
    const edge = edgeOf(path[i - 1], path[i]);
    if (edge < 0) return null;
    score += valueOf(view, edge);
  }
  return score;
}

function utcDay(ms) {
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

// 迟到的读盘不得覆盖终局。只显示能在原盘复算、且与实际品阶奖励一致的战报。
function followsBoard(v, previous, earliest) {
  if (
    !v ||
    typeof v.day !== 'string' ||
    !v.day ||
    utcDay(Date.parse(v.day)) !== v.day ||
    v.day < earliest ||
    ![4, 5, 6, 7].includes(v.start) ||
    !Array.isArray(v.weights) ||
    v.weights.length !== 14 ||
    !v.weights.every((n) => Number.isInteger(n) && n >= 1 && n <= 6) ||
    !Array.isArray(v.resonance) ||
    v.resonance.length !== 2 ||
    v.resonance[0] === v.resonance[1] ||
    !v.resonance.every((n) => Number.isInteger(n) && n >= 0 && n < 14) ||
    v.bonus !== 3 ||
    !Number.isInteger(v.best_score) ||
    !Number.isInteger(v.good_score) ||
    v.good_score <= 7 ||
    v.good_score >= v.best_score ||
    v.best_score > 48 ||
    !Number.isSafeInteger(v.solves) ||
    v.solves < 0 ||
    !Array.isArray(v.milestones) ||
    v.milestones.length !== 4 ||
    !v.milestones.every(
      (m, i) => m?.at === [1, 3, 7, 15][i] && m.lit === v.solves >= m.at,
    ) ||
    v.solution !== undefined ||
    v.best_path !== undefined ||
    v.seed !== undefined
  )
    return false;
  if (previous) {
    if (v.day < previous.day || v.solves < previous.solves) return false;
    if (
      v.day === previous.day &&
      (v.start !== previous.start ||
        v.weights.join() !== previous.weights.join() ||
        v.resonance.join() !== previous.resonance.join() ||
        v.best_score !== previous.best_score ||
        v.good_score !== previous.good_score ||
        v.solves !==
          previous.solves + Number(!previous.done && v.grade === 'supreme') ||
        (previous.done &&
          (!v.done ||
            !Array.isArray(v.path) ||
            v.path.join() !== previous.path.join())))
    )
      return false;
  }
  if (v.done === false) {
    return [
      'path',
      'score',
      'min_score',
      'grade',
      'reward',
      'reference_path',
    ].every((key) => v[key] === undefined);
  }
  if (
    v.done !== true ||
    v.path?.length !== 8 ||
    v.reference_path?.length !== 8 ||
    !Number.isInteger(v.score) ||
    v.score > v.best_score ||
    (v.min_score !== undefined &&
      (!Number.isInteger(v.min_score) ||
        v.min_score < 7 ||
        v.min_score >= v.good_score ||
        v.min_score > v.score)) ||
    pathScore(v, v.path) !== v.score ||
    pathScore(v, v.reference_path) !== v.best_score ||
    (v.grade === 'supreme' && v.solves === 0) ||
    v.grade !== gradeOf(v, v.score)
  )
    return false;
  const [stone, ore] = { supreme: [60, 18], fine: [36, 10], plain: [18, 5] }[
    v.grade
  ];
  return v.reward?.stone === stone && v.reward?.ore === ore;
}

function FlowBoard({ view, locked, inBattle, onSubmit }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState([view.start]);
  const [review, setReview] = useState(false);
  const { done, reward, reference_path: reference } = view;
  const path = done ? (review ? reference : view.path) : draft;
  const current = path.at(-1);
  const back = path.at(-2);
  const names = MERIDIAN_IDS.map((id) =>
    t(`wendao.meridianResonance.node.${id}`),
  );
  const describe = (route) => route.map((n) => names[n]).join(' → ');
  const traversed = path.slice(1).map((node, i) => edgeOf(path[i], node));
  const adjacent = channels.map(
    ([a, b]) =>
      (a === current && !path.includes(b)) ||
      (b === current && !path.includes(a)),
  );
  const score = pathScore(view, path);
  const undo = () => setDraft(path.slice(0, -1));
  return (
    <>
      <div className='wd-flow-stats' role='status'>
        <strong>{t('games.wendao.meridianFlow.score', { n: score })}</strong>
        <span>
          {t('games.wendao.meridianFlow.good', { n: view.good_score })}
        </span>
        <span>
          {t('games.wendao.meridianFlow.best', { n: view.best_score })}
        </span>
      </div>
      <div className='wd-flow-play'>
        <div
          className='wd-flow-chart'
          role='group'
          aria-label={t('games.wendao.meridianFlow.chart')}
        >
          <svg viewBox='0 0 320 320' aria-hidden='true'>
            <g className='wd-flow-orbits' fill='none'>
              <circle cx='160' cy='160' r='110' strokeDasharray='1 5' />
              <circle cx='160' cy='160' r='136' />
              <circle cx='160' cy='160' r='142' strokeDasharray='2 8' />
              <path d='M160 14 306 160 160 306 14 160Z' />
            </g>
            {channels.map(([a, b], i) => {
              const [x1, y1] = points[a],
                [x2, y2] = points[b];
              const tide = view.resonance.includes(i);
              const status = traversed.includes(i)
                ? 'is-used'
                : adjacent[i]
                  ? 'is-next'
                  : '';
              return (
                <line
                  key={i}
                  data-edge={i}
                  className={`wd-flow-edge ${status} ${tide ? 'is-tide' : ''}`}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                />
              );
            })}
            {channels.map(([a, b], i) => {
              const [x1, y1] = points[a],
                [x2, y2] = points[b];
              // 中轴和横轴交叉处错开放置两枚权重。
              const x = i === 5 ? 132 : (x1 + x2) / 2;
              const y = i === 4 ? 120 : (y1 + y2) / 2;
              const tide = view.resonance.includes(i);
              return (
                <g
                  key={i}
                  transform={`translate(${x} ${y})`}
                  className={`wd-flow-weight ${tide ? 'is-tide' : ''} ${adjacent[i] ? 'is-next' : ''}`}
                >
                  {tide ? (
                    <path d='M0 -15 15 0 0 15 -15 0Z' />
                  ) : (
                    <circle r='11' />
                  )}
                  <text textAnchor='middle' y='5'>
                    {view.weights[i]}
                  </text>
                </g>
              );
            })}
          </svg>
          {points.map(([x, y], node) => {
            const order = path.indexOf(node) + 1;
            const edge = edgeOf(current, node);
            const next = adjacent[edge];
            const canBack = !done && node === back;
            const label = [names[node]];
            if (node === view.start)
              label.push(t('games.wendao.meridianFlow.start'));
            if (node === current)
              label.push(t('games.wendao.meridianFlow.current'));
            if (next) label.push('+' + valueOf(view, edge));
            if (canBack) label.push(t('games.wendao.meridianFlow.undo'));
            return (
              <button
                key={node}
                type='button'
                data-node={node}
                className={`wd-flow-node ${node === view.start ? 'is-start' : ''} ${node === current ? 'is-current' : ''} ${next ? 'is-next' : ''}`}
                style={{ left: x / 3.2 + '%', top: y / 3.2 + '%' }}
                aria-label={label.join(' · ')}
                aria-pressed={order > 0}
                aria-current={node === current ? 'step' : undefined}
                disabled={done || locked || (!next && !canBack)}
                onClick={() => {
                  if (done || locked) return;
                  if (canBack) undo();
                  else if (next) setDraft([...path, node]);
                }}
              >
                <span>{names[node]}</span>
                {order > 0 && <b aria-hidden='true'>{order}</b>}
              </button>
            );
          })}
        </div>
        <div className='wd-flow-notes'>
          <p className='wd-flow-legend'>
            <span aria-hidden='true'>◆</span>{' '}
            {t('games.wendao.meridianFlow.tide', { n: view.bonus })}
          </p>
          {!done && (
            <p>
              {t('games.wendao.meridianFlow.rule', {
                start: names[view.start],
              })}
            </p>
          )}
          <p className='wd-flow-route' aria-live='polite'>
            <b>{path.length}/8</b> {describe(path)}
          </p>
          {done ? (
            <div className='wd-flow-report' role='status'>
              <strong>
                {t(`games.wendao.meridianFlow.grade.${view.grade}`)} ·{' '}
                {view.score}
              </strong>
              {view.min_score !== undefined && (
                <p>
                  {t('games.wendao.meridianFlow.range', {
                    min: view.min_score,
                    max: view.best_score,
                  })}
                </p>
              )}
              <p>
                {t('games.wendao.meridianFlow.reward', {
                  stone: reward.stone,
                  ore: reward.ore,
                })}
              </p>
              <p>
                {t('games.wendao.meridianFlow.reference', {
                  path: describe(reference),
                })}
              </p>
              <button
                type='button'
                aria-pressed={review}
                onClick={() => setReview(!review)}
              >
                {review
                  ? t('games.wendao.meridianFlow.mine')
                  : t('games.wendao.meridianFlow.review')}
              </button>
            </div>
          ) : (
            <>
              {path.length < 8 && !adjacent.some(Boolean) && (
                <p role='status'>{t('games.wendao.meridianFlow.stuck')}</p>
              )}
              {inBattle && (
                <p role='status'>{t('games.wendao.meridianFlow.battle')}</p>
              )}
              <div className='wd-flow-actions'>
                <button
                  type='button'
                  disabled={locked || path.length === 1}
                  onClick={undo}
                >
                  <Undo2 size={15} aria-hidden='true' />
                  {t('games.wendao.meridianFlow.undo')}
                </button>
                <button
                  type='button'
                  disabled={locked || path.length === 1}
                  onClick={() => setDraft([view.start])}
                >
                  <RotateCcw size={15} aria-hidden='true' />
                  {t('games.wendao.meridianFlow.reset')}
                </button>
                <button
                  type='button'
                  disabled={locked || inBattle || path.length !== 8}
                  className='wd-flow-submit'
                  onClick={() => onSubmit(path)}
                >
                  {t('games.wendao.meridianFlow.submit')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <div className='wd-flow-marks'>
        <span>
          {t('games.wendao.meridianFlow.progress', { n: view.solves })}
        </span>
        {view.milestones.map(({ at, lit }) => {
          const label = lit
            ? t('games.wendao.meridianFlow.unlocked', { n: at })
            : t('games.wendao.meridianFlow.locked', { n: at });
          return (
            <b
              key={at}
              role='img'
              title={label}
              aria-label={label}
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

const MeridianFlowCard = React.memo(function MeridianFlowCard({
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
  const submittedDay = useRef('');
  const reconnected = useRef(false);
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

  // 仅在本机 UTC 日和服务端盘面对齐后才用本机判断跨日，避免时差导致误封。
  const advance = useCallback(
    (day) => {
      if (day > earliest.current && utcDay(Date.parse(day)) === day)
        earliest.current = day;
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

  const request = useCallback(
    async (path) => {
      if (
        !mounted.current ||
        active.current ||
        (path &&
          (busy ||
            inBattle ||
            !view ||
            view.done ||
            path.length !== 8 ||
            pathScore(view, path) === null))
      )
        return;
      const controller = new AbortController();
      const { signal } = controller;
      active.current = controller;
      setPending(true);
      setError('');
      const failed = t('games.wendao.meridianFlow.failed');
      try {
        let message, fresh;
        const expired = advance(serverDay);
        if (path && !expired) {
          const body = {
            expected_day: view.day,
            path,
            request_id: `flow:${view.day}:${path.join('')}`,
          };
          let reply;
          submittedDay.current = view.day;
          try {
            reply = await settle(body, t);
          } catch {
            // 写入可能已经成功，只读核对，不能再次发奖。
          }
          if (signal.aborted) return;
          const data = reply?.data;
          const live = data?.meridian_flow;
          const result = data?.meridian_flow_result;
          const replyDay = Number.isSafeInteger(data?.hero?.now)
            ? utcDay(data.hero.now * 1000)
            : '';
          advance(replyDay);
          if (
            followsBoard(live, view, earliest.current) &&
            live.day > view.day
          ) {
            fresh = live;
          } else if (
            live === undefined &&
            replyDay === view.day &&
            followsBoard(result, view, earliest.current) &&
            result.day === view.day &&
            result.done &&
            result.path.join() === path.join()
          ) {
            submittedDay.current = '';
            setView(result);
            onUpdate?.(data);
            return;
          }
          if (reply?.auth || reply?.limited) {
            submittedDay.current = '';
            setError(reply.error || failed);
            return;
          }
          if (!reply?.network) message = reply?.error;
        }
        if (!fresh) {
          const readDay = utcDay(Date.now());
          reconnected.current = false;
          let reply = await load(t, { signal });
          if (signal.aborted) return;
          // 首次读盘跨日、或联网通知早于断网回包时，最多补读一次。
          const crossed =
            reply?.data?.day === readDay && readDay < utcDay(Date.now());
          if (crossed || (reconnected.current && reply?.network)) {
            if (crossed) {
              aligned.current = true;
              advance(serverDay);
            }
            reply = await load(t, { signal });
            if (signal.aborted) return;
          }
          fresh = reply?.data;
          if (fresh?.day === readDay) aligned.current = true;
          advance(serverDay);
          if (!followsBoard(fresh, view, earliest.current)) {
            setError(message || (!reply?.network && reply?.error) || failed);
            return;
          }
        }
        earliest.current = fresh.day;
        aligned.current = fresh.day === utcDay(Date.now());
        setView(fresh);
        if (
          (view && !view.done && fresh.done) ||
          (submittedDay.current &&
            (fresh.done || fresh.day > submittedDay.current))
        ) {
          // 带信号的同步会等待写入前的在途心跳。同步失败时下次读盘继续校准库房。
          const synced = await onRecover?.({ signal });
          if (!signal.aborted && synced !== false) submittedDay.current = '';
        } else if (path && !fresh.done && fresh.day === view.day) {
          setError(message || failed);
        }
      } catch {
        if (!signal.aborted) setError(failed);
      } finally {
        if (active.current === controller) {
          active.current = null;
          setPending(false);
        }
      }
    },
    [
      advance,
      busy,
      inBattle,
      load,
      onRecover,
      onUpdate,
      serverDay,
      settle,
      t,
      view,
    ],
  );

  // 换日立即撤掉旧盘。只有读取带取消信号，已送出的写入可由服务器正常完成。
  useLayoutEffect(() => {
    const rollover = (day) => {
      const staleRead = !view && active.current && day > earliest.current;
      if (!advance(day) && !staleRead) return;
      active.current?.abort();
      active.current = null;
      setPending(false);
      setError('');
      if (open) request();
    };
    rollover(serverDay);
    const refresh = () => {
      if (active.current) reconnected.current = true;
      else request();
    };
    const target = globalThis.window;
    if (open) target?.addEventListener?.('online', refresh);
    let timer;
    const now = Date.now();
    if (view?.day === utcDay(now)) {
      timer = setTimeout(
        () => rollover(utcDay(Date.now())),
        Date.parse(view.day) + 86400000 - now,
      );
    }
    return () => {
      clearTimeout(timer);
      target?.removeEventListener?.('online', refresh);
    };
  }, [advance, open, request, serverDay, view]);

  const title = t('games.wendao.meridianFlow.title');
  return (
    <section className='wd-flow' aria-label={title} aria-busy={pending}>
      <button
        type='button'
        className='wd-flow-toggle'
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) return request();
        }}
      >
        <span aria-hidden='true'>⚡</span>
        <span>
          <strong>{title}</strong>
          <small>{t('games.wendao.meridianFlow.daily')}</small>
        </span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div hidden={!open} className='wd-flow-body'>
        {view && view.day >= serverDay && (
          <FlowBoard
            key={view.day}
            view={view}
            locked={pending || busy}
            inBattle={inBattle}
            onSubmit={request}
          />
        )}
        {pending && (
          <p role='status'>{t('games.wendao.meridianFlow.checking')}</p>
        )}
        {error && <p role='alert'>{error}</p>}
        <div className='wd-flow-footer'>
          <span>{view?.day}</span>
          <button type='button' disabled={pending} onClick={() => request()}>
            {t('games.wendao.meridianFlow.refresh')}
          </button>
        </div>
      </div>
    </section>
  );
});

export default MeridianFlowCard;
