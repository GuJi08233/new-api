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
import { Check, Crown, Flag, Gift, Lock, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gamePostOnce } from '../common/api';
import { playSound } from '../common/sound';
import { formatAmount } from '../sect/format';
import { getPillText, getRareText, getResourceNames } from '../sect/text';
import { getEquipQualityText, getEquipSlotText } from './cave/text';
import { useWendaoConfirm } from './confirm';
import RoadAdvisorPanel from './RoadAdvisorPanel';
import {
  DEFAULT_ROAD_MAX_POINTS,
  roadAdvisorView,
  roadPanelSnapshot,
} from './road_advisor';
import { useWendao } from './store';

const formatTierRewards = (
  tier,
  t,
  resNames,
  pillText,
  rareNames,
  overflowLabel,
) => {
  const chips = [];
  const reward = tier.reward || {};
  for (const key of ['stone', 'herb', 'ore', 'rep']) {
    if (reward[key] > 0) {
      chips.push({
        label: `${resNames[key] || key} +${formatAmount(reward[key])}`,
      });
    }
  }
  if (tier.essence > 0) {
    chips.push({
      label: t('器魂 +{{n}}', { n: formatAmount(tier.essence) }),
    });
  }
  for (const [pill, count] of Object.entries(tier.pills || {})) {
    if (count > 0) {
      chips.push({
        label: `${pillText[pill]?.name || pill} ×${count}`,
      });
    }
  }
  for (const [rare, count] of Object.entries(tier.rare || {})) {
    if (count > 0) {
      chips.push({
        label: `${rareNames[rare] || rare} ×${count}`,
      });
    }
  }
  if (tier.gear_drop) {
    chips.push({
      label:
        overflowLabel && !tier.claimed
          ? `${t('灵宝')}/${t('仙器')} · ${overflowLabel}`
          : t('必得灵宝/仙器法器'),
      featured: true,
    });
  }
  return chips;
};

// 问道路引：10 档 100% 免费月度修仙通行证，自动累计道行点并支持单档领取与一键领取全部已达档位。
const RoadPanel = () => {
  const { t } = useTranslation();
  const {
    heroState,
    info,
    patchState,
    syncTravelHero,
    refreshAgenda,
    notify,
    triggerCelebrate,
  } = useWendao();

  const confirm = useWendaoConfirm();
  const [busyKey, setBusyKey] = useState('');
  const busyRef = useRef(false);

  const hero = heroState?.hero || null;
  const {
    road,
    rules: roadRules,
    journey,
    invalid,
  } = useMemo(() => roadAdvisorView({ info, hero }), [info, hero]);
  const bagFull =
    (hero?.gear_bag?.length || 0) >= (journey?.equip?.max_bag || 40);
  const snapshot = useMemo(
    () => roadPanelSnapshot(road, roadRules),
    [road, roadRules],
  );

  const resNames = useMemo(() => getResourceNames(t), [t]);
  const pillText = useMemo(() => getPillText(t), [t]);
  const rareNames = useMemo(() => getRareText(t), [t]);

  const points = snapshot.points ?? 0;
  const maxPoints = snapshot.max_points ?? DEFAULT_ROAD_MAX_POINTS;
  const { tier: tierReached, claimable, month, tiers } = snapshot;

  const overflowLabel = snapshot.gear_ids_exhausted
    ? t('熔炼')
    : bagFull
      ? t('行囊已满')
      : '';
  const needsOverflowConfirmation =
    (bagFull || snapshot.gear_ids_exhausted) &&
    tiers.some((tier) => tier.tier === 9 && tier.unlocked && !tier.claimed);

  const pct =
    maxPoints > 0 ? Math.min(100, Math.round((points / maxPoints) * 100)) : 0;

  const sources = useMemo(() => {
    const src = snapshot.sources;
    return [
      { label: t('历练/爬塔胜'), pts: src.battle || 30 },
      { label: t('每日奇遇'), pts: src.tide || 40 },
      { label: t('炼器/经脉'), pts: src.craft || 20 },
      { label: t('聚宝盆'), pts: src.basin || 15 },
      { label: t('远征/日常'), pts: src.activity || 25 },
    ];
  }, [snapshot.sources, t]);

  const claimRoad = useCallback(
    async (index) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const payload = { action: 'claim_road', index, expected_month: month };
        if (needsOverflowConfirmation && (index === -1 || index === 9)) {
          const accepted = await confirm({
            title: overflowLabel,
            content: snapshot.gear_ids_exhausted
              ? `${t('灵宝')}/${t('仙器')} → ${t('器魂')} · ${t('此修改将不可逆')}`
              : t('wendao.roadGuard.overflowPrompt'),
            okText: t('熔炼'),
            okType: 'danger',
          });
          if (!accepted) return;
          payload.confirm_overflow = true;
        }
        setBusyKey(index === -1 ? 'all' : String(index));
        const res = await gamePostOnce(
          '/api/game/wendao/hero/action',
          payload,
          t,
        );
        if (!res.data) {
          playSound('error');
          await syncTravelHero?.();
          if (res.error) notify?.(res.error, 'error');
          return;
        }
        patchState?.(res.data);
        refreshAgenda?.();
        const events = res.data.events || [];
        const claim = events.find((ev) => ev.k === 'road_claim');
        if (res.data.replayed || !claim?.n) {
          notify?.(t('wendao.roadGuard.synced'), 'info');
          return;
        }
        playSound('win');
        const summary = [
          index === -1
            ? t('已一键领取 {{n}} 档问道路引奖励', { n: claim.n })
            : t('已领取问道路引第 {{n}} 档奖励', { n: index + 1 }),
        ];
        const gear = events.find(
          (ev) => ev.k === 'hero_gear_drop' || ev.k === 'hero_gear_overflow',
        );
        if (gear) {
          const quality = getEquipQualityText(t)[gear.v];
          const slot = getEquipSlotText(t)[gear.s]?.name;
          const name = [quality, slot].filter(Boolean).join(' ');
          summary.push(
            gear.k === 'hero_gear_overflow'
              ? `${name} → ${t('器魂 +{{n}}', { n: gear.n })}`
              : name,
          );
        }
        notify?.(summary.join(' · '), 'success');
        if (index === -1 || index === 9) {
          triggerCelebrate?.(1);
        }
      } finally {
        busyRef.current = false;
        setBusyKey('');
      }
    },
    [
      confirm,
      month,
      needsOverflowConfirmation,
      overflowLabel,
      snapshot.gear_ids_exhausted,
      notify,
      patchState,
      refreshAgenda,
      syncTravelHero,
      t,
      triggerCelebrate,
    ],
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
        <p>{t('选定道途踏入仙途后，即可开启本月问道路引')}</p>
      </div>
    );
  }

  return (
    <div className='wd-road' data-testid='wendao-road-panel'>
      <div className='wd-road-summary'>
        <div className='wd-road-summary-top'>
          <div className='wd-road-title-block'>
            <span className='wd-road-seal-icon' aria-hidden>
              <Flag size={18} />
            </span>
            <div>
              <div className='wd-road-heading-row'>
                <strong className='wd-road-heading'>{t('问道路引')}</strong>
                <span className='wd-road-free-tag'>{t('免费通行证')}</span>
              </div>
              <p className='wd-road-sub na-tabular-nums'>
                {month
                  ? t(
                      '{{month}} · 已达 {{tier}}/10 档 · 道行 {{pts}}/{{max}}',
                      {
                        month,
                        tier: tierReached,
                        pts: points,
                        max: maxPoints,
                      },
                    )
                  : t('已达 {{tier}}/10 档 · 道行 {{pts}}/{{max}}', {
                      tier: tierReached,
                      pts: points,
                      max: maxPoints,
                    })}
              </p>
            </div>
          </div>

          {claimable > 0 && (
            <button
              type='button'
              className='wd-road-claim'
              aria-busy={busyKey === 'all'}
              disabled={Boolean(busyKey)}
              data-testid='road-claim-all'
              onClick={() => claimRoad(-1)}
            >
              <Gift size={13} aria-hidden />
              {busyKey === 'all'
                ? t('加载中')
                : t('一键领取 ({{n}})', { n: claimable })}
            </button>
          )}
        </div>

        <div
          className='wd-road-progress-track'
          role='progressbar'
          aria-valuenow={Math.min(points, maxPoints)}
          aria-valuemin={0}
          aria-valuemax={maxPoints}
          aria-label={t('问道路引进度')}
        >
          <span
            className='wd-road-progress-fill'
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className='wd-road-sources' aria-label={t('道行获取途径')}>
          {sources.map((src) => (
            <span
              key={src.label}
              className='wd-road-source-chip na-tabular-nums'
            >
              <span>{src.label}</span>
              <strong>+{src.pts}</strong>
            </span>
          ))}
        </div>
      </div>

      <RoadAdvisorPanel key={month} road={snapshot} invalid={invalid} />

      <ol className='wd-road-list' data-testid='road-tier-list'>
        {tiers.map((tier) => {
          const isGrand = tier.tier === 9 || Boolean(tier.gear_drop);
          const state = tier.claimed
            ? 'claimed'
            : tier.unlocked
              ? 'claimable'
              : 'locked';
          const rewards = formatTierRewards(
            tier,
            t,
            resNames,
            pillText,
            rareNames,
            overflowLabel,
          );
          const remain = Math.max(0, (tier.points || 0) - points);

          return (
            <li
              key={tier.tier}
              className={`wd-road-card is-${state}${isGrand ? ' is-grand' : ''}`}
              data-testid={`road-tier-${tier.tier}`}
            >
              <div className='wd-road-card-main'>
                <span className='wd-road-tier-badge na-tabular-nums'>
                  {state === 'claimed' ? (
                    <Check size={14} />
                  ) : isGrand ? (
                    <Crown size={14} />
                  ) : state === 'claimable' ? (
                    <Sparkles size={14} />
                  ) : (
                    <Lock size={13} />
                  )}
                </span>
                <div className='wd-road-card-body'>
                  <div className='wd-road-card-head'>
                    <strong>{t('第 {{n}} 档', { n: tier.tier + 1 })}</strong>
                    <span className='wd-road-pts-tag na-tabular-nums'>
                      {t('{{pts}} 道行', { pts: tier.points })}
                    </span>
                    {isGrand && (
                      <span className='wd-road-grand-tag'>{t('月度终赏')}</span>
                    )}
                  </div>
                  <div className='wd-road-rewards'>
                    {rewards.map((chip, idx) => (
                      <span
                        key={idx}
                        className={`wd-road-reward-chip na-tabular-nums${chip.featured ? ' is-featured' : ''}`}
                      >
                        {chip.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className='wd-road-card-action'>
                {state === 'claimable' ? (
                  <button
                    type='button'
                    className='wd-road-claim'
                    aria-busy={busyKey === String(tier.tier)}
                    disabled={Boolean(busyKey)}
                    data-testid={`road-claim-${tier.tier}`}
                    onClick={() => claimRoad(tier.tier)}
                  >
                    {busyKey === String(tier.tier) ? t('加载中') : t('领取')}
                  </button>
                ) : state === 'claimed' ? (
                  <span className='wd-road-done-label'>{t('已领')}</span>
                ) : (
                  <span className='wd-road-lock-label na-tabular-nums'>
                    {t('差 {{n}}', { n: remain })}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export default React.memo(RoadPanel);
