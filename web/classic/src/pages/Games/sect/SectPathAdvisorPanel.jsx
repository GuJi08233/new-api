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
import { ChevronDown, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText } from '../dungeon/text';
import {
  REGION_IDS,
  getDuelKindNames,
  getRegionText,
  getTierNames,
} from '../wendao/duel/text';
import { getPathText, getRealmNames, getResourceNames } from './text';
import { deriveSectPathAdvisor } from './sect_path_advisor';
import './sect_path_advisor.css';

function payoutText(payout, labels) {
  if (!payout) return labels.unknown;
  return ['merit', 'stone', 'herb', 'ore', 'rep']
    .filter((key) => payout[key] > 0)
    .map((key) => labels.resources[key] + ' +' + payout[key])
    .join(' · ');
}

function Board({ board, labels, t }) {
  const { kind, rows, complete, partial, ready, total, limit } = board;
  const { realms, kinds, regions, tiers } = labels;
  return (
    <div className='sc-pa-board' data-testid={'sect-path-advisor-' + kind}>
      <h5>{kinds[kind]}</h5>
      {partial && <p>{labels.unknown}</p>}
      {!rows.length && !partial && (
        <p>{t('games.wendao.sectPathAdvisor.empty')}</p>
      )}
      {complete && <p>{t('games.wendao.sectPathAdvisor.complete')}</p>}
      {total && (
        <p className='sc-pa-total'>
          {t('games.wendao.sectPathAdvisor.total', {
            n: ready,
            reward: payoutText(total, labels),
          })}
        </p>
      )}
      {!!rows.length && (
        <ol>
          {rows.map(({ id, region, status, tier, tries, payout }) => (
            <li key={id} data-status={status}>
              <div className='sc-pa-line'>
                <strong>
                  #{id.slice(1)} · {regions[REGION_IDS[region]].name} ·{' '}
                  {tiers[tier - 1]}
                </strong>
                <span>
                  {status === 'locked'
                    ? REGION_IDS[region] === 'guixu'
                      ? t('games.wendao.sectPathAdvisor.reef', {
                          realm: realms[region],
                          reef: t('退潮礁滩'),
                        })
                      : t('games.wendao.sectPathAdvisor.realm', {
                          realm: realms[region],
                        })
                    : labels[status]}
                </span>
              </div>
              {status !== 'done' && (
                <p>
                  {t('games.wendao.sectPathAdvisor.tries', {
                    n: tries ?? '—',
                    max: limit ?? '—',
                  })}
                  {' · '}
                  {payoutText(payout, labels)}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function LoosePath({ loose, labels, activeKind, t }) {
  const { found, trials, limit, cooldown, until } = loose;
  const classes = getClassText(t);
  return (
    <>
      <div className='sc-pa-summary'>
        <strong>{t('开宗立派')}</strong>
        {found ? (
          <>
            <p>
              {t('games.wendao.sectPathAdvisor.found', {
                realm: labels.realms[found.need],
                cost: found.cost,
                gap: found.gap,
              })}
            </p>
            {found.ready && (
              <strong>{t('games.wendao.sectPathAdvisor.canFound')}</strong>
            )}
            {activeKind === 'trial' && (
              <p>{t('games.wendao.sectPathAdvisor.trialBlock')}</p>
            )}
          </>
        ) : (
          <p>{labels.unknown}</p>
        )}
      </div>
      <div>
        <h5>{labels.kinds.trial}</h5>
        <p>{t('games.wendao.sectPathAdvisor.trial')}</p>
        {cooldown && (
          <p className='sc-pa-alert'>
            {t('games.wendao.sectPathAdvisor.cooldown', {
              time: new Date(until * 1000)
                .toISOString()
                .slice(0, 19)
                .replace('T', ' '),
            })}
          </p>
        )}
        {!trials.length && <p>{labels.unknown}</p>}
        <ul>
          {trials.map(({ id, style, remaining, status }) => (
            <li key={id} data-status={status}>
              <div className='sc-pa-line'>
                <strong>
                  {labels.path.sects[id].name}
                  {style !== null &&
                    ' · ' + (style ? classes[style].name : labels.path.alchemy)}
                </strong>
                <span>{labels[status]}</span>
              </div>
              <p>
                {t('games.wendao.sectPathAdvisor.tries', {
                  n: remaining ?? '—',
                  max: limit ?? '—',
                })}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function DisciplePath({ disciple, labels, t }) {
  if (!disciple) return <p>{labels.unknown}</p>;
  const { sectId, rank, stipendReady, stipend, promotion } = disciple;
  const { ranks, sects } = labels.path;
  return (
    <div className='sc-pa-summary'>
      <strong>
        {sects[sectId].name} · {ranks[rank]}
      </strong>
      <p>
        {t('今日俸禄')} ·{' '}
        {stipendReady === null
          ? labels.unknown
          : stipendReady
            ? t('games.wendao.sectPathAdvisor.claim')
            : t('今天已领')}
        {stipendReady && ' · ' + payoutText(stipend, labels)}
      </p>
      {promotion?.gap === 0 && promotion.realmReady ? (
        <p>
          {t('games.wendao.sectPathAdvisor.promotionPending', {
            rank: ranks[promotion.next],
          })}
        </p>
      ) : (
        promotion && (
          <p>
            {t('games.wendao.sectPathAdvisor.promotion', {
              rank: ranks[promotion.next],
              n: promotion.gap,
            })}
            {' · '}
            {promotion.realmReady
              ? t('games.wendao.sectPathAdvisor.realmMet')
              : t('games.wendao.sectPathAdvisor.realm', {
                  realm: labels.realms[promotion.need],
                })}
          </p>
        )
      )}
      {promotion?.defer && (
        <strong>
          {t('games.wendao.sectPathAdvisor.defer', {
            reward: payoutText(promotion.defer, labels),
          })}
        </strong>
      )}
    </div>
  );
}

function Report({ report, t }) {
  const {
    day,
    realm,
    blockers,
    activeKind,
    claims,
    loose,
    disciple,
    tasks,
    bounties,
    spar,
    challenge,
  } = report;
  const labels = {
    kinds: getDuelKindNames(t),
    realms: getRealmNames(t),
    path: getPathText(t),
    regions: getRegionText(t),
    tiers: getTierNames(t),
    resources: { ...getResourceNames(t), merit: t('贡献') },
    unknown: t('games.wendao.sectPathAdvisor.unknown'),
    ready: t('games.wendao.sectPathAdvisor.ready'),
    active: t('进行中'),
    done: t('games.wendao.sectPathAdvisor.done'),
    blocked: t('games.wendao.sectPathAdvisor.blocked'),
    spent: t('games.wendao.sectPathAdvisor.spent'),
  };
  const reasons = {
    active: t('games.wendao.sectPathAdvisor.active', {
      kind: labels.kinds[activeKind] ?? t('斗法'),
    }),
    battle: t('games.wendao.sectPathAdvisor.battle'),
    travel: t('games.wendao.sectPathAdvisor.travel'),
    meditation: t('games.wendao.sectPathAdvisor.meditation'),
    stale: t('games.wendao.sectPathAdvisor.stale'),
  };
  return (
    <div className='sc-pa-report' data-testid='sect-path-advisor-report'>
      <div className='sc-pa-line'>
        <strong>
          {loose ? t('散修') : t('弟子')} · {labels.realms[realm] ?? '—'}
        </strong>
        <span>{day ?? labels.unknown}</span>
      </div>
      {blockers.map((reason) => (
        <p key={reason} className='sc-pa-alert'>
          {reasons[reason]}
        </p>
      ))}
      {activeKind === 'task' && (
        <p>{t('games.wendao.sectPathAdvisor.taskBlock')}</p>
      )}
      {claims && (
        <p className='sc-pa-total'>
          {claims.chest
            ? t('games.wendao.sectPathAdvisor.chest')
            : t('games.wendao.sectPathAdvisor.daily', { n: claims.count })}
          {claims.merit > 0 && ' · ' + t('贡献 +{{n}}', { n: claims.merit })}
        </p>
      )}
      {loose ? (
        <LoosePath
          loose={loose}
          labels={labels}
          activeKind={activeKind}
          t={t}
        />
      ) : (
        <DisciplePath disciple={disciple} labels={labels} t={t} />
      )}
      {report.mods && (
        <p>{t('games.wendao.sectPathAdvisor.mods', report.mods)}</p>
      )}
      {tasks && <Board board={tasks} labels={labels} t={t} />}
      <Board board={bounties} labels={labels} t={t} />
      <div className='sc-pa-summary'>
        <strong>
          {t('风云榜')} · {labels.kinds.spar}
        </strong>
        {spar ? (
          <>
            <p>
              {spar.blocked ? labels.blocked : labels.ready}
              {' · '}
              {t('games.wendao.sectPathAdvisor.spar', {
                n: spar.remaining,
                max: spar.limit,
              })}
            </p>
            <p>
              {spar.remaining
                ? t('games.wendao.sectPathAdvisor.sparReward', {
                    base: spar.base,
                    step: spar.perRealm,
                    rep: spar.rep,
                    essence: spar.essence,
                  })
                : t('games.wendao.sectPathAdvisor.friendly')}
            </p>
          </>
        ) : (
          <p>{labels.unknown}</p>
        )}
      </div>
      {challenge && (
        <p>
          {t('wendao.sparBounty.title')} · {challenge.day} UTC ·{' '}
          {challenge.claimed
            ? labels.done
            : challenge.blocked
              ? labels.blocked
              : labels.ready}
        </p>
      )}
      <p className='sc-pa-note'>{t('games.wendao.sectPathAdvisor.readOnly')}</p>
    </div>
  );
}

const SectPathAdvisorPanel = React.memo(function SectPathAdvisorPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveSectPathAdvisor(view) : null),
    [expanded, view],
  );
  if (view.identity !== 'loose' && view.identity !== 'disciple') return null;
  return (
    <section
      className='sc-path-advisor'
      aria-labelledby={id + '-title'}
      data-testid='sect-path-advisor-panel'
    >
      <button
        type='button'
        aria-controls={id}
        aria-expanded={expanded}
        data-testid='sect-path-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Swords size={16} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectPathAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export default SectPathAdvisorPanel;
