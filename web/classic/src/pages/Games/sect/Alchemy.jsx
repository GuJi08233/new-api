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
import { Button, InputNumber } from '@douyinfe/semi-ui';
import { FlaskConical, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AlchemyHearthCard from './AlchemyHearthCard';
import { CostChips, canAfford, useSectText } from './parts';
import { RESOURCES } from './text';
import SectAlchemyAdvisorPanel from './SectAlchemyAdvisorPanel';
import {
  MAX_CRAFT,
  alchemyRecipes,
  alchemyStock,
  scaleCost,
  sectAlchemyAdvisorView,
} from './sect_alchemy_advisor';

const Recipe = ({ recipe, sect, resources, alchemy, discPct, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const [count, setCount] = useState(1);
  const unlocked = alchemy >= recipe.alchemy;
  const cost = unlocked ? scaleCost(recipe.cost, count, discPct) : null;
  const info = text.pills[recipe.key];
  const rareHave = recipe.rare ? alchemyStock(sect.rare?.[recipe.rare]) : 0;
  const rareNeed = unlocked && recipe.rare ? recipe.rare_n * count : 0;
  return (
    <div className={`sc-recipe${unlocked ? '' : ' is-locked'}`}>
      <div className='sc-mission-head'>
        {unlocked ? <FlaskConical size={16} /> : <Lock size={16} />}
        <strong>{info?.name}</strong>
        {recipe.rare && (
          <span className='sc-muted'>
            {t('以{{rare}}入药', { rare: text.rares[recipe.rare] })}
          </span>
        )}
        <span className='sc-stock'>
          {t('库存 {{n}}', { n: alchemyStock(sect.pills?.[recipe.key]) })}
        </span>
      </div>
      <p className='sc-building-desc'>{info?.desc}</p>
      {unlocked ? (
        <div className='sc-building-foot'>
          <CostChips cost={cost} have={resources} />
          {recipe.rare && (
            <span
              className={`sc-chip is-rare${rareHave < rareNeed ? ' is-short' : ''}`}
            >
              {text.rares[recipe.rare]} {rareNeed} / {rareHave}
            </span>
          )}
          <span className='sc-spacer' />
          <div className='sc-craft-controls'>
            <InputNumber
              size='small'
              className='sc-craft-count'
              aria-label={info.name + ' · ' + t('数量')}
              inputMode='numeric'
              min={1}
              max={MAX_CRAFT}
              precision={0}
              value={count}
              onChange={(value) => {
                const n = Math.round(Number(value));
                if (Number.isFinite(n))
                  setCount(Math.min(MAX_CRAFT, Math.max(1, n)));
              }}
            />
            <Button
              size='small'
              theme='solid'
              disabled={
                busy || !canAfford(cost, resources) || rareHave < rareNeed
              }
              onClick={() => act('craft', { pill: recipe.id, count })}
            >
              {t('炼制')}
            </Button>
          </div>
        </div>
      ) : (
        <span className='sc-hint'>
          {t('丹房 {{level}} 级解锁', { level: recipe.alchemy })}
        </span>
      )}
    </div>
  );
};

const Alchemy = ({ sect, busy, act }) => {
  const { t } = useTranslation();
  const view = sectAlchemyAdvisorView(sect);
  const { alchemy, doublePct, discPct } = view;
  const recipes = useMemo(
    () => alchemyRecipes(view.recipes, alchemy),
    [view.recipes, alchemy],
  );
  const resources = useMemo(
    () =>
      Object.fromEntries(
        RESOURCES.map((key) => [key, alchemyStock(view.res?.[key])]),
      ),
    [view.res],
  );
  if (!view.founded) return null;
  return (
    <div className='sc-alchemy'>
      <AlchemyHearthCard hearth={sect.alchemy_hearth} busy={busy} act={act} />
      <h4 className='sc-heading'>
        <FlaskConical size={16} />
        {alchemy > 0
          ? t('丹房 {{level}} 级 · 每炉 {{pct}}% 几率多出一颗', {
              level: alchemy,
              pct: doublePct,
            })
          : t('还没有建丹房，先在宗门里建造')}
        {discPct > 0 && (
          <span className='sc-chip is-gold'>
            {t('丹鼎执事灵石/灵草 -{{pct}}%', { pct: discPct })}
          </span>
        )}
      </h4>
      <SectAlchemyAdvisorPanel {...view} />
      <div className='sc-mission-list'>
        {recipes.map((recipe) => (
          <Recipe
            key={recipe.id}
            recipe={recipe}
            sect={sect}
            resources={resources}
            alchemy={alchemy}
            discPct={discPct}
            busy={busy}
            act={act}
          />
        ))}
      </div>
    </div>
  );
};

export default Alchemy;
