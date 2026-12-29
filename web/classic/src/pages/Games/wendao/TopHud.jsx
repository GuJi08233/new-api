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

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BookMarked,
  BookOpen,
  Coins,
  Flag,
  Gem,
  HelpCircle,
  Leaf,
  ScrollText,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatCoins } from '../common/api';
import { SoundToggle } from '../common/effects';
import { formatAmount } from '../sect/format';
import { getRealmNames } from '../sect/text';
import Portrait from './art/Portrait';
import { URGENT_KEYS } from './Agenda';
import { getHeroTitle } from './journey/text';
import { useWendaoState, useWendaoNow } from './store';
import WeeklyDigestModal from './WeeklyDigestModal';
import CodexHubModal from './CodexHubModal';
import { DailyPlannerCard } from './DailyPlannerModal';
import DailyGamesHubPanel from './DailyGamesHubPanel';

const SOUND_TOOLTIP_POSITION = 'bottomRight';

const ExpProgress = ({ heroState, breakReady }) => {
  const hero = heroState?.hero || null;
  const expPct = useWendaoNow((now) => {
    const syncedAt = Number.isFinite(
      Number(hero?.now || heroState?.syncedAt || now),
    )
      ? Number(hero?.now || heroState?.syncedAt || now)
      : 0;
    const safeNow = Number.isFinite(Number(now)) ? Number(now) : 0;
    const elapsed = hero && !hero.travel ? Math.max(0, safeNow - syncedAt) : 0;
    const heroExp = Number.isFinite(Number(hero?.exp)) ? Number(hero.exp) : 0;
    const heroRate = Number.isFinite(Number(hero?.rate))
      ? Number(hero.rate)
      : 0;
    const heroNeed = Number.isFinite(Number(hero?.need))
      ? Number(hero.need)
      : 0;
    const exp = hero
      ? hero.bottleneck
        ? heroNeed
        : Math.min(heroExp + (heroRate * elapsed) / 3600, heroNeed)
      : 0;
    const rawPct = hero
      ? hero.bottleneck
        ? 100
        : heroNeed > 0
          ? (exp / heroNeed) * 100
          : 0
      : 0;
    return Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
  });
  return (
    <span className='wd-hud-exp-track' aria-hidden>
      <span
        className={`wd-hud-exp-fill${breakReady ? ' is-break-ready' : ''}`}
        style={{ width: `${expPct}%` }}
      />
    </span>
  );
};

// 只把 HUD 展示所需的数据交给视图，抽屉栈等 Store 变化无需重建快捷键。
const TopHud = (props) => {
  const {
    heroState,
    sectState,
    balance,
    agenda,
    openSheet,
    hasActiveRules,
    exitToGames,
  } = useWendaoState();
  return (
    <HudContent
      {...props}
      heroState={heroState}
      stone={heroState?.res?.stone ?? sectState?.sect?.res?.stone ?? 0}
      balance={balance}
      todos={agenda?.todos}
      openSheet={openSheet}
      hasActiveRules={hasActiveRules}
      exitToGames={exitToGames}
    />
  );
};

const HudContent = React.memo(function HudContent({
  minimal = false,
  motionLite,
  reducedMotion,
  onToggleMotion,
  heroState,
  stone,
  balance,
  todos,
  openSheet,
  hasActiveRules,
  exitToGames,
}) {
  const { t } = useTranslation();
  const [digestOpen, setDigestOpen] = useState(false);
  const [codexHubOpen, setCodexHubOpen] = useState(false);
  const realms = useMemo(() => getRealmNames(t), [t]);
  const hero = heroState?.hero || null;

  const breakReady = Boolean(
    hero?.bottleneck &&
    hero?.break_key &&
    (hero?.keys?.[hero.break_key] || 0) > 0,
  );

  const urgentCount = useMemo(
    () => todos?.filter((todo) => URGENT_KEYS.has(todo.key)).length ?? 0,
    [todos],
  );
  const badgeCount = urgentCount || todos?.length || 0;
  const codexUnclaimed = hero?.achieves?.unclaimed || 0;
  const roadClaimable = hero?.road?.claimable || 0;
  const heroTitle = useMemo(() => getHeroTitle(t, hero), [t, hero]);

  return (
    <>
      <header className='wd-top-hud' data-testid='wendao-top-hud'>
        <div className='wd-hud-left'>
          <button
            type='button'
            className='wd-hud-icon-btn wd-hud-exit'
            data-testid='wendao-exit-btn'
            aria-label={t('返回游戏中心')}
            onClick={exitToGames}
          >
            <ArrowLeft size={16} aria-hidden />
            <span className='wd-hud-btn-label'>{t('返回')}</span>
          </button>

          {minimal ? (
            <span className='wd-hud-brand'>{t('问道')}</span>
          ) : (
            <>
              <span className='wd-hud-brand wd-hud-brand-desktop'>
                {t('问道')}
              </span>
              <button
                type='button'
                className='wd-hud-hero'
                data-testid='wendao-hud-hero'
                aria-label={t('角色')}
                onClick={() => openSheet('hero')}
              >
                <span
                  className={`wd-hud-avatar${breakReady ? ' is-break-ready' : ''}`}
                  title={breakReady ? t('机缘在手，可以突破了') : undefined}
                >
                  <Portrait
                    who={hero ? `hero_${hero.class}` : 'hero_warrior'}
                  />
                </span>
                <span className='wd-hud-hero-meta'>
                  <span className='wd-hud-realm-row'>
                    <span className='wd-hud-realm'>
                      {hero
                        ? t('{{realm}} {{layer}} 层', {
                            realm: realms[hero.realm ?? 0] || '',
                            layer: hero.layer || 1,
                          })
                        : t('踏入仙途')}
                    </span>
                    {heroTitle && (
                      <span
                        className='wd-hud-title-seal'
                        data-testid='wendao-hud-title'
                        title={heroTitle}
                      >
                        {heroTitle}
                      </span>
                    )}
                  </span>
                  <ExpProgress heroState={heroState} breakReady={breakReady} />
                </span>
              </button>
              <DailyPlannerCard compact />
              <DailyGamesHubPanel />
            </>
          )}
        </div>

        <div className='wd-hud-right'>
          {!minimal && (
            <>
              <button
                type='button'
                className='wd-hud-resources na-tabular-nums'
                data-testid='wendao-hud-resources'
                aria-label={t('储物袋')}
                onClick={() => openSheet('bag')}
              >
                <span className='wd-hud-res-row'>
                  <Gem size={10} aria-hidden />
                  <span>{formatAmount(stone)}</span>
                </span>
                <span className='wd-hud-res-row is-coin'>
                  <Coins size={10} aria-hidden />
                  <span>{formatCoins(balance)}</span>
                </span>
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn'
                data-testid='wendao-hud-agenda'
                aria-label={t('待办')}
                onClick={() => openSheet('agenda')}
              >
                <Bell size={15} aria-hidden />
                <span className='wd-hud-btn-label'>{t('待办')}</span>
                {badgeCount > 0 && (
                  <span
                    className={`wd-hud-badge na-tabular-nums${urgentCount > 0 ? ' is-urgent' : ''}`}
                    aria-label={t('{{n}} 件待办', { n: badgeCount })}
                  >
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn'
                data-testid='wendao-hud-road'
                aria-label={t('问道路引')}
                onClick={() => openSheet('road')}
              >
                <Flag size={15} aria-hidden />
                <span className='wd-hud-btn-label'>{t('路引')}</span>
                {roadClaimable > 0 && (
                  <span
                    className='wd-hud-badge is-urgent na-tabular-nums'
                    data-testid='wendao-hud-road-badge'
                    aria-label={t('{{n}} 档路引可领', { n: roadClaimable })}
                  >
                    {roadClaimable > 99 ? '99+' : roadClaimable}
                  </span>
                )}
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn'
                data-testid='wendao-hud-codex'
                aria-label={t('仙途图鉴')}
                onClick={() => openSheet('codex')}
              >
                <BookMarked size={15} aria-hidden />
                <span className='wd-hud-btn-label'>{t('图鉴')}</span>
                {codexUnclaimed > 0 && (
                  <span
                    className='wd-hud-badge is-urgent na-tabular-nums'
                    data-testid='wendao-hud-codex-badge'
                    aria-label={t('{{n}} 项图鉴可领', { n: codexUnclaimed })}
                  >
                    {codexUnclaimed > 99 ? '99+' : codexUnclaimed}
                  </span>
                )}
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn wd-hud-codex-hub'
                data-testid='wendao-hud-codex-hub'
                aria-label={t('wendao.codexHub.entry')}
                onClick={() => setCodexHubOpen(true)}
              >
                <BookOpen size={15} aria-hidden />
                <span className='wd-hud-btn-label'>
                  {t('wendao.codexHub.entry')}
                </span>
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn'
                data-testid='wendao-hud-digest'
                aria-label={t('wendao.digest.entry')}
                onClick={() => setDigestOpen(true)}
              >
                <ScrollText size={15} aria-hidden />
                <span className='wd-hud-btn-label'>
                  {t('wendao.digest.entry')}
                </span>
              </button>

              <button
                type='button'
                className='wd-hud-icon-btn'
                data-testid='wendao-hud-rankings'
                aria-label={t('风云榜')}
                onClick={() => openSheet('rankings')}
              >
                <Trophy size={15} aria-hidden />
                <span className='wd-hud-btn-label'>{t('风云榜')}</span>
              </button>

              {hasActiveRules && (
                <button
                  type='button'
                  className='wd-hud-icon-btn'
                  data-testid='wendao-hud-rules'
                  aria-label={t('玩法说明')}
                  onClick={() => openSheet('rules')}
                >
                  <HelpCircle size={15} aria-hidden />
                  <span className='wd-hud-btn-label'>{t('玩法说明')}</span>
                </button>
              )}
            </>
          )}

          <button
            type='button'
            className='wd-hud-icon-btn wd-hud-motion'
            data-testid='wendao-motion-toggle'
            aria-label={
              reducedMotion
                ? t('wendao.motion.system')
                : t('wendao.motion.lite')
            }
            aria-pressed={motionLite}
            title={
              reducedMotion
                ? t('wendao.motion.system')
                : motionLite
                  ? t('wendao.motion.standard')
                  : t('wendao.motion.lite')
            }
            disabled={reducedMotion}
            onClick={onToggleMotion}
          >
            <Leaf size={15} aria-hidden />
          </button>

          <span className='wd-hud-sound'>
            <SoundToggle tooltipPosition={SOUND_TOOLTIP_POSITION} />
          </span>
        </div>
      </header>
      <WeeklyDigestModal
        open={digestOpen}
        onClose={() => setDigestOpen(false)}
      />
      <CodexHubModal
        open={codexHubOpen}
        onClose={() => setCodexHubOpen(false)}
      />
    </>
  );
});

export default TopHud;
