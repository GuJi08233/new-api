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
import { ChevronDown, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  banquetAdvisorSnapshotKey,
  deriveBanquetAdvisor,
} from './banquet_advisor';
import './banquet_advisor.css';

function rewardText(reward, t, format) {
  const parts = [];
  for (const [key, label] of [
    ['stone', t('灵石')],
    ['herb', t('灵草')],
    ['ore', t('玄铁')],
    ['rep', t('声望')],
  ]) {
    if (Number.isSafeInteger(reward?.[key]) && reward[key] > 0)
      parts.push(`${label} +${format(reward[key])}`);
  }
  return parts.join(' · ') || t('games.wendao.banquetAdvisor.none');
}

const statusKeys = {
  ready: 'statusReady',
  claimable: 'statusClaimable',
  waiting: 'statusWaiting',
  complete: 'statusComplete',
  crossDay: 'statusCrossDay',
  noAlliance: 'statusJoin',
  unavailable: 'statusUnavailable',
};

function Status({ report, t, format }) {
  const statusKey = statusKeys[report.status];
  return (
    <div className='sc-banquet-advisor-status'>
      <strong>{t(`games.wendao.banquetAdvisor.${statusKey}`)}</strong>
      {report.joined && report.current && (
        <span>
          {t('games.wendao.banquetAdvisor.progress', {
            done: format(report.progress.seats),
            total: format(report.maxSeats),
          })}
        </span>
      )}
    </div>
  );
}

function Report({ report, t, language }) {
  const format = useMemo(
    () => new Intl.NumberFormat(language).format,
    [language],
  );
  const actionLabels = {
    attend: t('games.wendao.banquetAdvisor.strategyAttend'),
    claim: t('games.wendao.banquetAdvisor.strategyClaim'),
    invite: t('games.wendao.banquetAdvisor.strategyInvite', {
      n: report.nextTier?.remaining || 0,
    }),
    done: t('games.wendao.banquetAdvisor.strategyDone'),
    refresh: t('games.wendao.banquetAdvisor.strategyRefresh'),
    join: t('games.wendao.banquetAdvisor.strategyJoin'),
    unavailable: t('games.wendao.banquetAdvisor.strategyUnavailable'),
  };
  const attend = report.limits.attend;
  return (
    <div
      className='sc-banquet-advisor-body'
      data-testid='banquet-advisor-report'
    >
      <Status report={report} t={t} format={format} />
      {report.current && (
        <>
          <div className='sc-banquet-advisor-limits'>
            <span>
              {t('games.wendao.banquetAdvisor.attendLimit', {
                used: attend.used,
                remaining: attend.remaining,
              })}
            </span>
            <span>{t('games.wendao.banquetAdvisor.hostLimit')}</span>
          </div>
          <div className='sc-banquet-advisor-card'>
            <strong>{t('games.wendao.banquetAdvisor.cost')}</strong>
            <span>{t('games.wendao.banquetAdvisor.free')}</span>
            <small>
              {t('games.wendao.banquetAdvisor.teaCost', {
                reward: rewardText(report.tea, t, format),
              })}
            </small>
          </div>
          <div className='sc-banquet-advisor-tiers'>
            {report.tiers.map((tier) => (
              <article key={tier.target}>
                <div>
                  <strong>
                    {t('games.wendao.banquetAdvisor.tier', { n: tier.target })}
                  </strong>
                  <span>
                    {tier.claimed
                      ? t('games.wendao.banquetAdvisor.claimed')
                      : tier.reached
                        ? t('games.wendao.banquetAdvisor.reached')
                        : t('games.wendao.banquetAdvisor.remaining', {
                            n: Math.max(0, tier.target - report.count),
                          })}
                  </span>
                </div>
                <p>{rewardText(tier.reward, t, format)}</p>
              </article>
            ))}
          </div>
          <div className='sc-banquet-advisor-card'>
            <strong>{t('games.wendao.banquetAdvisor.personal')}</strong>
            <span>
              {report.personal.known
                ? rewardText(report.personal.reward, t, format)
                : t('games.wendao.banquetAdvisor.strategyRefresh')}
            </span>
            <small>
              {t('games.wendao.banquetAdvisor.roi', {
                value: t('games.wendao.banquetAdvisor.noRatio'),
              })}
            </small>
          </div>
          <div className='sc-banquet-advisor-card'>
            <strong>{t('games.wendao.banquetAdvisor.alliance')}</strong>
            <span>{rewardText(report.alliance.unlocked, t, format)}</span>
            <small>
              {t('games.wendao.banquetAdvisor.allianceTotal', {
                reward: rewardText(report.alliance.total, t, format),
              })}
            </small>
          </div>
          <div className='sc-banquet-advisor-card sc-banquet-advisor-bonuses'>
            <strong>{t('games.wendao.banquetAdvisor.bonuses')}</strong>
            <span>{t('games.wendao.banquetAdvisor.bonusNone')}</span>
          </div>
        </>
      )}
      <ul className='sc-banquet-advisor-advice'>
        {report.advice.map((id) => (
          <li key={id}>
            {actionLabels[id] ||
              t('games.wendao.banquetAdvisor.strategyUnavailable')}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BanquetAdvisorPanel({ snapshot }) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveBanquetAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  const language = i18n.resolvedLanguage || i18n.language;
  return (
    <section
      className='sc-banquet-advisor'
      data-testid='banquet-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='banquet-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Scale size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.banquetAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <Report report={report} t={t} language={language} />}
      </div>
    </section>
  );
}

function sameSnapshot(a, b) {
  return (
    a.snapshot === b.snapshot ||
    banquetAdvisorSnapshotKey(a.snapshot) ===
      banquetAdvisorSnapshotKey(b.snapshot)
  );
}

export default React.memo(BanquetAdvisorPanel, sameSnapshot);
