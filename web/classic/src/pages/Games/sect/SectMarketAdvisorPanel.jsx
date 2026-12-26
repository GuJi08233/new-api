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
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getPillText, getRareText, getResourceNames } from './text';
import { deriveMarketAdvisor } from './sect_market_advisor';
import './sect_market_advisor.css';

const formatNumber = (language, value) => {
  if (!Number.isFinite(value)) return '—';
  try {
    return new Intl.NumberFormat(language).format(value);
  } catch {
    return new Intl.NumberFormat().format(value);
  }
};

const formatPrice = (language, value) =>
  Number.isFinite(value) ? formatNumber(language, Math.round(value)) : '—';

// Go stores a listing's total price as an integer, while the market page and
// the advisor derive a per-unit reference from total / count. Keep fractional
// unit prices visible instead of rounding them to a whole stone.
const formatUnitPrice = (language, value) => {
  if (!Number.isFinite(value)) return '—';
  if (value >= 10) return formatNumber(language, Math.round(value));
  try {
    return new Intl.NumberFormat(language, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
};

function goodsLabel(t, key) {
  const resources = getResourceNames(t);
  const pills = getPillText(t);
  const rares = getRareText(t);
  if (key?.startsWith('pill_')) return pills[key.slice(5)]?.name || key;
  if (key?.startsWith('rare_')) return rares[key.slice(5)]?.name || key;
  return (
    resources[key] || key || t('games.wendao.sectMarketAdvisor.unknownGoods')
  );
}

function Metric({ label, value, note }) {
  return (
    <div className='sc-sect-market-advisor-metric'>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

function DiscountRows({ rows, language, t }) {
  if (!rows.length)
    return (
      <p className='sc-sect-market-advisor-muted'>
        {t('games.wendao.sectMarketAdvisor.discountEmpty')}
      </p>
    );
  return (
    <ul className='sc-sect-market-advisor-list'>
      {rows.map((row, index) => (
        <li key={`${row.id || row.goods}-${index}`}>
          <div>
            <strong>{goodsLabel(t, row.goods)}</strong>
            <span>
              {t('games.wendao.sectMarketAdvisor.quantity', {
                n: formatNumber(language, row.count),
              })}
            </span>
          </div>
          <div>
            <b className='sc-sect-market-advisor-good'>
              −{row.discountPct.toFixed(1)}%
            </b>
            <span>
              {formatUnitPrice(language, row.unitPrice)} /{' '}
              {formatUnitPrice(language, row.referencePrice)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function InventoryRows({ rows, language, t }) {
  if (!rows.length)
    return (
      <p className='sc-sect-market-advisor-muted'>
        {t('games.wendao.sectMarketAdvisor.inventoryEmpty')}
      </p>
    );
  return (
    <ul className='sc-sect-market-advisor-list'>
      {rows.map((row) => (
        <li key={row.goods}>
          <div>
            <strong>{goodsLabel(t, row.goods)}</strong>
            <span>
              {t('games.wendao.sectMarketAdvisor.stock', {
                n: formatNumber(language, row.stock),
              })}
            </span>
          </div>
          <div>
            <b>{t('games.wendao.sectMarketAdvisor.netTakeHome')}</b>
            <span>
              {t('games.wendao.sectMarketAdvisor.netStone', {
                n: formatPrice(language, row.netStone),
              })}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ReferenceRows({ report, language, t }) {
  if (!report.references.length)
    return (
      <p className='sc-sect-market-advisor-muted'>
        {t('games.wendao.sectMarketAdvisor.referenceEmpty')}
      </p>
    );
  return (
    <ul className='sc-sect-market-advisor-reference'>
      {report.references.map((row) => (
        <li key={row.goods}>
          <span>{goodsLabel(t, row.goods)}</span>
          <b>{formatUnitPrice(language, row.unitPrice)}</b>
        </li>
      ))}
    </ul>
  );
}

function Report({ report, language, t }) {
  if (!report.hasSnapshot && !report.hasSect)
    return <p>{t('games.wendao.sectMarketAdvisor.missing')}</p>;
  if (!report.founded)
    return <p>{t('games.wendao.sectMarketAdvisor.notFounded')}</p>;
  if (!report.hasSnapshot)
    return <p>{t('games.wendao.sectMarketAdvisor.missing')}</p>;
  const daily = report.daily;
  return (
    <>
      <p className='sc-sect-market-advisor-summary'>
        {report.canTrade
          ? t('games.wendao.sectMarketAdvisor.ready')
          : t('games.wendao.sectMarketAdvisor.locked', {
              hall: report.hall ?? '—',
              min: report.rules.minHall,
            })}
      </p>
      <dl className='sc-sect-market-advisor-metrics'>
        <Metric
          label={t('games.wendao.sectMarketAdvisor.tax')}
          value={`${report.taxPct}%`}
          note={t('games.wendao.sectMarketAdvisor.taxNote', {
            reduction: report.taxReductionPct,
            net: report.netTaxPct,
          })}
        />
        <Metric
          label={t('games.wendao.sectMarketAdvisor.listings')}
          value={`${report.listingCount} / ${report.listingLimit}`}
          note={t('games.wendao.sectMarketAdvisor.listingsLeft', {
            n: report.listingRemaining,
          })}
        />
        <Metric
          label={t('games.wendao.sectMarketAdvisor.daily')}
          value={
            daily.unlimited
              ? t('games.wendao.sectMarketAdvisor.unlimited')
              : `${daily.remaining} / ${daily.limit}`
          }
          note={
            daily.unlimited
              ? t('games.wendao.sectMarketAdvisor.dailyNote')
              : t('games.wendao.sectMarketAdvisor.dailyLeft', {
                  n: daily.remaining,
                })
          }
        />
      </dl>
      <section>
        <h5>{t('games.wendao.sectMarketAdvisor.reference')}</h5>
        <ReferenceRows report={report} language={language} t={t} />
      </section>
      <section>
        <h5>{t('games.wendao.sectMarketAdvisor.discountRadar')}</h5>
        <DiscountRows rows={report.discounts} language={language} t={t} />
      </section>
      <section>
        <h5>{t('games.wendao.sectMarketAdvisor.inventoryRadar')}</h5>
        <InventoryRows rows={report.inventory} language={language} t={t} />
      </section>
      {report.spreads.length > 0 && (
        <p className='sc-sect-market-advisor-muted'>
          {t('games.wendao.sectMarketAdvisor.spread', {
            n: report.spreads[0].spreadPct.toFixed(1),
          })}
        </p>
      )}
      {(report.listingsTruncated || report.mineTruncated) && (
        <p className='sc-sect-market-advisor-muted'>
          {t('games.wendao.sectMarketAdvisor.truncated')}
        </p>
      )}
      <p className='sc-sect-market-advisor-footnote'>
        {t('games.wendao.sectMarketAdvisor.snapshot')}
      </p>
    </>
  );
}

function sameRules(a, b) {
  return (
    a === b ||
    (a &&
      b &&
      a.minHall === b.minHall &&
      a.maxListings === b.maxListings &&
      a.taxPct === b.taxPct &&
      a.ttl === b.ttl &&
      a.maxPrice === b.maxPrice)
  );
}

function sameDaily(a, b) {
  return (
    a === b ||
    (a &&
      b &&
      a.limit === b.limit &&
      a.used === b.used &&
      a.remaining === b.remaining &&
      a.unlimited === b.unlimited)
  );
}

function sameAdvisorProps(a, b) {
  return (
    a.founded === b.founded &&
    a.hall === b.hall &&
    a.hasSnapshot === b.hasSnapshot &&
    a.hasSect === b.hasSect &&
    sameRules(a.rules, b.rules) &&
    a.listings === b.listings &&
    a.mine === b.mine &&
    a.offers === b.offers &&
    a.stockSect === b.stockSect &&
    a.heroEssence === b.heroEssence &&
    sameDaily(a.daily, b.daily)
  );
}

const SectMarketAdvisorPanel = React.memo(function SectMarketAdvisorPanel(
  props,
) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveMarketAdvisor(props) : null),
    [expanded, props],
  );
  const language = i18n.resolvedLanguage || i18n.language;
  return (
    <section
      className='sc-sect-market-advisor'
      data-testid='sect-market-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='sect-market-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <span aria-hidden='true'>🏪</span>
        <strong id={id + '-title'}>
          {t('games.wendao.sectMarketAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div
            className='sc-sect-market-advisor-body'
            data-testid='sect-market-advisor-report'
          >
            <Report report={report} language={language} t={t} />
          </div>
        )}
      </div>
    </section>
  );
}, sameAdvisorProps);

export default SectMarketAdvisorPanel;
