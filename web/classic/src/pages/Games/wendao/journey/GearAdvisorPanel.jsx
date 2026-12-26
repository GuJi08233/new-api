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
import { ChevronDown, Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRelicText } from '../../dungeon/text';
import {
  formatGearAffix,
  formatGearModDelta,
  getEquipSetNames,
  getEquipSlotText,
} from '../cave/text';
import { deriveGearAdvisor } from './gear_advisor';
import './gear_advisor.css';

const signed = (n) => (n > 0 ? '+' + n : String(n));

function modifiers(t, deltas) {
  return Object.entries(deltas)
    .map(([stat, value]) => formatGearModDelta(t, stat, value))
    .filter(Boolean)
    .join(' · ');
}

function Materials({ plan, names, t }) {
  return (
    <div className='jn-ga-costs'>
      {plan.materials.map(({ key, need, missing }) => (
        <span key={key}>
          {names[key]} {need}{' '}
          {missing === null ? (
            <em>{t('games.wendao.gearAdvisor.unknown')}</em>
          ) : missing > 0 ? (
            <em>{t('games.wendao.gearAdvisor.short', { n: missing })}</em>
          ) : null}
        </span>
      ))}
      {plan.stocked && <b>{t('games.wendao.gearAdvisor.ready')}</b>}
      {plan.locked && (
        <em>{t('games.wendao.gearAdvisor.forge', { n: plan.level })}</em>
      )}
    </div>
  );
}

function Upgrades({ report, slots, names, t }) {
  return (
    <section>
      <h4>{t('games.wendao.gearAdvisor.priority')}</h4>
      {report.ranked.length ? (
        <>
          <p className='jn-ga-note'>{t('games.wendao.gearAdvisor.method')}</p>
          <ol>
            {report.ranked.map((plan, i) => (
              <li key={plan.slot} data-testid={'gear-priority-' + plan.slot}>
                <div className='jn-ga-line'>
                  <strong>
                    {i + 1}. {slots[plan.slot].name} +{plan.enhance} →{' '}
                    {plan.ascend
                      ? t('wendao.forgeCodex.ascend')
                      : t('wendao.gearSetCodex.enhance', {
                          n: plan.enhance + 1,
                        })}
                  </strong>
                  <b>
                    {plan.random
                      ? t('wendao.gearSetCodex.range', {
                          low: signed(plan.gain),
                          high: signed(plan.high),
                        })
                      : t('wendao.gearSetCodex.gain', { n: plan.gain })}
                  </b>
                </div>
                <p>
                  {t('games.wendao.gearAdvisor.rate', {
                    n: (plan.efficiency * 100).toFixed(2),
                  })}
                  {' · '}
                  {modifiers(t, plan.deltas) ||
                    t('games.wendao.gearAdvisor.flat')}
                </p>
                {plan.random && <p>{t('games.wendao.gearAdvisor.roll')}</p>}
                {plan.upgraded && (
                  <p>
                    {t('games.wendao.gearAdvisor.weakest', {
                      name: t('wendao.transmog.affix.' + plan.upgraded),
                    })}
                  </p>
                )}
                <Materials plan={plan} names={names} t={t} />
              </li>
            ))}
          </ol>
        </>
      ) : report.maxed ? (
        <p>{t('wendao.gearSetCodex.maxed')}</p>
      ) : report.empty && !report.partial ? (
        <p>{t('wendao.gearSetCodex.empty')}</p>
      ) : null}
    </section>
  );
}

function Impact({ plan, sets, t }) {
  return (
    <p>
      <b className={plan.gain < 0 ? 'jn-ga-loss' : ''}>
        {t('games.wendao.gearAdvisor.total', { n: signed(plan.gain) })}
      </b>
      {plan.lost.map(({ element, threshold }) => (
        <em key={element + '-' + threshold}>
          {t('games.wendao.gearAdvisor.lost', {
            name: sets[element],
            n: threshold,
          })}
        </em>
      ))}
    </p>
  );
}

function BagAdvice({ report, slots, t }) {
  const sets = getEquipSetNames(t);
  return (
    <>
      {(!report.partial || report.swaps.length > 0) && (
        <section>
          <h4>{t('games.wendao.gearAdvisor.swaps')}</h4>
          {report.swaps.length ? (
            <ul>
              {report.swaps.map((item) => (
                <li key={item.slot}>
                  <div className='jn-ga-line'>
                    <strong>
                      {slots[item.slot].name} #{item.id} · {sets[item.element]}
                    </strong>
                    {item.empty
                      ? t('games.wendao.gearAdvisor.fill')
                      : t('games.wendao.gearAdvisor.slotGain', {
                          n: item.delta,
                        })}
                  </div>
                  <Impact plan={item} sets={sets} t={t} />
                </li>
              ))}
            </ul>
          ) : (
            <p className='jn-ga-note'>{t('games.wendao.gearAdvisor.noSwap')}</p>
          )}
        </section>
      )}
      {report.sets.length > 0 && (
        <section>
          <h4>{t('games.wendao.gearAdvisor.sets')}</h4>
          <ul>
            {report.sets.map(({ element, count, gap, target, plan, bonus }) => (
              <li key={element}>
                <div className='jn-ga-line'>
                  <strong>
                    {sets[element]} · {count}/{target}
                  </strong>
                  {gap
                    ? t('wendao.gearSetCodex.gap', { n: gap, target })
                    : t('wendao.gearSetCodex.complete')}
                </div>
                <progress
                  aria-label={sets[element]}
                  value={count}
                  max={target}
                />
                {gap > 0 && <p>{modifiers(t, bonus)}</p>}
                {plan && (
                  <>
                    <p>
                      {t('games.wendao.gearAdvisor.combine', {
                        items: plan.picks
                          .map((p) => slots[p.slot].name + ' #' + p.id)
                          .join(' + '),
                      })}
                    </p>
                    <Impact plan={plan} sets={sets} t={t} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function GearReport({ report, t }) {
  const slots = getEquipSlotText(t);
  const names = {
    essence: t('器魂'),
    stone: t('灵石'),
    ore: t('玄铁'),
    lotus: t('七彩莲'),
    lingzhi: t('九叶灵芝'),
  };
  const relics = report.relics.length ? getRelicText(t) : {};
  const plans = report.relics.filter(({ id }) => Object.hasOwn(relics, id));
  return (
    <div className='jn-ga-report' data-testid='gear-advisor-report'>
      {report.partial && (
        <p className='jn-ga-note'>{t('games.wendao.gearAdvisor.partial')}</p>
      )}
      {report.inBattle && <p>{t('games.wendao.gearAdvisor.battle')}</p>}
      {(!report.partial || report.ranked.length > 0) && (
        <Upgrades report={report} slots={slots} names={names} t={t} />
      )}
      <BagAdvice report={report} slots={slots} t={t} />
      {report.locks.length > 0 && (
        <section>
          <h4>{t('games.wendao.gearAdvisor.locks')}</h4>
          <p className='jn-ga-note'>{t('games.wendao.gearAdvisor.lockHint')}</p>
          <ul>
            {report.locks.map((plan) => (
              <li key={plan.slot}>
                <strong>
                  {slots[plan.slot].name} ·{' '}
                  {t('wendao.gearSetCodex.keep', {
                    affix: formatGearAffix(t, plan.affix, plan.enhance),
                  })}
                </strong>
                <p>
                  {t('games.wendao.gearAdvisor.keepScore', { n: plan.score })} ·{' '}
                  {t('wendao.gearSetCodex.range', {
                    low: signed(plan.min),
                    high: signed(plan.max),
                  })}
                </p>
                <Materials plan={plan} names={names} t={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {plans.length > 0 && (
        <section>
          <h4>{t('games.wendao.gearAdvisor.refine')}</h4>
          <p className='jn-ga-note'>{t('games.wendao.gearAdvisor.attempt')}</p>
          <ul>
            {plans.map((plan) => (
              <li key={plan.id}>
                <div className='jn-ga-line'>
                  <strong>
                    {relics[plan.id].name} → +{plan.level}
                  </strong>
                  <b>
                    {t('games.wendao.gearAdvisor.chance', { n: plan.chance })}
                  </b>
                </div>
                <p>
                  {modifiers(t, plan.deltas) ||
                    t('games.wendao.gearAdvisor.flat')}
                </p>
                <Materials plan={plan} names={names} t={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const GearAdvisorPanel = React.memo(function GearAdvisorPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveGearAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='jn-gear-advisor'
      data-testid='gear-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='gear-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <Shield aria-hidden size={19} />
        <strong id={id + '-title'}>
          {t('games.wendao.gearAdvisor.title')}
        </strong>
        <ChevronDown aria-hidden size={17} />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <GearReport report={report} t={t} />}
      </div>
    </section>
  );
});

export default GearAdvisorPanel;
