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
import { ChevronDown, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSkillNames, getWeaponNames } from '../wendao/doufa/text';
import {
  REGION_IDS,
  getDuelKindNames,
  getRegionText,
  getTierNames,
} from '../wendao/duel/text';
import {
  getDailyTaskText,
  getPathText,
  getPillText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from './text';
import { deriveSectDailyAdvisor } from './sect_daily_advisor';
import './sect_daily_advisor.css';

function rewardText(reward, labels) {
  if (!reward) return labels.unknown;
  return (
    Object.keys(labels.resources)
      .filter((key) => reward[key] > 0)
      .map((key) => labels.resources[key] + ' +' + reward[key])
      .join(' · ') || '0'
  );
}

function actionName(row, labels) {
  const { t, tasks, kinds } = labels;
  switch (row.kind) {
    case 'claim':
      return t('games.wendao.sectDailyAdvisor.claims', { n: row.claims });
    case 'work':
      return tasks[row.key](row.left);
    case 'chest':
      return t('开宝箱');
    case 'stipend':
      return t('今日俸禄');
    case 'activity':
      return t('wendao.activityChests.title') + ' · ' + row.threshold;
    default:
      return [
        kinds[row.kind] + ' #' + row.id.slice(1),
        labels.regions[REGION_IDS[row.region]].name,
        labels.tiers[row.tier - 1],
      ].join(' · ');
  }
}

function Goal({ goal, labels }) {
  const { t, path } = labels;
  const { route, gap, next, type, key } = goal;
  const actions = route?.actions.map((row) => actionName(row, labels)) ?? [];
  if (route?.claim)
    actions.push(t('games.wendao.sectDailyAdvisor.claims', { n: route.claim }));
  if (route?.donate) {
    const gift = Object.entries(route.gift)
      .map(([resource, amount]) => labels.resources[resource] + ' × ' + amount)
      .join(' · ');
    actions.push(
      t('games.wendao.sectDailyAdvisor.gift', { gift, n: route.donate }),
    );
  }
  return (
    <div className='sc-da-goal'>
      <strong>
        {next
          ? t('games.wendao.sectDailyAdvisor.rankGap', {
              rank: path.ranks[next],
              n: gap,
            })
          : t('games.wendao.sectDailyAdvisor.exchangeGap', {
              name: labels.goods[type][key]?.name ?? labels.goods[type][key],
              n: gap,
            })}
      </strong>
      {goal.realmReady && gap === 0 && (
        <p>
          {t('games.wendao.sectPathAdvisor.promotionPending', {
            rank: path.ranks[next],
          })}
        </p>
      )}
      {goal.realmReady === false && (
        <p>
          {t('games.wendao.sectPathAdvisor.realm', {
            realm: getRealmNames(t)[goal.need],
          })}
        </p>
      )}
      {actions.length > 0 && <p>{actions.join(' → ')}</p>}
      {route?.short > 0 && (
        <p>{t('games.wendao.sectDailyAdvisor.short', { n: route.short })}</p>
      )}
    </div>
  );
}

function Donation({ quote, labels }) {
  const { t, resources, unknown } = labels;
  if (!quote) return <p>{unknown}</p>;
  return (
    <>
      <p className='sc-da-summary'>
        {t('games.wendao.sectDailyAdvisor.stockCap', { n: quote.merit })}
      </p>
      <ul>
        {quote.rows.map(({ key, amount, rate, spent, merit, remainder }) => (
          <li key={key}>
            <strong>
              {resources[key]} × {amount}
            </strong>
            <p>
              {t('games.wendao.sectDailyAdvisor.lots', { rate, spent, merit })}
            </p>
            <p>
              {remainder
                ? t('games.wendao.sectDailyAdvisor.tail', {
                    n: remainder,
                    gap: rate - remainder,
                  })
                : t('games.wendao.sectDailyAdvisor.exact')}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

function Rewards({ report, labels }) {
  const { t, kinds, unknown } = labels;
  const { rows, chest, mirror, trials, challenge, goals } = report;
  return (
    <>
      <div className='sc-da-summary'>
        <strong>{t('games.wendao.sectDailyAdvisor.ready')}</strong>
        <p>{rewardText(report.claimable, labels)}</p>
        <strong>{t('games.wendao.sectDailyAdvisor.projected')}</strong>
        <p>{rewardText(report.remaining, labels)}</p>
      </div>
      {report.partial && <p className='sc-da-note'>{unknown}</p>}
      {!report.disciple && (
        <p>{t('games.wendao.sectDailyAdvisor.nonMember')}</p>
      )}
      {goals.length > 0 && (
        <div>
          <h5>{t('games.wendao.sectDailyAdvisor.route')}</h5>
          {goals.map((goal) => (
            <Goal key={goal.id ?? goal.next} goal={goal} labels={labels} />
          ))}
        </div>
      )}
      <div className='sc-da-log'>
        <strong>
          {t('每日功课')} · {t('已领')} {report.done}/{report.total}
          {chest.opened && ' · ' + t('games.wendao.sectDailyAdvisor.complete')}
        </strong>
        <p>
          {chest.days === null
            ? unknown
            : t('games.wendao.sectDailyAdvisor.milestone', {
                streak: chest.streak,
                days: chest.days,
              })}
        </p>
        {chest.bonus && <p>{t('今天开宝箱另得一颗洗髓丹')}</p>}
        {report.activityLeft !== null && (
          <p>
            {t('games.wendao.sectDailyAdvisor.activity', {
              n: report.activityLeft,
            })}
          </p>
        )}
        {report.boards.map(({ kind, done, total, ready }) => (
          <p key={kind}>
            {t('games.wendao.sectDailyAdvisor.board', {
              name: kinds[kind],
              done,
              total,
              ready,
            })}
          </p>
        ))}
        {report.blocked && <p>{t('games.wendao.sectPathAdvisor.blocked')}</p>}
      </div>
      {rows.length > 0 && (
        <div>
          <h5>{t('games.wendao.sectDailyAdvisor.priority')}</h5>
          <ol>
            {rows.map((row, i) => (
              <li
                key={
                  row.kind + '-' + (row.id ?? row.key ?? row.threshold ?? '')
                }
              >
                <strong>
                  {i + 1}. {actionName(row, labels)}
                </strong>
                {row.ready && (
                  <span> · {t('games.wendao.sectPathAdvisor.claim')}</span>
                )}
                <p>{rewardText(row.reward, labels)}</p>
                {row.defer && (
                  <p>
                    {t('games.wendao.sectPathAdvisor.defer', {
                      reward: rewardText(row.defer, labels),
                    })}
                  </p>
                )}
                {row.linked && (
                  <p>
                    {t('games.wendao.sectDailyAdvisor.linked', {
                      reward: rewardText(row.payout, labels),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className='sc-da-log'>
        <h5>{t('games.wendao.sectDailyAdvisor.sparNote')}</h5>
        <p>
          {kinds.spar} ·{' '}
          {mirror
            ? t('games.wendao.sectPathAdvisor.spar', {
                n: mirror.remaining,
                max: mirror.limit,
              })
            : unknown}
        </p>
        {mirror?.remaining > 0 && (
          <p>
            {t('games.wendao.sectDailyAdvisor.mirror', {
              reward: rewardText(mirror.minimum, labels),
              step: mirror.step,
            })}
          </p>
        )}
        {trials.length > 0 && (
          <p>
            {kinds.trial} ·{' '}
            {trials
              .map(({ id, left }) => labels.path.sects[id].name + ' × ' + left)
              .join(' · ')}
          </p>
        )}
        {report.rejoinAt && (
          <p>
            {t('games.wendao.sectPathAdvisor.cooldown', {
              time: new Date(report.rejoinAt * 1000)
                .toISOString()
                .slice(0, 19)
                .replace('T', ' '),
            })}
          </p>
        )}
      </div>
      <div className='sc-da-log'>
        <h5>{t('wendao.sparBounty.title')} · UTC</h5>
        {!challenge ? (
          <p>{unknown}</p>
        ) : challenge.claimed ? (
          <p>{t('已领取')}</p>
        ) : (
          <>
            {challenge.blocked && (
              <p>{t('games.wendao.sectPathAdvisor.battle')}</p>
            )}
            {challenge.outcomes.map((reward, i) => (
              <p key={i}>
                {t('games.wendao.sectDailyAdvisor.outcome', {
                  wins: ['0–1', '2', '3'][i],
                  reward: rewardText(reward, labels),
                })}
              </p>
            ))}
          </>
        )}
      </div>
      <p className='sc-da-note'>{t('games.wendao.sectDailyAdvisor.note')}</p>
    </>
  );
}

function Report({ report, t }) {
  const [showStock, setShowStock] = useState(false);
  const unknown = t('games.wendao.sectDailyAdvisor.unknown');
  if (!report || report.stale) {
    return (
      <div className='sc-da-report' data-testid='sect-daily-advisor-report'>
        {unknown}
      </div>
    );
  }
  const pills = getPillText(t);
  const labels = {
    t,
    unknown,
    kinds: getDuelKindNames(t),
    regions: getRegionText(t),
    tiers: getTierNames(t),
    tasks: getDailyTaskText(t),
    path: getPathText(t),
    goods: {
      pill: pills,
      rare: getRareText(t),
      arm: getWeaponNames(t),
      skill: getSkillNames(t),
    },
    resources: {
      merit: t('贡献'),
      ...getResourceNames(t),
      exp: t('games.wendao.mapAdvisor.exp'),
      qi: pills.qi.name,
      rare: t('灵药'),
      marrow: pills.marrow.name,
    },
  };
  const stock = showStock && report.disciple;
  return (
    <div className='sc-da-report' data-testid='sect-daily-advisor-report'>
      {report.disciple && (
        <div className='sc-da-switch'>
          <button
            type='button'
            aria-pressed={!stock}
            onClick={() => setShowStock(false)}
          >
            {t('games.wendao.sectDailyAdvisor.remaining')}
          </button>
          <button
            type='button'
            aria-pressed={stock}
            data-testid='sect-daily-advisor-stock'
            onClick={() => setShowStock(true)}
          >
            {t('games.wendao.sectDailyAdvisor.donation')}
          </button>
        </div>
      )}
      {stock ? (
        <Donation quote={report.donation} labels={labels} />
      ) : (
        <Rewards report={report} labels={labels} />
      )}
    </div>
  );
}

const SectDailyAdvisorPanel = React.memo(function SectDailyAdvisorPanel(view) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveSectDailyAdvisor(view) : null),
    [expanded, view],
  );
  if (!view.daily?.tasks?.length) return null;
  return (
    <section
      className='sc-daily-advisor'
      aria-labelledby={id + '-title'}
      data-testid='sect-daily-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='sect-daily-advisor-toggle'
        onClick={() => setExpanded((value) => !value)}
      >
        <ScrollText size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectDailyAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export default SectDailyAdvisorPanel;
