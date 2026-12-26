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

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  CalendarDays,
  Check,
  ChevronsUp,
  Crown,
  Flame,
  FlaskConical,
  Gem,
  Lock,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import EnemyArt from '../art/EnemyArt';
import { getEnemyNames } from '../../dungeon/text';
import {
  CostChips,
  formatAmount,
  formatLeft,
  pillName,
  useSectText,
} from '../../sect/parts';
import { getDoufaEnemyNames } from '../doufa/text';
import TeamPicker, { readyTeam } from './TeamPicker';
import TowerClimbAdvisor from './TowerClimbAdvisor';
import { towerProgress, towerScale } from './tower_advisor';
import TowerIntelPanel from './TowerIntelPanel';
import TowerSealCard from './TowerSealCard';

const nonnegative = (n) => Number.isSafeInteger(n) && n >= 0;
const positive = (n) => Number.isSafeInteger(n) && n > 0;

const getTowerAffixMeta = (t) => ({
  swift_tide: {
    name: t('疾风魔潮'),
    enemy: t('敌人伤害 +15%'),
    hero: t('移速 +12% · 身法冷却 -10%'),
  },
  iron_bastion: {
    name: t('铁壁镇渊'),
    enemy: t('敌人生命 +25%'),
    hero: t('护心 +1 · 生命上限 +25'),
  },
  ember_storm: {
    name: t('炽焰狂澜'),
    enemy: t('敌人伤害 +20%'),
    hero: t('伤害 +15%'),
  },
  mirror_echo: {
    name: t('镜影叠生'),
    enemy: t('敌人生命 +15% · 伤害 +10%'),
    hero: t('回灵 +15% · 法术冷却 -10%'),
  },
  star_grace: {
    name: t('星辰庇佑'),
    enemy: t('敌人生命 +10%'),
    hero: t('伤害 +{{dmg}}%，法宝冷却 -{{haste}}%', { dmg: 10, haste: 10 }),
  },
});

const WeekCountdown = ({ ends, now }) => {
  const { t } = useTranslation();
  const left = useWendaoNow((time) =>
    ends ? Math.max(0, ends - (now ?? time)) : 0,
  );
  return left > 0
    ? t('{{time}}后重置本周层数与词缀', {
        time: formatLeft(left, t),
      })
    : t('下一次操作时换到新的一周');
};

// 星渊无尽塔：每周轮换双词缀的终局爬塔挑战。普通层为两波高阶敌众，每 5 层为首领层，必掉本命法器与灵药破境丹。
const TowerPanel = ({
  info,
  hero,
  now,
  busy,
  sealApi,
  onChallenge,
  onJump,
  act,
  onRefresh,
}) => {
  const { t } = useTranslation();
  const sectText = useSectText();
  const enemyNames = { ...getEnemyNames(t), ...getDoufaEnemyNames(t) };
  const affixMeta = getTowerAffixMeta(t);
  const tower = hero?.tower;
  const { status, week, floor, best, next } = towerProgress(tower);
  const ends = tower?.ends;
  const expired = useWendaoNow(
    (time) => positive(ends) && (now ?? time ?? hero?.now) >= ends,
  );
  const pending = busy || Boolean(hero?.battle);
  const nextNumber = next?.floor;
  const companionMax = info?.companion_max === 1 ? 1 : 2;
  const feeds = info?.beast?.feeds_per_day;
  const affixes = info?.tower?.affixes;
  const advisorInfo = useMemo(
    () => ({
      companion_max: companionMax,
      beast: { feeds_per_day: feeds },
      tower: { affixes },
    }),
    [companionMax, feeds, affixes],
  );
  const [selectedFloor, setSelectedFloor] = useState(nextNumber);
  const [selectedTeam, setTeam] = useState([]);
  const companions = useMemo(() => {
    if (!Array.isArray(hero?.companions)) return [];
    const seen = new Set();
    return hero.companions.filter((ally) => {
      if (
        !positive(ally?.id) ||
        seen.has(ally.id) ||
        typeof ally.ready !== 'boolean' ||
        !Array.isArray(ally.name) ||
        !ally.name.every(Number.isSafeInteger) ||
        !nonnegative(ally.element) ||
        ally.element > 4 ||
        !nonnegative(ally.realm) ||
        ally.realm > 6 ||
        !positive(ally.layer) ||
        !positive(ally.damage_pct) ||
        ally.damage_pct > 9 ||
        !positive(ally.hp) ||
        ally.hp > 17
      )
        return false;
      seen.add(ally.id);
      return true;
    });
  }, [hero?.companions]);
  const team = useMemo(
    () => readyTeam(selectedTeam, companions).slice(0, companionMax),
    [selectedTeam, companions, companionMax],
  );

  useEffect(() => {
    setSelectedFloor(nextNumber);
  }, [nextNumber, week]);

  // 只在周界刷新服务端快照，不用本地时钟推算领奖资格。
  useEffect(() => {
    if (expired && !pending) onRefresh?.();
  }, [expired, pending, onRefresh]);

  const seal = (
    <TowerSealCard
      get={sealApi?.get}
      post={sealApi?.post}
      onRefresh={onRefresh}
      busy={pending}
    />
  );

  if (status === 'locked') {
    return (
      <section className='jn-detail jn-steps-locked' data-testid='tower-locked'>
        <header>
          <Lock size={18} />
          <h4>{t('星渊无尽塔')}</h4>
        </header>
        <p className='jn-desc'>
          {t(
            '星渊裂缝深处的无尽试炼：每周轮换两条星渊词缀，普通层两波强敌镇守，每五层轮换一位终局首领并必掉本命法器。',
          )}
        </p>
        <p className='jn-muted'>
          {t('通关第五章尾声或问心阶达到第 {{n}} 级后开放。', {
            n: positive(info?.tower?.unlock_steps)
              ? info.tower.unlock_steps
              : 10,
          })}
        </p>
        {seal}
      </section>
    );
  }

  const current = !expired && Boolean(week) && !hero.battle;
  const ladder = new Map();
  if (current && next && Array.isArray(tower.ladder)) {
    for (const row of tower.ladder) {
      if (positive(row?.floor))
        ladder.set(row.floor, row.floor === nextNumber ? next : row);
    }
  }
  const activeAffixes =
    current && Array.isArray(tower.affixes)
      ? [...new Set(tower.affixes)].filter(
          (key) => typeof key === 'string' && Object.hasOwn(affixMeta, key),
        )
      : [];
  // next_floor is the challenge contract, even when the ladder contains
  // a stale copy of the same row.
  const preview = current && next && (ladder.get(selectedFloor) ?? next);
  const enemies = Array.isArray(preview?.enemies)
    ? preview.enemies.filter(
        (id) => typeof id === 'string' && Object.hasOwn(enemyNames, id),
      )
    : [];
  const isNext = Boolean(preview && preview === next);
  const isCleared = preview && preview.floor <= floor;
  const maxBag = info?.equip?.max_bag;
  const canJump =
    current &&
    floor === 0 &&
    tower.can_jump === true &&
    positive(tower.jump_to) &&
    tower.jump_to < best &&
    nonnegative(tower.jump_stone) &&
    nonnegative(tower.jump_essence);
  const showBagWarning = Boolean(
    isNext &&
    !isCleared &&
    next.gear_drop === true &&
    positive(maxBag) &&
    Array.isArray(hero.gear_bag) &&
    hero.gear_bag.length >= maxBag,
  );

  const disabled =
    pending || !current || Boolean(hero.travel || hero.meditation);

  return (
    <div className='jn-map-wrap jn-tower-wrap' data-testid='tower-panel'>
      <section className='jn-detail jn-steps-head jn-tower-head'>
        <div className='jn-tower-head-copy'>
          <div className='jn-tower-title-row'>
            <h4>{t('星渊无尽塔')}</h4>
            {week && (
              <span className='jn-tower-week' data-testid='tower-week'>
                <CalendarDays size={12} aria-hidden />
                {week}
              </span>
            )}
          </div>
          <p className='jn-desc'>
            {t(
              '每周重置层数并轮换两条星渊词缀，历史最高层永久保留。每 5 层为首领层，必掉灵药、破境丹与本命法器。',
            )}
          </p>
          {current && positive(ends) && (
            <p className='jn-muted jn-trial-ends'>
              <CalendarDays size={13} aria-hidden />
              <WeekCountdown ends={ends} now={now} />
            </p>
          )}
        </div>
        <div className='jn-tower-scores na-tabular-nums'>
          <div className='jn-tower-score'>
            <span>{t('本周进度')}</span>
            <strong data-testid='tower-current-floor'>
              {t('第 {{n}} 层', { n: expired ? '—' : (floor ?? '—') })}
            </strong>
          </div>
          <div className='jn-tower-score is-best'>
            <span>
              <Trophy size={11} aria-hidden />
              {t('历史最高')}
            </span>
            <strong data-testid='tower-best-floor'>
              {t('第 {{n}} 层', { n: best ?? '—' })}
            </strong>
          </div>
        </div>
      </section>

      {expired && onRefresh && (
        <button
          type='button'
          className='jn-intel-refresh'
          disabled={pending}
          onClick={() => onRefresh()}
        >
          {t('wendao.towerIntel.refresh')}
        </button>
      )}

      {canJump && (
        <section
          className='jn-detail jn-tower-jump na-tabular-nums'
          data-testid='tower-jump'
        >
          <div className='jn-tower-jump-copy'>
            <header>
              <Sparkles size={17} aria-hidden />
              <h4>{t('wendao.towerJump.title', '星枢跃层')}</h4>
            </header>
            <strong>
              {t('wendao.towerJump.route', {
                defaultValue: '历史最高第 {{best}} 层 → 一键跃至第 {{to}} 层',
                best,
                to: tower.jump_to,
              })}
            </strong>
            <span className='jn-tower-jump-rewards'>
              <Gem size={14} aria-hidden />
              {t('wendao.towerJump.rewards', {
                defaultValue: '扫荡直领 · 灵石 +{{stone}} · 器魂 +{{essence}}',
                stone: formatAmount(tower.jump_stone),
                essence: formatAmount(tower.jump_essence),
              })}
            </span>
            <span className='jn-muted'>
              {t(
                'wendao.towerJump.note',
                '仅限本周首层通关前，历史首通奖励不重复发放。',
              )}
            </span>
          </div>
          <Button
            theme='solid'
            icon={<ChevronsUp size={16} aria-hidden />}
            data-testid='tower-jump-btn'
            loading={busy}
            disabled={pending}
            onClick={onJump}
          >
            {t('wendao.towerJump.action', '一键跃层')}
          </Button>
        </section>
      )}

      {activeAffixes.length > 0 && (
        <section
          className='jn-detail jn-tower-affixes'
          data-testid='tower-affixes'
        >
          <header>
            <Flame size={16} />
            <h4>{t('本周星渊词缀')}</h4>
          </header>
          <div className='jn-tower-affix-grid'>
            {activeAffixes.map((key) => {
              const meta = affixMeta[key];
              return (
                <div
                  key={key}
                  className={`jn-tower-affix is-${key}`}
                  data-testid={`tower-affix-${key}`}
                >
                  <strong className='jn-tower-affix-name'>{meta.name}</strong>
                  <span className='jn-tower-affix-enemy'>{meta.enemy}</span>
                  <span className='jn-tower-affix-hero'>{meta.hero}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {seal}

      {current && <TowerIntelPanel tower={tower} busy={pending} act={act} />}

      {!expired && !hero.battle && (
        <TowerClimbAdvisor
          key={week}
          info={advisorInfo}
          team={team}
          tower={tower}
          heroClass={hero.class}
          realm={hero.realm}
          fight_mods={hero.fight_mods}
          fight_max_hp={hero.fight_max_hp}
          arms={hero.arms}
          companions={companions}
          potions={hero.potions}
          potion_slots={hero.potion_slots}
          worn={hero.worn}
          relics={hero.relics}
          relic_slots={hero.relic_slots}
          equip={hero.equip}
          gear_bag={hero.gear_bag}
          equip_summary={hero.equip_summary}
          active_set_element={hero.active_set_element}
          beasts={hero.beasts}
          beast_out={hero.beast_out}
          beast_mods={hero.beast_mods}
          beast_resonance={hero.beast_resonance}
          beast_patrols={hero.beast_patrols}
          beast_bonds={hero.beast_bonds}
          beast_dex={hero.beast_dex}
        />
      )}

      {ladder.size > 0 && (
        <div
          className='jn-tower-ladder'
          role='list'
          aria-label={t('星渊阶梯')}
          data-testid='tower-ladder'
        >
          {[...ladder.values()].map((item) => {
            const state =
              item.floor <= floor
                ? 'done'
                : item.floor === nextNumber
                  ? 'open'
                  : 'locked';
            return (
              <button
                type='button'
                role='listitem'
                key={item.floor}
                className={`jn-tower-rung is-${state}${item.boss === true ? ' is-boss' : ''}${preview?.floor === item.floor ? ' is-selected' : ''}`}
                aria-label={t('第 {{n}} 层', { n: item.floor })}
                aria-current={state === 'open' ? 'step' : undefined}
                onClick={() => setSelectedFloor(item.floor)}
              >
                {item.boss === true && <Crown size={11} aria-hidden />}
                <span>{item.floor}</span>
                {state === 'done' && (
                  <Check size={10} className='jn-step-check' aria-hidden />
                )}
              </button>
            );
          })}
        </div>
      )}

      {preview && (
        <section
          className={`jn-detail jn-tower-preview is-${preview.boss === true ? 'boss' : 'combat'}`}
          data-testid='tower-preview'
        >
          <header>
            {preview.boss === true ? <Crown size={18} /> : <Swords size={18} />}
            <h4>{t('第 {{n}} 层', { n: preview.floor })}</h4>
            <span className='jn-kind'>
              {preview.boss === true ? t('星渊首领') : t('遭遇')}
            </span>
            {isCleared && <span className='jn-muted'>{t('本周已通关')}</span>}
          </header>

          <div className='jn-enemies'>
            {enemies.map((id, index) => (
              <span key={`${id}-${index}`} className='jn-enemy'>
                <span className='jn-enemy-art'>
                  <EnemyArt id={id} />
                </span>
                {enemyNames[id]}
              </span>
            ))}
            <span className='jn-muted'>
              {t('生命 ×{{hp}}% · 伤害 ×{{dmg}}%', {
                hp: towerScale(preview.hp) ?? '—',
                dmg: towerScale(preview.dmg) ?? '—',
              })}
            </span>
          </div>

          <div className='jn-rewards'>
            <span className='jn-reward-label'>{t('本周首通奖励')}</span>
            <span className='jn-reward'>
              <Sparkles size={13} />
              {t('修为 +{{n}}', {
                n: nonnegative(preview.exp) ? formatAmount(preview.exp) : '—',
              })}
            </span>
            {positive(preview.reward?.stone) && (
              <CostChips cost={{ stone: preview.reward.stone }} sign='+' />
            )}
            {positive(preview.essence) && (
              <span className='jn-reward'>
                <Gem size={13} />
                {t('器魂 +{{n}}', { n: formatAmount(preview.essence) })}
              </span>
            )}
            {preview.pill === 'break' && (
              <span className='jn-reward is-key'>
                <FlaskConical size={13} />
                {pillName(sectText, preview.pill)}
              </span>
            )}
            {['zhuguo', 'lingzhi'].includes(preview.rare) && (
              <span className='jn-reward is-key'>
                <Sparkles size={13} />
                {sectText.rares?.[preview.rare] || preview.rare} ×1
              </span>
            )}
            {preview.gear_drop === true && (
              <span className='jn-reward is-key'>
                <Crown size={13} />
                {t('必掉本命法器')}
              </span>
            )}
          </div>

          {isNext && (
            <TeamPicker
              companions={companions}
              max={companionMax}
              team={team}
              onChange={setTeam}
            />
          )}

          <div className='jn-detail-actions'>
            {!isNext && !isCleared && (
              <span className='jn-lock'>
                {t('先通关第 {{n}} 层', { n: preview.floor - 1 })}
              </span>
            )}
            {showBagWarning && (
              <span
                className='jn-first-clear-warning'
                data-testid='tower-first-clear-bag-warning'
              >
                {t('行囊已满，首通法器将自动熔炼为器魂。可先整理行囊再开战。')}
              </span>
            )}
            <Button
              theme='solid'
              type={next.boss === true ? 'danger' : 'primary'}
              disabled={disabled}
              data-testid='tower-challenge-btn'
              onClick={() => {
                if (disabled) return;
                if (!isNext) {
                  setSelectedFloor(nextNumber);
                  return;
                }
                onChallenge(team);
              }}
            >
              {isNext
                ? t('挑战第 {{n}} 层', { n: nextNumber })
                : t('切回第 {{n}} 层', { n: nextNumber })}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
};

export default TowerPanel;
