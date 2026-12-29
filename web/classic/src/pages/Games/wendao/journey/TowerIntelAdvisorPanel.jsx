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
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveTowerIntelAdvisor } from './tower_intel_advisor';
import './tower_intel_advisor.css';

function IntelReport({ report, t, language }) {
  if (!report) return <p>{t('games.wendao.towerIntelAdvisor.unavailable')}</p>;
  const { floor, hp, dmg, gap, priority, tip, tags, affixes } = report;
  const tag = (key) => t(`wendao.towerIntel.tag.${key}`);
  const tactics = {
    breakShield: t('games.wendao.towerIntelAdvisor.breakShield'),
    burst: t('games.wendao.towerIntelAdvisor.burst'),
    dodge: t('games.wendao.towerIntelAdvisor.dodge'),
    weave: t('games.wendao.towerIntelAdvisor.weave'),
    focus: t('games.wendao.towerIntelAdvisor.focus'),
  };
  const counters = {
    swift_tide: [t('疾风魔潮'), t('games.wendao.towerIntelAdvisor.swift')],
    iron_bastion: [t('铁壁镇渊'), t('games.wendao.towerIntelAdvisor.iron')],
    ember_storm: [t('炽焰狂澜'), t('games.wendao.towerIntelAdvisor.ember')],
    mirror_echo: [t('镜影叠生'), t('games.wendao.towerIntelAdvisor.mirror')],
    star_grace: [t('星辰庇佑'), t('games.wendao.towerIntelAdvisor.star')],
  };
  return (
    <>
      <div className='wd-tia-plan'>
        <strong>{t('games.wendao.towerIntelAdvisor.first', { floor })}</strong>
        {gap?.previousTags && (
          <p className='wd-tia-gap'>
            {gap.previousTags.map(tag).join(' · ')} →{' '}
            {tags.map(tag).join(' · ')}
          </p>
        )}
        <p>{tactics[tip]}</p>
      </div>
      <div>
        <strong>
          {t('games.wendao.towerIntelAdvisor.scale', { hp, dmg })}
        </strong>
        {gap && (
          <p className='wd-tia-gap'>
            {t('games.wendao.towerIntelAdvisor.gap', {
              floor: floor - 1,
              hp: gap.hp.toLocaleString(language),
              dmg: gap.dmg.toLocaleString(language),
            })}
          </p>
        )}
        {priority === 'avoid' && (
          <p>{t('games.wendao.towerIntelAdvisor.avoid')}</p>
        )}
        {priority === 'sustain' && (
          <p>{t('games.wendao.towerIntelAdvisor.sustain')}</p>
        )}
      </div>
      {affixes.length > 0 && (
        <div>
          <strong>{t('games.wendao.towerIntelAdvisor.order')}</strong>
          <ol>
            {affixes.map((key, index) => (
              <li key={key}>
                <span aria-hidden='true'>{index + 1}</span>
                <p>
                  <strong>{counters[key][0]}</strong> · {counters[key][1]}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

const TowerIntelAdvisorPanel = React.memo(function TowerIntelAdvisorPanel({
  tower,
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined) report = deriveTowerIntelAdvisor(tower);
      return report;
    };
  }, [tower]);
  return (
    <section
      className='wd-tower-intel-advisor'
      data-testid='tower-intel-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='tower-intel-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <ShieldCheck aria-hidden size={18} />
        <strong id={id + '-title'}>
          {t('games.wendao.towerIntelAdvisor.title')}
        </strong>
        <ChevronDown aria-hidden size={17} />
      </button>
      <div hidden={!expanded} id={id}>
        {expanded && (
          <div
            className='wd-tia-report'
            data-testid='tower-intel-advisor-report'
          >
            <IntelReport report={getReport()} t={t} language={i18n.language} />
          </div>
        )}
      </div>
    </section>
  );
});

export default TowerIntelAdvisorPanel;
