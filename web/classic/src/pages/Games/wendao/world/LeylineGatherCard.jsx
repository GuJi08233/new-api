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

import React, { useEffect, useRef, useState } from 'react';
import { Droplet, Flame, Gem, Leaf, Mountain } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './leyline_gather.css';

const glyphs = [Gem, Leaf, Droplet, Flame, Mountain];
const cycle = [0, 2, 1, 3, 4, 0];
const bonuses = [0, 35, 65];
const points = [
  [150, 47],
  [248, 118],
  [211, 233],
  [89, 233],
  [52, 118],
];

const compass = (
  <g stroke='#e6ce91' fill='none'>
    <circle cx='150' cy='150' r='147' />
    <circle
      cx='150'
      cy='150'
      r='141'
      strokeWidth='5'
      strokeDasharray='1 6.38'
    />
    <circle cx='150' cy='150' r='132' opacity='.45' />
    <circle cx='150' cy='150' r='103' opacity='.5' />
    <polygon points={points.join(' ')} opacity='.35' />
    <path d='M150 47 211 233 52 118 248 118 89 233Z' opacity='.22' />
    {points.map((_, i) => (
      <g key={i} transform={`rotate(${i * 72 + 36} 150 150)`}>
        <path d='M150 11l4 9-4 9-4-9Z' fill='#f8dd99' />
        <path d='M150 29v19m-17-15q11-4 17 6 6-10 17-6m-35 18 18 9 18-9' />
        <circle cx='150' cy='71' r='2' fill='#aafade' />
      </g>
    ))}
  </g>
);

const LeylineBoard = React.memo(function LeylineBoard({ view, busy, act }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState([]);
  const pending = useRef(false);
  const { day, nodes, claimed, full, milestones } = view;
  const result = claimed ? view.result : null;
  const picks = result?.picks ?? selection;
  const names = glyphs.map((_, i) => t(`wendao.leylineGather.element.${i}`));
  const elements = picks.map((i) => nodes[i].element);
  const links = elements
    .slice(1)
    .map((element, i) => cycle[cycle.indexOf(elements[i]) + 1] === element);
  const tier = result?.links ?? links.filter(Boolean).length;
  const bonus = result?.bonus_pct ?? bonuses[tier];
  const abundance = picks.reduce((sum, i) => sum + nodes[i].abundance, 0);
  // 与规则层一致，先合并丰度再逐项取整。结算后一律展示收据中的实收。
  const units = abundance * (100 + bonus);
  const reward = result
    ? {
        stone: result.gain.stone ?? 0,
        herb: result.gain.herb ?? 0,
        ore: result.gain.ore ?? 0,
        essence: result.essence,
      }
    : {
        stone: Math.round((8 * units) / 100),
        herb: Math.round((5 * units) / 100),
        ore: Math.round((3 * units) / 100),
        essence: Math.round(units / 100),
      };
  const locked = busy || claimed || full || !act;
  const ready = picks.length === 3;

  const submit = async () => {
    if (locked || !ready || pending.current) return;
    pending.current = true;
    try {
      await act('leyline_gather', {
        expected_day: day,
        picks,
        request_id: `leyline:${day}:${picks.join('')}`,
      });
    } finally {
      pending.current = false;
    }
  };

  return (
    <div className='wd-leyline-body'>
      <div
        className='wd-leyline-ring'
        role='group'
        aria-label={t('wendao.leylineGather.board')}
      >
        <svg viewBox='0 0 300 300' aria-hidden='true'>
          {compass}
          {links.map((linked, i) => (
            <path
              key={i}
              className={linked ? 'is-linked' : 'is-broken'}
              d={`M${points[picks[i]]} L${points[picks[i + 1]]}`}
            />
          ))}
        </svg>
        <strong aria-hidden='true'>+{bonus}%</strong>
        {nodes.map(({ element, abundance }, i) => {
          const order = picks.indexOf(i);
          const Glyph = glyphs[element];
          return (
            <button
              type='button'
              key={i}
              className='wd-leyline-node'
              data-element={element}
              style={{
                left: `${points[i][0] / 3}%`,
                top: `${points[i][1] / 3}%`,
              }}
              aria-pressed={order >= 0}
              aria-label={t('wendao.leylineGather.node', {
                n: i + 1,
                element: names[element],
                abundance,
              })}
              disabled={locked || ready || order >= 0}
              onClick={() => {
                if (locked || pending.current) return;
                setSelection((old) =>
                  old.length < 3 && !old.includes(i) ? [...old, i] : old,
                );
              }}
            >
              <Glyph size={18} aria-hidden='true' />
              {names[element]}
              <span aria-hidden='true'>
                {'◆'.repeat(abundance)}
                {'◇'.repeat(3 - abundance)}
              </span>
              {order >= 0 && <b>{order + 1}</b>}
            </button>
          );
        })}
      </div>
      <div className='wd-leyline-detail'>
        {!claimed && (
          <>
            <p>{t('wendao.leylineGather.rule')}</p>
            <strong className='wd-leyline-cycle'>
              {cycle.map((i) => names[i]).join(' → ')}
            </strong>
          </>
        )}
        <div role='status' aria-atomic='true' className='wd-leyline-preview'>
          <div className='wd-leyline-chain'>
            {[0, 1, 2].map((i) => (
              <React.Fragment key={i}>
                {i > 0 && (
                  <span className={links[i - 1] ? 'is-linked' : ''}>
                    {links[i - 1] ? '➜' : '⇢'}
                  </span>
                )}
                <b>{names[elements[i]] ?? '·'}</b>
              </React.Fragment>
            ))}
          </div>
          <div className='wd-leyline-tier'>
            <strong>
              {t(`wendao.leylineGather.tier.${tier}`)} +{bonus}%
            </strong>
            <span>{t('wendao.leylineGather.abundance', { n: abundance })}</span>
          </div>
          {ready && (
            <p>
              <b>
                {result
                  ? t('wendao.leylineGather.received')
                  : t('wendao.leylineGather.preview')}
              </b>
              {' · '}
              {t('wendao.leylineGather.reward', reward)}
            </p>
          )}
          {result?.capped && <small>{t('wendao.leylineGather.capped')}</small>}
          {full && !claimed && <small>{t('wendao.leylineGather.full')}</small>}
        </div>
        {!claimed && (
          <div className='wd-leyline-actions'>
            <button
              type='button'
              disabled={locked || !picks.length}
              onClick={() => {
                if (!locked && !pending.current) setSelection([]);
              }}
            >
              {t('wendao.leylineGather.reset')}
            </button>
            <button type='button' disabled={locked || !ready} onClick={submit}>
              {t('wendao.leylineGather.submit', { n: picks.length })}
            </button>
          </div>
        )}
        <div className='wd-leyline-seals'>
          <span>
            {t('wendao.leylineGather.progress', {
              total: view.count,
              perfect: view.perfect,
            })}
          </span>
          {milestones.map(({ at, lit }) => (
            <b
              key={at}
              role='img'
              className={lit ? 'is-lit' : ''}
              aria-label={
                lit
                  ? t('wendao.leylineGather.lit', { n: at })
                  : t('wendao.leylineGather.locked', { n: at })
              }
            >
              {lit ? '◆' : '◇'} {at}
            </b>
          ))}
        </div>
      </div>
    </div>
  );
});

const LeylineGatherCard = React.memo(function LeylineGatherCard({
  view,
  act,
  busy = false,
  onRefresh,
}) {
  const { t } = useTranslation();
  const day = view?.day;
  const start = typeof day === 'string' ? Date.parse(day) : NaN;
  const validDay =
    Number.isFinite(start) &&
    new Date(start).toISOString().slice(0, 10) === day;
  const stale = useWendaoNow(
    (now) => validDay && (now < start / 1000 || now >= start / 1000 + 86400),
  );
  useEffect(() => {
    if (stale && !busy) onRefresh?.({ summary: true });
  }, [stale, busy, onRefresh]);

  if (
    !validDay ||
    typeof view.claimed !== 'boolean' ||
    !Array.isArray(view.nodes) ||
    view.nodes.length !== 5 ||
    !view.nodes.every(
      (node) =>
        Number.isInteger(node?.element) &&
        node.element >= 0 &&
        node.element < 5 &&
        Number.isInteger(node.abundance) &&
        node.abundance >= 1 &&
        node.abundance <= 3,
    ) ||
    new Set(view.nodes.map((node) => node.element)).size !== 5 ||
    !Array.isArray(view.milestones) ||
    view.milestones.length !== 3 ||
    !view.milestones.every(
      (m) => Number.isInteger(m?.at) && typeof m.lit === 'boolean',
    )
  )
    return null;

  const result = view.result;
  if (
    view.claimed &&
    (result?.day !== view.day ||
      !Number.isInteger(result.links) ||
      !bonuses.includes(result.bonus_pct) ||
      bonuses[result.links] !== result.bonus_pct ||
      !result.gain ||
      typeof result.gain !== 'object' ||
      ![
        result.gain.stone ?? 0,
        result.gain.herb ?? 0,
        result.gain.ore ?? 0,
        result.essence,
      ].every((amount) => Number.isInteger(amount) && amount >= 0) ||
      !Array.isArray(result.picks) ||
      result.picks.length !== 3 ||
      new Set(result.picks).size !== 3 ||
      !result.picks.every((i) => Number.isInteger(i) && i >= 0 && i < 5))
  )
    return null;

  const title = t('wendao.leylineGather.title');
  return (
    <section className='wd-leyline' aria-label={title}>
      <header>
        <h3>{title}</h3>
        {!stale && (
          <span>
            {view.claimed
              ? t('wendao.leylineGather.done')
              : t('wendao.leylineGather.daily')}
          </span>
        )}
      </header>
      {stale ? (
        <button
          type='button'
          className='wd-leyline-refresh'
          disabled={busy || !onRefresh}
          onClick={() => onRefresh?.({ summary: true })}
        >
          {t('wendao.leylineGather.refresh')}
        </button>
      ) : (
        <LeylineBoard key={view.day} view={view} busy={busy} act={act} />
      )}
    </section>
  );
});

export default LeylineGatherCard;
