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
import { ChevronDown, Scale } from 'lucide-react';
import { lazyAdvisorReport } from '../wendao/advisor_report';
import { useTranslation } from 'react-i18next';
import { deriveSectEconomyAdvisor } from './sect_economy_advisor';
import './sect_economy_advisor.css';

function EconomyReport({ report, t, language }) {
  if (report.status !== 'ready') {
    return (
      <p role='status'>
        {report.status === 'stale'
          ? t('games.wendao.sectEconomyAdvisor.stale')
          : t('games.wendao.sectEconomyAdvisor.unavailable')}
      </p>
    );
  }

  const { stock, output, budget, net, balance, gap, trade } = report;
  const number = new Intl.NumberFormat(language, {
    maximumFractionDigits: 2,
  }).format;
  const percent = new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format;
  const labels = {
    building: t('games.wendao.sectEconomyAdvisor.buildings'),
    grand_array: t('games.wendao.sectEconomyAdvisor.array'),
    outpost: t('games.wendao.sectEconomyAdvisor.outposts'),
  };
  let saving;
  switch (report.saving) {
    case 'defer':
      saving = t('games.wendao.sectEconomyAdvisor.defer', {
        item: labels[budget.items[0].kind],
      });
      break;
    case 'reserve':
      saving = t('games.wendao.sectEconomyAdvisor.reserve', {
        used: number(-net),
      });
      break;
    default:
      saving = t('games.wendao.sectEconomyAdvisor.surplus');
  }

  return (
    <>
      <p>
        {t('games.wendao.sectEconomyAdvisor.scope', { hours: report.hours })}
      </p>
      <dl className='sc-sea-totals'>
        <div>
          <dt>{t('games.wendao.sectEconomyAdvisor.stock')}</dt>
          <dd>{number(stock)}</dd>
        </div>
        <div>
          <dt>{t('games.wendao.sectEconomyAdvisor.net')}</dt>
          <dd className={net < 0 ? 'sc-sea-risk' : 'sc-sea-gain'}>
            {number(net)}
          </dd>
        </div>
        <div>
          <dt>
            {gap
              ? t('games.wendao.sectEconomyAdvisor.gap')
              : t('games.wendao.sectEconomyAdvisor.balance')}
          </dt>
          <dd className={gap ? 'sc-sea-risk' : 'sc-sea-gain'}>
            {number(gap || balance)}
          </dd>
        </div>
      </dl>
      <div className='sc-sea-columns'>
        <div>
          <h4>
            {t('games.wendao.sectEconomyAdvisor.production')}{' '}
            <span>{number(output.income)}</span>
          </h4>
          <dl>
            <div>
              <dt>{t('games.wendao.sectEconomyAdvisor.hourly')}</dt>
              <dd>{number(output.hourly)}</dd>
            </div>
            {output.outpostShare !== null && (
              <>
                <div>
                  <dt>{t('games.wendao.sectEconomyAdvisor.main')}</dt>
                  <dd>
                    {number(output.main)} · {percent(1 - output.outpostShare)}
                  </dd>
                </div>
                <div>
                  <dt>{t('games.wendao.sectEconomyAdvisor.branch')}</dt>
                  <dd>
                    {number(output.outpost)} · {percent(output.outpostShare)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
        <div>
          <h4>
            {t('games.wendao.sectEconomyAdvisor.cost')}{' '}
            <span>{number(budget.total)}</span>
          </h4>
          {budget.items.length > 0 ? (
            <dl>
              {budget.items.map(({ kind, amount, share }) => (
                <div key={kind}>
                  <dt>{labels[kind]}</dt>
                  <dd>
                    {number(amount)} · {percent(share)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>{t('games.wendao.sectEconomyAdvisor.empty')}</p>
          )}
        </div>
      </div>
      <div className='sc-sea-advice'>
        <p>{saving}</p>
        <p>
          {report.growth === 'restore'
            ? t('games.wendao.sectEconomyAdvisor.restore')
            : t('games.wendao.sectEconomyAdvisor.workers')}
        </p>
      </div>
      <h4>{t('games.wendao.sectEconomyAdvisor.trades')}</h4>
      {trade && (trade.sales > 0 || trade.purchases > 0) ? (
        <dl className='sc-sea-totals'>
          <div>
            <dt>{t('games.wendao.sectEconomyAdvisor.sales')}</dt>
            <dd>{number(trade.sales)}</dd>
          </div>
          <div>
            <dt>{t('games.wendao.sectEconomyAdvisor.purchases')}</dt>
            <dd>{number(trade.purchases)}</dd>
          </div>
          <div>
            <dt>{t('games.wendao.sectEconomyAdvisor.tradeNet')}</dt>
            <dd className={trade.net < 0 ? 'sc-sea-risk' : 'sc-sea-gain'}>
              {number(trade.net)}
            </dd>
          </div>
        </dl>
      ) : (
        <p>
          {trade
            ? t('games.wendao.sectEconomyAdvisor.noTrades')
            : t('games.wendao.sectEconomyAdvisor.unavailable')}
        </p>
      )}
      <p>{t('games.wendao.sectEconomyAdvisor.logScope')}</p>
    </>
  );
}

const SectEconomyAdvisorPanel = React.memo(function SectEconomyAdvisorPanel({
  sect,
  outposts,
  utcDay,
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveSectEconomyAdvisor, sect, outposts, utcDay),
    [sect, outposts, utcDay],
  );
  const report = expanded ? getReport() : null;
  return (
    <section
      className='sc-economy-advisor'
      data-testid='sect-economy-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='sect-economy-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <Scale size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectEconomyAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div
            className='sc-sea-report'
            data-testid='sect-economy-advisor-report'
          >
            <EconomyReport
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          </div>
        )}
      </div>
    </section>
  );
});

export default SectEconomyAdvisorPanel;
