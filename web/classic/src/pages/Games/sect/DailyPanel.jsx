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

import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import { ArrowRight, Check, Gift, ListTodo, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoState } from '../wendao/context';
import ActivityChestsBar from '../wendao/journey/ActivityChestsBar';
import { Bar, CostChips } from './parts';
import { getDailyTaskText } from './text';

// 功课的「去做」跳到哪个板块；在功课所在的这一页就能做的(处理奇遇、升级建筑、宗门任务)不给。
const DAILY_GO = {
  harvest: { part: 'sect', tab: 'garden' },
  water: { part: 'sect', tab: 'garden' },
  craft: { part: 'sect', tab: 'alchemy' },
  claim: { part: 'sect', tab: 'missions' },
  journey: { part: 'journey', tab: 'map' },
  abyss: { part: 'abyss' },
  trade: { part: 'sect', tab: 'market' },
  bounty: { part: 'world', view: 'bounties' },
  travel: { part: 'world', view: 'travel' },
};

export function dailyExpired(daily, now) {
  return daily?.reset_at > 0 && now >= daily.reset_at;
}

// 三件功课都领了奖励、宝箱还没开。
export function dailyChestReady(daily) {
  return (
    !!daily &&
    !daily.chest &&
    daily.tasks.length > 0 &&
    daily.tasks.every((task) => task.claimed)
  );
}

// 有做完还没领的功课，或者宝箱能开了：宗门页签上打点提醒。
export function dailyPending(daily) {
  if (!daily) return false;
  return (
    dailyChestReady(daily) ||
    daily.tasks.some((task) => !task.claimed && task.have >= task.need)
  );
}

// 每日功课：今天的三件小事、做到几次、领奖与换一件；三件都领了开宝箱。
const DailyPanel = ({ sect, now, busy, act }) => {
  const { t } = useTranslation();
  const { go, agenda, heroState } = useWendaoState() || {};
  const daily = sect.daily;
  if (dailyExpired(daily, now)) return null;
  const activity = heroState?.hero?.activity_chests;
  const chests = activity && activity.day === daily?.day && (
    <ActivityChestsBar
      key={activity.day}
      view={activity}
      busy={busy}
      act={act}
    />
  );
  if (!daily?.tasks.length) return chests || null;
  const names = getDailyTaskText(t);
  const chestReady = dailyChestReady(daily);
  const claimableCount = daily.tasks.filter(
    (task) => !task.claimed && task.have >= task.need,
  ).length;
  // 悬赏去待办里那个有能接的悬赏的地域，没有时去出生地。
  const bountyRegion = agenda?.todos?.find(
    (todo) => todo.key === 'bounties',
  )?.region;
  // 离下一颗洗髓丹还要开几天宝箱：今天还没开时，今天这一次也算在内。
  const bonusLeft = daily.streak_bonus - (daily.streak % daily.streak_bonus);
  return (
    <div className='sc-daily'>
      {chests}
      <div className='sc-daily-head'>
        <h4 className='sc-heading'>
          <ListTodo size={16} />
          {t('每日功课')}
          {daily.streak > 0 && (
            <span className='sc-muted'>
              {t('已连续 {{n}} 天开宝箱', { n: daily.streak })}
            </span>
          )}
          <span className='sc-muted'>
            {bonusLeft === 1 && !daily.chest
              ? t('今天开宝箱另得一颗洗髓丹')
              : t('再开 {{n}} 天宝箱得洗髓丹', {
                  n: bonusLeft,
                  count: bonusLeft,
                })}
          </span>
        </h4>
        {claimableCount >= 2 && (
          <Button
            size='small'
            theme='solid'
            disabled={busy}
            onClick={() => act('daily_claim_all')}
          >
            {t('一键领赏')}
          </Button>
        )}
      </div>
      <div className='sc-daily-list'>
        {daily.tasks.map((task, index) => {
          const done = task.have >= task.need;
          const target = DAILY_GO[task.key];
          return (
            <div
              key={`${task.key}-${index}`}
              className={`sc-daily-task${task.claimed ? ' is-claimed' : done ? ' is-done' : ''}`}
            >
              <div className='sc-daily-task-top'>
                <strong>{names[task.key]?.(task.need)}</strong>
                <span className='sc-daily-progress'>
                  <Bar
                    value={task.have}
                    max={task.need}
                    kind={done ? 'peak' : ''}
                  />
                  <span className='sc-muted na-tabular-nums'>
                    {task.have} / {task.need}
                  </span>
                </span>
              </div>
              <div className='sc-daily-task-foot'>
                <CostChips cost={daily.reward} />
                <span className='sc-spacer' />
                <div className='sc-daily-task-actions'>
                  {task.claimed ? (
                    <span className='sc-daily-claimed'>
                      <Check size={14} />
                      {t('已领')}
                    </span>
                  ) : done ? (
                    <Button
                      size='small'
                      theme='solid'
                      disabled={busy}
                      onClick={() => act('daily_claim', { index })}
                    >
                      {t('领取')}
                    </Button>
                  ) : (
                    <>
                      {target && (
                        <Button
                          size='small'
                          type='tertiary'
                          icon={<ArrowRight size={13} />}
                          onClick={() =>
                            go({
                              ...target,
                              region: task.key === 'bounty' ? bountyRegion : 0,
                            })
                          }
                        >
                          {t('去做')}
                        </Button>
                      )}
                      {daily.rerolls_left > 0 && (
                        <Button
                          size='small'
                          type='tertiary'
                          theme='borderless'
                          icon={<RefreshCw size={13} />}
                          disabled={busy}
                          onClick={() => act('daily_reroll', { index })}
                        >
                          {t('换一件')}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className='sc-daily-chest'>
        <Gift size={16} />
        <span className='sc-muted'>
          {t(
            '三件都领了可以开宝箱：聚气丹与一份灵药；连续 {{n}} 天开宝箱另得一颗洗髓丹',
            { n: daily.streak_bonus },
          )}
        </span>
        <span className='sc-spacer' />
        <Button
          size='small'
          theme={chestReady ? 'solid' : 'light'}
          type='warning'
          disabled={busy || !chestReady}
          onClick={() => act('daily_chest')}
        >
          {daily.chest ? t('今天的宝箱已开') : t('开宝箱')}
        </Button>
      </div>
    </div>
  );
};

export default DailyPanel;
