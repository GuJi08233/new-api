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
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { activeModsList, getBeastNames } from '../doufa/text';
import {
  getPillText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from '../../sect/text';
import { deriveBeastAdvisor } from './beast_advisor';
import './beast_advisor.css';

function costText(t, cost, names) {
  const parts = [];
  const resources = names.resources;
  for (const [key, label] of Object.entries(resources)) {
    if (cost?.[key]) parts.push(`${label} ×${cost[key]}`);
  }
  for (const [key, value] of Object.entries(cost?.pills || {})) {
    parts.push(
      t('wendao.beastAdvisor.pillCost', {
        name: names.pills[key].name,
        n: value,
      }),
    );
  }
  for (const [key, value] of Object.entries(cost?.rare || {})) {
    parts.push(
      t('wendao.beastAdvisor.rareCost', { name: names.rares[key], n: value }),
    );
  }
  return parts.join(' · ') || t('wendao.beastAdvisor.noCost');
}

function materialsText(t, materials, names) {
  const resources = names.resources;
  return materials.items
    .map((item) => {
      const label = item.pill
        ? t('wendao.beastAdvisor.pillName', {
            name: names.pills[item.pill].name,
          })
        : item.rare
          ? t('wendao.beastAdvisor.rareName', { name: names.rares[item.rare] })
          : resources[item.key];
      const shortage = item.missing
        ? ' · ' + t('wendao.beastAdvisor.missing', { n: item.missing })
        : '';
      return `${label} ${item.have}/${item.need}${shortage}`;
    })
    .join(' · ');
}

function modsText(t, mods) {
  const parts = activeModsList(mods, t);
  if (mods.vigor) parts.push(t('wendao.beastAdvisor.vigor', { n: mods.vigor }));
  return parts.join(' · ');
}

function BeastRow({ t, row, names }) {
  const name =
    names[row.kind] || row.kind || t('wendao.beastAdvisor.unknownBeast');
  const stage = t('wendao.beastAdvisor.stage', { n: row.stage + 1 });
  const nextGain = row.next_gain;
  const nextMods = nextGain && modsText(t, nextGain.mods);
  const options = row.feed.options || [];
  return (
    <article
      className={`wd-ba-beast${row.hatched ? '' : ' is-egg'}`}
      data-testid={`beast-advisor-beast-${row.id}`}
    >
      <div className='wd-ba-row'>
        <strong>
          {row.hatched ? name : t('灵兽蛋')} · #{row.id}
        </strong>
        <span className='wd-ba-number'>
          {row.hatched
            ? t('wendao.beastAdvisor.level', { level: row.level, cap: row.cap })
            : t('wendao.beastAdvisor.egg')}
        </span>
      </div>
      {row.hatched ? (
        <>
          <div className='wd-ba-row wd-ba-muted'>
            <span>
              {stage} · {t('wendao.beastAdvisor.power', { n: row.power })}
            </span>
            <span>{t('wendao.beastAdvisor.bond', { n: row.bond })}</span>
          </div>
          <p className='wd-ba-muted'>
            {t('wendao.beastAdvisor.patrolBonus', { n: row.patrol_bonus_pct })}
            {row.patrolling && ' · ' + t('wendao.beastPatrol.patrolling')}
          </p>
          {row.maxed ? (
            <p className='wd-ba-muted'>{t('wendao.beastAdvisor.maxed')}</p>
          ) : nextGain ? (
            <p className='wd-ba-gain'>
              {t('wendao.beastAdvisor.nextGain', {
                level: row.level + 1,
                power: nextGain.power,
              })}
              {nextMods && ' · ' + nextMods}
            </p>
          ) : row.den_capped ? (
            <p className='wd-ba-short'>
              {t('wendao.beastAdvisor.denCap', { cap: row.cap })}{' '}
              {t('wendao.beastAdvisor.denRequired', { n: row.required_den })}
              {names.realms[row.required_realm] &&
                ' · ' + names.realms[row.required_realm]}
            </p>
          ) : (
            <p className='wd-ba-muted'>
              {t('wendao.beastAdvisor.evolutionGate')}
            </p>
          )}
          {row.available && row.feed.next && (
            <div className='wd-ba-feed'>
              <div className='wd-ba-row'>
                <strong>{t('wendao.beastAdvisor.feed')}</strong>
                <span>
                  {t('wendao.beastAdvisor.feedLeft', {
                    n: row.feed.remaining_today,
                  })}
                </span>
              </div>
              {row.feed.next && (
                <p className='wd-ba-muted'>
                  {t('wendao.beastAdvisor.nextLevel', {
                    level: row.feed.next.level,
                    exp: row.feed.next.remaining_exp,
                  })}
                </p>
              )}
              <div className='wd-ba-materials'>
                {options.map((option) => (
                  <span
                    key={option.key}
                    className={option.can_afford ? 'wd-ba-good' : 'wd-ba-short'}
                  >
                    {t('wendao.beastAdvisor.exp', { n: option.exp })} ·{' '}
                    {costText(t, option.cost, names)}
                    {!option.can_afford &&
                      ` · ${t('wendao.beastAdvisor.insufficient')}`}
                  </span>
                ))}
              </div>
              {options.some(
                (option) => option.batch_offered !== option.offered,
              ) && (
                <p className='wd-ba-muted'>{t('wendao.beastAdvisor.batch')}</p>
              )}
              {row.feed.levels > 0 ? (
                <p className='wd-ba-good'>
                  {t('wendao.beastAdvisor.chain', { n: row.feed.levels })} ·{' '}
                  {row.feed.steps
                    .map((step) =>
                      step.key === 'herb'
                        ? t('灵草')
                        : names.pills[step.key].name,
                    )
                    .join(' → ')}{' '}
                  · {materialsText(t, row.feed.materials, names)}
                </p>
              ) : (
                row.feed.remaining_today > 0 && (
                  <p className='wd-ba-short'>
                    {t('wendao.beastAdvisor.noFeedChain')}
                  </p>
                )
              )}
            </div>
          )}
          {row.refine && (
            <p className={row.refine.ready ? 'wd-ba-good' : 'wd-ba-short'}>
              {t('灵兽洗髓')} → {row.refine.aptitude} ★ ·{' '}
              {t('wendao.beastAdvisor.power', { n: row.refine.power })} ·{' '}
              {materialsText(t, row.refine.materials, names)}
            </p>
          )}
          {row.evolution && (
            <p className={row.evolution.ready ? 'wd-ba-good' : 'wd-ba-short'}>
              {t('wendao.beastAdvisor.evolution', {
                stage: row.evolution.target_stage + 1,
              })}{' '}
              · {materialsText(t, row.evolution.materials, names)}
            </p>
          )}
          {row.awaken_plan && (
            <p className={row.awaken_plan.ready ? 'wd-ba-good' : 'wd-ba-short'}>
              {t('wendao.beastAdvisor.awaken', {
                level: row.awaken_plan.level,
              })}{' '}
              · {materialsText(t, row.awaken_plan.materials, names)}
            </p>
          )}
        </>
      ) : (
        <p className='wd-ba-muted'>{t('wendao.beastAdvisor.eggHint')}</p>
      )}
    </article>
  );
}

function BondCard({ t, bond, names }) {
  const title = t(`wendao.beastAdvisor.bond.${bond.id}`, {
    defaultValue: bond.id,
  });
  const missingKinds = (bond.missing_kinds || []).map(
    (kind) => names[kind] || kind,
  );
  return (
    <article
      className={`wd-ba-bond${bond.unlocked ? ' is-active' : ''}`}
      data-testid={`beast-advisor-bond-${bond.id}`}
    >
      <div className='wd-ba-row'>
        <strong>{title}</strong>
        <span className={bond.unlocked ? 'wd-ba-good' : 'wd-ba-short'}>
          {bond.unlocked
            ? t('wendao.beastAdvisor.active')
            : t('wendao.beastAdvisor.bondProgress', {
                have: bond.progress,
                need: bond.target,
              })}
        </span>
      </div>
      {missingKinds.length > 0 && (
        <p className='wd-ba-short'>
          {t('wendao.beastAdvisor.missingKinds', {
            kinds: missingKinds.join(' · '),
          })}
        </p>
      )}
      {!bond.unlocked && bond.plan?.cost && (
        <p className={bond.plan.ready ? 'wd-ba-good' : 'wd-ba-short'}>
          {t('wendao.beastAdvisor.bondPlan')} ·{' '}
          {bond.plan.beasts.map((id) => '#' + id).join(' + ')} ·{' '}
          {bond.plan.feeding_days > 1 &&
            t('wendao.beastAdvisor.feedDays', { n: bond.plan.feeding_days }) +
              ' · '}
          {materialsText(t, bond.plan.materials, names)}
        </p>
      )}
      {!bond.unlocked && bond.plan?.days && (
        <p className='wd-ba-muted'>
          {bond.plan.beasts.map((id) => '#' + id).join(' + ')} ·{' '}
          {t('wendao.beastAdvisor.bondDays', {
            n: Math.max(...bond.plan.days, 0),
          })}
        </p>
      )}
      {!bond.unlocked && bond.plan?.unavailable && (
        <p className='wd-ba-short'>
          {bond.plan.required_den
            ? t('wendao.beastAdvisor.denRequired', {
                n: bond.plan.required_den,
              }) +
              (names.realms[bond.plan.required_realm]
                ? ' · ' + names.realms[bond.plan.required_realm]
                : '')
            : t('wendao.beastAdvisor.planUnavailable')}
        </p>
      )}
    </article>
  );
}

function Recommendation({ t, item, names }) {
  if (item.type === 'immediate') {
    return (
      <li>
        <strong>{t('wendao.beastAdvisor.recommend.immediate')}</strong>{' '}
        {t('wendao.beastAdvisor.recommend.feed', {
          name: names[item.kind] + ' #' + item.beast_id,
          n: item.levels,
        })}
      </li>
    );
  }
  if (item.type === 'bond') {
    return (
      <li>
        <strong>{t('wendao.beastAdvisor.recommend.bond')}</strong>{' '}
        {t('wendao.beastAdvisor.recommend.bondHint', {
          name: t(`wendao.beastAdvisor.bond.${item.bond_id}`, {
            defaultValue: item.bond_id,
          }),
          n: item.remaining,
        })}
      </li>
    );
  }
  return (
    <li>
      <strong>{t('wendao.beastAdvisor.recommend.resonance')}</strong>{' '}
      {item.can_switch && item.alternative
        ? t('wendao.beastAdvisor.recommend.switch', {
            name: names[item.alternative.kind] + ' #' + item.alternative.id,
          })
        : t('wendao.beastAdvisor.recommend.gear', {
            n: item.missing_pieces,
          })}
    </li>
  );
}

const BeastAdvisorPanel = React.memo(function BeastAdvisorPanel(props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const result = useMemo(
    () => (expanded ? deriveBeastAdvisor(props) : null),
    [expanded, props],
  );
  const names = expanded
    ? {
        ...getBeastNames(t),
        pills: getPillText(t),
        rares: getRareText(t),
        realms: getRealmNames(t),
        resources: getResourceNames(t),
      }
    : null;
  const resources = names?.resources;

  return (
    <section
      className='wd-ba-panel'
      data-testid='beast-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        className='wd-ba-toggle'
        data-testid='beast-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <BookOpen size={17} aria-hidden />
        <strong id={`${id}-title`}>{t('wendao.beastAdvisor.title')}</strong>
        <span className='wd-ba-toggle-hint'>
          {expanded ? t('收起') : t('wendao.beastAdvisor.toggle')}
        </span>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      <div id={id} hidden={!expanded}>
        {result && (
          <div className='wd-ba-body'>
            <p className='wd-ba-note'>{t('wendao.beastAdvisor.subtitle')}</p>
            {result.empty ? (
              <p className='wd-ba-muted' data-testid='beast-advisor-empty'>
                {t('wendao.beastAdvisor.empty')}
              </p>
            ) : (
              <>
                <div className='wd-ba-stock'>
                  <span>
                    {t('wendao.beastAdvisor.stock')} · {resources.stone}{' '}
                    {result.stock.stone} · {resources.herb} {result.stock.herb}{' '}
                    · {resources.ore} {result.stock.ore} · {resources.essence}{' '}
                    {result.essence}
                  </span>
                  {result.allMaxed && (
                    <strong className='wd-ba-good'>
                      {t('wendao.beastAdvisor.allMaxed')}
                    </strong>
                  )}
                </div>
                <section
                  className='wd-ba-card'
                  data-testid='beast-advisor-recommendations'
                >
                  <h6>{t('wendao.beastAdvisor.recommendations')}</h6>
                  {result.recommendations.length ? (
                    <ol>
                      {result.recommendations.map((item, index) => (
                        <Recommendation
                          key={`${item.type}-${item.bond_id || item.beast_id || index}`}
                          t={t}
                          item={item}
                          names={names}
                        />
                      ))}
                    </ol>
                  ) : (
                    <p className='wd-ba-muted'>
                      {t('wendao.beastAdvisor.noRecommendations')}
                    </p>
                  )}
                </section>
                <section
                  className='wd-ba-card'
                  data-testid='beast-advisor-resonance'
                >
                  <div className='wd-ba-row'>
                    <h6>{t('wendao.beastAdvisor.resonance')}</h6>
                    {result.resonance.active ? (
                      <Check
                        size={16}
                        className='wd-ba-good'
                        aria-label={t('wendao.beastAdvisor.active')}
                      />
                    ) : (
                      <Sparkles size={16} className='wd-ba-short' aria-hidden />
                    )}
                  </div>
                  {result.assist && (
                    <p className='wd-ba-muted'>
                      {names[result.assist.kind]} ·{' '}
                      {t('wendao.beastAdvisor.assist', {
                        power: result.assist.power,
                        sec: result.assist.skill_cd / 60,
                      })}
                    </p>
                  )}
                  {result.resonance.beast_id ? (
                    <p
                      className={
                        result.resonance.active ? 'wd-ba-good' : 'wd-ba-short'
                      }
                    >
                      {result.resonance.active
                        ? t('wendao.beastAdvisor.resonanceActive')
                        : t('wendao.beastAdvisor.resonanceMissing', {
                            n: result.resonance.missing_pieces,
                          })}
                    </p>
                  ) : (
                    <p className='wd-ba-muted'>
                      {t('wendao.beastAdvisor.noActiveBeast')}
                    </p>
                  )}
                </section>
                <section className='wd-ba-card'>
                  <div className='wd-ba-row'>
                    <h6>{t('wendao.beastAdvisor.bonds')}</h6>
                    {result.formation.available && (
                      <span>
                        {t('wendao.beastAdvisor.formation', {
                          have: result.formation.count,
                          next:
                            result.formation.next ||
                            t('wendao.beastAdvisor.complete'),
                        })}
                      </span>
                    )}
                  </div>
                  <div className='wd-ba-grid'>
                    {result.bonds.map((bond) => (
                      <BondCard key={bond.id} t={t} bond={bond} names={names} />
                    ))}
                  </div>
                </section>
              </>
            )}
            <p className='wd-ba-muted'>
              {t('wendao.beastAdvisor.history', {
                n: result.battle.owned_count,
                pct: result.battle.power_pct,
              })}
              {result.battle.power_pct > 0 &&
                ' · ' + modsText(t, result.battle.mods)}
            </p>
            <div className='wd-ba-grid wd-ba-beasts'>
              {result.rows.map((row) => (
                <BeastRow key={row.id} t={t} row={row} names={names} />
              ))}
            </div>
            <p className='wd-ba-muted'>{t('wendao.beastAdvisor.zeroCoins')}</p>
          </div>
        )}
      </div>
    </section>
  );
});

export default BeastAdvisorPanel;
