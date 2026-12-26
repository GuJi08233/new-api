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
import { ChevronDown, Lock, ScrollText, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRareText, getResourceNames } from './text';
import { schoolLabel } from './manual';
import { deriveManualAdvisor } from './sect_manual_advisor';
import './sect_manual_advisor.css';

function schoolName(school, t) {
  return t(`games.wendao.sectManualAdvisor.school.${school}`, {
    defaultValue: schoolLabel(school, t),
  });
}

function effectText(school, bonus, t) {
  const values = bonus ?? {};
  switch (school) {
    case 'sword':
      return t('games.wendao.sectManualAdvisor.effect.sword', {
        combat: values.combat_pct ?? 0,
      });
    case 'alchemy':
      return t('games.wendao.sectManualAdvisor.effect.alchemy', {
        double: values.double_pill_pct ?? 0,
        quality: values.alchemy_score ?? 0,
      });
    case 'body':
      return t('games.wendao.sectManualAdvisor.effect.body', {
        mission: values.mission_pct ?? 0,
        injury: values.injury_reduce_pct ?? 0,
      });
    case 'spirit':
      return t('games.wendao.sectManualAdvisor.effect.spirit', {
        cultivate: values.cultivate_pct ?? 0,
      });
    case 'array':
      return t('games.wendao.sectManualAdvisor.effect.array', {
        production: values.prod_pct ?? 0,
      });
    default:
      return '';
  }
}

function bonusChips(bonuses, t) {
  const labels = [
    ['combat_pct', 'games.wendao.sectManualAdvisor.bonus.combat'],
    ['double_pill_pct', 'games.wendao.sectManualAdvisor.bonus.doublePill'],
    ['alchemy_score', 'games.wendao.sectManualAdvisor.bonus.quality'],
    ['mission_pct', 'games.wendao.sectManualAdvisor.bonus.mission'],
    ['injury_reduce_pct', 'games.wendao.sectManualAdvisor.bonus.injury'],
    ['cultivate_pct', 'games.wendao.sectManualAdvisor.bonus.cultivate'],
    ['prod_pct', 'games.wendao.sectManualAdvisor.bonus.production'],
  ];
  return labels
    .filter(([key]) => Number.isSafeInteger(bonuses?.[key]) && bonuses[key] > 0)
    .map(([key, translation]) => ({
      key,
      text: t(translation, { value: bonuses[key] }),
    }));
}

function CostList({ costs, labels, t }) {
  if (!costs?.length) return null;
  return (
    <ul className='sc-sma-costs'>
      {costs.map(({ key, need, have, gap }) => (
        <li key={key}>
          <span>{labels[key]}</span>
          <span className={gap === 0 ? 'is-enough' : 'is-short'}>
            {have == null ? '—' : have} / {need}
            {gap == null
              ? ` · ${t('games.wendao.sectManualAdvisor.unknown')}`
              : gap === 0
                ? ` · ${t('games.wendao.sectManualAdvisor.enough')}`
                : ` · ${t('games.wendao.sectManualAdvisor.short', { n: gap })}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Progress({ report, t }) {
  const id = useId();
  return (
    <div className='sc-sma-progress' data-testid='sect-manual-advisor-progress'>
      {report.progress.map((row) => (
        <article
          key={row.school}
          data-testid={`sect-manual-advisor-school-${row.school}`}
        >
          <div className='sc-sma-line'>
            <strong id={id + row.school}>{schoolName(row.school, t)}</strong>
            <span>
              {row.level === 0
                ? t('games.wendao.sectManualAdvisor.unwritten')
                : t('games.wendao.sectManualAdvisor.level', {
                    level: row.level,
                    max: row.max,
                  })}
            </span>
          </div>
          <progress
            aria-labelledby={id + row.school}
            max={row.max}
            value={row.level}
          />
          {row.level > 0 && (
            <>
              <p>{effectText(row.school, row.bonus, t)}</p>
              <small>
                {t('games.wendao.sectManualAdvisor.remaining', {
                  n: row.remaining,
                })}
              </small>
            </>
          )}
        </article>
      ))}
    </div>
  );
}

function Recommendation({ candidate, labels, t }) {
  const status = candidate.ready
    ? t('games.wendao.sectManualAdvisor.ready')
    : candidate.affordable
      ? t('games.wendao.sectManualAdvisor.enough')
      : candidate.unknownStock
        ? t('games.wendao.sectManualAdvisor.stockUnknown')
        : t('games.wendao.sectManualAdvisor.insufficient');
  return (
    <li data-testid={`sect-manual-advisor-recommendation-${candidate.rank}`}>
      <div className='sc-sma-line'>
        <strong>
          {candidate.rank}. {candidate.name || schoolName(candidate.school, t)}
        </strong>
        <span className={candidate.affordable ? 'is-enough' : 'is-short'}>
          {status}
        </span>
      </div>
      <p>
        {schoolName(candidate.school, t)} ·{' '}
        {t('games.wendao.sectManualAdvisor.nextLevel', {
          level: candidate.nextLevel,
        })}{' '}
        {effectText(candidate.school, candidate.nextBonus, t)}
      </p>
      {candidate.gain && (
        <p>
          {t('games.wendao.sectManualAdvisor.gain')} ·{' '}
          {effectText(candidate.school, candidate.gain, t)}
        </p>
      )}
      <CostList costs={candidate.costs} labels={labels} t={t} />
    </li>
  );
}

function Report({ report, t }) {
  if (!report.hasSnapshot) {
    return <p>{t('games.wendao.sectManualAdvisor.missing')}</p>;
  }
  if (!report.unlocked) {
    return (
      <div className='sc-sma-body' data-testid='sect-manual-advisor-report'>
        <p className='sc-sma-locked'>
          <Lock size={14} aria-hidden />
          {t('games.wendao.sectManualAdvisor.locked', {
            hall: report.hall ?? '—',
            min: report.minHall,
          })}
        </p>
        <Progress report={report} t={t} />
      </div>
    );
  }
  const chips = bonusChips(report.bonuses, t);
  const labels = { ...getResourceNames(t), ...getRareText(t) };
  return (
    <div className='sc-sma-body' data-testid='sect-manual-advisor-report'>
      <div className='sc-sma-summary'>
        <strong>
          {t('games.wendao.sectManualAdvisor.summary', {
            count: report.hasDetails ? report.manualCount : '—',
            max: report.maxManuals,
          })}
        </strong>
        {chips.length ? (
          <div className='sc-sma-chips'>
            {chips.map((chip) => (
              <span key={chip.key}>{chip.text}</span>
            ))}
          </div>
        ) : (
          <p>{t('games.wendao.sectManualAdvisor.noBonus')}</p>
        )}
      </div>
      {report.hasDetails && (
        <div className='sc-sma-section'>
          <h5>{t('games.wendao.sectManualAdvisor.progressTitle')}</h5>
          <Progress report={report} t={t} />
        </div>
      )}
      <div className='sc-sma-section'>
        <h5>{t('games.wendao.sectManualAdvisor.recommendTitle')}</h5>
        {!report.hasDetails ? (
          <p>{t('games.wendao.sectManualAdvisor.unknown')}</p>
        ) : report.recommendations.length ? (
          <ol className='sc-sma-recommendations'>
            {report.recommendations.map((candidate) => (
              <Recommendation
                key={candidate.id}
                candidate={candidate}
                labels={labels}
                t={t}
              />
            ))}
          </ol>
        ) : (
          !report.truncated && (
            <p>
              {report.allMaxed
                ? t('games.wendao.sectManualAdvisor.allMaxed')
                : t('games.wendao.sectManualAdvisor.noManuals')}
            </p>
          )
        )}
        {report.truncated && (
          <p className='sc-sma-note'>
            {t('games.wendao.sectManualAdvisor.truncated')}
          </p>
        )}
      </div>
      <p className='sc-sma-note'>
        <Sparkles size={13} aria-hidden />
        {t('games.wendao.sectManualAdvisor.readOnly')}
      </p>
    </div>
  );
}

const SectManualAdvisorPanel = React.memo(
  function SectManualAdvisorPanel(view) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const report = useMemo(
      () => (expanded ? deriveManualAdvisor(view) : null),
      [expanded, view],
    );
    return (
      <section
        className='sc-manual-advisor'
        data-testid='sect-manual-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='sect-manual-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <ScrollText size={15} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.sectManualAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && <Report report={report} t={t} />}
        </div>
      </section>
    );
  },
);

export default SectManualAdvisorPanel;
