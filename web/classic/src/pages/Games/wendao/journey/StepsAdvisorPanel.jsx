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

import React, { useCallback, useId, useMemo, useState } from 'react';
import { ChevronDown, Crown, Mountain, Skull, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getEnemyNames } from '../../dungeon/text';
import {
  discipleName,
  getPillText,
  getRealmNames,
  getResourceNames,
} from '../../sect/text';
import { getNodeKindNames } from './text';
import { deriveStepsAdvisor, STEP_REWARDS } from './steps_advisor';
import './steps_advisor.css';

const icons = { combat: Swords, elite: Skull, boss: Crown };

function FirstClearRewards({ report, t, language }) {
  const { toBoss, remaining, top } = report;
  const format = new Intl.NumberFormat(language).format;
  const names = {
    exp: t('games.wendao.stepsAdvisor.exp'),
    ...getResourceNames(t),
  };
  const pills = getPillText(t);
  return (
    <div>
      <table className='jn-sa-rewards'>
        <caption>{t('games.wendao.stepsAdvisor.rewards')}</caption>
        <thead>
          <tr>
            <th scope='col'>{t('games.wendao.stepsAdvisor.reward')}</th>
            {toBoss && (
              <th scope='col'>
                {t('games.wendao.stepsAdvisor.toBoss', { step: toBoss.step })}
              </th>
            )}
            <th scope='col'>
              {t('games.wendao.stepsAdvisor.toTop', { step: top })}
            </th>
          </tr>
        </thead>
        <tbody>
          {STEP_REWARDS.map((key) => (
            <tr key={key}>
              <th scope='row'>{names[key]}</th>
              {toBoss && <td>{format(toBoss[key])}</td>}
              <td>{format(remaining[key])}</td>
            </tr>
          ))}
          {Object.entries(remaining.pills).map(([id, count]) => (
            <tr key={id} className='jn-sa-pill'>
              <th scope='row'>{pills[id].name}</th>
              {toBoss && <td>×{toBoss.pills[id] ?? 0}</td>}
              <td>×{count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {remaining.partial && (
        <p className='jn-sa-alert'>{t('games.wendao.stepsAdvisor.partial')}</p>
      )}
      {toBoss && (
        <p className='jn-sa-note'>{t('games.wendao.stepsAdvisor.estimate')}</p>
      )}
    </div>
  );
}

function StepsReport({ report, t, language }) {
  if (report.status === 'locked')
    return <p>{t('重铸封印、走完第五章的尾声之后开放。')}</p>;
  if (report.status === 'unavailable')
    return <p>{t('games.wendao.stepsAdvisor.unavailable')}</p>;
  const { cleared, top, route, team, max, bonus } = report;
  if (report.status === 'summit') {
    return (
      <p className='jn-sa-progress'>
        {t('games.wendao.stepsAdvisor.summit', { cleared, top })}
      </p>
    );
  }
  const kinds = getNodeKindNames(t);
  const enemies = getEnemyNames(t);
  const realms = getRealmNames(t);
  return (
    <>
      <div className='jn-sa-progress'>
        <strong>
          {t('games.wendao.stepsAdvisor.progress', { cleared, top })}
        </strong>
        <progress value={cleared} max={top} aria-label={t('问心阶')} />
      </div>
      {report.traveling && (
        <p className='jn-sa-alert'>{t('games.wendao.stepsAdvisor.travel')}</p>
      )}
      {report.meditating && (
        <p className='jn-sa-alert'>
          {t('games.wendao.stepsAdvisor.meditation')}
        </p>
      )}
      <ol className='jn-sa-route'>
        {route.map(({ step, kind, distance, enemies: foes, hp, dmg }) => {
          const Icon = icons[kind];
          return (
            <li key={step} className={`is-${kind}`}>
              <div className='jn-sa-heading'>
                <Icon size={15} aria-hidden />
                <strong>
                  {t('第 {{n}} 级', { n: step })} · {kinds[kind]}
                </strong>
                <span>
                  {t('games.wendao.stepsAdvisor.distance', { n: distance })}
                </span>
              </div>
              <p>
                {foes
                  .map((id) =>
                    Object.hasOwn(enemies, id)
                      ? t('{{name}}的心魔', { name: enemies[id] })
                      : '—',
                  )
                  .join(' · ') || '—'}
              </p>
              <p className='jn-sa-note'>
                {t('生命 ×{{hp}}% · 伤害 ×{{dmg}}%', {
                  hp: hp ?? '—',
                  dmg: dmg ?? '—',
                })}
              </p>
            </li>
          );
        })}
      </ol>
      <FirstClearRewards report={report} t={t} language={language} />
      <div className='jn-sa-team'>
        <strong>
          {t('games.wendao.stepsAdvisor.team', { n: team.length, max })}
        </strong>
        {team.length ? (
          <>
            <ol>
              {team.map((d) => (
                <li key={d.id}>
                  <b>{discipleName(d.name, language).trim() || `#${d.id}`}</b>
                  {' · '}
                  {t('{{realm}} · 第 {{layer}} 层', {
                    realm: realms[d.realm] ?? '—',
                    layer: d.layer,
                  })}
                </li>
              ))}
            </ol>
            {bonus && (
              <p>{t('随行加成：伤害 +{{damage}}% · 生命 +{{hp}}', bonus)}</p>
            )}
            <p className='jn-sa-note'>
              {t('games.wendao.stepsAdvisor.manual')}
            </p>
          </>
        ) : (
          <p className='jn-sa-note'>{t('games.wendao.stepsAdvisor.solo')}</p>
        )}
      </div>
    </>
  );
}

const StepsAdvisorPanel = React.memo(function StepsAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const toggle = useCallback(() => setExpanded((open) => !open), []);
  const report = useMemo(
    () => (expanded ? deriveStepsAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='jn-steps-advisor'
      aria-labelledby={`${id}-title`}
      data-testid='steps-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='steps-advisor-toggle'
        onClick={toggle}
      >
        <Mountain size={19} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.stepsAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='jn-sa-report' data-testid='steps-advisor-report'>
            <StepsReport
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

export default StepsAdvisorPanel;
