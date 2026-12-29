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
import { CalendarDays, ChevronDown, Gem } from 'lucide-react';
import { lazyAdvisorReport } from '../wendao/advisor_report';
import { useTranslation } from 'react-i18next';
import { deriveAllianceVaultAdvisor } from './alliance_vault_advisor';
import './alliance_vault_advisor.css';

function exchangeAdvice(row, t, format) {
  switch (row.status) {
    case 'ready':
      return t('games.wendao.allianceVaultAdvisor.ready', {
        lots: row.lots,
        cost: format(row.spend),
        amount: format(row.reward),
      });
    case 'sold':
      return t('games.wendao.allianceVaultAdvisor.sold');
    case 'locked':
      return t('games.wendao.allianceVaultAdvisor.locked', {
        level: row.level,
      });
    case 'hero':
      return t('games.wendao.allianceVaultAdvisor.hero');
    case 'space':
      return t('games.wendao.allianceVaultAdvisor.space');
    case 'short':
      return t('games.wendao.allianceVaultAdvisor.short', {
        gap: format(row.gap),
      });
    case 'reserved':
      return t('games.wendao.allianceVaultAdvisor.reserved');
    default:
      return t('games.wendao.allianceVaultAdvisor.unknown');
  }
}

function Report({ report, t, language }) {
  if (report.status === 'join')
    return <p>{t('games.wendao.allianceVaultAdvisor.join')}</p>;
  if (report.status === 'refresh')
    return <p>{t('games.wendao.allianceVaultAdvisor.refresh')}</p>;

  const { format } = new Intl.NumberFormat(language);
  return (
    <>
      <div className='sc-ava-summary'>
        <strong>
          {t('games.wendao.allianceVaultAdvisor.budget', {
            contribution: format(report.contribution),
            spend: format(report.spend),
            balance: format(report.balance),
          })}
        </strong>
        <p>
          {report.lots
            ? t('games.wendao.allianceVaultAdvisor.plan', { lots: report.lots })
            : t('games.wendao.allianceVaultAdvisor.none')}
        </p>
      </div>
      {report.partial && (
        <p className='sc-ava-warning'>
          {t('games.wendao.allianceVaultAdvisor.partial')}
        </p>
      )}
      <ul className='sc-ava-grid'>
        {report.rows.map((row) => (
          <li key={row.id} className={row.lots ? 'is-planned' : undefined}>
            <strong>
              {t(
                'wendao.allianceVaultGuide.item.' +
                  row.id.slice('vault_'.length),
              )}{' '}
              × {format(row.amount)}
            </strong>
            <span>
              {t('games.wendao.allianceVaultAdvisor.quota', {
                cost: format(row.cost),
                left: row.remaining,
                limit: row.limit,
              })}
            </span>
            <b>{exchangeAdvice(row, t, format)}</b>
          </li>
        ))}
      </ul>
      <p className='sc-ava-reset'>
        <CalendarDays size={16} aria-hidden />
        <span>
          {report.reset
            ? t('games.wendao.allianceVaultAdvisor.reset', {
                date: new Date(report.reset).toLocaleDateString(language, {
                  timeZone: 'UTC',
                }),
              })
            : t('games.wendao.allianceVaultAdvisor.weekly')}
        </span>
      </p>
    </>
  );
}

const AllianceVaultAdvisorPanel = React.memo(
  function AllianceVaultAdvisorPanel(props) {
    const { t, i18n } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const getReport = useMemo(
      () => lazyAdvisorReport(deriveAllianceVaultAdvisor, props),
      [props],
    );
    const report = expanded ? getReport() : null;
    return (
      <section
        className='sc-alliance-vault-advisor'
        data-testid='alliance-vault-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='alliance-vault-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Gem size={17} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.allianceVaultAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div
              className='sc-ava-report'
              data-testid='alliance-vault-advisor-report'
            >
              <Report
                report={report}
                t={t}
                language={i18n.resolvedLanguage || i18n.language}
              />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default AllianceVaultAdvisorPanel;
