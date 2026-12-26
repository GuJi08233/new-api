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

import React, { memo, useMemo, useRef, useState } from 'react';
import { Droplets, Sparkles, Wind, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import { getEquipQualityText, getEquipSlotText } from './text';
import SpiritGraftCard from './SpiritGraftCard';
import SpiritTreeAdvisorPanel from './SpiritTreeAdvisorPanel';
import { spiritTreeState } from './spirit_tree_advisor';
import './spirit_tree.css';

const rareNames = { zhuguo: '朱果', lingzhi: '九叶灵芝', lotus: '七彩莲' };
const resources = { stone: '灵石', herb: '灵草', ore: '玄铁' };

// 树冠、虬枝和金实只绘制一次，摇动的是外层容器。
const treeArt = (
  <svg viewBox='0 0 160 128' aria-hidden='true' fill='none'>
    <circle cx='83' cy='58' r='52' fill='var(--wd-gold)' opacity='.14' />
    <circle cx='83' cy='58' r='47' stroke='var(--wd-gold)' opacity='.44' />
    <path
      d='M9 108Q28 100 40 105T94 104T151 109M27 116Q48 111 71 115T129 115'
      stroke='var(--wd-jade)'
      opacity='.38'
    />
    <path
      d='M35 108Q40 96 54 99L64 91L84 95L99 90L123 106Q91 116 35 108'
      fill='var(--wd-mtn-3)'
    />
    <path
      d='M38 105L52 94L66 99L92 94L103 88L119 103L100 98L84 105L61 101Z'
      fill='var(--wd-jade)'
    />
    <path
      d='M55 104Q81 93 70 80Q61 72 65 61Q42 62 27 47Q48 61 67 54Q79 48 77 28L89 20Q80 46 91 39L114 26Q98 42 84 50Q69 59 77 68Q93 60 103 62Q122 64 135 49Q126 69 107 68Q88 66 84 76Q96 91 85 96L106 104Q89 104 78 100Q67 108 55 104'
      fill='var(--wd-ink-2)'
    />
    <path
      d='M81 47Q61 65 77 78T71 102M86 73Q94 64 109 65'
      stroke='var(--wd-paper-3)'
      strokeWidth='2'
      opacity='.68'
    />
    <g fill='var(--wd-jade)'>
      <path d='M13 49Q14 38 27 37Q34 22 49 31Q66 28 71 43Q45 54 13 49M84 57Q91 45 105 45Q115 29 126 40Q142 39 150 53Q124 63 84 57' />
      <path d='M41 29Q46 16 63 16Q78 1 95 13Q114 9 123 26Q101 34 77 28Q53 35 41 29' />
    </g>
    <path
      d='M37 31Q44 16 63 17Q78 2 95 13Q115 10 122 27Q112 19 94 23Q74 15 60 24ZM9 48Q14 35 27 36Q35 23 52 31Q31 33 28 43ZM89 53Q96 42 106 44Q118 27 128 40Q140 38 148 51Q132 41 120 47L116 43Z'
      fill='var(--wd-acc-green)'
    />
    <path
      d='M23 51V70M55 46V63M96 54V74M132 54V78M106 24V38'
      stroke='var(--wd-gold)'
      strokeWidth='1.5'
    />
    <g fill='var(--wd-gold)' stroke='var(--wd-paper)' strokeWidth='1.4'>
      <circle cx='23' cy='70' r='4' />
      <circle cx='55' cy='63' r='4' />
      <circle cx='96' cy='74' r='4' />
      <circle cx='132' cy='78' r='5' />
      <circle cx='106' cy='38' r='4' />
    </g>
    <path
      d='M38 73l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM132 11l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z'
      fill='var(--wd-gold)'
    />
  </svg>
);

const Harvest = memo(function Harvest({ drops }) {
  const { t } = useTranslation();
  return (
    <ol className='cv-tree-drops'>
      {drops.map(({ s: grade, n, tree: reward }) => {
        const gains = [];
        for (const [key, name] of Object.entries(resources)) {
          if (reward.resources[key])
            gains.push(`${t(name)} +${reward.resources[key]}`);
        }
        if (reward.essence) gains.push(`${t('器魂')} +${reward.essence}`);
        if (reward.rare) gains.push(`${t(rareNames[reward.rare])} +1`);
        if (reward.gear_slot) {
          const gear = t('wendao.spiritTree.gear', {
            quality: getEquipQualityText(t)[reward.quality],
            slot: getEquipSlotText(t)[reward.gear_slot].name,
          });
          gains.push(
            reward.overflow
              ? t('wendao.spiritTree.overflow', { gear, n: reward.overflow })
              : gear,
          );
        }
        if (reward.road_points)
          gains.push(t('wendao.spiritTree.road', { n: reward.road_points }));
        return (
          <li
            key={n}
            className={`cv-tree-drop is-${grade}`}
            style={{ animationDelay: `${(n - 1) * 75}ms` }}
          >
            <strong>
              {grade === 'gold' && <Sparkles size={14} aria-hidden />}
              {t(`wendao.spiritTree.${grade}`)}
              {reward.guaranteed && (
                <span>{t('wendao.spiritTree.guaranteed')}</span>
              )}
            </strong>
            <span>{gains.join(' · ')}</span>
            {reward.level_up && (
              <b>
                {t('wendao.spiritTree.levelUp', { level: reward.level_up })}
              </b>
            )}
          </li>
        );
      })}
    </ol>
  );
});

const TreeMeter = ({ label, value, max, gold, maxed }) => {
  const { t } = useTranslation();
  return (
    <>
      <div className={gold ? 'cv-tree-pair is-gold' : 'cv-tree-pair'}>
        <b>{label}</b>
        <span>{maxed ? t('wendao.spiritTree.maxed') : `${value}/${max}`}</span>
      </div>
      <div
        className={gold ? 'cv-tree-track is-gold' : 'cv-tree-track'}
        role='progressbar'
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={maxed ? 1 : max}
        aria-valuenow={maxed ? 1 : value}
      >
        <span style={{ transform: `scaleX(${maxed ? 1 : value / max})` }} />
      </div>
    </>
  );
};

const TreeRules = memo(function TreeRules({
  pool,
  guaranteed,
  interval,
  limit,
}) {
  const { t } = useTranslation();
  return (
    <details>
      <summary>
        {t('wendao.spiritTree.rates', {
          gold: guaranteed ? 100 : pool.goldPct,
          yield: pool.yieldPct,
        })}
      </summary>
      <p>
        {t('wendao.spiritTree.odds', {
          common: pool.commonPct,
          spirit: pool.spiritPct,
          gold: pool.goldPct,
        })}
      </p>
      <p>{t('wendao.spiritTree.rules', { minutes: interval / 60, limit })}</p>
      <p>
        {t('wendao.spiritTree.rare', {
          herbs: pool.rare
            .map((key) =>
              Object.hasOwn(rareNames, key)
                ? t(rareNames[key])
                : t('games.wendao.spiritTreeAdvisor.unknown'),
            )
            .join(' · '),
        })}
      </p>
      {pool.gearPct > 0 && (
        <p>
          {t('wendao.spiritTree.gearOdds', {
            pct: pool.gearPct,
            quality: getEquipQualityText(t)[pool.minQuality],
          })}
        </p>
      )}
    </details>
  );
});

const SpiritTree = ({
  tree,
  now: nowProp,
  fallbackNow,
  busy,
  act,
  graft,
  inBattle,
  realm,
  fortuneTree,
  dew,
}) => {
  const { t } = useTranslation();
  const inFlight = useRef(false);
  const [harvest, setHarvest] = useState({ seq: 0, drops: [] });
  const [graftView, setGraftView] = useState(null);
  const state = useMemo(() => spiritTreeState(tree, realm), [tree, realm]);
  const watering = dew ?? tree?.dew;
  const hasDaily = graft || watering?.day || fortuneTree?.day;
  const next =
    Number.isSafeInteger(tree?.next_charge_at) && tree.next_charge_at > 0
      ? tree.next_charge_at
      : 0;
  const now = useWendaoNow((time) => {
    if (nowProp != null) return nowProp;
    if (!next || !state || state.charges >= state.maxCharges) {
      // 满露时只订阅校时后的 UTC 日界，避免靠设备时钟换盘或每秒重绘。
      if (hasDaily && time > 0) return Math.floor(time / 86400) * 86400;
      return fallbackNow ?? 0;
    }
    return time ?? fallbackNow;
  });
  const dayIndex =
    hasDaily && now > 0 && now < 253402300800 ? Math.floor(now / 86400) : null;
  const utcDay = useMemo(
    () =>
      dayIndex === null
        ? ''
        : new Date(dayIndex * 86400000).toISOString().slice(0, 10),
    [dayIndex],
  );
  if (!state) return null;
  const {
    level,
    exp,
    expNeed: need,
    maxed,
    pity,
    pityLimit: limit,
    maxCharges: cap,
    rechargeSeconds: interval,
    pool,
  } = state;
  // 复用问道的校时秒钟，跨过多个回复点也无需轮询或在本地改写快照。
  const hasClock = next > 0 && Number.isSafeInteger(now) && now >= 0;
  const recovered =
    hasClock && now >= next
      ? Math.min(cap - state.charges, 1 + Math.floor((now - next) / interval))
      : 0;
  const charges = state.charges + recovered;
  const wait = hasClock ? Math.max(0, next - now + recovered * interval) : 0;
  const time = `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`;
  const guaranteed = pity === limit - 1;
  const golden = harvest.drops.some((drop) => drop.s === 'gold');

  const shake = async (count) => {
    if (busy || inFlight.current || !charges) return;
    inFlight.current = true;
    try {
      const data = await act('shake_spirit_tree', {
        count,
        expected_level: level,
      });
      const drops = data?.events?.filter(
        (ev) => ev.k === 'spirit_tree' && ev.tree,
      );
      if (drops?.length) setHarvest((prev) => ({ seq: prev.seq + 1, drops }));
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <section className='cv-tree' aria-label={t('wendao.spiritTree.title')}>
      <header>
        <strong>{t('wendao.spiritTree.title')}</strong>
        <span className='cv-tree-dew'>
          <Droplets size={15} aria-hidden />
          {t('wendao.spiritTree.dew', { n: charges, cap })}
        </span>
      </header>
      <div className='cv-tree-row'>
        <div
          className={`cv-tree-art${golden ? ' is-gold' : ''}${harvest.seq ? ' is-shaking' : ''}`}
          key={harvest.seq}
        >
          {treeArt}
        </div>
        <div className='cv-tree-meters'>
          <div className='cv-tree-pair'>
            <span>{t('wendao.spiritTree.today', { n: state.today })}</span>
            <span>
              {charges === cap
                ? t('wendao.spiritTree.full')
                : hasClock && t('wendao.spiritTree.next', { time })}
            </span>
          </div>
          <TreeMeter
            label={t('wendao.spiritTree.level', { level })}
            value={exp}
            max={need}
            maxed={maxed}
          />
          <TreeMeter
            gold
            label={
              guaranteed
                ? t('wendao.spiritTree.nextGold')
                : t('wendao.spiritTree.pity')
            }
            value={pity}
            max={limit}
          />
        </div>
      </div>
      <TreeRules
        pool={pool}
        guaranteed={guaranteed}
        interval={interval}
        limit={limit}
      />
      <SpiritTreeAdvisorPanel
        tree={tree}
        realm={realm}
        currentCharges={charges}
        fortuneTree={fortuneTree?.day < utcDay ? null : fortuneTree}
        dew={watering?.day < utcDay ? null : watering}
        graftView={graft ? graftView : null}
      />
      <div className='cv-tree-actions'>
        <button
          type='button'
          disabled={busy || !charges}
          onClick={() => shake(1)}
        >
          <Wind size={16} aria-hidden />
          {t('wendao.spiritTree.once')}
        </button>
        <button
          type='button'
          disabled={busy || charges < 2}
          onClick={() => shake(5)}
        >
          <Zap size={16} aria-hidden />
          {charges >= 2 && charges < 5
            ? t('wendao.spiritTree.partial', { n: charges })
            : t('wendao.spiritTree.five')}
        </button>
      </div>
      <div aria-live='polite' aria-atomic='true'>
        {harvest.seq > 0 && <Harvest key={harvest.seq} drops={harvest.drops} />}
      </div>
      {graft && (
        <SpiritGraftCard
          get={graft.get}
          post={graft.post}
          onRefresh={graft.onRefresh}
          onView={setGraftView}
          busy={Boolean(busy || inBattle)}
          utcDay={utcDay}
        />
      )}
    </section>
  );
};

export default SpiritTree;
