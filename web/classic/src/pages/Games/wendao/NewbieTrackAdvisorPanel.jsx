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
import ChevronDown from 'lucide-react/dist/esm/icons/chevron-down';
import Milestone from 'lucide-react/dist/esm/icons/milestone';
import { useTranslation } from 'react-i18next';
import {
  deriveNewbieTrackAdvisor,
  readNewbieTrack,
} from './newbie_track_advisor';
import './newbie_track_advisor.css';

function MilestoneReport({ report, t }) {
  if (report.state === 'incomplete') {
    return <p>{t('games.wendao.newbieTrackAdvisor.incomplete')}</p>;
  }
  const { done, claims, blocked, milestones, next } = report;
  return (
    <>
      <dl className='wd-nta-counts'>
        <div>
          <dt>{t('games.wendao.newbieTrackAdvisor.done')}</dt>
          <dd>
            {done} / {milestones.length}
          </dd>
        </div>
        <div>
          <dt>{t('games.wendao.newbieTrackAdvisor.claimable')}</dt>
          <dd>{claims?.count ?? '—'}</dd>
        </div>
        <div>
          <dt>{t('games.wendao.newbieTrackAdvisor.blocked')}</dt>
          <dd data-blocked={blocked > 0}>{blocked}</dd>
        </div>
      </dl>
      {next ? (
        <div className='wd-nta-next'>
          <strong>
            {t('games.wendao.newbieTrackAdvisor.next', {
              name: t(`wendao.newbie.${next.key}.title`),
            })}
          </strong>
          <p>{t(`wendao.newbie.${next.key}.${next.hint}`)}</p>
        </div>
      ) : (
        <strong>{t('wendao.newbie.completed')}</strong>
      )}
      <ol className='wd-nta-list'>
        {milestones.map(({ key, done, current, blocker }) => (
          <li key={key} aria-current={current ? 'step' : undefined}>
            <span>{t(`wendao.newbie.${key}.title`)}</span>
            <b data-blocked={blocker}>
              {done
                ? t('games.wendao.newbieTrackAdvisor.done')
                : blocker
                  ? t('games.wendao.newbieTrackAdvisor.blocked')
                  : current
                    ? t('games.wendao.newbieTrackAdvisor.current')
                    : t('games.wendao.newbieTrackAdvisor.pending')}
            </b>
          </li>
        ))}
      </ol>
      {blocked > 0 && <p>{t('games.wendao.newbieTrackAdvisor.blockerHint')}</p>}
      {!claims && <p>{t('games.wendao.newbieTrackAdvisor.unknown')}</p>}
      {claims?.daily > 0 && (
        <p>{t('功课有 {{n}} 份奖励可领', { n: claims.daily })}</p>
      )}
      {claims?.stipend > 0 && <p>{t('今天的宗门俸禄还没领')}</p>}
    </>
  );
}

const NewbieTrackAdvisorPanel = React.memo(function NewbieTrackAdvisorPanel({
  track,
  agenda,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // A rewards-only update must not read the same milestone getters again.
  const getSnapshot = useMemo(() => {
    let snapshot;
    return () => {
      if (snapshot === undefined) snapshot = readNewbieTrack(track);
      return snapshot;
    };
  }, [track]);
  // Keep the report across closing, reopening and locale changes.
  const getReport = useMemo(() => {
    let report;
    return () => (report ??= deriveNewbieTrackAdvisor(getSnapshot(), agenda));
  }, [getSnapshot, agenda]);

  return (
    <section
      className='wd-newbie-track-advisor'
      data-testid='newbie-track-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='newbie-track-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Milestone size={18} aria-hidden />
        <span id={id + '-title'}>
          {t('games.wendao.newbieTrackAdvisor.title')}
        </span>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='wd-nta-report'
            data-testid='newbie-track-advisor-report'
          >
            <MilestoneReport report={getReport()} t={t} />
            <p className='wd-nta-note'>
              {t('games.wendao.newbieTrackAdvisor.readOnly')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
});

export default NewbieTrackAdvisorPanel;
