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
import { ChevronDown, ListOrdered } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoDeadline } from '../wendao/context';
import {
  deriveSectStewardAdvisor,
  sectStewardView,
  stewardCheckpoints,
} from './sect_steward_advisor';
import './sect_steward_advisor.css';

const ITEM_TEXT = {
  event: 'wendao.sectBrief.item.event',
  missions: 'wendao.sectBrief.item.missions',
  garden_harvest: 'wendao.sectBrief.item.gardenHarvest',
  garden_ward: 'wendao.sectBrief.item.gardenWard',
  daily: 'wendao.sectBrief.item.daily',
  merit_stele: 'wendao.sectBrief.item.meritStele',
  weekly_exam: 'wendao.sectBrief.item.weeklyExam',
  spirit_spring: 'wendao.sectBrief.item.spiritSpring',
  patrol_bounty: 'wendao.sectBrief.item.patrolBounty',
  disciple_study: 'wendao.sectBrief.item.discipleStudy',
  expedition: 'wendao.sectBrief.item.expedition',
  tome_study: 'wendao.sectBrief.item.tomeStudy',
  dao_riddle: 'wendao.sectBrief.item.daoRiddle',
  mentor_teaching: 'wendao.sectBrief.item.mentorTeaching',
  pending_story: 'wendao.sectBrief.item.pendingStory',
  outpost_build: 'wendao.sectBrief.item.outpostBuild',
  tome_milestone: 'wendao.tomeStudy.claim',
  outpost_station: 'wendao.sectBrief.item.outpostStation',
  grand_array: 'wendao.sectBrief.item.grandArray',
  building: 'wendao.sectBrief.item.building',
  officer: 'wendao.sectBrief.item.officer',
  recruit: 'wendao.sectBrief.item.recruit',
  alchemy_hearth: 'wendao.sectBrief.item.alchemyHearth',
  garden_empty: 'wendao.sectBrief.item.gardenEmpty',
  disciple_break: 'wendao.sectBrief.item.discipleBreak',
  alliance_reward: 'wendao.sectBrief.item.allianceReward',
  alliance_boss: 'wendao.sectBrief.item.allianceBoss',
  banquet: 'wendao.sectBrief.item.banquet',
  haggle_booth: 'wendao.sectBrief.item.haggleBooth',
  alliance_assist: '灵气相助',
  alliance_send: 'wendao.allianceGift.send',
  alliance_wish_publish: 'wendao.allianceWish.publish',
  alliance_wish_claim: 'wendao.allianceWish.claim',
  theme: 'wendao.sectBrief.item.theme',
  garden_almanac: 'wendao.sectBrief.item.gardenAlmanac',
  alliance_gift: 'wendao.sectBrief.item.allianceGift',
  alliance_mentor: 'wendao.sectBrief.item.allianceMentor',
  alliance_wish: 'wendao.sectBrief.item.allianceWish',
};

export function sectBriefItemLabel(item, t) {
  if (item.id === 'outpost_upgrade') return [t('下院'), t('升级')].join(' · ');
  if (item.id === 'banquet' && item.group === 'immediate')
    return t('wendao.banquet.claim');
  return t(ITEM_TEXT[item.id] || 'wendao.sectBrief.unknown');
}

function Report({ input, t }) {
  const view = useMemo(() => sectStewardView(input), [input]);
  const checkpoints = useMemo(() => stewardCheckpoints(view), [view]);
  const boundary = useWendaoDeadline(checkpoints);
  const { ready, waiting, missing } = useMemo(
    () => deriveSectStewardAdvisor(view, boundary),
    [view, boundary],
  );
  const priority = {
    urgent: t('games.wendao.sectStewardAdvisor.urgent'),
    timed: t('games.wendao.sectStewardAdvisor.timed'),
    ready: t('games.wendao.sectStewardAdvisor.ready'),
    plan: t('games.wendao.sectStewardAdvisor.plan'),
  };
  const spans = {
    60: t('games.wendao.sectStewardAdvisor.minute'),
    600: t('games.wendao.sectStewardAdvisor.tenMinutes'),
    3600: t('games.wendao.sectStewardAdvisor.hour'),
    21600: t('games.wendao.sectStewardAdvisor.sixHours'),
    86400: t('games.wendao.sectStewardAdvisor.day'),
    null: t('games.wendao.sectStewardAdvisor.later'),
  };

  return (
    <div
      className='sc-steward-report'
      data-testid='sect-steward-advisor-report'
    >
      {missing ? (
        <p>{t('games.wendao.sectStewardAdvisor.missing')}</p>
      ) : ready.length ? (
        <>
          <h5>{t('games.wendao.sectStewardAdvisor.order')}</h5>
          <ol>
            {ready.slice(0, 5).map((item, index) => (
              <li key={item.id} data-priority={item.priority}>
                <span className='sc-steward-rank' aria-hidden='true'>
                  {index + 1}
                </span>
                <div>
                  <strong>{sectBriefItemLabel(item, t)}</strong>
                  <p>
                    {priority[item.priority]}
                    {item.time && ' · ' + spans[item.time.band]}
                    {item.count > 1 &&
                      ' · ' +
                        t('wendao.sectBrief.detail.count', { n: item.count })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {ready.length > 5 && (
            <p>
              {t('games.wendao.sectStewardAdvisor.more', {
                n: ready.length - 5,
              })}
            </p>
          )}
        </>
      ) : (
        <p>{t('games.wendao.sectStewardAdvisor.empty')}</p>
      )}
      {waiting.length > 0 && (
        <>
          <h5>{t('games.wendao.sectStewardAdvisor.waiting')}</h5>
          <ul>
            {waiting.map(({ id, time, count }) => (
              <li key={id}>
                {id === 'missions'
                  ? t('games.wendao.sectStewardAdvisor.returns', {
                      n: count,
                      time: spans[time.band],
                    })
                  : t('games.wendao.sectStewardAdvisor.ripens', {
                      n: count,
                      time: spans[time.band],
                    })}
              </li>
            ))}
          </ul>
        </>
      )}
      {!missing && (
        <p className='sc-steward-note'>
          {t('games.wendao.sectStewardAdvisor.note')}
        </p>
      )}
    </div>
  );
}

const SectStewardAdvisorPanel = React.memo(
  function SectStewardAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    return (
      <section
        className='sc-steward-advisor'
        data-testid='sect-steward-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='sect-steward-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <ListOrdered size={17} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.sectStewardAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && <Report input={props.snapshot ?? props} t={t} />}
        </div>
      </section>
    );
  },
);

export default SectStewardAdvisorPanel;
