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
import AlmanacAdvisorPanel from './AlmanacAdvisorPanel';
import { almanacCalendar } from './almanac_advisor';
import GardenAlmanacAdvisorPanel from './GardenAlmanacAdvisorPanel';
import {
  gardenAlmanacSnapshot,
  gardenSnapshotReader,
  GARDEN_ALMANAC_TIERS as TIERS,
} from './garden_almanac_advisor';
import {
  gardenAlmanacOf,
  gardenAlmanacView,
  gardenRows,
  isGardenCrop,
} from './sect_garden_advisor';
import './garden_almanac.css';

const amount = (value) =>
  Number.isSafeInteger(value) && value > 0 ? value : 0;

function ownValue(source, key) {
  try {
    return source == null
      ? undefined
      : Object.getOwnPropertyDescriptor(source, key)?.value;
  } catch {
    return undefined;
  }
}

// garden_almanac.go identifies a reward by crop and its original tier index.
// Compact lists can omit tiers or contain holes, so array position is unsafe.
function almanacEntries(data) {
  const seen = new Set();
  const read = gardenSnapshotReader();
  return gardenRows(data.entries, 6, (row) => {
    const key = row?.key;
    if (!isGardenCrop(key) || seen.has(key)) return null;
    const count = amount(row.count);
    const milestones = [];
    const list = row.milestones ?? [];
    for (const [index, tier] of TIERS.entries()) {
      const item = list.find(
        (m) => m?.key === tier.key && m.target === tier.target,
      );
      if (!item) continue;
      const { claimed, claimable } = item;
      const reward = read(item.source, 'reward');
      milestones.push({
        ...tier,
        index,
        claimed: claimed === true,
        claimable:
          claimable === true &&
          (claimed === false || claimed === undefined) &&
          count >= tier.target,
        reward: {
          herb: amount(read(reward, 'herb')),
          stone: amount(read(reward, 'stone')),
          ore: amount(read(reward, 'ore')),
          rep: amount(read(reward, 'rep')),
        },
      });
    }
    seen.add(key);
    return { key, count, milestones };
  }).filter(Boolean);
}

const costText = (cost, t) => {
  const parts = [];
  if (cost.herb) parts.push(t('wendao.almanac.herbReward', { n: cost.herb }));
  if (cost.stone)
    parts.push(t('wendao.almanac.stoneReward', { n: cost.stone }));
  if (cost.ore) parts.push(t('wendao.almanac.oreReward', { n: cost.ore }));
  if (cost.rep) parts.push(t('wendao.almanac.repReward', { n: cost.rep }));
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

const GardenAlmanacPanel = React.memo(function GardenAlmanacPanel(props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const sect = ownValue(props, 'sect');
  const almanac = ownValue(props, 'almanac');
  const utcDayIndex = ownValue(props, 'utcDayIndex');
  const busy = ownValue(props, 'busy') ?? false;
  const act = ownValue(props, 'act');
  const onClaim = ownValue(props, 'onClaim');
  const { view, raw, targetKey } = useMemo(() => {
    const read = gardenSnapshotReader();
    const target = read(sect, 'sect') ?? sect;
    return {
      view: gardenAlmanacView(target, read),
      raw: almanac ?? gardenAlmanacOf(sect, read),
      targetKey: ownValue(target, 'created'),
    };
  }, [sect, almanac]);
  const { field, hall } = view;
  const levels = useMemo(() => {
    const readLevel = gardenSnapshotReader();
    return {
      field: field == null ? null : { level: readLevel(field, 'level') },
      hall: hall == null ? null : { level: readLevel(hall, 'level') },
    };
  }, [field, hall]);
  const data = useMemo(() => gardenAlmanacSnapshot(raw), [raw]);
  const entries = useMemo(() => almanacEntries(data), [data]);
  const termKey = almanacCalendar(data, { ...view, ...levels }, utcDayIndex)
    .term?.key;

  const claim = async (entry, index) => {
    if (onClaim) {
      await onClaim(entry.key, index);
      return;
    }
    if (act) await act('almanac_claim', { crop: entry.key, index });
  };

  return (
    <section className='wendao-almanac' data-motion='lite'>
      {termKey && (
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
      )}

      <AlmanacAdvisorPanel
        almanac={data}
        founded={view.founded}
        snapshotAt={view.snapshotAt}
        utcDayIndex={utcDayIndex}
        day={view.day}
        field={levels.field}
        hall={levels.hall}
        plots={view.plots}
        crops={view.crops}
        bumper={view.bumper}
        waterBumper={view.waterBumper}
        res={view.res}
      />

      <GardenAlmanacAdvisorPanel
        almanac={data}
        dayKey={utcDayIndex == null ? data.day : undefined}
        targetKey={targetKey}
        utcDayIndex={utcDayIndex}
        day={view.day}
        snapshotAt={view.snapshotAt}
        founded={view.founded}
        field={levels.field}
        hall={levels.hall}
        plots={view.plots}
        crops={view.crops}
      />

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
            const { count, milestones } = entry;
            const max = milestones.at(-1)?.target ?? TIERS.at(-1).target;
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
                  aria-valuemax={max}
                  aria-valuenow={Math.min(count, max)}
                >
                  <span
                    style={{
                      width: `${Math.min(100, (count / max) * 100)}%`,
                    }}
                  />
                </div>
                <div className='wendao-almanac-milestones'>
                  {milestones.map((milestone) => (
                    <div
                      className={`wendao-almanac-milestone${
                        milestone.claimed ? ' is-claimed' : ''
                      }`}
                      key={milestone.key}
                    >
                      <div>
                        <span>
                          {t(`wendao.almanac.milestone.${milestone.key}`)}
                        </span>
                        <small>
                          {t('wendao.almanac.target', {
                            n: milestone.target,
                          })}
                        </small>
                      </div>
                      <button
                        type='button'
                        disabled={
                          busy || !milestone.claimable || (!onClaim && !act)
                        }
                        onClick={() => claim(entry, milestone.index)}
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
