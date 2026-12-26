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
import { ChevronDown, Flame, Hammer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveForgeAdvisor } from './forge_advisor';
import { getEquipCatalystText, getEquipQualityText } from './text';
import './forge_advisor.css';

function recommendation(t, report) {
  switch (report.decision) {
    case 'build':
      return t('games.wendao.forgeAdvisor.build');
    case 'battle':
      return t('games.wendao.forgeAdvisor.battle');
    case 'space':
      return t('games.wendao.forgeAdvisor.space', {
        n: report.pity?.missing.slots ?? 1,
      });
    case 'materials':
      return t('games.wendao.forgeAdvisor.materials');
    case 'skipHerb':
      return t('games.wendao.forgeAdvisor.skipHerb');
    case 'ready':
      return t('games.wendao.forgeAdvisor.ready');
    case 'upgrade':
      return t('games.wendao.forgeAdvisor.upgrade');
    case 'ten':
      return t('games.wendao.forgeAdvisor.ten');
    case 'finish':
      return t('games.wendao.forgeAdvisor.finish', { n: report.pity.n });
    default:
      return t('games.wendao.forgeAdvisor.partial');
  }
}

function Budget({ plan, herb, t }) {
  const { missing } = plan;
  const items = [
    ['stone', t('灵石')],
    ['ore', t('玄铁')],
  ];
  if (plan.herbs) items.push(['herbs', herb]);
  return (
    <div className='wd-fa-cost'>
      {items.map(([key, label]) => (
        <span key={key}>
          {label} <b>{plan[key]}</b>
          {missing[key] > 0 && (
            <em>
              {' '}
              {t('games.wendao.forgeAdvisor.short', { n: missing[key] })}
            </em>
          )}
        </span>
      ))}
      {missing.slots > 0 && (
        <em>{t('games.wendao.forgeAdvisor.slots', { n: missing.slots })}</em>
      )}
      {plan.covered && <b>{t('games.wendao.forgeAdvisor.covered')}</b>}
    </div>
  );
}

function ForgeReport({ report, t, language }) {
  const { single, ten, pity, salvage, upgrade, catalyst } = report;
  const herb = getEquipCatalystText(t)[catalyst].name;
  const fmt = new Intl.NumberFormat(language, { maximumFractionDigits: 3 });
  return (
    <div className='wd-fa-report' data-testid='forge-advisor-report'>
      <div className='wd-fa-advice' aria-live='polite'>
        <strong data-testid='forge-advisor-decision'>
          {recommendation(t, report)}
        </strong>
        {single && (
          <>
            <p>
              {herb} ·{' '}
              {t('games.wendao.forgeAdvisor.capacity', {
                n: report.available,
                free: report.free,
                batches: report.batches,
              })}
            </p>
            {catalyst && report.plain > report.available && (
              <p>{t('games.wendao.forgeAdvisor.plain', { n: report.plain })}</p>
            )}
          </>
        )}
      </div>
      {pity && (
        <section data-testid='forge-advisor-pity'>
          <h4>
            <Flame aria-hidden size={16} />
            {t('games.wendao.forgeAdvisor.guarantee', { n: pity.n })}
            <b>
              {pity.points} / {pity.max}
            </b>
          </h4>
          <Budget plan={pity} herb={herb} t={t} />
          <p>{t('games.wendao.forgeAdvisor.reset')}</p>
        </section>
      )}
      {salvage && (
        <section data-testid='forge-advisor-salvage'>
          <h4>
            {t('games.wendao.forgeAdvisor.salvage', {
              grade: getEquipQualityText(t)[salvage.grade],
              n: salvage.count,
            })}
          </h4>
          <p>
            {t('灵石')} +{salvage.stone} · {t('玄铁')} +{salvage.ore} ·{' '}
            {t('器魂')} +{salvage.essence}
          </p>
          <p>{t('games.wendao.forgeAdvisor.protected')}</p>
        </section>
      )}
      {single && (
        <section data-testid='forge-advisor-series'>
          <h4>{t('games.wendao.forgeAdvisor.single')}</h4>
          {single.expected && (
            <p>
              {t('games.wendao.forgeAdvisor.chance', {
                high: Math.round(single.expected.high * 100),
                immortal: Math.round(single.expected.immortal * 100),
              })}
            </p>
          )}
          <Budget plan={single} herb={herb} t={t} />
          <h4>{t('games.wendao.forgeAdvisor.series')}</h4>
          {ten.expected && (
            <p>
              {t('games.wendao.forgeAdvisor.expectation', {
                high: fmt.format(ten.expected.high),
                immortal: fmt.format(ten.expected.immortal),
              })}
            </p>
          )}
          <Budget plan={ten} herb={herb} t={t} />
          <p>{t('games.wendao.forgeAdvisor.method')}</p>
        </section>
      )}
      {upgrade ? (
        <section data-testid='forge-advisor-upgrade'>
          <h4>{t('games.wendao.forgeAdvisor.level', { n: upgrade.level })}</h4>
          <Budget plan={upgrade} t={t} />
          {upgrade.before?.n > 0 && (
            <p>
              {t('games.wendao.forgeAdvisor.compare', {
                a: upgrade.before.n,
                b: upgrade.after.n,
                before: fmt.format(upgrade.before.high),
                after: fmt.format(upgrade.after.high),
              })}
            </p>
          )}
        </section>
      ) : (
        <p>
          {report.level >= report.maxLevel
            ? t('games.wendao.forgeAdvisor.maxed')
            : t('games.wendao.forgeAdvisor.capped')}
        </p>
      )}
    </div>
  );
}

const ForgeAdvisorPanel = React.memo(function ForgeAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveForgeAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='wd-fa-panel'
      data-testid='forge-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='forge-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <Hammer size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.forgeAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <ForgeReport report={report} t={t} language={i18n.language} />
        )}
      </div>
    </section>
  );
});

export default ForgeAdvisorPanel;
