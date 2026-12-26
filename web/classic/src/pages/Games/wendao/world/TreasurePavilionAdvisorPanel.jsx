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
import { ChevronDown, Gem } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRelicText } from '../../dungeon/text';
import { formatGearAffix, getEquipSetNames } from '../cave/text';
import { getNodeText } from '../journey/text';
import * as advisor from './treasure_pavilion_advisor';
import './treasure_pavilion_advisor.css';

export function sameAdvisorProps(a, b) {
  const left = advisor.treasureAdvisorView(a);
  const right = advisor.treasureAdvisorView(b);
  return Object.keys(left).every((key) => Object.is(left[key], right[key]));
}

function modifiers(t, mods) {
  return Object.entries(mods)
    .map(([stat, val]) => formatGearAffix(t, { stat, val }))
    .join(' · ');
}

function Exchange({ plan, t }) {
  if (!plan) return <p>{t('games.wendao.treasureAdvisor.unknown')}</p>;
  const { picks, offers, cost, saving, remaining, refresh, inBattle } = plan;
  return (
    <section
      className='wd-tpa-recommendation'
      data-testid='treasure-advisor-exchange'
    >
      <h4>{t('games.wendao.treasureAdvisor.exchange')}</h4>
      {inBattle ? (
        <p>{t('games.wendao.treasureAdvisor.battle')}</p>
      ) : picks.length ? (
        <>
          <strong>
            {t('games.wendao.treasureAdvisor.plan', { cost, saving })}
          </strong>
          <p>{t('games.wendao.treasureAdvisor.remaining', { n: remaining })}</p>
        </>
      ) : (
        <p>{t('games.wendao.treasureAdvisor.noPlan')}</p>
      )}
      {!inBattle && (
        <ul className='wd-tpa-list'>
          {offers.map((offer) => (
            <li
              key={offer.index}
              className={picks.includes(offer) ? 'is-pick' : ''}
            >
              <div className='wd-tpa-line'>
                <strong>
                  {picks.includes(offer) && (
                    <span role='img' aria-label={t('推荐')}>
                      ✓{' '}
                    </span>
                  )}
                  {t(`wendao.treasureShop.item.${offer.item}`)} ×{offer.count}
                </strong>
                <b>{t('wendao.treasureShop.price', { n: offer.price })}</b>
              </div>
              <p>
                {t('games.wendao.treasureAdvisor.save', { n: offer.saving })}
                {offer.missing > 0 && (
                  <span className='wd-tpa-short'>
                    {' '}
                    ·{' '}
                    {t('games.wendao.treasureAdvisor.short', {
                      n: offer.missing,
                    })}
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!inBattle && refresh > 0 && (
        <p className='wd-tpa-note'>
          {t('games.wendao.treasureAdvisor.refresh', { n: refresh })}
        </p>
      )}
    </section>
  );
}

function Resonance({ report, t }) {
  const names = getEquipSetNames(t);
  const total = modifiers(t, report.setMods);
  return (
    <section>
      <h4>{t('games.wendao.treasureAdvisor.resonance')}</h4>
      {!report.sets.length && <p>{t('games.wendao.treasureAdvisor.empty')}</p>}
      {total && (
        <p>{t('games.wendao.treasureAdvisor.setTotal', { mods: total })}</p>
      )}
      <ul className='wd-tpa-list'>
        {report.sets.map(({ element, current, target, missing, stages }) => (
          <li key={element}>
            <strong>{names[element]}</strong>
            <p>
              {t('games.wendao.treasureAdvisor.setGap', {
                current,
                target,
                missing,
              })}
            </p>
            {stages.map(({ pieces, mods, active }) => (
              <p key={pieces}>
                {active && <b>{t('已激活')} · </b>}
                {t('games.wendao.treasureAdvisor.pieces', { n: pieces })} ·{' '}
                {modifiers(t, mods)}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Collection({ report, t, filter }) {
  const labels = useMemo(
    () => ({
      relics: getRelicText(t),
      nodes: getNodeText(t),
    }),
    [t],
  );
  if (!report.hasCollection)
    return <p>{t('games.wendao.treasureAdvisor.empty')}</p>;
  const {
    collected,
    totalCount,
    nextMilestone,
    activeMods,
    refineBonus,
    tiers,
  } = report;
  const rows = filter === 'source' ? report.sourceRanked : report.ranked;
  const active = modifiers(t, activeMods);
  return (
    <>
      <section>
        <strong>
          {t('games.wendao.treasureAdvisor.collection', {
            current: collected,
            total: totalCount,
          })}
        </strong>
        <progress
          value={collected}
          max={Math.max(1, totalCount)}
          aria-label={t('games.wendao.treasureAdvisor.collectionProgress')}
        />
        {report.partial && <p>{t('games.wendao.treasureAdvisor.partial')}</p>}
        <p className='wd-tpa-note'>
          {nextMilestone
            ? t('games.wendao.treasureAdvisor.milestone', nextMilestone)
            : t('games.wendao.treasureAdvisor.allMilestones')}
        </p>
        {active && (
          <p>
            <b>
              {t('games.wendao.treasureAdvisor.passiveTotal', {
                n: report.activePassiveScore,
              })}
            </b>{' '}
            · {active}
          </p>
        )}
        {(refineBonus.hp > 0 ||
          refineBonus.block > 0 ||
          refineBonus.strength > 0) && (
          <p>{t('games.wendao.treasureAdvisor.refine', refineBonus)}</p>
        )}
      </section>
      <section>
        <h4>{t('games.wendao.treasureAdvisor.tiers')}</h4>
        <ul className='wd-tpa-groups'>
          {tiers.map((tier) => (
            <li key={tier.id}>
              <span>{t(`games.wendao.treasureAdvisor.${tier.id}`)}</span>
              <b>
                {tier.owned} / {tier.total}
              </b>
              <progress
                value={tier.owned}
                max={tier.total}
                aria-label={t(`games.wendao.treasureAdvisor.${tier.id}`)}
              />
            </li>
          ))}
        </ul>
        {collected > 0 && (
          <p className='wd-tpa-note'>
            {t('games.wendao.treasureAdvisor.collected')} ·{' '}
            {report.items
              .filter((row) => row.owned)
              .map((row) => {
                const name = labels.relics[row.id].name;
                return row.worn
                  ? t('games.wendao.treasureAdvisor.worn', { name })
                  : name;
              })
              .join(' · ')}
          </p>
        )}
      </section>
      <section>
        <h4>{t('games.wendao.treasureAdvisor.targets')}</h4>
        {!rows.length && (
          <p>
            {report.complete
              ? t('games.wendao.treasureAdvisor.complete')
              : t('games.wendao.treasureAdvisor.noTargets')}
          </p>
        )}
        <ol className='wd-tpa-list'>
          {rows.map((row) => {
            const { id, source, score, marginalGain } = row;
            const recommended = row === report.recommendation;
            return (
              <li
                key={id}
                className={recommended ? 'is-pick' : ''}
                data-testid={'treasure-advisor-item-' + id}
              >
                {recommended && (
                  <b>{t('games.wendao.treasureAdvisor.recommendation')}</b>
                )}
                <div className='wd-tpa-line'>
                  <strong>{labels.relics[id].name}</strong>
                  {id !== 'potion_belt' && (
                    <b>
                      {marginalGain == null
                        ? t('games.wendao.treasureAdvisor.score', { n: score })
                        : t('games.wendao.treasureAdvisor.gain', {
                            n: marginalGain,
                          })}
                    </b>
                  )}
                </div>
                <p>
                  {id === 'potion_belt'
                    ? t('丹符栏增加 1 格')
                    : modifiers(t, row.mods)}
                </p>
                <p>
                  {t('games.wendao.treasureAdvisor.source', {
                    source: labels.nodes[source.id]?.name ?? source.id,
                  })}
                </p>
                {source.ready ? (
                  <b>{t('games.wendao.treasureAdvisor.ready')}</b>
                ) : (
                  <>
                    {source.realmGap > 0 && (
                      <p>
                        {t('games.wendao.treasureAdvisor.realmGap', {
                          n: source.realmGap,
                        })}
                      </p>
                    )}
                    {source.missingPrerequisites > 0 && (
                      <p>
                        {t('games.wendao.treasureAdvisor.prerequisiteGap', {
                          n: source.missingPrerequisites,
                        })}
                      </p>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

const TreasurePavilionAdvisorPanel = React.memo(
  function TreasurePavilionAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const [filter, setFilter] = useState('priority');
    const report = useMemo(
      () => (expanded ? advisor.deriveTreasurePavilionAdvisor(props) : null),
      [expanded, props],
    );
    return (
      <section
        className='wd-treasure-advisor'
        data-testid='treasure-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          className='wd-treasure-advisor-toggle'
          data-testid='treasure-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Gem aria-hidden size={19} />
          <strong id={id + '-title'}>
            {t('games.wendao.treasureAdvisor.title')}
          </strong>
          <ChevronDown aria-hidden size={17} />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div
              className='wd-tpa-report'
              data-testid='treasure-advisor-report'
            >
              <Exchange plan={report.exchange} t={t} />
              <div
                className='wd-tpa-filters'
                role='group'
                aria-label={t('games.wendao.treasureAdvisor.filter')}
              >
                {[
                  ['priority', 'priority'],
                  ['source', 'sourceFilter'],
                  ['set', 'setFilter'],
                ].map(([value, key]) => (
                  <button
                    type='button'
                    key={value}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {t(`games.wendao.treasureAdvisor.${key}`)}
                  </button>
                ))}
              </div>
              {filter === 'set' ? (
                <Resonance report={report} t={t} />
              ) : (
                <Collection report={report} t={t} filter={filter} />
              )}
            </div>
          )}
        </div>
      </section>
    );
  },
  sameAdvisorProps,
);

export default TreasurePavilionAdvisorPanel;
