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

import React, { useCallback, useMemo, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { Flame, Pill, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Bar,
  CostChips,
  canAfford,
  formatLeft,
  useSectText,
} from '../../sect/parts';
import FurnaceArt from '../art/FurnaceArt';
import { useWendaoConfirm } from '../confirm';
import { useWendaoNow } from '../context';
import {
  MAX_ELIXIR_STACK,
  furnaceRules,
  furnaceSlots,
  getElixirText,
  getFireText,
  getGradeNames,
  gradeOdds,
} from './text';
import { MAX_ROOM } from './cave_advisor';
import { brewPreview, furnaceBaseScore } from './alchemy_codex';
import AlchemyCodexPanel from './AlchemyCodexPanel';
import FurnaceAdvisorPanel from './FurnaceAdvisorPanel';
import { furnaceAdvisorView } from './furnace_advisor';
import PillBalanceCard from './PillBalanceCard';
import PillRefineCard from './PillRefineCard';

const validCount = (n) => Number.isSafeInteger(n) && n > 0;
const hasDose = (n) => validCount(n) && n <= MAX_ELIXIR_STACK;
const hasEffect = (recipe) =>
  Array.isArray(recipe.effect) &&
  recipe.effect.length === 3 &&
  recipe.effect.every(validCount) &&
  (!['jingang', 'longhu'].includes(recipe.id) ||
    (Array.isArray(recipe.battles) &&
      recipe.battles.length === 3 &&
      recipe.battles.every(validCount)));

// 品质的几率写成"上品 30% · 中品 45% · 下品 25%"。
const Odds = ({ score, rules }) => {
  const { t } = useTranslation();
  const names = getGradeNames(t);
  const odds = gradeOdds(score, rules);
  return (
    <span className='cv-odds'>
      <span className='jn-muted'>
        {t('分数')} {score}
      </span>
      {[2, 1, 0].map((grade) => (
        <span key={grade} className={`cv-grade is-g${grade}`}>
          {names[grade]} {odds[grade]}%
        </span>
      ))}
    </span>
  );
};

// 一座正在炼的丹炉：进度、调火时机、出炉。
const BrewCard = ({ claim, index, now: nowProp, rules, text, busy, act }) => {
  const now = useWendaoNow((time) => nowProp ?? Math.min(time, claim.brew.end));
  const { t } = useTranslation();
  const fires = getFireText(t);
  const { brew, recipe, canStoke, stock, blocked, maxStack } = claim;
  const grades = getGradeNames(t);
  const done = now >= brew.end;
  const progress = (now - brew.start) / Math.max(brew.end - brew.start, 1);
  let stokeLine;
  if (brew.stoked)
    stokeLine = t('已调火，品质 +{{n}}', { n: rules.stoke_bonus });
  else if (now < brew.stoke_from)
    stokeLine = t('{{time}}后可以调火', {
      time: formatLeft(brew.stoke_from - now, t),
    });
  else if (now <= brew.stoke_to)
    stokeLine = t('正是调火的时候，还剩 {{time}}', {
      time: formatLeft(brew.stoke_to - now, t),
    });
  else stokeLine = t('错过了调火的时机');
  return (
    <div className={`cv-brew ${done ? 'is-done' : ''}`}>
      <FurnaceArt fire={brew.fire} done={done} progress={progress} />
      <div className='cv-brew-body'>
        <div className='cv-relic-head'>
          <strong>{text[brew.recipe]?.name}</strong>
          <span className={`cv-fire is-${brew.fire}`}>
            {fires[brew.fire]?.name}
          </span>
        </div>
        {done && blocked.length > 0 ? (
          <p className='cv-room-desc'>
            {t('丹囊')} ·{' '}
            {blocked
              .map(
                (grade) =>
                  `${grades[grade]} ${stock[grade]} + ${recipe.yield} > ${maxStack}`,
              )
              .join(' · ')}
          </p>
        ) : done ? (
          <p className='cv-room-effect'>{t('丹已炼成，开炉看品质')}</p>
        ) : (
          <>
            <Bar value={now - brew.start} max={brew.end - brew.start} />
            <p className='cv-room-desc'>
              {t('还剩 {{time}}', { time: formatLeft(brew.end - now, t) })}
            </p>
          </>
        )}
        {recipe?.graded && <Odds score={brew.score} rules={rules} />}
        {recipe?.graded && brew.manual_quality != null && (
          <p className='cv-room-desc'>
            {t('开炉时的秘卷加成：品质 +{{score}}', {
              score: brew.manual_quality,
            })}
          </p>
        )}
        {!done && <p className='cv-room-desc'>{stokeLine}</p>}
        <div className='cv-room-foot'>
          {done ? (
            <Button
              size='small'
              theme='solid'
              disabled={busy || blocked.length > 0}
              onClick={() => act('collect', { index })}
            >
              {blocked.length ? t('已达上限') : t('开炉取丹')}
            </Button>
          ) : (
            <Button
              size='small'
              disabled={busy || !canStoke}
              onClick={() => act('stoke', { index })}
            >
              {t('调火')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

// 丹室：正在炼的几炉、丹方(选火候开炉)与炼好的丹(服用)。
const Furnace = ({
  onRefresh,
  info,
  hero = {},
  claims = {},
  res,
  rare,
  now: nowProp,
  busy,
  act,
}) => {
  const qiCooling = useWendaoNow((time) => hero.qi_ready > (nowProp ?? time));
  const { t } = useTranslation();
  const confirm = useWendaoConfirm();
  const sectText = useSectText();
  const rules = useMemo(() => furnaceRules(info?.elixir), [info?.elixir]);
  const text = getElixirText(t, hero, rules.golden_max);
  const grades = getGradeNames(t);
  const fires = getFireText(t);
  const [fire, setFire] = useState('steady');
  const [selectedRecipe, setSelectedRecipe] = useState('');
  const rawLevel = hero.cave?.furnace;
  const level = validCount(rawLevel) && rawLevel <= MAX_ROOM ? rawLevel : 0;
  const levelScore = rules.furnace_score * level;
  const baseScore = furnaceBaseScore(hero, rules);
  const slots = furnaceSlots(level, rules, hero.furnace_slots);
  const advisorView = furnaceAdvisorView({
    info,
    hero,
    res,
    rare,
    fire,
    qiCooling,
  });
  const { occupied } = advisorView;
  const free = occupied == null ? 0 : Math.max(0, slots - occupied);
  const fireSpec = rules.fires.find((f) => f.key === fire);
  const owned = rules.recipes.filter(
    (r) =>
      Array.isArray(hero.elixirs?.[r.id]) &&
      [0, 1, 2].some((i) => hasDose(hero.elixirs[r.id][i])),
  );
  const buffs = Object.entries(hero.buffs ?? {}).filter(
    ([id, buff]) =>
      (id === 'jingang' || id === 'longhu') &&
      validCount(buff?.left) &&
      validCount(buff.power),
  );
  const { brews = [], readyCount, uncertain } = claims;
  const selectCodexRecipe = useCallback((recipeId, nextFire) => {
    setSelectedRecipe(recipeId);
    if (nextFire) setFire(nextFire);
  }, []);

  // 服下带持续场次的丹药时若已有同类药力，先确认覆盖，避免误把上品盖成下品。
  const takeElixir = (recipe, grade) => {
    const existing = hero.buffs?.[recipe.id];
    if (existing?.left > 0 && recipe.battles?.length) {
      const { power, left } = existing;
      confirm({
        title: t('覆盖现有药力？'),
        content: t(
          '当前已有{{name}}药力（+{{oldPower}}，还剩 {{oldLeft}} 场），服下{{grade}}{{name}}（+{{newPower}}，管 {{newLeft}} 场）会直接覆盖原药力。',
          {
            name: text[recipe.id].name,
            oldPower: power,
            oldLeft: left,
            grade: grades[grade],
            newPower: recipe.effect[grade],
            newLeft: recipe.battles[grade],
          },
        ),
        onOk: () =>
          act('elixir', {
            item: recipe.id,
            grade,
            expected_buff: { power, left },
          }),
      });
      return;
    }
    act('elixir', { item: recipe.id, grade });
  };

  const elixirBlockLabel = (recipe) => {
    if (hero.buffs?.[recipe.id]?.left > 0 && !hasEffect(recipe))
      return t('games.wendao.furnaceAdvisor.incomplete');
    if (recipe.id === 'cuiti' && hero.tempered >= hero.temper_cap)
      return t('已达上限');
    if (recipe.id === 'jiuzhuan' && hero.golden >= rules.golden_max)
      return t('已达上限');
    if (recipe.id === 'wudao') {
      if (hero.bottleneck) return t('已达圆满');
      if (qiCooling) return t('冷却中');
    }
    return '';
  };

  return (
    <div className='cv-furnace'>
      <div className='cv-summary'>
        <span>
          {t('丹室 {{n}} 级 · 丹炉 {{used}} / {{slots}}', {
            n: level,
            used: occupied ?? '—',
            slots,
          })}
        </span>
        <span>
          {t('淬体 {{n}} / {{cap}} · 九转金丹 {{g}} / {{max}}', {
            n: hero.tempered,
            cap: hero.temper_cap,
            g: hero.golden,
            max: rules.golden_max,
          })}
        </span>
      </div>
      <FurnaceAdvisorPanel {...advisorView} />
      {hero.pill_refine && (
        <PillRefineCard view={hero.pill_refine} busy={busy} act={act} />
      )}
      <PillBalanceCard
        busy={Boolean(busy || hero.battle)}
        onRefresh={onRefresh}
      />
      {buffs.length > 0 && (
        <div className='cv-buffs'>
          {buffs.map(([id, buff]) => (
            <span key={id} className='cv-buff'>
              <Sparkles size={13} />
              {id === 'jingang'
                ? t('{{name}}：开战护体 +{{n}}，还有 {{left}} 场', {
                    name: text[id].name,
                    n: buff.power,
                    left: buff.left,
                  })
                : t('{{name}}：开战力量 +{{n}}，还有 {{left}} 场', {
                    name: text[id].name,
                    n: buff.power,
                    left: buff.left,
                  })}
            </span>
          ))}
        </div>
      )}
      {level === 0 ? (
        <p className='cv-hint'>{t('先在洞府开辟丹室，才能开炉炼丹')}</p>
      ) : (
        <>
          {readyCount >= 2 && (
            <div className='cv-furnace-head'>
              <h5 className='cv-title'>{t('炼丹炉')}</h5>
              <Button
                size='small'
                theme='solid'
                icon={<Sparkles size={13} />}
                data-testid='furnace-claim-all-btn'
                disabled={busy}
                onClick={() => act('claim_all_elixirs')}
              >
                {uncertain
                  ? t('一键收丹（{{n}}）', { n: `≤${readyCount}` })
                  : t('一键收取全部丹炉 ({{n}})', { n: readyCount })}
              </Button>
            </div>
          )}
          <div className='cv-brews'>
            {brews.map(
              (claim, index) =>
                claim?.recipe && (
                  <BrewCard
                    key={`${claim.brew.recipe}-${claim.brew.start}-${index}`}
                    claim={claim}
                    index={index}
                    now={nowProp}
                    rules={rules}
                    text={text}
                    busy={busy}
                    act={act}
                  />
                ),
            )}
            {Array.from({ length: free }, (_, i) => (
              <div key={`free-${i}`} className='cv-brew is-free'>
                <FurnaceArt idle />
                <p className='cv-room-desc'>
                  {t('空着的丹炉，在下面选一张丹方开炉')}
                </p>
              </div>
            ))}
          </div>
        </>
      )}

      <h5 className='cv-title'>
        {t('丹方')}
        {level > 0 && baseScore > levelScore && (
          <span className='jn-muted'>
            {' · '}
            {t('丹室品质 +{{score}}', { score: baseScore - levelScore })}
          </span>
        )}
      </h5>
      <div className='cv-fires' role='radiogroup' aria-label={t('火候')}>
        <span className='cv-fires-label'>{t('火候')}</span>
        {rules.fires.map((f) => (
          <button
            type='button'
            role='radio'
            aria-checked={fire === f.key}
            key={f.key}
            className={`cv-view cv-fire-pick is-${f.key} ${fire === f.key ? 'is-active' : ''}`}
            onClick={() => setFire(f.key)}
          >
            <Flame size={13} />
            {fires[f.key].name}
          </button>
        ))}
        <span className='cv-room-desc'>
          {fireSpec && fires[fire].desc}
          {fireSpec?.explode > 0 &&
            t('（炸炉 {{n}}%）', { n: fireSpec.explode })}
        </span>
      </div>
      <p className='jn-muted'>
        {t('wendao.alchemyCodex.formula', {
          base: baseScore,
          s: rules.stoke_bonus,
          m: rules.mastery_score,
          max: rules.mastery_max,
          high: rules.grade_high,
          mid: rules.grade_mid,
        })}
      </p>
      <div className='cv-relics'>
        {rules.recipes.map((recipe) => {
          const locked = !validCount(recipe.furnace) || level < recipe.furnace;
          const { score, mastery, seconds } = brewPreview(
            hero,
            rules,
            recipe,
            fireSpec ?? {},
            baseScore,
          );
          const shortRare =
            recipe.rare && (rare?.[recipe.rare] || 0) < recipe.rare_n;
          return (
            <div
              key={recipe.id}
              className={`cv-relic ${locked ? 'is-locked' : ''}${selectedRecipe === recipe.id ? ' is-selected' : ''}`}
              data-testid={`furnace-recipe-${recipe.id}`}
            >
              <div className='cv-relic-head'>
                <Pill size={16} />
                <strong>{text[recipe.id].name}</strong>
                <span className='cv-worn'>
                  {t('一炉 {{n}} 颗 · 熟练 {{m}}', {
                    n: recipe.yield,
                    m: mastery,
                  })}
                </span>
              </div>
              <p className='cv-room-desc'>
                {hasEffect(recipe)
                  ? text[recipe.id].desc(recipe.effect, recipe.battles)
                  : t('games.wendao.furnaceAdvisor.incomplete')}
              </p>
              {locked ? (
                <span className='jn-muted'>
                  {t('丹室 {{n}} 级', { n: recipe.furnace })}
                </span>
              ) : (
                <>
                  {fireSpec && recipe.graded && (
                    <Odds score={score} rules={rules} />
                  )}
                  <div className='cv-room-foot'>
                    <span className='cv-cost-line'>
                      <CostChips cost={recipe.cost} have={res} />
                      {recipe.rare && (
                        <span
                          className={`sc-chip is-rare${shortRare ? ' is-short' : ''}`}
                        >
                          <Sparkles size={13} />
                          {sectText.rares[recipe.rare]} × {recipe.rare_n}
                        </span>
                      )}
                      <span className='cv-chance'>
                        {fireSpec && formatLeft(seconds, t)}
                      </span>
                    </span>
                    <Button
                      size='small'
                      theme='solid'
                      disabled={
                        busy ||
                        !fireSpec ||
                        !recipe.cost ||
                        free <= 0 ||
                        shortRare ||
                        !canAfford(recipe.cost, res)
                      }
                      onClick={() => act('brew', { item: recipe.id, fire })}
                    >
                      {t('开炉')}
                    </Button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <AlchemyCodexPanel
        rules={rules}
        hero={hero}
        res={res}
        rare={rare}
        selectedRecipe={selectedRecipe}
        activeFire={fire}
        onSelect={selectCodexRecipe}
        onFireChange={setFire}
      />

      <h5 className='cv-title'>{t('丹囊')}</h5>
      {owned.length === 0 ? (
        <p className='jn-muted'>{t('还没有炼好的丹')}</p>
      ) : (
        <div className='cv-bag'>
          {owned.map((recipe) => {
            const blocked = elixirBlockLabel(recipe);
            return [2, 1, 0]
              .filter((grade) => hasDose(hero.elixirs[recipe.id][grade]))
              .map((grade) => (
                <div key={`${recipe.id}-${grade}`} className='cv-bag-item'>
                  <span className={`cv-grade is-g${grade}`}>
                    {grades[grade]}
                  </span>
                  <strong>{text[recipe.id].name}</strong>
                  <span className='cv-room-desc'>
                    × {hero.elixirs[recipe.id][grade]}
                  </span>
                  <Button
                    size='small'
                    disabled={busy || !!blocked}
                    onClick={() => takeElixir(recipe, grade)}
                  >
                    {blocked || t('服下')}
                  </Button>
                </div>
              ));
          })}
        </div>
      )}
    </div>
  );
};

export default Furnace;
