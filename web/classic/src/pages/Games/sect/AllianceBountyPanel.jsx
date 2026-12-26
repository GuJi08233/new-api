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

import React, { useMemo } from 'react';
import { Check, RefreshCw, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Bar, CostChips } from './parts';
import BountyAdvisorPanel from './BountyAdvisorPanel';
import { allianceWeekOffset } from './alliance_advisor';
import { bountyBoard } from './bounty_advisor';

export default function AllianceBountyPanel({
  bounties,
  week,
  serverWeek,
  active,
  busy,
  onClaim,
  onRefresh,
  alliance,
  resources,
  members,
  self,
  day,
  attackDay,
  boss,
  teamReady,
  assistReward,
  assistUsed,
  assistLimit,
  assistedIds,
}) {
  const { t } = useTranslation();
  const offset = useMemo(() => allianceWeekOffset(week, day), [week, day]);
  const rows = useMemo(() => bountyBoard(bounties, offset), [bounties, offset]);
  const advisorSnapshot = useMemo(
    () => ({
      alliance,
      bounties,
      week,
      serverWeek,
      active,
      inventory: resources,
      members,
      self,
      day,
      attackDay,
      boss,
      teamReady,
      assistReward,
      assistUsed,
      assistLimit,
      assistedIds,
    }),
    [
      active,
      alliance,
      assistLimit,
      assistReward,
      assistUsed,
      assistedIds,
      attackDay,
      boss,
      bounties,
      day,
      members,
      resources,
      self,
      serverWeek,
      teamReady,
      week,
    ],
  );
  const names = {
    donate: t('wendao.allianceBounty.donate'),
    assist: t('wendao.allianceBounty.assist'),
    attack: t('wendao.allianceBounty.attack'),
  };
  const objectives = {
    donate: t('wendao.allianceBounty.donations'),
    assist: t('wendao.allianceBounty.assists'),
    attack: t('wendao.allianceBounty.attacks'),
  };
  const locked =
    busy ||
    active !== true ||
    offset === null ||
    (serverWeek != null && week !== serverWeek) ||
    alliance === null ||
    (alliance?.id != null &&
      (!Number.isSafeInteger(alliance.id) || alliance.id <= 0));
  const claim = (index) =>
    onClaim({ bounty_index: index, expected_week: week });

  return (
    <section
      className='sc-alliance-bounty'
      aria-label={t('wendao.allianceBounty.title')}
    >
      <div className='sc-daily-head'>
        <h4 className='sc-heading'>
          <ScrollText size={16} aria-hidden />
          {t('wendao.allianceBounty.title')}
          <span className='sc-muted na-tabular-nums'>
            {typeof week === 'string' ? week : ''}
          </span>
        </h4>
        <div className='sc-daily-task-actions'>
          <button
            type='button'
            className='sc-bounty-action'
            aria-label={t('wendao.allianceBounty.refresh')}
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw size={16} aria-hidden />
          </button>
          <button
            type='button'
            className='sc-bounty-action'
            disabled={locked || !rows.some((row) => row.claimable)}
            onClick={() => claim(-1)}
          >
            {t('wendao.allianceBounty.claimAll')}
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className='sc-muted'>{t('wendao.allianceBounty.empty')}</p>
      ) : (
        <>
          <p className={active ? 'sc-muted' : 'sc-hint'}>
            {active
              ? t('wendao.allianceBounty.weeklyLimit')
              : t('wendao.allianceBounty.participate')}
          </p>
          <div className='sc-bounty-grid'>
            {rows.map((row) => {
              const name = names[row.kind];
              const progress = Math.min(row.progress, row.target);
              return (
                <article
                  key={row.index}
                  className={`sc-mission is-active${row.claimable ? ' is-ready' : ''}`}
                >
                  <div className='sc-mission-head'>
                    <strong>{name}</strong>
                    <span className='sc-spacer' />
                    <span className='sc-muted'>
                      {row.completed && <Check size={13} aria-hidden />}
                      {row.completed
                        ? t('wendao.allianceBounty.completed')
                        : t('wendao.allianceBounty.ongoing')}
                    </span>
                  </div>
                  <div className='sc-mission-head sc-muted'>
                    {objectives[row.kind]}
                    <span className='sc-spacer' />
                    <span className='na-tabular-nums'>
                      {row.progress} / {row.target}
                    </span>
                  </div>
                  <div
                    role='progressbar'
                    aria-label={name}
                    aria-valuemin={0}
                    aria-valuemax={row.target}
                    aria-valuenow={progress}
                  >
                    <Bar
                      value={progress}
                      max={row.target}
                      kind={row.completed ? 'hp' : 'peak'}
                    />
                  </div>
                  <div className='sc-mission-reward'>
                    <CostChips cost={row.reward} sign='+' />
                    <span className='sc-chip'>
                      {t('wendao.allianceBounty.contribution', {
                        n: row.contribution,
                      })}
                    </span>
                  </div>
                  <button
                    type='button'
                    className='sc-bounty-action'
                    disabled={locked || !row.claimable || row.claimed}
                    onClick={() => claim(row.index)}
                  >
                    {row.claimed
                      ? t('wendao.allianceBounty.claimed')
                      : t('wendao.allianceBounty.claim')}
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}
      <BountyAdvisorPanel snapshot={advisorSnapshot} />
    </section>
  );
}
