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
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  RefreshCw,
  Shield,
  Sword,
  Swords,
  Wind,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './arena_drill.css';

const cycle = [0, 2, 3, 1];
const icons = [Sword, Wind, Shield, Zap];
const emptySlots = [null, null, null];

function DrillCombo({ names, slots, arrange, locked, full }) {
  const { t } = useTranslation();
  const styles = [
    t('games.wendao.arenaDrill.heavy'),
    t('games.wendao.arenaDrill.evade'),
    t('games.wendao.arenaDrill.guard'),
    t('games.wendao.arenaDrill.fast'),
  ];
  return (
    <>
      <p>{t('games.wendao.arenaDrill.rules')}</p>
      <div
        className='sc-drill-forms'
        role='group'
        aria-label={t('games.wendao.arenaDrill.cycle')}
      >
        {cycle.map((move, index) => {
          const Icon = icons[move];
          const picked = slots.includes(move);
          const beats = t('games.wendao.arenaDrill.beats', {
            name: names[cycle[(index + 1) % 4]],
          });
          return (
            <button
              type='button'
              key={move}
              data-move={move}
              aria-pressed={picked}
              disabled={locked || picked || !slots.includes(null)}
              onClick={() => {
                const i = slots.indexOf(null);
                if (i >= 0 && !picked)
                  arrange(slots.map((value, j) => (j === i ? move : value)));
              }}
            >
              <Icon aria-hidden size={19} />
              <small>{styles[move]}</small>
              <strong>{names[move]}</strong>
              <small>{beats}</small>
            </button>
          );
        })}
      </div>
      <div className='sc-drill-stage'>
        <p>{t('games.wendao.arenaDrill.combo')}</p>
        <div className='sc-drill-trio'>
          {slots.map((move, i) => (
            <button
              type='button'
              key={i}
              data-slot={i}
              disabled={locked || move === null}
              aria-label={
                move === null
                  ? t('games.wendao.arenaDrill.empty', {
                      n: i + 1,
                    })
                  : t('games.wendao.arenaDrill.remove', {
                      n: i + 1,
                      name: names[move],
                    })
              }
              onClick={() =>
                arrange(slots.map((value, j) => (i === j ? null : value)))
              }
            >
              <small>{i + 1}</small>
              <strong>{move === null ? '＋' : names[move]}</strong>
            </button>
          ))}
        </div>
        <div className='sc-drill-trio'>
          {[
            [0, 1],
            [1, 2],
            [0, 2],
          ].map(([a, b]) => (
            <button
              type='button'
              className='sc-drill-swap'
              key={a + '-' + b}
              disabled={locked || (slots[a] === null && slots[b] === null)}
              aria-label={t('games.wendao.arenaDrill.swap', {
                a: a + 1,
                b: b + 1,
              })}
              onClick={() => {
                const next = [...slots];
                [next[a], next[b]] = [next[b], next[a]];
                arrange(next);
              }}
            >
              {a + 1}
              <ArrowLeftRight aria-hidden size={14} />
              {b + 1}
            </button>
          ))}
        </div>
      </div>
      <p>{t('games.wendao.arenaDrill.hints')}</p>
      {full && (
        <strong role='alert'>{t('games.wendao.arenaDrill.full')}</strong>
      )}
    </>
  );
}

function DrillReview({ view, names }) {
  const { t } = useTranslation();
  const result = view.final;
  return (
    <div className='sc-drill-review' role='status'>
      <strong>
        {result.exact}/3 ·{' '}
        {result.exact === 3
          ? t('games.wendao.arenaDrill.perfect')
          : result.exact === 2
            ? t('games.wendao.arenaDrill.break')
            : t('games.wendao.arenaDrill.practice')}
      </strong>
      <dl>
        <dt>{t('games.wendao.arenaDrill.enemy')}</dt>
        <dd>{view.enemy.map((move) => names[move]).join(' · ')}</dd>
        <dt>{t('games.wendao.arenaDrill.counters')}</dt>
        <dd>{view.counters.map((move) => names[move]).join(' · ')}</dd>
        <dt>{t('games.wendao.arenaDrill.final')}</dt>
        <dd>
          {result.combo.map((move, i) => (
            <span
              key={i}
              className={move === view.counters[i] ? 'is-exact' : ''}
            >
              {move === view.counters[i] ? '✓ ' : ''}
              {names[move]}
            </span>
          ))}
        </dd>
      </dl>
      <b>
        {t('games.wendao.arenaDrill.reward', {
          stone: view.reward.stone,
          essence: view.reward.essence,
          exp: view.reward.exp,
        })}
      </b>
    </div>
  );
}

const ArenaDrillCard = React.memo(function ArenaDrillCard({
  busy,
  load,
  submit,
  onReconciled,
}) {
  const { t } = useTranslation();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const [slots, setSlots] = useState(emptySlots);
  const [confirm, setConfirm] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(null);

  // UTC 换阵会由大厅换 key。同步取消旧读盘，写入仍由服务端按请求号完成。
  useLayoutEffect(() => () => inFlight.current?.abort(), []);

  const names = [
    t('games.wendao.arenaDrill.sword'),
    t('games.wendao.arenaDrill.step'),
    t('games.wendao.arenaDrill.shield'),
    t('games.wendao.arenaDrill.thrust'),
  ];
  const title = t('games.wendao.arenaDrill.title');
  const probes = view?.probes ?? [];
  const locked = busy || waiting || failed || view?.full || view?.done;
  const ready = !locked && !slots.includes(null);
  const tried = probes.some(({ combo }) =>
    combo.every((move, i) => move === slots[i]),
  );
  const canProbe = ready && !tried && probes.length < 2;

  const arrange = (next) => {
    setConfirm(false);
    setSlots(next);
  };

  // 试招回应仅含本次印记。重新读取完整战报，兼容多标签页、跨日和断网后重发。
  const update = useCallback(
    async (action) => {
      if (
        inFlight.current ||
        (action && !ready) ||
        (action === 'probe' && !canProbe)
      )
        return;
      const request = new AbortController();
      inFlight.current = request;
      const { signal } = request;
      setWaiting(true);
      setFailed(false);
      setConfirm(false);
      try {
        let reply;
        if (action) {
          try {
            reply = await submit(action, {
              combo: slots,
              expected_day: view.day,
            });
          } catch {
            // 写入可能已提交，继续查询战报；不自动用新编号重交。
          }
          if (signal.aborted) return;
        }
        const current = await load(signal);
        if (signal.aborted) return;
        if (!current?.day || current.day < view?.day) {
          setFailed(true);
          return;
        }
        if (current.day !== view?.day) {
          setSlots(emptySlots);
          setView(current);
          if (action || failed) onReconciled?.(false);
          return;
        }
        // 写回应到达时可能已经换阵。只有读盘确认同日，才可用本次结算补足滞后的读副本。
        const settled =
          action === 'settle' &&
          reply?.day === current.day &&
          reply.done &&
          !reply.replayed;
        const report = settled && !current.done ? reply : current;
        if (
          (view.done && !report.done) ||
          report.probes.length < view.probes.length
        ) {
          setFailed(true);
          return;
        }
        setView(report);
        const confirmed =
          !action ||
          report.done ||
          (action === 'probe' &&
            report.probes.some(({ combo }) =>
              combo.every((move, i) => move === slots[i]),
            ));
        setFailed(!confirmed);
        if (confirmed && (action || failed || (!view.done && report.done))) {
          onReconciled?.(!view.done && report.done);
        }
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) {
          inFlight.current = null;
          setWaiting(false);
        }
      }
    },
    [canProbe, failed, load, onReconciled, ready, slots, submit, view],
  );

  // 只在战报未确认时监听恢复联网。恢复后仅重读，绝不重发写请求。
  useEffect(() => {
    if (!open || !failed || busy || typeof window === 'undefined') return;
    const refresh = () => update();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [busy, failed, open, update]);

  return (
    <section className='sc-drill' aria-label={title} aria-busy={waiting}>
      <button
        type='button'
        className='sc-drill-toggle'
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
          if (!open) return update();
        }}
      >
        <span className='sc-drill-seal'>
          <Swords size={23} aria-hidden />
        </span>
        <span>
          <strong>{title}</strong>
          <small>
            {view?.done
              ? t('games.wendao.arenaDrill.complete')
              : t('games.wendao.arenaDrill.daily')}
          </small>
        </span>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className='sc-drill-body'>
            <div className='sc-drill-row'>
              <strong>{view?.day}</strong>
              <button
                type='button'
                className='sc-drill-refresh'
                aria-label={t('games.wendao.arenaDrill.refresh')}
                disabled={waiting || busy}
                onClick={() => update()}
              >
                <RefreshCw size={16} aria-hidden />
              </button>
            </div>
            {waiting && (
              <span role='status'>{t('games.wendao.arenaDrill.waiting')}</span>
            )}
            {failed && (
              <span role='alert'>{t('games.wendao.arenaDrill.retry')}</span>
            )}
            {view && (
              <>
                {view.done ? (
                  <DrillReview view={view} names={names} />
                ) : (
                  <DrillCombo
                    names={names}
                    slots={slots}
                    arrange={arrange}
                    locked={locked}
                    full={view.full}
                  />
                )}
                <div className='sc-drill-log' aria-live='polite'>
                  <strong>
                    {t('games.wendao.arenaDrill.log', { n: probes.length })}
                  </strong>
                  {probes.map((probe, i) => (
                    <div key={i} className='sc-drill-report'>
                      <span>
                        {probe.combo.map((move) => names[move]).join(' · ')}
                      </span>
                      <div className='sc-drill-marks'>
                        <b>
                          ◆{' '}
                          {t('games.wendao.arenaDrill.exact', {
                            n: probe.exact,
                          })}
                        </b>
                        <b>
                          ◇{' '}
                          {t('games.wendao.arenaDrill.misplaced', {
                            n: probe.misplaced,
                          })}
                        </b>
                      </div>
                    </div>
                  ))}
                </div>
                {!view.done && (
                  <>
                    {confirm && (
                      <strong role='status'>
                        {t('games.wendao.arenaDrill.once')}
                      </strong>
                    )}
                    <div className='sc-drill-actions'>
                      {confirm ? (
                        <button type='button' onClick={() => setConfirm(false)}>
                          {t('games.wendao.arenaDrill.cancel')}
                        </button>
                      ) : (
                        <button
                          type='button'
                          disabled={!canProbe}
                          onClick={() => update('probe')}
                        >
                          {tried
                            ? t('games.wendao.arenaDrill.tried')
                            : t('games.wendao.arenaDrill.probe')}
                        </button>
                      )}
                      <button
                        type='button'
                        className='sc-drill-primary'
                        disabled={!ready}
                        onClick={() =>
                          confirm ? update('settle') : setConfirm(true)
                        }
                      >
                        {confirm
                          ? t('games.wendao.arenaDrill.confirm')
                          : t('games.wendao.arenaDrill.settle')}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
});

export default ArenaDrillCard;
