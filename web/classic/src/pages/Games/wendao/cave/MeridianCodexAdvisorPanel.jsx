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
import { ChevronDown, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MAX_MERIDIAN_LEVEL } from './meridian_codex';
import { deriveMeridianCodexAdvisor } from './meridian_codex_advisor';
import { meridianCodexText, ownGearField } from './text';
import './meridian_codex_advisor.css';

// Keep the shared snapshot and focus callback out of React's prop copy.
// Inherited read-only fields can otherwise prevent mounting the disclosure.
export const MeridianCodexContext = React.createContext(null);

const nodeName = (t, id) => t(`wendao.meridianResonance.node.${id}`);

function Milestone({ plan, recommendation, t }) {
  const { id, target, gaps, cost, missing, locked, steps } = plan;
  const priority = gaps[0] === recommendation;
  return (
    <li data-priority={priority}>
      <strong>
        {id === 'all'
          ? t('games.wendao.meridianCodexAdvisor.milestone', {
              target,
            })
          : t('games.wendao.meridianCodexAdvisor.resonance', {
              name: t(`wendao.meridianResonance.set.${id}`),
              stage:
                target === 1
                  ? t('wendao.meridianResonance.state.nascent')
                  : t('wendao.meridianResonance.state.grand'),
              target,
            })}
      </strong>
      <p>{t('wendao.meridianCodex.levelsAway', { n: steps })}</p>
      <ul className='wd-mca-gaps'>
        {gaps.map((node) => (
          <li key={node.id}>
            {nodeName(t, node.id)} {node.from} → {node.to}
          </li>
        ))}
      </ul>
      <p>{t('games.wendao.meridianCodexAdvisor.cost', { ...cost })}</p>
      <p>
        {missing.stone || missing.essence
          ? t('games.wendao.meridianAdvisor.shortfall', {
              ...missing,
            })
          : t('wendao.meridianCodex.resonanceReady')}
      </p>
      {locked && <p>{t('wendao.meridianCodex.resonanceLocked')}</p>}
      {priority && (
        <strong className='wd-mca-first'>
          {t('games.wendao.meridianCodexAdvisor.first', {
            name: nodeName(t, recommendation.id),
            level: recommendation.from + 1,
            ...recommendation.cost,
          })}
        </strong>
      )}
    </li>
  );
}

function CollectionReport({ report, t }) {
  if (!report)
    return <p>{t('games.wendao.meridianCodexAdvisor.incomplete')}</p>;
  const {
    totalLevel,
    maxLevels,
    percent,
    nodes,
    plans,
    recommendation,
    inBattle,
  } = report;
  return (
    <>
      <strong>
        {t('games.wendao.meridianCodexAdvisor.summary', {
          current: totalLevel,
          max: maxLevels,
          percent,
        })}
      </strong>
      <dl className='wd-mca-nodes'>
        {nodes.map(({ id, level }) => (
          <div key={id}>
            <dt>{nodeName(t, id)}</dt>
            <dd>
              {level}/{MAX_MERIDIAN_LEVEL}
              <span aria-hidden='true'>
                {[1, 2, 3].map((n) => (
                  <i key={n} data-filled={level >= n} />
                ))}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {plans.length === 0 ? (
        <strong>{t('wendao.meridianCodex.allMaxed')}</strong>
      ) : (
        <>
          {inBattle ? (
            <p role='status'>{t('games.wendao.meridianCodexAdvisor.battle')}</p>
          ) : !recommendation ? (
            <p>{t('wendao.meridianCodex.noRecommendation')}</p>
          ) : null}
          <p>{t('games.wendao.meridianCodexAdvisor.order')}</p>
          <ol className='wd-mca-plans'>
            {plans.map((plan) => (
              <Milestone
                key={plan.id}
                plan={plan}
                recommendation={recommendation}
                t={t}
              />
            ))}
          </ol>
        </>
      )}
    </>
  );
}

const MeridianCodexAdvisorPanel = React.memo(
  function MeridianCodexAdvisorPanel(view) {
    const t = meridianCodexText(useTranslation().t);
    const codex = React.useContext(MeridianCodexContext);
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) {
          const snapshot = codex
            ? codex.getSnapshot()
            : ownGearField(view, 'snapshot', null);
          report = deriveMeridianCodexAdvisor(
            snapshot === undefined ? view : snapshot,
          );
        }
        return report;
      };
    }, [codex, view]);

    return (
      <section
        className='wd-mca-panel'
        aria-labelledby={id + '-title'}
        data-testid='meridian-codex-advisor-panel'
      >
        <button
          ref={codex?.toggleRef}
          type='button'
          aria-controls={id}
          aria-expanded={expanded}
          data-testid='meridian-codex-advisor-toggle'
          onClick={() => setExpanded((open) => !open)}
        >
          <Compass size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.meridianCodexAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-mca-report'
              data-testid='meridian-codex-advisor-report'
            >
              <CollectionReport report={getReport()} t={t} />
              <p>{t('games.wendao.meridianCodexAdvisor.readOnly')}</p>
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default MeridianCodexAdvisorPanel;
