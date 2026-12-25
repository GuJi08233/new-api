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

import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './curio_box.css';

const jadeBox = (
  <svg
    width='80'
    height='76'
    viewBox='0 0 88 84'
    fill='none'
    strokeLinecap='round'
    strokeLinejoin='round'
    aria-hidden='true'
  >
    <circle cx='44' cy='40' r='33' stroke='var(--wd-gold)' opacity='.45' />
    <path
      d='M5 29h13m-8-5h14m44-2h14m-8 5h10M42 5v10m-5-5h10'
      stroke='var(--wd-gold)'
    />
    <ellipse cx='44' cy='72' rx='32' ry='4' fill='var(--wd-line)' />
    <g stroke='#245448' strokeWidth='1.5'>
      <path d='M20 63v7h9l2-7m26 0 2 7h9v-7' fill='#b68137' />
      <path d='M15 38h58v24q0 4-4 4H19q-4 0-4-4z' fill='#256658' />
      <path d='M12 40v-8q0-12 15-12h34q15 0 15 12v8z' fill='#45947c' />
      <path d='M17 29q1-6 11-6h32q9 0 11 6z' fill='#85c6a2' stroke='none' />
      <rect x='11' y='36' width='66' height='6' rx='2' fill='#e6bd70' />
    </g>
    <g stroke='#f2d692' strokeWidth='1.4'>
      <path d='M23 31h42M19 43v18h50V43M26 21v14m36-14v14' />
      <path d='M20 52h8a3 3 0 1 0-3-3m7-3v10h-9m45-4h-8a3 3 0 1 1 3-3m-7-3v10h9' />
      <path d='m44 30 11 10-11 13-11-13z' fill='#9c6c30' />
      <circle cx='44' cy='40' r='6' fill='#256658' />
      <circle cx='44' cy='40' r='2' fill='#b8f1cb' />
    </g>
    <path d='M44 49v9m0-2-3 9h6l-3-9' fill='#cb4f36' stroke='#f39869' />
    <path d='m64 7 2 6 6 2-6 2-2 6-2-6-6-2 6-2z' fill='var(--wd-gold)' />
  </svg>
);

function Rewards({ gift }) {
  const { t, i18n } = useTranslation();
  const parts = [];
  if (gift.herb > 0) parts.push(t('wendao.curioBox.herb', { n: gift.herb }));
  if (gift.ore > 0) parts.push(t('wendao.curioBox.ore', { n: gift.ore }));
  if (Number.isFinite(gift.exp) && gift.exp > 0) {
    const n = gift.exp.toLocaleString(i18n.language, {
      maximumSignificantDigits: 4,
    });
    parts.push(t('wendao.curioBox.exp', { n }));
  }
  return <span>{parts.join(' · ') || t('wendao.curioBox.full')}</span>;
}

const CurioBoxCard = React.memo(function CurioBoxCard({
  box,
  stone = 0,
  busy = false,
  error,
  onAction,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const oddsId = useId();
  if (!box?.day) return null;

  const { day, opened, daily_limit, pity, pity_limit, cost_stone, last, pool } =
    box;
  // 只有公示表完整、保底周期与说明一致时才允许付费开匣。
  if (
    !Array.isArray(pool) ||
    pool.length !== 4 ||
    pool.some(
      (prize) =>
        !prize?.tier || !Number.isInteger(prize.chance) || prize.chance <= 0,
    ) ||
    pool.reduce((sum, prize) => sum + prize.chance, 0) !== 100 ||
    pity_limit !== 5 ||
    !Number.isInteger(pity) ||
    pity < 0 ||
    pity >= pity_limit ||
    !Number.isSafeInteger(cost_stone) ||
    cost_stone <= 0 ||
    !Number.isSafeInteger(daily_limit) ||
    daily_limit <= 0 ||
    !Number.isInteger(opened) ||
    opened < 0 ||
    opened > daily_limit
  ) {
    return null;
  }
  const left = daily_limit - opened;
  const short = !Number.isFinite(stone) || stone < cost_stone;
  const disabled = busy || short || !left || !onAction;
  const title = t('wendao.curioBox.title');
  const guarantee = t('wendao.curioBox.guarantee');
  let label = t('wendao.curioBox.open', { cost: cost_stone });
  if (!left) label = t('wendao.curioBox.exhausted');
  else if (short) label = t('wendao.curioBox.short', { cost: cost_stone });

  return (
    <section className='wd-curio' aria-label={title}>
      <div className='wd-curio-head'>
        {jadeBox}
        <div>
          <div className='wd-curio-title'>
            <strong>{title}</strong>
            <span>
              {t('wendao.curioBox.remaining', { left, limit: daily_limit })}
            </span>
          </div>
          <div className='wd-curio-progress'>
            <span>
              {pity + 1 === pity_limit ? t('wendao.curioBox.next') : guarantee}
            </span>
            <div
              className='wd-curio-beads'
              role='progressbar'
              aria-label={guarantee}
              aria-valuemin={0}
              aria-valuemax={pity_limit}
              aria-valuenow={pity}
            >
              {Array.from({ length: pity_limit }, (_, i) => (
                <i key={i} className={i < pity ? 'is-lit' : undefined} />
              ))}
            </div>
          </div>
          <span>{t('wendao.curioBox.balance', { n: stone })}</span>
        </div>
      </div>
      <div className='wd-curio-actions'>
        <button
          type='button'
          className='wd-curio-toggle'
          aria-expanded={expanded}
          aria-controls={oddsId}
          onClick={() => setExpanded((open) => !open)}
        >
          {t('wendao.curioBox.odds')}
        </button>
        <button
          type='button'
          className='wd-curio-open'
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            // 收据按玩家隔离。同一 UTC 日同一匣在断网重试、重载和多页签间共用编号。
            onAction({
              action: 'open_curio_box',
              expected_day: day,
              request_id: `curio:${day}:${opened + 1}`,
            });
          }}
        >
          {label}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
      <div role='status' aria-atomic='true'>
        {last && (
          <div className='wd-curio-result' key={pity}>
            <span>{t('wendao.curioBox.last')}</span>
            <strong>{t(`wendao.curioBox.tier.${last.tier}`)}</strong>
            {last.guaranteed && <b>{guarantee}</b>}
            <div>
              <Rewards gift={last} />
            </div>
          </div>
        )}
      </div>
      <div id={oddsId} hidden={!expanded} className='wd-curio-odds'>
        {expanded && (
          <>
            <table>
              <thead>
                <tr>
                  <th scope='col'>{t('wendao.curioBox.lot')}</th>
                  <th scope='col'>{t('wendao.curioBox.reward')}</th>
                  <th scope='col'>{t('wendao.curioBox.chance')}</th>
                </tr>
              </thead>
              <tbody>
                {pool.map((prize) => (
                  <tr key={prize.tier}>
                    <th scope='row'>
                      {t(`wendao.curioBox.tier.${prize.tier}`)}
                    </th>
                    <td>
                      <Rewards gift={prize} />
                    </td>
                    <td>{prize.chance}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>{t('wendao.curioBox.rules')}</p>
          </>
        )}
      </div>
    </section>
  );
});

export default CurioBoxCard;
