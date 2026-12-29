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

import React, { useMemo, useState } from 'react';
import { Check, Compass, ScrollText, Swords, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { evaluateBuildArchetypes } from './build_guide';
import BuildGuideAdvisorPanel from './BuildGuideAdvisorPanel';
import './build_guide.css';

const BuildGuidePanel = React.memo(function BuildGuidePanel({
  hero,
  onGoCave,
  onGoPractice,
}) {
  const { t } = useTranslation();
  const evaluations = useMemo(() => evaluateBuildArchetypes(hero), [hero]);
  const recommended =
    evaluations.find((item) => item.recommended) || evaluations[0];
  const [pickedId, setPickedId] = useState(null);
  const picked =
    evaluations.find((item) => item.id === pickedId) || recommended;
  const ordered = recommended
    ? [recommended, ...evaluations.filter((item) => item.id !== recommended.id)]
    : evaluations;

  if (!picked) return null;

  return (
    <div
      className='wd-build-guide'
      data-testid='build-guide-panel'
      data-motion='lite'
    >
      <div className='wd-build-guide-intro'>
        <div className='wd-build-guide-seal' aria-hidden>
          <ScrollText size={18} />
        </div>
        <div>
          <p className='wd-build-guide-kicker'>
            {t('wendao.buildGuide.kicker')}
          </p>
          <h2>{t('wendao.buildGuide.heading')}</h2>
          <p>{t('wendao.buildGuide.intro')}</p>
        </div>
      </div>

      <div
        className='wd-build-guide-recommend'
        data-testid='build-guide-recommendation'
      >
        <span>{t('wendao.buildGuide.currentMatch')}</span>
        <strong>{t(recommended.titleKey)}</strong>
        <b>{recommended.percent}%</b>
      </div>

      <div className='wd-build-guide-grid'>
        {ordered.map((evaluation) => {
          const active = evaluation.id === picked.id;
          return (
            <button
              type='button'
              key={evaluation.id}
              className={`wd-build-card${evaluation.recommended ? ' is-recommended' : ''}${active ? ' is-active' : ''}`}
              data-testid={`build-guide-card-${evaluation.id}`}
              aria-pressed={active}
              onClick={() => setPickedId(evaluation.id)}
            >
              {evaluation.recommended && (
                <span className='wd-build-card-ribbon'>
                  {t('wendao.buildGuide.recommended')}
                </span>
              )}
              <span className='wd-build-card-title'>
                {t(evaluation.titleKey)}
              </span>
              <span className='wd-build-card-subtitle'>
                {t(evaluation.subtitleKey)}
              </span>
              <span className='wd-build-card-score'>{evaluation.percent}%</span>
              <span className='wd-build-card-motto'>
                {t(evaluation.mottoKey)}
              </span>
            </button>
          );
        })}
      </div>

      <section
        className='wd-build-guide-detail'
        data-testid={`build-guide-detail-${picked.id}`}
      >
        <div className='wd-build-detail-head'>
          <div>
            <p className='wd-build-guide-kicker'>
              {t('wendao.buildGuide.checkup')}
            </p>
            <h3>{t(picked.titleKey)}</h3>
          </div>
          <span className='wd-build-detail-percent'>{picked.percent}%</span>
        </div>
        <p className='wd-build-guide-motto'>{t(picked.mottoKey)}</p>
        <ul className='wd-build-check-list'>
          {picked.checks.map((check) => (
            <li key={check.id} className={check.met ? 'is-met' : 'is-missing'}>
              {check.met ? (
                <Check size={14} aria-hidden />
              ) : (
                <X size={14} aria-hidden />
              )}
              <span>{t(check.labelKey, check.suggestionParams)}</span>
              {!check.met && (
                <small>{t(check.suggestionKey, check.suggestionParams)}</small>
              )}
            </li>
          ))}
        </ul>
        <div className='wd-build-guide-actions'>
          <button
            type='button'
            className='wd-build-action is-primary'
            data-testid='build-guide-go-cave'
            onClick={onGoCave}
          >
            <Compass size={15} aria-hidden />
            {t('wendao.buildGuide.toCave')}
          </button>
          <button
            type='button'
            className='wd-build-action'
            data-testid='build-guide-go-practice'
            onClick={onGoPractice}
          >
            <Swords size={15} aria-hidden />
            {t('wendao.buildGuide.toPractice')}
          </button>
        </div>
      </section>
      <BuildGuideAdvisorPanel hero={hero} />
    </div>
  );
});

export default BuildGuidePanel;
