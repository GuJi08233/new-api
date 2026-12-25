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

import React, { useContext, useId, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Gem,
  Hammer,
  Leaf,
  ScrollText,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WendaoClockContext } from '../wendao/context';
import { getRegionText, REGION_IDS } from '../wendao/duel/text';
import { discipleName, getRealmNames, getResourceNames } from './text';
import { deriveOutpostAdvisor } from './outpost_advisor';
import './outpost_advisor.css';

const icons = { stone: Gem, herb: Leaf, ore: Hammer };

function AdvisorReport({ report, t, language }) {
  if (!report.founded) return <p>{t('wendao.outpostAdvisor.unfounded')}</p>;
  if (!report.posts.length) return <p>{t('wendao.outpostAdvisor.noPosts')}</p>;

  const { resources, posts, recommendations, available } = report;
  const regions = getRegionText(t);
  const regionName = (id) => regions[REGION_IDS[id]].name;
  const realms = getRealmNames(t);
  const names = getResourceNames(t);
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    .format;
  const signed = (value) => {
    const amount = Number.isFinite(value) ? value : 0;
    return `${amount < 0 ? '−' : '+'}${format(Math.abs(amount))}`;
  };
  const label = (d) => {
    const name =
      Array.isArray(d.name) &&
      d.name.length === 3 &&
      d.name.every(Number.isSafeInteger)
        ? discipleName(d.name, language).trim()
        : '';
    return [
      name || `#${d.id}`,
      realms[d.realm],
      d.trait === 'clever' && t('机敏'),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <>
      <strong>
        {t('wendao.outpostAdvisor.summary', {
          built: posts.length,
          slots: report.vacancies,
          available,
        })}
      </strong>
      <div className='sc-oa-harvest'>
        {resources.map(({ key, stock, percent, full, nearFull }) => {
          const Icon = icons[key];
          return (
            <div key={key} className='sc-oa-resource'>
              <span className='sc-oa-row'>
                <Icon size={15} aria-hidden />
                {names[key]}
              </span>
              <b>
                {t('wendao.outpostAdvisor.rate', {
                  n: format(report.total[key]),
                })}
              </b>
              <span>
                {t('wendao.outpostAdvisor.stock', { n: format(stock) })}
              </span>
              <span>
                {t('wendao.outpostAdvisor.pending', {
                  n: format(report.pending[key]),
                })}
              </span>
              {full && (
                <strong className='sc-oa-alert'>
                  {t('wendao.outpostAdvisor.full')}
                </strong>
              )}
              {nearFull && (
                <strong className='sc-oa-alert'>
                  {t('wendao.outpostAdvisor.nearFull', {
                    pct: Math.floor(percent),
                  })}
                </strong>
              )}
            </div>
          );
        })}
      </div>
      {resources.map(
        ({ key, full, nearFull, regions: affected, hoursToFull }) =>
          (full || nearFull) && affected.length > 0 ? (
            <p key={key} className='sc-oa-alert'>
              {t('wendao.outpostAdvisor.affected', {
                resource: names[key],
                regions: affected.map(regionName).join(' · '),
              })}
              {hoursToFull > 0 && hoursToFull <= 12 && (
                <>
                  {' '}
                  ·{' '}
                  {t('wendao.outpostAdvisor.eta', {
                    minutes: Math.ceil(hoursToFull * 60),
                  })}
                </>
              )}
            </p>
          ) : null,
      )}
      <p>{t('wendao.outpostAdvisor.settlement')}</p>
      <strong>{t('wendao.outpostAdvisor.advice')}</strong>
      {report.vacancies > 0 && (
        <div className='sc-oa-row'>
          {posts
            .filter((post) => post.vacancies)
            .map((post) => (
              <span key={post.region} className='sc-oa-vacancy'>
                {t('wendao.outpostAdvisor.vacancy', {
                  region: regionName(post.region),
                  n: post.vacancies,
                })}
              </span>
            ))}
        </div>
      )}
      {recommendations.length ? (
        <>
          <ol className='sc-oa-moves'>
            {recommendations.map(
              ({ region, disciple, resident, gain, delta }) => (
                <li key={disciple.id}>
                  <div className='sc-oa-row'>
                    <strong>{regionName(region)}</strong>
                    <b>
                      {t('wendao.outpostAdvisor.gain', { n: format(gain) })}
                    </b>
                  </div>
                  <span>
                    {resident
                      ? t('wendao.outpostAdvisor.replace', {
                          current: label(resident),
                          next: label(disciple),
                        })
                      : t('wendao.outpostAdvisor.fill', {
                          next: label(disciple),
                        })}
                  </span>
                  <p>
                    {t('wendao.outpostAdvisor.delta', {
                      stone: signed(delta.stone),
                      herb: signed(delta.herb),
                      ore: signed(delta.ore),
                    })}
                  </p>
                  {['array', 'field', 'mine'].includes(disciple.job) && (
                    <p className='sc-oa-alert'>
                      {t('wendao.outpostAdvisor.worker')}
                    </p>
                  )}
                  {Boolean(disciple.officer_post) && (
                    <p className='sc-oa-alert'>
                      {t('wendao.outpostAdvisor.officer')}
                    </p>
                  )}
                </li>
              ),
            )}
          </ol>
          <p>{t('wendao.outpostAdvisor.scoring')}</p>
        </>
      ) : (
        <p>
          {resources.every((r) => r.full)
            ? t('wendao.outpostAdvisor.capped')
            : available
              ? t('wendao.outpostAdvisor.optimal')
              : t('wendao.outpostAdvisor.noCandidates')}
        </p>
      )}
      <p>{t('wendao.outpostAdvisor.rules')}</p>
    </>
  );
}

// Sample the clock on open only. The sect snapshot is refreshed separately.
const OutpostAdvisorPanel = React.memo(function OutpostAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const clock = useContext(WendaoClockContext);
  const [openedAt, setOpenedAt] = useState(null);
  const expanded = openedAt !== null;
  const id = useId();
  const report = useMemo(
    () => (openedAt === null ? null : deriveOutpostAdvisor(view, openedAt)),
    [view, openedAt],
  );
  return (
    <section
      className='sc-outpost-advisor'
      data-testid='outpost-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        data-testid='outpost-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() =>
          setOpenedAt(
            expanded ? null : (clock?.getSnapshot?.() ?? view.snapshotAt ?? 0),
          )
        }
      >
        <ScrollText size={17} aria-hidden />
        <strong id={`${id}-title`}>{t('wendao.outpostAdvisor.title')}</strong>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      {report && (
        <div id={id} className='sc-oa-body'>
          <AdvisorReport
            report={report}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        </div>
      )}
    </section>
  );
});

export default OutpostAdvisorPanel;
