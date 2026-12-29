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

import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Check, Gift, ListTodo, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoState, WendaoPanelContext } from '../wendao/context';
import ActivityChestsBar from '../wendao/journey/ActivityChestsBar';
import { sectActivityView } from '../wendao/journey/activity_advisor';
import { Bar, CostChips } from './parts';
import { getDailyTaskText } from './text';
import { dailyClaimStatus, dailyField, readDailySheet } from './daily';
import SectDailyAdvisorPanel from './SectDailyAdvisorPanel';
import SectDailyGapAdvisorPanel from './SectDailyGapAdvisorPanel';
import { sectDailyAdvisorView } from './sect_daily_advisor';
import { isPathTimestamp, pathReward } from './sect_path_advisor';

// 只在功课面板展示当日快照时校准宝箱，避免订阅每秒更新的时钟。
const DailyActivityChests = React.memo(function DailyActivityChests({
  snapshot,
  sect,
  daily,
  busy,
  act,
}) {
  const { syncTravelHero, combatLock } = useWendaoState() || {};
  const { isActive } = useContext(WendaoPanelContext);
  const { arena } = sect;
  const qi = sect.pills?.qi;
  const { view, refreshKey } = useMemo(
    () => sectActivityView(snapshot, daily, arena, qi),
    [snapshot, daily, arena, qi],
  );
  useEffect(() => {
    if (isActive && !combatLock && refreshKey) syncTravelHero?.();
  }, [isActive, combatLock, refreshKey, syncTravelHero]);
  if (!view) return null;
  return <ActivityChestsBar key={view.day} view={view} busy={busy} act={act} />;
});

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
  const reset = dailyField(daily, 'reset_at');
  return Number.isSafeInteger(reset) && reset > 0 && now >= reset;
}

// 演武按 UTC 换日，可能早于本地功课。漏项顾问只用实际快照和展开时间。
const utcDayStart = (now) =>
  Number.isSafeInteger(now) ? Math.floor(now / 86400) * 86400 : 0;

export function sectAdvisorSnapshotAt(sect, hero, travel, now) {
  let at = utcDayStart(now);
  for (const source of [sect, hero, travel]) {
    const time = dailyField(source, 'now');
    if (isPathTimestamp(time)) at = Math.max(at, time);
  }
  return at;
}

// 三件功课都领了奖励、宝箱还没开。
export function dailyChestReady(daily) {
  return dailyClaimStatus(daily)?.chestReady ?? false;
}

// 有做完还没领的功课，或者宝箱能开了：宗门页签上打点提醒。
export function dailyPending(daily) {
  const status = dailyClaimStatus(daily);
  return !!status && (status.chestReady || status.claimableCount > 0);
}

// 每日功课：今天的三件小事、做到几次、领奖与换一件；三件都领了开宝箱。
const DailyPanel = ({
  sect,
  now,
  busy,
  act,
  standing,
  rules,
  book,
  travel,
  meditation,
}) => {
  const { t } = useTranslation();
  const { go, agenda, heroState, worldState, sectState, info } =
    useWendaoState() || {};
  const hero = heroState?.hero;
  const travelView = worldState?.travel;
  const { rawDaily, snapshotAt, trip, timers } = useMemo(() => {
    // TravelView omits active after a return. The older path and hero
    // snapshots are only fallbacks until the envelope has loaded.
    const active =
      travelView != null
        ? dailyField(travelView, 'active', null)
        : (travel ?? dailyField(hero, 'travel', null));
    return {
      rawDaily: dailyField(sect, 'daily'),
      snapshotAt: sectAdvisorSnapshotAt(sect, hero, travelView),
      trip: active,
      timers: {
        plots: dailyField(dailyField(sect, 'garden', sect), 'plots'),
        missions: dailyField(sect, 'missions'),
        event: dailyField(sect, 'event', null),
        nextEventAt: dailyField(sect, 'next_event_at'),
        travelStarted: active === null ? null : dailyField(active, 'started'),
      },
    };
  }, [sect, hero, travelView, travel]);
  const daily = useMemo(() => {
    const sheet = readDailySheet(rawDaily);
    if (!sheet) return null;
    const cost = dailyField(rawDaily, 'reward');
    // Cost omits zero fields. Keep unreadable values invalid for pathReward.
    return {
      ...sheet,
      streak_bonus: dailyField(rawDaily, 'streak_bonus'),
      reward: cost && {
        stone: dailyField(cost, 'stone'),
        herb: dailyField(cost, 'herb', 0) ?? null,
        ore: dailyField(cost, 'ore', 0) ?? null,
        rep: dailyField(cost, 'rep', 0) ?? null,
      },
    };
  }, [rawDaily]);
  // 展开时才取当前秒数，心跳不跨过顾问的 memo 边界。
  const clockRef = useRef(now);
  useEffect(() => {
    clockRef.current = now;
  }, [now]);
  if (dailyExpired(daily, now) || dailyExpired(daily, snapshotAt)) return null;
  const activity = hero?.activity_chests;
  const chests = activity && daily && (
    <DailyActivityChests
      snapshot={activity}
      sect={sect}
      daily={daily}
      busy={busy}
      act={act}
    />
  );
  const status = dailyClaimStatus(daily);
  if (!status || typeof daily.chest !== 'boolean') return chests || null;
  const names = getDailyTaskText(t);
  if (!daily.tasks.every((task) => Object.hasOwn(names, task.key)))
    return chests || null;
  const { chestReady, claimableCount } = status;
  const reward = pathReward(daily.reward);
  // 悬赏去待办里那个有能接的悬赏的地域，没有时去出生地。
  const bountyRegion = agenda?.todos?.find(
    (todo) => todo.key === 'bounties',
  )?.region;
  // 离下一颗洗髓丹还要开几天宝箱：今天还没开时，今天这一次也算在内。
  const streak =
    Number.isSafeInteger(daily.streak) && daily.streak >= 0
      ? daily.streak
      : null;
  const bonus =
    Number.isSafeInteger(daily.streak_bonus) && daily.streak_bonus > 0
      ? daily.streak_bonus
      : null;
  const bonusLeft = bonus && streak !== null ? bonus - (streak % bonus) : null;
  return (
    <div className='sc-daily'>
      {chests}
      <SectDailyAdvisorPanel
        {...sectDailyAdvisorView({
          sect: { daily, founded: sect.founded, res: sect.res },
          standing: standing ?? sectState?.standing,
          rules: rules ?? info?.sect?.path,
          book: book === undefined ? worldState?.duelBook : book,
          world: info?.world,
          traveling: !!trip,
          meditation: meditation ?? worldState?.meditation?.active,
          hero,
          snapshotAt: Math.max(snapshotAt, utcDayStart(now)),
        })}
      />
      <SectDailyGapAdvisorPanel
        key={typeof daily.day === 'string' ? daily.day : undefined}
        daily={daily}
        clockRef={clockRef}
        snapshotAt={snapshotAt || null}
        {...timers}
      />
      <div className='sc-daily-head'>
        <h4 className='sc-heading'>
          <ListTodo size={16} />
          {t('每日功课')}
          {streak > 0 && (
            <span className='sc-muted'>
              {t('已连续 {{n}} 天开宝箱', { n: daily.streak })}
            </span>
          )}
          {bonusLeft !== null && (
            <span className='sc-muted'>
              {bonusLeft === 1 && !daily.chest
                ? t('今天开宝箱另得一颗洗髓丹')
                : t('再开 {{n}} 天宝箱得洗髓丹', {
                    n: bonusLeft,
                    count: bonusLeft,
                  })}
            </span>
          )}
        </h4>
        {claimableCount >= 2 && (
          <button
            type='button'
            className='sc-daily-action is-primary'
            disabled={busy}
            onClick={() => !busy && act('daily_claim_all')}
          >
            {t('一键领赏')}
          </button>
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
                <CostChips cost={reward} />
                <span className='sc-spacer' />
                <div className='sc-daily-task-actions'>
                  {task.claimed ? (
                    <span className='sc-daily-claimed'>
                      <Check size={14} />
                      {t('已领')}
                    </span>
                  ) : done ? (
                    <button
                      type='button'
                      className='sc-daily-action is-primary'
                      disabled={busy}
                      onClick={() => !busy && act('daily_claim', { index })}
                    >
                      {t('领取')}
                    </button>
                  ) : (
                    <>
                      {target && (
                        <button
                          type='button'
                          className='sc-daily-action'
                          onClick={() =>
                            go({
                              ...target,
                              region: task.key === 'bounty' ? bountyRegion : 0,
                            })
                          }
                        >
                          <ArrowRight size={13} aria-hidden />
                          {t('去做')}
                        </button>
                      )}
                      {daily.rerolls_left === 1 && (
                        <button
                          type='button'
                          className='sc-daily-action'
                          disabled={busy}
                          onClick={() =>
                            !busy && act('daily_reroll', { index })
                          }
                        >
                          <RefreshCw size={13} aria-hidden />
                          {t('换一件')}
                        </button>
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
        {bonus && (
          <span className='sc-muted'>
            {t(
              '三件都领了可以开宝箱：聚气丹与一份灵药；连续 {{n}} 天开宝箱另得一颗洗髓丹',
              { n: bonus },
            )}
          </span>
        )}
        <span className='sc-spacer' />
        <button
          type='button'
          className='sc-daily-action is-primary'
          disabled={busy || !chestReady}
          onClick={() => !busy && chestReady && act('daily_chest')}
        >
          {daily.chest ? t('今天的宝箱已开') : t('开宝箱')}
        </button>
      </div>
    </div>
  );
};

export default DailyPanel;
