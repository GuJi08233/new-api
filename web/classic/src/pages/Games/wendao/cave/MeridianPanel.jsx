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
import { Button, Checkbox } from '@douyinfe/semi-ui';
import { Lock, RotateCcw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CostChips, useSectText } from '../../sect/parts';
import { useWendaoConfirm } from '../confirm';
import { activeModsList } from '../doufa/text';

// 奇经八脉星图节点坐标(360 × 250 画布)与连线：中轴任督，内环冲带，外环四脉。
const NODE_LAYOUT = {
  du: { x: 180, y: 40, short: '督' },
  ren: { x: 180, y: 210, short: '任' },
  chong: { x: 100, y: 125, short: '冲' },
  dai: { x: 260, y: 125, short: '带' },
  yangqiao: { x: 58, y: 60, short: '阳跷' },
  yinqiao: { x: 302, y: 60, short: '阴跷' },
  yangwei: { x: 58, y: 190, short: '阳维' },
  yinwei: { x: 302, y: 190, short: '阴维' },
};

const CHANNELS = [
  ['du', 'chong'],
  ['du', 'dai'],
  ['chong', 'ren'],
  ['dai', 'ren'],
  ['du', 'ren'],
  ['chong', 'dai'],
  ['yangqiao', 'du'],
  ['yangqiao', 'chong'],
  ['yinqiao', 'du'],
  ['yinqiao', 'dai'],
  ['yangwei', 'chong'],
  ['yangwei', 'ren'],
  ['yinwei', 'dai'],
  ['yinwei', 'ren'],
];

const getMeridianMeta = (t) => ({
  ren: {
    name: t('任脉'),
    title: t('归元'),
    desc: t('固本培元，滋养丹田气海，增厚生命并加快回灵'),
  },
  du: {
    name: t('督脉'),
    title: t('贯阳'),
    desc: t('贯通诸阳之海，凌厉锋芒，提升伤害与近战范围'),
  },
  chong: {
    name: t('冲脉'),
    title: t('疾行'),
    desc: t('经脉奔涌如潮，步法灵动，提升移速并缩减身法冷却'),
  },
  dai: {
    name: t('带脉'),
    title: t('护心'),
    desc: t('束带固守周身，缩减法宝冷却并在高重凝出护心真气'),
  },
  yangqiao: {
    name: t('阳跷'),
    title: t('剑锋'),
    desc: t('攻伐专精之脉，强化伤害与法宝冷却，二重起额外穿透'),
  },
  yinqiao: {
    name: t('阴跷'),
    title: t('灵潮'),
    desc: t('术法专精之脉，大幅缩减法术冷却并加速灵力回复'),
  },
  yangwei: {
    name: t('阳维'),
    title: t('镇岳'),
    desc: t('镇岳御兽之脉，厚植体魄与伤害，并增幅出战灵兽力道'),
  },
  yinwei: {
    name: t('阴维'),
    title: t('天悟'),
    desc: t('洞彻造化之脉，提升自然闭关修为速度与器室锻造高品福缘'),
  },
});

function formatMeridianLevelEffects(t, spec, levelIdx) {
  const parts = [];
  const mods = spec.level_mods?.[levelIdx];
  if (mods?.vigor) parts.push(t('生命 +{{n}}', { n: mods.vigor }));
  parts.push(...activeModsList(mods, t));
  const beastPct = spec.beast_pct?.[levelIdx] || 0;
  if (beastPct > 0) parts.push(t('出战灵兽力道 +{{n}}%', { n: beastPct }));
  const cultPct = spec.cultivate_pct?.[levelIdx] || 0;
  if (cultPct > 0) parts.push(t('自然闭关 +{{n}}%', { n: cultPct }));
  const luckPct = spec.forge_luck_pct?.[levelIdx] || 0;
  if (luckPct > 0) parts.push(t('锻造高品福缘 +{{n}}%', { n: luckPct }));
  return parts;
}

function formatSummaryEffects(t, summary) {
  if (!summary) return [];
  const parts = [];
  if (summary.mods?.vigor)
    parts.push(t('生命 +{{n}}', { n: summary.mods.vigor }));
  parts.push(...activeModsList(summary.mods, t));
  if (summary.beast_pct > 0) {
    parts.push(t('出战灵兽力道 +{{n}}%', { n: summary.beast_pct }));
  }
  if (summary.cultivate_pct > 0) {
    parts.push(t('自然闭关 +{{n}}%', { n: summary.cultivate_pct }));
  }
  if (summary.forge_luck_pct > 0) {
    parts.push(t('锻造高品福缘 +{{n}}%', { n: summary.forge_luck_pct }));
  }
  return parts;
}

const renderPips = (level, maxLevel) =>
  Array.from({ length: maxLevel }, (_, idx) => (idx < level ? '●' : '○')).join(
    ' ',
  );

// 奇经八脉星图面板：水墨星盘交互、单脉贯通与散功重修(返还全部器魂)。
const MeridianPanel = React.memo(function MeridianPanel({
  info,
  hero,
  res,
  pills,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const sectText = useSectText();
  const confirm = useWendaoConfirm();
  const rules = info?.meridian;
  const specs = rules?.specs || [];
  const maxLevel = rules?.max_level ?? 3;
  const resetStone = rules?.reset_stone ?? 100;
  const resetPillKey = rules?.reset_pill || 'marrow';

  const meta = getMeridianMeta(t);
  const levels = hero?.meridians || hero?.meridian_summary?.levels || {};
  const summary = hero?.meridian_summary || {
    levels,
    total_levels: Object.values(levels).reduce((s, n) => s + (n || 0), 0),
    max_levels: specs.length * maxLevel,
    spent_essence: 0,
    mods: {},
    cultivate_pct: 0,
    beast_pct: 0,
    forge_luck_pct: 0,
  };

  const [selectedId, setSelectedId] = useState(() => specs[0]?.id || 'ren');
  const [usePill, setUsePill] = useState(false);

  if (!specs.length) {
    return <p className='jn-muted'>{t('奇经八脉规则尚未就绪')}</p>;
  }

  const selected = specs.find((s) => s.id === selectedId) || specs[0];
  const selMeta = meta[selected.id] || {
    name: selected.id,
    title: '',
    desc: '',
  };
  const selLevel = levels[selected.id] || 0;
  const realm = hero?.realm ?? 0;
  const essence = hero?.essence ?? 0;
  const stone = res?.stone ?? 0;
  const marrowCount = pills?.[resetPillKey] ?? 0;
  const effectiveUsePill = usePill && marrowCount > 0;

  const selLocked = realm < selected.min_realm;
  const selMaxed = selLevel >= maxLevel;
  const nextCost = !selMaxed ? selected.costs?.[selLevel] : null;
  const canAffordOpen =
    Boolean(nextCost) &&
    stone >= (nextCost.stone || 0) &&
    essence >= (nextCost.essence || 0);

  const summaryChips = formatSummaryEffects(t, summary);
  const canReset =
    summary.total_levels > 0 &&
    (effectiveUsePill ? marrowCount >= 1 : stone >= resetStone);

  const handleOpen = async () => {
    if (busy || selLocked || selMaxed || !canAffordOpen) return;
    await act('open_meridian', {
      item: selected.id,
      ...(info.cave_quotes && { expected_level: selLevel }),
    });
  };

  const handleReset = () => {
    if (busy || !canReset) return;
    const snapshot = Object.fromEntries(
      Object.entries(levels).filter(([, level]) => level > 0),
    );
    const costLabel = effectiveUsePill
      ? t('1 颗洗髓丹（免灵石）')
      : t('{{n}} 灵石', { n: resetStone });
    confirm({
      title: t('散功重修'),
      content: t(
        '将清空当前已贯通的全部 {{levels}} 重经脉，消耗 {{cost}}，并全额返还已投入的 {{essence}} 器魂。是否继续？',
        {
          levels: summary.total_levels,
          cost: costLabel,
          essence: summary.spent_essence,
        },
      ),
      okText: t('确认散功'),
      okType: 'danger',
      onOk: () =>
        act('reset_meridians', {
          use_pill: effectiveUsePill,
          ...(info.cave_quotes && { expected_meridians: snapshot }),
        }),
    });
  };

  const dantianGlow = Math.min(
    1,
    summary.total_levels / Math.max(summary.max_levels || 24, 1),
  );

  return (
    <div className='mr-panel' data-testid='meridian-panel'>
      <p className='jn-muted'>
        {t(
          '引器魂与灵石贯通奇经八脉，可随时散功重修并全额返还已投入的器魂；经脉加成仅在历练中生效，带不进九幽秘境',
        )}
      </p>

      {/* 总览条 */}
      <div className='cv-summary mr-summary' data-testid='meridian-summary'>
        <div className='mr-summary-top'>
          <strong className='mr-summary-title'>
            <Sparkles size={14} aria-hidden />
            {t('周天脉象')}
          </strong>
          <span className='mr-summary-count na-tabular-nums'>
            {t('已贯通 {{n}} / {{max}} 重', {
              n: summary.total_levels,
              max: summary.max_levels,
            })}
          </span>
          <span className='mr-summary-ess na-tabular-nums'>
            {t('器魂 {{have}} · 已投 {{spent}}', {
              have: essence,
              spent: summary.spent_essence,
            })}
          </span>
        </div>
        {summaryChips.length > 0 ? (
          <div className='mr-chips'>
            {summaryChips.map((chip) => (
              <span key={chip} className='mr-chip'>
                {chip}
              </span>
            ))}
          </div>
        ) : (
          <span className='jn-muted'>
            {t('尚未贯通任何经脉，点击星图节点开始行气冲关')}
          </span>
        )}
      </div>

      {/* 奇经八脉水墨星图 */}
      <div className='mr-chart-wrap'>
        <svg
          className='mr-chart'
          viewBox='0 0 360 250'
          role='img'
          aria-label={t('奇经八脉星图')}
          data-testid='meridian-star-chart'
        >
          <defs>
            <radialGradient id='mr-dantian-bg' cx='50%' cy='50%' r='50%'>
              <stop offset='0%' stopColor='#d9a441' stopOpacity='0.34' />
              <stop offset='55%' stopColor='#b83b2e' stopOpacity='0.12' />
              <stop offset='100%' stopColor='#b83b2e' stopOpacity='0' />
            </radialGradient>
          </defs>

          {/* 同心水墨星轨 */}
          <circle
            cx='180'
            cy='125'
            r='108'
            className='mr-orbit is-outer'
            fill='none'
          />
          <circle
            cx='180'
            cy='125'
            r='72'
            className='mr-orbit is-inner'
            fill='none'
          />
          <circle
            cx='180'
            cy='125'
            r={24 + dantianGlow * 14}
            fill='url(#mr-dantian-bg)'
          />

          {/* 脉络连线 */}
          {CHANNELS.map(([a, b]) => {
            const pA = NODE_LAYOUT[a];
            const pB = NODE_LAYOUT[b];
            const lvA = levels[a] || 0;
            const lvB = levels[b] || 0;
            const cls =
              lvA > 0 && lvB > 0
                ? 'mr-channel is-linked'
                : lvA > 0 || lvB > 0
                  ? 'mr-channel is-lit'
                  : 'mr-channel';
            return (
              <line
                key={`${a}-${b}`}
                x1={pA.x}
                y1={pA.y}
                x2={pB.x}
                y2={pB.y}
                className={cls}
              />
            );
          })}

          {/* 中宫丹田印 */}
          <g className='mr-dantian'>
            <circle cx='180' cy='125' r='16' className='mr-dantian-ring' />
            <text
              x='180'
              y='129'
              textAnchor='middle'
              className='mr-dantian-txt'
            >
              {t('丹田')}
            </text>
          </g>

          {/* 八脉星位节点 */}
          {specs.map((spec) => {
            const pos = NODE_LAYOUT[spec.id];
            if (!pos) return null;
            const lv = levels[spec.id] || 0;
            const locked = realm < spec.min_realm;
            const isSelected = spec.id === selected.id;
            const nodeCls = [
              'mr-node',
              spec.tier === 1 ? 'is-high' : 'is-base',
              locked ? 'is-locked' : '',
              lv > 0 ? 'is-open' : '',
              lv >= maxLevel ? 'is-max' : '',
              isSelected ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <g
                key={spec.id}
                className={nodeCls}
                transform={`translate(${pos.x}, ${pos.y})`}
                role='button'
                tabIndex={0}
                aria-label={`${meta[spec.id]?.name || spec.id} ${lv}/${maxLevel}`}
                data-testid={`meridian-node-${spec.id}`}
                onClick={() => setSelectedId(spec.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(spec.id);
                  }
                }}
              >
                {isSelected && (
                  <circle r='24' className='mr-node-halo' fill='none' />
                )}
                <circle r='18' className='mr-node-disc' />
                <text y='4' textAnchor='middle' className='mr-node-label'>
                  {pos.short}
                </text>
                <text y='31' textAnchor='middle' className='mr-node-pips'>
                  {locked ? t('锁') : renderPips(lv, maxLevel)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 选中经脉详情与一键贯通 */}
      <div className='mr-detail' data-testid='meridian-detail'>
        <div className='mr-detail-head'>
          <div className='mr-detail-title'>
            <strong>
              {selMeta.name} · {selMeta.title}
            </strong>
            <span
              className={`mr-tier-badge ${selected.tier === 1 ? 'is-high' : ''}`}
            >
              {selected.tier === 1 ? t('高阶专精') : t('通用四脉')}
            </span>
          </div>
          <span
            className='mr-detail-pips na-tabular-nums'
            data-testid='meridian-detail-pips'
          >
            {renderPips(selLevel, maxLevel)}{' '}
            {t('{{lv}}/{{max}} 重', { lv: selLevel, max: maxLevel })}
          </span>
        </div>
        <p className='cv-room-desc'>{selMeta.desc}</p>

        <div className='mr-levels'>
          {Array.from({ length: maxLevel }, (_, idx) => {
            const lvNum = idx + 1;
            const achieved = selLevel >= lvNum;
            const isNext = selLevel === idx;
            const effs = formatMeridianLevelEffects(t, selected, idx);
            return (
              <div
                key={lvNum}
                className={`mr-level-row ${achieved ? 'is-done' : ''} ${isNext ? 'is-next' : ''}`}
              >
                <span className='mr-level-tag'>
                  {t('第 {{n}} 重', { n: lvNum })}
                </span>
                <span className='mr-level-eff'>{effs.join(' · ')}</span>
              </div>
            );
          })}
        </div>

        <div className='mr-detail-foot'>
          {selLocked ? (
            <span className='mr-lock-note' data-testid='meridian-locked-note'>
              <Lock size={13} aria-hidden />
              {t('境界不足：需达到 {{realm}} 境方可贯通此脉', {
                realm:
                  sectText.realms[selected.min_realm] ||
                  `${selected.min_realm}`,
              })}
            </span>
          ) : selMaxed ? (
            <span className='mr-max-note'>
              {t('此脉已修至圆满（{{max}}/{{max}} 重）', { max: maxLevel })}
            </span>
          ) : (
            <>
              <div className='mr-cost-preview'>
                <CostChips cost={{ stone: nextCost.stone }} have={res} />
                <span
                  className={`mr-ess-chip na-tabular-nums ${essence < nextCost.essence ? 'is-short' : ''}`}
                >
                  {t('器魂 {{need}}（余 {{have}}）', {
                    need: nextCost.essence,
                    have: essence,
                  })}
                </span>
              </div>
              <Button
                size='small'
                theme='solid'
                disabled={busy || !canAffordOpen}
                data-testid='meridian-open-btn'
                onClick={handleOpen}
              >
                {t('贯通此脉')}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 八脉快捷列表 */}
      <div className='mr-grid'>
        {specs.map((spec) => {
          const itemMeta = meta[spec.id] || { name: spec.id, title: '' };
          const lv = levels[spec.id] || 0;
          const locked = realm < spec.min_realm;
          const isSelected = spec.id === selected.id;
          return (
            <button
              type='button'
              key={spec.id}
              className={`mr-card ${isSelected ? 'is-selected' : ''} ${locked ? 'is-locked' : ''} ${lv > 0 ? 'is-open' : ''}`}
              data-testid={`meridian-card-${spec.id}`}
              onClick={() => setSelectedId(spec.id)}
            >
              <div className='mr-card-top'>
                <strong>
                  {itemMeta.name}·{itemMeta.title}
                </strong>
                <span className='mr-card-pips na-tabular-nums'>
                  {renderPips(lv, maxLevel)}
                </span>
              </div>
              <span className='mr-card-sub'>
                {locked
                  ? t('需{{realm}}境', {
                      realm:
                        sectText.realms[spec.min_realm] || `${spec.min_realm}`,
                    })
                  : lv > 0
                    ? formatMeridianLevelEffects(t, spec, lv - 1).join(' · ')
                    : formatMeridianLevelEffects(t, spec, 0).join(' · ')}
              </span>
            </button>
          );
        })}
      </div>

      {/* 散功重修 */}
      <div className='mr-reset-bar' data-testid='meridian-reset-bar'>
        <div className='mr-reset-info'>
          <Checkbox
            checked={effectiveUsePill}
            disabled={busy || marrowCount < 1}
            onChange={(e) => setUsePill(e.target.checked)}
          >
            {t('使用洗髓丹重修（剩 {{n}}，免灵石）', { n: marrowCount })}
          </Checkbox>
          <span className='jn-muted na-tabular-nums'>
            {effectiveUsePill
              ? t('本次消耗 1 颗洗髓丹，返还 {{n}} 器魂', {
                  n: summary.spent_essence,
                })
              : t('本次消耗 {{stone}} 灵石，返还 {{ess}} 器魂', {
                  stone: resetStone,
                  ess: summary.spent_essence,
                })}
          </span>
        </div>
        <Button
          size='small'
          type='danger'
          icon={<RotateCcw size={13} />}
          disabled={busy || !canReset}
          data-testid='meridian-reset-btn'
          onClick={handleReset}
        >
          {t('散功重修（返还全部器魂）')}
        </Button>
      </div>
    </div>
  );
});

export default MeridianPanel;
