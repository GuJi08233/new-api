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
import { Button, Tooltip } from '@douyinfe/semi-ui';
import {
  ArrowRightLeft,
  Flame,
  Footprints,
  Gem,
  Hammer,
  Lock,
  LockOpen,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDungeonText } from '../../dungeon/parts';
import { CostChips, canAfford, useSectText } from '../../sect/parts';
import { activeModsList } from '../doufa/text';
import ForgePityBar from '../journey/ForgePityBar';
import ForgeTemperCard from './ForgeTemperCard';
import ForgeAdvisorPanel from './ForgeAdvisorPanel';
import { dismantleYield, forgeAdvisorView } from './forge_advisor';
import ForgeCodexPanel from './ForgeCodexPanel';
import {
  forgeArrayLength,
  forgeQualityOdds,
  forgeView,
  MAX_GEAR_BAG,
  readForgeField,
} from './forge_codex';
import { readForgeQuotes } from './forge_codex_advisor';
import {
  EQUIP_SLOTS,
  MAX_GEAR_ENHANCE,
  computeGearScore,
  enhanceGearCost,
  formatGearAffix,
  gearDisplayName,
  getEquipCatalystText,
  getEquipElementText,
  getEquipQualityText,
  getEquipSetNames,
  getEquipSlotText,
  getRefineKindText,
  indexGearBag,
  refineEffect,
  reforgeGearCost,
} from './text';

const SLOT_ICONS = {
  weapon_charm: Swords,
  robe: Shield,
  pendant: Sparkles,
  boots: Footprints,
};

const formatModsText = (mods, t) => {
  if (!mods) return [];
  const list = [];
  if (mods.vigor) list.push(t('生命 +{{n}}', { n: mods.vigor }));
  list.push(...activeModsList(mods, t));
  return list;
};

export { dismantleBonusPct } from './forge_advisor';

// 批量范围始终是整个行囊。清单只保存编号和数值，避免同步时引用到已变更的法器。
export const BatchDismantlePanel = ({
  gearBag,
  equippedIds,
  presetGearIds,
  equipRules,
  bonusPct,
  bulkGrade,
  setBulkGrade,
  busy,
  act,
  testIdPrefix,
}) => {
  const { t } = useTranslation();
  const [frozen, setFrozen] = useState(null);
  const bulkGradeOptions = [
    { grade: 0, label: t('仅凡品') },
    { grade: 1, label: t('良品及以下') },
    { grade: 2, label: t('上品及以下') },
  ];

  let preview = frozen;
  if (!preview) {
    preview = { ids: [], stone: 0, iron: 0, essence: 0 };
    for (const gear of gearBag) {
      if (
        gear.quality > bulkGrade ||
        equippedIds.has(gear.id) ||
        presetGearIds.has(gear.id)
      ) {
        continue;
      }
      const gain = dismantleYield(gear, equipRules, bonusPct);
      preview.ids.push(gear.id);
      preview.stone += gain.stone;
      preview.iron += gain.ore;
      preview.essence += gain.essence;
    }
    preview.ids.sort((a, b) => a - b);
  }

  const handleBatchDismantle = () => {
    if (busy || !preview.ids.length) return;
    if (!frozen) {
      setFrozen(preview);
      return;
    }
    setFrozen(null);
    return act('batch_dismantle_gear', {
      grade: bulkGrade,
      dismantle_preview: frozen,
    });
  };

  return (
    <div
      className='flex flex-col gap-2 rounded-xl border p-2.5'
      style={{
        borderColor: 'var(--wd-line-2, var(--semi-color-border))',
        background: 'var(--wd-paper-2)',
      }}
      data-testid={`${testIdPrefix}-bulk-dismantle`}
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <strong className='text-xs'>
          {t('一键批量熔炼')} ·{' '}
          {t('法器行囊：{{have}} / {{max}}', {
            have: gearBag.length,
            max: equipRules?.max_bag || 40,
          })}
        </strong>
        <div className='eq-filters'>
          {bulkGradeOptions.map((opt) => (
            <button
              type='button'
              key={opt.grade}
              data-testid={`${testIdPrefix}-bulk-grade-${opt.grade}`}
              className={`eq-filter-btn ${bulkGrade === opt.grade ? 'is-active' : ''}`}
              onClick={() => {
                setBulkGrade(opt.grade);
                setFrozen(null);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span
          className='jn-muted na-tabular-nums'
          data-testid={`${testIdPrefix}-bulk-preview`}
        >
          {preview.ids.length > 0
            ? t(
                '可熔炼 {{count}} 件（预计 +{{ess}} 器魂；自动跳过穿戴中与方案保护）',
                {
                  count: preview.ids.length,
                  ess: preview.essence,
                },
              )
            : t('暂无符合条件的未穿戴、未受方案保护法器')}
          {preview.ids.length > 0 && (
            <span className='block'>
              {t('灵石 +{{n}}', { n: preview.stone })} ·{' '}
              {t('玄铁 +{{n}}', { n: preview.iron })}
            </span>
          )}
          {frozen && (
            <span className='block break-words'>
              {frozen.ids.map((id) => `#${id}`).join(' · ')}
            </span>
          )}
        </span>
        {frozen ? (
          <div className='eq-btn-group'>
            <Button
              size='small'
              type='danger'
              theme='solid'
              icon={<Trash2 size={12} />}
              data-testid={`${testIdPrefix}-bulk-confirm`}
              disabled={busy || preview.ids.length === 0}
              onClick={handleBatchDismantle}
            >
              {t('确认熔炼（{{count}}件 · +{{ess}}魂）', {
                count: preview.ids.length,
                ess: preview.essence,
              })}
            </Button>
            <Button
              size='small'
              disabled={busy}
              data-testid={`${testIdPrefix}-bulk-cancel`}
              onClick={() => setFrozen(null)}
            >
              {t('取消')}
            </Button>
          </div>
        ) : (
          <Button
            size='small'
            type='danger'
            icon={<Trash2 size={12} />}
            data-testid={`${testIdPrefix}-bulk-trigger`}
            disabled={busy || preview.ids.length === 0}
            onClick={handleBatchDismantle}
          >
            {t('一键批量熔炼')}
          </Button>
        )}
      </div>
    </div>
  );
};

export const DEFAULT_GEAR_ENCHANTS = [
  { key: 'edge', stat: 'damage', val: 6 },
  { key: 'swift', stat: 'speed', val: 6 },
  { key: 'spirit', stat: 'regen', val: 10 },
  { key: 'guard', stat: 'vigor', val: 18 },
  { key: 'haste', stat: 'haste', val: 5 },
  { key: 'focus', stat: 'focus', val: 5 },
];

export const getGearEnchantText = (t) => ({
  edge: { name: t('破军纹'), effect: t('伤害 +6%') },
  swift: { name: t('追风纹'), effect: t('移速 +6%') },
  spirit: { name: t('聚灵纹'), effect: t('回灵 +10%') },
  guard: { name: t('镇魂纹'), effect: t('生命 +18') },
  haste: { name: t('迅雷纹'), effect: t('法宝冷却 -5%') },
  focus: { name: t('凝神纹'), effect: t('法术冷却 -5%') },
});

export const calcInheritRefundEssence = (donor, equipRules) => {
  if (!donor) return 0;
  const base = equipRules?.dismantle_essence?.[donor.quality] ?? 8;
  return Math.floor((base + (donor.realm || 0) * 2) / 2);
};

// 灵纹印记发光徽章：展示法器当前刻录的灵纹附魔与属性加成。
export const GearEnchantBadge = ({ enchant, testId }) => {
  const { t } = useTranslation();
  if (!enchant) return null;
  const meta = getGearEnchantText(t)[enchant];
  if (!meta) return null;
  return (
    <span
      className='inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'
      style={{
        borderColor: 'rgba(139, 92, 246, 0.55)',
        background:
          'linear-gradient(135deg, rgba(124, 58, 237, 0.16), rgba(16, 185, 129, 0.14))',
        color: 'var(--wd-ink)',
        boxShadow: '0 0 8px rgba(139, 92, 246, 0.28)',
      }}
      data-testid={testId}
    >
      <Sparkles size={10} aria-hidden />
      <span>
        {t('灵纹印记 · {{name}}（{{effect}}）', {
          name: meta.name,
          effect: meta.effect,
        })}
      </span>
    </span>
  );
};

// 灵纹附魔 6 选 1 面板：展示六道灵纹属性与精确消耗预览。
export const GearEnchantSelector = ({
  gear,
  equipRules,
  forgeLevel,
  essence,
  res,
  rare,
  busy,
  onEnchant,
  testIdPrefix,
}) => {
  const { t } = useTranslation();
  const sectText = useSectText();
  const enchantText = getGearEnchantText(t);
  const enchants = equipRules?.enchants?.length
    ? equipRules.enchants
    : DEFAULT_GEAR_ENCHANTS;
  const defaultKey =
    enchants.find((item) => item.key !== gear.enchant)?.key || enchants[0].key;
  const [picked, setPicked] = useState(defaultKey);

  const minForge = equipRules?.enchant_min_forge ?? 2;
  const needEss = equipRules?.enchant_essence ?? 35;
  const needStone = equipRules?.enchant_stone ?? 200;
  const rareKey = equipRules?.enchant_rare || 'zhuguo';
  const hasRareMap = rare !== undefined && rare !== null;
  const ownedRare = hasRareMap ? rare[rareKey] || 0 : 0;
  const rareName = sectText?.rares?.[rareKey] || t('朱果');

  const forgeShort = forgeLevel < minForge;
  const sameEnchant = Boolean(picked && picked === gear.enchant);
  const canSubmit =
    !busy &&
    !forgeShort &&
    Boolean(picked) &&
    !sameEnchant &&
    essence >= needEss &&
    (res?.stone || 0) >= needStone &&
    (!hasRareMap || ownedRare >= 1);

  return (
    <div
      className='mt-2 flex flex-col gap-2 rounded-lg border p-2.5'
      style={{
        borderColor: 'rgba(139, 92, 246, 0.35)',
        background: 'var(--wd-paper-2)',
      }}
      data-testid={`${testIdPrefix}-enchant-panel-${gear.id}`}
    >
      <div className='flex flex-wrap items-center justify-between gap-1'>
        <strong className='inline-flex items-center gap-1 text-xs'>
          <Sparkles size={12} aria-hidden />
          {t('灵纹附魔（评分 +{{score}}）', {
            score: equipRules?.enchant_score ?? 18,
          })}
        </strong>
        {forgeShort && (
          <span className='sc-hint text-xs'>
            {t('需器室 {{n}} 级解锁', { n: minForge })}
          </span>
        )}
      </div>
      <div className='grid grid-cols-2 gap-1.5 sm:grid-cols-3'>
        {enchants.map((item) => {
          const meta = enchantText[item.key] || {
            name: item.key,
            effect: `${item.stat} +${item.val}`,
          };
          const isCurrent = gear.enchant === item.key;
          const isSelected = picked === item.key;
          return (
            <button
              key={item.key}
              type='button'
              data-testid={`${testIdPrefix}-enchant-rune-${gear.id}-${item.key}`}
              className={`eq-filter-btn flex flex-col items-start gap-0.5 text-left ${isSelected ? 'is-active' : ''}`}
              onClick={() => setPicked(item.key)}
            >
              <span className='font-medium'>
                {meta.name}
                {isCurrent ? ` (${t('当前')})` : ''}
              </span>
              <span className='text-[11px] opacity-80'>{meta.effect}</span>
            </button>
          );
        })}
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span
          className='jn-muted na-tabular-nums text-xs'
          data-testid={`${testIdPrefix}-enchant-cost-${gear.id}`}
        >
          {hasRareMap
            ? t(
                '消耗：器魂 {{ess}} · 灵石 {{stone}} · {{rare}} ×1（现有 {{have}}）',
                {
                  ess: needEss,
                  stone: needStone,
                  rare: rareName,
                  have: ownedRare,
                },
              )
            : t('消耗：器魂 {{ess}} · 灵石 {{stone}} · {{rare}} ×1', {
                ess: needEss,
                stone: needStone,
                rare: rareName,
              })}
        </span>
        <Button
          size='small'
          theme='solid'
          icon={<Sparkles size={12} />}
          data-testid={`${testIdPrefix}-enchant-submit-${gear.id}`}
          disabled={!canSubmit}
          onClick={() => onEnchant(gear.id, picked)}
        >
          {sameEnchant
            ? t('已刻录此灵纹')
            : gear.enchant
              ? t('替换灵纹')
              : t('刻录灵纹')}
        </Button>
      </div>
    </div>
  );
};

// 灵韵继承面板：将同槽位、未穿戴、未受方案保护的高强化供体法器强化等级无损转移至目标法器。
export const GearInheritPanel = ({
  gearBag,
  equippedIds,
  presetGearIds,
  equipRules,
  res,
  busy,
  act,
  testIdPrefix,
}) => {
  const { t } = useTranslation();
  const [targetId, setTargetId] = useState(null);
  const [donorId, setDonorId] = useState(null);

  const stonePerLevel = equipRules?.inherit_stone_per_level ?? 50;
  const eligibleDonors = gearBag.filter(
    (g) =>
      (g.enhance || 0) > 0 &&
      !equippedIds.has(g.id) &&
      !presetGearIds.has(g.id),
  );
  const eligibleTargets = gearBag.filter((tgt) =>
    eligibleDonors.some(
      (d) =>
        d.id !== tgt.id &&
        d.slot === tgt.slot &&
        (d.enhance || 0) > (tgt.enhance || 0),
    ),
  );

  const activeTarget =
    eligibleTargets.find((g) => g.id === targetId) ||
    eligibleTargets[0] ||
    null;
  const donorsForTarget = activeTarget
    ? eligibleDonors
        .filter(
          (d) =>
            d.id !== activeTarget.id &&
            d.slot === activeTarget.slot &&
            (d.enhance || 0) > (activeTarget.enhance || 0),
        )
        .sort((a, b) => (b.enhance || 0) - (a.enhance || 0) || b.id - a.id)
    : [];
  const activeDonor =
    donorsForTarget.find((d) => d.id === donorId) || donorsForTarget[0] || null;

  const stoneCost = activeDonor
    ? stonePerLevel * (activeDonor.enhance || 0)
    : 0;
  const refundEss = activeDonor
    ? calcInheritRefundEssence(activeDonor, equipRules)
    : 0;
  const canAffordStone = (res?.stone || 0) >= stoneCost;

  const handleInherit = async () => {
    if (!activeTarget || !activeDonor || !canAffordStone) return;
    await act('inherit_gear', {
      index: activeTarget.id,
      target: activeDonor.id,
      inherit_preview: {
        target_enhance: activeTarget.enhance ?? 0,
        target_enchant: activeTarget.enchant ?? '',
        donor_enhance: activeDonor.enhance,
        donor_enchant: activeDonor.enchant ?? '',
        stone_cost: stoneCost,
      },
    });
  };

  return (
    <div
      className='flex flex-col gap-2 rounded-xl border p-2.5'
      style={{
        borderColor: 'var(--wd-line-2, var(--semi-color-border))',
        background: 'var(--wd-paper-2)',
      }}
      data-testid={`${testIdPrefix}-inherit-panel`}
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <strong className='inline-flex items-center gap-1 text-xs'>
          <ArrowRightLeft size={13} aria-hidden />
          {t('灵韵继承')}
        </strong>
        <span className='jn-muted text-xs'>
          {t('灵石消耗 = {{n}} × 供体强化等级 · 返还 50% 基础器魂', {
            n: stonePerLevel,
          })}
        </span>
      </div>
      {!activeTarget || !activeDonor ? (
        <span
          className='jn-muted text-xs'
          data-testid={`${testIdPrefix}-inherit-empty`}
        >
          {t(
            '暂无可继承组合（需存在同槽位、强化更高、未穿戴且未受方案保护的供体法器）',
          )}
        </span>
      ) : (
        <>
          <div className='flex flex-col gap-1'>
            <span className='jn-muted text-xs'>
              {t('选择目标法器（接收强化）：')}
            </span>
            <div className='eq-filters'>
              {eligibleTargets.map((g) => (
                <button
                  key={g.id}
                  type='button'
                  data-testid={`${testIdPrefix}-inherit-target-${g.id}`}
                  className={`eq-filter-btn ${activeTarget.id === g.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setTargetId(g.id);
                    setDonorId(null);
                  }}
                >
                  {gearDisplayName(t, g)}
                  {g.enhance > 0 ? ` +${g.enhance}` : ' +0'}
                </button>
              ))}
            </div>
          </div>
          <div className='flex flex-col gap-1'>
            <span className='jn-muted text-xs'>
              {t('选择供体法器（转移后消耗）：')}
            </span>
            <div className='eq-filters'>
              {donorsForTarget.map((d) => (
                <button
                  key={d.id}
                  type='button'
                  data-testid={`${testIdPrefix}-inherit-donor-${d.id}`}
                  className={`eq-filter-btn ${activeDonor.id === d.id ? 'is-active' : ''}`}
                  onClick={() => setDonorId(d.id)}
                >
                  {gearDisplayName(t, d)} +{d.enhance}
                </button>
              ))}
            </div>
          </div>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <span
              className='jn-muted na-tabular-nums text-xs'
              data-testid={`${testIdPrefix}-inherit-preview`}
            >
              {t(
                '强化继承：+{{from}} → +{{to}} · 消耗灵石 {{stone}} · 返还器魂 +{{ess}}（消耗供体）',
                {
                  from: activeTarget.enhance || 0,
                  to: activeDonor.enhance,
                  stone: stoneCost,
                  ess: refundEss,
                },
              )}
            </span>
            <Button
              size='small'
              theme='solid'
              icon={<ArrowRightLeft size={12} />}
              data-testid={`${testIdPrefix}-inherit-submit`}
              disabled={busy || !canAffordStone}
              onClick={handleInherit}
            >
              {t('确认继承 (+{{to}})', { to: activeDonor.enhance })}
            </Button>
          </div>
        </>
      )}
    </div>
  );
};

// 器室：锻造本命法器、洗练熔炼与旧法宝祭炼三栏切换。
const Forge = ({ info, hero, res, rare, busy, act, view: sharedView }) => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const sectText = useSectText();
  const rules = info.refine ?? {};
  const steps = Array.isArray(rules.steps) ? rules.steps : [];
  const equipRules = info.equip;
  const kinds = getRefineKindText(t, rules);
  const slotText = getEquipSlotText(t);
  const qualityText = getEquipQualityText(t);
  const elementText = getEquipElementText(t);
  const setNames = getEquipSetNames(t);
  const catalystText = getEquipCatalystText(t);

  const snapshot = useMemo(
    () => sharedView ?? forgeView({ hero, rules: equipRules, res, rare }),
    [sharedView, hero, equipRules, res, rare],
  );
  const odds = useMemo(() => readForgeQuotes(snapshot.odds), [snapshot.odds]);
  const equip = useMemo(
    () =>
      Object.fromEntries(
        EQUIP_SLOTS.map((slot) => [slot, readForgeField(snapshot.equip, slot)]),
      ),
    [snapshot.equip],
  );
  const view = { ...snapshot, odds, equip };
  const { level: forge, essence, gearBag, equip: equippedMap } = view;
  const bagSize = useMemo(() => forgeArrayLength(gearBag), [gearBag]);
  const slots = Array.isArray(equipRules?.slots)
    ? equipRules.slots.filter((key) => EQUIP_SLOTS.includes(key))
    : EQUIP_SLOTS;
  const catalysts = Array.isArray(equipRules?.catalysts)
    ? equipRules.catalysts
    : [];
  const sets = Array.isArray(equipRules?.sets)
    ? equipRules.sets.filter((rule) => Number.isInteger(rule?.element))
    : [];
  const equippedIds = new Set(Object.values(equippedMap).filter(Boolean));
  const presetGearIds = new Set();
  for (const preset of Array.isArray(hero.build_presets)
    ? hero.build_presets
    : []) {
    if (!preset?.equip) continue;
    for (const gid of Object.values(preset.equip)) {
      if (gid > 0) presetGearIds.add(gid);
    }
  }
  const dismantleBonus = view.dismantleBonus;

  const [tab, setTab] = useState(equipRules ? 'forge_gear' : 'refine');
  const [slot, setSlot] = useState('weapon_charm');
  const [catalyst, setCatalyst] = useState('');
  const [forgedGear, setForgedGear] = useState(null);
  const [reforgeFlash, setReforgeFlash] = useState(null);
  const [lockedAffix, setLockedAffix] = useState({});
  const [flash, setFlash] = useState(null);
  const [bulkGrade, setBulkGrade] = useState(0);
  const [enchantOpenId, setEnchantOpenId] = useState(null);
  const maxEnhance = equipRules?.max_enhance ?? MAX_GEAR_ENHANCE;
  const maxRefine = steps.length || 10;
  const forgeRefineCap = Math.min(forge, maxRefine);

  const bonus = hero.refine_bonus ?? {};
  const wornRelics = Array.isArray(hero.worn) ? hero.worn : [];
  const relics = [
    ...wornRelics,
    ...(Array.isArray(hero.relics) ? hero.relics : []).filter(
      (id) => !wornRelics.includes(id),
    ),
  ];

  const refine = async (relic) => {
    const data = await act('refine', { item: relic });
    if (!data || data.replayed === true || !data.events?.length) {
      setFlash(null);
      setReforgeFlash(null);
      setForgedGear(null);
      return;
    }
    const ok = data.events.some((ev) => ev.k === 'hero_refine');
    setFlash({ relic, ok, key: Date.now() });
  };

  const handleForgeGear = async () => {
    const data = await act('forge_gear', { item: slot, option: catalyst });
    if (!data || data.replayed === true || !data.events?.length) {
      setFlash(null);
      setReforgeFlash(null);
      setForgedGear(null);
      return;
    }
    const ev = (data.events || []).find((item) => item.k === 'hero_gear_forge');
    if (ev) {
      const created = (data.hero?.gear_bag || []).find((g) => g.id === ev.n);
      if (created) setForgedGear(created);
    }
  };

  const toggleLockAffix = (gearId, idx) => {
    setLockedAffix((prev) => {
      if (prev[gearId] === idx) {
        const next = { ...prev };
        delete next[gearId];
        return next;
      }
      return { ...prev, [gearId]: idx };
    });
  };

  const handleReforge = async (gearId) => {
    const lockIdx = lockedAffix[gearId];
    const fields =
      typeof lockIdx === 'number'
        ? { index: gearId, option: String(lockIdx) }
        : { index: gearId };
    const data = await act('reforge_gear', fields);
    if (!data) return;
    setReforgeFlash({ id: gearId, key: Date.now() });
  };

  const handleEnhance = async (gearId) => {
    const data = await act('enhance_gear', { index: gearId });
    if (!data) return;
    setReforgeFlash({ id: gearId, key: Date.now() });
  };

  const handleEnchant = async (gearId, enchantKey) => {
    const data = await act('enchant_gear', {
      index: gearId,
      option: enchantKey,
    });
    if (!data) return;
    setReforgeFlash({ id: gearId, key: Date.now() });
    setEnchantOpenId(null);
  };

  const handleAscend = async (gearId) => {
    const data = await act('ascend_gear', { index: gearId });
    if (!data) return;
    setReforgeFlash({ id: gearId, key: Date.now() });
  };

  const handleDismantle = async (gearId) => {
    await act('dismantle_gear', { index: gearId });
  };

  const forgeCost = { stone: view.stoneCost, ore: view.oreCost };
  const bagFull =
    bagSize === null ||
    bagSize >= Math.min(equipRules?.max_bag ?? MAX_GEAR_BAG, MAX_GEAR_BAG);
  const shortCatalyst = Boolean(catalyst && (rare?.[catalyst] || 0) < 1);
  const currentOdds = forgeQualityOdds(view, catalyst);

  // 只在洗练页处理行囊明细。损坏的条目仍占用格子，不能参与熔炼和继承。
  const items =
    tab === 'reforge' && bagSize !== null && bagSize <= MAX_GEAR_BAG
      ? [...indexGearBag(gearBag).values()].filter(
          ({ slot, quality, enhance = 0, realm = 0, affixes }) =>
            EQUIP_SLOTS.includes(slot) &&
            Number.isInteger(quality) &&
            quality >= 0 &&
            quality <= 4 &&
            Number.isInteger(enhance) &&
            enhance >= 0 &&
            enhance <= MAX_GEAR_ENHANCE &&
            Number.isInteger(realm) &&
            realm >= 0 &&
            realm <= 6 &&
            (affixes == null ||
              (Array.isArray(affixes) &&
                affixes.every((af) => typeof af?.stat === 'string'))),
        )
      : [];
  const sortedBag = [...items].sort((a, b) => {
    const aEq = equippedIds.has(a.id) ? 1 : 0;
    const bEq = equippedIds.has(b.id) ? 1 : 0;
    if (aEq !== bEq) return bEq - aEq;
    if (a.quality !== b.quality) return b.quality - a.quality;
    return b.id - a.id;
  });

  const subTabs = [
    ...(equipRules
      ? [
          { key: 'forge_gear', label: t('锻造法器') },
          {
            key: 'reforge',
            label: t('洗练熔炼'),
            badge: bagSize,
          },
        ]
      : []),
    { key: 'refine', label: t('法宝祭炼') },
  ];

  return (
    <div className='cv-forge'>
      <ForgeTemperCard
        view={hero.forge_temper}
        busy={busy || Boolean(hero.battle)}
        act={act}
      />
      {subTabs.length > 1 && (
        <div className='cv-subtabs' role='tablist' aria-label={t('器室功能')}>
          {subTabs.map((item) => (
            <button
              type='button'
              role='tab'
              key={item.key}
              aria-selected={tab === item.key}
              data-testid={`forge-tab-${item.key}`}
              className={`cv-subtab ${tab === item.key ? 'is-active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className='cv-view-badge na-tabular-nums'>
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {tab === 'forge_gear' && equipRules && (
        <div className='cv-forge' data-testid='forge-gear-panel'>
          <div className='cv-summary'>
            <span>
              {t('器室 {{n}} 级 · 器魂 {{ess}}', { n: forge, ess: essence })}
            </span>
            <span>
              {t('法器行囊：{{have}} / {{max}}', {
                have: bagSize,
                max: equipRules.max_bag,
              })}
            </span>
          </div>
          {forge === 0 && (
            <p className='cv-hint'>{t('先在洞府开辟器室，才能锻造本命法器')}</p>
          )}
          <ForgePityBar view={view.pity} busy={busy} act={act} />
          <div className='eq-slots-pick'>
            {slots.map((slotKey) => {
              const Icon = SLOT_ICONS[slotKey] || Hammer;
              return (
                <button
                  type='button'
                  key={slotKey}
                  data-testid={`forge-slot-${slotKey}`}
                  className={`eq-slot-btn ${slot === slotKey ? 'is-active' : ''}`}
                  onClick={() => setSlot(slotKey)}
                >
                  <strong>
                    <Icon size={14} aria-hidden />
                    {slotText[slotKey]?.name || slotKey}
                  </strong>
                  <span>{slotText[slotKey]?.desc}</span>
                </button>
              );
            })}
          </div>

          <div className='eq-catalysts'>
            {catalysts.map((cat) => {
              if (!cat || typeof cat.key !== 'string') return null;
              const key = cat.key || '';
              const owned = key ? rare?.[key] || 0 : 1;
              const short = Boolean(key && owned < 1);
              return (
                <Tooltip
                  key={key || 'none'}
                  content={catalystText[key]?.desc || ''}
                >
                  <button
                    type='button'
                    data-testid={`forge-catalyst-${key || 'none'}`}
                    className={[
                      'eq-cat-btn',
                      catalyst === key ? 'is-active' : '',
                      short ? 'is-short' : '',
                    ].join(' ')}
                    onClick={() => setCatalyst(key)}
                  >
                    {key && <Sparkles size={12} aria-hidden />}
                    <span>{catalystText[key]?.name || key}</span>
                    {key && <em className='na-tabular-nums'>({owned})</em>}
                  </button>
                </Tooltip>
              );
            })}
          </div>

          <div className='eq-odds-row' data-testid='forge-odds-row'>
            <span className='jn-muted'>{t('品质概率：')}</span>
            {currentOdds.map((pct, q) => (
              <span key={q} className={`eq-odd-chip is-q${q}`}>
                {qualityText[q]} {pct}%
              </span>
            ))}
          </div>

          <div className='cv-room-foot'>
            <span className='cv-cost-line'>
              <CostChips cost={forgeCost} have={res} />
              {catalyst && (
                <span
                  className={`sc-chip is-rare${shortCatalyst ? ' is-short' : ''}`}
                >
                  <Sparkles size={13} />
                  {sectText.rares[catalyst] || catalystText[catalyst]?.name} × 1
                </span>
              )}
            </span>
            <Button
              size='small'
              theme='solid'
              icon={<Hammer size={13} />}
              data-testid='forge-gear-submit'
              disabled={
                busy ||
                forge < 1 ||
                bagFull ||
                shortCatalyst ||
                !canAfford(forgeCost, res)
              }
              onClick={handleForgeGear}
            >
              {bagFull ? t('行囊已满') : t('开炉锻造')}
            </Button>
          </div>

          {forgedGear && (
            <div
              className={`eq-card is-q${forgedGear.quality} is-flash`}
              data-testid='forge-gear-preview'
            >
              <div className='eq-card-head'>
                <strong>{gearDisplayName(t, forgedGear)}</strong>
                {forgedGear.enhance > 0 && (
                  <span className='eq-enh-badge'>+{forgedGear.enhance}</span>
                )}
                <span className={`eq-q-badge is-q${forgedGear.quality}`}>
                  {qualityText[forgedGear.quality]}
                </span>
                <span className={`eq-el-badge is-el${forgedGear.element}`}>
                  {elementText[forgedGear.element]} ·{' '}
                  {setNames[forgedGear.element]}
                </span>
                <span className='eq-score-badge na-tabular-nums'>
                  {t('评分 {{n}}', { n: computeGearScore(forgedGear) })}
                </span>
                <GearEnchantBadge
                  enchant={forgedGear.enchant}
                  testId={`forged-enchant-badge-${forgedGear.id}`}
                />
              </div>
              <div className='eq-base-stat'>
                {t('主属性：{{stat}}', {
                  stat: formatGearAffix(t, forgedGear.base, forgedGear.enhance),
                })}
              </div>
              <div className='eq-affixes'>
                {(forgedGear.affixes || []).map((af, idx) => (
                  <span key={`${af.stat}-${idx}`} className='eq-affix-tag'>
                    {formatGearAffix(t, af, forgedGear.enhance)}
                  </span>
                ))}
              </div>
              <div className='eq-card-actions'>
                <span className='jn-muted'>{t('新锻法器已收入行囊')}</span>
                <Button
                  size='small'
                  theme='solid'
                  disabled={busy || equippedIds.has(forgedGear.id)}
                  onClick={() => act('equip_gear', { index: forgedGear.id })}
                >
                  {equippedIds.has(forgedGear.id) ? t('已穿戴') : t('立即穿戴')}
                </Button>
              </div>
            </div>
          )}
          <ForgeAdvisorPanel
            {...forgeAdvisorView({ hero, info, res, rare, view, catalyst })}
          />
          <ForgeCodexPanel
            {...view}
            catalyst={catalyst}
            onSelect={setCatalyst}
          />
        </div>
      )}

      {tab === 'reforge' && equipRules && (
        <div className='cv-forge' data-testid='forge-reforge-panel'>
          <div className='cv-summary'>
            <span>{t('当前器魂：{{n}}', { n: essence })}</span>
            <span>
              {t('行囊：{{have}} / {{max}}', {
                have: bagSize,
                max: equipRules.max_bag,
              })}
            </span>
          </div>
          <p className='jn-muted'>
            {t(
              '注灵强化每次必定成功（最高 +5，每级主副属性 +12%）；2 条及以上副词条可点击词条锁定 1 条再洗练（器魂 +60%、灵石 +50%）。',
            )}
          </p>
          {items.length > 0 && items.length === bagSize && (
            <BatchDismantlePanel
              key={[...equippedIds].sort((a, b) => a - b).join(',')}
              gearBag={gearBag}
              equippedIds={equippedIds}
              presetGearIds={presetGearIds}
              equipRules={equipRules}
              bonusPct={dismantleBonus}
              bulkGrade={bulkGrade}
              setBulkGrade={setBulkGrade}
              busy={busy}
              act={act}
              testIdPrefix='forge'
            />
          )}
          {sortedBag.length > 0 && (
            <GearInheritPanel
              gearBag={items}
              equippedIds={equippedIds}
              presetGearIds={presetGearIds}
              equipRules={equipRules}
              res={res}
              busy={busy}
              act={act}
              testIdPrefix='forge'
            />
          )}
          {sortedBag.length === 0 ? (
            <p className='jn-muted'>
              {t('行囊中尚无本命法器，先在器室锻造或挑战强敌、首领获取')}
            </p>
          ) : (
            <div className='eq-bag-list'>
              {sortedBag.map((gear) => {
                const isEquipped = equippedIds.has(gear.id);
                const isPresetProtected = presetGearIds.has(gear.id);
                const enh = gear.enhance || 0;
                const score = computeGearScore(gear);
                const affixes = gear.affixes || [];
                const canLock = affixes.length >= 2;
                const lockedIdx =
                  canLock &&
                  typeof lockedAffix[gear.id] === 'number' &&
                  lockedAffix[gear.id] < affixes.length
                    ? lockedAffix[gear.id]
                    : null;
                const { essence: needEss, stone: needStone } = reforgeGearCost(
                  equipRules,
                  gear.quality,
                  lockedIdx !== null,
                );
                const enhMaxed = enh >= maxEnhance;
                const enhCost = enhMaxed
                  ? null
                  : enhanceGearCost(equipRules, gear.quality, enh);
                const canEnhance =
                  !enhMaxed &&
                  forge >= 1 &&
                  essence >= (enhCost?.essence || 0) &&
                  canAfford(enhCost?.cost, res);
                const canShowAscend = gear.quality === 3 && enh === maxEnhance;
                const ascendEss = equipRules?.ascend_essence ?? 180;
                const ascendStone = equipRules?.ascend_stone ?? 1200;
                const ascendRare = equipRules?.ascend_rare || 'lotus';
                const ascendRareCount = equipRules?.ascend_rare_count ?? 2;
                const ownedAscendRare = rare?.[ascendRare] || 0;
                const canAscend =
                  canShowAscend &&
                  forge >= 1 &&
                  essence >= ascendEss &&
                  (res?.stone || 0) >= ascendStone &&
                  ownedAscendRare >= ascendRareCount;
                const { essence: yieldEss } = dismantleYield(
                  gear,
                  equipRules,
                  dismantleBonus,
                );
                const flashing = reforgeFlash?.id === gear.id;
                const canReforge =
                  forge >= 1 &&
                  essence >= needEss &&
                  (res?.stone || 0) >= needStone;
                return (
                  <div
                    key={flashing ? `${gear.id}-${reforgeFlash.key}` : gear.id}
                    className={`eq-card is-q${gear.quality}${flashing ? ' is-flash' : ''}`}
                    data-testid={`reforge-gear-${gear.id}`}
                  >
                    <div className='eq-card-head'>
                      <strong>{gearDisplayName(t, gear)}</strong>
                      {enh > 0 && (
                        <span
                          className='eq-enh-badge na-tabular-nums'
                          data-testid={`gear-enhance-badge-${gear.id}`}
                        >
                          +{enh}
                        </span>
                      )}
                      <span className={`eq-q-badge is-q${gear.quality}`}>
                        {qualityText[gear.quality]}
                      </span>
                      <span className={`eq-el-badge is-el${gear.element}`}>
                        {elementText[gear.element]}
                      </span>
                      <span
                        className='eq-score-badge na-tabular-nums'
                        data-testid={`gear-score-${gear.id}`}
                      >
                        {t('评分 {{n}}', { n: score })}
                      </span>
                      <GearEnchantBadge
                        enchant={gear.enchant}
                        testId={`forge-enchant-badge-${gear.id}`}
                      />
                      {isPresetProtected && (
                        <span
                          className='eq-score-badge'
                          data-testid={`reforge-preset-protected-${gear.id}`}
                        >
                          {t('方案保护')}
                        </span>
                      )}
                      {isEquipped && (
                        <span className='cv-worn'>{t('穿戴中')}</span>
                      )}
                    </div>
                    <div className='eq-base-stat'>
                      {formatGearAffix(t, gear.base, enh)}
                    </div>
                    <div className='eq-affixes'>
                      {affixes.map((af, idx) =>
                        canLock ? (
                          <button
                            key={`${af.stat}-${idx}`}
                            type='button'
                            aria-pressed={lockedIdx === idx}
                            data-testid={`lock-affix-${gear.id}-${idx}`}
                            className={`eq-affix-tag eq-affix-lock-btn${lockedIdx === idx ? ' is-locked' : ''}`}
                            onClick={() => toggleLockAffix(gear.id, idx)}
                          >
                            {lockedIdx === idx ? (
                              <Lock size={10} aria-hidden />
                            ) : (
                              <LockOpen size={10} aria-hidden />
                            )}
                            <span>{formatGearAffix(t, af, enh)}</span>
                          </button>
                        ) : (
                          <span
                            key={`${af.stat}-${idx}`}
                            className='eq-affix-tag'
                          >
                            {formatGearAffix(t, af, enh)}
                          </span>
                        ),
                      )}
                    </div>
                    {canLock && (
                      <span className='eq-lock-hint'>
                        {lockedIdx !== null
                          ? t(
                              '已锁定词条（洗练保留该词条，消耗器魂 +60%、灵石 +50%）',
                            )
                          : t('点击词条可锁定 1 条后再洗练')}
                      </span>
                    )}
                    <div className='eq-card-actions'>
                      <span className='jn-muted na-tabular-nums'>
                        {t('洗练：器魂 {{ess}} · 灵石 {{stone}}', {
                          ess: needEss,
                          stone: needStone,
                        })}
                      </span>
                      <div className='eq-btn-group'>
                        <Button
                          size='small'
                          icon={<RefreshCw size={12} />}
                          data-testid={`reforge-submit-${gear.id}`}
                          disabled={busy || !canReforge}
                          onClick={() => handleReforge(gear.id)}
                        >
                          {lockedIdx !== null ? t('锁词洗练') : t('洗练')}
                        </Button>
                        <Button
                          size='small'
                          type='danger'
                          icon={<Trash2 size={12} />}
                          data-testid={`dismantle-submit-${gear.id}`}
                          disabled={busy || isEquipped}
                          onClick={() => handleDismantle(gear.id)}
                        >
                          {isEquipped
                            ? t('穿戴中')
                            : t('熔炼(+{{n}}魂)', { n: yieldEss })}
                        </Button>
                      </div>
                    </div>
                    <div className='eq-enhance-bar'>
                      {enhMaxed ? (
                        <span className='jn-muted'>
                          {t('注灵已满（+{{max}}）', { max: maxEnhance })}
                        </span>
                      ) : (
                        <>
                          <span className='jn-muted na-tabular-nums'>
                            {t(
                              '注灵至 +{{next}}：器魂 {{ess}} · 灵石 {{stone}} · 玄铁 {{ore}}',
                              {
                                next: enh + 1,
                                ess: enhCost.essence,
                                stone: enhCost.cost.stone,
                                ore: enhCost.cost.ore,
                              },
                            )}
                          </span>
                          <Button
                            size='small'
                            theme='solid'
                            icon={<Zap size={12} />}
                            data-testid={`enhance-gear-${gear.id}`}
                            disabled={busy || !canEnhance}
                            onClick={() => handleEnhance(gear.id)}
                          >
                            {t('注灵强化')}
                          </Button>
                        </>
                      )}
                      <Button
                        size='small'
                        theme='light'
                        icon={<Sparkles size={12} />}
                        data-testid={`forge-enchant-toggle-${gear.id}`}
                        disabled={busy}
                        onClick={() =>
                          setEnchantOpenId((cur) =>
                            cur === gear.id ? null : gear.id,
                          )
                        }
                      >
                        {gear.enchant ? t('更换灵纹') : t('灵纹附魔')}
                      </Button>
                    </div>
                    {canShowAscend && (
                      <div
                        className='mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2'
                        style={{
                          borderColor: 'rgba(217, 119, 6, 0.45)',
                          background:
                            'linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(234, 88, 12, 0.08))',
                        }}
                        data-testid={`ascend-gear-bar-${gear.id}`}
                      >
                        <div className='flex flex-col gap-0.5 text-xs'>
                          <strong className='inline-flex items-center gap-1'>
                            <Flame size={12} aria-hidden />
                            {t(
                              '灵宝蜕仙 → 仙器（保留 +5 强化、灵纹与词条，主属性升至仙器阶并{{bonus}}）',
                              {
                                bonus:
                                  affixes.length < 3
                                    ? t('新增 1 条仙器词条')
                                    : t('最低词条进阶 +1 档'),
                              },
                            )}
                          </strong>
                          <span className='jn-muted na-tabular-nums'>
                            {t(
                              '消耗：器魂 {{ess}} · 灵石 {{stone}} · {{rare}} ×{{cnt}}（现有 {{have}}）',
                              {
                                ess: ascendEss,
                                stone: ascendStone,
                                rare: sectText.rares[ascendRare] || t('七彩莲'),
                                cnt: ascendRareCount,
                                have: ownedAscendRare,
                              },
                            )}
                          </span>
                        </div>
                        <Button
                          size='small'
                          theme='solid'
                          type='warning'
                          icon={<Sparkles size={12} />}
                          data-testid={`ascend-gear-${gear.id}`}
                          disabled={busy || !canAscend}
                          onClick={() => handleAscend(gear.id)}
                        >
                          {t('灵宝蜕仙')}
                        </Button>
                      </div>
                    )}
                    {enchantOpenId === gear.id && (
                      <GearEnchantSelector
                        gear={gear}
                        equipRules={equipRules}
                        forgeLevel={forge}
                        essence={essence}
                        res={res}
                        rare={rare}
                        busy={busy}
                        onEnchant={handleEnchant}
                        testIdPrefix='forge'
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <h5 className='cv-title'>{t('五行套装一览')}</h5>
          <div className='eq-sets-ref'>
            {sets.map((rule) => (
              <div key={rule.element} className='eq-set-ref-item'>
                <strong>
                  <span className={`eq-el-badge is-el${rule.element}`}>
                    {elementText[rule.element]}
                  </span>{' '}
                  {setNames[rule.element]}
                </strong>
                <span>
                  {t('2件：{{mods}}', {
                    mods: formatModsText(rule.two, t).join(' · '),
                  })}
                </span>
                <span>
                  {t('4件：{{mods}}', {
                    mods: formatModsText(rule.four, t).join(' · '),
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'refine' && (
        <div className='cv-forge' data-testid='forge-refine-panel'>
          <div className='cv-summary'>
            <span>
              {t('器室')} {t('{{n}} 级', { n: forge })}：
              {t('法宝最多祭炼到 +{{n}}', { n: forgeRefineCap })}
            </span>
            <span>
              {t(
                '戴着的法宝祭炼加成：生命 +{{hp}} · 护体 +{{block}} · 力量 +{{str}}',
                {
                  hp: bonus.hp,
                  block: bonus.block,
                  str: bonus.strength,
                },
              )}
            </span>
          </div>
          <p className='jn-muted'>
            {t(
              '只有戴着的法宝才算；失败只损失材料、不掉级，每失败一次下一次成功率 +{{n}}%，成了以后清零。锋路法宝给的力量合计最多 {{max}} 点',
              { n: rules.bless, max: rules.strength_max },
            )}
          </p>
          {forge === 0 && (
            <p className='cv-hint'>{t('先在洞府开辟器室，才能祭炼法宝')}</p>
          )}
          <div className='cv-relics'>
            {relics.map((id) => {
              const kind = rules.kinds?.[id] || 'vital';
              const level = hero.refine?.[id] || 0;
              const next = level + 1;
              const step = steps[level];
              const bless = hero.bless?.[id] || 0;
              const worn = wornRelics.includes(id);
              const maxed = level >= steps.length;
              const locked = !maxed && next > forge;
              const shortRare = step?.rare && (rare?.[step.rare] || 0) < 1;
              const flashing = flash?.relic === id;
              return (
                <div
                  key={flashing ? `${id}-${flash.key}` : id}
                  className={[
                    'cv-relic',
                    worn ? 'is-worn' : '',
                    flashing
                      ? flash.ok
                        ? 'is-flash-ok'
                        : 'is-flash-fail'
                      : '',
                  ].join(' ')}
                >
                  <div className='cv-relic-head'>
                    <Gem size={16} />
                    <Tooltip content={text.relics[id]?.desc}>
                      <strong>{text.relics[id]?.name}</strong>
                    </Tooltip>
                    {level > 0 && <span className='cv-plus'>+{level}</span>}
                    <Tooltip content={kinds[kind].desc}>
                      <span className={`cv-kind is-${kind}`}>
                        {kinds[kind].name}
                      </span>
                    </Tooltip>
                    {worn && <span className='cv-worn'>{t('佩戴中')}</span>}
                  </div>
                  <p className='cv-room-effect'>
                    {refineEffect(t, rules, kind, level)}
                    {!maxed && kind !== 'edge' && (
                      <span className='cv-next'>
                        {' → '}
                        {refineEffect(t, rules, kind, next)}
                      </span>
                    )}
                  </p>
                  {maxed ? (
                    <span className='jn-muted'>{t('已祭炼圆满')}</span>
                  ) : locked ? (
                    <span className='jn-muted'>
                      {t('器室 {{n}} 级才能祭炼到 +{{n}}', { n: next })}
                    </span>
                  ) : (
                    <div className='cv-room-foot'>
                      <span className='cv-cost-line'>
                        <CostChips cost={step.cost} have={res} />
                        {step.rare && (
                          <span
                            className={`sc-chip is-rare${shortRare ? ' is-short' : ''}`}
                          >
                            <Flame size={13} />
                            {sectText.rares[step.rare]} × 1
                          </span>
                        )}
                        <span className='cv-chance'>
                          {t('成功率 {{n}}%', {
                            n: Math.min(step.chance + bless, 100),
                          })}
                          {bless > 0 && (
                            <em>{t('（祝福 +{{n}}%）', { n: bless })}</em>
                          )}
                        </span>
                      </span>
                      <Button
                        size='small'
                        theme='solid'
                        disabled={
                          busy || shortRare || !canAfford(step.cost, res)
                        }
                        onClick={() => refine(id)}
                      >
                        {t('祭炼')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default Forge;
