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
import { formatNumber } from './api';
import { RuleList, SideBox } from './SideBox';
import { PlayTurnstile } from './usePlayTurnstile';
import { announceWin, celebrate, spawnBurst } from './effects';
import { recordGameResult } from './gameAchievements';
import { playSound } from './sound';

// 免费游戏(技巧游戏与人机对战)共用的领奖规则展示与结算提示。info 是 GET /api/game/<key> 返回的 skillInfo 部分：
// rule { daily_rewards, tiers, min_seconds_per_coin }、free_daily_limit、progress、best_score。
// min_seconds_per_coin 是每个游戏币要当天在这个游戏里累计玩够的秒数，progress.seconds_today 是今天已经累计的时长(每局结束后
// 累加)，progress.pending_reward 是已经达标、等时长够了再发的游戏币。

// 今天还能领几次：账号与同一 IP 各算一次，取剩下较少的那边。
export function rewardsLeft(rule, progress) {
  const used = Math.max(
    progress?.rewards_today || 0,
    progress?.ip_rewards_today || 0,
  );
  return Math.max((rule?.daily_rewards || 0) - used, 0);
}

// 今天还能领几次奖励的一句话：这个游戏不发奖、今天的次数已用完，或者还剩几次。
export function rewardsLeftText(rule, progress, t) {
  if (rule?.daily_rewards === 0) return t('这个游戏暂不发放奖励');
  const left = rewardsLeft(rule, progress);
  if (left === 0) return t('今天的领奖次数已用完，还可以继续玩');
  return t('今天还能领 {{left}} 次', { left });
}

// 下一次发奖要累计玩到多久(秒)，与服务端的领奖规则一致：已经领到的游戏币也各占一份时长，时长每满一个整币发一次；
// 待发的游戏币带小数时，玩够已领加待发那么多份就全部发出，不用等到下一个整币。不限时长时为 0。
export function nextCoinSeconds(rule, progress) {
  const perCoin = rule?.min_seconds_per_coin || 0;
  if (perCoin <= 0) return 0;
  const earned = progress?.earned_today || 0;
  const pending = progress?.pending_reward || 0;
  const nextWhole = Math.floor(earned) + 1;
  const coins = pending > 0 ? Math.min(earned + pending, nextWhole) : nextWhole;
  // 币数是小数，先按 6 位小数取整再向上取整，免得浮点误差多算一秒。
  return Math.ceil(Number((coins * perCoin).toFixed(6)));
}

// 规则说明里的时长：写成"3 分钟""45 秒""2 分 30 秒"。
export function formatDuration(seconds, t) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return t('{{count}} 秒', { count: rest });
  if (rest === 0) return t('{{count}} 分钟', { count: minutes });
  return t('{{minutes}} 分 {{seconds}} 秒', { minutes, seconds: rest });
}

// 今天的游戏时长进度：已经累计了多久、累计到多久能领下一个游戏币，已经达标在等时长时也说一声。不限时长或今天领不了时为空。
export function playTimeNote(rule, progress, t) {
  const target = nextCoinSeconds(rule, progress);
  if (target <= 0) return '';
  // 领奖次数用完之后，之前领到、还没发完的游戏币照样等时长够了再发。
  if (!(progress?.pending_reward > 0) && rewardsLeft(rule, progress) === 0) {
    return '';
  }
  const values = {
    played: formatClock(progress?.seconds_today || 0),
    target: formatClock(target),
  };
  return progress?.pending_reward > 0
    ? t('今日游戏时长 {{played}} / {{target}}，已达标，时长够了就发奖', values)
    : t('今日游戏时长 {{played}} / {{target}}', values);
}

// 成绩的写法：分数类直接写数字，难度类写难度名称。
export function formatSkillScore(score, levelNames) {
  if (levelNames) return levelNames[score - 1] || String(score);
  return formatNumber(score);
}

// 一局免费游戏结算之后给玩家看的提示：得了多少、没得或少得的原因。result 是结算接口的返回。byLevel 表示成绩是赢下的难度
// (扫雷、数独、人机对战……)：赢了却没到第一档，说的是这个难度本来就不发奖，而不是成绩不够。
export function skillResultMessage(result, t, symbol, { byLevel } = {}) {
  const reward = result?.reward || 0;
  const got = t('获得 {{reward}} {{symbol}}', { reward, symbol });
  switch (result?.limited_by) {
    case 'speed':
      return {
        kind: 'error',
        text: t('操作快过人类极限，判定为脚本，不发奖励'),
      };
    case 'daily':
      return {
        kind: '',
        text: t('今天这个游戏的领奖次数已经用完，本局不发奖励'),
      };
    case 'ip':
      return {
        kind: '',
        text: t('当前 IP 今天在这个游戏的领奖次数已经用完'),
      };
    case 'total':
      return reward > 0
        ? {
            kind: 'win',
            text: got,
            note: t('今天的技巧与人机奖励已达合计上限，超出的部分不发放'),
          }
        : { kind: '', text: t('今天的技巧与人机奖励已达合计上限，明天再来') };
    case 'time': {
      // 奖励已经记下，差的是今天在这个游戏里累计的时长：时长够一个就发一个。
      const left =
        nextCoinSeconds(result?.rule, result?.progress) -
        (result?.progress?.seconds_today || 0);
      const time = formatDuration(Math.max(left, 1), t);
      if (reward > 0) {
        return {
          kind: 'win',
          text: got,
          note: t(
            '还有 {{pending}} {{symbol}} 待发，今天在这个游戏里再玩 {{time}} 发下一个',
            { pending: result?.progress?.pending_reward || 0, symbol, time },
          ),
        };
      }
      return {
        kind: '',
        text: t('已达到奖励门槛，今天在这个游戏里再玩 {{time}} 就能领取', {
          time,
        }),
      };
    }
  }
  if (reward > 0) return { kind: 'win', text: got };
  if ((result?.rule?.daily_rewards || 0) === 0) {
    return { kind: '', text: t('这个游戏暂不发放奖励') };
  }
  if (byLevel && result?.score > 0) {
    return { kind: '', text: t('这个难度不发奖励，赢下更高的难度才有奖励') };
  }
  return { kind: 'loss', text: t('没有达到奖励档位，再接再厉') };
}

// 一局免费游戏结算之后的音效与彩带：赢下(解开谜题、破了纪录)或拿到奖励时撒彩带，否则一声结束音。won 表示这一局
// 过关或打出了新纪录，由各游戏判断。
export function playSkillFeedback(result, won) {
  if (!result || result.rejected) return;
  if (won || result.reward > 0) {
    playSound('win');
    celebrate(result.reward > 0 ? 1.2 : 1);
    spawnBurst();
    recordGameResult({ won: true });
    if (result.reward > 0) announceWin({ win: result.reward, reward: true });
    return;
  }
  playSound('lose');
  recordGameResult({ lost: true });
}

// 难度的奖励：成绩达到的最高一档，与服务端的领奖规则一致。
export function levelReward(tiers, level) {
  let coins = 0;
  for (const tier of tiers || []) {
    if (level >= tier.score) coins = tier.coins;
  }
  return coins;
}

// 用时写成 分:秒，一小时以上带上小时。
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const rest = String(total % 60).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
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
// levelNames 不为空时成绩按难度显示；scoreName 是成绩一列的标题。extra 放在奖励规则之后，after 放在最后(本机最佳)。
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

// 一句话的领奖规则，放在开局前的说明里。scoreName 是成绩的叫法(分数、吃到的豆子……)，levelNames 不为空时成绩是难度。
export function skillRuleSummary(info, t, symbol, scoreName, levelNames) {
  const rule = info?.rule;
  if (!rule || rule.daily_rewards === 0 || !rule.tiers?.length) {
    return t('这个游戏暂不发放奖励');
  }
  const tiers = rule.tiers
    .map((tier) =>
      levelNames
        ? t('赢下{{level}}得 {{coins}} {{symbol}}', {
            level: formatSkillScore(tier.score, levelNames),
            coins: tier.coins,
            symbol,
          })
        : t('{{name}}达到 {{score}} 得 {{coins}} {{symbol}}', {
            name: scoreName,
            score: formatSkillScore(tier.score),
            coins: tier.coins,
            symbol,
          }),
    )
    .join(t('，'));
  if (rule.min_seconds_per_coin > 0) {
    return t(
      '{{tiers}}；每天最多领 {{count}} 次，每个游戏币需要当天累计玩满 {{time}}',
      {
        tiers,
        count: rule.daily_rewards,
        time: formatDuration(rule.min_seconds_per_coin, t),
      },
    );
  }
  return t('{{tiers}}；每天最多领 {{count}} 次', {
    tiers,
    count: rule.daily_rewards,
  });
}

// ReplayRunControls 是上传整局操作记录结算的技巧游戏(贪吃蛇、Flappy Bird、2048)在对局之外的按钮。phase 为 'error' 时结算
// 没有得到答复，可以重新提交或放弃本局；其余时候是开局按钮、人机验证与今天还能领几次，phase 为 'starting' 时正在开局、
// 为 'result' 时刚结算完一局。info 是游戏页信息，turnstile 是 usePlayTurnstile 的返回值。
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
