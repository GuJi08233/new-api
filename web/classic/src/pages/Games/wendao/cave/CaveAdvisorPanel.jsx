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

import React, { useCallback, useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames, getResourceNames } from '../../sect/text';
import { getCaveThemeMeta, getRoomText } from './text';
import { deriveCaveAdvisor } from './cave_advisor';
import './cave_advisor.css';

function amountText(amounts, names) {
  return Object.entries(amounts)
    .map(([key, n]) => names[key] + ' ×' + n)
    .join(' · ');
}

function benefitText(t, benefit) {
  return [
    benefit.quiet && t('闭关 +{{n}}%', { n: benefit.quiet }),
    benefit.hp && t('最大生命 +{{n}}', { n: benefit.hp }),
    benefit.forge && t('wendao.caveAdvisor.forging'),
    benefit.enchant && t('灵纹附魔'),
    benefit.refine && t('法宝最多祭炼到 +{{n}}', { n: benefit.refine }),
    benefit.slots && t('wendao.caveAdvisor.furnaces', { n: benefit.slots }),
    benefit.recipes && t('wendao.caveAdvisor.recipes', { n: benefit.recipes }),
    benefit.quality && t('wendao.caveAdvisor.quality', { n: benefit.quality }),
    benefit.pens && t('wendao.caveAdvisor.pens', { n: benefit.pens }),
    benefit.beastCap &&
      t('wendao.caveAdvisor.beastCap', { n: benefit.beastCap }),
  ]
    .filter(Boolean)
    .join(' · ');
}

function statusLabel(t, status, room, inBattle) {
  switch (status) {
    case 'ready':
      if (inBattle) return t('wendao.caveAdvisor.afterBattle');
      return room
        ? t('wendao.caveAdvisor.ready')
        : t('wendao.caveAdvisor.available');
    case 'short':
      return room
        ? t('wendao.caveAdvisor.short')
        : t('wendao.caveAdvisor.needStock');
    case 'realm':
      return t('wendao.caveAdvisor.realm');
    case 'maxed':
      return t('已满级');
    case 'owned':
      return t('wendao.caveAdvisor.owned');
    case 'unconfirmed':
      return t('wendao.caveAdvisor.unconfirmed');
    default:
      return t('wendao.caveAdvisor.unknown');
  }
}

function PlanRow({ t, item, title, names, first, inBattle }) {
  const { status, price, benefit, minRealm } = item;
  const room = item.level != null;
  const benefits = benefit && benefitText(t, benefit);
  return (
    <li
      className={first ? 'is-priority' : ''}
      data-testid={`cave-advisor-${room ? 'room' : 'theme'}-${item.key}`}
    >
      <div className='wd-ca-line'>
        <strong>
          {first && (
            <span className='wd-ca-mark'>{t('wendao.caveAdvisor.first')}</span>
          )}
          {title}
          {room && ' · ' + item.level}
          {item.next && ' → ' + item.next}
        </strong>
        <span className={`wd-ca-state is-${status}`}>
          {statusLabel(t, status, room, inBattle)}
        </span>
      </div>
      {benefits && <p>{benefits}</p>}
      {status === 'realm' && (
        <p>{t('需{{realm}}', { realm: names.realms[minRealm] })}</p>
      )}
      {price && (
        <p>
          {t('wendao.caveAdvisor.cost', {
            items: amountText(price.required, names.resources),
          })}
          {!price.affordable && (
            <strong className='wd-ca-missing'>
              {' · '}
              {t('wendao.caveAdvisor.missing', {
                items: amountText(price.missing, names.resources),
              })}
            </strong>
          )}
        </p>
      )}
    </li>
  );
}

function CaveReport({ report, t }) {
  if (report.empty)
    return <p className='wd-ca-empty'>{t('wendao.caveAdvisor.empty')}</p>;
  const { rooms, nextRoom, themes, nextTheme, basin, daily, breakthrough } =
    report;
  const names = { realms: getRealmNames(t), resources: getResourceNames(t) };
  const roomNames = getRoomText(t);
  const scenery = getCaveThemeMeta(t);
  const tasks = [
    basin.full
      ? t('wendao.caveAdvisor.full')
      : basin.collect && t('wendao.caveAdvisor.collect'),
    daily.incense && t('wendao.caveAdvisor.incense'),
    daily.dew && t('wendao.caveAdvisor.dew'),
    daily.charges && t('wendao.caveAdvisor.shakes', { n: daily.charges }),
    daily.fortune && t('wendao.caveAdvisor.fortune', { n: daily.fortune }),
  ].filter(Boolean);
  const showDelta = report.canGainBonus && !basin.remaining;
  return (
    <div className='wd-ca-body'>
      <div className='wd-ca-overview'>
        <strong>
          {t('wendao.caveAdvisor.summary', {
            total: report.total,
            cap: report.cap,
            maxed: report.maxed,
            rooms: report.roomCount,
          })}
        </strong>
        {breakthrough && (
          <p>
            {t('wendao.caveAdvisor.breakthrough', {
              realm: names.realms[breakthrough.realm],
              cap: breakthrough.cap,
            })}
            {breakthrough.bottleneck &&
              breakthrough.hasKey === false &&
              ' ' + t('wendao.caveAdvisor.key')}
            {breakthrough.bottleneck &&
              breakthrough.hasKey &&
              !report.inBattle &&
              ' ' + t('wendao.caveAdvisor.breakReady')}
          </p>
        )}
        {report.inBattle && <p>{t('wendao.caveAdvisor.battle')}</p>}
        {tasks.length > 0 && (
          <div className='wd-ca-tasks' data-testid='cave-advisor-tasks'>
            <strong>{t('wendao.caveAdvisor.tasks')}</strong>
            {tasks.map((task) => (
              <span key={task}>{task}</span>
            ))}
          </div>
        )}
      </div>
      <div className='wd-ca-columns'>
        <section>
          <h4>{t('wendao.caveAdvisor.rooms')}</h4>
          <p>{t('wendao.caveAdvisor.ranking')}</p>
          {nextRoom && basin.remaining <= 1 && (
            <p className='wd-ca-gain'>
              {t('wendao.caveAdvisor.roomGain', {
                items: basin.yields
                  .filter((row) => row.roomHourly > 0)
                  .map(
                    (row) => names.resources[row.key] + ' +' + row.roomHourly,
                  )
                  .join(' · '),
              })}
            </p>
          )}
          <ol className='wd-ca-list'>
            {rooms.map((item) => (
              <PlanRow
                key={item.key}
                t={t}
                item={item}
                title={roomNames[item.key].name}
                names={names}
                first={item === nextRoom}
                inBattle={report.inBattle}
              />
            ))}
          </ol>
          {!rooms.length && <p>{t('wendao.caveAdvisor.empty')}</p>}
        </section>
        <section>
          <h4>{t('灵脉聚宝盆')}</h4>
          <p>
            {t('wendao.caveAdvisor.bonus', {
              have: report.ownedCount,
              total: themes.length,
              pct: report.bonus,
              max: report.maxBonus,
              step: report.perTheme,
              hours: basin.capHours,
            })}
          </p>
          {basin.resonance > 0 && (
            <p>{t('wendao.caveAdvisor.resonance', { pct: basin.resonance })}</p>
          )}
          {basin.remaining ? (
            <p className='wd-ca-gain'>
              {t('wendao.caveAdvisor.locked', {
                need: basin.unlock,
                n: basin.remaining,
              })}
            </p>
          ) : (
            <table className='wd-ca-yield' data-testid='cave-advisor-yields'>
              <caption>
                {showDelta
                  ? t('wendao.caveAdvisor.delta', {
                      name: nextTheme
                        ? scenery[nextTheme.key].name
                        : t('wendao.caveAdvisor.another'),
                    })
                  : t('wendao.caveAdvisor.current')}
              </caption>
              <thead>
                <tr>
                  <th scope='col'>{t('wendao.caveAdvisor.resource')}</th>
                  <th scope='col'>{t('每小时')}</th>
                  <th scope='col'>{t('wendao.caveAdvisor.daily')}</th>
                </tr>
              </thead>
              <tbody>
                {basin.yields.map((row) => (
                  <tr key={row.key}>
                    <th scope='row'>{names.resources[row.key]}</th>
                    <td>
                      {row.hourly}
                      {showDelta && <span> (+{row.themeHourly})</span>}
                    </td>
                    <td>
                      {row.daily}
                      {showDelta && <span> (+{row.themeDaily})</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h4>{t('洞天画境')}</h4>
          <ul className='wd-ca-list'>
            {themes.map((item) => (
              <PlanRow
                key={item.key}
                t={t}
                item={item}
                title={scenery[item.key].name}
                names={names}
                first={item === nextTheme}
                inBattle={report.inBattle}
              />
            ))}
          </ul>
        </section>
      </div>
      <p>{t('wendao.caveAdvisor.snapshot')}</p>
    </div>
  );
}

const CaveAdvisorPanel = React.memo(function CaveAdvisorPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const toggle = useCallback(() => setExpanded((open) => !open), []);
  const report = useMemo(
    () => (expanded ? deriveCaveAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='wd-ca-panel'
      data-testid='cave-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='cave-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={toggle}
      >
        <span aria-hidden>🌿</span>
        <strong id={id + '-title'}>{t('wendao.caveAdvisor.title')}</strong>
        {expanded ? (
          <ChevronUp size={18} aria-hidden />
        ) : (
          <ChevronDown size={18} aria-hidden />
        )}
      </button>
      <div hidden={!expanded} id={id}>
        {report && <CaveReport report={report} t={t} />}
      </div>
    </section>
  );
});

export default CaveAdvisorPanel;
