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
import { useTranslation } from 'react-i18next';
import AllianceBossAdvisorPanel from './AllianceBossAdvisorPanel';
import { formatAmount } from './format';
import { allianceBossAdvisorView } from './alliance_boss_advisor';
import {
  allianceBossKind,
  canPreviewBoss,
  previewBossBonus,
} from './alliance_advisor';

export { previewBossBonus };

// 八卦星阵 12 处星位坐标与连笔：前 8 笔沿外圈八卦成阵，后 4 笔汇四象入中宫。
const ARRAY_CENTER = 140;
const OUTER_RADIUS = 96;
const INNER_RADIUS = 56;

const BAGUA_NODES = Array.from({ length: 8 }, (_, index) => {
  const angle = (-90 + index * 45) * (Math.PI / 180);
  return {
    id: index,
    x: Number((ARRAY_CENTER + OUTER_RADIUS * Math.cos(angle)).toFixed(1)),
    y: Number((ARRAY_CENTER + OUTER_RADIUS * Math.sin(angle)).toFixed(1)),
    ring: 'outer',
  };
});

const SIXIANG_NODES = Array.from({ length: 4 }, (_, index) => {
  const angle = (-45 + index * 90) * (Math.PI / 180);
  return {
    id: 8 + index,
    x: Number((ARRAY_CENTER + INNER_RADIUS * Math.cos(angle)).toFixed(1)),
    y: Number((ARRAY_CENTER + INNER_RADIUS * Math.sin(angle)).toFixed(1)),
    ring: 'inner',
  };
});

const ARRAY_NODES = [...BAGUA_NODES, ...SIXIANG_NODES];

const ARRAY_STROKES = [
  // 外圈八卦八笔相连
  ...BAGUA_NODES.map((node, index) => {
    const next = BAGUA_NODES[(index + 1) % BAGUA_NODES.length];
    return { from: node, to: next };
  }),
  // 内圈四象星位汇向中宫并相互呼应
  ...SIXIANG_NODES.map((node, index) => {
    const next = SIXIANG_NODES[(index + 1) % SIXIANG_NODES.length];
    return { from: node, to: next };
  }),
];

function getArrayNodeLabels(t) {
  return [
    { rune: '乾', title: t('乾天位') },
    { rune: '兑', title: t('兑泽位') },
    { rune: '离', title: t('离火位') },
    { rune: '震', title: t('震雷位') },
    { rune: '巽', title: t('巽风位') },
    { rune: '坎', title: t('坎水位') },
    { rune: '艮', title: t('艮山位') },
    { rune: '坤', title: t('坤地位') },
    { rune: '青', title: t('青龙星眼') },
    { rune: '朱', title: t('朱雀星眼') },
    { rune: '白', title: t('白虎星眼') },
    { rune: '玄', title: t('玄武星眼') },
  ];
}

// 合力绘阵：互动八卦星阵 SVG 画卷，展示全盟本周讨伐点亮的 12 笔金墨星轨与个人 1/3/5 印记。
export function AllianceArrayMural({ array, t }) {
  const [selected, setSelected] = useState(null);
  if (!array) return null;
  const total =
    Number.isSafeInteger(array.total) && array.total > 0
      ? Math.min(array.total, 12)
      : 12;
  const strokes =
    Number.isSafeInteger(array.strokes) && array.strokes > 0
      ? Math.min(array.strokes, total)
      : 0;
  const myStrokes =
    Number.isSafeInteger(array.my_strokes) && array.my_strokes > 0
      ? array.my_strokes
      : 0;
  const seals =
    Array.isArray(array.solo_seals) && array.solo_seals.length
      ? array.solo_seals.filter(
          (need) => Number.isSafeInteger(need) && need > 0,
        )
      : [1, 3, 5];
  const completed = Boolean(array.completed || strokes >= total);
  const labels = getArrayNodeLabels(t);
  const activeIdx =
    selected !== null ? selected : strokes > 0 ? strokes - 1 : 0;
  const activeLabel = labels[activeIdx] || labels[0];
  const activeLit = activeIdx < strokes;

  return (
    <section
      className={`sc-array-mural${completed ? ' is-complete' : ''}`}
      data-testid='alliance-array-mural'
      aria-label={t('合力绘阵 · 八卦星阵')}
    >
      <div className='sc-array-head'>
        <div className='sc-array-title'>
          <strong>{t('合力绘阵 · 八卦星阵')}</strong>
          <span className='sc-chip is-gold na-tabular-nums'>
            {t('已绘 {{done}} / {{total}} 笔', { done: strokes, total })}
          </span>
        </div>
        <span className='sc-muted'>
          {t('全盟每次讨伐共绘一笔 · 本周 {{n}} 位道友落墨', {
            n: array.contributors || 0,
          })}
        </span>
      </div>

      {completed && (
        <div className='sc-array-complete' role='status'>
          <strong>{t('星阵大成 · 万法归元')}</strong>
          <span>{t('十二星轨俱明，全盟齐心合绘之卷已成！')}</span>
        </div>
      )}

      <div className='sc-array-stage'>
        <svg
          className='sc-array-svg'
          viewBox='0 0 280 280'
          role='img'
          aria-label={t('八卦星阵画卷，已点亮 {{done}} / {{total}} 笔', {
            done: strokes,
            total,
          })}
        >
          <defs>
            <radialGradient id='sc-array-glow' cx='50%' cy='50%' r='50%'>
              <stop offset='0%' stopColor='#d9a441' stopOpacity='0.28' />
              <stop offset='70%' stopColor='#c89b3c' stopOpacity='0.06' />
              <stop offset='100%' stopColor='#c89b3c' stopOpacity='0' />
            </radialGradient>
          </defs>

          {/* 宣纸底纹与八卦同心圆 */}
          <circle
            cx={ARRAY_CENTER}
            cy={ARRAY_CENTER}
            r={122}
            className='sc-array-ring-outer'
          />
          <circle
            cx={ARRAY_CENTER}
            cy={ARRAY_CENTER}
            r={OUTER_RADIUS}
            className='sc-array-ring-guide'
          />
          <circle
            cx={ARRAY_CENTER}
            cy={ARRAY_CENTER}
            r={INNER_RADIUS}
            className='sc-array-ring-guide'
          />
          {completed && (
            <circle
              cx={ARRAY_CENTER}
              cy={ARRAY_CENTER}
              r={118}
              fill='url(#sc-array-glow)'
              className='sc-array-aura'
            />
          )}

          {/* 中宫星线引脉 */}
          {SIXIANG_NODES.map((node, idx) => {
            const lit = 8 + idx < strokes;
            return (
              <line
                key={`ray-${idx}`}
                x1={ARRAY_CENTER}
                y1={ARRAY_CENTER}
                x2={node.x}
                y2={node.y}
                className={`sc-array-ray${lit ? ' is-lit' : ''}`}
              />
            );
          })}

          {/* 12 笔阵纹 */}
          {ARRAY_STROKES.map((seg, idx) => {
            const lit = idx < strokes;
            return (
              <line
                key={`stroke-${idx}`}
                x1={seg.from.x}
                y1={seg.from.y}
                x2={seg.to.x}
                y2={seg.to.y}
                className={`sc-array-stroke${lit ? ' is-lit' : ''}${activeIdx === idx ? ' is-selected' : ''}`}
              />
            );
          })}

          {/* 中宫太极印 */}
          <circle
            cx={ARRAY_CENTER}
            cy={ARRAY_CENTER}
            r={24}
            className={`sc-array-core${completed ? ' is-lit' : strokes > 0 ? ' is-warm' : ''}`}
          />
          <text
            x={ARRAY_CENTER}
            y={ARRAY_CENTER + 5}
            textAnchor='middle'
            className='sc-array-core-text'
          >
            {completed ? t('阵成') : `${strokes}/${total}`}
          </text>

          {/* 12 处交互星位 */}
          {ARRAY_NODES.map((node, idx) => {
            const lit = idx < strokes;
            const label = labels[idx];
            const isSelected = activeIdx === idx;
            return (
              <g
                key={`node-${idx}`}
                role='button'
                tabIndex={0}
                aria-label={t('第 {{n}} 笔 {{title}}：{{state}}', {
                  n: idx + 1,
                  title: label.title,
                  state: lit ? t('已点亮') : t('待落墨'),
                })}
                className={`sc-array-node${lit ? ' is-lit' : ''}${isSelected ? ' is-selected' : ''}`}
                onClick={() => setSelected(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(idx);
                  }
                }}
              >
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={node.ring === 'outer' ? 14 : 12}
                />
                <text x={node.x} y={node.y + 4} textAnchor='middle'>
                  {label.rune}
                </text>
              </g>
            );
          })}
        </svg>

        <div className='sc-array-side'>
          <div className='sc-array-inspect'>
            <span className='sc-muted'>
              {t('第 {{n}} 笔 · {{title}}', {
                n: activeIdx + 1,
                title: activeLabel.title,
              })}
            </span>
            <strong className={activeLit ? 'is-lit' : ''}>
              {activeLit ? t('金墨已落，星位长明') : t('尚待同盟道友讨伐点亮')}
            </strong>
          </div>

          <div className='sc-array-seals-block'>
            <div className='sc-array-seals-head'>
              <strong>{t('个人落印')}</strong>
              <span className='sc-muted na-tabular-nums'>
                {t('本周已绘 {{n}} 笔', { n: myStrokes })}
              </span>
            </div>
            <div className='sc-array-seals'>
              {seals.map((need) => {
                const lit = myStrokes >= need;
                return (
                  <span
                    key={need}
                    className={`sc-array-seal${lit ? ' is-lit' : ''}`}
                  >
                    <strong>{t('{{n}} 印', { n: need })}</strong>
                    <span>{lit ? t('已明') : t('未落')}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function AllianceWeeklyReport({ report }) {
  const { t, i18n } = useTranslation();
  const entries = Array.isArray(report?.entries) ? report.entries : [];
  const strokes = Number.isSafeInteger(report?.strokes) ? report.strokes : 0;
  const contributors = Number.isSafeInteger(report?.contributors)
    ? report.contributors
    : 0;
  const locale = i18n.resolvedLanguage || i18n.language;
  const time = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <details className='sc-weekly-report' open>
      <summary>
        <strong>{t('wendao.alliance.report.title')}</strong>
        <span className='sc-muted na-tabular-nums'>
          {strokes
            ? t('wendao.alliance.report.summary', { strokes, contributors })
            : t('wendao.alliance.report.empty')}
        </span>
      </summary>
      {entries.length > 0 && (
        <ol className='na-tabular-nums'>
          {entries.map((entry, index) => {
            const seconds = Number.isSafeInteger(entry?.at) ? entry.at : 0;
            const at = new Date(
              Math.min(
                Math.max(seconds * 1000, -8640000000000000),
                8640000000000000,
              ),
            );
            const stroke = Number.isSafeInteger(entry?.stroke)
              ? entry.stroke
              : index + 1;
            const damage = Number.isSafeInteger(entry?.damage)
              ? entry.damage
              : 0;
            return (
              <li key={stroke} value={stroke}>
                <span className='sc-report-stroke'>
                  {t('wendao.alliance.report.stroke', { n: stroke })}
                </span>
                <div className='sc-report-author'>
                  <bdi>{entry?.name || `#${entry?.user_id || '?'}`}</bdi>
                  {entry?.first_strike && (
                    <span className='sc-chip is-pick'>
                      {t('wendao.alliance.report.firstStrike')}
                    </span>
                  )}
                  {entry?.killing_blow && (
                    <span className='sc-chip is-short'>
                      {t('wendao.alliance.report.killingBlow')}
                    </span>
                  )}
                </div>
                <span>
                  {t('wendao.alliance.report.damage', {
                    damage: damage.toLocaleString(locale),
                  })}
                </span>
                <time className='sc-muted' dateTime={at.toISOString()}>
                  {time.format(at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
      {strokes > entries.length && (
        <p className='sc-muted'>{t('wendao.alliance.report.partial')}</p>
      )}
      <p className='sc-muted'>{t('wendao.alliance.report.history')}</p>
    </details>
  );
}

// 三套按 ISO 周轮换的仙盟周首领机制展示文案，键与 pkg/wendao.AllianceBoss* 一致。
export function bossMechanicMeta(kind, t) {
  switch (kind) {
    case 'blood_fury':
      return {
        name: t('狂血魔尊'),
        trait: t('血怒破绽'),
        desc: t('妖王气血低于 50% 时露出破绽，讨伐伤害 +25%'),
      };
    case 'spirit_tide':
      return {
        name: t('聚灵古蛟'),
        trait: t('灵潮共鸣'),
        desc: t(
          '本周每多 1 名其他道友先出手 +10%（最高 +30%），多五行同阵另 +10%',
        ),
      };
    case 'iron_shell':
    default:
      return {
        name: t('玄甲妖王'),
        trait: t('三才破甲'),
        desc: t('满编 3 名弟子同阵出战可破甲，讨伐伤害 +20%'),
      };
  }
}

const rewardSummary = (item, resources, pillName, t) => {
  item = item || {};
  resources = resources || {};
  pillName = pillName || t('破境丹');
  const parts = [];
  if (item.stone > 0)
    parts.push(`${resources.stone || t('灵石')} +${formatAmount(item.stone)}`);
  if (item.rep > 0)
    parts.push(`${resources.rep || t('声望')} +${formatAmount(item.rep)}`);
  if (item.pills > 0) parts.push(`${pillName} ×${item.pills}`);
  return parts.join(' · ') || t('无');
};

// 仙盟周首领机制、合力绘阵八卦星阵画卷、全盟协作目标、个人周目标与最近一次讨伐反馈面板。
export default function AllianceBossPanel({
  boss,
  array = null,
  day,
  week,
  member,
  memberCount,
  candidates,
  selectedDisciples,
  lastAttack = null,
  resources,
  breakPillName,
  t,
}) {
  if (!boss) return null;
  const advisor = allianceBossAdvisorView({
    boss,
    array,
    day,
    week,
    member,
    memberCount,
    candidates,
    selectedDisciples,
  });
  const attacks = boss.my_attacks ?? advisor.memberAttacks;
  const kind = allianceBossKind(boss.kind, week);
  const meta = bossMechanicMeta(kind, t);
  const bonusPct = previewBossBonus(
    kind === boss.kind ? boss : { ...boss, kind },
    selectedDisciples,
  );
  const contributors = boss.weekly_report?.contributors ?? boss.attackers;
  const stages = Array.isArray(boss.stages)
    ? boss.stages.filter((stage) => stage && typeof stage === 'object')
    : [];
  const personal = Array.isArray(boss.personal)
    ? boss.personal.filter((goal) => goal && typeof goal === 'object')
    : [];
  const pillLabel = breakPillName || t('破境丹');

  return (
    <div className='sc-boss-details'>
      {array && <AllianceArrayMural array={array} t={t} />}
      {boss.weekly_report && (
        <AllianceWeeklyReport report={boss.weekly_report} />
      )}

      {kind && (
        <div className='sc-boss-mechanic'>
          <div className='sc-boss-mechanic-head'>
            <strong>{meta.name}</strong>
            <span className='sc-chip'>{meta.trait}</span>
            {contributors > 0 && (
              <span className='sc-muted'>
                {t('本周已有 {{n}} 人出战', { n: contributors })}
              </span>
            )}
          </div>
          <p className='sc-boss-mechanic-desc'>{meta.desc}</p>
          {boss.hp > 0 && canPreviewBoss(kind, boss.other_attackers) && (
            <p className='sc-boss-preview'>
              {bonusPct > 0
                ? t('当前阵容可触发机制增伤 +{{pct}}%', { pct: bonusPct })
                : t('当前阵容未触发周机制加成（按常值结算）')}
            </p>
          )}
        </div>
      )}

      {lastAttack && (
        <div className='sc-boss-feedback' role='status'>
          <strong>
            {lastAttack.killed
              ? t('本次讨伐造成 {{n}} 伤害并击败妖王！', {
                  n: formatAmount(lastAttack.damage),
                })
              : t('本次讨伐造成 {{n}} 伤害', {
                  n: formatAmount(lastAttack.damage),
                })}
          </strong>
          {lastAttack.bonus_pct > 0 && (
            <span>
              {t('机制增伤 +{{pct}}%', { pct: lastAttack.bonus_pct })}
            </span>
          )}
          <span>
            {t('已记入待领：{{rewards}}', {
              rewards: rewardSummary(
                {
                  stone: lastAttack.reward_stone,
                  rep: lastAttack.reward_rep,
                  pills: lastAttack.reward_pills,
                },
                resources,
                pillLabel,
                t,
              ),
            })}
          </span>
        </div>
      )}

      {stages.length > 0 && (
        <div className='sc-boss-goal-block'>
          <div className='sc-boss-goal-head'>
            <strong>{t('全盟协作目标')}</strong>
            <span className='sc-muted'>
              {t('本周出过力的成员均分阶段赏，每档每周每人限领一次')}
            </span>
          </div>
          <div className='sc-boss-goals'>
            {stages.map((s) => {
              const cls = s.earned
                ? 'is-earned'
                : s.reached
                  ? 'is-reached'
                  : '';
              const stateText = s.earned
                ? t('已记入待领')
                : s.reached
                  ? t('已达成，出手即领')
                  : t('未达成');
              return (
                <div key={s.stage} className={`sc-boss-goal ${cls}`}>
                  <div className='sc-boss-goal-top'>
                    <strong>
                      {s.damage_pct >= 100
                        ? t('击杀妖王')
                        : t('削血 {{pct}}%', { pct: s.damage_pct })}
                    </strong>
                    <span className='sc-boss-goal-state'>{stateText}</span>
                  </div>
                  <span className='sc-muted'>
                    {rewardSummary(s, resources, pillLabel, t)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {personal.length > 0 && (
        <div className='sc-boss-goal-block'>
          <div className='sc-boss-goal-head'>
            <strong>
              {t('个人周目标（本周已讨伐 {{n}} 次）', {
                n: Number.isSafeInteger(attacks) && attacks > 0 ? attacks : 0,
              })}
            </strong>
            <span className='sc-muted'>
              {t('不依赖全盟击杀，小盟坚持讨伐也可领满三档')}
            </span>
          </div>
          <div className='sc-boss-goals'>
            {personal.map((p) => {
              const cls = p.earned ? 'is-earned' : p.done ? 'is-reached' : '';
              const stateText = p.earned ? t('已记入待领') : t('未达成');
              return (
                <div key={p.id} className={`sc-boss-goal ${cls}`}>
                  <div className='sc-boss-goal-top'>
                    <strong>{t('本周讨伐 {{n}} 次', { n: p.attacks })}</strong>
                    <span className='sc-boss-goal-state'>{stateText}</span>
                  </div>
                  <span className='sc-muted'>
                    {rewardSummary(p, resources, pillLabel, t)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <AllianceBossAdvisorPanel {...advisor} />
    </div>
  );
}
