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
import { deriveBountyAdvisor } from './bounty_advisor';
import './bounty_advisor.css';

const prefix = 'games.wendao.bountyAdvisor.';

function Report({ report, t }) {
  if (report.status !== 'ready')
    return (
      <div className='sc-ba-body' data-testid='bounty-advisor-report'>
        <p>{t(prefix + report.status)}</p>
      </div>
    );

  const { total, nextMilestone: next, minimumPlan } = report;
  return (
    <div className='sc-ba-body' data-testid='bounty-advisor-report'>
      <div className='sc-ba-summary'>
        <strong>
          {t('games.wendao.bountyAdvisor.summary', {
            progress: total.progress,
            target: total.target,
          })}
        </strong>
        <span>
          {t('games.wendao.bountyAdvisor.completed', {
            completed: total.completed,
            total: report.rows.length,
          })}
        </span>
      </div>
      {report.advice.map((key) => (
        <p key={key}>
          {t(prefix + key, {
            n: total.claimable,
            contribution: total.claimableContribution,
          })}
        </p>
      ))}
      {next && (
        <div className='sc-ba-milestone'>
          <strong>
            {t('games.wendao.bountyAdvisor.gap', {
              kind: t(prefix + next.kind),
              n: next.gapActions,
            })}
          </strong>
          <span>
            {minimumPlan.length
              ? t('games.wendao.bountyAdvisor.minimum', {
                  n: minimumPlan[0].times,
                })
              : t('games.wendao.bountyAdvisor.short', {
                  n: next.gapActions - next.remainingExecutable,
                })}
          </span>
        </div>
      )}
      {report.recommendations.length > 0 && (
        <div>
          <strong>{t('games.wendao.bountyAdvisor.plan')}</strong>
          <ol className='sc-ba-plans'>
            {report.recommendations.map((item) => (
              <li key={item.index}>
                {t('games.wendao.bountyAdvisor.planItem', {
                  kind: t(prefix + item.kind),
                  n: item.times,
                })}
              </li>
            ))}
          </ol>
        </div>
      )}
      <ul className='sc-ba-bounties'>
        {report.rows.map((row) => (
          <li key={row.index} data-testid={'bounty-advisor-' + row.index}>
            <div className='sc-ba-row'>
              <strong>{t(prefix + row.kind)}</strong>
              <span>
                {row.progress} / {row.target}
              </span>
            </div>
            {row.claimed ? (
              <span>{t('wendao.allianceBounty.claimed')}</span>
            ) : row.reward ? (
              <span className='sc-ba-muted'>
                {t('games.wendao.bountyAdvisor.reward', {
                  ...row.reward,
                  contribution: row.contribution,
                })}
              </span>
            ) : null}
            {row.remainingExecutable > 0 && (
              <span>
                {t('games.wendao.bountyAdvisor.executable', {
                  n: row.remainingExecutable,
                })}
              </span>
            )}
            {row.gifts.map((gift) => (
              <span key={gift.resource} className='sc-ba-muted'>
                {t('games.wendao.bountyAdvisor.resourceCost', {
                  resource: t(prefix + gift.resource),
                  n: gift.times,
                  contribution: gift.contribution,
                })}
              </span>
            ))}
            {row.kind === 'assist' && row.remainingExecutable > 0 && (
              <span className='sc-ba-muted'>
                {t('games.wendao.bountyAdvisor.assistReward', row.actionReward)}
              </span>
            )}
            {row.kind === 'attack' && row.remainingExecutable > 0 && (
              <span className='sc-ba-muted'>
                {t('games.wendao.bountyAdvisor.attackReward')}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const BountyAdvisorPanel = React.memo(function BountyAdvisorPanel({
  snapshot,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveBountyAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='sc-bounty-advisor'
      aria-labelledby={id + '-title'}
      data-testid='bounty-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='bounty-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <ScrollText size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.bountyAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export default BountyAdvisorPanel;
