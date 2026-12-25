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

import React, { useState } from 'react';
import { Button, Input, InputNumber, Typography } from '@douyinfe/semi-ui';
import {
  Bot,
  KeyRound,
  LockKeyhole,
  Plus,
  RefreshCw,
  Swords,
  UserRound,
  Users,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { timestamp2string } from '../../../../helpers';
import { getGameLevelNames } from '../../../../constants';
import { formatCoins } from '../api';
import { RuleList, SideBox, StageMessage } from '../SideBox';
import { formatDuration, playTimeNote, rewardsLeft } from '../skill';
import { PlayTurnstile } from '../usePlayTurnstile';
import { STAKE_CHIPS, formatSeatOccupancy } from './pvpHelpers';

const { Text } = Typography;

// 单屏嵌入式对战面板：玩家对战(快速匹配、开房、邀请好友、邀请码直连、当前游戏等待房间)与人机对战一键切换，无需离开当前游戏页。
export const Lobby = ({
  info,
  lobby,
  stake,
  setStake,
  aiLevel,
  setAiLevel,
  busy,
  error,
  turnstile,
  onQuickMatch,
  onCreate,
  onJoin,
  onJoinByCode,
  onRefreshLobby,
  onStartAi,
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState('pvp');
  const [inviteInput, setInviteInput] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const symbol = info.symbol;
  const rule = info.rule || {};
  const aiInfo = info.ai;
  const hasAi = !!(rule.ai_enabled && aiInfo);
  const activeMode = hasAi ? mode : 'pvp';
  const levelNames = getGameLevelNames(t).ai;
  const stakes = STAKE_CHIPS.filter((value) => value <= (rule.max_stake || 0));
  const rooms = lobby?.rooms || [];
  const balance = info.balance || 0;
  const requiredEscrow = stake * (rule.max_loss || 1);
  const shortfall = Math.max(0, requiredEscrow - balance);
  const short = shortfall > 0;
  const aiLeft = hasAi ? rewardsLeft(aiInfo.rule, aiInfo.progress) : 0;

  const handleJoinCode = () => {
    const trimmed = inviteInput.trim();
    if (!trimmed || busy) return;
    onJoinByCode?.(trimmed);
  };

  const handleRefresh = async () => {
    if (!onRefreshLobby || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshLobby();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className='pvp-lobby'>
      <div className='games-stage pvp-card pvp-hub-card'>
        {hasAi ? (
          <div className='pvp-mode-tabs' role='tablist' aria-label={t('对战模式')}>
            <button
              type='button'
              role='tab'
              aria-selected={activeMode === 'pvp'}
              className={`pvp-mode-tab ${activeMode === 'pvp' ? 'is-active' : ''}`}
              onClick={() => setMode('pvp')}
            >
              <Swords size={15} aria-hidden />
              <span>{t('和玩家对战')}</span>
              {rooms.length > 0 && (
                <span className='pvp-mode-badge'>{rooms.length}</span>
              )}
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={activeMode === 'ai'}
              className={`pvp-mode-tab ${activeMode === 'ai' ? 'is-active' : ''}`}
              onClick={() => setMode('ai')}
            >
              <Bot size={15} aria-hidden />
              <span>{t('人机对战')}</span>
              {aiInfo.rule?.daily_rewards > 0 && (
                <span className='pvp-mode-badge is-soft'>
                  {t('余 {{left}}', { left: aiLeft })}
                </span>
              )}
            </button>
          </div>
        ) : (
          <div className='pvp-card-title'>
            <Swords size={18} />
            {t('和玩家对战')}
          </div>
        )}

        {activeMode === 'pvp' ? (
          <div className='pvp-pane'>
            {rule.seats > 2 && (
              <Text type='tertiary' className='pvp-pane-sub'>
                {t('{{seats}} 人桌，所有座位坐满后自动开局', {
                  seats: rule.seats,
                })}
              </Text>
            )}
            <div className='pvp-stake'>
              <span className='pvp-stake-label'>{t('押注')}</span>
              <div className='game-chips'>
                {stakes.map((value) => (
                  <button
                    key={value}
                    type='button'
                    className={
                      value === stake ? 'game-chip is-active' : 'game-chip'
                    }
                    onClick={() => setStake(value)}
                  >
                    {value === 0 ? t('友谊赛') : `${value} ${symbol}`}
                  </button>
                ))}
              </div>
              {rule.max_stake > 0 && (
                <InputNumber
                  value={stake}
                  min={0}
                  max={rule.max_stake}
                  precision={2}
                  suffix={symbol}
                  style={{ width: 132 }}
                  onChange={(value) =>
                    setStake(typeof value === 'number' ? value : 0)
                  }
                />
              )}
            </div>
            <div className='pvp-actions'>
              <button
                type='button'
                className='games-play-button pvp-quick-btn'
                disabled={busy || short}
                onClick={onQuickMatch}
              >
                <Zap size={16} aria-hidden />
                {t('快速匹配')}
              </button>
              <Button
                icon={<Plus size={14} />}
                disabled={busy || short}
                onClick={() => onCreate(false)}
              >
                {t('开一个房间')}
              </Button>
              <Button
                disabled={busy || short}
                icon={<Users size={14} />}
                onClick={() => onCreate(true)}
              >
                {t('邀请好友')}
              </Button>
            </div>
            <div className='pvp-invite-bar'>
              <Input
                prefix={<KeyRound size={14} />}
                size='small'
                value={inviteInput}
                disabled={busy}
                placeholder={t('输入邀请码或粘贴邀请链接直接加入')}
                onChange={setInviteInput}
                onEnterPress={handleJoinCode}
              />
              <Button
                size='small'
                theme='light'
                type='primary'
                disabled={busy || !inviteInput.trim()}
                onClick={handleJoinCode}
              >
                {t('加入')}
              </Button>
            </div>
            {short && (
              <div className='games-stage-hint'>
                {t('游戏币余额不足，还差 {{shortfall}} {{symbol}}', {
                  shortfall: formatCoins(shortfall),
                  symbol,
                })}
              </div>
            )}
            {error && <StageMessage kind='error'>{error}</StageMessage>}
            <div className='pvp-rooms'>
              <div className='pvp-rooms-head'>
                <div className='pvp-rooms-title'>
                  <span className='pvp-live-dot' aria-hidden />
                  {t('等待对手的房间')}
                  <Text type='tertiary' size='small'>
                    {rooms.length}
                  </Text>
                </div>
                {onRefreshLobby && (
                  <button
                    type='button'
                    className={`pvp-refresh-btn ${refreshing ? 'is-spinning' : ''}`}
                    disabled={refreshing}
                    aria-label={t('刷新')}
                    title={t('刷新')}
                    onClick={handleRefresh}
                  >
                    <RefreshCw size={13} />
                  </button>
                )}
              </div>
              {rooms.length === 0 ? (
                <div className='pvp-empty'>
                  {t('还没有人开房间，快速匹配会开一个房间等别人来')}
                </div>
              ) : (
                <ul className='pvp-room-list'>
                  {rooms.map((item) => (
                    <li key={item.id}>
                      <UserRound size={14} />
                      <span className='pvp-room-host'>{item.host}</span>
                      {item.locked && (
                        <span title={t('需要房间密码')}>
                          <LockKeyhole
                            size={14}
                            aria-label={t('需要房间密码')}
                          />
                        </span>
                      )}
                      <span className='pvp-room-count'>
                        {formatSeatOccupancy(t, item.player_count, item.seats)}
                      </span>
                      <span className='pvp-room-stake'>
                        {item.stake > 0
                          ? `${item.stake} ${symbol}`
                          : t('友谊赛')}
                      </span>
                      <Button
                        size='small'
                        theme='solid'
                        disabled={busy || item.own}
                        onClick={() => onJoin(item)}
                      >
                        {item.own ? t('我的房间') : t('加入')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div className='pvp-pane pvp-ai-pane'>
            <div className='pvp-ai-levels'>
              {levelNames.map((name, index) => {
                const level = index + 1;
                const tier = [...(aiInfo.rule?.tiers || [])]
                  .reverse()
                  .find((item) => item.score <= level);
                return (
                  <button
                    key={level}
                    type='button'
                    className={`pvp-level-card ${level === aiLevel ? 'is-active' : ''}`}
                    onClick={() => setAiLevel(level)}
                  >
                    <strong>{name}</strong>
                    <span>
                      {tier ? `+${tier.coins} ${symbol}` : t('练习模式')}
                    </span>
                  </button>
                );
              })}
            </div>
            {error && <StageMessage kind='error'>{error}</StageMessage>}
            <div className='pvp-actions'>
              <button
                type='button'
                className='games-play-button'
                disabled={busy || !turnstile.ready}
                onClick={onStartAi}
              >
                <Bot size={16} aria-hidden />
                {t('开始人机对战')}
              </button>
            </div>
            <div className='games-stage-counter'>
              {aiInfo.rule?.daily_rewards > 0
                ? t('赢了按难度领奖，今天还能领 {{left}} 次', {
                    left: aiLeft,
                  })
                : t('人机对战暂不发放奖励')}
            </div>
            <PlayTurnstile turnstile={turnstile} />
          </div>
        )}
      </div>
    </div>
  );
};

// 信息栏：对战规则、人机对战的奖励与最近的押注对局。
export const PvpSide = ({ info, rules, randomFirst }) => {
  const { t } = useTranslation();
  const levelNames = getGameLevelNames(t).ai;
  const symbol = info.symbol;
  const rule = info.rule || {};
  const aiInfo = info.ai;
  const aiTimeNote = aiInfo
    ? playTimeNote(aiInfo.rule, aiInfo.progress, t)
    : '';
  const recent = info.recent || [];
  const table = rule.seats > 2;
  return (
    <>
      <SideBox label={t('对战规则')}>
        <RuleList
          items={[
            ...rules,
            rule.max_stake > 0
              ? table
                ? t(
                    '入座时按最多可能输掉的游戏币预扣，结算后退回没输掉的部分；平台从赢家的净赢抽取 {{rake}}%',
                    { rake: rule.rake_percent },
                  )
                : t(
                    '双方押同样多的游戏币，赢家拿走奖池，平台抽取 {{rake}}%；平局退回押注',
                    { rake: rule.rake_percent },
                  )
              : t('只能开友谊赛，不押注'),
            rule.max_stake > 0 &&
              t(
                '每人最多押注 {{max}} {{symbol}}；同一 IP 下的账号不能互相押注对战',
                { max: rule.max_stake, symbol },
              ),
            table
              ? t(
                  '每一步限时 {{seconds}} 秒，超时由 AI 托管代打；不能认输，要离开可以托管',
                  { seconds: rule.move_seconds },
                )
              : t('每一步限时 {{seconds}} 秒，超时判负', {
                  seconds: rule.move_seconds,
                }),
            randomFirst && t('先走的一方随机决定'),
          ]}
        />
      </SideBox>
      {rule.ai_enabled && aiInfo && (
        <SideBox
          label={t('人机对战奖励')}
          value={aiInfo.progress?.earned_today || 0}
          unit={symbol}
          note={
            aiInfo.rule?.daily_rewards > 0
              ? t('今天还能领 {{left}} 次', {
                  left: rewardsLeft(aiInfo.rule, aiInfo.progress),
                })
              : t('人机对战暂不发放奖励')
          }
        >
          {aiTimeNote && <div className='game-box-note'>{aiTimeNote}</div>}
          <RuleList
            items={[
              ...(aiInfo.rule?.tiers || []).map((tier) =>
                t('赢下{{level}}难度奖励 {{coins}} {{symbol}}', {
                  level: levelNames[tier.score - 1],
                  coins: tier.coins,
                  symbol,
                }),
              ),
              aiInfo.rule?.daily_rewards > 0 &&
                t('每天最多领 {{count}} 次，同一 IP 下所有账号合计', {
                  count: aiInfo.rule.daily_rewards,
                }),
              aiInfo.rule?.min_seconds_per_coin > 0 &&
                t(
                  '每个游戏币需要当天和 AI 累计下满 {{time}}，先赢的对局等时长够了再发',
                  { time: formatDuration(aiInfo.rule.min_seconds_per_coin, t) },
                ),
            ]}
          />
        </SideBox>
      )}
      <SideBox label={t('最近的对局')}>
        {recent.length === 0 ? (
          <div className='game-box-note'>{t('还没有下过对局')}</div>
        ) : (
          <ul className='pvp-recent'>
            {recent.map((item) => (
              <li key={item.id} className={`is-${item.result}`}>
                <span className='pvp-recent-result'>
                  {{ win: t('胜'), loss: t('负'), draw: t('平') }[item.result]}
                </span>
                <span className='pvp-recent-opponent'>
                  {item.members
                    .filter((member) => member.seat !== item.seat)
                    .map((member) => member.name)
                    .join(' / ')}
                </span>
                <span>
                  {item.stake > 0 ? `${item.stake} ${symbol}` : t('友谊赛')}
                </span>
                <span className='pvp-recent-time'>
                  {timestamp2string(item.finished_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SideBox>
    </>
  );
};

export default Lobby;
