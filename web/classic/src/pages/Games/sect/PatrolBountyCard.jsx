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
import { discipleName, getElementNames, getResourceNames } from './text';
import './patrol_bounty.css';

const COUNTERS = [3, 0, 4, 2, 1];
const SECTOR_KEYS = ['east', 'south', 'north'];

export function expiredPatrolReset(day, now) {
  if (!day) return 0;
  const reset = Date.parse(`${day}T00:00:00Z`) / 1000 + 86400;
  return Number.isFinite(reset) && now >= reset ? reset : 0;
}

const amount = (cost, key) => Number(cost?.[key] || 0).toLocaleString();

export default function PatrolBountyCard({
  sect,
  occupied,
  now = Math.floor(Date.now() / 1000),
  busy,
  act,
}) {
  const patrol = sect?.patrol_bounty;
  if (
    !patrol?.day ||
    patrol.clock_stale ||
    !patrol.bounties?.length ||
    expiredPatrolReset(patrol.day, now)
  ) {
    return null;
  }

  const roster = sect.disciples || [];
  const available = roster.filter(
    (d) =>
      d?.id > 0 &&
      !d.mission &&
      !d.outpost &&
      (d.injured || 0) <= now &&
      !occupied?.includes(d.id) &&
      !sect.expedition?.busy?.includes(d.id) &&
      !sect.expedition?.active?.team?.includes(d.id),
  );
  // A refresh can jump straight to the next UTC day without an expired render.
  return (
    <DailyPatrol
      key={patrol.day}
      patrol={patrol}
      disciples={patrol.claimed ? roster : available}
      busy={busy}
      act={act}
    />
  );
}

function DailyPatrol({ patrol, disciples, busy, act }) {
  const { t, i18n } = useTranslation();
  const selectId = useId();
  const { day, bounties: routes, claimed, full } = patrol;
  const [sector, setSector] = useState(0);
  const [disciple, setDisciple] = useState(disciples[0]?.id);
  const selectedSector = claimed ? patrol.claimed_sector : sector;
  const selectedDisciple = claimed ? patrol.claimed_disciple : disciple;
  const current =
    routes.find((route) => route.sector === selectedSector) || routes[0];
  const chosen = disciples.find((d) => d.id === selectedDisciple);
  const counter = COUNTERS[current.element];
  const recommended = disciples.find((d) => d.element === counter);
  const bonus = claimed
    ? patrol.claimed_bonus_pct
    : chosen && chosen.element === counter
      ? patrol.bonus_pct
      : 0;
  const reward = claimed ? patrol.gain : current.reward;
  const submitDisabled = busy || claimed || full || !chosen;
  const elements = getElementNames(t);
  const resources = getResourceNames(t);

  return (
    <section className='sc-patrol-bounty' data-testid='patrol-bounty-card'>
      <header className='sc-patrol-bounty-head'>
        <div>
          <p className='sc-patrol-bounty-kicker'>
            {t('wendao.patrolBounty.kicker')}
          </p>
          <h4>{t('wendao.patrolBounty.title')}</h4>
          <p>{t('wendao.patrolBounty.subtitle')}</p>
          <p className='sc-patrol-bounty-hint'>
            {t('wendao.patrolBounty.zeroCoins')}
          </p>
        </div>
        <span className='sc-patrol-bounty-count'>
          {t('wendao.patrolBounty.count', { n: patrol.patrol_count || 0 })}
        </span>
      </header>

      <div
        className='sc-patrol-bounty-routes'
        role='group'
        aria-label={t('wendao.patrolBounty.title')}
      >
        {routes.map((route) => {
          const selected = route.sector === current.sector;
          return (
            <button
              type='button'
              aria-pressed={selected}
              key={route.sector}
              data-testid={`patrol-bounty-sector-${route.sector}`}
              className={selected ? 'is-selected' : ''}
              disabled={claimed || busy}
              onClick={() => setSector(route.sector)}
            >
              <span className='sc-patrol-bounty-route-name'>
                {t(`wendao.patrolBounty.sector.${SECTOR_KEYS[route.sector]}`)}
              </span>
              <span className='sc-patrol-bounty-element'>
                {t('wendao.patrolBounty.omen', {
                  element: elements[route.element] || elements[0],
                })}
              </span>
              <span className='sc-patrol-bounty-reward'>
                {amount(route.reward, 'stone')} {resources.stone} ·{' '}
                {amount(route.reward, 'herb')} {resources.herb} ·{' '}
                {amount(route.reward, 'ore')} {resources.ore}
              </span>
            </button>
          );
        })}
      </div>

      <div className='sc-patrol-bounty-controls'>
        <label htmlFor={selectId}>
          {t('wendao.patrolBounty.chooseDisciple')}
        </label>
        <select
          id={selectId}
          data-testid='patrol-bounty-disciple'
          value={chosen ? String(chosen.id) : ''}
          disabled={claimed || busy || disciples.length === 0}
          onChange={(event) => setDisciple(Number(event.target.value))}
        >
          <option value=''>{t('wendao.patrolBounty.selectDisciple')}</option>
          {disciples.map((d) => (
            <option key={d.id} value={d.id}>
              {discipleName(d.name, i18n.language)} ·{' '}
              {elements[d.element] || elements[0]}
            </option>
          ))}
        </select>
        <button
          type='button'
          className='sc-patrol-bounty-recommend'
          data-testid={`patrol-bounty-recommend-${current.sector}`}
          disabled={claimed || busy || !recommended}
          onClick={() => recommended && setDisciple(recommended.id)}
        >
          {t('wendao.patrolBounty.recommend')}
        </button>
      </div>
      <div
        className='sc-patrol-bounty-disciples'
        role='group'
        aria-label={t('wendao.patrolBounty.chooseDisciple')}
      >
        {disciples.map((d) => (
          <button
            type='button'
            key={d.id}
            data-testid={`patrol-bounty-disciple-${d.id}`}
            className={chosen?.id === d.id ? 'is-selected' : ''}
            aria-pressed={chosen?.id === d.id}
            disabled={claimed || busy}
            onClick={() => setDisciple(d.id)}
          >
            {discipleName(d.name, i18n.language)}
          </button>
        ))}
      </div>

      <div className='sc-patrol-bounty-preview'>
        <span>
          {t(
            claimed
              ? 'wendao.patrolBounty.received'
              : 'wendao.patrolBounty.preview',
            {
              stone: amount(reward, 'stone'),
              herb: amount(reward, 'herb'),
              ore: amount(reward, 'ore'),
            },
          )}
        </span>
        <span className={bonus ? 'is-counter' : ''}>
          {bonus
            ? t('wendao.patrolBounty.counter', { pct: bonus })
            : t('wendao.patrolBounty.base')}
        </span>
      </div>

      {claimed ? (
        <p className='sc-patrol-bounty-claimed' role='status'>
          {t('wendao.patrolBounty.claimed')}
        </p>
      ) : (
        <button
          type='button'
          className='sc-patrol-bounty-claim'
          data-testid='patrol-bounty-claim'
          disabled={submitDisabled}
          onClick={() => {
            if (submitDisabled) return;
            act('patrol_bounty', {
              sector: current.sector,
              disciple: chosen.id,
              expected_day: day,
            });
          }}
        >
          {t('wendao.patrolBounty.start')}
        </button>
      )}
      {full && !claimed && <p role='status'>{t('wendao.patrolBounty.full')}</p>}
      {disciples.length === 0 && !claimed && (
        <p className='sc-patrol-bounty-hint'>
          {t('wendao.patrolBounty.noDisciple')}
        </p>
      )}
      <p className='sc-patrol-bounty-hint'>
        {t('wendao.patrolBounty.milestones', {
          values: (patrol.milestones || [])
            .map(({ target, claimed }) => (claimed ? `✓ ${target}` : target))
            .join(' / '),
        })}
      </p>
    </section>
  );
}
