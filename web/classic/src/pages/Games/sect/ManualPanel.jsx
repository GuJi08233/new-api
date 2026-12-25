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
import { Button, Input } from '@douyinfe/semi-ui';
import {
  BookOpen,
  Compass,
  Feather,
  FlaskConical,
  Lock,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CostChips, canAfford, useSectText } from './parts';

const MIN_HALL = 4;
const MAX_MANUALS = 3;
const MAX_LEVEL = 5;
const MAX_NAME_RUNES = 10;

const AUTHOR_COST = { stone: 600, ore: 200, rep: 80 };

const DEFAULT_SCHOOLS = [
  { school: 'sword', icon: Swords, accent: '#b23a2a', primary_per: 4 },
  {
    school: 'alchemy',
    icon: FlaskConical,
    accent: '#b07a22',
    primary_per: 3,
    secondary_per: 2,
  },
  {
    school: 'body',
    icon: Shield,
    accent: '#3d7a5a',
    primary_per: 3,
    secondary_per: 8,
  },
  { school: 'spirit', icon: Sparkles, accent: '#3e7396', primary_per: 5 },
  { school: 'array', icon: Compass, accent: '#6c5a8e', primary_per: 4 },
];

function schoolLabel(key, t) {
  switch (key) {
    case 'sword':
      return t('剑道秘卷');
    case 'alchemy':
      return t('丹道秘卷');
    case 'body':
      return t('体道秘卷');
    case 'spirit':
      return t('灵道秘卷');
    case 'array':
      return t('阵道秘卷');
    default:
      return key;
  }
}

function schoolShortLabel(key, t) {
  switch (key) {
    case 'sword':
      return t('剑道');
    case 'alchemy':
      return t('丹道');
    case 'body':
      return t('体道');
    case 'spirit':
      return t('灵道');
    case 'array':
      return t('阵道');
    default:
      return key;
  }
}

function schoolPerLevelHint(rule, t) {
  // 旧译文的数值是固定的，只替换带正负号的加成，保留各语言的单位和间距。
  const values = [rule.primary_per, rule.secondary_per];
  let hint;
  switch (rule.school) {
    case 'sword':
      hint = t('每重斗法战力 +4%');
      break;
    case 'alchemy':
      hint = t('每重双倍出丹概率 +3% · 丹室品质 +2');
      break;
    case 'body':
      hint = t('每重历练 +3% · 伤势 -8%');
      break;
    case 'spirit':
      hint = t('每重全宗修炼 +5%');
      break;
    case 'array':
      hint = t('每重全建筑产出 +4%');
      break;
    default:
      return '';
  }
  return hint.replace(/([+-])\d+/g, (_, sign) => sign + values.shift());
}

function manualEffectSummary(rule, level, t, bonus) {
  const primary = rule.primary_per * level;
  const secondary = (rule.secondary_per ?? 0) * level;
  switch (rule.school) {
    case 'sword':
      return t('大比/论剑/远征战力 +{{pct}}%', {
        pct: bonus?.combat_pct ?? primary,
      });
    case 'alchemy':
      return t('宗门双倍出丹 +{{double}}% · 洞府丹室品质 +{{quality}}', {
        double: bonus?.double_pill_pct ?? primary,
        quality: bonus?.alchemy_score ?? secondary,
      });
    case 'body':
      return t('历练成功率 +{{mission}}% · 受伤时长 -{{injury}}%', {
        mission: bonus?.mission_pct ?? primary,
        injury: bonus?.injury_reduce_pct ?? secondary,
      });
    case 'spirit':
      return t('全宗弟子修炼速度 +{{pct}}%', {
        pct: bonus?.cultivate_pct ?? primary,
      });
    case 'array':
      return t('全建筑灵石/灵草/玄铁产出 +{{pct}}%', {
        pct: bonus?.prod_pct ?? primary,
      });
    default:
      return '';
  }
}

function aggregateBonusChips(bonuses, t) {
  if (!bonuses) return [];
  const chips = [];
  if (bonuses.combat_pct > 0) {
    chips.push({
      key: 'combat',
      text: t('斗法战力 +{{pct}}%', { pct: bonuses.combat_pct }),
    });
  }
  if (bonuses.double_pill_pct > 0) {
    chips.push({
      key: 'double_pill',
      text: t('双倍出丹概率 +{{pct}}%', { pct: bonuses.double_pill_pct }),
    });
  }
  if (bonuses.alchemy_score > 0) {
    chips.push({
      key: 'alchemy_score',
      text: t('丹室品质 +{{score}}', { score: bonuses.alchemy_score }),
    });
  }
  if (bonuses.mission_pct > 0) {
    chips.push({
      key: 'mission',
      text: t('历练成功率 +{{pct}}%', { pct: bonuses.mission_pct }),
    });
  }
  if (bonuses.injury_reduce_pct > 0) {
    chips.push({
      key: 'injury',
      text: t('受伤时长 -{{pct}}%', { pct: bonuses.injury_reduce_pct }),
    });
  }
  if (bonuses.cultivate_pct > 0) {
    chips.push({
      key: 'cultivate',
      text: t('全宗修炼 +{{pct}}%', { pct: bonuses.cultivate_pct }),
    });
  }
  if (bonuses.prod_pct > 0) {
    chips.push({
      key: 'prod',
      text: t('建筑产出 +{{pct}}%', { pct: bonuses.prod_pct }),
    });
  }
  return chips;
}

// 宗门大事记和操作结果通知共用的秘卷文案。
export function manualEventSentence(ev, t) {
  if (!ev) return '';
  if (ev.k === 'manual_author') {
    return t('藏经楼自创镇派{{school}}（1 重）', {
      school: schoolLabel(ev.s, t),
    });
  }
  if (ev.k === 'manual_upgrade') {
    return t('镇派{{school}}研习精进至 {{level}} 重', {
      school: schoolLabel(ev.s, t),
      level: ev.n,
    });
  }
  return '';
}

const ManualPanel = ({ sect, manualRules, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const minHall = manualRules?.min_hall ?? MIN_HALL;
  const maxManuals = manualRules?.max_manuals ?? MAX_MANUALS;
  const maxLevel = manualRules?.max_level ?? MAX_LEVEL;
  const maxNameRunes = manualRules?.max_name_runes ?? MAX_NAME_RUNES;
  const authorCost = manualRules?.author_cost ?? AUTHOR_COST;
  const schools =
    manualRules?.schools?.map((rule) => ({
      ...DEFAULT_SCHOOLS.find((s) => s.school === rule.school),
      ...rule,
    })) ?? DEFAULT_SCHOOLS;
  const hall = sect?.buildings?.find((b) => b.key === 'hall')?.level || 0;
  const unlocked = hall >= minHall;
  const manuals = sect?.manuals || [];
  const bonuses = sect?.manual_bonuses || {};

  const [draft, setDraft] = useState({ name: '', school: '' });
  const trimmedName = draft.name.trim();
  const nameRunes = Array.from(trimmedName).length;
  const usedSchools = new Set(manuals.map((m) => m.school));
  const available = schools.filter((s) => !usedSchools.has(s.school));
  // 输入名号时记住当时选中的流派。刷新后若已被占用，须由掌门重新选定。
  const defaultSchool = trimmedName ? '' : available[0]?.school;
  const school = available.some((s) => s.school === draft.school)
    ? draft.school
    : defaultSchool;
  const canAuthorMore = unlocked && manuals.length < maxManuals;
  const canSubmitAuthor =
    canAuthorMore &&
    Boolean(school) &&
    nameRunes >= 1 &&
    nameRunes <= maxNameRunes &&
    canAfford(authorCost, sect?.res) &&
    !busy;

  const bonusChips = aggregateBonusChips(bonuses, t);

  const handleAuthor = async () => {
    if (!canSubmitAuthor) return;
    const ok = await act('author_manual', {
      name: trimmedName,
      item: school,
    });
    if (ok !== false) {
      setDraft((current) =>
        current === draft ? { name: '', school: '' } : current,
      );
    }
  };

  return (
    <section
      className={`sc-man-panel${unlocked ? ' is-unlocked' : ' is-locked'}`}
      data-testid='sect-manual-panel'
    >
      <div className='sc-man-head'>
        <h4 className='sc-heading sc-man-heading'>
          <ScrollText size={16} aria-hidden />
          {t('藏经楼 · 自创镇派秘卷')}
          <span
            className={`sc-man-count${manuals.length > 0 ? ' is-lit' : ''}`}
            data-testid='sect-manual-count'
          >
            {unlocked
              ? t('{{count}} / {{max}} 部', {
                  count: manuals.length,
                  max: maxManuals,
                })
              : t('主殿 {{hall}} 级解锁', { hall: minHall })}
          </span>
        </h4>
        <span className='sc-muted sc-man-sub'>
          {unlocked
            ? t('掌门自创镇派绝学，全宗永久共享')
            : t('主殿升至 {{hall}} 级可开楼编纂镇派秘卷', { hall: minHall })}
        </span>
      </div>

      {!unlocked ? (
        <div className='sc-man-locked' data-testid='sect-manual-locked'>
          <div className='sc-man-locked-top'>
            <Lock size={14} aria-hidden />
            <span>
              {t(
                '主殿 {{hall}} 级解锁藏经楼编纂：最多自创 {{max}} 部不同流派镇派秘卷，每部可研习至 {{lv}} 重。',
                { hall: minHall, max: maxManuals, lv: maxLevel },
              )}
            </span>
          </div>
          <div className='sc-man-preview-chips'>
            {schools.map((s) => (
              <span key={s.school} className='sc-man-preview-chip'>
                {schoolShortLabel(s.school, t)} · {schoolPerLevelHint(s, t)}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <>
          {bonusChips.length > 0 && (
            <div className='sc-man-summary' data-testid='sect-manual-summary'>
              <span className='sc-man-summary-label'>
                <BookOpen size={13} aria-hidden />
                {t('镇派总加成')}
              </span>
              <div className='sc-man-summary-chips'>
                {bonusChips.map((chip) => (
                  <span key={chip.key} className='sc-man-bonus-chip'>
                    {chip.text}
                  </span>
                ))}
              </div>
            </div>
          )}

          {manuals.length > 0 && (
            <div className='sc-man-grid'>
              {manuals.map((m) => {
                const meta =
                  schools.find((s) => s.school === m.school) ??
                  DEFAULT_SCHOOLS.find((s) => s.school === m.school) ??
                  {};
                const Icon = meta.icon ?? BookOpen;
                const level = m.level || 1;
                const atMaxLevel = level >= maxLevel;
                // 规则表从升至第 2 重开始，优先使用当前秘卷的费用快照。
                const nextCost =
                  m.next_cost ?? manualRules?.upgrade_costs?.[level - 1];
                const needRare = Boolean(
                  nextCost?.rare && nextCost?.rare_n > 0,
                );
                const haveRare = needRare
                  ? sect?.rare?.[nextCost.rare] || 0
                  : 0;
                const rareShort = needRare && haveRare < nextCost.rare_n;
                const canUpgrade =
                  Boolean(nextCost) &&
                  canAfford(nextCost, sect?.res) &&
                  !rareShort &&
                  !busy;

                return (
                  <article
                    key={m.id}
                    className={`sc-man-scroll is-${m.school}${atMaxLevel ? ' is-max' : ''}`}
                    data-testid={`sect-manual-card-${m.id}`}
                    style={{ '--man-accent': meta.accent }}
                  >
                    <div className='sc-man-scroll-top'>
                      <span className='sc-man-seal' aria-hidden>
                        <Icon size={14} />
                      </span>
                      <div className='sc-man-scroll-title'>
                        <strong>{m.name}</strong>
                        <span className='sc-man-school-tag'>
                          {schoolLabel(m.school, t)}
                          {m.author
                            ? ` · ${t('{{author}} 撰', { author: m.author })}`
                            : ''}
                        </span>
                      </div>
                      <span
                        className='sc-man-lv-badge'
                        data-testid={`sect-manual-level-${m.id}`}
                      >
                        {t('{{level}} / {{max}} 重', {
                          level,
                          max: maxLevel,
                        })}
                      </span>
                    </div>

                    <div className='sc-man-pips' aria-hidden='true'>
                      {Array.from({ length: maxLevel }, (_, idx) => (
                        <span
                          key={idx}
                          className={`sc-man-pip${idx < level ? ' is-lit' : ''}`}
                        />
                      ))}
                    </div>

                    <p className='sc-man-effect'>
                      {manualEffectSummary(meta, level, t, m.bonus)}
                    </p>
                    {!atMaxLevel && (
                      <p className='sc-muted sc-man-next'>
                        {t('精进至 {{next}} 重：{{effect}}', {
                          next: level + 1,
                          effect: manualEffectSummary(meta, level + 1, t),
                        })}
                      </p>
                    )}

                    <div className='sc-man-scroll-foot'>
                      {!atMaxLevel ? (
                        <>
                          <div className='sc-man-cost-row'>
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
                            data-testid={`sect-manual-upgrade-${m.id}`}
                            disabled={!canUpgrade}
                            onClick={() =>
                              act('upgrade_manual', {
                                id: m.id,
                                expected_level: m.level,
                              })
                            }
                          >
                            {t('研习精进')}
                          </Button>
                        </>
                      ) : (
                        <span className='sc-man-max-tag'>
                          <Sparkles size={12} aria-hidden />
                          {t('已臻化境（{{max}} 重）', { max: maxLevel })}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {canAuthorMore && (
            <div className='sc-man-form' data-testid='sect-manual-form'>
              <div className='sc-man-form-head'>
                <span className='sc-man-form-title'>
                  <Feather size={14} aria-hidden />
                  <strong>{t('编纂新秘卷')}</strong>
                </span>
                <span className='sc-muted'>
                  {t('还可编纂 {{left}} 部 · 流派不可重复', {
                    left: maxManuals - manuals.length,
                  })}
                </span>
              </div>

              <div
                className='sc-man-schools'
                role='group'
                aria-label={t('选择秘卷流派')}
              >
                {schools.map((s) => {
                  const taken = usedSchools.has(s.school);
                  const selected = school === s.school && !taken;
                  const Icon = s.icon ?? BookOpen;
                  return (
                    <button
                      key={s.school}
                      type='button'
                      className={`sc-man-school-btn is-${s.school}${selected ? ' is-active' : ''}${taken ? ' is-taken' : ''}`}
                      data-testid={`sect-manual-school-${s.school}`}
                      aria-pressed={selected}
                      disabled={busy || taken}
                      style={{ '--man-accent': s.accent }}
                      onClick={() => setDraft({ ...draft, school: s.school })}
                    >
                      <span className='sc-man-school-btn-top'>
                        <Icon size={13} aria-hidden />
                        <strong>{schoolShortLabel(s.school, t)}</strong>
                        {taken && (
                          <span className='sc-man-taken-tag'>{t('已创')}</span>
                        )}
                      </span>
                      <span className='sc-man-school-btn-eff'>
                        {schoolPerLevelHint(s, t)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className='sc-man-input-row'>
                <div className='sc-man-input-wrap'>
                  <Input
                    size='small'
                    value={draft.name}
                    placeholder={t('输入秘卷名号（最多 10 字）').replace(
                      '10',
                      String(maxNameRunes),
                    )}
                    onChange={(name) => setDraft({ name, school })}
                  />
                  <span className='sc-muted sc-man-char-count na-tabular-nums'>
                    {nameRunes}/{maxNameRunes}
                  </span>
                </div>
                <div className='sc-man-form-foot'>
                  <CostChips cost={authorCost} have={sect?.res} />
                  <Button
                    size='small'
                    theme='solid'
                    icon={<Feather size={13} />}
                    data-testid='sect-manual-author-btn'
                    disabled={!canSubmitAuthor}
                    onClick={handleAuthor}
                  >
                    {t('编纂新秘卷')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default ManualPanel;
