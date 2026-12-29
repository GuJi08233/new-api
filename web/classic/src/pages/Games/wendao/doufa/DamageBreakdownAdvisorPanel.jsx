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

import React, { memo, useId, useMemo, useState } from 'react';
import { ChevronDown, PieChart } from 'lucide-react';
import { lazyAdvisorReport } from '../advisor_report';
import { useTranslation } from 'react-i18next';
import * as advisor from './damage_breakdown_advisor';
import './damage_breakdown_advisor.css';

function DamageReport({ report, t }) {
  if (report.status === 'invalid') {
    return <span>{t('games.wendao.damageBreakdownAdvisor.invalid')}</span>;
  }
  if (report.status === 'empty') {
    return <span>{t('games.wendao.damageBreakdownAdvisor.empty')}</span>;
  }

  const names = { weapon: t('法宝'), skill: t('法术'), beast: t('灵兽') };
  const { leaders, weak, singleSource, overkillLimit } = report;
  const first = leaders[0];
  return (
    <>
      <strong className='wd-damage-lead'>
        {leaders.length === 1
          ? t('games.wendao.damageBreakdownAdvisor.leader', {
              source: names[first.id],
              pct: first.pct,
            })
          : t('games.wendao.damageBreakdownAdvisor.tie', {
              sources: leaders.map((item) => names[item.id]).join(' · '),
              amount: first.damage,
            })}
      </strong>
      {singleSource && (
        <span>{t('games.wendao.damageBreakdownAdvisor.single')}</span>
      )}
      {!singleSource && weak.length === 0 && (
        <span>{t('games.wendao.damageBreakdownAdvisor.balanced')}</span>
      )}
      {weak.map(({ id, pct }) => (
        <span key={id}>
          <strong>
            {t('games.wendao.damageBreakdownAdvisor.weak', {
              source: names[id],
              pct,
            })}
          </strong>{' '}
          {id === 'weapon'
            ? t('games.wendao.damageBreakdownAdvisor.weaponTip')
            : id === 'skill'
              ? t('games.wendao.damageBreakdownAdvisor.skillTip')
              : t('games.wendao.damageBreakdownAdvisor.beastTip')}
        </span>
      ))}
      <span className='wd-damage-overkill'>
        {overkillLimit === null
          ? t('games.wendao.damageBreakdownAdvisor.unknown')
          : overkillLimit === 0
            ? t('games.wendao.damageBreakdownAdvisor.noOverkill')
            : t('games.wendao.damageBreakdownAdvisor.overkill', {
                amount: overkillLimit,
              })}
      </span>
    </>
  );
}

export default memo(function DamageBreakdownAdvisorPanel({ snapshot }) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(
    () => lazyAdvisorReport(advisor.deriveDamageBreakdownAdvisor, snapshot),
    [snapshot],
  );
  const report = expanded ? getReport() : null;
  return (
    <span
      className='wd-damage-advisor'
      data-testid='damage-breakdown-advisor-panel'
    >
      <button
        type='button'
        data-testid='damage-breakdown-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <PieChart size={17} aria-hidden />
        <strong>{t('games.wendao.damageBreakdownAdvisor.title')}</strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <span
        id={id}
        hidden={!expanded}
        className='wd-damage-report na-tabular-nums'
        data-testid='damage-breakdown-advisor-report'
      >
        {report && <DamageReport report={report} t={t} />}
      </span>
    </span>
  );
});
