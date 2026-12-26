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
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getPillText, getRareText, getResourceNames } from './text';
import { deriveSectAlchemyAdvisor, MAX_CRAFT } from './sect_alchemy_advisor';
import './sect_alchemy_advisor.css';

function Bonuses({ report, t }) {
  const { discount, discPct, buildingPct, arrayPct, manualPct, doublePct } =
    report;
  const { base, cap, rank, next, suspended, realm, talent } = discount;
  let advice;
  if (suspended) advice = t('games.wendao.sectAlchemyAdvisor.paused');
  else if (!discPct)
    advice = t('games.wendao.sectAlchemyAdvisor.appoint', { base });
  else if (discPct === cap)
    advice = t('games.wendao.sectAlchemyAdvisor.capped', { score: rank });
  else
    advice = t('games.wendao.sectAlchemyAdvisor.next', {
      next,
      score: next - base,
    });
  return (
    <div className='sc-saa-bonuses'>
      <div>
        <strong>
          {t('games.wendao.sectAlchemyAdvisor.discount', { pct: discPct, cap })}
        </strong>
        {rank !== null && (
          <p>
            {t('games.wendao.sectAlchemyAdvisor.rank', { base, rank })}
            {realm !== null && (
              <>
                {' '}
                ·{' '}
                {t('games.wendao.sectAlchemyAdvisor.points', { realm, talent })}
              </>
            )}
          </p>
        )}
        <p>{advice}</p>
      </div>
      <div>
        <strong>
          {t('games.wendao.sectAlchemyAdvisor.double', { pct: doublePct })}
        </strong>
        <p>
          {t('games.wendao.sectAlchemyAdvisor.sources', {
            building: buildingPct,
            array: arrayPct,
            manual: manualPct,
          })}
        </p>
        <p>{t('games.wendao.sectAlchemyAdvisor.rounding')}</p>
      </div>
    </div>
  );
}

function RecipePlan({ row, name, names, cap, format, t }) {
  const { maxCraft, total, materials, plan } = row;
  const shortages = materials.filter((m) => m.missing > 0);
  return (
    <li data-recipe={row.id}>
      <div className='sc-saa-line'>
        <strong>{name}</strong>
        <b>
          {t('games.wendao.sectAlchemyAdvisor.capacity', {
            max: maxCraft,
            total: format(total),
          })}
        </b>
      </div>
      <p>
        {t('games.wendao.sectAlchemyAdvisor.stock', {
          have: format(row.have),
          gap: row.gap,
        })}
      </p>
      <div className='sc-saa-costs'>
        <div className='sc-saa-line'>
          <span>{t('games.wendao.sectAlchemyAdvisor.unit')}</span>
          {maxCraft > 0 && (
            <span>
              {t('games.wendao.sectAlchemyAdvisor.batch', { n: maxCraft })}
            </span>
          )}
        </div>
        {materials.map((m) => (
          <div key={m.key}>
            <div className='sc-saa-line'>
              <span>
                {names[m.key]} {format(m.cost)}
                {m.saved > 0 && (
                  <b>
                    {' '}
                    {t('games.wendao.sectAlchemyAdvisor.saved', {
                      n: format(m.saved),
                    })}
                  </b>
                )}
              </span>
              {maxCraft > 0 && <span>{format(m.batch)}</span>}
            </div>
            {m.bestUnit < m.cost && (
              <p>
                {t('games.wendao.sectAlchemyAdvisor.best', {
                  n: m.bestSize,
                  price: format(m.bestUnit),
                })}
              </p>
            )}
          </div>
        ))}
      </div>
      {materials.some((m) => m.atCap < m.cost) && (
        <p>
          {t('games.wendao.sectAlchemyAdvisor.atCap', {
            cap,
            items: materials
              .map((m) => names[m.key] + ' ' + format(m.atCap))
              .join(' · '),
          })}
        </p>
      )}
      {maxCraft > 0 && (
        <strong>
          {t('games.wendao.sectAlchemyAdvisor.expected', {
            n: maxCraft,
            expected: format(row.expected),
          })}
        </strong>
      )}
      {plan && (
        <p>
          {t('games.wendao.sectAlchemyAdvisor.split', {
            plan: plan
              .map(([size, times]) => size + ' × ' + format(times))
              .join(' + '),
          })}
        </p>
      )}
      {shortages.length > 0 && (
        <strong className='sc-saa-short'>
          {t('games.wendao.sectAlchemyAdvisor.shortage', {
            n: maxCraft + 1,
            items: shortages
              .map((m) => names[m.key] + ' ' + format(m.missing))
              .join(' · '),
          })}
        </strong>
      )}
    </li>
  );
}

function Report({ report, t, language }) {
  const { unlocked, locked, bottlenecks } = report;
  const pills = getPillText(t);
  const names = { ...getResourceNames(t), ...getRareText(t) };
  const name = (row) =>
    pills[row.key].name + (row.rare ? ' · ' + names[row.rare] : '');
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    .format;
  if (!report.founded)
    return <p>{t('games.wendao.sectAlchemyAdvisor.unfounded')}</p>;
  return (
    <>
      <Bonuses report={report} t={t} />
      {!report.alchemy && <p>{t('还没有建丹房，先在宗门里建造')}</p>}
      {bottlenecks.length > 0 && (
        <strong className='sc-saa-short'>
          {t('games.wendao.sectAlchemyAdvisor.bottleneck', {
            items: bottlenecks.map(({ key }) => names[key]).join(' · '),
            n: bottlenecks[0].count,
          })}
        </strong>
      )}
      {unlocked.length > 0 && (
        <>
          <p>
            {t('games.wendao.sectAlchemyAdvisor.snapshot', { max: MAX_CRAFT })}
          </p>
          <ul className='sc-saa-plans'>
            {unlocked.map((row) => (
              <RecipePlan
                key={row.id}
                row={row}
                name={name(row)}
                cap={report.discount.cap}
                names={names}
                format={format}
                t={t}
              />
            ))}
          </ul>
        </>
      )}
      {locked.length > 0 && (
        <div>
          <strong>{t('games.wendao.sectAlchemyAdvisor.locked')}</strong>
          <ul>
            {locked.map((row) => (
              <li key={row.id} className='sc-saa-line' data-recipe={row.id}>
                <span>{name(row)}</span>
                <span>{t('丹房 {{level}} 级解锁', { level: row.level })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!unlocked.length && !locked.length && (
        <p>{t('games.wendao.sectAlchemyAdvisor.empty')}</p>
      )}
    </>
  );
}

const SectAlchemyAdvisorPanel = React.memo(
  function SectAlchemyAdvisorPanel(view) {
    const { t, i18n } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const report = useMemo(
      () => (expanded ? deriveSectAlchemyAdvisor(view) : null),
      [expanded, view],
    );
    return (
      <section
        className='sc-sect-alchemy-advisor'
        data-testid='sect-alchemy-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='sect-alchemy-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <span aria-hidden='true'>⚗️</span>
          <strong id={id + '-title'}>
            {t('games.wendao.sectAlchemyAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div
              className='sc-saa-body'
              data-testid='sect-alchemy-advisor-report'
            >
              <Report
                report={report}
                t={t}
                language={i18n.resolvedLanguage || i18n.language}
              />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default SectAlchemyAdvisorPanel;
