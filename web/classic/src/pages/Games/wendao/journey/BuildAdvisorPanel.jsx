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
import {
  beastSkillCooldownSec,
  formatGearModDelta,
  getEquipElementText,
  getEquipSetNames,
  getEquipSlotText,
} from '../cave/text';
import { getBeastNames, getSkillNames, getWeaponNames } from '../doufa/text';
import { deriveBuildAdvisor } from './build_advisor';
import './build_advisor.css';

const signed = (n) => (n > 0 ? '+' + n : String(n));
const modifiers = (t, mods) =>
  Object.entries(mods)
    .map(([key, n]) => formatGearModDelta(t, key, n))
    .filter(Boolean)
    .join(' · ');

function CurrentBuild({ current, labels, t }) {
  const { slots, sets, arms, beasts } = labels;
  return (
    <section>
      <div className='jn-ba-line'>
        <h4>
          {t('wendao.workbench.current')} ·{' '}
          {t('wendao.workbench.style.' + current.style)}
        </h4>
        <strong>
          {t('games.wendao.buildAdvisor.value', { n: current.modsScore })}
        </strong>
      </div>
      <p>
        {t('wendao.workbench.score')} {current.score ?? '—'}
      </p>
      <p>{t('games.wendao.buildAdvisor.method')}</p>
      <div className='jn-ba-fits'>
        {current.fits.map(({ key, fit_pct }) => (
          <span
            key={key}
            className={current.focus?.key === key ? 'jn-ba-gold' : ''}
          >
            {t('wendao.gearRating.build.' + key)} <b>{fit_pct}%</b>
          </span>
        ))}
      </div>
      <ul className='jn-ba-slots'>
        {current.slots.map(({ slot, id, element, value, mods }) => (
          <li key={slot}>
            <div className='jn-ba-line'>
              <b>
                {slots[slot].name} {id ? '#' + id : '—'}
              </b>
              {id && <strong>+{value}</strong>}
            </div>
            {id && (
              <p>
                {[sets[element], modifiers(t, mods)]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </li>
        ))}
      </ul>
      {current.training > 0 && (
        <p>
          {t('games.wendao.buildAdvisor.training', { n: current.training })}
        </p>
      )}
      {current.cooldowns.length > 0 && (
        <p>
          {t('games.wendao.buildAdvisor.cooldowns', {
            items: current.cooldowns
              .map(({ id, frames }) => arms[id] + ' ' + frames)
              .join(' · '),
          })}
        </p>
      )}
      <p>
        {current.companion ? (
          <>
            <b>
              {beasts[current.companion]} #{current.beast}
            </b>{' '}
            ·{' '}
            {current.resonance
              ? t('wendao.workbench.resonant')
              : t('wendao.workbench.dormant')}{' '}
            ·{' '}
            {t('games.wendao.buildAdvisor.beastCd', {
              n: beastSkillCooldownSec(current.stage, current.resonance),
            })}
            {current.beastMods && ' · ' + modifiers(t, current.beastMods)}
          </>
        ) : (
          t('wendao.workbench.noBeast')
        )}
      </p>
      <p>
        {t('wendao.workbench.crit')} · {t('wendao.workbench.unavailable')}
      </p>
    </section>
  );
}

function Thresholds({ current, labels, t }) {
  return (
    <section>
      <div className='jn-ba-line'>
        <h4>{t('games.wendao.buildAdvisor.thresholds')}</h4>
        {current.activeElement >= 0 && (
          <strong>
            {t('games.wendao.buildAdvisor.element', {
              name: getEquipElementText(t)[current.activeElement],
            })}
          </strong>
        )}
      </div>
      {!current.progress.length && <p>{t('wendao.workbench.noSet')}</p>}
      <ul>
        {current.progress.map(
          ({ element, pieces, count, active, mods, value, nearResonance }) => (
            <li key={element + '-' + pieces}>
              <div className='jn-ba-line'>
                <b>
                  {labels.sets[element]} · {Math.min(count, pieces)}/{pieces}
                </b>
                <strong>
                  {active
                    ? t('games.wendao.buildAdvisor.active')
                    : t('games.wendao.buildAdvisor.oneAway')}
                  {nearResonance &&
                    ' · ' + t('games.wendao.buildAdvisor.nearResonance')}
                </strong>
              </div>
              <p>
                +{value} · {modifiers(t, mods)}
              </p>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function PresetComparison({ presets, labels, focus, t }) {
  return (
    <section>
      <h4>{t('games.wendao.buildAdvisor.compare')}</h4>
      {!presets.length && <p>{t('games.wendao.buildAdvisor.noPresets')}</p>}
      <ul>
        {presets.map((p) => (
          <li key={p.index} data-testid={'build-advisor-preset-' + p.index}>
            <div className='jn-ba-line'>
              <b>{labels.presets[p.index]}</b>
              {p.complete && (
                <strong>{t('games.wendao.buildAdvisor.complete')}</strong>
              )}
            </div>
            {p.missing.length > 0 && (
              <p className='jn-ba-warning'>
                {t('games.wendao.buildAdvisor.missing', {
                  n: p.missing.length,
                  slots: p.missing
                    .map((slot) => labels.slots[slot].name)
                    .join(' · '),
                })}
              </p>
            )}
            {p.patrolling ? (
              <p className='jn-ba-warning'>
                {t('games.wendao.buildAdvisor.patrol')}
              </p>
            ) : p.invalid ? (
              <p className='jn-ba-warning'>
                {t('games.wendao.buildAdvisor.invalid')}
              </p>
            ) : (
              <>
                {p.beastMissing && (
                  <p className='jn-ba-warning'>
                    {t('games.wendao.buildAdvisor.beastMissing')}
                  </p>
                )}
                {p.unknown && (
                  <p>{t('games.wendao.buildAdvisor.unverified')}</p>
                )}
                <div className='jn-ba-line'>
                  <strong>
                    {t('games.wendao.buildAdvisor.value', { n: p.modsScore })} (
                    {signed(p.delta)})
                  </strong>
                  <span>
                    {t('wendao.workbench.score')} {p.score ?? '—'}
                  </span>
                </div>
                <p>
                  {t('wendao.workbench.style.' + p.style)} ·{' '}
                  {t('games.wendao.buildAdvisor.setCount', {
                    n: p.sets.length,
                  })}
                  {p.resonance && ' · ' + t('wendao.workbench.resonant')}
                  {focus && (
                    <>
                      {' '}
                      · {t('wendao.gearRating.build.' + focus.key)}{' '}
                      {p.fits.find((f) => f.key === focus.key).fit_pct}%
                    </>
                  )}
                </p>
                <p>
                  {[...p.weapons, p.skill]
                    .map((id) => labels.arms[id])
                    .join(' · ')}{' '}
                  ·{' '}
                  {p.beast
                    ? labels.beasts[p.companion] + ' #' + p.beast
                    : t('wendao.workbench.noBeast')}
                </p>
                <p>
                  {modifiers(t, p.deltas) ||
                    t('games.wendao.buildAdvisor.same')}
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function suggestionText(t, option, labels) {
  const name = labels.presets[option.index];
  switch (option.kind) {
    case 'set':
      return t('games.wendao.buildAdvisor.swap', {
        item: labels.slots[option.slot].name + ' #' + option.id,
        set: t('wendao.workbench.set', {
          name: labels.sets[option.element],
          n: option.pieces,
        }),
        delta: signed(option.delta),
      });
    case 'beast':
      return t('games.wendao.buildAdvisor.summon', {
        name: labels.beasts[option.species] + ' #' + option.id,
      });
    case 'preset':
      return t('games.wendao.buildAdvisor.try', {
        name,
        delta: signed(option.delta),
      });
    case 'repair':
      return t('games.wendao.buildAdvisor.repair', { name });
    case 'partial':
      return t('games.wendao.buildAdvisor.partial');
    case 'reach':
      return t('games.wendao.buildAdvisor.reach');
    case 'pierce':
      return t('games.wendao.buildAdvisor.pierce');
    case 'empty':
      return t('games.wendao.buildAdvisor.empty');
    default:
      return t('games.wendao.buildAdvisor.keep');
  }
}

function BuildReport({ report, t }) {
  const { current, presets, suggestions } = report;
  const beasts = getBeastNames(t);
  const labels = {
    slots: getEquipSlotText(t),
    sets: getEquipSetNames(t),
    arms: { ...getWeaponNames(t), ...getSkillNames(t) },
    beasts,
    presets: Object.fromEntries(
      presets.map((p) => [
        p.index,
        [t('wendao.workbench.preset', { n: p.index + 1 }), p.name]
          .filter(Boolean)
          .join(' · '),
      ]),
    ),
  };
  return (
    <div className='jn-ba-report' data-testid='build-advisor-report'>
      <section className='jn-ba-advice'>
        <h4>{t('games.wendao.buildAdvisor.advice')}</h4>
        <ol>
          {suggestions.map((option) => (
            <li key={option.kind}>{suggestionText(t, option, labels)}</li>
          ))}
        </ol>
      </section>
      <CurrentBuild current={current} labels={labels} t={t} />
      <Thresholds current={current} labels={labels} t={t} />
      <PresetComparison
        focus={current.focus}
        presets={presets}
        labels={labels}
        t={t}
      />
    </div>
  );
}

const BuildAdvisorPanel = React.memo(function BuildAdvisorPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveBuildAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='jn-build-advisor'
      data-testid='build-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='build-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <Swords size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.buildAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <BuildReport report={report} t={t} />}
      </div>
    </section>
  );
});

export default BuildAdvisorPanel;
