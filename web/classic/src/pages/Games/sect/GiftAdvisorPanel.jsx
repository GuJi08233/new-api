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
import { ChevronDown, HandHeart, PackageOpen, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveGiftAdvisor } from './gift_advisor';
import './gift_advisor.css';

function adviceText(t, key, report, number) {
  switch (key) {
    case 'claim':
      return report.gain
        ? t('games.wendao.giftAdvisor.claim', report.gain)
        : t('games.wendao.giftAdvisor.claimUnknown');
    case 'send':
      return t('games.wendao.giftAdvisor.send');
    case 'assist':
      return t('games.wendao.giftAdvisor.assist', report.assist);
    case 'donate':
      return t('games.wendao.giftAdvisor.donate', {
        funds: number(report.donation.funds),
      });
    case 'partial':
      return t('games.wendao.giftAdvisor.partial');
    case 'stockFull':
      return t('games.wendao.giftAdvisor.stockFull');
    case 'full':
      return t('games.wendao.giftAdvisor.full');
    case 'empty':
      return t('games.wendao.giftAdvisor.empty');
    case 'wait':
      return t('games.wendao.giftAdvisor.wait');
    case 'refresh':
      return t('games.wendao.giftAdvisor.refresh');
    case 'contributionLimit':
      return t('games.wendao.giftAdvisor.contributionLimit');
    case 'claimed':
      return t('games.wendao.giftAdvisor.claimed');
    case 'done':
      return t('games.wendao.giftAdvisor.done');
    case 'join':
      return t('games.wendao.giftAdvisor.join');
    case 'stale':
      return t('games.wendao.giftAdvisor.stale');
    default:
      return t('games.wendao.giftAdvisor.unavailable');
  }
}

function GiftReport({ report, t, language }) {
  const { assist, donation, potential } = report;
  const number = new Intl.NumberFormat(language).format;
  const ready = report.status === 'ready';
  return (
    <div className='sc-gift-report' data-testid='gift-advisor-report'>
      {ready && (
        <div className='sc-gift-quotas'>
          <div>
            <strong>
              <Send size={15} aria-hidden />
              {t('games.wendao.giftAdvisor.sendLeft', { n: report.sendLeft })}
            </strong>
            <span>
              {t('games.wendao.giftAdvisor.sendReward', {
                contribution: report.contribution,
              })}
            </span>
          </div>
          <div>
            <strong>
              <PackageOpen size={16} aria-hidden />
              {t('games.wendao.giftAdvisor.claimLeft', {
                n: report.claimLeft,
                limit: report.limit,
              })}
            </strong>
            <span>{t('games.wendao.giftAdvisor.reward', report.reward)}</span>
          </div>
        </div>
      )}
      <ol>
        {report.advice.map((key) => (
          <li key={key}>{adviceText(t, key, report, number)}</li>
        ))}
      </ol>
      {ready && (
        <div className='sc-gift-details'>
          <span>
            {t('games.wendao.giftAdvisor.pool', { n: report.remaining })}
          </span>
          {potential && report.claimLeft > 1 && (
            <span>{t('games.wendao.giftAdvisor.potential', potential)}</span>
          )}
          {assist && (
            <span>{t('games.wendao.giftAdvisor.assistLeft', assist)}</span>
          )}
        </div>
      )}
      {donation && (
        <div className='sc-gift-donation'>
          <strong>
            {t('games.wendao.giftAdvisor.maximum', {
              maximum: number(donation.maximum),
            })}
          </strong>
          <span>{t('games.wendao.giftAdvisor.rates')}</span>
          {donation.error === 'short' && (
            <b>{t('games.wendao.giftAdvisor.short')}</b>
          )}
          {donation.error === 'limit' && (
            <b>{t('games.wendao.giftAdvisor.limit')}</b>
          )}
          {donation.error === 'invalid' && (
            <b>{t('games.wendao.giftAdvisor.invalid')}</b>
          )}
        </div>
      )}
    </div>
  );
}

const GiftAdvisorPanel = React.memo(function GiftAdvisorPanel({
  snapshot,
  disabled = false,
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveGiftAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='sc-gift-advisor'
      aria-labelledby={id + '-title'}
      data-testid='gift-advisor-panel'
    >
      <button
        type='button'
        data-testid='gift-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        disabled={disabled}
        onClick={() => setExpanded((open) => !open)}
      >
        <HandHeart size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.giftAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <GiftReport
            report={report}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default GiftAdvisorPanel;
