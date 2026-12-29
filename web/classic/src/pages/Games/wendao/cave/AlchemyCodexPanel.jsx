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
import { ChevronDown, ChevronUp, Flame, Pill, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAlchemyCodex, formatCodexBatches } from './alchemy_codex';
import AlchemyCodexAdvisorPanel from './AlchemyCodexAdvisorPanel';
import { getElixirText } from './text';
import './alchemy_codex.css';

const GRADE_KEYS = ['lower', 'middle', 'upper'];

const recipeName = (t, id) => t(`wendao.alchemyCodex.recipe.${id}`);
const fireName = (t, key) => t(`wendao.alchemyCodex.fire.${key}`);

const MaterialLine = ({ t, recipe }) => (
  <span className='ac-materials'>
    {recipe.materials.map(({ key, need, rare }) => {
      const missing = recipe.shortages[key];
      return (
        <span
          key={key}
          className={`ac-material${rare ? ' is-rare' : ''}${missing ? ' is-short' : ''}`}
        >
          {t(`wendao.alchemyCodex.${rare ? 'rare' : 'resource'}.${key}`)} ×{' '}
          {need}
          {missing > 0 && (
            <> · {t('wendao.alchemyCodex.missing', { n: missing })}</>
          )}
        </span>
      );
    })}
  </span>
);

const OddsLine = ({ t, stats, graded }) => {
  if (!stats) return <span className='ac-muted'>—</span>;
  return (
    <span
      className='ac-odds'
      title={
        graded ? t('wendao.alchemyCodex.score', { n: stats.score }) : undefined
      }
    >
      {GRADE_KEYS.map((key, index) => (
        <span key={key} className={`ac-grade is-g${index}`}>
          {t(`wendao.alchemyCodex.grade.${key}`)} {stats.odds[index]}%
        </span>
      ))}
    </span>
  );
};

const SourceRows = ({ t, sources }) => {
  if (!sources.length) {
    return <p className='ac-muted'>{t('wendao.alchemyCodex.noSources')}</p>;
  }
  return (
    <div className='ac-source-list'>
      {sources.map((source) => (
        <div className='ac-source-row' key={source.key}>
          <span>{t(`wendao.alchemyCodex.source.${source.key}`)}</span>
          <span className={`ac-source-value is-${source.kind}`}>
            +{source.current}
            {source.kind === 'double' && '%'}
            {source.next > 0 && (
              <small>
                {' '}
                {t('wendao.alchemyCodex.next', { n: source.next })}
                {source.kind === 'double' && '%'}
              </small>
            )}
          </span>
        </div>
      ))}
    </div>
  );
};

const AlchemyCodexPanel = React.memo(function AlchemyCodexPanel({
  rules,
  hero,
  res,
  rare,
  bonuses,
  selectedRecipe,
  activeFire = 'steady',
  onSelect,
  onFireChange,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [stoked, setStoked] = useState(false);
  const codex = useMemo(
    () => deriveAlchemyCodex({ rules, hero, res, rare, bonuses, stoked }),
    [rules, hero, res, rare, bonuses, stoked],
  );
  const elixirs = getElixirText(t, hero, rules?.golden_max);
  const currentRecipe =
    codex.recipes.find((recipe) => recipe.id === selectedRecipe) ||
    codex.recipes.find((recipe) => recipe.id === codex.selectedRecipe) ||
    codex.recipes[0];
  const currentFire = codex.fires.some((fire) => fire.key === activeFire)
    ? activeFire
    : currentRecipe?.recommendedFire;
  const currentStats = currentRecipe?.fireStats?.[currentFire];
  const qualitySources =
    expanded && codex.sources.filter((source) => source.kind === 'quality');
  const doubleSources =
    expanded && codex.sources.filter((source) => source.kind === 'double');

  return (
    <section className='ac-panel' data-testid='alchemy-codex-panel'>
      <header className='ac-head'>
        <div>
          <span className='ac-kicker'>{t('wendao.alchemyCodex.kicker')}</span>
          <h5 className='ac-title'>
            <Pill size={16} aria-hidden />
            {t('wendao.alchemyCodex.title')}
          </h5>
          <p className='ac-subtitle'>{t('wendao.alchemyCodex.subtitle')}</p>
        </div>
        <div className='ac-summary'>
          <span>{t('wendao.alchemyCodex.level', { n: codex.level })}</span>
          <span>
            {t('wendao.alchemyCodex.quality', { n: codex.baseQuality })}
          </span>
        </div>
      </header>

      {currentRecipe && currentStats && (
        <div className='ac-fire-section'>
          <div className='ac-section-head'>
            <strong>{t('wendao.alchemyCodex.fireCompare')}</strong>
            <span>{recipeName(t, currentRecipe.id)}</span>
          </div>
          <p className='ac-muted'>{t('wendao.alchemyCodex.oddsHint')}</p>
          <div
            className='ac-fire-picks'
            role='group'
            aria-label={t('wendao.alchemyCodex.fireCompare')}
          >
            {codex.fires.map((fire) => {
              const stats = currentRecipe.fireStats[fire.key];
              return (
                <button
                  key={fire.key}
                  type='button'
                  aria-pressed={currentFire === fire.key}
                  data-testid={`alchemy-codex-fire-${fire.key}`}
                  className={`ac-fire-pick is-${fire.key}${currentFire === fire.key ? ' is-active' : ''}`}
                  onClick={() => onFireChange?.(fire.key)}
                >
                  <span className='ac-fire-name'>
                    <Flame size={14} aria-hidden />
                    {fireName(t, fire.key)}
                    {currentRecipe.recommendedFire === fire.key && (
                      <em>{t('wendao.alchemyCodex.recommended')}</em>
                    )}
                  </span>
                  <OddsLine t={t} stats={stats} graded={currentRecipe.graded} />
                  <span>
                    {t('wendao.alchemyCodex.time', {
                      n: Math.round(stats.seconds / 60),
                    })}
                  </span>
                  {stats.explode > 0 && (
                    <span className='ac-danger'>
                      {t('wendao.alchemyCodex.explode', { n: stats.explode })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className='ac-compare' data-testid='alchemy-codex-fire-stats'>
            <strong>
              {t('wendao.alchemyCodex.upperRate', {
                n: currentStats.upperRate,
              })}
            </strong>
            {currentRecipe.graded && (
              <>
                <span>
                  {t('wendao.alchemyCodex.score', { n: currentStats.score })}
                </span>
                <span>
                  {t('wendao.alchemyCodex.adjustments', {
                    fire: currentStats.fireScore,
                    mastery: currentStats.masteryBonus,
                    stoke: currentStats.stokeBonus,
                  })}
                </span>
                {rules.stoke_bonus > 0 && (
                  <button
                    type='button'
                    className='ac-stoke'
                    aria-pressed={stoked}
                    onClick={() => setStoked((value) => !value)}
                  >
                    {t('wendao.alchemyCodex.stoke', { n: rules.stoke_bonus })}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className='ac-section-head ac-recipe-heading'>
        <strong>{t('wendao.alchemyCodex.recipes')}</strong>
        <span className='ac-muted'>{t('wendao.alchemyCodex.recipeHint')}</span>
      </div>
      <div className='ac-recipes'>
        {codex.recipes.map((recipe) => {
          const selected = currentRecipe?.id === recipe.id;
          const shortage = recipe.shortageKeys.length > 0;
          const stats = recipe.fireStats[currentFire];
          const desc = elixirs[recipe.id]?.desc;
          const fullEffect =
            desc &&
            recipe.effect?.length === 3 &&
            (recipe.id !== 'cuiti' || hero?.temper_cap != null) &&
            (recipe.id !== 'jiuzhuan' || rules.golden_max != null) &&
            (!['jingang', 'longhu'].includes(recipe.id) ||
              recipe.battles?.length === 3);
          return (
            <article
              key={recipe.id}
              className={`ac-recipe${recipe.unlocked ? '' : ' is-locked'}${selected ? ' is-selected' : ''}`}
              data-testid={`alchemy-codex-recipe-${recipe.id}`}
            >
              <div className='ac-recipe-head'>
                <span className='ac-recipe-icon'>
                  <Pill size={14} aria-hidden />
                </span>
                <strong>{recipeName(t, recipe.id)}</strong>
                <span className='ac-yield'>
                  {t('wendao.alchemyCodex.yield', { n: recipe.yield })}
                </span>
                {!recipe.unlocked && (
                  <span className='ac-lock'>
                    {t('wendao.alchemyCodex.locked', { n: recipe.unlockLevel })}
                  </span>
                )}
              </div>
              <p className='ac-effect'>
                {fullEffect
                  ? desc(recipe.effect, recipe.battles)
                  : t('wendao.alchemyCodex.effect', {
                      values: recipe.effect?.join(' · ') || '—',
                    })}
              </p>
              <div className='ac-recipe-meta'>
                <MaterialLine t={t} recipe={recipe} />
                {stats && (
                  <span>
                    {fireName(t, currentFire)} ·{' '}
                    {t('wendao.alchemyCodex.time', {
                      n: Math.round(stats.seconds / 60),
                    })}
                  </span>
                )}
                {recipe.unlocked && (
                  <span className={shortage ? 'ac-shortage' : ''}>
                    {t('wendao.alchemyCodex.maxBatches', {
                      n: formatCodexBatches(recipe.maxBatches),
                    })}
                    {recipe.availableNow != null && (
                      <>
                        {' '}
                        ·{' '}
                        {t('wendao.alchemyCodex.available', {
                          n: recipe.availableNow,
                        })}
                      </>
                    )}
                  </span>
                )}
              </div>
              {shortage && (
                <p className='ac-shortage'>
                  {t('wendao.alchemyCodex.shortage')}
                </p>
              )}
              {recipe.unlocked && (
                <button
                  type='button'
                  className='ac-select'
                  data-testid={`alchemy-codex-select-${recipe.id}`}
                  aria-pressed={selected}
                  onClick={() => onSelect?.(recipe.id, currentFire)}
                >
                  {selected
                    ? t('wendao.alchemyCodex.selected')
                    : t('wendao.alchemyCodex.select')}
                </button>
              )}
            </article>
          );
        })}
        {codex.recipes.length === 0 && (
          <p className='ac-muted'>{t('wendao.alchemyCodex.noRecipes')}</p>
        )}
      </div>

      <AlchemyCodexAdvisorPanel
        rules={rules}
        hero={hero}
        res={res}
        rare={rare}
      />

      <div className='ac-mind'>
        <button
          type='button'
          className='ac-mind-toggle'
          data-testid='alchemy-codex-mind-toggle'
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          <span>
            <Sparkles size={14} aria-hidden />{' '}
            {t('wendao.alchemyCodex.mindTitle')}
          </span>
          {expanded ? (
            <ChevronUp size={16} aria-hidden />
          ) : (
            <ChevronDown size={16} aria-hidden />
          )}
        </button>
        {expanded && (
          <div className='ac-mind-body'>
            <p className='ac-muted'>{t('wendao.alchemyCodex.mindHint')}</p>
            <div className='ac-source-group'>
              <strong>{t('wendao.alchemyCodex.qualitySources')}</strong>
              <SourceRows t={t} sources={qualitySources} />
            </div>
            {codex.doublePct != null && (
              <div className='ac-source-group'>
                <strong>
                  {t('wendao.alchemyCodex.doubleSources')} ·{' '}
                  {t('wendao.alchemyCodex.double', { n: codex.doublePct })}
                </strong>
                {doubleSources.length > 0 && (
                  <SourceRows t={t} sources={doubleSources} />
                )}
              </div>
            )}
            <p className='ac-muted'>{t('wendao.alchemyCodex.zeroCoins')}</p>
          </div>
        )}
      </div>
    </section>
  );
});

export default AlchemyCodexPanel;
