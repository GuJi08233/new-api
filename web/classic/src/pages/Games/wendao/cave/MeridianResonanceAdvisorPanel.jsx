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
import { deriveMeridianResonanceAdvisor } from './meridian_resonance_advisor';
import './meridian_resonance_advisor.css';

function ResonanceReport({ report, t }) {
  const { active, grand, complete, canPlan, plans, next, nodes } = report;
  return (
    <div
      className='wd-mra-report'
      data-testid='meridian-resonance-advisor-report'
    >
      <strong>
        {t('games.wendao.meridianResonanceAdvisor.summary', {
          active,
          total: plans.length,
          grand,
        })}
      </strong>
      {!canPlan ? (
        <p>{t('games.wendao.meridianResonanceAdvisor.incomplete')}</p>
      ) : complete ? (
        <p>{t('games.wendao.meridianResonanceAdvisor.complete')}</p>
      ) : (
        <>
          <p>{t('games.wendao.meridianResonanceAdvisor.order')}</p>
          <ol className='wd-mra-plans'>
            {plans.map((plan) => (
              <li key={plan.id} data-priority={plan === next}>
                <strong>
                  {plan === next && (
                    <span>
                      {t('games.wendao.meridianResonanceAdvisor.first')}
                    </span>
                  )}
                  {t(`wendao.meridianResonance.set.${plan.id}`)}
                </strong>
                <p>
                  {t(`wendao.meridianResonance.state.${plan.state}`)}
                  {plan.next && (
                    <> → {t(`wendao.meridianResonance.state.${plan.next}`)}</>
                  )}
                </p>
                {plan.next && (
                  <>
                    <p>
                      {t('games.wendao.meridianResonanceAdvisor.gap', {
                        level: plan.progress,
                        goal: plan.goal,
                        gap: plan.gap,
                      })}
                    </p>
                    <ol className='wd-mra-steps'>
                      {plan.steps.map(({ id, from, to }) => (
                        <li key={id}>
                          {t(`wendao.meridianResonance.node.${id}`)} {from} →{' '}
                          {to}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {canPlan && (
        <>
          <h3>{t('games.wendao.meridianResonanceAdvisor.nodes')}</h3>
          <dl className='wd-mra-nodes'>
            {nodes.map((node) => (
              <div key={node.id}>
                <dt>
                  {t(`wendao.meridianResonance.node.${node.id}`)} {node.level}/
                  {MAX_MERIDIAN_LEVEL}
                </dt>
                <dd>
                  {t('games.wendao.meridianResonanceAdvisor.contribution', {
                    active: node.active,
                    needed: node.needed,
                  })}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <p>{t('games.wendao.meridianResonanceAdvisor.readOnly')}</p>
    </div>
  );
}

const MeridianResonanceAdvisorPanel = React.memo(
  function MeridianResonanceAdvisorPanel({ hero, chart }) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    // Retain one lazy report for this snapshot, including across reopens.
    const getReport = useMemo(() => {
      let report;
      return () => (report ??= deriveMeridianResonanceAdvisor(hero, chart));
    }, [hero, chart]);

    return (
      <section
        className='wd-mra-panel'
        aria-labelledby={id + '-title'}
        data-testid='meridian-resonance-advisor-panel'
      >
        <button
          type='button'
          aria-expanded={expanded}
          aria-controls={id}
          data-testid='meridian-resonance-advisor-toggle'
          onClick={() => setExpanded((open) => !open)}
        >
          <Compass size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.meridianResonanceAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && <ResonanceReport report={getReport()} t={t} />}
        </div>
      </section>
    );
  },
);

export default MeridianResonanceAdvisorPanel;
