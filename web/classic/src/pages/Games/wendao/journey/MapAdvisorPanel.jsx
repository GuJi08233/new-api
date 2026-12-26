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

import React, { useId, useState } from 'react';
import { ChevronDown, Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getPotionText, getRelicText } from '../../dungeon/text';
import { getEquipQualityText } from '../cave/text';
import {
  getPillText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from '../../sect/text';
import { getRegionText } from '../duel/text';
import {
  GUIXU_SEA_SIDE,
  getCast,
  getChapterText,
  getKeyText,
  getNodeKindNames,
  getNodeText,
  getSideText,
} from './text';
import { deriveMapAdvisor } from './map_advisor';
import './map_advisor.css';

function Distance({ route, t }) {
  if (route.steps == null) return <>—</>;
  if (!route.steps && !route.realms) return <b>{t('已开放')}</b>;
  return (
    <span>
      {t('games.wendao.mapAdvisor.distance', { n: route.steps })}
      {route.realms > 0 && (
        <> · {t('games.wendao.mapAdvisor.realms', { n: route.realms })}</>
      )}
    </span>
  );
}

function Breakthrough({ goal, texts, t, format }) {
  if (!goal) return <p>{t('games.wendao.mapAdvisor.partial')}</p>;
  const realms = getRealmNames(t);
  const { realm, layer, capped, full, key, held, source, route } = goal;
  return (
    <div className='jn-ma-goal'>
      <h4>
        {t('{{realm}} · 第 {{layer}} 层', { realm: realms[realm], layer })}
        {!capped && <> → {realms[realm + 1]}</>}
      </h4>
      {full ? (
        <p>
          <b>
            {capped
              ? t('games.wendao.mapAdvisor.max')
              : t('games.wendao.mapAdvisor.full')}
          </b>
        </p>
      ) : (
        <p>{t('games.wendao.mapAdvisor.layer', { n: format(goal.gap) })}</p>
      )}
      {goal.remaining !== goal.gap && (
        <p>
          {t('games.wendao.mapAdvisor.remaining', {
            n: format(goal.remaining),
          })}
        </p>
      )}
      {key && (
        <p>
          <strong>
            {getKeyText(t)[key]?.name ?? t('games.wendao.mapAdvisor.key')}{' '}
            {format(held)}/1
          </strong>
          {source && !held && !goal.spent && (
            <>
              {' '}
              ·{' '}
              {t('games.wendao.mapAdvisor.source', {
                name: texts[source]?.name ?? '—',
              })}
            </>
          )}
          {route && (
            <>
              {' '}
              · <Distance route={route} t={t} />
            </>
          )}
          {goal.spent && <> · {t('games.wendao.mapAdvisor.spent')}</>}
        </p>
      )}
      {goal.ready && <b>{t('games.wendao.mapAdvisor.ready')}</b>}
      {!capped && (
        <p className='jn-ma-note'>
          {t('games.wendao.mapAdvisor.pill', { n: format(goal.pills) })}
        </p>
      )}
      {goal.chance && goal.boosted && (
        <p className='jn-ma-note'>
          {t('直接突破 {{base}}% · 服破境丹 {{pill}}%', {
            base: goal.chance,
            pill: goal.boosted,
          })}
        </p>
      )}
    </div>
  );
}

function DropGuide({ report, texts, t, format }) {
  const names = {
    ...getResourceNames(t),
    ...getRareText(t),
    exp: t('games.wendao.mapAdvisor.exp'),
  };
  const potions = getPotionText(t);
  const pills = getPillText(t);
  const relics = getRelicText(t);
  const keys = getKeyText(t);
  const qualities = getEquipQualityText(t);
  const { priority, yields, items, repeats, gear } = report;
  return (
    <div>
      {priority && (
        <h4>
          {t('games.wendao.mapAdvisor.target')} ·{' '}
          {getNodeKindNames(t)[priority.kind]} ·{' '}
          {texts[priority.id]?.name ?? '—'}
        </h4>
      )}
      {priority && !priority.open && (
        <p>
          <Distance route={priority} t={t} />
          {priority.next && (
            <>
              {' '}
              ·{' '}
              {t('games.wendao.mapAdvisor.next', {
                name: texts[priority.next]?.name ?? '—',
              })}
            </>
          )}
        </p>
      )}
      {report.fighting ? (
        <p className='jn-ma-alert'>{t('games.wendao.mapAdvisor.battle')}</p>
      ) : (
        report.away && (
          <p className='jn-ma-alert'>{t('games.wendao.mapAdvisor.away')}</p>
        )
      )}
      {repeats !== null && (
        <p className='jn-ma-note'>
          {t('games.wendao.mapAdvisor.repeats', { n: repeats })}
        </p>
      )}
      {yields.length > 0 && (
        <table>
          <caption>{t('games.wendao.mapAdvisor.best')}</caption>
          <thead>
            <tr>
              <th scope='col'>{t('games.wendao.mapAdvisor.material')}</th>
              <th scope='col'>{t('games.wendao.mapAdvisor.first')}</th>
              <th scope='col'>{t('games.wendao.mapAdvisor.repeat')}</th>
            </tr>
          </thead>
          <tbody>
            {yields.map(({ key, stock, first, repeat }) => (
              <tr key={key}>
                <th scope='row'>
                  {names[key]}
                  {stock !== null && (
                    <small>{t('库存 {{n}}', { n: format(stock) })}</small>
                  )}
                </th>
                {[first, repeat].map((drop, index) => (
                  <td key={index}>
                    {drop ? (
                      <>
                        {texts[drop.id]?.name ?? '—'}
                        <b>+{format(drop.amount)}</b>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {gear && (
        <p className='jn-ma-note'>
          {t('games.wendao.mapAdvisor.gear', {
            elite: gear.elite,
            boss: gear.boss,
          })}
          {gear.fullBag && (
            <strong> · {t('games.wendao.mapAdvisor.fullBag')}</strong>
          )}
        </p>
      )}
      {items.length > 0 && (
        <>
          <h4>{t('games.wendao.mapAdvisor.items')}</h4>
          <ul>
            {items.map(
              (
                { id, option, rewards, potions: ids, relic, key, quality },
                index,
              ) => {
                let reward;
                if (ids)
                  reward = ids.map((p) => potions[p]?.name ?? '—').join(' · ');
                else if (relic) reward = relics[relic]?.name;
                else if (key) reward = keys[key]?.name;
                else if (qualities[quality])
                  reward = t('保底{{quality}}或以上', {
                    quality: qualities[quality],
                  });
                else
                  reward = rewards
                    ?.map(
                      ({ key, amount }) =>
                        `${pills[key]?.name ?? names[key] ?? '—'} ×${format(amount)}`,
                    )
                    .join(' · ');
                return (
                  <li key={id + '-' + index}>
                    {texts[id]?.name ?? '—'}
                    {option && (
                      <> · {texts[id]?.options?.[option]?.label ?? '—'}</>
                    )}
                    {' → '}
                    {reward ?? '—'}
                  </li>
                );
              },
            )}
          </ul>
        </>
      )}
    </div>
  );
}

function MapProgress({ report, texts, t, format }) {
  const chapters = getChapterText(t);
  const sides = getSideText(t);
  const cast = getCast(t);
  const regions = getRegionText(t);
  const { pending, openFirst, milestones, founding } = report;
  const labels = {
    weekly: t('周天试炼'),
    steps: t('问心阶'),
    companion: t('games.wendao.mapAdvisor.companion'),
    travel: t('游历'),
  };
  return (
    <div>
      <h4>{t('games.wendao.mapAdvisor.progress')}</h4>
      <p>
        {pending
          ? t('games.wendao.mapAdvisor.pending', { pending, open: openFirst })
          : report.total === Object.keys(texts).length
            ? t('games.wendao.mapAdvisor.complete')
            : t('games.wendao.mapAdvisor.partial')}
      </p>
      <ul className='jn-ma-chapters'>
        {report.chapters.map(({ chapter, done, total }) => {
          const title =
            chapters[chapter]?.name ??
            t('games.wendao.mapAdvisor.chapter', { n: chapter + 1 });
          return (
            <li key={chapter}>
              <span>{title}</span>
              <progress value={done} max={total} aria-label={title} />
              <span>
                {done}/{total}
              </span>
            </li>
          );
        })}
      </ul>
      {report.sides.length > 0 && (
        <p className='jn-ma-note'>
          {report.sides
            .map(
              ({ side, done, total }) =>
                `${side === GUIXU_SEA_SIDE ? regions.guixu.name : (sides[side]?.name ?? '—')} ${done}/${total}`,
            )
            .join(' · ')}
        </p>
      )}
      <h4>{t('games.wendao.mapAdvisor.unlocks')}</h4>
      <ul className='jn-ma-milestones'>
        {milestones.map((route) => (
          <li key={route.kind}>
            <strong>
              {labels[route.kind]}
              {route.region && <> · {regions[route.region].name}</>}
              {route.side && <> · {cast[route.side].name}</>}
            </strong>
            <span>
              {route.target &&
                route.steps > 0 &&
                texts[route.target]?.name !== regions[route.region]?.name && (
                  <>{texts[route.target]?.name ?? '—'} · </>
                )}
              <Distance route={route} t={t} />
              {route.alternate && (
                <>
                  {' '}
                  ·{' '}
                  {t('games.wendao.mapAdvisor.alternate', {
                    realm: getRealmNames(t)[route.alternate],
                  })}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p>{t('games.wendao.mapAdvisor.team', { n: report.companions })}</p>
      {founding && (
        <p className='jn-ma-note'>
          {t('games.wendao.mapAdvisor.found', {
            realms: founding.realms,
            stone: format(founding.stone),
          })}
        </p>
      )}
    </div>
  );
}

function MapReport({ view, t, language }) {
  const report = deriveMapAdvisor(view);
  if (!report) return <p>{t('games.wendao.mapAdvisor.partial')}</p>;
  const number = new Intl.NumberFormat(language);
  const format = (n) => {
    if (n == null) return '—';
    if (n > 0 && n < 0.001) return '≤' + number.format(0.001);
    return number.format(n);
  };
  const texts = view.texts ?? getNodeText(t);
  return (
    <div className='jn-ma-report' data-testid='map-advisor-report'>
      <Breakthrough goal={report.goal} texts={texts} t={t} format={format} />
      <DropGuide report={report} texts={texts} t={t} format={format} />
      <MapProgress report={report} texts={texts} t={t} format={format} />
    </div>
  );
}

const MapAdvisorPanel = React.memo(function MapAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <section
      className='jn-map-advisor'
      data-testid='map-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        data-testid='map-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <MapIcon size={19} aria-hidden />
        <strong id={`${id}-title`}>{t('games.wendao.mapAdvisor.title')}</strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <MapReport
            view={view}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default MapAdvisorPanel;
