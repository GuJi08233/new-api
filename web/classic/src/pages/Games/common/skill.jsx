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

import React, { useEffect, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList, SideBox } from './SideBox';
import { PlayTurnstile } from './usePlayTurnstile';
import { announceWin, celebrate, spawnBurst } from './effects';
import { recordGameResult, resultEventId } from './gameAchievements';
import { playSound } from './sound';
import {
  formatClock,
  formatDuration,
  formatSkillScore,
  levelReward,
  nextCoinSeconds,
  playTimeNote,
  rewardsLeft,
  rewardsLeftText,
  skillResultMessage,
  skillRuleSummary,
} from './skillRules';

export {
  formatClock,
  formatDuration,
  formatSkillScore,
  levelReward,
  nextCoinSeconds,
  playTimeNote,
  rewardsLeft,
  rewardsLeftText,
  skillResultMessage,
  skillRuleSummary,
};

// 一局免费游戏结算之后的音效与彩带：赢下(解开谜题、破了纪录)或拿到奖励时撒彩带，否则一声结束音。won 表示这一局
// 过关或打出了新纪录，由各游戏判断。
export function playSkillFeedback(result, won) {
  if (!result || result.rejected) return;
  const eventId = resultEventId(result);
  if (won || result.reward > 0) {
    playSound('win');
    celebrate(result.reward > 0 ? 1.2 : 1);
    spawnBurst();
    recordGameResult({ eventId, won: true });
    if (result.reward > 0) announceWin({ win: result.reward, reward: true });
    return;
  }
  playSound('lose');
  recordGameResult({ eventId, lost: true });
}

// 对局用时，每秒走一格；stoppedAt 不为空时停在那一刻。since 是本地时钟上的开局时刻。
export const GameClock = ({ since, stoppedAt }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (stoppedAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stoppedAt]);
  return formatClock(((stoppedAt || now) - since) / 1000);
};

// 免费游戏信息栏里的领奖规则：今天还能领几次与今天的游戏时长、奖励档位、时长要求与合计上限、最高成绩。
export const SkillSide = ({
  info,
  symbol,
  scoreName,
  levelNames,
  extra,
  after,
}) => {
  const { t } = useTranslation();
  const rule = info?.rule || {};
  const progress = info?.progress || {};
  const tiers = rule.tiers || [];
  const freeLimit = info?.free_daily_limit || 0;
  const freeEarned = Math.max(
    progress.free_earned_today || 0,
    progress.ip_free_earned_today || 0,
  );

  const rewardNote = rewardsLeftText(rule, progress, t);
  const timeNote = playTimeNote(rule, progress, t);

  return (
    <>
      <SideBox
        label={t('今日奖励')}
        value={progress.earned_today || 0}
        unit={symbol}
        note={rewardNote}
      >
        {timeNote && <div className='game-box-note'>{timeNote}</div>}
      </SideBox>
      <SideBox label={t('奖励规则')}>
        {tiers.length > 0 && (
          <table className='game-table'>
            <thead>
              <tr>
                <th>{scoreName || t('成绩')}</th>
                <th>{t('奖励')}</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((tier) => (
                <tr key={tier.score}>
                  <td>
                    {levelNames
                      ? t('赢下{{level}}', {
                          level: formatSkillScore(tier.score, levelNames),
                        })
                      : t('{{score}} 以上', {
                          score: formatSkillScore(tier.score),
                        })}
                  </td>
                  <td>
                    {tier.coins} {symbol}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <RuleList
          items={[
            rule.daily_rewards > 0 &&
              t(
                '每天最多领 {{count}} 次奖励，同一 IP 下所有账号合计；领完之后照常可玩，不再发奖',
                { count: rule.daily_rewards },
              ),
            t('每局按达到的最高一档发奖，没达到第一档不发'),
            rule.min_seconds_per_coin > 0 &&
              t(
                '每个游戏币需要当天在这个游戏里累计玩满 {{time}}，先达标的对局等时长够了再发',
                { time: formatDuration(rule.min_seconds_per_coin, t) },
              ),
            freeLimit > 0 &&
              t(
                '技巧游戏与人机对战每天合计最多奖励 {{limit}} {{symbol}}，今天已领 {{earned}}，不含大转盘',
                { limit: freeLimit, symbol, earned: freeEarned },
              ),
          ]}
        />
      </SideBox>
      {extra}
      <SideBox
        label={levelNames ? t('最高难度') : t('最高成绩')}
        value={
          info?.best_score > 0
            ? formatSkillScore(info.best_score, levelNames)
            : '-'
        }
      />
      {after}
    </>
  );
};

// ReplayRunControls 是上传整局操作记录结算的技巧游戏(贪吃蛇、Flappy Bird、2048)在对局之外的按钮。
export const ReplayRunControls = ({
  phase,
  info,
  turnstile,
  onStart,
  onResubmit,
  onAbandon,
}) => {
  const { t } = useTranslation();
  if (phase === 'error') {
    return (
      <>
        <Button
          theme='solid'
          icon={<RotateCcw size={14} />}
          onClick={onResubmit}
        >
          {t('重新提交')}
        </Button>
        <Button onClick={onAbandon}>{t('稍后恢复提交')}</Button>
      </>
    );
  }
  let startLabel = t('开始游戏');
  if (phase === 'starting') {
    startLabel = t('正在开局…');
  } else if (phase === 'result') {
    startLabel = t('再来一局');
  }
  return (
    <>
      <button
        type='button'
        className='games-play-button is-free'
        disabled={phase === 'starting' || !turnstile.ready}
        onClick={onStart}
      >
        {startLabel}
      </button>
      <PlayTurnstile turnstile={turnstile} />
      {!turnstile.ready && !turnstile.failed && (
        <div className='games-stage-hint'>
          {t('开局前需要完成人机验证，需要操作时验证框会出现在页面下方')}
        </div>
      )}
      <div className='games-stage-counter'>
        {rewardsLeftText(info?.rule, info?.progress, t)}
      </div>
    </>
  );
};
