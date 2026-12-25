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
import { Button, Tooltip } from '@douyinfe/semi-ui';
import {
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
import {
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

const calcDismantleEssence = (gear, equipRules, tideBonusPct) => {
  const base = equipRules?.dismantle_essence?.[gear.quality] ?? 8;
  const enh = gear.enhance || 0;
  let ess = base + (gear.realm || 0) * 2 + enh * Math.floor(base / 2);
  if (tideBonusPct > 0 && ess > 0) {
    ess = Math.floor((ess * (100 + tideBonusPct) + 50) / 100);
  }
  return ess;
};

// 器室：锻造本命法器、洗练熔炼与旧法宝祭炼三栏切换。
const Forge = ({ info, hero, res, rare, busy, act }) => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const sectText = useSectText();
  const rules = info.refine;
  const equipRules = info.equip;
  const kinds = getRefineKindText(t, rules);
  const slotText = getEquipSlotText(t);
  const qualityText = getEquipQualityText(t);
  const elementText = getEquipElementText(t);
  const setNames = getEquipSetNames(t);
  const catalystText = getEquipCatalystText(t);

  const forge = hero.cave?.forge || 0;
  const gearBag = hero.gear_bag || [];
  const equippedMap = hero.equip || {};
  const equippedIds = new Set(Object.values(equippedMap).filter(Boolean));
  const presetGearIds = new Set();
  for (const preset of hero.build_presets || []) {
    if (!preset?.equip) continue;
    for (const gid of Object.values(preset.equip)) {
      if (gid > 0) presetGearIds.add(gid);
    }
  }
  const essence = hero.essence || 0;
  const tideDismantleBonus =
    hero.tide?.tide?.key === 'iron_vein' ? hero.tide.tide.second_pct || 20 : 0;

  const [tab, setTab] = useState(equipRules ? 'forge_gear' : 'refine');
  const [slot, setSlot] = useState('weapon_charm');
  const [catalyst, setCatalyst] = useState('');
  const [forgedGear, setForgedGear] = useState(null);
  const [reforgeFlash, setReforgeFlash] = useState(null);
  const [lockedAffix, setLockedAffix] = useState({});
  const [flash, setFlash] = useState(null);
  const [bulkGrade, setBulkGrade] = useState(0);
  const [confirmBulk, setConfirmBulk] = useState(false);
  const maxEnhance = equipRules?.max_enhance ?? MAX_GEAR_ENHANCE;

  const bonus = hero.refine_bonus;
  const relics = [
    ...hero.worn,
    ...hero.relics.filter((id) => !hero.worn.includes(id)),
  ];

  const refine = async (relic) => {
    const data = await act('refine', { item: relic });
    if (!data) return;
    const ok = data.events.some((ev) => ev.k === 'hero_refine');
    setFlash({ relic, ok, key: Date.now() });
  };

  const handleForgeGear = async () => {
    const data = await act('forge_gear', { item: slot, option: catalyst });
    if (!data) return;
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

  const handleDismantle = async (gearId) => {
    await act('dismantle_gear', { index: gearId });
  };

  const bulkEligible = gearBag.filter(
    (g) =>
      g.quality <= bulkGrade &&
      !equippedIds.has(g.id) &&
      !presetGearIds.has(g.id),
  );
  const bulkEssencePreview = bulkEligible.reduce(
    (sum, g) => sum + calcDismantleEssence(g, equipRules, tideDismantleBonus),
    0,
  );
  const bulkGradeOptions = [
    { grade: 0, label: t('仅凡品') },
    { grade: 1, label: t('良品及以下') },
    { grade: 2, label: t('上品及以下') },
  ];

  const handleBatchDismantle = async () => {
    if (bulkEligible.length === 0) return;
    const data = await act('batch_dismantle_gear', { grade: bulkGrade });
    if (data !== undefined) {
      setConfirmBulk(false);
    }
  };

  const realmIdx = Math.min(
    Math.max(hero.realm || 0, 0),
    (equipRules?.forge_costs?.length || 1) - 1,
  );
  const forgeCost = equipRules?.forge_costs?.[realmIdx] || {
    stone: 120,
    ore: 60,
  };
  const bagFull = equipRules ? gearBag.length >= equipRules.max_bag : false;
  const shortCatalyst = Boolean(catalyst && (rare?.[catalyst] || 0) < 1);
  const oddsList = equipRules?.odds?.[catalyst] || [];
  const oddsLevelIdx = Math.max(
    0,
    Math.min(forge || 1, oddsList.length || 10) - 1,
  );
  const currentOdds = oddsList[oddsLevelIdx] || [55, 33, 10, 2, 0];

  const sortedBag = [...gearBag].sort((a, b) => {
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
            badge: gearBag.length,
          },
        ]
      : []),
    { key: 'refine', label: t('法宝祭炼') },
  ];

  return (
    <div className='cv-forge'>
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
                have: gearBag.length,
                max: equipRules.max_bag,
              })}
            </span>
          </div>
          {forge === 0 && (
            <p className='cv-hint'>{t('先在洞府开辟器室，才能锻造本命法器')}</p>
          )}
          <div className='eq-slots-pick'>
            {equipRules.slots.map((slotKey) => {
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
            {(equipRules.catalysts || []).map((cat) => {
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
        </div>
      )}

      {tab === 'reforge' && equipRules && (
        <div className='cv-forge' data-testid='forge-reforge-panel'>
          <div className='cv-summary'>
            <span>{t('当前器魂：{{n}}', { n: essence })}</span>
            <span>
              {t('行囊：{{have}} / {{max}}', {
                have: gearBag.length,
                max: equipRules.max_bag,
              })}
            </span>
          </div>
          <p className='jn-muted'>
            {t(
              '注灵强化每次必定成功（最高 +5，每级主副属性 +12%）；2 条及以上副词条可点击词条锁定 1 条再洗练（器魂 +60%、灵石 +50%）。',
            )}
          </p>
          {sortedBag.length > 0 && (
            <div
              className='flex flex-col gap-2 rounded-xl border p-2.5'
              style={{
                borderColor: 'var(--wd-line-2, var(--semi-color-border))',
                background: 'var(--wd-paper-2)',
              }}
              data-testid='forge-bulk-dismantle'
            >
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <strong className='text-xs'>{t('一键批量熔炼')}</strong>
                <div className='eq-filters'>
                  {bulkGradeOptions.map((opt) => (
                    <button
                      type='button'
                      key={opt.grade}
                      data-testid={`forge-bulk-grade-${opt.grade}`}
                      className={`eq-filter-btn ${bulkGrade === opt.grade ? 'is-active' : ''}`}
                      onClick={() => {
                        setBulkGrade(opt.grade);
                        setConfirmBulk(false);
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
                  data-testid='forge-bulk-preview'
                >
                  {bulkEligible.length > 0
                    ? t(
                        '可熔炼 {{count}} 件（预计 +{{ess}} 器魂；自动跳过穿戴中与方案保护）',
                        {
                          count: bulkEligible.length,
                          ess: bulkEssencePreview,
                        },
                      )
                    : t('暂无符合条件的未穿戴、未受方案保护法器')}
                </span>
                {confirmBulk ? (
                  <div className='eq-btn-group'>
                    <Button
                      size='small'
                      type='danger'
                      theme='solid'
                      icon={<Trash2 size={12} />}
                      data-testid='forge-bulk-confirm'
                      disabled={busy || bulkEligible.length === 0}
                      onClick={handleBatchDismantle}
                    >
                      {t('确认熔炼（{{count}}件 · +{{ess}}魂）', {
                        count: bulkEligible.length,
                        ess: bulkEssencePreview,
                      })}
                    </Button>
                    <Button
                      size='small'
                      disabled={busy}
                      data-testid='forge-bulk-cancel'
                      onClick={() => setConfirmBulk(false)}
                    >
                      {t('取消')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    size='small'
                    type='danger'
                    icon={<Trash2 size={12} />}
                    data-testid='forge-bulk-trigger'
                    disabled={busy || bulkEligible.length === 0}
                    onClick={() => setConfirmBulk(true)}
                  >
                    {t('一键批量熔炼')}
                  </Button>
                )}
              </div>
            </div>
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
                const yieldEss = calcDismantleEssence(
                  gear,
                  equipRules,
                  tideDismantleBonus,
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
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <h5 className='cv-title'>{t('五行套装一览')}</h5>
          <div className='eq-sets-ref'>
            {(equipRules.sets || []).map((rule) => (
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
              {t('器室 {{n}} 级：法宝最多祭炼到 +{{n}}', { n: forge })}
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
              const kind = rules.kinds[id] || 'vital';
              const level = hero.refine[id] || 0;
              const next = level + 1;
              const step = rules.steps[level];
              const bless = hero.bless[id] || 0;
              const worn = hero.worn.includes(id);
              const maxed = level >= rules.steps.length;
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
