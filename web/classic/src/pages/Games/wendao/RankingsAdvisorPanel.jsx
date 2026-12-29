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
import { ChevronDown, Target } from 'lucide-react';
import { lazyAdvisorReport } from './advisor_report';
import { useTranslation } from 'react-i18next';
import { useWendaoDeadline } from './context';
import { deriveRankingsAdvisor, rankingsWeekWindow } from './rankings_advisor';
import './rankings_advisor.css';

function SettlementWindow({ week, t }) {
  const time = useWendaoDeadline([week.closing, week.ends]);
  const phase = rankingsWeekWindow(week, time);
  return (
    <p role='status' data-testid='rankings-advisor-window'>
      {phase === 'closed'
        ? t('games.wendao.rankingsAdvisor.closed')
        : phase === 'closing'
          ? t('games.wendao.rankingsAdvisor.closing')
          : t('games.wendao.rankingsAdvisor.open')}
    </p>
  );
}

function gapText(t, { field, difference: n }) {
  switch (field) {
    case 'realm':
      return t('games.wendao.rankingsAdvisor.realm', { n });
    case 'layer':
      return t('games.wendao.rankingsAdvisor.layer', { n });
    case 'steps':
      return t('games.wendao.rankingsAdvisor.steps', { n });
    case 'score':
      return t('games.wendao.rankingsAdvisor.score', { n });
    case 'best_floor':
      return t('games.wendao.rankingsAdvisor.bestFloor', { n });
    case 'week_floor':
      return t('games.wendao.rankingsAdvisor.weekFloor', { n });
    case 'floors':
    case 'best_floors':
      return t('games.wendao.rankingsAdvisor.floors', { n });
    case 'best_tribulation':
      return t('games.wendao.rankingsAdvisor.tribulation', { n });
    case 'earned':
      return t('games.wendao.rankingsAdvisor.earned', { n });
    case 'rating':
      return t('games.wendao.rankingsAdvisor.rating', { n });
    case 'level':
      return t('games.wendao.rankingsAdvisor.level', { n });
    case 'members':
      return t('games.wendao.rankingsAdvisor.members', { n });
    case 'tie':
      return t('games.wendao.rankingsAdvisor.tie');
  }
}

function SprintReport({ report, board, t }) {
  if (!report) return <p>{t('games.wendao.rankingsAdvisor.invalid')}</p>;
  const { status, rank, targets, week } = report;
  const standing = {
    empty: t('games.wendao.rankingsAdvisor.empty'),
    unaffiliated: t('games.wendao.rankingsAdvisor.unaffiliated'),
    outside: t('games.wendao.rankingsAdvisor.outside'),
    unranked: t('games.wendao.rankingsAdvisor.unranked'),
    ranked:
      board === 'alliance'
        ? t('games.wendao.rankingsAdvisor.allianceRank', { n: rank })
        : t('games.wendao.rankingsAdvisor.rank', { n: rank }),
  };
  const milestones = {
    1: t('games.wendao.rankingsAdvisor.first'),
    3: t('games.wendao.rankingsAdvisor.three'),
    10: t('games.wendao.rankingsAdvisor.ten'),
    20: t('games.wendao.rankingsAdvisor.twenty'),
  };
  const tips = {
    realm: t('games.wendao.rankingsAdvisor.realmTip'),
    gear: t('games.wendao.rankingsAdvisor.gearTip'),
    tower: t('games.wendao.rankingsAdvisor.towerTip'),
    rift: t('games.wendao.rankingsAdvisor.scoreTip'),
    tribulation: t('games.wendao.rankingsAdvisor.tribulationTip'),
    arena: t('games.wendao.rankingsAdvisor.arenaTip'),
    alliance: t('games.wendao.rankingsAdvisor.allianceTip'),
  };

  return (
    <>
      <strong>{standing[status]}</strong>
      {status === 'ranked' && report.tierGap !== null && (
        <p>{t('games.wendao.rankingsAdvisor.tier', { n: report.tierGap })}</p>
      )}
      {rank === 1 && <p>{t('games.wendao.rankingsAdvisor.hold')}</p>}
      {targets.length > 0 && (
        <>
          <dl>
            {targets.map(({ rank: place, places, gap }) => (
              <div key={place}>
                <dt>
                  {Object.hasOwn(milestones, place)
                    ? milestones[place]
                    : t('games.wendao.rankingsAdvisor.previous', { n: place })}
                </dt>
                <dd>
                  {t('games.wendao.rankingsAdvisor.places', { n: places })}
                </dd>
                {gap && <dd>{gapText(t, gap)}</dd>}
              </div>
            ))}
          </dl>
          <p>
            {targets.some(({ gap }) => gap === null)
              ? t('games.wendao.rankingsAdvisor.partial')
              : t('games.wendao.rankingsAdvisor.compare')}
          </p>
        </>
      )}
      {status !== 'unaffiliated' && rank !== 1 && <p>{tips[board]}</p>}
      {week ? (
        <SettlementWindow week={week} t={t} />
      ) : (
        <p>{t('games.wendao.rankingsAdvisor.unknown')}</p>
      )}
    </>
  );
}

const RankingsAdvisorPanel = React.memo(function RankingsAdvisorPanel({
  board,
  data,
  hero,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveRankingsAdvisor, data, board, hero),
    [data, board, hero],
  );

  return (
    <section
      className='wd-rankings-advisor'
      aria-labelledby={id + '-title'}
      data-testid='rankings-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='rankings-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Target size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.rankingsAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='wd-rankings-report'
            data-testid='rankings-advisor-report'
          >
            <SprintReport report={getReport()} board={board} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default RankingsAdvisorPanel;
