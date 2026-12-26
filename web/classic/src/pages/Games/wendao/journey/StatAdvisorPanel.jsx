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

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText } from '../../dungeon/text';
import { getEquipElementText } from '../cave/text';
import { deriveStatAdvisor } from './stat_advisor';
import './stat_advisor.css';

const CORE = ['vigor', 'damage', 'ward', 'speed', 'dodge', 'pierce'];
const SECONDARY = ['haste', 'focus', 'regen', 'reach'];
const REDUCTIONS = ['haste', 'focus', 'dodge'];

function suggestion(t, action, names) {
  switch (action.key) {
    case 'cap':
      return t('games.wendao.statAdvisor.capTip', {
        stats: action.stats.map((key) => names[key]).join(' · '),
      });
    case 'full':
      return t('games.wendao.statAdvisor.full');
    case 'gear':
      return t('games.wendao.statAdvisor.gearTip', { n: action.n });
    case 'relic':
      return t('games.wendao.statAdvisor.relicTip');
    case 'seals':
      return t('games.wendao.statAdvisor.sealTip', { gain: action.gain });
    case 'meridian':
      return t('games.wendao.statAdvisor.meridianTip', {
        name: t('wendao.meridianResonance.node.' + action.id),
        level: action.level,
        stone: action.stone,
        essence: action.essence,
        gain: action.gain,
      });
    case 'temper':
      return t('games.wendao.statAdvisor.temperTip', { n: action.n });
    case 'layer':
      return t('games.wendao.statAdvisor.layerTip', { n: action.n });
    case 'key':
      return t('games.wendao.statAdvisor.keyTip');
    case 'break':
      return t('games.wendao.statAdvisor.breakTip');
    default:
      return t('games.wendao.statAdvisor.practiceTip');
  }
}

function StatRow({ t, label, stat, row }) {
  const unit =
    row.weight && !['vigor', 'ward', 'pierce'].includes(stat) ? '%' : '';
  const sign = REDUCTIONS.includes(stat) && row.value ? '−' : '';
  return (
    <li data-stat={stat} className={row.room ? '' : 'is-capped'}>
      <strong>{label}</strong>
      <span>
        {sign}
        {row.value}
        {unit} / {row.cap}
        {unit}
      </span>
      <small>
        {row.overflow
          ? t('games.wendao.statAdvisor.overflow', { n: row.overflow + unit })
          : row.room
            ? t('games.wendao.statAdvisor.room', { n: row.room + unit })
            : t('games.wendao.statAdvisor.capped')}
      </small>
    </li>
  );
}

function StatReport({ report, heroClass, t }) {
  const { stats, score, breakdown, weak, affinity, training } = report;
  const { resonance, focus, counts } = affinity;
  const elements = getEquipElementText(t);
  const names = Object.fromEntries(
    Object.keys(stats).map((key) => [key, t('wendao.transmog.affix.' + key)]),
  );
  const labels = {
    base: t('games.wendao.statAdvisor.base'),
    buff: t('games.wendao.statAdvisor.buff'),
    other: t('games.wendao.statAdvisor.other'),
    spring: t('灵泉'),
    sect: t('门派加成'),
    golden: t('九转金丹'),
    temper: t('淬体丹'),
    gear: t('本命法器与套装'),
    relic: t('法宝'),
    meridian: t('奇经八脉'),
    cards: t('功法'),
    seals: t('wendao.digest.seals'),
    bond: t('万灵羁绊'),
    hp: t('修行生命'),
    strength: t('修行力量'),
    block: t('修行护体'),
  };
  return (
    <div className='jn-stat-report' data-testid='stat-advisor-report'>
      <section>
        <h4>{t('games.wendao.statAdvisor.priority')}</h4>
        <ol>
          {report.advice.map((action) => (
            <li key={action.key} data-advice={action.key}>
              {suggestion(t, action, names)}
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h4>
          {t('games.wendao.statAdvisor.score')} <b>{score}</b>
        </h4>
        <p>{t('games.wendao.statAdvisor.method')}</p>
        {report.partial && <p>{t('games.wendao.statAdvisor.partial')}</p>}
        <ul className='jn-sa-sources'>
          {breakdown.map(({ key, points, share }) => (
            <li key={key} data-source={key}>
              <span>{labels[key]}</span>
              <strong>
                {points} · {share}%
              </strong>
              <i aria-hidden='true' style={{ '--share': share + '%' }} />
            </li>
          ))}
        </ul>
        {weak.length > 0 && (
          <p className='jn-sa-accent'>
            {t('games.wendao.statAdvisor.weak', {
              names: weak.map((key) => labels[key]).join(' · '),
            })}
          </p>
        )}
        {report.beastGain > 0 && (
          <p>{t('games.wendao.statAdvisor.beast', { n: report.beastGain })}</p>
        )}
      </section>
      <section>
        <h4>{t('games.wendao.statAdvisor.stats')}</h4>
        {report.hpCap != null && (
          <p>
            {t('最大生命')} {report.hp} / {report.hpCap}
          </p>
        )}
        <ul className='jn-sa-stats jn-sa-core'>
          {CORE.map((stat) => (
            <StatRow
              key={stat}
              stat={stat}
              t={t}
              row={stats[stat]}
              label={
                stat === 'vigor'
                  ? t('games.wendao.statAdvisor.vigor')
                  : names[stat]
              }
            />
          ))}
        </ul>
        <ul className='jn-sa-stats'>
          {SECONDARY.map((stat) => (
            <StatRow
              key={stat}
              stat={stat}
              t={t}
              row={stats[stat]}
              label={names[stat]}
            />
          ))}
        </ul>
        {training.length > 0 && (
          <>
            <h4>{t('games.wendao.statAdvisor.training')}</h4>
            <ul className='jn-sa-stats'>
              {training.map((row) => (
                <StatRow
                  key={row.key}
                  stat={row.key}
                  t={t}
                  row={row}
                  label={labels[row.key]}
                />
              ))}
            </ul>
          </>
        )}
      </section>
      {(focus || resonance || counts.some(Boolean)) && (
        <section>
          <h4>{t('games.wendao.statAdvisor.synergy')}</h4>
          {counts.some(Boolean) && (
            <ul className='jn-sa-elements'>
              {counts.map((n, i) => (
                <li key={i} className={n >= 2 ? 'is-active' : ''}>
                  {elements[i]} ×{n}
                </li>
              ))}
            </ul>
          )}
          {focus && (
            <p>
              {t('games.wendao.statAdvisor.focus', {
                name: getClassText(t)[heroClass].name,
                stat: names[focus.stat],
              })}
              {focus.element >= 0 && (
                <>
                  {' '}
                  {t('games.wendao.statAdvisor.set', {
                    element: elements[focus.element],
                  })}
                </>
              )}
            </p>
          )}
          {resonance && (
            <p className='jn-sa-accent'>
              {resonance.gap
                ? t('games.wendao.statAdvisor.gap', {
                    element:
                      elements[resonance.element] ??
                      t('games.wendao.statAdvisor.any'),
                    n: resonance.gap,
                  })
                : t('games.wendao.statAdvisor.resonant')}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

const StatAdvisorPanel = React.memo(function StatAdvisorPanel(snapshot) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveStatAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='jn-stat-advisor'
      data-testid='stat-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        aria-controls={id}
        aria-expanded={expanded}
        data-testid='stat-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Scale size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.statAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <StatReport
            report={report}
            heroClass={snapshot.hero?.class ?? snapshot.class}
            t={t}
          />
        )}
        {expanded && !report && <p>{t('games.wendao.statAdvisor.empty')}</p>}
      </div>
    </section>
  );
});

export default StatAdvisorPanel;
