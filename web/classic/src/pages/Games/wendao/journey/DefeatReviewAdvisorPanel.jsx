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
import { ChevronDown, ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { deriveDefeatReviewAdvisor } from './defeat_review_advisor';
import './defeat_review_advisor.css';

function stepText({ s, n }, t) {
  switch (s) {
    case 'break':
      return t('games.wendao.defeatReviewAdvisor.break', {
        realm: getRealmNames(t)[n],
      });
    case 'cultivate':
      return t('games.wendao.defeatReviewAdvisor.cultivate', { n });
    case 'team':
      return t('games.wendao.defeatReviewAdvisor.team', { n });
    case 'spring':
      return t('games.wendao.defeatReviewAdvisor.spring', { n });
    case 'cuiti':
      return t('games.wendao.defeatReviewAdvisor.cuiti', { n });
    case 'jingang':
      return t('games.wendao.defeatReviewAdvisor.jingang', { n });
    case 'longhu':
      return t('games.wendao.defeatReviewAdvisor.longhu', { n });
    case 'jiuzhuan':
      return t('games.wendao.defeatReviewAdvisor.jiuzhuan', { n });
    case 'refine_vital':
      return t('games.wendao.defeatReviewAdvisor.vital', { n });
    case 'refine_guard':
      return t('games.wendao.defeatReviewAdvisor.guard', { n });
    case 'refine_edge':
      return t('games.wendao.defeatReviewAdvisor.edge', { n });
    case 'wear':
      return t('games.wendao.defeatReviewAdvisor.wear', { n });
    case 'potions':
      return t('games.wendao.defeatReviewAdvisor.potions');
    case 'beast':
      return t('games.wendao.defeatReviewAdvisor.beast');
    case 'upgrade':
      return t('games.wendao.defeatReviewAdvisor.upgrade', { n });
  }
}

function DefeatReport({ report: { cause, steps }, t }) {
  if (!cause) return <p>{t('games.wendao.defeatReviewAdvisor.incomplete')}</p>;
  const focus = {
    close: t('games.wendao.defeatReviewAdvisor.close'),
    burst: t('games.wendao.defeatReviewAdvisor.burst'),
    slow: t('games.wendao.defeatReviewAdvisor.slow'),
  };
  const reasons = [
    t('games.wendao.defeatReviewAdvisor.ready'),
    t('games.wendao.defeatReviewAdvisor.next'),
    t('games.wendao.defeatReviewAdvisor.lasting'),
    t('games.wendao.defeatReviewAdvisor.later'),
  ];
  return (
    <>
      <strong className='wd-defeat-focus'>{focus[cause]}</strong>
      {steps.length ? (
        <ol>
          {steps.map((step, index) => (
            <li key={step.s}>
              <span aria-hidden='true'>{index + 1}</span>
              <div>
                <strong>{reasons[step.tier]}</strong>
                <p>{stepText(step, t)}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t('games.wendao.defeatReviewAdvisor.empty')}</p>
      )}
      <p className='wd-defeat-note'>
        {t('games.wendao.defeatReviewAdvisor.readOnly')}
      </p>
    </>
  );
}

const DefeatReviewAdvisorPanel = React.memo(function DefeatReviewAdvisorPanel({
  events,
  snapshot = events,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(() => {
    let report;
    return () => (report ??= deriveDefeatReviewAdvisor(snapshot));
  }, [snapshot]);

  return (
    <section
      className='wd-defeat-review-advisor'
      data-testid='defeat-review-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='defeat-review-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <ClipboardList size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.defeatReviewAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='wd-defeat-report'
            data-testid='defeat-review-advisor-report'
          >
            <DefeatReport report={getReport()} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default DefeatReviewAdvisorPanel;
