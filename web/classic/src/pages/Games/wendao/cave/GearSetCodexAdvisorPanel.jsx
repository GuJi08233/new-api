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
import { ChevronDown, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveGearSetAdvisor } from './gear_set_advisor';
import {
  EQUIP_SLOTS,
  formatGearAffix,
  getEquipSetNames,
  getEquipSlotText,
} from './text';
import './gear_set_advisor.css';

function effects(t, mods) {
  if (!mods) return t('games.wendao.gearSetCodexAdvisor.unavailable');
  return Object.entries(mods)
    .map(([stat, val]) => formatGearAffix(t, { stat, val }))
    .join(' · ');
}

function SetReport({ t, report }) {
  const { sets, priority, complete, active, bonuses } = report;
  const names = getEquipSetNames(t);
  const slots = getEquipSlotText(t);
  const slotName = (slot) => slots[slot].name;
  return (
    <div className='wd-gsa-report' data-testid='gear-set-codex-advisor-report'>
      <div className='wd-gsa-next'>
        {priority ? (
          <>
            <strong>
              {t('games.wendao.gearSetCodexAdvisor.priority', {
                name: names[priority.element],
                pieces: priority.target,
              })}
            </strong>
            {priority.available.length > 0 && (
              <p>
                {t('games.wendao.gearSetCodexAdvisor.equip', {
                  n: priority.gap - priority.toCollect,
                  slots: priority.available.map(slotName).join(' · '),
                })}
              </p>
            )}
            {priority.toCollect > 0 && (
              <p>
                {t('games.wendao.gearSetCodexAdvisor.collect', {
                  n: priority.toCollect,
                  slots: priority.missing.map(slotName).join(' · '),
                })}
              </p>
            )}
          </>
        ) : (
          <strong>
            {complete
              ? complete.tiers.every(({ mods }) => mods)
                ? t('games.wendao.gearSetCodexAdvisor.complete', {
                    name: names[complete.element],
                  })
                : `${names[complete.element]} · ${t(
                    'games.wendao.gearSetCodexAdvisor.unavailable',
                  )}`
              : t('games.wendao.gearSetCodexAdvisor.empty')}
          </strong>
        )}
      </div>
      {active > 0 && (
        <p>
          <strong>
            {t('games.wendao.gearSetCodexAdvisor.summary', { n: active })}
          </strong>{' '}
          {effects(t, bonuses)}
        </p>
      )}
      <ul className='wd-gsa-sets'>
        {sets.map((set) => (
          <li
            key={set.element}
            data-priority={set === priority || set === complete}
          >
            <h3>{names[set.element]}</h3>
            <p>
              {t('games.wendao.gearSetCodexAdvisor.progress', {
                worn: set.count,
                collected: set.collected,
                total: EQUIP_SLOTS.length,
              })}
            </p>
            <dl>
              {set.tiers.map(({ pieces, gap, mods }) => (
                <div key={pieces} data-active={gap === 0}>
                  <dt>
                    {gap
                      ? t('games.wendao.gearSetCodexAdvisor.gap', {
                          pieces,
                          n: gap,
                        })
                      : t('games.wendao.gearSetCodexAdvisor.active', {
                          pieces,
                        })}
                  </dt>
                  <dd>{effects(t, mods)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className='wd-gsa-note'>
        {t('games.wendao.gearSetCodexAdvisor.readOnly')}
      </p>
    </div>
  );
}

const GearSetCodexAdvisorPanel = React.memo(
  function GearSetCodexAdvisorPanel(view) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const getReport = useMemo(() => {
      let report;
      return () => (report ??= deriveGearSetAdvisor(view));
    }, [view]);

    return (
      <section
        className='wd-gsa-panel'
        data-testid='gear-set-codex-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='gear-set-codex-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Layers size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.gearSetCodexAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && <SetReport t={t} report={getReport()} />}
        </div>
      </section>
    );
  },
);

export default GearSetCodexAdvisorPanel;
