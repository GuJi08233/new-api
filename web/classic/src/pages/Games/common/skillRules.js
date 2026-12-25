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

// 免费游戏(技巧游戏与人机对战)共用的纯规则与结算文案计算，不依赖 UI 组件，方便直接单测。

function formatValue(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 6,
  });
}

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

// 下一次发奖要累计玩到多久(秒)，与服务端的领奖规则一致。不限时长时为 0。
export function nextCoinSeconds(rule, progress) {
  const perCoin = rule?.min_seconds_per_coin || 0;
  if (perCoin <= 0) return 0;
  const earned = progress?.earned_today || 0;
  const pending = progress?.pending_reward || 0;
  const nextWhole = Math.floor(earned) + 1;
  const coins = pending > 0 ? Math.min(earned + pending, nextWhole) : nextWhole;
  return Math.ceil(Number((coins * perCoin).toFixed(6)));
}

// 用时写成 分:秒，一小时以上带上小时。
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const rest = String(total % 60).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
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
  return formatValue(score);
}

// 难度的奖励：成绩达到的最高一档，与服务端的领奖规则一致。
export function levelReward(tiers, level) {
  let coins = 0;
  for (const tier of tiers || []) {
    if (level >= tier.score) coins = tier.coins;
  }
  return coins;
}

// 一局免费游戏结算之后给玩家看的提示：得了多少、没得或少得的原因。奖励达到当日上限时明确区分本局成绩对应档位与实际到账。
export function skillResultMessage(result, t, symbol, { byLevel } = {}) {
  const reward = result?.reward || 0;
  const tierReward = levelReward(result?.rule?.tiers, result?.score || 0);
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
        text:
          tierReward > 0
            ? t(
                '本局成绩已达标（对应 {{earned}} {{symbol}}），实际到账 0 {{symbol}}',
                { earned: formatValue(tierReward), symbol },
              )
            : t('今天这个游戏的领奖次数已经用完，实际到账 0 {{symbol}}', {
                symbol,
              }),
        note: t('今天这个游戏的领奖次数已经用完，本局成绩照常计入纪录'),
      };
    case 'ip':
      return {
        kind: '',
        text:
          tierReward > 0
            ? t(
                '本局成绩已达标（对应 {{earned}} {{symbol}}），实际到账 0 {{symbol}}',
                { earned: formatValue(tierReward), symbol },
              )
            : t(
                '当前 IP 今天在这个游戏的领奖次数已经用完，实际到账 0 {{symbol}}',
                { symbol },
              ),
        note: t('当前 IP 今天在这个游戏的领奖次数已经用完，本局成绩照常计入纪录'),
      };
    case 'total':
      return reward > 0
        ? {
            kind: 'win',
            text:
              tierReward > reward
                ? t(
                    '实际到账 {{reward}} {{symbol}}（本局成绩对应 {{earned}} {{symbol}}）',
                    {
                      reward: formatValue(reward),
                      earned: formatValue(tierReward),
                      symbol,
                    },
                  )
                : got,
            note: t(
              '今日免费游戏币已达合计上限，本局成绩照常计入纪录，超出部分不发放',
            ),
          }
        : {
            kind: '',
            text:
              tierReward > 0
                ? t(
                    '本局成绩已达标（对应 {{earned}} {{symbol}}），实际到账 0 {{symbol}}',
                    { earned: formatValue(tierReward), symbol },
                  )
                : t('今日免费游戏币已达合计上限，实际到账 0 {{symbol}}', {
                    symbol,
                  }),
            note: t(
              '今天的技巧与人机奖励已达合计上限，本局成绩仍正常记录，明天再来',
            ),
          };
    case 'time': {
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

// 一句话的领奖规则，放在开局前的说明里。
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
