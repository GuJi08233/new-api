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

import React, { useId, useMemo, useState } from 'react';
import {
  ChevronDown,
  CircleAlert,
  Gem,
  Hammer,
  Leaf,
  Sparkles,
  Star,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatAmount } from './format';
import SectEconomyAdvisorPanel from './SectEconomyAdvisorPanel';
import { deriveSectEconomy, RESOURCE_CAP, RESOURCE_KEYS } from './sect_economy';

const RESOURCE_ICONS = { stone: Gem, herb: Leaf, ore: Hammer, rep: Star };
const RESOURCE_NAMES = {
  stone: '灵石',
  herb: '灵草',
  ore: '玄铁',
  rep: '声望',
};
const BUILDING_NAMES = {
  hall: '主殿',
  field: '灵田',
  mine: '矿脉',
  array: '聚灵阵',
  alchemy: '丹房',
  library: '藏经阁',
};
const RARE_NAMES = {
  zhuguo: '朱果',
  lingzhi: '九叶灵芝',
  lotus: '七彩莲',
};

const finite = (value, fallback = 0) => {
  try {
    const number = Number(value);
    return Number.isFinite(number)
      ? number
      : Number.isFinite(Number(fallback))
        ? Number(fallback)
        : 0;
  } catch {
    return 0;
  }
};

const formatRate = (value) => {
  const number = finite(value);
  return number.toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
};

const formatHours = (hours, t) => {
  if (hours === null || !Number.isFinite(hours))
    return t('wendao.sectEconomy.noRate');
  if (hours <= 0) return t('wendao.sectEconomy.full');
  if (hours < 1)
    return t('wendao.sectEconomy.minutes', {
      n: Math.max(1, Math.ceil(hours * 60)),
    });
  return t('wendao.sectEconomy.hours', { n: Math.ceil(hours) });
};

const normalizeResource = (resource, index) => {
  const key = RESOURCE_NAMES[resource?.key]
    ? resource.key
    : RESOURCE_KEYS[index] || 'stone';
  const capacity = Math.max(1, finite(resource?.capacity, RESOURCE_CAP));
  const stock = Math.max(0, finite(resource?.stock));
  const percent = Math.min(
    100,
    Math.max(0, finite(resource?.percent, (stock / capacity) * 100)),
  );
  const rate = Math.max(0, finite(resource?.rate));
  const breakdown = Array.isArray(resource?.breakdown)
    ? resource.breakdown
    : resource?.sources;
  return {
    ...resource,
    key,
    capacity,
    stock,
    percent,
    rate,
    full: resource?.full === true,
    nearFull: resource?.nearFull === true,
    status: typeof resource?.status === 'string' ? resource.status : 'ok',
    hoursToFull:
      resource?.hoursToFull === null ||
      resource?.hoursToFull === undefined ||
      !Number.isFinite(Number(resource.hoursToFull))
        ? null
        : Math.max(0, Number(resource.hoursToFull)),
    breakdown: Array.isArray(breakdown)
      ? breakdown.filter((source) => source && typeof source === 'object')
      : [],
  };
};

const resourceName = (key, t) =>
  t(`wendao.sectEconomy.resource.${key}`, {
    defaultValue: t(RESOURCE_NAMES[key] || key),
  });

const buildingName = (key, t) =>
  t(`wendao.sectEconomy.building.${key}`, {
    defaultValue: t(BUILDING_NAMES[key] || key),
  });

const Cost = ({ cost, t }) => {
  const entries = Object.entries(cost || {}).filter(
    ([key, value]) =>
      Object.prototype.hasOwnProperty.call(RESOURCE_NAMES, key) &&
      finite(value) > 0,
  );
  const rare =
    cost?.rare && finite(cost.rare_n) > 0
      ? `${t(RARE_NAMES[cost.rare] || cost.rare)} ×${formatAmount(cost.rare_n)}`
      : '';
  if (!entries.length && !rare)
    return (
      <span className='sc-economy-muted'>{t('wendao.sectEconomy.none')}</span>
    );
  return (
    <span className='sc-economy-cost'>
      {entries.map(([key, value]) => (
        <span key={key}>
          {resourceName(key, t)} {formatAmount(value)}
        </span>
      ))}
      {rare && <span key='rare'>{rare}</span>}
    </span>
  );
};

const SourceLabel = ({ source, t }) => {
  switch (source.kind) {
    case 'building':
      return t('wendao.sectEconomy.sourceBuilding', {
        name: buildingName(source.building, t),
      });
    case 'worker':
      return t('wendao.sectEconomy.sourceWorker', {
        name: buildingName(source.building, t),
      });
    case 'grand_array':
      return t('wendao.sectEconomy.sourceGrandArray', {
        pct: formatRate(source.percent),
      });
    case 'manual':
      return t('wendao.sectEconomy.sourceManual', {
        pct: formatRate(source.percent),
      });
    case 'alliance':
      return t('wendao.sectEconomy.sourceAlliance', {
        level: source.level || 0,
      });
    case 'outpost':
      return t('wendao.sectEconomy.sourceOutpost');
    default:
      return t('wendao.sectEconomy.sourceOther');
  }
};

const ResourceRow = ({ resource, t }) => {
  const Icon = RESOURCE_ICONS[resource.key] || Gem;
  const statusClass = resource.full
    ? ' is-full'
    : resource.nearFull
      ? ' is-near-full'
      : resource.status === 'zero_rate'
        ? ' is-zero-rate'
        : '';
  return (
    <article
      className={`sc-economy-resource${statusClass}`}
      data-resource={resource.key}
    >
      <div className='sc-economy-resource-head'>
        <span className='sc-economy-resource-name'>
          <Icon size={16} aria-hidden='true' />
          {resourceName(resource.key, t)}
        </span>
        <strong className='sc-economy-rate'>
          +{formatRate(resource.rate)} {t('wendao.sectEconomy.ratePerHour')}
        </strong>
      </div>
      <div
        className='sc-economy-meter'
        aria-label={t('wendao.sectEconomy.inventory')}
      >
        <span
          style={{ width: `${Math.min(100, Math.max(0, resource.percent))}%` }}
        />
      </div>
      <div className='sc-economy-resource-meta'>
        <span>
          {t('wendao.sectEconomy.stock')} {formatAmount(resource.stock)} /{' '}
          {resource.capacity >= RESOURCE_CAP
            ? t('wendao.sectEconomy.capacity')
            : formatAmount(resource.capacity)}
        </span>
        <span>{formatRate(resource.percent)}%</span>
      </div>
      <p className='sc-economy-time'>
        {resource.full
          ? t('wendao.sectEconomy.storageFull')
          : resource.nearFull
            ? t('wendao.sectEconomy.storageNearFull')
            : t('wendao.sectEconomy.toFull', {
                time: formatHours(resource.hoursToFull, t),
              })}
      </p>
      {resource.breakdown.length > 0 ? (
        <ul className='sc-economy-sources'>
          {resource.breakdown.map((source, index) => (
            <li key={`${source.kind}-${index}`}>
              <span>
                <SourceLabel source={source} t={t} />
              </span>
              <strong>+{formatRate(source.amount)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className='sc-economy-muted'>{t('wendao.sectEconomy.noSources')}</p>
      )}
    </article>
  );
};

const UpgradeRow = ({ candidate, t }) => {
  const name =
    candidate.kind === 'building'
      ? buildingName(candidate.key, t)
      : candidate.kind === 'grand_array'
        ? t('wendao.sectEconomy.arrayUpgrade')
        : t('wendao.sectEconomy.outpostUpgrade');
  const delta = Object.entries(candidate.delta || {}).filter(
    ([, value]) => finite(value) > 0,
  );
  return (
    <li
      className={`sc-economy-upgrade${candidate.blocked ? ' is-blocked' : ''}`}
    >
      <div className='sc-economy-upgrade-head'>
        <strong>{name}</strong>
        <span>
          {t('wendao.sectEconomy.nextLevel', { level: candidate.nextLevel })}
        </span>
      </div>
      <div className='sc-economy-upgrade-detail'>
        <span>
          <Cost cost={candidate.cost} t={t} />
        </span>
        <span className='sc-economy-delta'>
          {delta.length
            ? delta.map(([key, value]) => (
                <span key={key}>
                  +{formatRate(value)} {resourceName(key, t)}/
                  {t('wendao.sectEconomy.hourShort')}
                </span>
              ))
            : t('wendao.sectEconomy.noRate')}
        </span>
      </div>
      <div className='sc-economy-upgrade-foot'>
        <span>
          {candidate.blocked
            ? t('wendao.sectEconomy.blocked')
            : candidate.affordable
              ? t('wendao.sectEconomy.affordable')
              : t('wendao.sectEconomy.unavailable')}
        </span>
        <span>
          {t('wendao.sectEconomy.efficiency')}{' '}
          {formatRate(candidate.efficiency)}
        </span>
      </div>
    </li>
  );
};

const Recommendation = ({ candidate, label, t }) => {
  if (!candidate) return null;
  const name =
    candidate.kind === 'building'
      ? buildingName(candidate.key, t)
      : candidate.kind === 'grand_array'
        ? t('wendao.sectEconomy.arrayUpgrade')
        : t('wendao.sectEconomy.outpostUpgrade');
  return (
    <div className='sc-economy-recommendation'>
      <strong>{label}</strong>
      <span>
        {name} →{' '}
        {t('wendao.sectEconomy.nextLevel', { level: candidate.nextLevel })}
      </span>
      <small>
        +{formatRate(candidate.deltaRate)} {t('wendao.sectEconomy.ratePerHour')}
      </small>
    </div>
  );
};

const SectEconomyPanel = ({ sect, outposts, economy: snapshot, utcDay }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const economy = useMemo(
    () => snapshot ?? deriveSectEconomy(sect, outposts, { summaryOnly: !open }),
    [snapshot, sect, outposts, open],
  );
  if (!economy?.founded) return null;
  const resources =
    open && Array.isArray(economy.resources)
      ? economy.resources.map(normalizeResource)
      : [];
  const upgrades =
    open && Array.isArray(economy.upgrades)
      ? economy.upgrades.filter(
          (candidate) => candidate && typeof candidate === 'object',
        )
      : [];
  const bottlenecks = Array.isArray(economy.bottlenecks)
    ? economy.bottlenecks.filter((item) => item && typeof item === 'object')
    : [];
  return (
    <section className='sc-economy-panel' data-testid='sect-economy-panel'>
      <button
        type='button'
        className='sc-economy-toggle'
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t(
          open ? 'wendao.sectEconomy.collapse' : 'wendao.sectEconomy.expand',
        )}
        onClick={() => setOpen((expanded) => !expanded)}
      >
        <span className='sc-economy-icon' aria-hidden='true'>
          <TrendingUp size={18} />
        </span>
        <span className='sc-economy-title'>
          <strong>{t('wendao.sectEconomy.title')}</strong>
          <span>{t('wendao.sectEconomy.subtitle')}</span>
        </span>
        {bottlenecks.length > 0 && (
          <CircleAlert
            size={17}
            aria-label={t('wendao.sectEconomy.bottleneck')}
          />
        )}
        <ChevronDown
          className='sc-economy-chevron'
          size={17}
          aria-hidden='true'
        />
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className='sc-economy-body'>
            <p className='sc-economy-note'>{t('wendao.sectEconomy.kicker')}</p>
            {sect && (
              <SectEconomyAdvisorPanel
                sect={sect}
                outposts={outposts}
                utcDay={utcDay}
              />
            )}
            <div className='sc-economy-grid'>
              {resources.map((resource) => (
                <ResourceRow key={resource.key} resource={resource} t={t} />
              ))}
            </div>
            {bottlenecks.length > 0 && (
              <div className='sc-economy-alert' role='status'>
                <CircleAlert size={16} aria-hidden='true' />
                <span>
                  {bottlenecks
                    .map((item) => resourceName(item.key, t))
                    .join(' · ')}{' '}
                  {t('wendao.sectEconomy.bottleneck')}
                </span>
              </div>
            )}
            <div className='sc-economy-upgrades'>
              <h4>
                <Sparkles size={15} aria-hidden='true' />{' '}
                {t('wendao.sectEconomy.upgrades')}
              </h4>
              {upgrades.length ? (
                <ul>
                  {upgrades.map((candidate) => (
                    <UpgradeRow
                      key={`${candidate.kind}-${candidate.key}`}
                      candidate={candidate}
                      t={t}
                    />
                  ))}
                </ul>
              ) : (
                <p className='sc-economy-muted'>
                  {t('wendao.sectEconomy.noUpgrade')}
                </p>
              )}
              <div className='sc-economy-recommendations'>
                <Recommendation
                  candidate={economy.recommendations?.fastest}
                  label={t('wendao.sectEconomy.fastest')}
                  t={t}
                />
                <Recommendation
                  candidate={economy.recommendations?.bestValue}
                  label={t('wendao.sectEconomy.bestValue')}
                  t={t}
                />
              </div>
            </div>
            <p className='sc-economy-theme-note'>
              {t('wendao.sectEconomy.themeCosmetic')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

export { SectEconomyPanel };
export default React.memo(SectEconomyPanel);
