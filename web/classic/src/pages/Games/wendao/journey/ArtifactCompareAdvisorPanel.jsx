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
import { getEquipSetNames } from '../cave/text';
import {
  ARTIFACT_STATS,
  deriveArtifactCompareAdvisor,
} from './artifact_compare_advisor';
import './artifact_compare_advisor.css';

function StatChanges({ label, values, t }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {Object.keys(values).length === 0 &&
          t('games.wendao.artifactCompareAdvisor.none')}
        {ARTIFACT_STATS.map(([stat, name, unit = '']) => {
          if (!Object.hasOwn(values, stat)) return null;
          const delta = values[stat];
          return (
            <span key={stat}>
              {t(name)}{' '}
              <b>
                {delta > 0 ? '+' : ''}
                {delta}
                {unit}
              </b>
            </span>
          );
        })}
      </dd>
    </div>
  );
}

function SwapReport({ report, t }) {
  if (report.state === 'incomplete')
    return <p>{t('games.wendao.artifactCompareAdvisor.incomplete')}</p>;
  if (report.state === 'choose')
    return <p>{t('wendao.artifactCompare.emptyHint')}</p>;
  if (report.state === 'empty')
    return <p>{t('wendao.artifactCompare.noCandidates')}</p>;

  const names = getEquipSetNames(t);
  const { advice, setChanges } = report;
  return (
    <>
      <strong className={'jn-aca-advice is-' + advice}>
        {advice === 'risk' && t('games.wendao.artifactCompareAdvisor.risk')}
        {advice === 'trade' && t('games.wendao.artifactCompareAdvisor.trade')}
        {advice === 'keep' && t('games.wendao.artifactCompareAdvisor.keep')}
        {advice === 'upgrade' &&
          t('games.wendao.artifactCompareAdvisor.upgrade')}
        {advice === 'flat' && t('games.wendao.artifactCompareAdvisor.flat')}
      </strong>
      {setChanges.length === 0 && (
        <p>{t('games.wendao.artifactCompareAdvisor.steady')}</p>
      )}
      {setChanges.map(({ element, pieces, preview }) => (
        <p key={element + '-' + pieces}>
          {t(
            preview
              ? 'wendao.artifactCompare.setGain'
              : 'wendao.artifactCompare.setLoss',
            {
              element: names[element],
              pieces,
            },
          )}
        </p>
      ))}
      <dl className='jn-aca-deltas'>
        <StatChanges
          label={t('games.wendao.artifactCompareAdvisor.primary')}
          values={report.primary}
          t={t}
        />
        <StatChanges
          label={t('games.wendao.artifactCompareAdvisor.secondary')}
          values={report.secondary}
          t={t}
        />
        <StatChanges
          label={t('games.wendao.artifactCompareAdvisor.gains')}
          values={report.gains}
          t={t}
        />
        <StatChanges
          label={t('games.wendao.artifactCompareAdvisor.losses')}
          values={report.losses}
          t={t}
        />
      </dl>
      <p className='jn-aca-note'>
        {t('games.wendao.artifactCompareAdvisor.scope')}
      </p>
    </>
  );
}

const ArtifactCompareAdvisorPanel = React.memo(
  function ArtifactCompareAdvisorPanel(view) {
    const { t } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const getReport = useMemo(() => {
      let report;
      return () => (report ??= deriveArtifactCompareAdvisor(view));
    }, [view]);

    return (
      <section
        className='jn-artifact-compare-advisor'
        data-testid='artifact-compare-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='artifact-compare-advisor-toggle'
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <Scale size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.artifactCompareAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='jn-aca-report'
              data-testid='artifact-compare-advisor-report'
              aria-live='polite'
            >
              <SwapReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default ArtifactCompareAdvisorPanel;
