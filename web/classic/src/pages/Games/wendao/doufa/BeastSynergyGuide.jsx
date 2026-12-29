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
import { ChevronDown, PawPrint } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WENDAO_ART } from '../../common/gameArt';
import { getClassText } from '../../dungeon/text';
import { getRealmNames } from '../../sect/text';
import {
  beastSkillCooldownSec,
  getBeastSkillText,
  getBeastStageNames,
  getBeastText,
  getEquipElementText,
  getEquipSetNames,
} from '../cave/text';
import {
  BEAST_SCENARIOS,
  beastSynergySnapshot,
  evaluateBeastSynergy,
} from './beast_synergy';
import './beast_synergy.css';
import BeastSynergyAdvisorPanel from './BeastSynergyAdvisorPanel';

function BondRow({ title, progress, kinds }) {
  const { t } = useTranslation();
  const { active, total, next } = progress;
  if (!total) return null;
  let hint = t('wendao.beastSynergy.complete');
  if (next) {
    const { id, goal, missing, candidates } = next;
    const name =
      id === 'sage_chorus'
        ? t('圣兽齐鸣')
        : t(`wendao.beastBonds.bond.${id}.name`);
    const target = goal
      ? t(`wendao.beastSynergy.goal.${goal}`, {
          n: missing,
          kinds: candidates.map((kind) => kinds[kind].name).join(' / '),
        })
      : t(`wendao.beastBonds.bond.${id}.condition`);
    hint = t('wendao.beastSynergy.next', { name, target });
  }
  return (
    <p className='df-synergy-bond'>
      <strong>
        {title} {active}/{total}
      </strong>
      <span>{hint}</span>
    </p>
  );
}

function BeastDetails({ beast, skill }) {
  const { t } = useTranslation();
  const { stage, resonance, matchingSet, element, aptitude } = beast;
  const cooldown = beastSkillCooldownSec(stage, resonance, beast.skillCd);
  const setName = getEquipSetNames(t)[matchingSet];
  return (
    <div className='df-synergy-detail' data-testid='beast-synergy-detail'>
      <p className='df-synergy-points'>
        {t('wendao.beastSynergy.points', beast.points)}
      </p>
      <p>
        <strong>{skill.name}</strong> · {skill.desc}
      </p>
      <p>
        {resonance ? (
          <strong>
            {setName && `${setName} · `}
            {t('共鸣冷却 {{sec}} 秒 · 威力 +20%', { sec: cooldown })}
          </strong>
        ) : (
          <>
            {t('冷却 {{sec}} 秒', { sec: cooldown })} ·{' '}
            {element < 0
              ? t('wendao.beastSynergy.anySet')
              : t('wendao.beastSynergy.needSet', {
                  element: getEquipElementText(t)[element],
                })}
          </>
        )}
      </p>
      <p>
        {t('wendao.beastSynergy.stats', {
          stage: getBeastStageNames(t)[stage],
          stars: beast.stars,
          level: beast.level,
          aptitude,
          bond: beast.bond,
          awaken: beast.awaken,
        })}
      </p>
      {!beast.patrolling && (stage < 2 || aptitude < 5) && (
        <p className='df-synergy-growth'>
          {stage < 2 && (
            <span>
              {t('wendao.beastSynergy.evolve', { level: (stage + 1) * 10 })}
            </span>
          )}
          {aptitude < 5 && (
            <span>{t('wendao.beastSynergy.refine', { n: 5 - aptitude })}</span>
          )}
        </p>
      )}
    </div>
  );
}

function BeastRanking({ analysis, kinds }) {
  const { t } = useTranslation();
  const [pickedId, setPickedId] = useState(null);
  const { ranked, top, current, gap, isBest } = analysis;
  const picked =
    ranked.find((item) => item.id === pickedId) ?? top ?? ranked[0];
  const skills = useMemo(() => getBeastSkillText(t), [t]);
  const names = useMemo(() => {
    const labels = new Map();
    const seen = new Map();
    for (const { id, kind, name } of ranked) {
      const species = kinds[kind].name;
      const label = name ? `${name} · ${species}` : species;
      const first = seen.get(label);
      if (first === undefined) {
        seen.set(label, id);
        labels.set(id, label);
      } else {
        labels.set(first, `${label} #${first}`);
        labels.set(id, `${label} #${id}`);
      }
    }
    return labels;
  }, [ranked, kinds]);

  let comparison = t('wendao.beastSynergy.allAway');
  if (isBest) comparison = t('wendao.beastSynergy.best');
  else if (current) {
    comparison = t('wendao.beastSynergy.compare', {
      name: names.get(current.id),
      score: current.score,
      gap,
    });
  } else if (top) comparison = t('wendao.beastSynergy.idle');

  return (
    <>
      <div className='df-synergy-summary' role='status'>
        {top && (
          <strong>
            {t('wendao.beastSynergy.top', {
              name: names.get(top.id),
              score: top.score,
            })}
          </strong>
        )}
        <span>{comparison}</span>
      </div>
      <ol className='df-synergy-list'>
        {ranked.map((item) => (
          <li key={item.id}>
            <button
              type='button'
              className='df-synergy-row'
              aria-pressed={item === picked}
              data-testid={`beast-synergy-row-${item.id}`}
              onClick={() => setPickedId(item.id)}
            >
              <img
                src={WENDAO_ART.beasts[item.kind]}
                alt=''
                width='38'
                height='38'
              />
              <span className='df-synergy-name'>
                <strong>{names.get(item.id)}</strong>
                {item.current && (
                  <small>{t('wendao.beastSynergy.current')}</small>
                )}
                {item.patrolling && (
                  <small>{t('wendao.beastPatrol.patrolling')}</small>
                )}
              </span>
              <span className='df-synergy-meter' aria-hidden='true'>
                <span style={{ width: `${item.score}%` }} />
              </span>
              <b>
                {item.score}
                <small>/100</small>
              </b>
            </button>
            {item === picked && (
              <BeastDetails beast={item} skill={skills[item.kind]} />
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

const BeastSynergyGuide = React.memo(function BeastSynergyGuide({
  hero,
  reader,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [scenario, setScenario] = useState('tower');
  const snapshot = useMemo(
    () => (open ? beastSynergySnapshot(hero, reader) : null),
    [open, hero, reader],
  );
  const analysis = useMemo(
    () => (snapshot ? evaluateBeastSynergy(hero, scenario, snapshot) : null),
    [hero, snapshot, scenario],
  );
  const kinds = useMemo(() => open && getBeastText(t), [open, t]);
  let context = '';
  if (analysis?.ranked.length) {
    const classes = getClassText(t);
    const className =
      typeof hero.class === 'string' && Object.hasOwn(classes, hero.class)
        ? classes[hero.class].name
        : null;
    context = [className, getRealmNames(t)[analysis.realm]]
      .filter(Boolean)
      .join(' · ');
  }
  let hint = scenario;
  if (analysis && scenario === 'tower') {
    hint =
      analysis.floor === null ? 'locked' : analysis.boss ? 'boss' : 'waves';
  }

  return (
    <section className='df-synergy' data-testid='beast-synergy-guide'>
      <button
        type='button'
        className='df-synergy-toggle'
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <PawPrint size={17} aria-hidden />
        <span>{t('wendao.beastSynergy.title')}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {analysis && (
        <div className='df-synergy-body'>
          {analysis.ranked.length ? (
            <>
              <p className='df-synergy-context'>
                {t('wendao.beastSynergy.scope')}
              </p>
              <div
                className='df-synergy-scenarios'
                role='group'
                aria-label={t('wendao.beastSynergy.scenarios')}
              >
                {BEAST_SCENARIOS.map((id) => (
                  <button
                    type='button'
                    key={id}
                    data-testid={`beast-synergy-${id}`}
                    aria-pressed={scenario === id}
                    onClick={() => setScenario(id)}
                  >
                    {t(`wendao.beastSynergy.scenario.${id}`)}
                  </button>
                ))}
              </div>
              <p className='df-synergy-context'>
                {context && <strong>{context} · </strong>}
                {t(`wendao.beastSynergy.hint.${hint}`, {
                  floor: analysis.floor,
                })}
                {analysis.pressure > 0 &&
                  ` ${t('wendao.beastSynergy.pressure')}`}
              </p>
              <BeastRanking key={scenario} analysis={analysis} kinds={kinds} />
            </>
          ) : (
            <p>
              {analysis.hasEggs
                ? t('wendao.beastSynergy.egg')
                : t('wendao.beastSynergy.empty')}
            </p>
          )}
          <div className='df-synergy-bonds'>
            <BondRow
              title={t('wendao.beastSynergy.combat')}
              progress={analysis.combat}
              kinds={kinds}
            />
            <BondRow
              title={t('wendao.beastSynergy.cultivation')}
              progress={analysis.cultivation}
              kinds={kinds}
            />
          </div>
          <BeastSynergyAdvisorPanel hero={hero} snapshot={snapshot} />
        </div>
      )}
    </section>
  );
});

export default BeastSynergyGuide;
