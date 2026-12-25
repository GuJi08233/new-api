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
import { Heart, PawPrint, Pencil, Sparkles, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Bar,
  CostChips,
  ElementTag,
  TalentTag,
  canAfford,
  formatLeft,
  useSectText,
} from '../../sect/parts';
import BeastArt from '../art/BeastArt';
import { useWendaoConfirm } from '../confirm';
import { useWendaoNow } from '../context';
import BeastPatrolPanel from './BeastPatrolPanel';
import {
  beastMove,
  beastSkillCooldownSec,
  getBaitText,
  getBeastSkillText,
  getBeastStageNames,
  getBeastText,
  getFeedText,
} from './text';

const BEAST_KINDS_ORDER = ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'];

const DEFAULT_BOND_SPECS = [
  { id: 'element_trio', mods: { vigor: 15 }, power_pct: 10 },
  { id: 'element_full', mods: { damage: 8, regen: 10 }, power_pct: 20 },
  { id: 'fox_aura', mods: { focus: 6 }, power_pct: 10 },
  { id: 'sage_chorus', mods: { damage: 10, vigor: 30 }, power_pct: 15 },
];

const getBeastBondMeta = (t) => ({
  element_trio: {
    name: t('五行聚灵'),
    desc: t('万灵图鉴收录至少 3 种五行灵兽'),
  },
  element_full: {
    name: t('五行圆满'),
    desc: t('万灵图鉴集齐全部 5 种五行灵兽'),
  },
  fox_aura: {
    name: t('九尾灵韵'),
    desc: t('万灵图鉴收录稀有九尾灵狐'),
  },
  sage_chorus: {
    name: t('圣兽齐鸣'),
    desc: t('至少 2 种灵兽在图鉴中达到圣兽阶'),
  },
});

function resolveBeastBonds(hero, info) {
  if (hero.beast_bonds?.bonds?.length) {
    return hero.beast_bonds;
  }
  const dex = hero.beast_dex || {};
  const elemCount = BEAST_KINDS_ORDER.slice(0, 5).filter(
    (kind) => (dex[kind] || 0) >= 1,
  ).length;
  const sageCount = BEAST_KINDS_ORDER.filter(
    (kind) => (dex[kind] || 0) >= 3,
  ).length;
  const hasFox = (dex.hu || 0) >= 1;
  const specs = info.beast_bonds?.bonds?.length
    ? info.beast_bonds.bonds
    : DEFAULT_BOND_SPECS;
  const activeIds = [];
  let powerPct = 0;
  const bonds = specs.map((spec) => {
    let progress = 0;
    let target = 1;
    if (spec.id === 'element_trio') {
      progress = elemCount;
      target = 3;
    } else if (spec.id === 'element_full') {
      progress = elemCount;
      target = 5;
    } else if (spec.id === 'fox_aura') {
      progress = hasFox ? 1 : 0;
      target = 1;
    } else if (spec.id === 'sage_chorus') {
      progress = sageCount;
      target = 2;
    }
    const active = progress >= target;
    if (active) {
      activeIds.push(spec.id);
      powerPct += spec.power_pct || 0;
    }
    return {
      id: spec.id,
      active,
      progress: Math.min(progress, target),
      target,
      mods: spec.mods || {},
      power_pct: spec.power_pct || 0,
    };
  });
  return {
    owned_count: BEAST_KINDS_ORDER.filter((kind) => (dex[kind] || 0) >= 1)
      .length,
    total_count: BEAST_KINDS_ORDER.length,
    active_ids: activeIds,
    bonds,
    mods: {},
    power_pct: powerPct,
  };
}

const beastModTags = (mods, t) => {
  if (!mods) return [];
  const tags = [];
  if (mods.damage)
    tags.push({
      key: 'damage',
      tone: 'offense',
      label: t('伤害 +{{n}}%', { n: mods.damage }),
    });
  if (mods.haste)
    tags.push({
      key: 'haste',
      tone: 'offense',
      label: t('法宝冷却 -{{n}}%', { n: mods.haste }),
    });
  if (mods.reach)
    tags.push({
      key: 'reach',
      tone: 'offense',
      label: t('近战范围 +{{n}}%', { n: mods.reach }),
    });
  if (mods.pierce)
    tags.push({
      key: 'pierce',
      tone: 'offense',
      label: t('穿透 +{{n}}', { n: mods.pierce }),
    });
  if (mods.vigor)
    tags.push({
      key: 'vigor',
      tone: 'defense',
      label: t('生命 +{{n}}', { n: mods.vigor }),
    });
  if (mods.ward)
    tags.push({
      key: 'ward',
      tone: 'defense',
      label: t('护心 ×{{n}}', { n: mods.ward }),
    });
  if (mods.speed)
    tags.push({
      key: 'speed',
      tone: 'utility',
      label: t('移速 +{{n}}%', { n: mods.speed }),
    });
  if (mods.regen)
    tags.push({
      key: 'regen',
      tone: 'utility',
      label: t('回灵 +{{n}}%', { n: mods.regen }),
    });
  if (mods.focus)
    tags.push({
      key: 'focus',
      tone: 'utility',
      label: t('法术冷却 -{{n}}%', { n: mods.focus }),
    });
  if (mods.dodge)
    tags.push({
      key: 'dodge',
      tone: 'utility',
      label: t('身法冷却 -{{n}}%', { n: mods.dodge }),
    });
  return tags;
};

const BeastAwakening = ({
  beast,
  name,
  rules,
  hero,
  res,
  rare,
  busy,
  act,
  patrolling,
}) => {
  const { t } = useTranslation();
  const { resources, rares } = useSectText();
  const level = beast.awaken ?? 0;
  const maxLevel = beast.max_awaken ?? rules.max_awaken;
  if (!maxLevel) return null;

  const sacredStage = rules.stage_levels.length - 1;
  const growing = beast.stage < sacredStage;
  const maxed = level >= maxLevel;
  const power = rules.awaken_power_pct?.[level];
  const nextPower = rules.awaken_power_pct?.[level + 1];
  // 视图明确返回 null 时不可觉醒。仅在缺少该字段时按当前阶查规则表。
  const cost =
    beast.next_awaken_cost === undefined
      ? rules.awaken_costs?.[level]
      : beast.next_awaken_cost;
  const costs =
    !growing && !maxed && cost
      ? [
          { name: resources.stone, need: cost.stone, have: res?.stone ?? 0 },
          {
            name: resources.essence,
            need: cost.essence,
            have: hero.essence ?? 0,
          },
          {
            name: rares[cost.rare],
            need: cost.rare_n,
            have: rare?.[cost.rare] ?? 0,
          },
        ]
      : [];
  const short = costs.some(({ need, have }) => have < need);
  const detailsId = `beast-awaken-details-${beast.id}`;
  const label = t('觉醒{{name}}至 {{n}} 阶', { name, n: level + 1 });
  return (
    <div className='cv-awaken' data-testid={`beast-awaken-${beast.id}`}>
      <div className='cv-awaken-head na-tabular-nums'>
        <strong>{t('觉醒 {{n}} 阶', { n: level })}</strong>
        {power != null && <span>{t('力道 +{{pct}}%', { pct: power })}</span>}
        {costs.length > 0 && nextPower != null && (
          <span>{t('下一阶力道 +{{pct}}%', { pct: nextPower })}</span>
        )}
      </div>
      <div className='cv-room-foot'>
        <span id={detailsId} className='cv-cost-line'>
          {growing
            ? t('进化至圣兽（{{stage}} 阶）后可觉醒', { stage: sacredStage })
            : maxed
              ? t('觉醒已满阶')
              : costs.map(({ name, need, have }) => (
                  <span
                    key={name}
                    className={`sc-chip${have < need ? ' is-short' : ''}`}
                  >
                    {t('{{name}} × {{n}}', { name, n: need })}
                    {have < need && (
                      <strong>{t('还缺 {{n}}', { n: need - have })}</strong>
                    )}
                  </span>
                ))}
        </span>
        {!maxed && (
          <Button
            size='small'
            theme='solid'
            aria-label={label}
            aria-describedby={detailsId}
            title={label}
            data-testid={`beast-awaken-btn-${beast.id}`}
            disabled={busy || patrolling || !costs.length || short}
            onClick={() =>
              act('awaken_beast', { beast: beast.id, expected_awaken: level })
            }
          >
            {t('觉醒')}
          </Button>
        )}
      </div>
    </div>
  );
};

// 一只灵兽(或一颗蛋)：画像、名字、资质、等级与经验、亲密、招式，以及喂养、嬉戏、出战、进化、觉醒、起名与放生。
const BeastCard = React.memo(function BeastCard({
  info,
  beast,
  hero,
  res,
  pills,
  rare,
  now: nowProp,
  busy,
  act,
}) {
  const now = useWendaoNow(
    (time) => nowProp ?? Math.min(time, beast.hatch || 0),
  );
  const { t } = useTranslation();
  const confirm = useWendaoConfirm();
  const sectText = useSectText();
  const kinds = getBeastText(t);
  const skills = getBeastSkillText(t);
  const stages = getBeastStageNames(t);
  const feeds = getFeedText(t);
  const rules = info.beast;
  const [naming, setNaming] = useState(null);
  const [pickedBatchFeed, setPickedBatchFeed] = useState(null);
  const out = hero.beast_out === beast.id;
  const patrolling = (hero.beast_patrols || []).some(
    (patrol) => patrol.beast_id === beast.id,
  );
  const kindInfo = kinds[beast.kind];
  const skillInfo = skills[beast.kind];
  const activeSets = hero.equip_summary?.sets || [];
  const beastElement =
    typeof beast.element === 'number'
      ? beast.element
      : (kindInfo?.element ?? -1);
  const resonated =
    typeof beast.resonance === 'boolean'
      ? beast.resonance
      : beast.kind === 'hu'
        ? activeSets.length > 0
        : beastElement >= 0 &&
          activeSets.some((setBonus) => setBonus.element === beastElement);
  const cdSec = beastSkillCooldownSec(beast.stage, resonated, beast.skill_cd);

  const release = () =>
    confirm({
      title: t('放生这只灵兽？'),
      content: t('放生以后它回到山林，不会再回来；宗门得到一点声望。'),
      okType: 'danger',
      onOk: () => act('release', { beast: beast.id }),
    });

  if (beast.hatch) {
    return (
      <div className='cv-beast is-egg'>
        <div className='cv-beast-top'>
          <BeastArt egg />
          <div className='cv-beast-body'>
            <strong>{t('灵兽蛋')}</strong>
            <p className='cv-room-desc'>
              {now >= beast.hatch
                ? t('蛋壳裂开了，马上就能见到它')
                : t('{{time}}后孵化，孵出来才知道是什么灵兽', {
                    time: formatLeft(beast.hatch - now, t),
                  })}
            </p>
            <div className='cv-room-foot'>
              <Button
                size='small'
                type='tertiary'
                disabled={busy}
                onClick={release}
              >
                {t('放生')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const name = beast.name || kinds[beast.kind]?.name;
  const capped = beast.level >= beast.cap;
  const stageCap = rules.stage_levels[beast.stage];
  const evo =
    beast.stage < rules.evolutions.length && beast.level >= stageCap
      ? rules.evolutions[beast.stage]
      : null;
  const fedOut = beast.fed_today >= rules.feeds_per_day;
  const remainingFeeds = Math.max(0, rules.feeds_per_day - beast.fed_today);
  const feedAffordableCount = (feed) => {
    if (!feed) return 0;
    if (feed.pill) return pills?.[feed.pill] || 0;
    const cost = feed.cost || {};
    let maxN = Infinity;
    for (const [k, need] of Object.entries(cost)) {
      if (need > 0) {
        maxN = Math.min(maxN, Math.floor((res?.[k] || 0) / need));
      }
    }
    return Number.isFinite(maxN) ? Math.max(0, maxN) : 0;
  };
  const batchFeed =
    (pickedBatchFeed && rules.feeds.find((f) => f.key === pickedBatchFeed)) ||
    rules.feeds.find((f) => feedAffordableCount(f) > 0) ||
    rules.feeds[0];
  const batchCanCount = Math.min(
    remainingFeeds,
    feedAffordableCount(batchFeed),
  );
  const modTags = beastModTags(beast.mods, t);
  const maxAptitude = info.beast_bonds?.max_aptitude ?? 5;
  const refinePill = info.beast_bonds?.refine_pill || 'marrow';
  const refineEssence = info.beast_bonds?.refine_essence ?? 40;
  const canRefineAptitude = (beast.aptitude || 0) < maxAptitude;
  const haveRefinePill = pills?.[refinePill] || 0;
  const haveEssence = hero.essence || 0;
  const shortRefinePill = haveRefinePill < 1;
  const shortRefineEssence = haveEssence < refineEssence;
  return (
    <div
      className={`cv-beast ${out ? 'is-out' : ''}${patrolling ? ' is-patrolling' : ''}`}
    >
      <div className='cv-beast-top'>
        <BeastArt kind={beast.kind} stage={beast.stage} active={out} />
        <div className='cv-beast-body'>
          <div className='cv-relic-head'>
            <strong>{name}</strong>
            <button
              type='button'
              className='cv-icon-btn'
              aria-label={t('起名')}
              onClick={() => setNaming(beast.name || '')}
            >
              <Pencil size={13} />
            </button>
            {kinds[beast.kind]?.element >= 0 ? (
              <ElementTag element={kinds[beast.kind].element} />
            ) : (
              <span className='cv-kind is-edge'>{t('稀有')}</span>
            )}
            <TalentTag talent={beast.aptitude} />
            <span className='cv-stage'>{stages[beast.stage]}</span>
            {resonated && (
              <span
                className='cv-resonance-badge'
                data-testid={`beast-resonance-${beast.id}`}
              >
                <Sparkles size={11} aria-hidden />
                {t('五行共鸣已激活')}
              </span>
            )}
            {out && <span className='cv-worn'>{t('出战中')}</span>}
            {patrolling && (
              <span className='cv-worn'>
                {t('wendao.beastPatrol.patrolling')}
              </span>
            )}
          </div>
          {modTags.length > 0 ? (
            <div className='cv-beast-mods'>
              {modTags.map((tag) => (
                <span key={tag.key} className={`cv-beast-mod is-${tag.tone}`}>
                  {tag.label}
                </span>
              ))}
            </div>
          ) : (
            <p className='cv-room-effect'>
              {beastMove(t, beast.kind, beast.power)}
            </p>
          )}
        </div>
      </div>
      {skillInfo && (
        <div
          className={`cv-beast-skill${resonated ? ' is-resonated' : ''}`}
          data-testid={`beast-skill-${beast.id}`}
        >
          <div className='cv-beast-skill-head'>
            <strong>{t('战场灵技：{{name}}', { name: skillInfo.name })}</strong>
            <span className='cv-beast-skill-cd na-tabular-nums'>
              {resonated
                ? t('共鸣冷却 {{sec}} 秒 · 威力 +20%', { sec: cdSec })
                : t('冷却 {{sec}} 秒', { sec: cdSec })}
            </span>
          </div>
          <p className='cv-room-desc'>{skillInfo.desc}</p>
          {!resonated && (
            <span className='cv-beast-skill-hint'>
              {beast.kind === 'hu'
                ? t(
                    '激活任意 2 件本命法器五行套装即可触发共鸣（冷却 -0.5 秒 · 威力 +20%）',
                  )
                : t(
                    '穿戴同五行 2 件本命法器激活共鸣（冷却 -0.5 秒 · 威力 +20%）',
                  )}
            </span>
          )}
        </div>
      )}
      {naming !== null && (
        <div className='cv-naming'>
          <Input
            size='small'
            value={naming}
            maxLength={rules.max_name}
            placeholder={kinds[beast.kind]?.name}
            onChange={setNaming}
          />
          <Button
            size='small'
            theme='solid'
            disabled={busy}
            onClick={async () => {
              const data = await act('rename', {
                beast: beast.id,
                name: naming,
              });
              if (data) setNaming(null);
            }}
          >
            {t('确定')}
          </Button>
          <Button size='small' type='tertiary' onClick={() => setNaming(null)}>
            {t('取消')}
          </Button>
        </div>
      )}
      <div className='cv-beast-stat'>
        <span className='na-tabular-nums'>
          {t('{{n}} 级', { n: beast.level })}
          {capped && ` · ${t('已到上限')}`}
        </span>
        <Bar
          value={capped ? 1 : beast.exp}
          max={capped ? 1 : rules.exp_need[beast.level]}
        />
      </div>
      <div className='cv-beast-stat'>
        <span className='na-tabular-nums'>
          <Heart size={12} aria-hidden /> {t('亲密 {{n}}', { n: beast.bond })}
        </span>
        <Bar value={beast.bond} max={rules.max_bond} kind='bond' />
      </div>
      {evo && (
        <div className='cv-room-foot cv-evolve'>
          <span className='cv-cost-line'>
            <CostChips cost={evo.cost} have={res} />
            <span
              className={`sc-chip is-rare${(rare?.[evo.rare] || 0) < evo.rare_n ? ' is-short' : ''}`}
            >
              <Sparkles size={13} />
              {sectText.rares[evo.rare]} × {evo.rare_n}
            </span>
          </span>
          <Button
            size='small'
            theme='solid'
            disabled={
              busy ||
              patrolling ||
              (rare?.[evo.rare] || 0) < evo.rare_n ||
              !canAfford(evo.cost, res)
            }
            onClick={() => act('evolve', { beast: beast.id })}
          >
            {t('进化为{{stage}}', { stage: stages[beast.stage + 1] })}
          </Button>
        </div>
      )}
      <BeastAwakening
        beast={beast}
        name={name || t('灵兽')}
        rules={rules}
        hero={hero}
        res={res}
        rare={rare}
        patrolling={patrolling}
        busy={busy}
        act={act}
      />
      {canRefineAptitude && (
        <div
          className='cv-room-foot cv-refine-aptitude'
          data-testid={`beast-refine-bar-${beast.id}`}
        >
          <span className='cv-cost-line'>
            <span
              className={`sc-chip is-rare${shortRefinePill ? ' is-short' : ''}`}
            >
              <Sparkles size={12} aria-hidden />
              {t('洗髓丹 × 1')} ({haveRefinePill})
            </span>
            <span
              className={`mr-ess-chip na-tabular-nums${shortRefineEssence ? ' is-short' : ''}`}
            >
              {t('器魂 × {{n}}', { n: refineEssence })} ({haveEssence})
            </span>
          </span>
          <Button
            size='small'
            theme='solid'
            data-testid={`beast-refine-btn-${beast.id}`}
            disabled={
              busy || patrolling || shortRefinePill || shortRefineEssence
            }
            onClick={() => act('refine_beast_aptitude', { beast: beast.id })}
          >
            {t('灵兽洗髓')}
          </Button>
        </div>
      )}
      <div className='cv-beast-actions'>
        <Button
          size='small'
          theme={out ? 'light' : 'solid'}
          icon={<Swords size={13} />}
          disabled={busy || patrolling}
          onClick={() => act('summon', { beast: out ? 0 : beast.id })}
        >
          {out ? t('休息') : t('出战')}
        </Button>
        <Button
          size='small'
          icon={<PawPrint size={13} />}
          disabled={
            busy ||
            patrolling ||
            beast.played_today ||
            beast.bond >= rules.max_bond
          }
          onClick={() => act('play', { beast: beast.id })}
        >
          {beast.played_today ? t('今天玩过了') : t('嬉戏')}
        </Button>
        {rules.feeds.map((feed) => {
          const short = feed.pill
            ? (pills?.[feed.pill] || 0) < 1
            : !canAfford(feed.cost, res);
          return (
            <Button
              key={feed.key}
              size='small'
              disabled={busy || patrolling || capped || fedOut || short}
              onClick={() => act('feed', { beast: beast.id, item: feed.key })}
            >
              {feeds[feed.key]}
              {feed.pill ? ` (${pills?.[feed.pill] || 0})` : ''}
            </Button>
          );
        })}
        <Button
          size='small'
          type='tertiary'
          disabled={busy || patrolling}
          onClick={release}
        >
          {t('放生')}
        </Button>
      </div>
      {batchFeed && (
        <div
          className='cv-beast-batch'
          data-testid={`beast-batch-bar-${beast.id}`}
        >
          <div className='cv-beast-batch-picks'>
            {rules.feeds.map((feed) => (
              <button
                key={feed.key}
                type='button'
                data-testid={`beast-batch-pick-${beast.id}-${feed.key}`}
                className={`cv-beast-batch-pick${batchFeed.key === feed.key ? ' is-active' : ''}`}
                onClick={() => setPickedBatchFeed(feed.key)}
              >
                {feeds[feed.key]}
              </button>
            ))}
          </div>
          <Button
            size='small'
            theme='solid'
            icon={<Sparkles size={12} />}
            data-testid={`beast-feed-batch-${beast.id}`}
            disabled={
              busy || patrolling || capped || fedOut || batchCanCount < 1
            }
            onClick={() =>
              act('feed_beast_batch', {
                beast: beast.id,
                item: batchFeed.key,
                count: remainingFeeds,
              })
            }
          >
            {t('一键喂满今日次数')}
          </Button>
        </div>
      )}
      <p className='cv-room-desc'>
        {t(
          '今天喂了 {{n}} / {{max}} 次；喂一次经验：灵草 {{herb}}、聚气丹 {{qi}}、培元丹 {{py}}',
          {
            n: beast.fed_today,
            max: rules.feeds_per_day,
            herb: rules.feeds[0].exp,
            qi: rules.feeds[1].exp,
            py: rules.feeds[2].exp,
          },
        )}
      </p>
    </div>
  );
});

// 兽苑：万灵图鉴与羁绊、引兽(三种饵料)与养着的灵兽。
const Beasts = ({ info, hero, res, pills, rare, now: nowProp, busy, act }) => {
  const now = useWendaoNow(
    (time) => nowProp ?? Math.min(time, hero.lure_ready || 0),
  );
  const { t } = useTranslation();
  const sectText = useSectText();
  const baits = getBaitText(t);
  const kinds = getBeastText(t);
  const stages = getBeastStageNames(t);
  const bondMeta = getBeastBondMeta(t);
  const rules = info.beast;
  const den = hero.cave.den || 0;
  const full = hero.beasts.length >= hero.beast_slots;
  const cooling = hero.lure_ready > now;
  const dex = hero.beast_dex || {};
  const bondSummary = resolveBeastBonds(hero, info);
  return (
    <div className='cv-furnace'>
      <div className='cv-summary'>
        <span>
          {t('兽苑 {{n}} 级 · 灵兽 {{have}} / {{slots}}', {
            n: den,
            have: hero.beasts.length,
            slots: hero.beast_slots,
          })}
        </span>
        <span>
          {t('等级上限：兽苑等级 × {{n}}，到 {{a}}、{{b}} 级要进化', {
            n: rules.den_level_cap,
            a: rules.stage_levels[0],
            b: rules.stage_levels[1],
          })}
        </span>
      </div>
      <p className='jn-muted'>
        {t(
          '出战灵兽为历练斗法提供整场加成，打赢了也长经验与亲密；等级、资质与亲密提高加成。灵兽带不进九幽秘境',
        )}
      </p>
      <section className='cv-dex-panel' data-testid='beast-dex-panel'>
        <div className='cv-dex-head'>
          <h5 className='cv-title'>{t('万灵图鉴与羁绊')}</h5>
          <span className='cv-dex-count na-tabular-nums'>
            {t('图鉴 {{have}} / {{total}} · 羁绊 {{active}} / {{bonds}}', {
              have: bondSummary.owned_count,
              total: bondSummary.total_count,
              active: bondSummary.active_ids?.length || 0,
              bonds: bondSummary.bonds.length,
            })}
          </span>
        </div>
        <p className='cv-room-desc'>
          {t(
            '孵化与进化自动记入万灵图鉴，放生不回退；已激活羁绊永久累加生效，仅作用于历练斗法（不带入九幽秘境）',
          )}
        </p>
        <div className='cv-dex-grid'>
          {BEAST_KINDS_ORDER.map((kind) => {
            const tier = dex[kind] || 0;
            const kindInfo = kinds[kind];
            const stageLabel =
              tier > 0
                ? stages[Math.min(tier - 1, stages.length - 1)]
                : t('未收录');
            return (
              <div
                key={kind}
                className={`cv-dex-badge${tier >= 3 ? ' is-sage' : tier > 0 ? ' is-owned' : ' is-unowned'}`}
                data-testid={`beast-dex-${kind}`}
              >
                <div className='cv-dex-badge-top'>
                  <strong>{kindInfo?.name || kind}</strong>
                  {kindInfo?.element >= 0 ? (
                    <ElementTag element={kindInfo.element} />
                  ) : (
                    <span className='cv-kind is-edge'>{t('稀有')}</span>
                  )}
                </div>
                <span className='cv-dex-tier'>{stageLabel}</span>
              </div>
            );
          })}
        </div>
        <div className='cv-bonds-grid'>
          {bondSummary.bonds.map((bond) => {
            const meta = bondMeta[bond.id] || { name: bond.id, desc: '' };
            const tags = beastModTags(bond.mods, t);
            return (
              <div
                key={bond.id}
                className={`cv-bond-card${bond.active ? ' is-active' : ' is-locked'}`}
                data-testid={`beast-bond-${bond.id}`}
              >
                <div className='cv-bond-head'>
                  <strong>{meta.name}</strong>
                  <span className='cv-bond-state na-tabular-nums'>
                    {bond.active
                      ? t('已激活')
                      : t('未激活 {{have}} / {{need}}', {
                          have: bond.progress,
                          need: bond.target,
                        })}
                  </span>
                </div>
                <p className='cv-room-desc'>{meta.desc}</p>
                <div className='cv-beast-mods'>
                  {tags.map((tag) => (
                    <span
                      key={tag.key}
                      className={`cv-beast-mod is-${tag.tone}`}
                    >
                      {tag.label}
                    </span>
                  ))}
                  {bond.power_pct > 0 && (
                    <span className='cv-beast-mod is-offense'>
                      {t('灵兽灵技威力 +{{n}}%', { n: bond.power_pct })}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {den === 0 ? (
        <p className='cv-hint'>{t('先在洞府开辟兽苑，才能引来灵兽')}</p>
      ) : (
        <>
          <h5 className='cv-title'>{t('引兽')}</h5>
          <p className='jn-muted'>
            {cooling
              ? t('刚引过一次，{{time}}后才能再引', {
                  time: formatLeft(hero.lure_ready - now, t),
                })
              : full
                ? t('兽苑满了，扩建兽苑或放生一只才能再引')
                : t('每 {{h}} 小时能引一次，引来的蛋 {{egg}} 小时孵化', {
                    h: rules.lure_cooldown / 3600,
                    egg: rules.hatch / 3600,
                  })}
          </p>
          <div className='cv-relics'>
            {rules.baits.map((bait) => {
              const shortRare = bait.rare && (rare?.[bait.rare] || 0) < 1;
              return (
                <div key={bait.key} className='cv-relic'>
                  <div className='cv-relic-head'>
                    <PawPrint size={16} />
                    <strong>{baits[bait.key].name}</strong>
                    {bait.fox_pct > 0 && (
                      <span className='cv-worn'>
                        {t('九尾灵狐 {{n}}%', { n: bait.fox_pct })}
                      </span>
                    )}
                  </div>
                  <p className='cv-room-desc'>{baits[bait.key].desc}</p>
                  <div className='cv-room-foot'>
                    <span className='cv-cost-line'>
                      <CostChips cost={bait.cost} have={res} />
                      {bait.rare && (
                        <span
                          className={`sc-chip is-rare${shortRare ? ' is-short' : ''}`}
                        >
                          <Sparkles size={13} />
                          {sectText.rares[bait.rare]} × 1
                        </span>
                      )}
                    </span>
                    <Button
                      size='small'
                      theme='solid'
                      disabled={
                        busy ||
                        full ||
                        cooling ||
                        shortRare ||
                        !canAfford(bait.cost, res)
                      }
                      onClick={() => act('lure', { item: bait.key })}
                    >
                      {t('引兽')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {hero.beasts.length > 0 && (
        <>
          <h5 className='cv-title'>{t('灵兽')}</h5>
          <div className='cv-beasts'>
            {hero.beasts.map((beast) => (
              <BeastCard
                key={beast.id}
                info={info}
                beast={beast}
                hero={hero}
                res={res}
                pills={pills}
                rare={rare}
                now={nowProp}
                busy={busy}
                act={act}
              />
            ))}
          </div>
        </>
      )}
      <BeastPatrolPanel
        info={info}
        hero={hero}
        now={hero.beast_patrols?.length ? nowProp : undefined}
        busy={busy}
        act={act}
      />
    </div>
  );
};

export default Beasts;
