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
import { Check, ChevronDown, Compass, Gift, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import * as masteryAdvisor from './mastery_advisor';
import './mastery_advisor.css';

function rewardText(t, reward) {
  if (!reward) return t('games.wendao.masteryAdvisor.rewardUnknown');
  const parts = [];
  if (reward.stone != null) {
    parts.push(t('games.wendao.masteryAdvisor.stone', { n: reward.stone }));
  }
  if (reward.essence != null) {
    parts.push(t('games.wendao.masteryAdvisor.essence', { n: reward.essence }));
  }
  if (reward.herb != null) {
    parts.push(t('games.wendao.masteryAdvisor.herb', { n: reward.herb }));
  }
  return parts.length
    ? parts.join(' · ')
    : t('games.wendao.masteryAdvisor.rewardUnknown');
}

function TrialRow({ item, t }) {
  const status = item.claimable
    ? t('games.wendao.masteryAdvisor.claimable')
    : item.claimed
      ? t('games.wendao.masteryAdvisor.claimed')
      : t('games.wendao.masteryAdvisor.pending');
  return (
    <li
      className={`wd-mastery-advisor-trial${item.claimable ? ' is-ready' : ''}${item.claimed ? ' is-done' : ''}`}
      data-testid={`mastery-advisor-trial-${item.key}`}
    >
      <span className='wd-mastery-advisor-trial-mark' aria-hidden>
        {item.claimed ? <Check size={14} /> : <span>{item.index + 1}</span>}
      </span>
      <span className='wd-mastery-advisor-trial-copy'>
        <strong>{t(`wendao.masteryTrials.${item.key}`)}</strong>
        <small>
          {t(`wendao.masteryTrials.goal.${item.key}`, item.goal || {})}
        </small>
        <small>{rewardText(t, item.reward)}</small>
      </span>
      <b>{status}</b>
    </li>
  );
}

function Recommendation({ report, t }) {
  const recommendation = report.recommendation;
  if (report.partial) return null;
  if (!recommendation) {
    return (
      <p className='wd-mastery-advisor-recommendation is-complete'>
        <Check size={15} aria-hidden />
        {t('games.wendao.masteryAdvisor.complete')}
      </p>
    );
  }
  if (recommendation.kind === 'claim_graduation') {
    return (
      <p
        className='wd-mastery-advisor-recommendation is-ready'
        data-testid='mastery-advisor-recommendation'
      >
        <Gift size={15} aria-hidden />
        {t('games.wendao.masteryAdvisor.claimGraduation')}
        {' · '}
        {rewardText(t, recommendation.reward)}
      </p>
    );
  }
  if (recommendation.kind === 'claim_trial') {
    return (
      <p
        className='wd-mastery-advisor-recommendation is-ready'
        data-testid='mastery-advisor-recommendation'
      >
        <Gift size={15} aria-hidden />
        {t('games.wendao.masteryAdvisor.claimTrial', {
          name: t(`wendao.masteryTrials.${recommendation.key}`),
        })}{' '}
        {rewardText(t, recommendation.reward)}
      </p>
    );
  }
  return (
    <p
      className='wd-mastery-advisor-recommendation'
      data-testid='mastery-advisor-recommendation'
    >
      <Compass size={15} aria-hidden />
      {t('games.wendao.masteryAdvisor.challenge', {
        name: t(`wendao.masteryTrials.${recommendation.key}`),
      })}
    </p>
  );
}

function MasteryAdvisorReport({ report, t }) {
  if (report.state === 'expired') {
    return (
      <p
        className='wd-mastery-advisor-note'
        data-testid='mastery-advisor-report'
      >
        <ShieldAlert size={15} aria-hidden />
        {t('games.wendao.masteryAdvisor.expired')}
      </p>
    );
  }
  if (report.state === 'missing') {
    return (
      <p
        className='wd-mastery-advisor-note'
        data-testid='mastery-advisor-report'
      >
        <ShieldAlert size={15} aria-hidden />
        {t('games.wendao.masteryAdvisor.unavailable')}
      </p>
    );
  }
  return (
    <div
      className='wd-mastery-advisor-report'
      data-testid='mastery-advisor-report'
    >
      <div className='wd-mastery-advisor-summary'>
        <strong>
          {t('games.wendao.masteryAdvisor.progress', {
            done: report.progress.done,
            total: report.progress.total,
          })}
        </strong>
        {!report.partial && (
          <span>
            {report.graduation.unlocked
              ? t('games.wendao.masteryAdvisor.graduationUnlocked')
              : t('games.wendao.masteryAdvisor.nextStep')}
          </span>
        )}
      </div>
      <Recommendation report={report} t={t} />
      <ol className='wd-mastery-advisor-list'>
        {report.trials.map((item) => (
          <TrialRow key={item.key} item={item} t={t} />
        ))}
      </ol>
      <div className='wd-mastery-advisor-graduation'>
        <strong>{t('wendao.masteryTrials.seal')}</strong>
        <span>
          {report.graduation.claimable
            ? t('games.wendao.masteryAdvisor.claimGraduation')
            : report.graduation.claimed
              ? t('games.wendao.masteryAdvisor.claimed')
              : report.graduation.unlocked
                ? t('games.wendao.masteryAdvisor.unavailable')
                : t('wendao.masteryTrials.locked')}
        </span>
        <small>{rewardText(t, report.graduation.reward)}</small>
      </div>
      {report.partial && (
        <p className='wd-mastery-advisor-note'>
          {t('games.wendao.masteryAdvisor.partial')}
        </p>
      )}
      <p className='wd-mastery-advisor-note'>
        {t('games.wendao.masteryAdvisor.permanent')}
      </p>
    </div>
  );
}

const MasteryAdvisorPanel = React.memo(function MasteryAdvisorPanel({
  snapshot,
  view,
  qualifiedMask = 0,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(() => {
    if (!expanded) return null;
    return snapshot
      ? masteryAdvisor.masteryReport(snapshot, qualifiedMask)
      : masteryAdvisor.deriveMasteryAdvisor({ view, qualifiedMask });
  }, [expanded, snapshot, view, qualifiedMask]);
  return (
    <section
      className='wd-mastery-advisor'
      data-testid='mastery-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        className='wd-mastery-advisor-toggle'
        data-testid='mastery-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Compass size={17} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.masteryAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <MasteryAdvisorReport report={report} t={t} />}
      </div>
    </section>
  );
});

export default MasteryAdvisorPanel;
