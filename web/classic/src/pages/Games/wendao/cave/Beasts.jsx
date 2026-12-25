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

import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
import BeastBondsPanel from './BeastBondsPanel';
import BeastAdvisorPanel from './BeastAdvisorPanel';
import BeastCareCard from './BeastCareCard';
import BeastPatrolPanel from './BeastPatrolPanel';
import {
  beastAdvisorView,
  beastFeedExp,
  singleFeedBondPct,
} from './beast_advisor';
import {
  beastMove,
  beastSkillCooldownSec,
  getBaitText,
  getBeastSkillText,
  getBeastStageNames,
  getBeastText,
  getFeedText,
} from './text';

const beastModTags = (mods, t) => {
  if (!mods) return [];
  const labels = [
    ['damage', 'offense', '伤害 +{{n}}%', mods.damage],
    ['haste', 'offense', '法宝冷却 -{{n}}%', mods.haste],
    ['reach', 'offense', '近战范围 +{{n}}%', mods.reach],
    ['pierce', 'offense', '穿透 +{{n}}', mods.pierce],
    ['vigor', 'defense', '生命 +{{n}}', mods.vigor],
    ['ward', 'defense', '护心 ×{{n}}', mods.ward],
    ['speed', 'utility', '移速 +{{n}}%', mods.speed],
    ['regen', 'utility', '回灵 +{{n}}%', mods.regen],
    ['focus', 'utility', '法术冷却 -{{n}}%', mods.focus],
    ['dodge', 'utility', '身法冷却 -{{n}}%', mods.dodge],
  ];
  return labels
    .filter(([, , , value]) => value)
    .map(([key, tone, label, value]) => ({
      key,
      tone,
      label: t(label, { n: value }),
    }));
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
          <button
            type='button'
            className='cv-beast-btn is-solid'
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
          </button>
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
  const kinds = useMemo(() => getBeastText(t), [t]);
  const skills = useMemo(() => getBeastSkillText(t), [t]);
  const stages = useMemo(() => getBeastStageNames(t), [t]);
  const feeds = useMemo(() => getFeedText(t), [t]);
  const rules = info.beast;
  const [naming, setNaming] = useState(null);
  const [pickedBatchFeed, setPickedBatchFeed] = useState(null);
  const out = hero.beast_out === beast.id;
  const patrolling = (hero.beast_patrols || []).some(
    (patrol) => patrol.beast_id === beast.id,
  );
  const kindInfo = kinds[beast.kind];
  const skillInfo = skills[beast.kind];
  const activeSets = Array.isArray(hero.equip_summary?.sets)
    ? hero.equip_summary.sets
    : [];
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
          activeSets.some((setBonus) => setBonus?.element === beastElement);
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
              <button
                type='button'
                className='cv-beast-btn'
                disabled={busy}
                onClick={release}
              >
                {t('放生')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const name =
    beast.name ||
    kinds[beast.kind]?.name ||
    t('wendao.beastAdvisor.unknownBeast');
  const capped = beast.level >= beast.cap;
  const stageCap = rules.stage_levels[beast.stage];
  const evo =
    beast.stage < rules.evolutions.length && beast.level >= stageCap
      ? rules.evolutions[beast.stage]
      : null;
  const fedOut = beast.fed_today >= rules.feeds_per_day;
  const remainingFeeds = Math.max(
    0,
    rules.feeds_per_day - (beast.fed_today ?? 0),
  );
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
  const tide = hero.tide?.tide;
  const feedTidePct = tide?.effect_key === 'beast' ? (tide.bonus_pct ?? 0) : 0;
  const feedBonusPct =
    singleFeedBondPct(hero, beast, info) +
    (hero.meridian_resonance?.summary?.feed_exp_pct ?? 0);
  const feedPreviewExp = (exp) => beastFeedExp(exp, feedTidePct, feedBonusPct);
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
          <input
            value={naming}
            maxLength={rules.max_name}
            placeholder={kinds[beast.kind]?.name}
            aria-label={t('起名')}
            onChange={(event) => setNaming(event.target.value)}
          />
          <button
            type='button'
            className='cv-beast-btn is-solid'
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
          </button>
          <button
            type='button'
            className='cv-beast-btn'
            onClick={() => setNaming(null)}
          >
            {t('取消')}
          </button>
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
          <button
            type='button'
            className='cv-beast-btn is-solid'
            disabled={
              busy ||
              patrolling ||
              (rare?.[evo.rare] || 0) < evo.rare_n ||
              !canAfford(evo.cost, res)
            }
            onClick={() => act('evolve', { beast: beast.id })}
          >
            {t('进化为{{stage}}', { stage: stages[beast.stage + 1] })}
          </button>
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
          <button
            type='button'
            className='cv-beast-btn is-solid'
            data-testid={`beast-refine-btn-${beast.id}`}
            disabled={
              busy || patrolling || shortRefinePill || shortRefineEssence
            }
            onClick={() => act('refine_beast_aptitude', { beast: beast.id })}
          >
            {t('灵兽洗髓')}
          </button>
        </div>
      )}
      <div className='cv-beast-actions'>
        <button
          type='button'
          className={out ? 'cv-beast-btn' : 'cv-beast-btn is-solid'}
          disabled={busy || patrolling}
          onClick={() => act('summon', { beast: out ? 0 : beast.id })}
        >
          <Swords size={13} aria-hidden />
          {out ? t('休息') : t('出战')}
        </button>
        <button
          type='button'
          className='cv-beast-btn'
          disabled={
            busy ||
            patrolling ||
            beast.played_today ||
            beast.bond >= rules.max_bond
          }
          onClick={() => act('play', { beast: beast.id })}
        >
          <PawPrint size={13} aria-hidden />
          {beast.played_today ? t('今天玩过了') : t('嬉戏')}
        </button>
        {rules.feeds.map((feed) => {
          const short = feed.pill
            ? (pills?.[feed.pill] || 0) < 1
            : !canAfford(feed.cost, res);
          return (
            <button
              type='button'
              className='cv-beast-btn'
              key={feed.key}
              disabled={busy || patrolling || capped || fedOut || short}
              onClick={() => act('feed', { beast: beast.id, item: feed.key })}
            >
              {feeds[feed.key]}
              {feed.pill ? ` (${pills?.[feed.pill] || 0})` : ''}
            </button>
          );
        })}
        <button
          type='button'
          className='cv-beast-btn'
          disabled={busy || patrolling}
          onClick={release}
        >
          {t('放生')}
        </button>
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
                aria-pressed={batchFeed.key === feed.key}
                data-testid={`beast-batch-pick-${beast.id}-${feed.key}`}
                className={`cv-beast-batch-pick${batchFeed.key === feed.key ? ' is-active' : ''}`}
                onClick={() => setPickedBatchFeed(feed.key)}
              >
                {feeds[feed.key]}
              </button>
            ))}
          </div>
          <button
            type='button'
            className='cv-beast-btn is-solid'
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
            <Sparkles size={13} aria-hidden />
            {t('一键喂满今日次数')}
          </button>
        </div>
      )}
      <p className='cv-room-desc'>
        {t(
          '今天喂了 {{n}} / {{max}} 次；喂一次经验：灵草 {{herb}}、聚气丹 {{qi}}、培元丹 {{py}}',
          {
            n: beast.fed_today ?? 0,
            max: rules.feeds_per_day,
            herb: feedPreviewExp(rules.feeds[0].exp),
            qi: feedPreviewExp(rules.feeds[1].exp),
            py: feedPreviewExp(rules.feeds[2].exp),
          },
        )}
      </p>
    </div>
  );
});

// Partial snapshots can still be inspected, but cannot drive action controls.
function canRenderBeastControls(info, hero, baits) {
  const rules = info?.beast;
  if (
    !Array.isArray(hero?.beasts) ||
    !Array.isArray(rules?.stage_levels) ||
    !Array.isArray(rules.exp_need) ||
    !Array.isArray(rules.evolutions) ||
    !Array.isArray(rules.feeds) ||
    rules.feeds.length < 3 ||
    !Array.isArray(rules.baits) ||
    !Number.isSafeInteger(rules.feeds_per_day) ||
    rules.feeds_per_day < 1 ||
    rules.feeds_per_day > 6 ||
    (rules.den_level_cap != null &&
      !Number.isSafeInteger(rules.den_level_cap)) ||
    rules.stage_levels.length !== 3 ||
    rules.stage_levels.some((level) => !Number.isSafeInteger(level)) ||
    (rules.lure_cooldown != null && !Number.isFinite(rules.lure_cooldown)) ||
    (rules.hatch != null && !Number.isFinite(rules.hatch)) ||
    rules.feeds.some(
      (f) => !Number.isSafeInteger(f?.exp) || typeof f.key !== 'string',
    ) ||
    rules.baits.some(
      (b) => typeof b?.key !== 'string' || !Object.hasOwn(baits, b.key),
    )
  )
    return false;

  const patrols = hero.beast_patrols ?? [];
  if (
    !Array.isArray(patrols) ||
    patrols.some((p) => !Number.isSafeInteger(p?.beast_id))
  )
    return false;
  for (const sites of [hero.beast_patrol_rules, info.beast_patrol]) {
    if (
      sites != null &&
      (!Array.isArray(sites) ||
        sites.some(
          (site) =>
            typeof site?.site !== 'string' || !Number.isFinite(site.duration),
        ))
    )
      return false;
  }
  const seen = new Set();
  for (const b of hero.beasts) {
    if (
      !Number.isSafeInteger(b?.id) ||
      b.id <= 0 ||
      seen.has(b.id) ||
      (b.name != null && typeof b.name !== 'string') ||
      (b.hatch != null && (!Number.isSafeInteger(b.hatch) || b.hatch < 0))
    )
      return false;
    seen.add(b.id);
    if (b.hatch) continue;
    if (
      typeof b.kind !== 'string' ||
      Object.hasOwn(Object.prototype, b.kind) ||
      !Number.isSafeInteger(b.level) ||
      !Number.isSafeInteger(b.stage) ||
      !Number.isSafeInteger(b.aptitude) ||
      !Number.isSafeInteger(b.cap) ||
      [b.exp, b.bond, b.fed_today, b.awaken, b.power].some(
        (n) => n != null && !Number.isFinite(n),
      )
    )
      return false;
  }
  return true;
}

// 兽苑：万灵图鉴与羁绊、引兽(三种饵料)与养着的灵兽。
const Beasts = ({
  info,
  hero,
  res,
  pills,
  rare,
  now: nowProp,
  busy: pending,
  act: onAction,
}) => {
  // Keep memoized cards subscribed to the latest action handler without
  // replacing their callback when a clock-aware parent renders.
  const action = useRef(onAction);
  useLayoutEffect(() => {
    action.current = onAction;
  }, [onAction]);
  const act = useCallback((...args) => action.current?.(...args), []);
  const busy = pending || Boolean(hero?.battle);
  const lureReady = Number.isSafeInteger(hero?.lure_ready)
    ? hero.lure_ready
    : 0;
  const now = useWendaoNow((time) => nowProp ?? Math.min(time ?? 0, lureReady));
  const { t } = useTranslation();
  const sectText = useSectText();
  const baits = useMemo(() => getBaitText(t), [t]);
  const kinds = useMemo(() => getBeastText(t), [t]);
  const stages = useMemo(() => getBeastStageNames(t), [t]);
  const advisor = beastAdvisorView({ info, hero, res, pills, rare });
  const rules = info?.beast;
  const valid = useMemo(
    () => canRenderBeastControls(info, hero, baits),
    [info, hero, baits],
  );
  if (
    !valid ||
    [
      advisor.essence,
      advisor.stone,
      advisor.herb,
      advisor.ore,
      advisor.rep,
      advisor.qi,
      advisor.peiyuan,
      advisor.marrow,
      advisor.zhuguo,
      advisor.lingzhi,
      advisor.lotus,
    ].some((n) => n != null && (!Number.isSafeInteger(n) || n < 0))
  )
    return <BeastAdvisorPanel {...advisor} />;
  const den = Number.isSafeInteger(hero.cave?.den) ? hero.cave.den : 0;
  const slots = Number.isSafeInteger(hero.beast_slots)
    ? hero.beast_slots
    : (rules.slots?.[den] ?? 0);
  const full = hero.beasts.length >= slots;
  const cooling = lureReady > now;
  return (
    <div className='cv-furnace cv-beast-yard'>
      <div className='cv-summary'>
        <span>
          {t('兽苑 {{n}} 级 · 灵兽 {{have}} / {{slots}}', {
            n: den,
            have: hero.beasts.length,
            slots,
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
      <BeastAdvisorPanel {...advisor} />
      <BeastBondsPanel hero={hero} info={info} kinds={kinds} stages={stages} />
      {Array.isArray(hero.beast_care?.petted_ids) &&
        Array.isArray(info.beast_care?.palates) &&
        info.beast_care.palates.every((p) => typeof p?.kind === 'string') && (
          <BeastCareCard
            rules={info.beast_care}
            care={hero.beast_care}
            beasts={hero.beasts}
            patrols={hero.beast_patrols}
            kinds={kinds}
            busy={busy}
            act={act}
          />
        )}
      {den === 0 ? (
        <p className='cv-hint'>{t('先在洞府开辟兽苑，才能引来灵兽')}</p>
      ) : (
        <>
          <h5 className='cv-title'>{t('引兽')}</h5>
          <p className='jn-muted'>
            {cooling
              ? t('刚引过一次，{{time}}后才能再引', {
                  time: formatLeft(lureReady - now, t),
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
                    <button
                      type='button'
                      className='cv-beast-btn is-solid'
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
                    </button>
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
                now={beast.hatch ? nowProp : undefined}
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
