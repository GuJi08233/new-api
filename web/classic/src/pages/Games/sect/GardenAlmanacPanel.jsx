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

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './garden_almanac.css';

const TERM_KEYS = new Set([
  'spring_rain',
  'summer_sun',
  'autumn_dew',
  'winter_frost',
]);

const termKeyOf = (term) =>
  TERM_KEYS.has(term?.key) ? term.key : 'spring_rain';

const costText = (cost, t) => {
  const parts = [];
  if (cost?.herb) parts.push(t('wendao.almanac.herbReward', { n: cost.herb }));
  if (cost?.stone)
    parts.push(t('wendao.almanac.stoneReward', { n: cost.stone }));
  if (cost?.ore) parts.push(t('wendao.almanac.oreReward', { n: cost.ore }));
  if (cost?.rep) parts.push(t('wendao.almanac.repReward', { n: cost.rep }));
  return parts.join(' · ');
};

const SolarBadge = ({ term }) => (
  <svg
    className='wendao-almanac-badge'
    viewBox='0 0 72 72'
    role='img'
    aria-label={term}
  >
    <circle cx='36' cy='36' r='31' fill='none' stroke='currentColor' />
    <path d='M36 11v9M36 52v9M11 36h9M52 36h9' stroke='currentColor' />
    <path
      d='M36 20c8 0 16 7 16 16s-8 16-16 16-16-7-16-16 8-16 16-16Z'
      fill='none'
      stroke='currentColor'
    />
    <path d='M29 39c4-2 7-5 9-11 2 6 5 9 9 11-4 1-7 4-9 9-2-5-5-8-9-9Z' />
  </svg>
);

const milestoneLabel = (key, t) =>
  t(`wendao.almanac.milestone.${key}`, {
    defaultValue: key,
  });

const GardenAlmanacPanel = React.memo(function GardenAlmanacPanel({
  sect,
  almanac,
  busy = false,
  act,
  onClaim,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const data = almanac || sect?.garden_almanac || sect?.garden?.almanac || {};
  const termKey = termKeyOf(data.term);
  const entries = useMemo(
    () => (Array.isArray(data.entries) ? data.entries : data.herbs || []),
    [data.entries, data.herbs],
  );

  const claim = async (entry, index) => {
    if (onClaim) {
      await onClaim(entry.key, index);
      return;
    }
    if (act) await act('almanac_claim', { crop: entry.key, index });
  };

  return (
    <section className='wendao-almanac' data-motion='lite'>
      <div className={`wendao-almanac-banner is-${termKey}`}>
        <SolarBadge term={t(`wendao.almanac.term.${termKey}.name`)} />
        <div className='wendao-almanac-banner-copy'>
          <span className='wendao-almanac-kicker'>
            {t('wendao.almanac.today')}
          </span>
          <h3>{t(`wendao.almanac.term.${termKey}.name`)}</h3>
          <p>{t(`wendao.almanac.term.${termKey}.summary`)}</p>
        </div>
        <div className='wendao-almanac-advice'>
          <span>
            <b>{t('wendao.almanac.good')}</b>{' '}
            {t(`wendao.almanac.term.${termKey}.good`)}
          </span>
          <span>
            <b>{t('wendao.almanac.avoid')}</b>{' '}
            {t(`wendao.almanac.term.${termKey}.avoid`)}
          </span>
        </div>
      </div>

      <div className='wendao-almanac-heading'>
        <div>
          <span className='wendao-almanac-kicker'>
            {t('wendao.almanac.kicker')}
          </span>
          <h3>{t('wendao.almanac.title')}</h3>
        </div>
        <button
          type='button'
          className='wendao-almanac-toggle'
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t('wendao.almanac.collapse') : t('wendao.almanac.expand')}
        </button>
      </div>

      {expanded && (
        <div className='wendao-almanac-grid'>
          {entries.map((entry) => {
            const count = Math.max(0, Number(entry.count) || 0);
            return (
              <article className='wendao-almanac-card' key={entry.key}>
                <div className='wendao-almanac-card-head'>
                  <strong>{t(`wendao.almanac.crop.${entry.key}`)}</strong>
                  <span>{t('wendao.almanac.harvested', { n: count })}</span>
                </div>
                <div
                  className='wendao-almanac-progress'
                  role='progressbar'
                  aria-label={t('wendao.almanac.progress', {
                    crop: t(`wendao.almanac.crop.${entry.key}`),
                  })}
                  aria-valuemin='0'
                  aria-valuemax={entry.milestones?.at(-1)?.target || 30}
                  aria-valuenow={count}
                >
                  <span
                    style={{
                      width: `${Math.min(
                        100,
                        (count / (entry.milestones?.at(-1)?.target || 30)) *
                          100,
                      )}%`,
                    }}
                  />
                </div>
                <div className='wendao-almanac-milestones'>
                  {(entry.milestones || []).map((milestone, index) => (
                    <div
                      className={`wendao-almanac-milestone${
                        milestone.claimed ? ' is-claimed' : ''
                      }`}
                      key={milestone.key || index}
                    >
                      <div>
                        <span>{milestoneLabel(milestone.key, t)}</span>
                        <small>
                          {t('wendao.almanac.target', {
                            n: milestone.target,
                          })}
                        </small>
                      </div>
                      <button
                        type='button'
                        disabled={
                          busy || milestone.claimed || !milestone.claimable
                        }
                        onClick={() => claim(entry, index)}
                      >
                        {milestone.claimed
                          ? t('wendao.almanac.claimed')
                          : milestone.claimable
                            ? t('wendao.almanac.claim')
                            : costText(milestone.reward, t)}
                      </button>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
          {entries.length === 0 && (
            <p className='wendao-almanac-empty'>{t('wendao.almanac.empty')}</p>
          )}
        </div>
      )}
    </section>
  );
});

export default GardenAlmanacPanel;
