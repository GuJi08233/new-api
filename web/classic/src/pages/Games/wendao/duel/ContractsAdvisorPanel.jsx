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
import { ChevronDown, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getResourceNames } from '../../sect/text';
import {
  getRegionText,
  getTierNames,
  REGION_IDS,
  contractRewardLine,
} from './text';
import { deriveContractsAdvisor } from './contracts_advisor';
import './contracts_advisor.css';

function ContractReport({ report, t, language }) {
  const { rows, day, period, maxTries, partial } = report;
  const regions = getRegionText(t);
  const tiers = getTierNames(t);
  const resources = getResourceNames(t);
  const ratio = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const statuses = {
    active: t('games.wendao.contractsAdvisor.active'),
    occupied: t('games.wendao.contractsAdvisor.occupied'),
    blocked: t('games.wendao.contractsAdvisor.blocked'),
    busy: t('games.wendao.contractsAdvisor.busy'),
    locked: t('games.wendao.contractsAdvisor.locked'),
    spent: t('games.wendao.contractsAdvisor.spent'),
    done: t('games.wendao.contractsAdvisor.done'),
    unknown: t('games.wendao.contractsAdvisor.unknown'),
    stale: t('games.wendao.contractsAdvisor.stale'),
  };
  const encounters = [
    t('games.wendao.contractsAdvisor.sweep'),
    t('games.wendao.contractsAdvisor.elite'),
    t('games.wendao.contractsAdvisor.boss'),
  ];
  return (
    <div className='wd-contract-report' data-testid='contracts-advisor-report'>
      {day && (
        <strong>{t('games.wendao.contractsAdvisor.day', { day })}</strong>
      )}
      {period === 'soon' && (
        <strong className='wd-contract-risk'>
          {t('games.wendao.contractsAdvisor.soon')}
        </strong>
      )}
      {period === 'stale' && (
        <strong className='wd-contract-risk'>{statuses.stale}</strong>
      )}
      {(partial || period === 'unknown' || !rows.length) && (
        <p className='wd-contract-risk'>{statuses.unknown}</p>
      )}
      <p>{t('games.wendao.contractsAdvisor.reset')}</p>
      {rows.some((row) => row.kind === 'task') && (
        <p>{t('games.wendao.contractsAdvisor.disciple')}</p>
      )}
      {rows.some((row) => row.priority) && (
        <p>{t('games.wendao.contractsAdvisor.order')}</p>
      )}
      {rows.map((row) => {
        const { reward, priority, tier, region, tries } = row;
        const rate = row.perWave == null ? null : ratio.format(row.perWave);
        return (
          <div className='wd-contract-card' key={row.id}>
            <div className='wd-contract-heading'>
              <strong>
                #{row.index + 1} · {regions[REGION_IDS[region]].name} ·{' '}
                {tiers[tier - 1]}
              </strong>
              <strong
                className={priority ? 'wd-contract-rank' : 'wd-contract-risk'}
              >
                {priority
                  ? t('games.wendao.contractsAdvisor.rank', { n: priority })
                  : statuses[row.status]}
              </strong>
            </div>
            <p>
              {encounters[tier - 1]} ·{' '}
              {t('games.wendao.contractsAdvisor.scale', {
                hp: row.hp,
                damage: row.damage,
              })}
            </p>
            {tries !== null && (
              <p className={row.lastTry ? 'wd-contract-risk' : undefined}>
                {t('games.wendao.contractsAdvisor.tries', {
                  n: tries,
                  max: maxTries,
                })}
                {row.lastTry && (
                  <> · {t('games.wendao.contractsAdvisor.last')}</>
                )}
              </p>
            )}
            {reward && (
              <>
                <p>{contractRewardLine(row, resources, t)}</p>
                <strong className='wd-contract-rank'>
                  {row.kind === 'task'
                    ? t('games.wendao.contractsAdvisor.meritRate', { rate })
                    : t('games.wendao.contractsAdvisor.stoneRate', { rate })}
                </strong>
              </>
            )}
          </div>
        );
      })}
      <p className='wd-contract-note'>
        {t('games.wendao.contractsAdvisor.readOnly')}
      </p>
    </div>
  );
}

const ContractsAdvisorPanel = React.memo(function ContractsAdvisorPanel(props) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // The list already reads its own display fields. A standalone panel can
  // instead defer reading the raw snapshot until the first expansion.
  const getReport = useMemo(() => {
    let report;
    return () => (report ??= deriveContractsAdvisor(props));
  }, [props]);

  return (
    <section
      className='wd-contracts-advisor'
      data-testid='contracts-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='contracts-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((value) => !value)}
      >
        <ScrollText size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.contractsAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <ContractReport report={getReport()} t={t} language={i18n.language} />
        )}
      </div>
    </section>
  );
});

export default ContractsAdvisorPanel;
