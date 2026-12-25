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

import React, { useEffect, useMemo, useState } from 'react';
import { Button, Modal, Progress } from '@douyinfe/semi-ui';
import {
  Award,
  CheckCircle2,
  Flame,
  Gamepad2,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GAME_ICONS } from './registry';
import { HUB_ART } from './common/gameArt';
import {
  getAchievementCatalog,
  getGameDay,
  pickDailyChallenges,
  syncDailyChallengeTargets,
  useGameAchievements,
} from './common/gameAchievements';

const GameHubAchievements = ({ games, gameMetaMap, onNavigateGame }) => {
  const { t } = useTranslation();
  const { progress, userId, storageError } = useGameAchievements();
  const [modalOpen, setModalOpen] = useState(false);

  const enabledKeys = useMemo(
    () => (games || []).filter((g) => g.enabled).map((g) => g.key),
    [games],
  );
  const enabledSignature = enabledKeys.join(',');
  const { day: today } = getGameDay();

  const dailyTargets = useMemo(
    () => pickDailyChallenges(enabledKeys, today),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabledSignature, today],
  );

  useEffect(() => {
    if (enabledKeys.length > 0) {
      syncDailyChallengeTargets(enabledKeys, userId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledSignature, userId, today]);

  const catalog = useMemo(() => getAchievementCatalog(t), [t]);
  const unlockedCount = useMemo(
    () =>
      catalog.filter((item) => Boolean(progress.unlocked?.[item.id])).length,
    [catalog, progress.unlocked],
  );

  const todayPlayed = useMemo(
    () =>
      progress.todayDate === today
        ? new Set(progress.todayPlayed || [])
        : new Set(),
    [progress.todayDate, progress.todayPlayed, today],
  );
  const completedDaily = dailyTargets.filter((k) => todayPlayed.has(k)).length;
  const allDailyDone =
    dailyTargets.length > 0 && completedDaily >= dailyTargets.length;

  if (enabledKeys.length === 0) return null;

  return (
    <>
      {storageError && (
        <p role='status' className='games-trophy-summary-note'>
          {t('本设备无法保存成就与每日挑战进度。')}
        </p>
      )}
      <section
        className='games-hub-daily-bar'
        aria-label={t('今日推荐挑战与成就')}
      >
        <div className='games-hub-daily-left'>
          <button
            type='button'
            className='games-hub-trophy-btn'
            onClick={() => setModalOpen(true)}
          >
            <img
              src={HUB_ART.trophyBadge}
              alt=''
              aria-hidden='true'
              className='games-hub-trophy-img'
            />
            <span className='games-hub-trophy-text'>
              <strong>
                {t('成就 {{done}} / {{total}}', {
                  done: unlockedCount,
                  total: catalog.length,
                })}
              </strong>
              <span className='games-hub-trophy-sub'>
                <Flame size={12} aria-hidden />
                {t('连续 {{days}} 天', { days: progress.streakDays || 0 })}
                {progress.bestWinStreak > 1 && (
                  <>
                    {' · '}
                    {t('最高 {{n}} 连胜', { n: progress.bestWinStreak })}
                  </>
                )}
              </span>
            </span>
          </button>
        </div>

        {dailyTargets.length > 0 && (
          <div className='games-hub-daily-right'>
            <div className='games-hub-daily-head'>
              <Sparkles size={14} aria-hidden />
              <span>{t('今日推荐挑战')}</span>
              <span
                className={`games-hub-daily-counter na-tabular-nums ${allDailyDone ? 'is-done' : ''}`}
              >
                {allDailyDone
                  ? t('今日全勤')
                  : `${completedDaily}/${dailyTargets.length}`}
              </span>
            </div>
            <div className='games-hub-daily-list'>
              {dailyTargets.map((key) => {
                const meta = gameMetaMap[key];
                if (!meta) return null;
                const Icon = GAME_ICONS[key] || Gamepad2;
                const done = todayPlayed.has(key);
                return (
                  <button
                    key={key}
                    type='button'
                    className={`games-daily-chip ${done ? 'is-done' : ''}`}
                    onClick={() => onNavigateGame(key)}
                  >
                    <span className={`games-daily-chip-icon cover-${key}`}>
                      <Icon size={15} />
                    </span>
                    <span className='games-daily-chip-name'>{meta.name}</span>
                    {done && (
                      <CheckCircle2
                        size={14}
                        className='games-daily-chip-check'
                        aria-hidden
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <Modal
        title={
          <span className='games-trophy-modal-title'>
            <Trophy size={18} />
            {t('游戏成就殿堂')}
          </span>
        }
        visible={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={
          <Button theme='solid' onClick={() => setModalOpen(false)}>
            {t('关闭')}
          </Button>
        }
        width={680}
        bodyStyle={{ maxHeight: '70vh', overflowY: 'auto' }}
      >
        <div className='games-trophy-summary'>
          <img
            src={HUB_ART.trophyBadge}
            alt=''
            aria-hidden='true'
            className='games-trophy-summary-img'
          />
          <div className='games-trophy-summary-info'>
            <div className='games-trophy-summary-stats'>
              <span>
                {t('已解锁成就')}
                <strong>
                  {unlockedCount} / {catalog.length}
                </strong>
              </span>
              <span>
                {t('连续打卡')}
                <strong>
                  {t('{{days}} 天', { days: progress.streakDays || 0 })}
                </strong>
              </span>
              <span>
                {t('已体验游戏')}
                <strong>{progress.playedGames?.length || 0}</strong>
              </span>
              <span>
                {t('最高连胜')}
                <strong>{progress.bestWinStreak || 0}</strong>
              </span>
            </div>
            <p className='games-trophy-summary-note'>
              {storageError
                ? t('本设备无法保存成就与每日挑战进度。')
                : t(
                    '成就与每日挑战进度保存在当前浏览器中，作为游玩乐趣记录，不影响奖励规则。',
                  )}
            </p>
          </div>
        </div>
        <div className='games-trophy-grid'>
          {catalog.map((item) => {
            const unlocked = Boolean(progress.unlocked?.[item.id]);
            const [cur, max] = item.progress(progress);
            const pct =
              max > 0 ? Math.min(100, Math.round((cur / max) * 100)) : 0;
            return (
              <div
                key={item.id}
                className={`games-trophy-card is-tier-${item.tier} ${unlocked ? 'is-unlocked' : 'is-locked'}`}
              >
                <div className='games-trophy-card-head'>
                  <span className='games-trophy-card-icon'>
                    <Award size={18} />
                  </span>
                  <div className='games-trophy-card-meta'>
                    <strong>{item.title}</strong>
                    <span>{item.description}</span>
                  </div>
                  {unlocked && (
                    <CheckCircle2
                      size={16}
                      className='games-trophy-card-done'
                      aria-hidden
                    />
                  )}
                </div>
                <div className='games-trophy-card-progress'>
                  <Progress
                    percent={pct}
                    size='small'
                    stroke={
                      unlocked
                        ? 'var(--semi-color-success)'
                        : 'var(--semi-color-primary)'
                    }
                  />
                  <span className='na-tabular-nums'>
                    {cur}/{max}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </>
  );
};

export default GameHubAchievements;
