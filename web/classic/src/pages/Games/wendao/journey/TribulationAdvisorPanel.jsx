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
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveTribulationAdvisor } from './tribulation_advisor';
import './tribulation_advisor.css';

function WardOptions({ stock, t }) {
  if (!stock) return <p>{t('games.wendao.tribulationAdvisor.incomplete')}</p>;
  return (
    <div className='wd-trib-ward'>
      <p>{t('wendao.tribulation.ward', { bonus: stock.bonus })}</p>
      <dl className='wd-trib-grid'>
        {[
          [
            t('games.wendao.tribulationAdvisor.pills', { n: stock.heal }),
            stock.pillGap,
          ],
          [
            t('games.wendao.tribulationAdvisor.stones', {
              n: stock.stone,
              cost: stock.cost,
            }),
            stock.stoneGap,
          ],
        ].map(([name, gap]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd data-short={gap > 0}>
              {gap
                ? t('games.wendao.tribulationAdvisor.short', { n: gap })
                : t('games.wendao.tribulationAdvisor.enough')}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function TribulationReport({ report, t }) {
  const { state, realm, strike, chance, risk, warded, prep, stock, order } =
    report;
  if (state === 'incomplete')
    return <p>{t('games.wendao.tribulationAdvisor.incomplete')}</p>;
  if (state === 'complete')
    return <strong>{t('wendao.tribulationPrep.complete')}</strong>;
  const name = t(`wendao.tribulation.realm.${realm}`);
  if (state === 'locked')
    return (
      <p>
        {name} · {t('wendao.tribulationPrep.locked')}
      </p>
    );
  if (state === 'sealed')
    return (
      <p>
        {t('games.wendao.tribulationAdvisor.sealed', {
          name,
          next: t(`wendao.tribulation.realm.${report.next}`),
        })}
      </p>
    );

  return (
    <>
      <strong>
        {name} · {t(`wendao.tribulation.strike.${strike}`)}
      </strong>
      <dl className='wd-trib-grid'>
        <div>
          <dt>{t('wendao.tribulationPrep.readiness')}</dt>
          <dd>{chance}%</dd>
        </div>
        <div>
          <dt>{t('games.wendao.tribulationAdvisor.risk')}</dt>
          <dd data-short={prep?.grade === 'C'}>{risk}%</dd>
        </div>
      </dl>
      {prep && (
        <strong>
          {t('wendao.tribulationPrep.grade', { grade: prep.grade })}
        </strong>
      )}
      <p>{t('games.wendao.tribulationAdvisor.failure')}</p>
      {state === 'waiting' && (
        <strong>{t('games.wendao.tribulationAdvisor.recovery')}</strong>
      )}
      {state !== 'active' ? (
        <WardOptions stock={stock} t={t} />
      ) : warded ? (
        <strong>
          {prep?.resistance
            ? t('games.wendao.tribulationAdvisor.included', {
                n: prep.resistance,
              })
            : t('wendao.tribulation.warded')}
        </strong>
      ) : (
        <p>{t('games.wendao.tribulationAdvisor.unwarded')}</p>
      )}
      {order.length > 0 && (
        <div>
          <strong>{t('games.wendao.tribulationAdvisor.priority')}</strong>
          <ol className='wd-trib-order'>
            {order.map((key) => (
              <li key={key}>
                {t(`wendao.tribulationPrep.tip.${key}`, {
                  n:
                    key === 'spring'
                      ? prep.spring
                      : key === 'gather'
                        ? stock.stoneGap
                        : stock?.cost,
                  bonus: stock?.bonus,
                })}
              </li>
            ))}
          </ol>
        </div>
      )}
      {prep && (
        <div className='wd-trib-margin'>
          <p>
            {t('games.wendao.tribulationAdvisor.margins', {
              hp: prep.hpGap,
              defense: prep.defenseGap,
            })}
          </p>
          <p>{t('wendao.tribulationPrep.rule')}</p>
        </div>
      )}
    </>
  );
}

const TribulationAdvisorPanel = React.memo(function TribulationAdvisorPanel({
  realm,
  selected,
  view,
  prep,
  pills,
  stone,
  waiting,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // Reopening the same snapshot or changing language needs no new reads.
  const getReport = useMemo(() => {
    let report;
    return () =>
      (report ??= deriveTribulationAdvisor({
        realm,
        selected,
        view,
        prep,
        pills,
        stone,
        waiting,
      }));
  }, [realm, selected, view, prep, pills, stone, waiting]);

  return (
    <section
      className='wd-tribulation-advisor'
      data-testid='tribulation-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='tribulation-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <ShieldCheck size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.tribulationAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='wd-trib-report'
            data-testid='tribulation-advisor-report'
          >
            <TribulationReport report={getReport()} t={t} />
            <p className='wd-trib-note'>
              {t('games.wendao.tribulationAdvisor.readOnly')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
});

export default TribulationAdvisorPanel;
