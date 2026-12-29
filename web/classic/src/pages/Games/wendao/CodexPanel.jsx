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

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookMarked,
  Check,
  ChevronRight,
  Crown,
  Gift,
  Lock,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gamePostOnce } from '../common/api';
import { playSound } from '../common/sound';
import { formatAmount } from '../sect/format';
import { getPillText, getRareText, getResourceNames } from '../sect/text';
import {
  CODEX_CATEGORIES,
  getCodexCategoryNames,
  getCodexText,
  getCodexTitleDescriptions,
  getTitleNames,
} from './journey/text';
import CodexOverviewAdvisorPanel from './CodexOverviewAdvisorPanel';
import { readCodexItems, readCodexOverview } from './codex_overview_advisor';
import DaoTitlePanel, { isDaoTitle } from './DaoTitlePanel';
import { readDaoTitleSlot } from './dao_title_advisor';
import { useWendao } from './store';

export { CODEX_CATEGORIES, getCodexCategoryNames, getCodexText };

const formatRewardChips = (item, t, resNames, pillText, rareNames) => {
  const chips = [];
  const reward = item.reward || {};
  for (const key of ['stone', 'herb', 'ore', 'rep']) {
    if (reward[key] > 0) {
      chips.push(`${resNames[key] || key} +${formatAmount(reward[key])}`);
    }
  }
  if (item.essence > 0) {
    chips.push(t('器魂 +{{n}}', { n: formatAmount(item.essence) }));
  }
  for (const [pill, count] of Object.entries(item.pills || {})) {
    if (count > 0) {
      chips.push(`${pillText[pill]?.name || pill} ×${count}`);
    }
  }
  for (const [rare, count] of Object.entries(item.rare || {})) {
    if (count > 0) {
      chips.push(`${rareNames[rare] || rare} ×${count}`);
    }
  }
  return chips;
};

// 仙途图鉴与称号面板：跨板块里程碑、分类筛选、一键领奖与称号佩戴。
const EMPTY_ITEMS = [];
const JourneyMemoirModal = React.lazy(() => import('./JourneyMemoirModal'));

const CodexPanel = () => {
  const { t } = useTranslation();
  const {
    heroState,
    patchState,
    syncTravelHero,
    refreshAgenda,
    notify,
    triggerCelebrate,
  } = useWendao();

  const [memoirOpen, setMemoirOpen] = useState(false);
  const closeMemoir = useCallback(() => setMemoirOpen(false), []);
  const [category, setCategory] = useState('all');
  const [busyId, setBusyId] = useState('');
  const [titleBusy, setTitleBusy] = useState(false);
  const busyRef = useRef(false);

  const { hero, seals, worn, codexTitle } = useMemo(
    () => readDaoTitleSlot(heroState),
    [heroState],
  );
  const activeTitle = worn ?? codexTitle ?? '';

  const categoryNames = useMemo(() => getCodexCategoryNames(t), [t]);
  const codexText = useMemo(() => getCodexText(t), [t]);
  const titleNames = useMemo(
    () => Object.assign(Object.create(null), getTitleNames(t)),
    [t],
  );
  const titleDescriptions = useMemo(
    () => Object.assign(Object.create(null), getCodexTitleDescriptions(t)),
    [t],
  );
  const resNames = useMemo(() => getResourceNames(t), [t]);
  const pillText = useMemo(() => getPillText(t), [t]);
  const rareNames = useMemo(() => getRareText(t), [t]);

  const {
    source,
    total: reportedTotal,
    doneCount,
    claimedCount,
    unclaimedCount,
    unlockedTitles,
  } = useMemo(() => readCodexOverview(hero, false), [hero]);
  const snapshot = useMemo(() => readCodexItems(source), [source]);
  const items = snapshot?.items ?? EMPTY_ITEMS;
  const total =
    Number.isSafeInteger(reportedTotal) && reportedTotal >= 0
      ? reportedTotal
      : items.length || Object.keys(codexText).length;
  const pct =
    total > 0 ? Math.min(100, Math.round((doneCount / total) * 100)) : 0;

  const unclaimedByCat = useMemo(() => {
    const map = Object.create(null);
    map.all = 0;
    for (const item of items) {
      if (item.done && !item.claimed) {
        map.all += 1;
        map[item.category] = (map[item.category] || 0) + 1;
      }
    }
    return map;
  }, [items]);

  const visibleItems = useMemo(() => {
    const filtered =
      category === 'all'
        ? items.slice()
        : items.filter((item) => item.category === category);
    // 可领取排最前，未完成次之，已领取排在最后。
    const rank = (it) => (it.done && !it.claimed ? 0 : !it.done ? 1 : 2);
    return filtered.sort((a, b) => rank(a) - rank(b));
  }, [items, category]);

  const claimAchieve = useCallback(
    async (id) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(id);
      try {
        const res = await gamePostOnce(
          '/api/game/wendao/hero/action',
          { action: 'claim_achieve', item: id },
          t,
        );
        if (!res.data) {
          playSound('error');
          if (res.network) await syncTravelHero?.();
          if (res.error) notify?.(res.error, 'error');
          return;
        }
        patchState?.(res.data);
        refreshAgenda?.();
        playSound('win');
        const label = codexText[id]?.name || id;
        notify?.(
          t('已领取仙途图鉴「{{name}}」奖励', { name: label }),
          'success',
        );
        if (items.find((it) => it.id === id)?.title) {
          triggerCelebrate?.(1);
        }
      } finally {
        busyRef.current = false;
        setBusyId('');
      }
    },
    [
      codexText,
      items,
      notify,
      patchState,
      refreshAgenda,
      syncTravelHero,
      t,
      triggerCelebrate,
    ],
  );

  const selectTitle = useCallback(
    async (titleId) => {
      if (busyRef.current) return;
      if (titleId === activeTitle) return;
      busyRef.current = true;
      setTitleBusy(true);
      try {
        const res = await gamePostOnce(
          '/api/game/wendao/hero/action',
          isDaoTitle(titleId || activeTitle)
            ? { action: 'equip_title', title: titleId }
            : { action: 'set_title', item: titleId },
          t,
        );
        if (!res.data) {
          playSound('error');
          if (res.network) await syncTravelHero?.();
          if (res.error) notify?.(res.error, 'error');
          return;
        }
        patchState?.(res.data);
        // 重发命中收据时，其他页面可能已换戴。同步当前状态，跳过过期操作的提示。
        if (res.data.replayed && (res.data.hero?.title ?? '') !== titleId) {
          return;
        }
        playSound('sparkle');
        notify?.(
          titleId
            ? t('已佩戴称号「{{title}}」', {
                title: titleNames[titleId] || titleId,
              })
            : t('已卸下佩戴称号'),
          'success',
        );
      } finally {
        busyRef.current = false;
        setTitleBusy(false);
      }
    },
    [activeTitle, notify, patchState, syncTravelHero, t, titleNames],
  );

  if (!heroState?.loaded && !heroState?.error) {
    return (
      <div className='wd-quick-empty'>
        <span role='status'>{t('加载中')}</span>
      </div>
    );
  }

  if (!hero) {
    return (
      <div className='wd-quick-empty'>
        <p>{t('选定道途踏入仙途后，即可开启仙途图鉴与称号')}</p>
      </div>
    );
  }

  return (
    <div className='wd-codex' data-testid='wendao-codex-panel'>
      <div className='wd-codex-summary'>
        <div className='wd-codex-summary-top'>
          <div className='wd-codex-title-block'>
            <span className='wd-codex-seal-icon' aria-hidden>
              <BookMarked size={18} />
            </span>
            <div>
              <strong className='wd-codex-heading'>{t('仙途图鉴')}</strong>
              <p className='wd-codex-sub na-tabular-nums'>
                {t('已达成 {{done}} / {{total}} · 已领 {{claimed}}', {
                  done: doneCount,
                  total,
                  claimed: claimedCount,
                })}
              </p>
            </div>
          </div>
          {unclaimedCount > 0 && (
            <span
              className='wd-codex-unclaimed-pill na-tabular-nums'
              data-testid='codex-unclaimed-count'
            >
              <Gift size={12} aria-hidden />
              <span>{t('{{n}} 项可领', { n: unclaimedCount })}</span>
            </span>
          )}
        </div>

        <div className='wd-codex-progress-track' aria-hidden>
          <span
            className='wd-codex-progress-fill'
            style={{ width: `${pct}%` }}
          />
        </div>
        <button
          type='button'
          className='wd-path-secondary justify-between'
          aria-haspopup='dialog'
          data-testid='journey-memoir-open'
          onClick={() => setMemoirOpen(true)}
        >
          <ScrollText size={16} aria-hidden />
          <span>{t('wendao.memoir.heading')}</span>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>

      <CodexOverviewAdvisorPanel snapshot={snapshot} total={reportedTotal} />

      {memoirOpen && (
        <React.Suspense fallback={<span role='status'>{t('加载中')}</span>}>
          <JourneyMemoirModal open onClose={closeMemoir} />
        </React.Suspense>
      )}

      <DaoTitlePanel
        titles={seals}
        activeTitle={activeTitle}
        busy={titleBusy || Boolean(busyId)}
        onEquip={selectTitle}
      />

      <section className='wd-codex-titles' data-testid='codex-title-wardrobe'>
        <div className='wd-codex-section-head'>
          <span className='wd-codex-section-title'>
            <Crown size={14} aria-hidden />
            <span>{t('佩戴称号')}</span>
          </span>
          <span
            className='wd-codex-active-title'
            data-testid='codex-active-title'
          >
            {activeTitle
              ? titleNames[activeTitle] || activeTitle
              : t('未佩戴（沿用默认）')}
          </span>
        </div>

        {titleDescriptions[activeTitle] && (
          <p className='wd-codex-hint'>{titleDescriptions[activeTitle]}</p>
        )}
        {unlockedTitles.length > 0 ? (
          <div className='wd-codex-title-list'>
            <button
              type='button'
              className={`wd-codex-title-chip${activeTitle === '' ? ' is-active' : ''}`}
              disabled={titleBusy || Boolean(busyId)}
              data-testid='codex-title-clear'
              onClick={() => selectTitle('')}
            >
              {t('默认')}
            </button>
            {unlockedTitles.map((tid) => (
              <button
                key={tid}
                type='button'
                className={`wd-codex-title-chip${activeTitle === tid ? ' is-active' : ''}`}
                disabled={titleBusy || Boolean(busyId)}
                data-testid={`codex-title-${tid}`}
                title={titleDescriptions[tid]}
                onClick={() => selectTitle(tid)}
              >
                <Award size={11} aria-hidden />
                <span>{titleNames[tid] || tid}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className='wd-codex-hint'>
            {t(
              '领取带有称号印记的图鉴里程碑后，即可在此佩戴并展示于顶栏与角色印记。',
            )}
          </p>
        )}
      </section>

      <div className='wd-codex-tabs' role='tablist' aria-label={t('图鉴分类')}>
        {CODEX_CATEGORIES.map((cat) => {
          const count = unclaimedByCat[cat] || 0;
          return (
            <button
              key={cat}
              type='button'
              role='tab'
              aria-selected={category === cat}
              data-testid={`codex-tab-${cat}`}
              className={`wd-codex-tab${category === cat ? ' is-active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              <span>{categoryNames[cat]}</span>
              {count > 0 && (
                <span className='wd-codex-tab-dot na-tabular-nums'>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <ul className='wd-codex-list' data-testid='codex-milestone-list'>
        {visibleItems.map((item) => {
          const meta = codexText[item.id] || { name: item.id, desc: '' };
          const rewards = formatRewardChips(
            item,
            t,
            resNames,
            pillText,
            rareNames,
          );
          const state = item.claimed
            ? 'claimed'
            : item.done
              ? 'claimable'
              : 'locked';
          const progress = Math.min(item.progress || 0, item.target || 1);
          const target = Math.max(item.target || 1, 1);

          return (
            <li
              key={item.id}
              className={`wd-codex-card is-${state}`}
              data-testid={`codex-item-${item.id}`}
            >
              <div className='wd-codex-card-main'>
                <span className='wd-codex-card-icon' aria-hidden>
                  {state === 'claimed' ? (
                    <Check size={14} />
                  ) : state === 'claimable' ? (
                    <Sparkles size={14} />
                  ) : (
                    <Lock size={13} />
                  )}
                </span>
                <div className='wd-codex-card-body'>
                  <div className='wd-codex-card-head'>
                    <strong>{meta.name}</strong>
                    <span className='wd-codex-cat-tag'>
                      {categoryNames[item.category] || item.category}
                    </span>
                    {item.title && (
                      <span className='wd-codex-title-badge'>
                        {t('称号 · {{title}}', {
                          title: titleNames[item.title] || item.title,
                        })}
                      </span>
                    )}
                  </div>
                  <p className='wd-codex-card-desc'>{meta.desc}</p>
                  <div className='wd-codex-card-foot'>
                    <div className='wd-codex-rewards'>
                      {rewards.map((chip, idx) => (
                        <span
                          key={idx}
                          className='wd-codex-reward-chip na-tabular-nums'
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                    {target > 1 && (
                      <span className='wd-codex-step-num na-tabular-nums'>
                        {progress}/{target}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className='wd-codex-card-action'>
                {state === 'claimable' ? (
                  <button
                    className='wd-codex-claim'
                    type='button'
                    aria-busy={busyId === item.id}
                    disabled={titleBusy || Boolean(busyId)}
                    data-testid={`codex-claim-${item.id}`}
                    onClick={() => claimAchieve(item.id)}
                  >
                    {busyId === item.id ? t('加载中') : t('领取')}
                  </button>
                ) : state === 'claimed' ? (
                  <span className='wd-codex-done-label'>{t('已领')}</span>
                ) : (
                  <span className='wd-codex-lock-label na-tabular-nums'>
                    {progress}/{target}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default React.memo(CodexPanel);
