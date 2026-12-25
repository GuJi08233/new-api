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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Banner, Button, Empty, Input, Typography } from '@douyinfe/semi-ui';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import {
  ArrowRight,
  Clock,
  Gamepad2,
  Gift,
  History,
  Search,
  Shuffle,
  Star,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GAME_SECTIONS } from '../../constants';
import { GAME_ICONS } from './registry';
import { formatCoins, signed } from './common/api';
import { formatDuration } from './common/skillRules';
import { SECTION_BANNERS } from './common/gameArt';

const { Text } = Typography;

export const ILLUSTRATION_SIZE = { width: 150, height: 150 };

// 游戏卡片上的今日进度，按结算方式各写各的：免费游戏看领奖次数，对战看等待中的房间与人机奖励，
// 下注游戏看今日输赢，奖池看当前奖池。
function gameProgress(game, t, symbol) {
  if (!game.enabled) {
    return [t('游戏已关闭，你还有一局没结束')];
  }
  const lines = [];
  switch (game.kind) {
    case 'skill':
      lines.push(
        game.daily_rewards > 0
          ? t('今日奖励 {{used}} / {{limit}} 次', {
              used: Math.min(game.rewards_today, game.daily_rewards),
              limit: game.daily_rewards,
            })
          : t('暂不发放奖励'),
      );
      if (game.max_reward > 0 && game.daily_rewards > 0) {
        lines.push(
          t('每次最多 {{coins}} {{symbol}}', {
            coins: formatCoins(game.max_reward),
            symbol,
          }),
        );
      }
      break;
    case 'pvp':
      lines.push(
        game.waiting_rooms > 0
          ? t('{{count}} 个房间等待对手', { count: game.waiting_rooms })
          : t('暂无等待中的房间'),
      );
      if (game.ai_enabled && game.ai_daily_rewards > 0) {
        lines.push(
          t('人机奖励 {{used}} / {{limit}} 次', {
            used: Math.min(game.ai_rewards_today, game.ai_daily_rewards),
            limit: game.ai_daily_rewards,
          }),
        );
      }
      break;
    case 'party':
      lines.push(
        game.pot > 0
          ? t('当前奖池 {{pot}} {{symbol}} · {{players}} 人', {
              pot: formatCoins(game.pot),
              players: game.players,
              symbol,
            })
          : t('等待第一位玩家投入'),
      );
      break;
    default:
      if (game.free_spins > 0) {
        lines.push(
          t('免费剩余 {{count}} 次', {
            count: Math.max(game.free_spins - game.free_used_today, 0),
          }),
        );
      }
      lines.push(
        t('今日输赢 {{net}} {{symbol}}', {
          net: signed(game.net_today),
          symbol,
        }),
      );
  }
  const reward = game.reward;
  if (reward?.pending > 0) {
    const pending = formatCoins(reward.pending);
    lines.push(
      reward.secondsLeft > 0
        ? t(
            '还有 {{pending}} {{symbol}} 待发，今天在这个游戏里再玩 {{time}} 发下一个',
            {
              pending,
              symbol,
              time: formatDuration(reward.secondsLeft, t),
            },
          )
        : t('待发 {{pending}} {{symbol}}', { pending, symbol }),
    );
  }
  return lines;
}

const ResumeTimer = ({ deadline, clockOffset, onExpired }) => {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const expiredSentRef = useRef(false);
  useEffect(() => {
    expiredSentRef.current = false;
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  const offset = clockOffset ? clockOffset() : 0;
  const remaining = Math.max(0, Math.ceil(deadline - (now + offset)));
  useEffect(() => {
    if (remaining === 0 && !expiredSentRef.current) {
      expiredSentRef.current = true;
      onExpired?.();
    }
  }, [remaining, onExpired]);
  return (
    <span className={`games-resume-timer ${remaining <= 10 ? 'is-low' : ''}`}>
      <Clock size={12} aria-hidden />
      {remaining}s
    </span>
  );
};

const GameHubCatalog = ({
  closed,
  games,
  shownGames,
  rewards,
  canPlayRandom,
  kinds,
  kindFilter,
  setKindFilter,
  collection,
  setCollection,
  query,
  setQuery,
  favorites,
  toggleFavorite,
  gameMetaMap,
  kindMap,
  sectionMap,
  symbol,
  resumeItems = [],
  clockOffset,
  onRefreshActiveRooms,
  onPlayRandomGame,
  onOpenLobby,
  onNavigateGame,
  onNavigatePath,
}) => {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState(null);
  const { claimableCount, pendingReward, remaining, capped } = rewards;
  const availableGameCount = rewards.availableGames.length;
  const rewardSummary = [];
  if (claimableCount > 0) {
    rewardSummary.push(
      t('今天还能领 {{count}} 次免费奖励，分布在 {{games}} 款游戏里', {
        count: claimableCount,
        games: rewards.claimableGameCount,
      }),
    );
  }
  if (pendingReward > 0) {
    rewardSummary.push(
      t('待发 {{pending}} {{symbol}}', {
        pending: formatCoins(pendingReward),
        symbol,
      }),
    );
  }
  if (capped) {
    rewardSummary.push(t('技巧与人机奖励合计已达上限'));
  } else if (availableGameCount === 0) {
    rewardSummary.push(t('今天的免费奖励已经全部领完，明天再来'));
  } else if (Number.isFinite(remaining)) {
    rewardSummary.push(
      t('技巧与人机共享剩余 {{remaining}} {{symbol}}', {
        remaining: formatCoins(remaining),
        symbol,
      }),
    );
  }

  const visibleSections = useMemo(
    () =>
      GAME_SECTIONS.map((section) => ({
        section,
        games: shownGames.filter((game) => section.games.includes(game.key)),
      })).filter(({ games: list }) => list.length > 0),
    [shownGames],
  );

  const jumpToSection = (key) => {
    setActiveSection(key);
    document
      .getElementById(`games-section-${key}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className='games-section'>
      <div className='games-section-header'>
        <span className='games-card-icon tone-violet'>
          <Gamepad2 size={18} />
        </span>
        <div className='games-section-title'>{t('游戏列表')}</div>
        <Button
          className='games-lobby-link'
          icon={<Shuffle size={16} />}
          disabled={!canPlayRandom}
          onClick={onPlayRandomGame}
        >
          {t('随机一款')}
        </Button>
        <Button icon={<Users size={16} />} onClick={onOpenLobby}>
          {t('联机大厅')}
        </Button>
      </div>
      <div className='games-section-body'>
        {closed && (
          <Banner
            type='warning'
            closeIcon={null}
            className='games-closed-banner'
            description={t(
              '游戏中心已关闭，不能再开新局。你还有押着游戏币、没结束的对局，请回去把它玩完',
            )}
          />
        )}
        {games.length > 0 ? (
          <>
            {resumeItems.length > 0 && (
              <div
                className='games-resume-strip'
                role='region'
                aria-label={t('待继续的对局与进度')}
              >
                {resumeItems.map((item) => {
                  const Icon = GAME_ICONS[item.gameKey] || Gamepad2;
                  return (
                    <button
                      key={item.key}
                      type='button'
                      className={`games-resume-item is-${item.kind}`}
                      onClick={() =>
                        onNavigatePath
                          ? onNavigatePath(item.path)
                          : onNavigateGame(item.gameKey)
                      }
                    >
                      <span
                        className={`games-resume-icon cover-${item.gameKey}`}
                        aria-hidden
                      >
                        <Icon size={16} />
                      </span>
                      <span className='games-resume-body'>
                        <span className='games-resume-head'>
                          <strong>{item.title}</strong>
                          <span className='games-resume-badge'>
                            {item.badge}
                          </span>
                          {item.deadline > 0 && (
                            <ResumeTimer
                              deadline={item.deadline}
                              clockOffset={clockOffset}
                              onExpired={onRefreshActiveRooms}
                            />
                          )}
                        </span>
                        <span className='games-resume-status'>
                          {item.status}
                        </span>
                      </span>
                      <ArrowRight
                        size={15}
                        className='games-resume-arrow'
                        aria-hidden
                      />
                    </button>
                  );
                })}
              </div>
            )}
            <div className='games-discovery'>
              <Input
                prefix={<Search size={17} />}
                value={query}
                onChange={setQuery}
                showClear
                placeholder={t('搜索游戏名称或玩法')}
                aria-label={t('搜索游戏')}
              />
              <div className='games-library-tabs'>
                {[
                  ['all', t('全部游戏'), Gamepad2],
                  ['rewards', t('今日可领'), Gift],
                  ['favorites', t('我的收藏'), Star],
                  ['recent', t('最近游玩'), History],
                ].map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type='button'
                    className={`game-chip ${collection === value ? 'is-active' : ''}`}
                    aria-pressed={collection === value}
                    onClick={() => setCollection(value)}
                  >
                    <Icon size={14} />
                    {label}
                    {value === 'rewards' && availableGameCount > 0 && (
                      <span className='games-chip-count'>
                        {availableGameCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
            {rewards.hasRewards && (
              <div
                className={`games-reward-summary${availableGameCount > 0 ? '' : ' is-done'}`}
              >
                <Gift size={16} />
                <span>{rewardSummary.join(' · ')}</span>
              </div>
            )}
            {kinds.length > 1 && (
              <div className='games-kind-filter'>
                {['all', ...kinds].map((kind) => (
                  <button
                    key={kind}
                    type='button'
                    className={
                      kind === kindFilter ? 'game-chip is-active' : 'game-chip'
                    }
                    onClick={() => setKindFilter(kind)}
                  >
                    {kind === 'all' ? t('全部') : kindMap[kind].name}
                  </button>
                ))}
              </div>
            )}
            {kindFilter !== 'all' && (
              <div className='games-kind-desc'>
                {kindMap[kindFilter].description}
              </div>
            )}
            {visibleSections.length > 1 && (
              <nav className='games-section-nav' aria-label={t('分类快速跳转')}>
                {visibleSections.map(({ section, games: sectionGames }) => (
                  <button
                    key={section.key}
                    type='button'
                    className={`games-section-nav-btn ${activeSection === section.key ? 'is-active' : ''}`}
                    onClick={() => jumpToSection(section.key)}
                  >
                    <span>{sectionMap[section.key].name}</span>
                    <span className='games-section-nav-count na-tabular-nums'>
                      {sectionGames.length}
                    </span>
                  </button>
                ))}
              </nav>
            )}
            {shownGames.length === 0 && (
              <div className='games-search-empty'>
                <Search size={28} />
                <strong>
                  {collection === 'favorites' && !query
                    ? t('还没有收藏游戏')
                    : collection === 'rewards' && !query
                      ? t('今天没有可领的免费奖励了')
                      : t('没有找到匹配的游戏')}
                </strong>
                <p>
                  {collection === 'favorites'
                    ? t('点击游戏卡片上的星标，把喜欢的游戏放在一起')
                    : collection === 'rewards'
                      ? t('免费奖励每天按服务器时间 0 点刷新')
                      : t('换个关键词或清除筛选再试试')}
                </p>
                <Button
                  onClick={() => {
                    setQuery('');
                    setKindFilter('all');
                    setCollection('all');
                  }}
                >
                  {t('查看全部游戏')}
                </Button>
              </div>
            )}
            {visibleSections.map(({ section, games: sectionGames }) => {
              const bannerUrl = SECTION_BANNERS[section.key];
              return (
                <section
                  id={`games-section-${section.key}`}
                  className='games-play-section'
                  key={section.key}
                >
                  <div
                    className={`games-play-section-banner ${bannerUrl ? 'has-art' : ''} is-sec-${section.key}`}
                    style={
                      bannerUrl
                        ? { '--section-art': `url(${bannerUrl})` }
                        : undefined
                    }
                  >
                    <div className='games-play-section-head'>
                      <h3>{sectionMap[section.key].name}</h3>
                      <Text
                        type='tertiary'
                        className='na-tabular-nums games-section-pill-count'
                      >
                        {sectionGames.length}
                      </Text>
                    </div>
                    <p className='games-play-section-desc'>
                      {sectionMap[section.key].description}
                    </p>
                  </div>
                  <div className='games-list'>
                    {sectionGames.map((game) => {
                      const meta = gameMetaMap[game.key];
                      const Icon = GAME_ICONS[game.key] || Gamepad2;
                      const { reward } = game;
                      return (
                        <article className='games-card-shell' key={game.key}>
                          <button
                            type='button'
                            className='games-list-card'
                            onClick={() => onNavigateGame(game.key)}
                          >
                            <span
                              className={`games-list-cover cover-${game.key}`}
                            >
                              <Icon size={32} />
                            </span>
                            <span className='games-list-body'>
                              <span className='games-list-head'>
                                <span className='games-list-title'>
                                  {meta.name}
                                </span>
                                {meta.isNew && (
                                  <span className='games-new-badge'>
                                    {t('新')}
                                  </span>
                                )}
                                {reward?.left > 0 && (
                                  <span className='games-reward-badge'>
                                    {t('可领 {{count}}', {
                                      count: reward.left,
                                    })}
                                  </span>
                                )}
                                {reward?.pending > 0 && (
                                  <span className='games-reward-badge'>
                                    {reward.secondsLeft > 0
                                      ? t('继续补时')
                                      : t('继续游戏')}
                                  </span>
                                )}
                                {reward && !reward.available && (
                                  <span className='games-reward-badge is-done'>
                                    {reward.capped
                                      ? t('合计已达上限')
                                      : t('已领满')}
                                  </span>
                                )}
                                <span
                                  className={`games-kind-tag kind-${game.kind}`}
                                >
                                  {kindMap[game.kind]?.name}
                                </span>
                              </span>
                              <span className='games-list-desc'>
                                {meta.description}
                              </span>
                              <span className='games-list-meta'>
                                {gameProgress(game, t, symbol).map((line) => (
                                  <span key={line}>{line}</span>
                                ))}
                              </span>
                            </span>
                          </button>
                          <button
                            type='button'
                            className={`games-favorite ${favorites.includes(game.key) ? 'is-active' : ''}`}
                            aria-pressed={favorites.includes(game.key)}
                            aria-label={
                              favorites.includes(game.key)
                                ? t('取消收藏 {{name}}', {
                                    name: meta.name,
                                  })
                                : t('收藏 {{name}}', { name: meta.name })
                            }
                            onClick={() => toggleFavorite(game.key)}
                          >
                            <Star
                              size={17}
                              fill={
                                favorites.includes(game.key)
                                  ? 'currentColor'
                                  : 'none'
                              }
                            />
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </>
        ) : (
          <Empty
            image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
            darkModeImage={
              <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
            }
            title={t('游戏即将上线')}
            description={t('上线后可以在这里玩游戏赚取游戏币，敬请期待')}
          />
        )}
      </div>
    </section>
  );
};

export default GameHubCatalog;
