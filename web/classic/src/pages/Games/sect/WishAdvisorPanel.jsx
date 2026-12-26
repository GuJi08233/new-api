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
import { ChevronDown, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveWishAdvisor, WISH_REQUIRED } from './wish_advisor';
import './wish_advisor.css';

const kindKey = (kind) => `wendao.allianceWish.kind.${kind}`;

export function wishStatusText(status, t) {
  switch (status) {
    case 'join':
      return t('games.wendao.wishAdvisor.statusJoin');
    case 'publish':
      return t('games.wendao.wishAdvisor.statusPublish');
    case 'pending':
      return t('games.wendao.wishAdvisor.statusPending');
    case 'claim':
      return t('games.wendao.wishAdvisor.statusClaim');
    case 'done':
      return t('games.wendao.wishAdvisor.statusDone');
    case 'published':
      return t('games.wendao.wishAdvisor.statusPublished');
    case 'full':
      return t('games.wendao.wishAdvisor.statusFull');
    case 'stale':
      return t('games.wendao.wishAdvisor.statusStale');
    default:
      return t('games.wendao.wishAdvisor.statusUnavailable');
  }
}

function adviceText(key, t, report) {
  switch (key) {
    case 'join':
      return t('games.wendao.wishAdvisor.adviceJoin');
    case 'publish':
      return t('games.wendao.wishAdvisor.advicePublish', {
        kind: t(kindKey(report.recommendedKind)),
      });
    case 'full':
      return t('games.wendao.wishAdvisor.adviceFull');
    case 'contributionLimit':
      return t('games.wendao.wishAdvisor.adviceContributionLimit', {
        available: report.boost.available,
      });
    case 'stockFull':
      return t('games.wendao.wishAdvisor.adviceStockFull');
    case 'choose':
      return t('games.wendao.wishAdvisor.adviceChoose');
    case 'boostMine':
      return t('games.wendao.wishAdvisor.adviceBoostMine');
    case 'boostAlly':
      return t('games.wendao.wishAdvisor.adviceBoostAlly');
    case 'boostsExhausted':
      return t('games.wendao.wishAdvisor.adviceBoostsExhausted');
    case 'claim':
      return t('games.wendao.wishAdvisor.adviceClaim');
    case 'done':
      return t('games.wendao.wishAdvisor.adviceDone');
    case 'published':
      return t('games.wendao.wishAdvisor.advicePublished');
    case 'stale':
      return t('games.wendao.wishAdvisor.adviceStale');
    default:
      return t('games.wendao.wishAdvisor.adviceUnavailable');
  }
}

function WishReport({ report, t, language }) {
  const personal = report.personal;
  const number = useMemo(
    () => new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format,
    [language],
  );
  return (
    <div className='sc-wish-advisor-body' data-testid='wish-advisor-report'>
      <div className='sc-wish-advisor-status'>
        <strong>{wishStatusText(report.status, t)}</strong>
        {personal?.kind && (
          <span>
            {t(kindKey(personal.kind))} ·{' '}
            {t('games.wendao.wishAdvisor.progress', {
              used: personal.boosts,
              total: personal.required,
            })}
          </span>
        )}
      </div>

      <ul className='sc-wish-advisor-advice'>
        {report.advice.map((key) => (
          <li key={key}>{adviceText(key, t, report)}</li>
        ))}
      </ul>

      {report.options.length > 0 && (
        <section>
          <h5>{t('games.wendao.wishAdvisor.optionTitle')}</h5>
          <div className='sc-wish-advisor-options'>
            {report.options.map((option) => (
              <article
                key={option.kind}
                className={
                  option.kind === report.recommendedKind ? 'is-recommended' : ''
                }
              >
                <strong>{t(kindKey(option.kind))}</strong>
                {option.kind === report.recommendedKind && (
                  <b>{t('games.wendao.wishAdvisor.recommended')}</b>
                )}
                <span>
                  {t('games.wendao.wishAdvisor.optionLine', {
                    reward: number(option.rewardAmount),
                    per: number(option.rewardPerBoost),
                    stock: number(option.currentStock),
                  })}
                </span>
              </article>
            ))}
          </div>
        </section>
      )}

      {report.day && (
        <>
          <div className='sc-wish-advisor-return'>
            <strong>{t('games.wendao.wishAdvisor.boostEconomy')}</strong>
            <span>
              {t('games.wendao.wishAdvisor.boostCost', {
                used: report.boost.used,
                remaining: report.boost.remaining,
                limit: report.boost.limit,
              })}
            </span>
            <span>
              {t('games.wendao.wishAdvisor.boostReturn', {
                stone: report.boost.reward.stone,
                rep: report.boost.reward.rep,
                contribution: report.boost.contribution,
              })}
            </span>
          </div>

          <section>
            <h5>{t('games.wendao.wishAdvisor.allyTitle')}</h5>
            {report.allies.length ? (
              <ul className='sc-wish-advisor-allies'>
                {report.allies.slice(0, 8).map((ally) => (
                  <li key={ally.userId}>
                    <span>
                      <strong>{ally.name || `#${ally.userId}`}</strong>
                      <small>
                        {t(kindKey(ally.kind))} · {ally.boosts}/{WISH_REQUIRED}
                      </small>
                    </span>
                    <b>
                      {ally.canBoost
                        ? t('games.wendao.wishAdvisor.allyReady')
                        : ally.remaining === 0
                          ? t('games.wendao.wishAdvisor.allyDone')
                          : t('games.wendao.wishAdvisor.allyUnavailable')}
                    </b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className='sc-wish-advisor-muted'>
                {t('games.wendao.wishAdvisor.allyEmpty')}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

const WishAdvisorPanel = React.memo(function WishAdvisorPanel({
  snapshot,
  disabled = false,
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveWishAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='sc-wish-advisor'
      aria-labelledby={id + '-title'}
      data-testid='wish-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='wish-advisor-toggle'
        disabled={disabled}
        onClick={() => setExpanded((open) => !open)}
      >
        <Sparkles size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.wishAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <WishReport
            report={report}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default WishAdvisorPanel;
