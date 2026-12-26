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
import { ChevronDown, Orbit, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAstrolabeAdvisor } from './astrolabe_advisor';
import './astrolabe_advisor.css';

function giftStatus(t, { status, gap }) {
  switch (status) {
    case 'claimed':
      return t('games.wendao.astrolabeAdvisor.claimed');
    case 'ready':
      return t('games.wendao.astrolabeAdvisor.ready');
    case 'after':
      return t('games.wendao.astrolabeAdvisor.after');
    case 'unknown':
      return t('games.wendao.astrolabeAdvisor.unknown');
    default:
      return t('games.wendao.astrolabeAdvisor.gap', { gap });
  }
}

function adviceText(t, key, report) {
  switch (key) {
    case 'join':
      return t('games.wendao.astrolabeAdvisor.join');
    case 'refresh':
      return t('games.wendao.astrolabeAdvisor.refresh');
    case 'infuse':
      return t('games.wendao.astrolabeAdvisor.infuse');
    case 'keep':
      return t('games.wendao.astrolabeAdvisor.keep');
    case 'claimAfter':
      return t('games.wendao.astrolabeAdvisor.claimAfter', {
        gifts: report.ready + report.after,
      });
    case 'claim':
      return t('games.wendao.astrolabeAdvisor.claim', { gifts: report.ready });
    case 'help':
      return t('games.wendao.astrolabeAdvisor.help', {
        help: report.goal.help,
      });
    case 'tomorrow':
      return t('games.wendao.astrolabeAdvisor.tomorrow');
    case 'done':
      return t('games.wendao.astrolabeAdvisor.done');
  }
}

function Report({ t, language, report }) {
  const { points, stage, tiers, goal, today, remaining, gain, balance } =
    report;
  const showGain = today || report.ready;
  const number = new Intl.NumberFormat(language).format;
  return (
    <div className='sc-astro-report' data-testid='astrolabe-advisor-report'>
      {tiers && (
        <>
          <div className='sc-astro-status'>
            <strong>
              {t('games.wendao.astrolabeAdvisor.stage', {
                points: number(points),
                stage,
                total: tiers.length,
              })}
            </strong>
            <span>
              {t('games.wendao.astrolabeAdvisor.turns', { today, remaining })}
            </span>
          </div>
          <div className='sc-astro-gifts'>
            {tiers.map((tier) => (
              <div key={tier.target} className={tier.gap ? '' : 'is-lit'}>
                <b>
                  <Star
                    size={14}
                    fill={tier.gap ? 'none' : 'currentColor'}
                    aria-hidden
                  />
                  {t('games.wendao.astrolabeAdvisor.target', {
                    target: tier.target,
                  })}
                </b>
                <span>{giftStatus(t, tier)}</span>
              </div>
            ))}
          </div>
          <div className='sc-astro-goal'>
            <strong>
              {goal
                ? t('games.wendao.astrolabeAdvisor.next', {
                    target: goal.target,
                    gap: goal.gap,
                  })
                : t('games.wendao.astrolabeAdvisor.full')}
            </strong>
            {goal?.soloDate && (
              <span>
                {t('games.wendao.astrolabeAdvisor.solo', {
                  days: goal.gap,
                  date: goal.soloDate,
                })}
              </span>
            )}
          </div>
        </>
      )}
      <ol>
        {report.advice.map((key) => (
          <li key={key}>{adviceText(t, key, report)}</li>
        ))}
      </ol>
      {tiers && (
        <div className='sc-astro-rewards'>
          {stage > 0 && (
            <span>
              {t('games.wendao.astrolabeAdvisor.unlocked', report.unlocked)}
            </span>
          )}
          {showGain ? (
            <strong>{t('games.wendao.astrolabeAdvisor.gain', gain)}</strong>
          ) : null}
          {showGain && balance ? (
            <span>
              {t('games.wendao.astrolabeAdvisor.balance', {
                stone: number(balance.stone),
                herb: number(balance.herb),
                rep: number(balance.rep),
                contribution: number(balance.contribution),
              })}
            </span>
          ) : null}
          <span>{t('games.wendao.astrolabeAdvisor.rules')}</span>
        </div>
      )}
    </div>
  );
}

const AstrolabeAdvisorPanel = React.memo(
  function AstrolabeAdvisorPanel(snapshot) {
    const { t, i18n } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveAstrolabeAdvisor(snapshot) : null),
      [expanded, snapshot],
    );
    return (
      <section
        className='sc-astrolabe-advisor'
        aria-labelledby={id + '-title'}
        data-testid='astrolabe-advisor-panel'
      >
        <button
          type='button'
          data-testid='astrolabe-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Orbit size={19} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.astrolabeAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <Report
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          )}
        </div>
      </section>
    );
  },
);

export default AstrolabeAdvisorPanel;
