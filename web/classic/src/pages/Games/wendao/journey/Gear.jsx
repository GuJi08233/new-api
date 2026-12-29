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

import React, { useCallback, useContext, useMemo, useState } from 'react';
import { Button, Tooltip } from '@douyinfe/semi-ui';
import {
  Anvil,
  Bookmark,
  ChevronDown,
  FlaskConical,
  Footprints,
  Gem,
  Hammer,
  KeyRound,
  Layers,
  RefreshCw,
  Save,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trash2,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDungeonText } from '../../dungeon/parts';
import { CostChips, canAfford } from '../../sect/parts';
import { RESOURCES } from '../../sect/text';
import {
  EQUIP_SET_RULES,
  EQUIP_SLOTS,
  MAX_GEAR_ENHANCE,
  computeGearScore,
  enhanceGearCost,
  formatGearAffix,
  gearDisplayName,
  gearModDiff,
  getEquipElementText,
  getEquipQualityText,
  getEquipSetNames,
  getEquipSlotText,
  getRefineKindText,
  indexGearBag,
  refineEffect,
} from '../cave/text';
import {
  BatchDismantlePanel,
  dismantleBonusPct,
  GearEnchantBadge,
  GearEnchantSelector,
  GearInheritPanel,
} from '../cave/Forge';
import { WendaoContext } from '../store';
import '../cave/cave.css';
import {
  activeModsList,
  getBeastNames,
  getSkillNames,
  getWeaponNames,
} from '../doufa/text';
import BuildWorkbench from './BuildWorkbench';
import {
  bounded,
  buildPresetBlocker,
  buildPresetName,
} from './build_workbench';
import ArtifactComparePanel from './ArtifactComparePanel';
import ForgePityBar from './ForgePityBar';
import GearAdvisorPanel from './GearAdvisorPanel';
import { gearAdvisorView, gearPageBag, readableGear } from './gear_advisor';
import GearRatingCard from './GearRatingCard';
import TransmogCodexPanel from './TransmogCodexPanel';
import { readGearField } from './transmog_advisor';
import { getKeyText } from './text';

const SLOT_ICONS = {
  weapon_charm: Swords,
  robe: Shield,
  pendant: Sparkles,
  boots: Footprints,
};

const MAX_BUILD_PRESETS = 3;
const MAX_BUILD_PRESET_NAME = 12;

const formatModTags = (mods, t) => {
  if (!mods) return [];
  const tags = [];
  if (mods.vigor) tags.push(t('生命 +{{n}}', { n: mods.vigor }));
  tags.push(...activeModsList(mods, t));
  return tags;
};

// 本命法器(四槽位 + 五行套装 + 行囊) + 旧法宝祭炼与丹符；出战武器另在世界配置。
const Gear = React.memo(function Gear({
  info: journeyInfo,
  hero: snapshot,
  res: resources,
  rare,
  busy,
  act,
  onGo,
  onEquip,
  onPractice,
  initialSelection,
}) {
  const { t } = useTranslation();
  const text = useDungeonText();
  const shell = useContext(WendaoContext);
  const hero = snapshot ?? {};
  const { view, codex, rating } = useMemo(
    () => ({
      view: readGearField(snapshot, 'transmog'),
      codex: readGearField(snapshot, 'affix_codex'),
      rating: readGearField(snapshot, 'gear_rating'),
    }),
    [snapshot],
  );
  // The wardrobe and all cost checks on this page share one balance snapshot.
  const res = useMemo(() => {
    if (!resources || typeof resources !== 'object') return null;
    const stock = {};
    for (const key of RESOURCES) {
      const amount = readGearField(resources, key);
      if (amount !== undefined)
        stock[key] =
          Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
    }
    return stock;
  }, [resources]);
  const info = journeyInfo ?? {};
  const effectiveRare = rare ?? shell?.heroState?.rare;
  const [workbenchOpen, setWorkbenchOpen] = useState(Boolean(initialSelection));
  const [slotFilter, setSlotFilter] = useState('all');
  const [presetNames, setPresetNames] = useState({});
  const [bulkGrade, setBulkGrade] = useState(0);
  const [enchantOpenId, setEnchantOpenId] = useState(null);

  const refineRules = info.refine;
  const equipRules = info.equip;
  const refineKinds = refineRules ? getRefineKindText(t, refineRules) : null;
  const slotText = getEquipSlotText(t);
  const qualityText = getEquipQualityText(t);
  const elementText = getEquipElementText(t);
  const setNames = getEquipSetNames(t);
  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);
  const beastNames = getBeastNames(t);

  const refineBonus = hero.refine_bonus;
  const relicBonusMap = Object.fromEntries(
    bounded(hero.relic_bonuses, 8)
      .filter(Boolean)
      .map((item) => [item.id, item]),
  );
  const hasRefineBonus =
    refineBonus &&
    (refineBonus.hp > 0 || refineBonus.block > 0 || refineBonus.strength > 0);

  const gearBag = useMemo(() => gearPageBag(hero.gear_bag), [hero.gear_bag]);
  const equipMap = hero.equip || {};
  const equipSummary = hero.equip_summary || {
    equipped: {},
    sets: [],
    total_mods: {},
  };
  const essence = hero.essence || 0;
  const forgeLevel = hero.cave?.forge || 0;
  const maxBag = equipRules?.max_bag || 40;
  const maxEnhance = equipRules?.max_enhance ?? MAX_GEAR_ENHANCE;
  const equipScore = equipSummary.score || 0;
  const equippedBySlot = {};
  for (const s of EQUIP_SLOTS) {
    const fromSummary = equipSummary.equipped?.[s];
    if (readableGear(fromSummary) && fromSummary.slot === s) {
      equippedBySlot[s] = fromSummary;
    } else if (equipMap[s]) {
      const found = gearBag.find((g) => g.id === equipMap[s]);
      if (found?.slot === s) equippedBySlot[s] = found;
    }
  }
  const equippedIds = new Set(
    Object.values(equippedBySlot)
      .filter(Boolean)
      .map((g) => g.id),
  );
  const gearById = indexGearBag(gearBag);
  const buildPresets = Array.isArray(hero.build_presets)
    ? hero.build_presets.slice(0, MAX_BUILD_PRESETS)
    : [];
  const presetGearIds = new Set();
  for (const preset of buildPresets) {
    if (
      !preset?.equip ||
      typeof preset.equip !== 'object' ||
      Array.isArray(preset.equip)
    )
      continue;
    for (const gid of Object.values(preset.equip)) {
      if (Number.isSafeInteger(gid) && gid > 0) presetGearIds.add(gid);
    }
  }
  const beastById = new Map(
    bounded(hero.beasts, 4)
      .filter(Boolean)
      .map((b) => [b.id, b]),
  );
  const dismantleBonus = dismantleBonusPct(hero);
  const maxPresetName = info.max_build_preset_name || MAX_BUILD_PRESET_NAME;
  const totalEquipTags = formatModTags(equipSummary.total_mods, t);
  const activeSets = Array.isArray(equipSummary.sets)
    ? equipSummary.sets.filter(
        (set) =>
          Number.isInteger(set?.element) &&
          set.element >= 0 &&
          set.element < EQUIP_SET_RULES.length &&
          (set.pieces === 2 || set.pieces === 4),
      )
    : [];

  const equip = useCallback((id) => act('equip_gear', { index: id }), [act]);

  const handleSavePreset = async (idx, existingName) => {
    const raw =
      presetNames[idx] !== undefined ? presetNames[idx] : existingName || '';
    const trimmed = raw.trim().slice(0, maxPresetName);
    await act('save_build_preset', { index: idx, name: trimmed });
  };

  const handleEnchant = async (gearId, enchantKey) => {
    const resData = await act('enchant_gear', {
      index: gearId,
      option: enchantKey,
    });
    if (resData !== undefined) {
      setEnchantOpenId(null);
    }
  };

  const visibleBag = gearBag
    .filter((g) => slotFilter === 'all' || g.slot === slotFilter)
    .sort((a, b) => {
      const aEq = equippedIds.has(a.id) ? 1 : 0;
      const bEq = equippedIds.has(b.id) ? 1 : 0;
      if (aEq !== bEq) return bEq - aEq;
      if (a.quality !== b.quality) return b.quality - a.quality;
      return b.id - a.id;
    });

  const potionEffects = {
    heal: t('本场生命上限 +20'),
    fire: t('本场伤害 +10%'),
    strength: t('本场伤害 +10%'),
    iron: t('开局护心 +1，抵挡一次伤害'),
    weakness: t('本场敌人伤害降低 10%'),
    swift: t('本场移速 +8%，身法冷却缩短 5%'),
    energy: t('本场灵力回复 +25%'),
  };
  const keys = getKeyText(t);
  const wornRelics = Array.isArray(hero.worn) ? hero.worn : [];
  const relics = Array.isArray(hero.relics) ? hero.relics : [];
  const full = wornRelics.length >= hero.relic_slots;
  const toggle = (id) => {
    const worn = wornRelics.includes(id)
      ? wornRelics.filter((relic) => relic !== id)
      : [...wornRelics, id];
    act('wear', { relics: worn });
  };
  const potions = Object.entries(hero.potions ?? {}).filter(([, n]) => n > 0);
  const owned = Object.entries(hero.keys ?? {}).filter(([, n]) => n > 0);

  return (
    <div className='jn-gear'>
      <GearAdvisorPanel
        {...gearAdvisorView({ hero, info, res, rare: effectiveRare })}
      />
      <button
        type='button'
        className='wb-toggle'
        data-testid='workbench-toggle'
        aria-expanded={workbenchOpen}
        onClick={() => setWorkbenchOpen((open) => !open)}
      >
        <SlidersHorizontal size={16} aria-hidden />
        {t('wendao.workbench.title')}
        <ChevronDown size={16} aria-hidden />
      </button>
      {workbenchOpen && (
        <BuildWorkbench
          info={info}
          hero={hero}
          busy={busy}
          act={act}
          onEquip={onEquip}
          onPractice={onPractice}
          initialSelection={initialSelection}
        />
      )}
      <TransmogCodexPanel
        view={view}
        codex={codex}
        stone={res?.stone}
        busy={busy || !!hero.battle}
        act={act}
      />
      <div className='eq-section' data-testid='build-presets-section'>
        <div className='jn-gear-head'>
          <h5 className='inline-flex items-center gap-1.5'>
            <Layers size={15} aria-hidden />
            {t('流派配装方案')}
          </h5>
          <span className='jn-muted na-tabular-nums'>
            {t('已存 {{have}} / {{max}}', {
              have: buildPresets.filter(Boolean).length,
              max: MAX_BUILD_PRESETS,
            })}
          </span>
        </div>
        <p className='jn-muted'>
          {t(
            '一键保存或切换本命法器、出战武器、法术与灵兽组合；被方案引用的法器将受「方案保护」，不会被批量熔炼误删。',
          )}
        </p>
        <div
          className='grid grid-cols-1 gap-2 sm:grid-cols-3'
          data-testid='build-presets-bar'
        >
          {Array.from({ length: MAX_BUILD_PRESETS }, (_, idx) => {
            const preset = buildPresets[idx] || null;
            const name = buildPresetName(preset?.name);
            const slotLabel = name || t('方案 {{n}}', { n: idx + 1 });
            const inputVal = presetNames[idx] ?? name;
            const ownedGearCount = EQUIP_SLOTS.filter(
              (slot) => gearById.get(preset?.equip?.[slot])?.slot === slot,
            ).length;
            const weaponsLabel = bounded(preset?.weapons, 2)
              .filter(
                (w) => typeof w === 'string' && Object.hasOwn(weaponNames, w),
              )
              .map((w) => weaponNames[w])
              .join(' / ');
            const skillLabel =
              typeof preset?.skill === 'string' &&
              Object.hasOwn(skillNames, preset.skill)
                ? skillNames[preset.skill]
                : '';
            const blocker = buildPresetBlocker(preset, hero);
            const hasBeast =
              Number.isSafeInteger(preset?.beast) && preset.beast > 0;
            const beastObj = beastById.get(preset?.beast);
            const beastLabel = hasBeast
              ? (typeof beastObj?.name === 'string' && beastObj.name) ||
                (typeof beastObj?.kind === 'string' &&
                  Object.hasOwn(beastNames, beastObj.kind) &&
                  beastNames[beastObj.kind]) ||
                t('灵兽 #{{id}}', { id: preset.beast })
              : t('无灵兽');
            return (
              <div
                key={idx}
                className={`eq-card ${preset ? '' : 'is-empty'}`}
                data-testid={`build-preset-slot-${idx}`}
              >
                <div className='eq-card-head'>
                  <Bookmark size={13} aria-hidden />
                  <strong>{slotLabel}</strong>
                  <span className='cv-worn'>
                    {preset
                      ? t('法器 {{n}}/4', { n: ownedGearCount })
                      : t('空槽位')}
                  </span>
                </div>
                {preset ? (
                  <div className='flex flex-col gap-1 text-xs'>
                    {weaponsLabel && (
                      <span className='jn-muted'>
                        {t('武器：{{list}}', { list: weaponsLabel })}
                      </span>
                    )}
                    {skillLabel && (
                      <span className='jn-muted'>
                        {t('法术：{{name}}', { name: skillLabel })}
                      </span>
                    )}
                    <span className='jn-muted'>
                      {t('灵兽：{{name}}', { name: beastLabel })}
                      {blocker === 'patrol' &&
                        ` · ${t('wendao.beastPatrol.patrolling')}`}
                    </span>
                  </div>
                ) : (
                  <span className='jn-muted'>
                    {t('尚未保存配置，点击下方保存当前配装')}
                  </span>
                )}
                <input
                  type='text'
                  value={inputVal}
                  maxLength={maxPresetName}
                  aria-label={t('方案 {{n}} 名称', { n: idx + 1 })}
                  placeholder={t('自定义方案名（选填）')}
                  data-testid={`build-preset-name-${idx}`}
                  className='w-full rounded-md border px-2 py-1 text-xs'
                  style={{
                    borderColor: 'var(--wd-line-2, var(--semi-color-border))',
                    background: 'var(--wd-paper)',
                    color: 'var(--wd-ink)',
                  }}
                  onChange={(e) =>
                    setPresetNames((prev) => ({
                      ...prev,
                      [idx]: e.target.value,
                    }))
                  }
                />
                <div className='eq-card-actions'>
                  <div className='eq-btn-group'>
                    {preset && (
                      <Button
                        size='small'
                        theme='solid'
                        disabled={busy || !!blocker}
                        data-testid={`build-preset-apply-${idx}`}
                        onClick={() =>
                          act('apply_build_preset', { index: idx })
                        }
                      >
                        {t('一键切换')}
                      </Button>
                    )}
                    <Button
                      size='small'
                      theme={preset ? 'light' : 'solid'}
                      icon={<Save size={12} />}
                      disabled={busy}
                      data-testid={`build-preset-save-${idx}`}
                      onClick={() => handleSavePreset(idx, name)}
                    >
                      {t('保存当前配置')}
                    </Button>
                    {preset && (
                      <Button
                        size='small'
                        type='danger'
                        disabled={busy}
                        data-testid={`build-preset-delete-${idx}`}
                        onClick={() =>
                          act('delete_build_preset', { index: idx })
                        }
                      >
                        {t('清除')}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <GearRatingCard rating={rating} />
      {/* The comparison needs the original IDs, including malformed duplicates
          omitted from the display list. */}
      <ArtifactComparePanel hero={hero} info={info} busy={busy} equip={equip} />

      <div className='eq-section' data-testid='gear-equip-section'>
        <div className='jn-gear-head'>
          <h5>
            {t('本命法器（{{have}} / {{max}} · 器魂 {{ess}}）', {
              have: gearBag.length,
              max: maxBag,
              ess: essence,
            })}
            {equipScore > 0 && (
              <span
                className='eq-score-badge na-tabular-nums'
                data-testid='gear-total-score'
              >
                {t('总评分 {{n}}', { n: equipScore })}
              </span>
            )}
          </h5>
          {onGo && forgeLevel > 0 && (
            <Button
              size='small'
              type='tertiary'
              icon={<Hammer size={13} />}
              onClick={() => onGo({ part: 'cave', view: 'forge' })}
            >
              {t('去器室锻造')}
            </Button>
          )}
        </div>
        <p className='jn-muted'>
          {t(
            '穿戴同五行本命法器可激活 2 件与 4 件套装效果，仅在历练斗法中生效，不影响九幽秘境。',
          )}
        </p>

        <ForgePityBar view={hero.forge_pity} busy={busy} act={act} />
        <div className='eq-paperdoll' data-testid='gear-paperdoll'>
          {EQUIP_SLOTS.map((slotKey) => {
            const Icon = SLOT_ICONS[slotKey] || Gem;
            const equipped = equippedBySlot[slotKey];
            if (!equipped) {
              return (
                <div
                  key={slotKey}
                  className='eq-card is-empty'
                  data-testid={`paperdoll-${slotKey}`}
                >
                  <div className='eq-card-head'>
                    <Icon size={14} aria-hidden />
                    <strong>{slotText[slotKey]?.name}</strong>
                  </div>
                  <span className='jn-muted'>{t('未穿戴')}</span>
                </div>
              );
            }
            const eqEnh = equipped.enhance || 0;
            const eqScore = computeGearScore(equipped);
            return (
              <div
                key={slotKey}
                className={`eq-card is-q${equipped.quality}`}
                data-testid={`paperdoll-${slotKey}`}
              >
                <div className='eq-card-head'>
                  <Icon size={14} aria-hidden />
                  <strong>{gearDisplayName(t, equipped)}</strong>
                  {eqEnh > 0 && (
                    <span className='eq-enh-badge na-tabular-nums'>
                      +{eqEnh}
                    </span>
                  )}
                  <span className={`eq-q-badge is-q${equipped.quality}`}>
                    {qualityText[equipped.quality]}
                  </span>
                  <span className={`eq-el-badge is-el${equipped.element}`}>
                    {elementText[equipped.element]}
                  </span>
                  <span className='eq-score-badge na-tabular-nums'>
                    {t('评分 {{n}}', { n: eqScore })}
                  </span>
                  <GearEnchantBadge
                    enchant={equipped.enchant}
                    testId={`paperdoll-enchant-badge-${slotKey}`}
                  />
                </div>
                <div className='eq-base-stat'>
                  {formatGearAffix(t, equipped.base, eqEnh)}
                </div>
                <div className='eq-affixes'>
                  {(equipped.affixes || []).map((af, idx) => (
                    <span key={`${af.stat}-${idx}`} className='eq-affix-tag'>
                      {formatGearAffix(t, af, eqEnh)}
                    </span>
                  ))}
                </div>
                <div className='eq-card-actions'>
                  <Button
                    size='small'
                    theme='light'
                    disabled={busy}
                    onClick={() => act('unequip_gear', { item: slotKey })}
                  >
                    {t('卸下')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {activeSets.length > 0 && (
          <div className='eq-sets-bar' data-testid='gear-active-sets'>
            {activeSets.map((setBonus) => (
              <span
                key={`${setBonus.element}-${setBonus.pieces}`}
                className='eq-set-badge'
              >
                <span className={`eq-el-badge is-el${setBonus.element}`}>
                  {elementText[setBonus.element]}
                </span>
                <strong>
                  {setNames[setBonus.element]}{' '}
                  {t('{{n}}件', { n: setBonus.pieces })}
                </strong>
                <span>{formatModTags(setBonus.mods, t).join(' · ')}</span>
              </span>
            ))}
          </div>
        )}

        {totalEquipTags.length > 0 && (
          <p className='jn-gear-bonus' data-testid='gear-total-mods'>
            {t('本命法器总加成：{{mods}}', {
              mods: totalEquipTags.join(' · '),
            })}
          </p>
        )}

        {gearBag.length > 0 && (
          <>
            <BatchDismantlePanel
              key={[slotFilter, ...equippedIds].join(',')}
              gearBag={gearBag}
              equippedIds={equippedIds}
              presetGearIds={presetGearIds}
              equipRules={equipRules}
              bonusPct={dismantleBonus}
              bulkGrade={bulkGrade}
              setBulkGrade={setBulkGrade}
              busy={busy}
              act={act}
              testIdPrefix='gear'
            />

            <GearInheritPanel
              gearBag={gearBag}
              equippedIds={equippedIds}
              presetGearIds={presetGearIds}
              equipRules={equipRules}
              res={res}
              busy={busy}
              act={act}
              testIdPrefix='gear'
            />

            <div className='eq-filters'>
              <button
                type='button'
                className={`eq-filter-btn ${slotFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setSlotFilter('all')}
              >
                {t('全部')} ({gearBag.length})
              </button>
              {EQUIP_SLOTS.map((slotKey) => (
                <button
                  type='button'
                  key={slotKey}
                  className={`eq-filter-btn ${slotFilter === slotKey ? 'is-active' : ''}`}
                  onClick={() => setSlotFilter(slotKey)}
                >
                  {slotText[slotKey]?.name}
                </button>
              ))}
            </div>
            <div className='eq-bag-list' data-testid='gear-bag-list'>
              {visibleBag.map((gear) => {
                const isEquipped = equippedIds.has(gear.id);
                const isPresetProtected = presetGearIds.has(gear.id);
                const enh = gear.enhance || 0;
                const score = computeGearScore(gear);
                const currentInSlot = equippedBySlot[gear.slot];
                const diffs = isEquipped
                  ? []
                  : gearModDiff(t, gear, currentInSlot);
                const needEss =
                  equipRules?.reforge_essence?.[gear.quality] ?? 10;
                const needStone =
                  equipRules?.reforge_stone?.[gear.quality] ?? 60;
                const canReforge =
                  forgeLevel >= 1 &&
                  essence >= needEss &&
                  (res?.stone || 0) >= needStone;
                const enhMaxed = enh >= maxEnhance;
                const enhCost = enhMaxed
                  ? null
                  : enhanceGearCost(equipRules, gear.quality, enh);
                const canEnhance =
                  !enhMaxed &&
                  forgeLevel >= 1 &&
                  essence >= (enhCost?.essence || 0) &&
                  canAfford(enhCost?.cost, res);
                return (
                  <div
                    key={gear.id}
                    className={`eq-card is-q${gear.quality}`}
                    data-testid={`bag-gear-${gear.id}`}
                  >
                    <div className='eq-card-head'>
                      <strong>{gearDisplayName(t, gear)}</strong>
                      {enh > 0 && (
                        <span className='eq-enh-badge na-tabular-nums'>
                          +{enh}
                        </span>
                      )}
                      <span className={`eq-q-badge is-q${gear.quality}`}>
                        {qualityText[gear.quality]}
                      </span>
                      <span className={`eq-el-badge is-el${gear.element}`}>
                        {elementText[gear.element]}
                      </span>
                      <span className='eq-score-badge na-tabular-nums'>
                        {t('评分 {{n}}', { n: score })}
                      </span>
                      <GearEnchantBadge
                        enchant={gear.enchant}
                        testId={`bag-enchant-badge-${gear.id}`}
                      />
                      {isPresetProtected && (
                        <span
                          className='eq-score-badge'
                          data-testid={`bag-preset-protected-${gear.id}`}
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
                      {(gear.affixes || []).map((af, idx) => (
                        <span
                          key={`${af.stat}-${idx}`}
                          className='eq-affix-tag'
                        >
                          {formatGearAffix(t, af, enh)}
                        </span>
                      ))}
                    </div>
                    {diffs.length > 0 && (
                      <div className='eq-diff-row'>
                        {diffs.map((d) => (
                          <span
                            key={d.stat}
                            className={`eq-diff-chip ${d.positive ? 'is-pos' : 'is-neg'}`}
                          >
                            {d.text}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className='eq-card-actions'>
                      <div className='eq-btn-group'>
                        <Button
                          size='small'
                          theme={isEquipped ? 'light' : 'solid'}
                          disabled={busy}
                          onClick={() =>
                            isEquipped
                              ? act('unequip_gear', { item: gear.slot })
                              : equip(gear.id)
                          }
                        >
                          {isEquipped ? t('卸下') : t('穿戴')}
                        </Button>
                        {!enhMaxed && (
                          <Tooltip
                            content={t(
                              '注灵至 +{{next}}：器魂 {{ess}} · 灵石 {{stone}} · 玄铁 {{ore}}',
                              {
                                next: enh + 1,
                                ess: enhCost.essence,
                                stone: enhCost.cost.stone,
                                ore: enhCost.cost.ore,
                              },
                            )}
                          >
                            <Button
                              size='small'
                              icon={<Zap size={12} />}
                              data-testid={`bag-enhance-${gear.id}`}
                              disabled={busy || !canEnhance}
                              onClick={() =>
                                act('enhance_gear', { index: gear.id })
                              }
                            >
                              {t('注灵强化')}
                            </Button>
                          </Tooltip>
                        )}
                        <Tooltip
                          content={t('洗练：器魂 {{ess}} · 灵石 {{stone}}', {
                            ess: needEss,
                            stone: needStone,
                          })}
                        >
                          <Button
                            size='small'
                            icon={<RefreshCw size={12} />}
                            disabled={busy || !canReforge}
                            onClick={() =>
                              act('reforge_gear', { index: gear.id })
                            }
                          >
                            {t('洗练')}
                          </Button>
                        </Tooltip>
                        <Button
                          size='small'
                          theme='light'
                          icon={<Sparkles size={12} />}
                          data-testid={`gear-enchant-toggle-${gear.id}`}
                          disabled={busy}
                          onClick={() =>
                            setEnchantOpenId((cur) =>
                              cur === gear.id ? null : gear.id,
                            )
                          }
                        >
                          {gear.enchant ? t('更换灵纹') : t('灵纹附魔')}
                        </Button>
                        <Button
                          size='small'
                          type='danger'
                          icon={<Trash2 size={12} />}
                          disabled={busy || isEquipped}
                          onClick={() =>
                            act('dismantle_gear', { index: gear.id })
                          }
                        >
                          {t('熔炼')}
                        </Button>
                      </div>
                    </div>
                    {enchantOpenId === gear.id && (
                      <GearEnchantSelector
                        gear={gear}
                        equipRules={equipRules}
                        forgeLevel={forgeLevel}
                        essence={essence}
                        res={res}
                        rare={effectiveRare}
                        busy={busy}
                        onEnchant={handleEnchant}
                        testIdPrefix='gear'
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className='jn-gear-head'>
        <h5>
          {t('法宝（佩戴 {{worn}} / {{slots}}）', {
            worn: wornRelics.length,
            slots: hero.relic_slots,
          })}
        </h5>
        {onGo && (hero.cave?.forge || 0) > 0 && (
          <Button
            size='small'
            type='tertiary'
            icon={<Anvil size={13} />}
            onClick={() => onGo({ part: 'cave', view: 'forge' })}
          >
            {t('去器室祭炼')}
          </Button>
        )}
      </div>
      <p className='jn-muted'>{t('境界每高一层大境界，多戴一件法宝')}</p>
      <p className='jn-muted'>
        {t(
          '佩戴后的祭炼加成计入历练斗法；出战武器与法术在世界的斗法配置里选择。',
        )}
      </p>
      {hasRefineBonus && (
        <p className='jn-gear-bonus'>
          {t(
            '戴着的法宝祭炼加成：生命 +{{hp}} · 护体 +{{block}} · 力量 +{{str}}',
            {
              hp: refineBonus.hp,
              block: refineBonus.block,
              str: refineBonus.strength,
            },
          )}
        </p>
      )}
      <div className='jn-relics'>
        {relics.map((id) => {
          const worn = wornRelics.includes(id);
          const level = hero.refine?.[id] || 0;
          const kind = refineRules?.kinds?.[id] || 'vital';
          const kindInfo = refineKinds?.[kind];
          const passiveMods = relicBonusMap[id]?.mods;
          const passiveTags = passiveMods
            ? [
                ...(passiveMods.vigor
                  ? [t('生命 +{{n}}', { n: passiveMods.vigor })]
                  : []),
                ...activeModsList(passiveMods, t),
              ]
            : [];
          return (
            <div key={id} className={`jn-relic ${worn ? 'is-worn' : ''}`}>
              <Gem size={16} />
              <div>
                <span className='jn-relic-title'>
                  <Tooltip content={text.relics[id]?.desc}>
                    <strong>{text.relics[id]?.name}</strong>
                  </Tooltip>
                  {level > 0 && <em className='cv-plus'>+{level}</em>}
                  {kindInfo && (
                    <Tooltip content={kindInfo.desc}>
                      <span className={`cv-kind is-${kind}`}>
                        {kindInfo.name}
                      </span>
                    </Tooltip>
                  )}
                </span>
                <span>
                  {refineRules
                    ? refineEffect(t, refineRules, kind, level)
                    : t('祭炼 {{n}} 级', { n: level })}
                </span>
                {passiveTags.length > 0 && (
                  <div className='jn-sheet-bonuses'>
                    {passiveTags.map((tag) => (
                      <span key={tag} className='jn-sheet-bonus-tag'>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <Button
                size='small'
                theme={worn ? 'light' : 'solid'}
                disabled={busy || (!worn && full)}
                onClick={() => toggle(id)}
              >
                {worn ? t('摘下') : t('佩戴')}
              </Button>
            </div>
          );
        })}
      </div>
      <h5>{t('丹符（开战时带 {{n}} 份）', { n: hero.potion_slots })}</h5>
      <p className='jn-muted'>
        {t('开战时按栏位自动消耗丹符并获得本场加成；落败或退走也不退回。')}
      </p>
      {potions.length === 0 ? (
        <p className='jn-muted'>
          {t('行囊里没有丹符，第一次通过一些节点会得到')}
        </p>
      ) : (
        <div className='jn-bag'>
          {potions.map(([id, n]) => (
            <span key={id} className='jn-bag-item' title={potionEffects[id]}>
              <FlaskConical size={14} />
              {text.potions[id]?.name} × {n} · {potionEffects[id]}
            </span>
          ))}
        </div>
      )}
      <h5>{t('丹房炼丹符（丹房 {{n}} 级）', { n: hero.alchemy })}</h5>
      <p className='jn-muted'>
        {t(
          '用库房的资源给主角炼战斗用的丹符，每种最多存 {{n}} 份；宗门丹房与洞府丹室按高的那一级算',
          { n: info.max_potion_stack },
        )}
      </p>
      <div className='jn-recipes'>
        {(info.potion_recipes ?? []).map((recipe) => {
          const locked = hero.alchemy < recipe.alchemy;
          const full =
            (hero.potions?.[recipe.potion] || 0) >= info.max_potion_stack;
          return (
            <div
              key={recipe.potion}
              className={locked ? 'jn-recipe is-locked' : 'jn-recipe'}
            >
              <FlaskConical size={15} />
              <div>
                <strong>{text.potions[recipe.potion]?.name}</strong>
                <span>{potionEffects[recipe.potion]}</span>
              </div>
              {locked ? (
                <span className='jn-muted'>
                  {t('丹房 {{n}} 级', { n: recipe.alchemy })}
                </span>
              ) : (
                <>
                  <CostChips cost={recipe.cost} have={res} />
                  <Button
                    size='small'
                    disabled={busy || full || !canAfford(recipe.cost, res)}
                    onClick={() =>
                      act('craft', { item: recipe.potion, count: 1 })
                    }
                  >
                    {t('炼一份')}
                  </Button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <h5>{t('机缘')}</h5>
      {owned.length === 0 ? (
        <p className='jn-muted'>
          {t('机缘由每章的首领掉落，突破大境界时用掉')}
        </p>
      ) : (
        <div className='jn-bag'>
          {owned.map(([id, n]) => (
            <span
              key={id}
              className='jn-bag-item is-key'
              title={keys[id]?.desc}
            >
              <KeyRound size={14} />
              {keys[id]?.name} × {n}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});

export default Gear;
