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

import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import { Clock, Lock, Shield, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CostChips, canAfford, formatLeft, useSectText } from './parts';

const MAX_LEVEL = 5;
const MIN_HALL = 3;

// 八卦方位符，缀于罗盘外环。
const TRIGRAMS = ['☰', '☱', '☲', '☳', '☴', '☵', '☶', '☷'];

// 五行阵势：0 金、1 木、2 水、3 火、4 土。
const STANCES = [
  {
    element: 0,
    key: 'metal',
    char: '金',
    name: '庚金剑阵',
    color: '#b88618',
    soft: 'rgba(184, 134, 24, 0.16)',
  },
  {
    element: 1,
    key: 'wood',
    char: '木',
    name: '乙木生息阵',
    color: '#3d7a5a',
    soft: 'rgba(61, 122, 90, 0.16)',
  },
  {
    element: 2,
    key: 'water',
    char: '水',
    name: '癸水聚灵阵',
    color: '#3e7396',
    soft: 'rgba(62, 115, 150, 0.16)',
  },
  {
    element: 3,
    key: 'fire',
    char: '火',
    name: '离火炼丹阵',
    color: '#b23a2a',
    soft: 'rgba(178, 58, 42, 0.16)',
  },
  {
    element: 4,
    key: 'earth',
    char: '土',
    name: '戊土厚德阵',
    color: '#8a6b44',
    soft: 'rgba(138, 107, 68, 0.18)',
  },
];

// 五行阵眼按正五边形排布在罗盘半径 R=66 上：金(顶)、木(右上)、水(右下)、火(左下)、土(左上)。
const RING_RADIUS = 66;
const CENTER = 120;
const VERTICES = STANCES.map((stance, idx) => {
  const angle = ((-90 + idx * 72) * Math.PI) / 180;
  return {
    ...stance,
    x: Math.round((CENTER + RING_RADIUS * Math.cos(angle)) * 10) / 10,
    y: Math.round((CENTER + RING_RADIUS * Math.sin(angle)) * 10) / 10,
  };
});

// 五芒星连线（隔点相连形成护山五芒阵纹）。
const STAR_EDGES = [
  [0, 2],
  [2, 4],
  [4, 1],
  [1, 3],
  [3, 0],
];

// 外圈五边连线。
const PENTAGON_EDGES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 0],
];

function stanceTitle(element, t) {
  const s = STANCES[element] || STANCES[0];
  return t(s.name);
}

function stanceBonusSummary(element, level, t) {
  const lv = Math.max(1, level);
  switch (element) {
    case 0:
      return t('大比/论剑战力 +{{combat}}% · 历练成功率 +{{mission}}%', {
        combat: 5 * lv,
        mission: 2 * lv,
      });
    case 1:
      return t('灵田产草 +{{herb}}% · 灵田收成 +{{garden}}%', {
        herb: 6 * lv,
        garden: 6 * lv,
      });
    case 2:
      return t('全宗弟子修炼速度 +{{cult}}%', { cult: 6 * lv });
    case 3:
      return t('宗门双倍出丹 +{{double}}% · 洞府丹室品质 +{{quality}}', {
        double: 3 * lv,
        quality: 3 * lv,
      });
    case 4:
      return t('灵石/玄铁产出 +{{prod}}% · 下院产出 +{{outpost}}%', {
        prod: 6 * lv,
        outpost: 4 * lv,
      });
    default:
      return '';
  }
}

function stanceShortEffect(element, level, t) {
  const lv = Math.max(1, level);
  switch (element) {
    case 0:
      return t('战力 +{{c}}% · 历练 +{{m}}%', { c: 5 * lv, m: 2 * lv });
    case 1:
      return t('灵草 +{{h}}% · 收成 +{{g}}%', { h: 6 * lv, g: 6 * lv });
    case 2:
      return t('修炼 +{{c}}%', { c: 6 * lv });
    case 3:
      return t('双丹 +{{d}}% · 品质 +{{q}}', { d: 3 * lv, q: 3 * lv });
    case 4:
      return t('石铁 +{{p}}% · 下院 +{{o}}%', { p: 6 * lv, o: 4 * lv });
    default:
      return '';
  }
}

// 护山大阵事件语句，供宗门大事记与飘字复用（不改动 parts.jsx）。
export function grandArrayEventSentence(ev, t) {
  if (!ev) return '';
  if (ev.k === 'grand_array') {
    return ev.n <= 1
      ? t('开启宗门护山大阵（1 级）')
      : t('宗门护山大阵升至 {{level}} 级', { level: ev.n });
  }
  if (ev.k === 'grand_array_stance') {
    return t('护山大阵切换为「{{stance}}」', {
      stance: stanceTitle(ev.n, t),
    });
  }
  return '';
}

// 宗门护山大阵罗盘：展示阵阶（0..5）、水墨描金五行罗盘、五阵势切换（含冷却提示）与一键开启/升级。
const SectArrayPanel = ({ sect, now, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const hall = sect?.buildings?.find((b) => b.key === 'hall')?.level || 0;
  const arr = sect?.grand_array || {
    level: 0,
    max_level: MAX_LEVEL,
    min_hall: MIN_HALL,
    unlocked: hall >= MIN_HALL,
    element: 0,
    switch_at: 0,
    switch_cooldown: 3600,
    bonus: {},
  };

  const level = arr.level || 0;
  const maxLevel = arr.max_level || MAX_LEVEL;
  const minHall = arr.min_hall || MIN_HALL;
  const unlocked = Boolean(arr.unlocked ?? hall >= minHall);
  const activeElement =
    arr.element >= 0 && arr.element < STANCES.length ? arr.element : 0;
  const activeStance = STANCES[activeElement];
  const isActive = level >= 1;
  const switchLeft = Math.max(0, (arr.switch_at || 0) - now);
  const canSwitchNow = isActive && switchLeft === 0 && !busy;

  const nextCost = arr.next_cost || null;
  const needRare = Boolean(nextCost?.rare && nextCost?.rare_n > 0);
  const haveRare = needRare ? sect?.rare?.[nextCost.rare] || 0 : 0;
  const rareShort = needRare && haveRare < nextCost.rare_n;
  const canAffordNext =
    Boolean(nextCost) && canAfford(nextCost, sect?.res) && !rareShort;

  const handleSwitch = (element) => {
    if (!canSwitchNow || element === activeElement) return;
    act('switch_array', { element });
  };

  return (
    <section
      className={`sc-ga-panel${isActive ? ' is-lit' : ''}${level >= maxLevel ? ' is-max' : ''}`}
      data-testid='sect-array-panel'
      style={{
        '--ga-accent': activeStance.color,
        '--ga-accent-soft': activeStance.soft,
      }}
    >
      <div className='sc-ga-head'>
        <h4 className='sc-heading sc-ga-heading'>
          <Shield size={16} aria-hidden />
          {t('护山大阵')}
          <span
            className={`sc-ga-lv${isActive ? ' is-lit' : ''}`}
            data-testid='sect-array-level'
          >
            {isActive
              ? t('{{level}} / {{max}} 级', { level, max: maxLevel })
              : t('未开启')}
          </span>
        </h4>
        <span className='sc-muted sc-ga-subtitle'>
          {isActive
            ? t('当前运转：{{stance}}', {
                stance: stanceTitle(activeElement, t),
              })
            : unlocked
              ? t('主殿已成，可启护山五行阵')
              : t('主殿 {{hall}} 级解锁', { hall: minHall })}
        </span>
      </div>

      <div className='sc-ga-stage'>
        <div className='sc-ga-compass-wrap'>
          <svg
            className='sc-ga-svg'
            viewBox='0 0 240 240'
            role='img'
            aria-label={
              isActive
                ? t('护山大阵罗盘：{{level}} 级 {{stance}}', {
                    level,
                    stance: stanceTitle(activeElement, t),
                  })
                : t('护山大阵罗盘：未开启')
            }
          >
            <defs>
              <radialGradient id='sc-ga-aura-grad' cx='50%' cy='50%' r='50%'>
                <stop
                  offset='0%'
                  stopColor={activeStance.color}
                  stopOpacity={isActive ? 0.28 : 0.06}
                />
                <stop
                  offset='68%'
                  stopColor='#c89b3c'
                  stopOpacity={isActive ? 0.12 : 0.02}
                />
                <stop offset='100%' stopColor='#c89b3c' stopOpacity='0' />
              </radialGradient>
            </defs>

            {/* 灵气晕环 */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={108}
              fill='url(#sc-ga-aura-grad)'
              className={isActive ? 'sc-ga-aura is-lit' : 'sc-ga-aura'}
            />

            {/* 外框与八卦慢转环 */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={106}
              className='sc-ga-ring-outer'
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={88}
              className={`sc-ga-ring-mid${isActive ? ' is-lit' : ''}`}
            />

            <g
              className={`sc-ga-trigrams${isActive ? ' is-spinning' : ''}`}
              aria-hidden='true'
            >
              {TRIGRAMS.map((glyph, idx) => {
                const rad = ((-90 + idx * 45) * Math.PI) / 180;
                const tx = CENTER + 97 * Math.cos(rad);
                const ty = CENTER + 97 * Math.sin(rad);
                return (
                  <text
                    key={glyph}
                    x={tx}
                    y={ty}
                    textAnchor='middle'
                    dominantBaseline='central'
                    className={`sc-ga-trigram${isActive ? ' is-lit' : ''}`}
                  >
                    {glyph}
                  </text>
                );
              })}
            </g>

            {/* 内圈阵基 */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RING_RADIUS}
              className='sc-ga-ring-inner'
            />

            {/* 五行相生外五边 */}
            {PENTAGON_EDGES.map(([a, b]) => {
              const va = VERTICES[a];
              const vb = VERTICES[b];
              const lit =
                isActive && (a === activeElement || b === activeElement);
              return (
                <line
                  key={`p-${a}-${b}`}
                  x1={va.x}
                  y1={va.y}
                  x2={vb.x}
                  y2={vb.y}
                  className={`sc-ga-edge${lit ? ' is-lit' : ''}`}
                />
              );
            })}

            {/* 五芒星阵纹 */}
            {STAR_EDGES.map(([a, b]) => {
              const va = VERTICES[a];
              const vb = VERTICES[b];
              const lit =
                isActive && (a === activeElement || b === activeElement);
              return (
                <line
                  key={`s-${a}-${b}`}
                  x1={va.x}
                  y1={va.y}
                  x2={vb.x}
                  y2={vb.y}
                  className={`sc-ga-star${isActive ? ' is-warm' : ''}${lit ? ' is-lit' : ''}`}
                />
              );
            })}

            {/* 阵眼核心 */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={31}
              className={`sc-ga-core${isActive ? ' is-lit' : ''}`}
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={26}
              className='sc-ga-core-inner'
            />
            <text
              x={CENTER}
              y={CENTER - 6}
              textAnchor='middle'
              dominantBaseline='central'
              className={`sc-ga-core-char${isActive ? ' is-lit' : ''}`}
            >
              {isActive ? t(activeStance.char) : t('阵')}
            </text>
            <text
              x={CENTER}
              y={CENTER + 12}
              textAnchor='middle'
              dominantBaseline='central'
              className='sc-ga-core-lv'
            >
              {isActive ? t('{{level}}阶', { level }) : t('未启')}
            </text>

            {/* 5 个五行阵眼节点 */}
            {VERTICES.map((v) => {
              const selected = isActive && v.element === activeElement;
              const clickable = canSwitchNow && !selected;
              return (
                <g
                  key={v.key}
                  className={`sc-ga-node${selected ? ' is-selected' : ''}${clickable ? ' is-clickable' : ''}`}
                  role='button'
                  tabIndex={clickable ? 0 : -1}
                  aria-label={t('切换为{{stance}}', {
                    stance: stanceTitle(v.element, t),
                  })}
                  onClick={() => handleSwitch(v.element)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSwitch(v.element);
                    }
                  }}
                >
                  {selected && (
                    <circle
                      cx={v.x}
                      cy={v.y}
                      r={19}
                      className='sc-ga-node-halo'
                    />
                  )}
                  <circle
                    cx={v.x}
                    cy={v.y}
                    r={14}
                    style={
                      selected
                        ? { fill: v.color, stroke: '#f5e4b8' }
                        : undefined
                    }
                  />
                  <text
                    x={v.x}
                    y={v.y}
                    textAnchor='middle'
                    dominantBaseline='central'
                  >
                    {t(v.char)}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* 5 阶阵印刻度 */}
          <div className='sc-ga-pips' aria-hidden='true'>
            {Array.from({ length: maxLevel }, (_, i) => (
              <span
                key={i}
                className={`sc-ga-pip${i < level ? ' is-lit' : ''}`}
              />
            ))}
          </div>
        </div>

        <div className='sc-ga-side'>
          {/* 实时增益读数 */}
          <div className='sc-ga-readout' data-testid='sect-array-readout'>
            <div className='sc-ga-readout-top'>
              <Sparkles size={14} aria-hidden />
              <strong>
                {isActive ? stanceTitle(activeElement, t) : t('五行护山大阵')}
              </strong>
              {isActive && switchLeft > 0 && (
                <span
                  className='sc-ga-cooldown na-tabular-nums'
                  data-testid='sect-array-cooldown'
                >
                  <Clock size={12} aria-hidden />
                  {t('{{time}}后可换阵', { time: formatLeft(switchLeft, t) })}
                </span>
              )}
            </div>
            {isActive ? (
              <>
                <p className='sc-ga-bonus'>
                  {stanceBonusSummary(activeElement, level, t)}
                </p>
                {level < maxLevel && (
                  <p className='sc-muted sc-ga-next-preview'>
                    {t('升至 {{next}} 级：{{effect}}', {
                      next: level + 1,
                      effect: stanceBonusSummary(activeElement, level + 1, t),
                    })}
                  </p>
                )}
              </>
            ) : (
              <p className='sc-muted sc-ga-empty-desc'>
                {unlocked
                  ? t(
                      '开启大阵后默认运转「庚金剑阵」，可按宗门重心随时切换五行阵势（切换冷却 1 小时）。',
                    )
                  : t(
                      '主殿升至 {{hall}} 级后解锁。开启后可切换金、木、水、火、土五行阵势，全面增益宗门。',
                      { hall: minHall },
                    )}
              </p>
            )}
          </div>

          {/* 5 个五行阵势切换按钮 */}
          <div
            className='sc-ga-stances'
            role='group'
            aria-label={t('五行阵势')}
          >
            {STANCES.map((s) => {
              const selected = isActive && activeElement === s.element;
              const disabled = busy || !isActive || selected || switchLeft > 0;
              return (
                <button
                  key={s.key}
                  type='button'
                  className={`sc-ga-stance is-e${s.element}${selected ? ' is-active' : ''}`}
                  data-testid={`sect-array-stance-${s.element}`}
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => handleSwitch(s.element)}
                >
                  <span className='sc-ga-stance-top'>
                    <span className={`sc-element is-e${s.element}`}>
                      {t(s.char)}
                    </span>
                    <strong className='sc-ga-stance-name'>{t(s.name)}</strong>
                    {selected && (
                      <span className='sc-ga-stance-tag'>{t('生效中')}</span>
                    )}
                  </span>
                  <span className='sc-ga-stance-eff'>
                    {stanceShortEffect(s.element, isActive ? level : 1, t)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 开启 / 升级底栏 */}
          <div className='sc-ga-foot'>
            {nextCost ? (
              <>
                <div className='sc-ga-cost-row'>
                  <CostChips cost={nextCost} have={sect?.res} />
                  {needRare && (
                    <span
                      className={`sc-chip${rareShort ? ' is-short' : ' is-pill'}`}
                    >
                      {text.rares?.[nextCost.rare] || nextCost.rare} ×
                      {nextCost.rare_n}
                    </span>
                  )}
                </div>
                <Button
                  size='small'
                  theme='solid'
                  data-testid='sect-array-upgrade-btn'
                  icon={!unlocked ? <Lock size={13} /> : <Sparkles size={13} />}
                  disabled={busy || !unlocked || !canAffordNext}
                  onClick={() => act('upgrade_array')}
                >
                  {!unlocked
                    ? t('主殿 {{hall}} 级解锁', { hall: minHall })
                    : level === 0
                      ? t('开启护山大阵')
                      : t('升级护山大阵')}
                </Button>
              </>
            ) : (
              <span className='sc-ga-max-badge'>
                <Sparkles size={13} aria-hidden />
                {t('护山大阵已臻圆满（{{max}} 级）', { max: maxLevel })}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default SectArrayPanel;
