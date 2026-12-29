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
import { BookOpen, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveGearSetCodex } from './gear_set_codex';
import {
  formatGearAffix,
  formatGearModDelta,
  getEquipElementText,
  getEquipQualityText,
  getEquipSetNames,
  getEquipSlotText,
} from './text';
import './gear_set_codex.css';
import GearSetCodexAdvisorPanel from './GearSetCodexAdvisorPanel';
import { readGearSetSnapshot } from './gear_set_advisor';

const modText = (t, mods) =>
  Object.entries(mods)
    .map(([stat, val]) => formatGearAffix(t, { stat, val }))
    .join(' · ');

function SetProgress({ t, sets, slots, elements }) {
  const names = getEquipSetNames(t);
  const slotName = (key) => slots[key].name;
  return (
    <>
      <p>{t('wendao.forgeCodex.setHint')}</p>
      <div className='wd-gsc-sets'>
        {sets.map((set) => (
          <article
            className='wd-gsc-card'
            key={set.element}
            data-testid={`gear-set-codex-set-${set.element}`}
          >
            <div className='wd-gsc-row'>
              <strong>
                <span className={`eq-el-badge is-el${set.element}`}>
                  {elements[set.element]}
                </span>{' '}
                {names[set.element]}
              </strong>
              <span>
                <b>{set.count} / 4</b> ·{' '}
                {t('wendao.gearSetCodex.spares', { n: set.spares })}
              </span>
            </div>
            <div className='wd-gsc-track' aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={
                    i < set.count
                      ? 'is-worn'
                      : i < set.count + set.availableSlots.length
                        ? 'is-spare'
                        : ''
                  }
                />
              ))}
            </div>
            <strong
              className={
                set.gap <= set.availableSlots.length
                  ? 'wd-gsc-good'
                  : set.gap === 1
                    ? 'wd-gsc-short'
                    : ''
              }
            >
              {set.activeFour
                ? t('wendao.gearSetCodex.complete')
                : t('wendao.gearSetCodex.gap', {
                    target: set.target,
                    n: set.gap,
                  })}
            </strong>
            {set.availableSlots.length > 0 && (
              <span className='wd-gsc-good'>
                {t('wendao.gearSetCodex.canFill', {
                  slots: set.availableSlots.map(slotName).join(' · '),
                })}
              </span>
            )}
            {set.missingSlots.length > 0 && (
              <span className='wd-gsc-muted'>
                {t('wendao.gearSetCodex.missingSlots', {
                  slots: set.missingSlots.map(slotName).join(' · '),
                })}
              </span>
            )}
            {[
              [2, set.two, set.activeTwo],
              [4, set.four, set.activeFour],
            ].map(([n, mods, active]) => (
              <div key={n} className={active ? 'wd-gsc-good' : 'wd-gsc-muted'}>
                {active && (
                  <Check size={14} aria-label={t('wendao.forgeCodex.active')} />
                )}
                {t('wendao.forgeCodex.pieces', { n })} · {modText(t, mods)}
              </div>
            ))}
          </article>
        ))}
      </div>
    </>
  );
}

function Materials({ t, items }) {
  const labels = { essence: t('器魂'), stone: t('灵石'), ore: t('玄铁') };
  return (
    <div className='wd-gsc-materials'>
      <span>{t('wendao.forgeCodex.stock')}</span>
      {items.map(({ key, have, need, missing }) => (
        <span key={key} className={missing ? 'wd-gsc-short' : ''}>
          {labels[key]} {have} / {need}
          {missing > 0 && (
            <> · {t('wendao.forgeCodex.missing', { n: missing })}</>
          )}
        </span>
      ))}
    </div>
  );
}

const signed = (n) => (n > 0 ? '+' + n : String(n));

function Reforge({ t, plan }) {
  const [selection, setSelection] = useState(0);
  const { reforges, enhance, affixes } = plan;
  const selected = reforges[selection] ?? reforges[0];
  if (!selected) return <p>{t('wendao.gearSetCodex.unavailable')}</p>;
  return (
    <div className='wd-gsc-card'>
      <strong>{t('wendao.gearSetCodex.reforge')}</strong>
      <p className='wd-gsc-muted'>{t('wendao.gearSetCodex.reforgeHint')}</p>
      {affixes.length > 0 && (
        <span>
          {t('wendao.gearSetCodex.affixes')} ·{' '}
          {affixes.map((af) => formatGearAffix(t, af, enhance)).join(' · ')}
        </span>
      )}
      {reforges.length > 1 && (
        <div
          className='wd-gsc-choices'
          role='group'
          aria-label={t('wendao.gearSetCodex.reforge')}
        >
          {reforges.map((option, index) => (
            <button
              type='button'
              key={index}
              aria-pressed={option === selected}
              data-testid={`gear-set-codex-reforge-${index}`}
              onClick={() => setSelection(index)}
            >
              {option.lock
                ? t('wendao.gearSetCodex.keep', {
                    affix: formatGearAffix(t, option.lock, enhance),
                  })
                : t('wendao.gearSetCodex.full')}
            </button>
          ))}
        </div>
      )}
      <div className='wd-gsc-result' aria-live='polite'>
        <strong>
          {t('wendao.gearSetCodex.range', {
            low: signed(selected.minGain),
            high: signed(selected.maxGain),
          })}
        </strong>
        <Materials t={t} items={selected.items} />
      </div>
    </div>
  );
}

function UpgradePlans({ t, codex, slots, elements }) {
  const [slot, setSlot] = useState('');
  const { best, slots: plans } = codex;
  const selected =
    plans.find((p) => p.slot === slot && p.id) ??
    best ??
    plans.find((p) => p.next) ??
    plans.find((p) => p.id);
  const qualities = getEquipQualityText(t);
  return (
    <>
      <div
        className='wd-gsc-slots'
        role='group'
        aria-label={t('wendao.gearSetCodex.plan')}
      >
        {plans.map((plan) => (
          <button
            key={plan.slot}
            type='button'
            data-testid={`gear-set-codex-slot-${plan.slot}`}
            disabled={!plan.id}
            aria-pressed={plan === selected}
            onClick={() => setSlot(plan.slot)}
          >
            <b>
              {slots[plan.slot].name} {plan.id && `+${plan.enhance}`}
            </b>
            {plan.empty ? (
              t('wendao.forgeCodex.empty')
            ) : plan.invalid ? (
              t('wendao.gearSetCodex.unavailable')
            ) : plan.next ? (
              <>
                <span>
                  {t('wendao.gearSetCodex.gain', { n: plan.next.gain })}
                </span>
                {!codex.locked &&
                  !codex.inBattle &&
                  (plan.next.ready ? (
                    <span className='wd-gsc-good'>
                      {t('wendao.gearSetCodex.ready')}
                    </span>
                  ) : (
                    <span className='wd-gsc-short'>
                      {t('wendao.gearSetCodex.insufficient')}
                    </span>
                  ))}
              </>
            ) : (
              t('wendao.gearSetCodex.cap')
            )}
          </button>
        ))}
      </div>
      {selected && (
        <>
          <div className='wd-gsc-card' aria-live='polite'>
            <div className='wd-gsc-row'>
              <strong>
                {elements[selected.element]} {qualities[selected.quality]} ·{' '}
                {slots[selected.slot].name} +{selected.enhance}
              </strong>
              {selected.next ? (
                <b className='wd-gsc-good'>
                  {t('wendao.gearSetCodex.enhance', {
                    n: selected.enhance + 1,
                  })}{' '}
                  · {t('wendao.gearSetCodex.gain', { n: selected.next.gain })}
                </b>
              ) : (
                <span>{t('wendao.gearSetCodex.cap')}</span>
              )}
            </div>
            {selected.next && (
              <>
                {Object.keys(selected.next.deltas).length > 0 && (
                  <span>
                    {Object.entries(selected.next.deltas)
                      .map(([stat, delta]) =>
                        formatGearModDelta(t, stat, delta),
                      )
                      .join(' · ')}
                  </span>
                )}
                <Materials t={t} items={selected.next.items} />
              </>
            )}
          </div>
          <Reforge
            key={[
              selected.id,
              ...selected.affixes.map((af) => af.stat + af.val),
            ].join(':')}
            t={t}
            plan={selected}
          />
        </>
      )}
    </>
  );
}

function recommendation(t, codex, slots) {
  if (codex.locked) return t('wendao.gearSetCodex.locked');
  if (codex.inBattle) return t('wendao.gearSetCodex.battle');
  if (codex.bagEmpty) {
    return t('行囊中尚无本命法器，先在器室锻造或挑战强敌、首领获取');
  }
  if (codex.empty) return t('wendao.gearSetCodex.empty');
  if (codex.maxed) return t('wendao.gearSetCodex.maxed');
  if (codex.best) {
    return t('wendao.gearSetCodex.best', {
      slot: slots[codex.best.slot].name,
      n: codex.best.next.gain,
    });
  }
  return codex.slots.some((s) => s.next)
    ? t('wendao.gearSetCodex.short')
    : t('wendao.gearSetCodex.unavailable');
}

function Guide({ t, view, id }) {
  const [planning, setPlanning] = useState(false);
  const { gearBag, equip, rules } = view;
  const snapshot = useMemo(
    () => readGearSetSnapshot({ gearBag, equip, rules }, { plans: true }),
    [gearBag, equip, rules],
  );
  const codex = useMemo(
    () => deriveGearSetCodex({ ...view, ...snapshot }),
    [view, snapshot],
  );
  const slots = getEquipSlotText(t);
  const elements = getEquipElementText(t);
  return (
    <div id={id} className='wd-gsc-body'>
      <GearSetCodexAdvisorPanel {...snapshot} />
      <strong
        className='wd-gsc-note'
        data-testid='gear-set-codex-recommendation'
      >
        {recommendation(t, codex, slots)}
      </strong>
      <div
        className='wd-gsc-choices'
        role='group'
        aria-label={t('wendao.gearSetCodex.title')}
      >
        <button
          type='button'
          aria-pressed={!planning}
          onClick={() => setPlanning(false)}
          data-testid='gear-set-codex-sets'
        >
          {t('wendao.gearSetCodex.sets')}
        </button>
        <button
          type='button'
          aria-pressed={planning}
          onClick={() => setPlanning(true)}
          data-testid='gear-set-codex-plan'
        >
          {t('wendao.gearSetCodex.plan')}
        </button>
      </div>
      {planning ? (
        <UpgradePlans t={t} codex={codex} slots={slots} elements={elements} />
      ) : (
        <SetProgress
          t={t}
          sets={codex.sets}
          slots={slots}
          elements={elements}
        />
      )}
      <p className='wd-gsc-muted'>{t('wendao.forgeCodex.zeroCoins')}</p>
    </div>
  );
}

const GearSetCodexPanel = React.memo(function GearSetCodexPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <section
      className='wd-gsc-panel'
      data-testid='gear-set-codex-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        className='wd-gsc-toggle'
        data-testid='gear-set-codex-toggle'
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => setExpanded((open) => !open)}
      >
        <BookOpen size={17} aria-hidden />
        <strong id={id + '-title'}>{t('wendao.gearSetCodex.title')}</strong>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      {expanded && <Guide t={t} view={view} id={id} />}
    </section>
  );
});

export default GearSetCodexPanel;
