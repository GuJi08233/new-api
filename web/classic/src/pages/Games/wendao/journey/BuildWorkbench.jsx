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

import React, { useMemo, useState } from 'react';
import {
  Check,
  Flame,
  ShieldCheck,
  Swords,
  Target,
  Wind,
  Scale,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  gearDisplayName,
  getEquipSetNames,
  getEquipSlotText,
} from '../cave/text';
import { getBeastNames, getSkillNames, getWeaponNames } from '../doufa/text';
import {
  BUILD_SLOTS,
  PRESET_SLOTS,
  SKILLS,
  WEAPONS,
  bounded,
  buildBaseline,
  buildPresetBlocker,
  buildPresetName,
  diffBuildSnapshots,
  previewBuild,
  workbenchGearScore,
} from './build_workbench';
import BuildAdvisorPanel from './BuildAdvisorPanel';
import { buildAdvisorView } from './build_advisor';
import './build_workbench.css';

function BuildSummary({
  title,
  snapshot,
  beasts,
  changedSets,
  direction,
  lostResonance,
}) {
  const { t } = useTranslation();
  const styles = {
    resonance: [Flame, t('wendao.workbench.style.resonance')],
    sword: [Swords, t('wendao.workbench.style.sword')],
    swift: [Wind, t('wendao.workbench.style.swift')],
    guard: [ShieldCheck, t('wendao.workbench.style.guard')],
    balanced: [Scale, t('wendao.workbench.style.balanced')],
  };
  const [Icon, name] = styles[snapshot.style];
  const sets = getEquipSetNames(t);
  const weapons = getWeaponNames(t);
  const skills = getSkillNames(t);
  return (
    <section className='wb-summary'>
      <small>{title}</small>
      <strong>
        <Icon size={15} aria-hidden />
        {name}
      </strong>
      <span>
        {[
          ...snapshot.weapons.map((id) => weapons[id] || id),
          skills[snapshot.skill] || snapshot.skill,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <div className='wb-sets'>
        {snapshot.sets.length === 0 && t('wendao.workbench.noSet')}
        {snapshot.sets.map((set) => (
          <span
            key={set.element + '-' + set.pieces}
            className={changedSets.includes(set) ? direction : ''}
          >
            {t('wendao.workbench.set', {
              name: sets[set.element],
              n: set.pieces,
            })}
          </span>
        ))}
      </div>
      <span>{beasts.get(snapshot.beast) ?? t('wendao.workbench.noBeast')}</span>
      <b
        className={
          snapshot.resonance ? 'wb-up' : lostResonance ? 'wb-down' : ''
        }
      >
        {snapshot.resonance
          ? t('wendao.workbench.resonant')
          : t('wendao.workbench.dormant')}
      </b>
    </section>
  );
}

export default function BuildWorkbench({
  hero: snapshot,
  info,
  busy,
  act,
  onEquip,
  onPractice,
  initialSelection,
}) {
  const { t } = useTranslation();
  const hero = snapshot ?? {};
  const [mode, setMode] = useState(initialSelection?.mode ?? 'free');
  const [draft, setDraft] = useState(initialSelection?.draft ?? null);
  const [saveTo, setSaveTo] = useState('');
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState('');
  const baseline = useMemo(() => buildBaseline(hero, info), [hero, info]);
  const current = useMemo(() => previewBuild(baseline), [baseline]);
  const preset = PRESET_SLOTS.includes(mode) && hero.build_presets?.[mode];
  const candidate = preset
    ? previewBuild(baseline, { presetIndex: mode })
    : mode === 'free' && draft
      ? previewBuild(baseline, draft)
      : current;
  const diff = diffBuildSnapshots(current, candidate);
  const locked = busy || applying;
  const gearOptions = useMemo(() => {
    const options = Object.fromEntries(BUILD_SLOTS.map((slot) => [slot, []]));
    for (const item of baseline.byId.values()) {
      options[item.slot]?.push(
        <option key={item.id} value={item.id}>
          {gearDisplayName(t, item)}
          {item.enhance ? ' +' + item.enhance : ''} ·{' '}
          {workbenchGearScore(item, baseline.rules)} #{item.id}
        </option>,
      );
    }
    return options;
  }, [baseline, t]);
  const slots = getEquipSlotText(t);
  const beastNames = getBeastNames(t);
  const beasts = new Map();
  for (const beast of baseline.beasts.values()) {
    const name = typeof beast.name === 'string' && beast.name;
    beasts.set(beast.id, (name || beastNames[beast.kind]) + ' #' + beast.id);
  }
  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);
  const presetLabel = (index) => t('wendao.workbench.preset', { n: index + 1 });
  const currentLabel = t('wendao.workbench.current');
  const freeLabel = t('wendao.workbench.free');
  const title = preset
    ? buildPresetName(preset.name) || presetLabel(mode)
    : mode === 'free'
      ? freeLabel
      : currentLabel;
  const rows = [
    [t('wendao.workbench.score'), 'score', diff.deltaScore],
    [t('wendao.workbench.hp'), 'vigor', diff.deltaHP],
    [t('wendao.workbench.damage'), 'damage', diff.deltaDmgPct, '%'],
    [t('wendao.workbench.speed'), 'speed', diff.deltaSpeedPct, '%'],
    [t('wendao.workbench.haste'), 'haste', diff.deltaCdPct, '%'],
    [t('wendao.workbench.focus'), 'focus', diff.deltaSkillCdPct, '%'],
    [t('wendao.workbench.dodge'), 'dodge', diff.deltaDodgeCdPct, '%'],
    [t('wendao.workbench.pierce'), 'pierce', diff.deltaPierce],
    [t('wendao.workbench.ward'), 'ward', diff.deltaWard],
    [t('wendao.workbench.regen'), 'regen', diff.deltaRegenPct, '%'],
    [t('wendao.workbench.reach'), 'reach', diff.deltaReachPct, '%'],
  ];
  const selectMode = (next) => {
    setMode(next);
    setMessage('');
    setSaveTo('');
  };
  const edit = (changes) => {
    if (mode !== 'free') selectMode('free');
    setMessage('');
    const { equip, beast, weapons, skill } = candidate;
    setDraft({ equip, beast, weapons, skill, ...changes });
  };

  const changedSlots = BUILD_SLOTS.filter(
    (slot) => current.equip[slot] !== candidate.equip[slot],
  );
  const changeBeast = current.beast !== candidate.beast;
  const changeArms =
    current.skill !== candidate.skill ||
    current.weapons.join() !== candidate.weapons.join();
  const canApply = preset
    ? !buildPresetBlocker(preset, hero)
    : mode === 'free' &&
      (!changeArms || onEquip) &&
      (changedSlots.length || changeBeast || changeArms || saveTo !== '');

  // A preset is one atomic server action. Free edits use the existing locked
  // operations in order and only save after every preceding write succeeded.
  const apply = async () => {
    if (locked || !canApply) return;
    setApplying(true);
    setMessage('');
    try {
      if (preset) {
        if (!(await act('apply_build_preset', { index: mode }))) return;
      } else {
        if (
          changeArms &&
          !(await onEquip(candidate.weapons, candidate.skill, setMessage))
        )
          return;
        for (const slot of changedSlots) {
          const id = candidate.equip[slot];
          const result = id
            ? await act('equip_gear', { index: id })
            : await act('unequip_gear', { item: slot });
          if (!result) return;
        }
        if (changeBeast && !(await act('summon', { beast: candidate.beast })))
          return;
        if (saveTo !== '') {
          const index = Number(saveTo);
          if (
            !(await act('save_build_preset', {
              index,
              name: buildPresetName(hero.build_presets?.[index]?.name),
            }))
          )
            return;
        }
      }
      setDraft(null);
      selectMode('current');
      setMessage(t('wendao.workbench.applied'));
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className='wb-panel' aria-label={t('wendao.workbench.title')}>
      <p>{t('wendao.workbench.scope')}</p>
      <BuildAdvisorPanel {...buildAdvisorView({ hero, info })} />
      <div className='wb-modes'>
        {['current', ...PRESET_SLOTS, 'free'].map((key) => (
          <button
            key={key}
            type='button'
            data-testid={'workbench-mode-' + key}
            disabled={
              locked || (typeof key === 'number' && !hero.build_presets?.[key])
            }
            aria-pressed={mode === key}
            onClick={() => selectMode(key)}
          >
            {key === 'current'
              ? currentLabel
              : key === 'free'
                ? freeLabel
                : presetLabel(key)}
          </button>
        ))}
      </div>
      <div className='wb-fields'>
        {BUILD_SLOTS.map((slot) => (
          <label key={slot}>
            {slots[slot].name}
            <select
              data-testid={'workbench-' + slot}
              value={candidate.equip[slot] || 0}
              disabled={locked}
              onChange={(event) =>
                edit({
                  equip: {
                    ...candidate.equip,
                    [slot]: Number(event.target.value),
                  },
                })
              }
            >
              <option value={0}>—</option>
              {gearOptions[slot]}
            </select>
          </label>
        ))}
        <label>
          {t('wendao.workbench.beast')}
          <select
            data-testid='workbench-beast'
            value={candidate.beast}
            disabled={locked}
            onChange={(event) => edit({ beast: Number(event.target.value) })}
          >
            <option value={0}>{t('wendao.workbench.noBeast')}</option>
            {Array.from(beasts, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('wendao.workbench.skill')}
          <select
            data-testid='workbench-skill'
            value={candidate.skill}
            disabled={locked}
            onChange={(event) => edit({ skill: event.target.value })}
          >
            {bounded(hero.arms?.skills, SKILLS.length)
              .filter((id) => SKILLS.includes(id))
              .map((id) => (
                <option key={id} value={id}>
                  {skillNames[id] || id}
                </option>
              ))}
          </select>
        </label>
        {[0, 1].map((index) => (
          <label key={index}>
            {t('wendao.workbench.weapon', { n: index + 1 })}
            <select
              data-testid={'workbench-weapon-' + index}
              value={candidate.weapons[index] || ''}
              disabled={locked}
              onChange={(event) => {
                const weapons = [...candidate.weapons];
                const id = event.target.value;
                if (weapons[1 - index] === id) {
                  weapons[1 - index] = weapons[index];
                }
                weapons[index] = id;
                edit({ weapons: weapons.filter(Boolean) });
              }}
            >
              {index === 1 && <option value=''>—</option>}
              {bounded(hero.arms?.weapons, WEAPONS.length)
                .filter((id) => WEAPONS.includes(id))
                .map((id) => (
                  <option
                    key={id}
                    value={id}
                    disabled={index === 1 && id === candidate.weapons[0]}
                  >
                    {weaponNames[id] || id}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>
      <div className='wb-versus' aria-live='polite'>
        <BuildSummary
          title={currentLabel}
          snapshot={current}
          beasts={beasts}
          changedSets={diff.setChange.lost}
          direction='wb-down'
        />
        <BuildSummary
          title={title}
          snapshot={candidate}
          beasts={beasts}
          changedSets={diff.setChange.gained}
          direction='wb-up'
          lostResonance={diff.resonanceChange < 0}
        />
      </div>
      <table>
        <thead>
          <tr>
            <th scope='col'>{t('wendao.workbench.stats')}</th>
            <th scope='col'>{currentLabel}</th>
            <th scope='col'>{title}</th>
            <th scope='col'>Δ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, key, delta, unit = '']) => (
            <tr key={key}>
              <th scope='row'>{label}</th>
              <td>
                {key === 'score' ? current.score : current.mods[key]}
                {unit}
              </td>
              <td>
                {key === 'score' ? candidate.score : candidate.mods[key]}
                {unit}
              </td>
              <td>
                <b
                  data-testid={'workbench-delta-' + key}
                  className={delta > 0 ? 'wb-up' : delta < 0 ? 'wb-down' : ''}
                >
                  {delta ? (delta > 0 ? '+' : '') + delta + unit : '—'}
                </b>
              </td>
            </tr>
          ))}
          <tr>
            <th scope='row'>{t('wendao.workbench.crit')}</th>
            <td colSpan={3}>{t('wendao.workbench.unavailable')}</td>
          </tr>
        </tbody>
      </table>
      {mode === 'free' && (
        <select
          data-testid='workbench-save'
          aria-label={t('wendao.workbench.save')}
          disabled={locked}
          value={saveTo}
          onChange={(event) => setSaveTo(event.target.value)}
        >
          <option value=''>{t('wendao.workbench.noSave')}</option>
          {PRESET_SLOTS.map((index) => {
            const saved = hero.build_presets?.[index];
            return (
              <option key={index} value={index}>
                {saved
                  ? t('wendao.workbench.overwrite', {
                      n: index + 1,
                      name: buildPresetName(saved.name) || presetLabel(index),
                    })
                  : t('wendao.workbench.saveSlot', { n: index + 1 })}
              </option>
            );
          })}
        </select>
      )}
      <div className='wb-actions'>
        <button
          type='button'
          data-testid='workbench-apply'
          disabled={locked || !canApply}
          onClick={apply}
        >
          <Check size={15} aria-hidden />
          {t('wendao.workbench.apply')}
        </button>
        <button
          type='button'
          data-testid='workbench-practice'
          disabled={locked || !onPractice}
          onClick={() =>
            onPractice(
              {
                cls: hero.class,
                mods: candidate.mods,
                beast: candidate.beastSetup,
                weapons: candidate.weapons,
                skill: candidate.skill,
              },
              { mode, draft },
            )
          }
        >
          <Target size={15} aria-hidden />
          {t('wendao.workbench.practice')}
        </button>
      </div>
      {message && <p role='status'>{message}</p>}
    </section>
  );
}
