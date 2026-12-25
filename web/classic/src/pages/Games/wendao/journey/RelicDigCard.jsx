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
import {
  Gem,
  Mountain,
  Pickaxe,
  ScanSearch,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './relic_dig.css';

const cells = Array.from({ length: 9 }, (_, i) => i);
const icons = { core: Sparkles, vein: Gem, stone: Mountain, trap: Zap };
const validCell = (n) => Number.isInteger(n) && n >= 0 && n < 9;
const distance = (a, b) =>
  Math.abs(Math.floor(a / 3) - Math.floor(b / 3)) + Math.abs((a % 3) - (b % 3));

export function validRelicView(view) {
  if (!view || typeof view.day !== 'string') return false;
  const { day, probes, done, traps_hit, full, board, target, tier, reward } =
    view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Array.isArray(probes) ||
    probes.length > 3 ||
    !probes.every(
      (p) =>
        validCell(p?.cell) &&
        typeof p.type === 'string' &&
        Object.hasOwn(icons, p.type) &&
        Number.isInteger(p.dist_to_core) &&
        p.dist_to_core >= 0 &&
        p.dist_to_core <= 4 &&
        (p.dist_to_core === 0) === (p.type === 'core') &&
        Number.isInteger(p.adj_traps) &&
        p.adj_traps >= 0 &&
        p.adj_traps <= 2,
    ) ||
    new Set(probes.map((p) => p.cell)).size !== probes.length ||
    traps_hit !== probes.filter((p) => p.type === 'trap').length ||
    traps_hit > 2 ||
    !cells.some((c) =>
      probes.every((p) => distance(c, p.cell) === p.dist_to_core),
    )
  )
    return false;

  // 未启宝只读取探查记录。完整战报还须与每条旧线索、目标品阶和实收相符。
  if (!done) return true;
  if (
    full ||
    !validCell(target) ||
    !Array.isArray(board) ||
    board.length !== 9 ||
    !Object.entries({ core: 1, vein: 2, trap: 2, stone: 4 }).every(
      ([kind, count]) => board.filter((k) => k === kind).length === count,
    ) ||
    !reward?.gain ||
    typeof reward.gain !== 'object' ||
    Array.isArray(reward.gain) ||
    Object.keys(reward.gain).some(
      (key) => !['stone', 'herb', 'ore'].includes(key),
    ) ||
    (reward.capped !== undefined && typeof reward.capped !== 'boolean')
  )
    return false;
  const core = board.indexOf('core');
  const best = target === core && traps_hit === 0;
  const fine = target === core || board[target] === 'vein';
  const limits = best
    ? [68, 34, 20, 8]
    : fine
      ? [40, 20, 12, 5]
      : [20, 10, 6, 3];
  const { stone = 0, herb = 0, ore = 0 } = reward.gain;
  const gain = [stone, herb, ore, reward.essence];
  return (
    tier === (best ? 'supreme' : fine ? 'fine' : 'plain') &&
    gain.every((n, i) => Number.isInteger(n) && n >= 0 && n <= limits[i]) &&
    gain.some((n) => n > 0) &&
    Boolean(reward.capped) === gain.some((n, i) => n < limits[i]) &&
    probes.every(
      (p) =>
        p.type === board[p.cell] &&
        p.dist_to_core === distance(p.cell, core) &&
        p.adj_traps ===
          cells.filter((c) => board[c] === 'trap' && distance(p.cell, c) === 1)
            .length,
    )
  );
}

function RelicRound({ view, act, busy, expired, onRefresh }) {
  const { t } = useTranslation();
  const { day, probes, traps_hit, done, full, reward } = view;
  const opened = new Map(probes.map((p) => [p.cell, p]));
  const core = probes.find((p) => p.type === 'core')?.cell;
  const remaining = 3 - probes.length;
  const [settling, setSettling] = useState(core !== undefined || !remaining);
  const [selected, setSelected] = useState(core ?? null);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [refreshDue, setRefreshDue] = useState(expired);
  const pending = useRef(null);
  const locked = Boolean(busy || sending || expired || done || full || !act);
  const target = done ? view.target : selected;
  const names = {
    core: t('games.wendao.relicDig.core'),
    vein: t('games.wendao.relicDig.vein'),
    trap: t('games.wendao.relicDig.trap'),
    stone: t('games.wendao.relicDig.stone'),
  };
  const title = t('games.wendao.relicDig.title');
  const probe = t('games.wendao.relicDig.probe');
  const settle = t('games.wendao.relicDig.settle');
  const canSubmit =
    !locked &&
    selected !== null &&
    (settling || (remaining > 0 && !opened.has(selected)));

  let hint = settling
    ? t('games.wendao.relicDig.final')
    : t('games.wendao.relicDig.tip');
  if (full) hint = t('games.wendao.relicDig.full');
  else if (sending) hint = t('games.wendao.relicDig.sending');
  else if (retry) hint = t('games.wendao.relicDig.retry');

  // 读盘可取消。写入可能已经生效，换轮或卸载后不再处理其响应或发起补读。
  useLayoutEffect(() => {
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  const run = useCallback(
    async (write) => {
      if (pending.current || (write ? !canSubmit : busy || !onRefresh)) return;
      const controller = new AbortController();
      const { signal } = controller;
      pending.current = controller;
      setSending(true);
      try {
        if (write) {
          setRetry(false);
          const action = settling ? 'settle' : 'probe';
          let data;
          try {
            data = await act(action, {
              expected_day: day,
              request_id: `relic:${day}:${action}:${selected}`,
              [settling ? 'target' : 'cell']: selected,
            });
          } catch {
            // 网络中断，下面只读取当前进度。
          }
          if (signal.aborted || (data && !data.replayed)) return;
          setRetry(true);
        }
        // 重放只描述原步骤，不能拿收据覆盖当前盘面。
        const synced = await onRefresh?.({ summary: true, signal });
        if (!signal.aborted && synced === true) setRetry(false);
      } catch {
        if (!signal.aborted) setRetry(true);
      } finally {
        if (pending.current === controller) {
          pending.current = null;
          setSending(false);
        }
      }
    },
    [act, busy, canSubmit, day, onRefresh, selected, settling],
  );

  useEffect(() => {
    const network = globalThis.window;
    if (!onRefresh || !network?.addEventListener) return;
    const online = () => setRefreshDue(true);
    network.addEventListener('online', online);
    return () => network.removeEventListener('online', online);
  }, [onRefresh]);

  // 跨日或重新联网时若写操作仍在进行，等写锁释放再读取，以免错过刚入账的战报。
  useEffect(() => {
    if (!refreshDue || !onRefresh || busy || sending) return;
    setRefreshDue(false);
    run(false);
  }, [refreshDue, onRefresh, busy, sending, run]);

  if (expired) {
    return (
      <section className='wd-relic' aria-label={title} aria-busy={sending}>
        <header>
          <h3>{title}</h3>
          <button
            type='button'
            disabled={sending || busy || !onRefresh}
            onClick={() => run(false)}
          >
            {t('games.wendao.relicDig.refresh')}
          </button>
        </header>
      </section>
    );
  }

  return (
    <section className='wd-relic' aria-label={title} aria-busy={sending}>
      <header>
        <h3>
          <Pickaxe size={19} aria-hidden='true' />
          {title}
        </h3>
        <span>
          {done ? day : t('games.wendao.relicDig.left', { n: remaining })}
        </span>
      </header>
      <div className='wd-relic-body'>
        <div
          className='wd-relic-grid'
          role='group'
          aria-label={t('games.wendao.relicDig.grid')}
        >
          {cells.map((cell) => {
            const clue = opened.get(cell);
            const kind = done ? view.board[cell] : clue?.type;
            const Icon = icons[kind];
            const active = cell === target;
            const label = [
              t('games.wendao.relicDig.room', { n: cell }),
              kind ? names[kind] : t('games.wendao.relicDig.sealed'),
            ];
            if (clue)
              label.push(
                t('games.wendao.relicDig.reading', {
                  d: clue.dist_to_core,
                  n: clue.adj_traps,
                }),
              );
            if (done && active) label.push(t('games.wendao.relicDig.chosen'));
            return (
              <button
                type='button'
                key={cell}
                data-cell={cell}
                data-kind={kind || 'sealed'}
                aria-label={label.join(' · ')}
                aria-pressed={active}
                disabled={locked || (!settling && !!clue)}
                onClick={() => setSelected(cell)}
              >
                {kind ? (
                  <>
                    <span aria-hidden='true' className='wd-relic-number'>
                      {cell}
                    </span>
                    <Icon aria-hidden='true' size={18} />
                    <b>{names[kind]}</b>
                    {clue && (
                      <span className='wd-relic-reading' aria-hidden='true'>
                        <span>d={clue.dist_to_core}</span>
                        <span>⚡{clue.adj_traps}</span>
                      </span>
                    )}
                  </>
                ) : (
                  <span className='wd-relic-seal' aria-hidden='true'>
                    <b>{cell}</b>
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className='wd-relic-notes'>
          {done ? (
            <div className='wd-relic-report' role='status'>
              <strong>
                {view.tier === 'supreme'
                  ? t('games.wendao.relicDig.supreme')
                  : view.tier === 'fine'
                    ? t('games.wendao.relicDig.fine')
                    : t('games.wendao.relicDig.plain')}
              </strong>
              <p>
                {t('games.wendao.relicDig.result', {
                  n: target,
                  type: names[view.board[target]],
                  traps: traps_hit,
                })}
              </p>
              <p>
                {t('games.wendao.relicDig.reward', {
                  stone: reward.gain.stone ?? 0,
                  herb: reward.gain.herb ?? 0,
                  ore: reward.gain.ore ?? 0,
                  essence: reward.essence,
                })}
              </p>
              {reward.capped && (
                <small>{t('games.wendao.relicDig.capped')}</small>
              )}
            </div>
          ) : (
            <>
              <p>{t('games.wendao.relicDig.how')}</p>
              <p className='wd-relic-hint'>
                {t('games.wendao.relicDig.legend')}
              </p>
              <div
                className='wd-relic-modes'
                role='group'
                aria-label={t('games.wendao.relicDig.mode')}
              >
                <button
                  type='button'
                  aria-pressed={!settling}
                  disabled={locked || !remaining}
                  onClick={() => {
                    setSettling(false);
                    if (opened.has(selected)) setSelected(null);
                  }}
                >
                  <ScanSearch aria-hidden='true' size={15} />
                  {probe}
                </button>
                <button
                  type='button'
                  aria-pressed={settling}
                  disabled={locked}
                  onClick={() => {
                    setSettling(true);
                    if (selected === null && core !== undefined)
                      setSelected(core);
                  }}
                >
                  <Pickaxe aria-hidden='true' size={15} />
                  {settle}
                </button>
              </div>
              <div role='status' className='wd-relic-status'>
                {core !== undefined && (
                  <strong>
                    {t('games.wendao.relicDig.found', { n: core })}
                  </strong>
                )}
                {traps_hit > 0 && (
                  <span>
                    {t('games.wendao.relicDig.hit', { n: traps_hit })}
                  </span>
                )}
                {hint}
              </div>
              {!full && (
                <button
                  type='button'
                  className='wd-relic-submit'
                  disabled={!canSubmit}
                  onClick={() => run(true)}
                >
                  {selected === null
                    ? t('games.wendao.relicDig.select')
                    : settling
                      ? t('games.wendao.relicDig.openRoom', { n: selected })
                      : t('games.wendao.relicDig.scanRoom', {
                          n: selected,
                        })}
                </button>
              )}
              {(full || retry) && onRefresh && (
                <button
                  type='button'
                  disabled={sending || busy}
                  onClick={() => run(false)}
                >
                  {t('games.wendao.relicDig.refresh')}
                </button>
              )}
              <p className='wd-relic-rule'>
                {t('games.wendao.relicDig.tiers')}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

const RelicDigCard = React.memo(function RelicDigCard({
  view,
  act,
  busy = false,
  expired = false,
  onRefresh,
}) {
  if (!validRelicView(view)) return null;
  return (
    <RelicRound
      key={`${view.day}:${view.probes.length}:${view.done}:${expired}`}
      expired={expired}
      view={view}
      act={act}
      busy={busy}
      onRefresh={onRefresh}
    />
  );
});

export default RelicDigCard;
