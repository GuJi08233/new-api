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
import { ChevronDown, Orbit } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { activeModsList } from '../doufa/text';
import { deriveMeridianAdvisor } from './meridian_advisor';
import './meridian_advisor.css';

const nodeName = (t, id) => t(`wendao.meridianResonance.node.${id}`);
const setName = (t, id) => t(`wendao.meridianResonance.set.${id}`);

function materials(t, cost) {
  return `${t('wendao.meridianCodex.stone')} ×${cost.stone} · ${t('wendao.meridianCodex.essence')} ×${cost.essence}`;
}

function Gain({ t, gain }) {
  const parts = [
    gain.mods.vigor && t('生命 +{{n}}', { n: gain.mods.vigor }),
    ...activeModsList(gain.mods, t),
    gain.score && t('wendao.meridianCodex.score', { n: gain.score }),
    gain.cultivate_pct &&
      t('games.wendao.meridianAdvisor.cultivation', { n: gain.cultivate_pct }),
    gain.beast_pct &&
      t('wendao.meridianCodex.beastGain', { n: gain.beast_pct }),
    gain.forge_luck_pct &&
      t('wendao.meridianCodex.forgeGain', { n: gain.forge_luck_pct }),
    gain.travel_pct &&
      t('wendao.meridianResonance.travelBonus', { n: gain.travel_pct }),
    gain.feed_exp_pct &&
      t('wendao.meridianResonance.feedBonus', { n: gain.feed_exp_pct }),
    gain.basin_pct &&
      t('wendao.meridianResonance.basinBonus', { n: gain.basin_pct }),
  ].filter(Boolean);
  return (
    <>
      {gain.activates.length > 0 && (
        <strong className='wd-ma-jade'>
          {t('games.wendao.meridianAdvisor.resonates', {
            names: gain.activates.map((id) => setName(t, id)).join(' · '),
          })}
        </strong>
      )}
      <p>{parts.join(' · ') || t('wendao.meridianCodex.noGain')}</p>
    </>
  );
}

function Budget({ t, item, realms }) {
  if (!item.cost) return <p>{t('wendao.meridianCodex.unavailable')}</p>;
  return (
    <>
      <p>{materials(t, item.cost)}</p>
      {item.locked && (
        <p className='wd-ma-short'>
          {t('wendao.meridianCodex.requiredRealm', {
            n: realms[item.minRealm] ?? item.minRealm,
          })}
        </p>
      )}
      {(item.missing.stone > 0 || item.missing.essence > 0) && (
        <p className='wd-ma-short'>
          {t('games.wendao.meridianAdvisor.shortfall', { ...item.missing })}
        </p>
      )}
    </>
  );
}

function RoutePlanner({ t, report, route, realms, onSelect }) {
  return (
    <>
      <h4>{t('games.wendao.meridianAdvisor.goal')}</h4>
      <p>{t('games.wendao.meridianAdvisor.strategy')}</p>
      <div className='wd-ma-goals'>
        {report.routes.map((choice) => (
          <button
            type='button'
            key={choice.id}
            data-testid={`meridian-advisor-goal-${choice.id}`}
            aria-pressed={choice.id === route.id}
            onClick={() => onSelect(choice.id)}
          >
            <strong>{setName(t, choice.id)}</strong>
            <span>
              {choice.target === 1
                ? t('wendao.meridianResonance.state.nascent')
                : t('wendao.meridianResonance.state.grand')}
              {' · '}
              {t('wendao.meridianCodex.levelsAway', {
                n: choice.steps.length,
              })}
            </span>
            {choice === report.nextResonance && (
              <b className='wd-ma-jade'>
                {t('games.wendao.meridianAdvisor.preferred')}
              </b>
            )}
          </button>
        ))}
      </div>
      <div
        className='wd-ma-route'
        aria-live='polite'
        data-testid='meridian-advisor-route'
      >
        <h4>
          {t('wendao.meridianCodex.resonanceTarget', {
            id: setName(t, route.id),
            n: route.target,
          })}
        </h4>
        <ol className='wd-ma-path'>
          {route.steps.map(({ id, level }, i) => (
            <li
              key={id + level}
              className={i < route.affordable ? 'is-funded' : ''}
            >
              {nodeName(t, id)} {level}
            </li>
          ))}
        </ol>
        <strong>
          {t('games.wendao.meridianAdvisor.prefix', {
            count: route.affordable,
            total: route.steps.length,
          })}
        </strong>
        <p>
          {t('games.wendao.meridianAdvisor.left')} ·{' '}
          {materials(t, route.remaining)}
        </p>
        <div className='wd-ma-cost'>
          <strong>{t('wendao.meridianCodex.totalCost')}</strong>
          <Budget t={t} item={route} realms={realms} />
        </div>
        <strong>{t('games.wendao.meridianAdvisor.net')}</strong>
        <Gain t={t} gain={route.gain} />
      </div>
    </>
  );
}

function MeridianReport({ t, report }) {
  const [target, setTarget] = useState(null);
  const { routes, candidates, nextResonance } = report;
  const route = routes.find(({ id }) => id === target) ?? nextResonance;
  const first = route?.first ?? report.recommendation;
  const firstLabel =
    route && !route.first
      ? t('games.wendao.meridianAdvisor.alternative')
      : t('games.wendao.meridianAdvisor.first');
  const ordered = first
    ? [first, ...candidates.filter((node) => node !== first)]
    : candidates;
  const realms = getRealmNames(t);
  if (report.empty) return <p>{t('wendao.meridianCodex.noSpecs')}</p>;
  return (
    <>
      <div className='wd-ma-line'>
        <strong>
          {t('wendao.meridianCodex.totalProgress', {
            current: report.totalLevel,
            max: report.maxLevels,
          })}
        </strong>
        <span>
          {t('wendao.meridianCodex.stock')} · {materials(t, report.stock)}
        </span>
      </div>
      {!candidates.length ? (
        <strong className='wd-ma-jade'>
          {report.allMaxed
            ? t('wendao.meridianCodex.allMaxed')
            : t('wendao.meridianCodex.complete')}
        </strong>
      ) : (
        <>
          {report.inBattle ? (
            <p className='wd-ma-short' role='status'>
              {t('历练斗法进行中')}
            </p>
          ) : (
            <p>
              {t('games.wendao.meridianAdvisor.certainty', {
                pct: report.successPct,
              })}
            </p>
          )}
          {route && (
            <RoutePlanner
              t={t}
              report={report}
              route={route}
              realms={realms}
              onSelect={setTarget}
            />
          )}
          <h4>{t('games.wendao.meridianAdvisor.compare')}</h4>
          <p>{t('games.wendao.meridianAdvisor.method')}</p>
          {!first && (
            <p className='wd-ma-short'>
              {t('wendao.meridianCodex.noRecommendation')}
            </p>
          )}
          <ul className='wd-ma-options'>
            {ordered.map((node) => (
              <li
                key={node.id}
                data-testid={`meridian-advisor-node-${node.id}`}
              >
                <div className='wd-ma-line'>
                  <strong>
                    {nodeName(t, node.id)} ·{' '}
                    {t('wendao.meridianCodex.nextStep', { n: node.level })}
                  </strong>
                  {node.ready && (
                    <b className='wd-ma-jade'>
                      {first === node
                        ? firstLabel
                        : t('wendao.meridianCodex.ready')}
                    </b>
                  )}
                </div>
                <Budget t={t} item={node} realms={realms} />
                {node.cost && <Gain t={t} gain={node.gain} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const MeridianAdvisorPanel = React.memo(function MeridianAdvisorPanel({
  specs,
  maxLevel,
  resonanceRules,
  levels,
  inBattle,
  realm,
  stone,
  essence,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(() => {
    if (!expanded) return null;
    return deriveMeridianAdvisor({
      specs,
      maxLevel,
      resonanceRules,
      levels,
      inBattle,
      realm,
      stone,
      essence,
    });
  }, [
    expanded,
    specs,
    maxLevel,
    resonanceRules,
    levels,
    inBattle,
    realm,
    stone,
    essence,
  ]);

  return (
    <section
      className='wd-ma-panel'
      data-testid='meridian-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        className='wd-ma-toggle'
        data-testid='meridian-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => setExpanded((open) => !open)}
      >
        <Orbit size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.meridianAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      {report && (
        <div
          className='wd-ma-body'
          id={id}
          data-testid='meridian-advisor-report'
        >
          <MeridianReport t={t} report={report} />
        </div>
      )}
    </section>
  );
});

export default MeridianAdvisorPanel;
