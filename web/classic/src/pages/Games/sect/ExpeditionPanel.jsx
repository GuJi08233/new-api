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
import { Button, Checkbox } from '@douyinfe/semi-ui';
import {
  Compass,
  Flame,
  Flag,
  Lock,
  Shield,
  Snowflake,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CostChips, ElementTag, realmLabel, useSectText } from './parts';

// 弟子专属佩印默认配置（服务端 sect.charms 下发后优先取服务端数值）。
export const DEFAULT_CHARMS = [
  {
    id: 1,
    key: 'sword',
    cost: { stone: 300, ore: 120 },
    combat_pct: 15,
  },
  {
    id: 2,
    key: 'armor',
    cost: { stone: 600, ore: 280, herb: 100 },
    combat_pct: 25,
  },
  {
    id: 3,
    key: 'jade',
    cost: { stone: 400, herb: 240, ore: 60 },
    cultivate_pct: 20,
  },
];

export function charmName(charmId, t) {
  switch (charmId) {
    case 1:
    case 'sword':
      return t('青锋剑印');
    case 2:
    case 'armor':
      return t('玄铁甲印');
    case 3:
    case 'jade':
      return t('灵玉符印');
    default:
      return '';
  }
}

export function charmEffectLabel(charmId, t) {
  switch (charmId) {
    case 1:
    case 'sword':
      return t('+15% 战力');
    case 2:
    case 'armor':
      return t('+25% 战力');
    case 3:
    case 'jade':
      return t('+20% 修炼速度');
    default:
      return '';
  }
}

const SITE_VISUALS = {
  ember_ruin: {
    Icon: Flame,
    tone: 'ember',
    name: '焚天古墟',
    desc: '荒古火脉遗迹，赤炎器魂与朱果秘藏隐于断壁之间。',
  },
  frost_palace: {
    Icon: Snowflake,
    tone: 'frost',
    name: '北冥冰宫',
    desc: '万载玄冰仙殿，霜华阵禁深处蕴藏大量器魂与九叶灵芝。',
  },
  star_isle: {
    Icon: Sparkles,
    tone: 'star',
    name: '归墟星岛',
    desc: '悬于星海之巅的古仙残岛，星辰器魂与七彩莲静待强者采撷。',
  },
};

export function expeditionSiteName(siteKey, t) {
  const meta = SITE_VISUALS[siteKey];
  return meta ? t(meta.name) : siteKey || '';
}

// 佩印与苍穹远征事件语句，供宗门大事记与飘字复用（不改动 parts.jsx）。
export function expeditionEventSentence(ev, text, t) {
  if (!ev) return '';
  const who = ev.who ? text.name(ev.who) : '';
  switch (ev.k) {
    case 'charm':
      return t('赐予{{who}}「{{charm}}」', {
        who,
        charm: charmName(ev.n, t),
      });
    case 'expedition_start':
      return t('开启「{{site}}」苍穹远征（{{n}} 人成行）', {
        site: expeditionSiteName(ev.s, t),
        n: ev.n || 2,
      });
    case 'expedition_step': {
      const stage = ev.n || 1;
      if (ev.s === 'bold_win') {
        return t('第 {{stage}} 重强攻夺宝成功，战利品 ×1.6', { stage });
      }
      if (ev.s === 'bold_fail') {
        return t('第 {{stage}} 重强攻受挫，护宝半数撤离', { stage });
      }
      if (ev.s === 'steady_rough') {
        return t('第 {{stage}} 重遇险避锋，携半数战利品稳妥推进', { stage });
      }
      return t('第 {{stage}} 重稳健探查成功，顺利推进', { stage });
    }
    case 'expedition_essence':
      return t('远征斩获器魂 +{{n}}', { n: ev.n || 0 });
    case 'expedition': {
      const site = expeditionSiteName(ev.s, t);
      if (ev.n === 1) {
        return t('通关「{{site}}」苍穹远征，满载而归！', { site });
      }
      if (ev.n === 2) {
        return t('从「{{site}}」见好就收，安全带回全部战利品', { site });
      }
      return t('在「{{site}}」强攻受挫，携半数战利品撤回宗门', { site });
    }
    default:
      return '';
  }
}

function stageLogLabel(entry, t) {
  if (!entry) return '';
  const match = /^s(\d+)_(.+)$/.exec(entry);
  const stage = match ? Number(match[1]) : 1;
  const kind = match ? match[2] : entry;
  switch (kind) {
    case 'bold_win':
      return t('第 {{n}} 重 · 强攻大胜', { n: stage });
    case 'bold_fail':
      return t('第 {{n}} 重 · 强攻失利', { n: stage });
    case 'steady_rough':
      return t('第 {{n}} 重 · 稳妥避险', { n: stage });
    default:
      return t('第 {{n}} 重 · 稳健推进', { n: stage });
  }
}

function expeditionPower(d, guardianInTeam) {
  if (guardianInTeam && d.power_without_guardian != null) {
    return d.power_without_guardian;
  }
  return d.combat_power ?? d.power ?? 0;
}

function previewChances(team, stagePower, guardianInTeam) {
  const power = team.reduce(
    (sum, d) => sum + expeditionPower(d, guardianInTeam),
    0,
  );
  const lucky = team.filter((d) => d.trait === 'lucky').length;
  const denom = Math.max(1, stagePower || 1);
  const ratio = power / denom;
  const bold = Math.min(Math.max(Math.round(62 * ratio) + lucky * 4, 20), 90);
  const steady = Math.min(
    Math.max(Math.round(72 + 20 * ratio) + lucky * 3, 75),
    98,
  );
  return { power, bold, steady };
}

function hasLoot(cost) {
  return Boolean(cost && (cost.stone || cost.herb || cost.ore || cost.rep));
}

const DEFAULT_SITES = [
  {
    key: 'ember_ruin',
    min_hall: 3,
    min_realm: 1,
    power: 85,
    stage_loot: { stone: 180, herb: 90, ore: 60, rep: 15 },
    stage_essence: 12,
    clear_bonus: { stone: 260, herb: 130, ore: 90, rep: 25 },
    clear_essence: 18,
    rare_pool: 'zhuguo',
    rare_pct: 25,
    unlocked: false,
  },
  {
    key: 'frost_palace',
    min_hall: 4,
    min_realm: 2,
    power: 240,
    stage_loot: { stone: 360, herb: 180, ore: 120, rep: 30 },
    stage_essence: 24,
    clear_bonus: { stone: 520, herb: 260, ore: 180, rep: 45 },
    clear_essence: 32,
    rare_pool: 'lingzhi',
    rare_pct: 30,
    unlocked: false,
  },
  {
    key: 'star_isle',
    min_hall: 5,
    min_realm: 3,
    power: 680,
    stage_loot: { stone: 640, herb: 320, ore: 240, rep: 50 },
    stage_essence: 40,
    clear_bonus: { stone: 920, herb: 460, ore: 360, rep: 75 },
    clear_essence: 55,
    rare_pool: 'lotus',
    rare_pct: 35,
    unlocked: false,
  },
];

const ExpeditionPanel = ({ sect, now, busy, act, occupied = [] }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const hall = sect?.buildings?.find((b) => b.key === 'hall')?.level || 0;
  const exp = sect?.expedition || {
    active: null,
    clears: 0,
    runs_today: 0,
    daily_limit: 2,
    min_team: 2,
    max_team: 3,
    max_stage: 3,
    sites: DEFAULT_SITES.map((s) => ({ ...s, unlocked: hall >= s.min_hall })),
  };

  const unavailable = exp.busy ?? occupied;
  const sites = exp.sites?.length ? exp.sites : DEFAULT_SITES;
  const minTeam = exp.min_team || 2;
  const maxTeam = exp.max_team || 3;
  const maxStage = exp.max_stage || 3;
  const dailyLimit = exp.daily_limit || 2;
  const runsToday = exp.runs_today || 0;
  const limitReached = runsToday >= dailyLimit;

  const firstUnlocked =
    sites.find((s) => s.unlocked)?.key || sites[0]?.key || 'ember_ruin';
  const [selectedSiteKey, setSelectedSiteKey] = useState(firstUnlocked);
  const [teamIds, setTeamIds] = useState([]);

  const selectedSite = sites.find((s) => s.key === selectedSiteKey) || sites[0];

  const eligibleDisciples = useMemo(() => {
    const minRealm = selectedSite?.min_realm ?? 1;
    return (sect?.disciples || []).filter(
      (d) =>
        !d.mission &&
        !d.outpost &&
        !unavailable.includes(d.id) &&
        d.injured <= now &&
        d.realm >= minRealm,
    );
  }, [sect?.disciples, selectedSite?.min_realm, now, unavailable]);

  const chosen = useMemo(
    () => eligibleDisciples.filter((d) => teamIds.includes(d.id)),
    [eligibleDisciples, teamIds],
  );

  const guardianInTeam = (sect?.officers || []).some(
    (slot) =>
      slot.post === 'guardian' &&
      slot.active &&
      chosen.some((d) => d.id === slot.disciple_id),
  );
  const preview = previewChances(chosen, selectedSite?.power, guardianInTeam);

  const handleSelectSite = (key) => {
    setSelectedSiteKey(key);
    const minRealm = sites.find((s) => s.key === key)?.min_realm ?? 1;
    setTeamIds(chosen.filter((d) => d.realm >= minRealm).map((d) => d.id));
  };

  const toggleMember = (id) => {
    // 同步后新被占用的弟子不再占用选择名额。
    const ids = chosen.map((d) => d.id);
    if (ids.includes(id)) {
      setTeamIds(ids.filter((x) => x !== id));
    } else if (ids.length < maxTeam) {
      setTeamIds([...ids, id]);
    }
  };

  const autoSelectTeam = () => {
    const sorted = [...eligibleDisciples].sort(
      (a, b) => (b.combat_power || b.power) - (a.combat_power || a.power),
    );
    setTeamIds(sorted.slice(0, maxTeam).map((d) => d.id));
  };

  const handleStart = async () => {
    if (!selectedSite || chosen.length < minTeam || chosen.length > maxTeam) {
      return;
    }
    const ok = await act('start_expedition', {
      key: selectedSite.key,
      team: chosen.map((d) => d.id),
    });
    if (ok) {
      setTeamIds([]);
    }
  };

  const active = exp.active || null;
  const activeSite = active
    ? sites.find((s) => s.key === active.site) || null
    : null;
  const activeVisual = active
    ? SITE_VISUALS[active.site] || SITE_VISUALS.ember_ruin
    : null;
  const activeMembers = active
    ? (active.team || [])
        .map((id) => (sect?.disciples || []).find((d) => d.id === id))
        .filter(Boolean)
    : [];
  const activeStepFields = active?.run_id
    ? { run_id: active.run_id, expected_stage: active.stage }
    : {};

  return (
    <div className='sc-exp-panel' data-testid='expedition-panel'>
      <div className='sc-exp-summary'>
        <h4 className='sc-heading sc-exp-heading'>
          <Compass size={16} aria-hidden />
          {t('苍穹远征')}
          <span
            className='sc-exp-quota na-tabular-nums'
            data-testid='expedition-quota'
          >
            {t('今日 {{used}} / {{limit}} 次', {
              used: runsToday,
              limit: dailyLimit,
            })}
          </span>
          <span className='sc-muted na-tabular-nums'>
            {t('累计通关 {{n}} 次', { n: exp.clears || 0 })}
          </span>
        </h4>
        <p className='sc-muted sc-exp-intro'>
          {t(
            '组建 {{min}}–{{max}} 人精英小队深入上古秘境，逐重抉择战术：强攻夺宝收益 ×1.6 但失利会负伤撤离，稳健探查稳步推进，亦可随时见好就收带回全部战利品与器魂。',
            { min: minTeam, max: maxTeam },
          )}
        </p>
      </div>

      {active ? (
        <div
          className={`sc-exp-active is-${activeVisual?.tone || 'ember'}`}
          data-testid='expedition-active'
        >
          <div className='sc-exp-active-head'>
            <div className='sc-exp-active-title'>
              {activeVisual?.Icon && (
                <activeVisual.Icon size={17} aria-hidden />
              )}
              <strong>{expeditionSiteName(active.site, t)}</strong>
              <span
                className='sc-exp-stage-badge na-tabular-nums'
                data-testid='expedition-stage-badge'
              >
                {t('第 {{stage}} / {{max}} 重', {
                  stage: active.stage,
                  max: maxStage,
                })}
              </span>
            </div>
            <span className='sc-exp-power-vs na-tabular-nums'>
              {t('队战力 {{team}} / 本重 {{need}}', {
                team: active.team_power,
                need: active.stage_power,
              })}
            </span>
          </div>

          {/* 3 重进度步进条 */}
          <div
            className='sc-exp-stepper'
            role='list'
            aria-label={t('远征进度')}
            data-testid='expedition-stepper'
          >
            {Array.from({ length: maxStage }, (_, idx) => {
              const stageNum = idx + 1;
              const done = stageNum < active.stage;
              const current = stageNum === active.stage;
              return (
                <div
                  key={stageNum}
                  role='listitem'
                  className={`sc-exp-step${done ? ' is-done' : ''}${current ? ' is-current' : ''}`}
                >
                  <span className='sc-exp-step-dot na-tabular-nums'>
                    {done ? '✓' : stageNum}
                  </span>
                  <span className='sc-exp-step-label'>
                    {t('第 {{n}} 重', { n: stageNum })}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 出征小队与战报 */}
          <div className='sc-exp-squad'>
            {activeMembers.map((d) => (
              <span key={d.id} className='sc-exp-member-chip'>
                <strong>{text.name(d.name)}</strong>
                <span className='sc-muted'>
                  {realmLabel(text, t, d.realm, d.layer)}
                </span>
                {d.charm > 0 && (
                  <span className={`sc-charm-badge is-c${d.charm}`}>
                    {charmName(d.charm, t)}
                  </span>
                )}
              </span>
            ))}
          </div>

          {active.log?.length > 0 && (
            <div className='sc-exp-log'>
              {active.log.map((entry, idx) => (
                <span key={`${entry}-${idx}`} className='sc-exp-log-tag'>
                  {stageLogLabel(entry, t)}
                </span>
              ))}
            </div>
          )}

          {/* 累计战利品预览 */}
          <div className='sc-exp-spoils' data-testid='expedition-spoils'>
            <div className='sc-exp-spoils-head'>
              <span>{t('当前行囊战利品')}</span>
              {activeSite && (
                <span className='sc-muted'>
                  {t('通关第 3 重额外获赠宝箱（含器魂 +{{n}}）', {
                    n: activeSite.clear_essence,
                  })}
                </span>
              )}
            </div>
            <div className='sc-exp-spoils-chips'>
              {hasLoot(active.loot) || active.essence > 0 || active.rare ? (
                <>
                  <CostChips cost={active.loot} sign='+' />
                  {active.essence > 0 && (
                    <span className='sc-chip is-essence'>
                      <Sparkles size={12} aria-hidden />
                      {t('器魂 +{{n}}', { n: active.essence })}
                    </span>
                  )}
                  {active.rare && (
                    <span className='sc-chip is-pill'>
                      {text.rares?.[active.rare] || active.rare} ×1
                    </span>
                  )}
                </>
              ) : (
                <span className='sc-muted'>
                  {t('尚未入袋，抉择本重战术即可开始累积战利品')}
                </span>
              )}
            </div>
          </div>

          {/* 三项战术按钮 */}
          <div className='sc-exp-tactics' data-testid='expedition-actions'>
            <button
              type='button'
              className='sc-exp-tactic is-bold'
              data-testid='expedition-btn-bold'
              disabled={busy}
              onClick={() =>
                act('expedition_step', {
                  option: 'bold',
                  ...activeStepFields,
                })
              }
            >
              <span className='sc-exp-tactic-top'>
                <Swords size={15} aria-hidden />
                <strong>{t('强攻夺宝')}</strong>
                <span className='sc-exp-odds na-tabular-nums'>
                  {active.bold_chance}%
                </span>
              </span>
              <span className='sc-exp-tactic-desc'>
                {t('胜则战利品与器魂 ×1.6；败则伤一人并携半数撤离')}
              </span>
            </button>

            <button
              type='button'
              className='sc-exp-tactic is-steady'
              data-testid='expedition-btn-steady'
              disabled={busy}
              onClick={() =>
                act('expedition_step', {
                  option: 'steady',
                  ...activeStepFields,
                })
              }
            >
              <span className='sc-exp-tactic-top'>
                <Shield size={15} aria-hidden />
                <strong>{t('稳健探查')}</strong>
                <span className='sc-exp-odds na-tabular-nums'>
                  {active.steady_chance}%
                </span>
              </span>
              <span className='sc-exp-tactic-desc'>
                {t('高稳妥率收获标准战利品与器魂，无负伤风险')}
              </span>
            </button>

            <button
              type='button'
              className='sc-exp-tactic is-extract'
              data-testid='expedition-btn-extract'
              disabled={busy}
              onClick={() =>
                act('expedition_step', {
                  option: 'extract',
                  ...activeStepFields,
                })
              }
            >
              <span className='sc-exp-tactic-top'>
                <Flag size={15} aria-hidden />
                <strong>{t('见好就收')}</strong>
                <span className='sc-exp-odds'>{t('安全撤离')}</span>
              </span>
              <span className='sc-exp-tactic-desc'>
                {t('立刻结束本次远征，100% 带回已累积战利品与器魂')}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 三大秘境选择器 */}
          <div
            className='sc-exp-sites'
            role='radiogroup'
            aria-label={t('选择远征秘境')}
          >
            {sites.map((site) => {
              const meta = SITE_VISUALS[site.key] || SITE_VISUALS.ember_ruin;
              const Icon = meta.Icon;
              const selected = selectedSite?.key === site.key;
              return (
                <button
                  key={site.key}
                  type='button'
                  role='radio'
                  aria-checked={selected}
                  data-testid={`expedition-site-${site.key}`}
                  className={`sc-exp-site is-${meta.tone}${selected ? ' is-selected' : ''}${site.unlocked ? '' : ' is-locked'}`}
                  onClick={() => handleSelectSite(site.key)}
                >
                  <div className='sc-exp-site-head'>
                    {site.unlocked ? (
                      <Icon size={16} aria-hidden />
                    ) : (
                      <Lock size={15} aria-hidden />
                    )}
                    <strong>{t(meta.name)}</strong>
                    <span className='sc-exp-site-req'>
                      {site.unlocked
                        ? t('需{{realm}}及以上', {
                            realm: text.realms[site.min_realm],
                          })
                        : t('主殿 {{level}} 级解锁', { level: site.min_hall })}
                    </span>
                  </div>
                  <p className='sc-exp-site-desc'>{t(meta.desc)}</p>
                  <div className='sc-exp-site-meta'>
                    <span className='sc-muted na-tabular-nums'>
                      {t('首重推荐战力 {{power}}', { power: site.power })}
                    </span>
                    <span className='sc-chip is-essence'>
                      <Sparkles size={11} aria-hidden />
                      {t('每重器魂 +{{n}}', { n: site.stage_essence })}
                    </span>
                    {site.rare_pool && (
                      <span className='sc-chip is-pill'>
                        {text.rares?.[site.rare_pool] || site.rare_pool}{' '}
                        {site.rare_pct}%
                      </span>
                    )}
                  </div>
                  <div className='sc-exp-site-loot'>
                    <CostChips cost={site.stage_loot} sign='+' />
                  </div>
                </button>
              );
            })}
          </div>

          {/* 2-3 人出征队伍选择 */}
          {selectedSite && (
            <div className='sc-exp-picker' data-testid='expedition-team-picker'>
              <div className='sc-exp-picker-head'>
                <strong>
                  {t('编组远征小队 · {{site}}', {
                    site: expeditionSiteName(selectedSite.key, t),
                  })}
                </strong>
                <span className='sc-muted'>
                  {t('选择 {{min}}–{{max}} 名空闲且达到{{realm}}的弟子', {
                    min: minTeam,
                    max: maxTeam,
                    realm: text.realms[selectedSite.min_realm],
                  })}
                </span>
                <span className='sc-spacer' />
                {eligibleDisciples.length >= minTeam && (
                  <Button
                    size='small'
                    type='tertiary'
                    disabled={busy}
                    onClick={autoSelectTeam}
                  >
                    {t('一键选强')}
                  </Button>
                )}
              </div>

              {!selectedSite.unlocked ? (
                <span className='sc-hint'>
                  {t('主殿升至 {{level}} 级后解锁「{{site}}」', {
                    level: selectedSite.min_hall,
                    site: expeditionSiteName(selectedSite.key, t),
                  })}
                </span>
              ) : eligibleDisciples.length < minTeam ? (
                <span className='sc-hint'>
                  {t(
                    '当前空闲且达到{{realm}}的弟子不足 {{min}} 名（现有 {{have}} 名）',
                    {
                      realm: text.realms[selectedSite.min_realm],
                      min: minTeam,
                      have: eligibleDisciples.length,
                    },
                  )}
                </span>
              ) : (
                <div className='sc-exp-roster'>
                  {eligibleDisciples.map((d) => {
                    const checked = teamIds.includes(d.id);
                    const full = !checked && chosen.length >= maxTeam;
                    return (
                      <Checkbox
                        key={d.id}
                        checked={checked}
                        disabled={busy || full}
                        onChange={() => toggleMember(d.id)}
                      >
                        <span className='sc-pick-name'>
                          {text.name(d.name)}
                          <ElementTag element={d.element} />
                          {d.charm > 0 && (
                            <span className={`sc-charm-badge is-c${d.charm}`}>
                              {charmName(d.charm, t)}
                            </span>
                          )}
                          <span className='sc-muted na-tabular-nums'>
                            {realmLabel(text, t, d.realm, d.layer)} ·{' '}
                            {t('战力 {{power}}', {
                              power: expeditionPower(d, guardianInTeam),
                            })}
                          </span>
                        </span>
                      </Checkbox>
                    );
                  })}
                </div>
              )}

              <div className='sc-exp-picker-foot'>
                <div className='sc-exp-preview na-tabular-nums'>
                  <span>
                    {t('小队战力 {{power}} / 推荐 {{need}}', {
                      power: preview.power,
                      need: selectedSite.power,
                    })}
                  </span>
                  {chosen.length >= minTeam && (
                    <span className='sc-muted'>
                      {t('首重预估：强攻 {{bold}}% · 稳健 {{steady}}%', {
                        bold: preview.bold,
                        steady: preview.steady,
                      })}
                    </span>
                  )}
                </div>
                <Button
                  size='small'
                  theme='solid'
                  data-testid='expedition-start-btn'
                  disabled={
                    busy ||
                    limitReached ||
                    !selectedSite.unlocked ||
                    chosen.length < minTeam ||
                    chosen.length > maxTeam
                  }
                  onClick={handleStart}
                >
                  {limitReached
                    ? t('今日次数已用尽')
                    : t('启程远征（{{n}}/{{max}}）', {
                        n: chosen.length,
                        max: maxTeam,
                      })}
                </Button>
              </div>
              {guardianInTeam && (
                <p
                  className='sc-hint'
                  data-testid='expedition-guardian-warning'
                >
                  {t('护法随队出征期间，全队的护法战力加成暂停。')}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ExpeditionPanel;
