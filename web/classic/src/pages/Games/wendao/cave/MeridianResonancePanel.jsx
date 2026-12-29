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

import React, { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import MeridianResonanceAdvisorPanel from './MeridianResonanceAdvisorPanel';
import { readMeridianResonance } from './meridian_resonance_advisor';
import {
  MAX_MERIDIAN_LEVEL as LEVEL_MAX,
  MERIDIAN_CHANNELS,
} from './meridian_codex';
import './meridian_resonance.css';

const NODE_LAYOUT = {
  du: { x: 210, y: 34, label: 'du' },
  ren: { x: 210, y: 246, label: 'ren' },
  chong: { x: 112, y: 140, label: 'chong' },
  dai: { x: 308, y: 140, label: 'dai' },
  yangqiao: { x: 54, y: 66, label: 'yangqiao' },
  yinqiao: { x: 366, y: 66, label: 'yinqiao' },
  yangwei: { x: 54, y: 214, label: 'yangwei' },
  yinwei: { x: 366, y: 214, label: 'yinwei' },
};

const setName = (t, id) => t(`wendao.meridianResonance.set.${id}`);
const nodeName = (t, id) => t(`wendao.meridianResonance.node.${id}`);

const bonusLabels = (t, bonus) => {
  const labels = [];
  if (bonus?.cultivate_pct) {
    labels.push(
      t('wendao.meridianResonance.cultivateBonus', { n: bonus.cultivate_pct }),
    );
  }
  if (bonus?.travel_pct) {
    labels.push(
      t('wendao.meridianResonance.travelBonus', { n: bonus.travel_pct }),
    );
  }
  if (bonus?.feed_exp_pct) {
    labels.push(
      t('wendao.meridianResonance.feedBonus', { n: bonus.feed_exp_pct }),
    );
  }
  if (bonus?.basin_pct) {
    labels.push(
      t('wendao.meridianResonance.basinBonus', { n: bonus.basin_pct }),
    );
  }
  return labels;
};

const stateLabel = (t, state) =>
  t(`wendao.meridianResonance.state.${state}`, {
    defaultValue: state,
  });

const MeridianResonancePanel = React.memo(function MeridianResonancePanel({
  hero,
}) {
  const { t } = useTranslation();
  const resonance = useMemo(() => readMeridianResonance(hero), [hero]);
  const levels = resonance.levels;
  const summaryLabels = bonusLabels(t, resonance.summary);
  const coreId = useId();
  const descriptionId = useId();

  return (
    <section className='mrc-panel' data-testid='meridian-resonance-panel'>
      <header className='mrc-head'>
        <div>
          <p className='mrc-kicker'>{t('wendao.meridianResonance.kicker')}</p>
          <h2>{t('wendao.meridianResonance.title')}</h2>
          <p className='mrc-subtitle'>
            {t('wendao.meridianResonance.subtitle')}
          </p>
        </div>
        <div className='mrc-total' data-testid='meridian-resonance-total'>
          <strong>
            {resonance.total_level}/{resonance.max_level}
          </strong>
          <span>{t('wendao.meridianResonance.total')}</span>
        </div>
      </header>

      <div className='mrc-chart-wrap'>
        <svg
          className='mrc-chart'
          viewBox='0 0 420 288'
          role='img'
          aria-label={t('wendao.meridianResonance.chartLabel')}
          aria-describedby={descriptionId}
          data-testid='meridian-resonance-chart'
        >
          <desc id={descriptionId}>
            {Object.keys(NODE_LAYOUT)
              .map((id) => `${nodeName(t, id)} ${levels[id]}/${LEVEL_MAX}`)
              .join(' · ')}
          </desc>
          <defs>
            <radialGradient id={coreId} cx='50%' cy='50%' r='50%'>
              <stop offset='0%' stopColor='#e5b75b' stopOpacity='0.4' />
              <stop offset='100%' stopColor='#e5b75b' stopOpacity='0' />
            </radialGradient>
          </defs>
          <circle
            className='mrc-orbit mrc-orbit-outer'
            cx='210'
            cy='140'
            r='122'
          />
          <circle
            className='mrc-orbit mrc-orbit-inner'
            cx='210'
            cy='140'
            r='80'
          />
          <circle
            className='mrc-core-glow'
            cx='210'
            cy='140'
            r='44'
            fill={`url(#${coreId})`}
          />
          {MERIDIAN_CHANNELS.map(([from, to]) => {
            const start = NODE_LAYOUT[from];
            const end = NODE_LAYOUT[to];
            const active = levels[from] > 0 && levels[to] > 0;
            return (
              <line
                key={`${from}-${to}`}
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                className={`mrc-link${active ? ' is-active' : ''}`}
              />
            );
          })}
          {Object.entries(NODE_LAYOUT).map(([id, position]) => {
            const level = levels[id];
            return (
              <g
                key={id}
                className={`mrc-node${level > 0 ? ' is-lit' : ''}`}
                transform={`translate(${position.x} ${position.y})`}
              >
                <circle r='18' className='mrc-node-disc' />
                <circle r='22' className='mrc-node-ring' />
                <text y='4' textAnchor='middle' className='mrc-node-label'>
                  {nodeName(t, position.label)}
                </text>
                <rect
                  className='mrc-level-bg'
                  x='-10'
                  y='25'
                  width='20'
                  height='12'
                  rx='4'
                />
                <text y='34' textAnchor='middle' className='mrc-node-level'>
                  {level}/{LEVEL_MAX}
                </text>
              </g>
            );
          })}
          <g className={`mrc-seal${resonance.master ? ' is-master' : ''}`}>
            <circle cx='210' cy='140' r='26' />
            <text x='210' y='144' textAnchor='middle'>
              {resonance.master
                ? t('wendao.meridianResonance.masterShort')
                : t('wendao.meridianResonance.coreShort')}
            </text>
          </g>
        </svg>
      </div>

      <div className='mrc-summary' data-testid='meridian-resonance-summary'>
        <span>{t('wendao.meridianResonance.summary')}</span>
        <div className='mrc-summary-chips'>
          {summaryLabels.length > 0 ? (
            summaryLabels.map((label) => (
              <span className='mrc-chip' key={label}>
                {label}
              </span>
            ))
          ) : (
            <span className='mrc-muted'>
              {t('wendao.meridianResonance.noBonus')}
            </span>
          )}
        </div>
        {resonance.master && (
          <strong
            className='mrc-master'
            data-testid='meridian-resonance-master'
          >
            ✦ {t('wendao.meridianResonance.masterMark')}
          </strong>
        )}
      </div>

      <MeridianResonanceAdvisorPanel chart={resonance} />

      <div className='mrc-grid'>
        {resonance.sets.map((set) => {
          const { id, required } = set;
          const bonus = bonusLabels(t, set.bonus);
          return (
            <article
              className={`mrc-card is-${set.state}`}
              key={id}
              data-testid={`meridian-resonance-set-${id}`}
            >
              <div className='mrc-card-head'>
                <h3>{setName(t, id)}</h3>
                <span className='mrc-state'>{stateLabel(t, set.state)}</span>
              </div>
              <p className='mrc-card-desc'>
                {t(`wendao.meridianResonance.desc.${id}`)}
              </p>
              <div className='mrc-progress'>
                <span>{t('wendao.meridianResonance.progress')}</span>
                <strong>
                  {set.progress}/{set.target}
                </strong>
              </div>
              <div className='mrc-required'>
                {required.map((meridian) => (
                  <span
                    className={`mrc-required-node${levels[meridian] > 0 ? ' is-lit' : ''}`}
                    key={meridian}
                  >
                    {nodeName(t, meridian)}
                  </span>
                ))}
              </div>
              <p className='mrc-card-bonus'>
                {bonus.length
                  ? bonus.join(' · ')
                  : t('wendao.meridianResonance.lockedHint')}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
});

export default MeridianResonancePanel;
