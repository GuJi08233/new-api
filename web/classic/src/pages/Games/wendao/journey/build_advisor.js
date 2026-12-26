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

import { GEAR_MOD_CAPS, gearModsMap } from '../cave/text';
import { content, div, skillOf } from '../doufa/engine';
import { gearBuildRatings, modsScore } from './artifact_compare';
import {
  BEAST_ELEMENTS,
  BUILD_SLOTS,
  PRESET_SLOTS,
  bounded,
  buildBaseline,
  buildPresetBlocker,
  buildPresetName,
  previewBuild,
} from './build_workbench';

const STATS = Object.keys(GEAR_MOD_CAPS);
const positive = (n) => Number.isSafeInteger(n) && n > 0;

// Pass stable HeroView fields individually. The workbench draft and selection
// are local previews, never the baseline of a saved-build comparison.
export function buildAdvisorView({ hero, info } = {}) {
  const summary = hero?.equip_summary ?? hero?.sheet?.equip;
  const rules = (info?.journey ?? info)?.equip;
  return {
    heroClass: hero?.class,
    gearBag: hero?.gear_bag,
    summarySets: summary?.sets,
    summaryScore: summary?.total_mods ? summary.score : undefined,
    equip: hero?.equip,
    equipped: summary?.equipped,
    totalMods: summary?.total_mods,
    presets: hero?.build_presets,
    beasts: hero?.beasts,
    beastOut: hero?.beast_out,
    beastMods: hero?.beast_mods,
    patrols: hero?.beast_patrols,
    weapons: hero?.arms?.weapons,
    skills: hero?.arms?.skills,
    equippedWeapons: hero?.arms?.loadout?.weapons,
    skill: hero?.arms?.loadout?.skill,
    sets: rules?.sets,
    enchants: rules?.enchants,
    enchantScore: rules?.enchant_score,
    fightMods: hero?.fight_mods,
    hp: hero?.sheet?.hp,
    maxHP: hero?.max_hp,
    strength: hero?.strength,
    block: hero?.block,
    jingang: hero?.buffs?.jingang?.power,
    longhu: hero?.buffs?.longhu?.power,
    cards: hero?.cards,
    relics: hero?.relic_bonuses,
    meridian: hero?.meridian_summary?.mods ?? hero?.sheet?.meridian?.mods,
    bond: hero?.beast_bonds?.mods ?? hero?.sheet?.beast_bond?.mods,
    realm: hero?.realm,
    trials: hero?.tribulation?.trials,
    sealHP: hero?.tribulation?.seal_hp,
    sealDamage: hero?.tribulation?.seal_damage,
  };
}

function buildSnapshot(view) {
  const info = {
    equip: {
      sets: view.sets,
      enchants: view.enchants,
      enchant_score: view.enchantScore,
    },
  };
  const hero = {
    class: view.heroClass,
    gear_bag: view.gearBag,
    beast_patrols: view.patrols,
    equip: view.equip,
    equip_summary: {
      equipped: view.equipped,
      total_mods: view.totalMods,
      sets: view.summarySets,
      score: view.summaryScore,
    },
    beasts: view.beasts,
    beast_out: positive(view.beastOut) ? view.beastOut : 0,
    beast_mods: view.beastMods,
    arms: {
      weapons: view.weapons,
      skills: view.skills,
      loadout: { weapons: view.equippedWeapons, skill: view.skill },
    },
    fight_mods: view.fightMods,
    sheet: { hp: view.hp },
    max_hp: view.maxHP,
    strength: view.strength,
    block: view.block,
    buffs: { jingang: { power: view.jingang }, longhu: { power: view.longhu } },
    cards: bounded(view.cards, 80),
    relic_bonuses: view.relics,
    meridian_summary: { mods: view.meridian },
    beast_bonds: { mods: view.bond },
    realm: view.realm,
    tribulation: {
      trials: view.trials,
      seal_hp: view.sealHP,
      seal_damage: view.sealDamage,
    },
  };
  return buildBaseline(hero, info);
}

function profile(build) {
  // EquipSummary.Score includes quality, enhancement and the fixed enchant
  // bonus. The weighted value of effective combat stats is a separate number.
  return {
    score: Number.isSafeInteger(build.score) ? build.score : null,
    mods: build.mods,
    modsScore: modsScore(build.mods),
    fits: gearBuildRatings(build.equipmentMods),
    sets: build.sets,
    style: build.style,
    resonance: build.resonance,
    beast: build.beast,
    companion: build.beastSetup?.kind ?? null,
    weapons: build.weapons,
    skill: build.skill,
  };
}

function comparePreset(preset, index, view, snapshot, current) {
  const { hero, beasts, byId } = snapshot;
  const missing = [];
  for (const slot of BUILD_SLOTS) {
    const id = preset.equip?.[slot];
    if (id != null && id !== 0 && byId.get(id)?.slot !== slot)
      missing.push(slot);
  }
  const blocker = buildPresetBlocker(preset, hero);
  const invalid = blocker != null;
  const patrolling = blocker === 'patrol';
  const beast = preset.beast ?? 0;
  const beastMissing = beast !== 0 && !patrolling && !beasts.has(beast);
  const unknown =
    !Array.isArray(view.weapons) ||
    !Array.isArray(view.skills) ||
    (beast !== 0 && !Array.isArray(view.beasts)) ||
    snapshot.partial;
  const complete = !invalid && !missing.length && !beastMissing && !unknown;
  const row = {
    index,
    name: buildPresetName(preset.name),
    missing,
    beastMissing,
    patrolling,
    invalid,
    unknown,
    complete,
  };
  if (invalid) return row;
  const build = profile(
    previewBuild(snapshot, {
      equip: preset.equip ?? {},
      beast,
      weapons: preset.weapons,
      skill: preset.skill,
    }),
  );
  const deltas = {};
  for (const stat of STATS) {
    const delta = build.mods[stat] - current.mods[stat];
    if (delta) deltas[stat] = delta;
  }
  return {
    ...row,
    ...build,
    deltas,
    delta: build.modsScore - current.modsScore,
  };
}

// Prefer the current gear's strongest archetype. Reject regressions in fit,
// effective stats or existing resonance. Only single swaps that cross a
// threshold belong here; general bag upgrades belong to GearAdvisorPanel.
function advice(snapshot, current, presets) {
  const { focus } = current;
  const { byId, beasts, partial, current: worn } = snapshot;
  const suggestions = [];
  const repair = presets.find(
    (p) => p.invalid || p.missing.length || p.beastMissing,
  );
  if (partial) suggestions.push({ kind: 'partial' });
  if (repair && !partial)
    suggestions.push({ kind: 'repair', index: repair.index });
  if (!partial) {
    const options = [];
    for (const p of presets) {
      if (p.complete)
        options.push({ kind: 'preset', index: p.index, build: p });
    }
    for (const gear of byId.values()) {
      const { element, id, slot } = gear;
      const count = current.counts[element];
      if ((count !== 1 && count !== 3) || worn.equip[slot] === id) continue;
      const equip = { ...worn.equip, [slot]: id };
      const next = previewBuild(snapshot, { equip });
      if (
        next.counts[element] !== count + 1 ||
        next.sets.length <= current.sets.length
      )
        continue;
      options.push({
        kind: 'set',
        slot,
        id,
        element: Math.abs(element),
        pieces: count + 1,
        build: profile(next),
      });
    }
    if (!current.resonance && current.sets.length) {
      for (const beast of beasts.values()) {
        const next = previewBuild(snapshot, { beast: beast.id });
        if (next.resonance)
          options.push({
            kind: 'beast',
            id: beast.id,
            species: beast.kind,
            build: profile(next),
          });
      }
    }
    for (const option of options) {
      const { build } = option;
      option.fit = focus
        ? build.fits.find((f) => f.key === focus.key).fit_pct - focus.fit_pct
        : 0;
      option.delta = build.modsScore - current.modsScore;
      option.resonance = Number(build.resonance) - Number(current.resonance);
    }
    options.sort(
      (a, b) => b.fit - a.fit || b.resonance - a.resonance || b.delta - a.delta,
    );
    const seen = new Set();
    for (const { build, ...option } of options) {
      if (
        option.fit < 0 ||
        option.resonance < 0 ||
        option.delta < 0 ||
        !(option.fit || option.resonance || option.delta) ||
        seen.has(option.kind)
      )
        continue;
      seen.add(option.kind);
      suggestions.push(option);
    }
  }
  if (current.unused) suggestions.push({ kind: current.unused });
  if (!suggestions.length)
    suggestions.push({
      kind: current.slots.every((s) => !s.id) ? 'empty' : 'keep',
    });
  return suggestions.slice(0, 3);
}

export function deriveBuildAdvisor(input) {
  const view = input?.hero
    ? buildAdvisorView(input)
    : input?.gear_bag ||
        input?.build_presets ||
        input?.equip_summary ||
        input?.arms ||
        input?.sheet ||
        input?.fight_mods ||
        input?.beast_out != null
      ? buildAdvisorView({ hero: input })
      : (input ?? {});
  const snapshot = buildSnapshot(view);
  const { hero, byId, rules } = snapshot;
  const build = previewBuild(snapshot);
  const current = profile(build);
  current.counts = build.counts;
  current.slots = BUILD_SLOTS.map((slot) => {
    const item = byId.get(build.equip[slot]);
    if (!item) return { slot };
    const mods = gearModsMap(item, rules);
    return {
      slot,
      id: item.id,
      element: item.element == null ? null : Math.abs(item.element),
      mods,
      value: modsScore(mods),
    };
  });
  current.focus = [...current.fits].sort((a, b) => b.fit_pct - a.fit_pct)[0];
  if (!current.focus.fit_pct) current.focus = null;
  // activeSetElementFromCounts keeps the first element when two pairs tie.
  const most = Math.max(...build.counts);
  current.activeElement = most >= 2 ? build.counts.indexOf(most) : -1;
  if (current.companion) current.beastMods = build.beastMods;
  current.stage = build.beastSetup?.stage || 0;
  current.progress = [];
  for (const [element, count] of build.counts.entries()) {
    if (!count) continue;
    const rule = rules.sets[element];
    for (const pieces of [2, 4]) {
      if (count < pieces - 1) continue;
      const mods = pieces === 2 ? rule.two : rule.four;
      const resonates =
        current.companion === 'hu' ||
        BEAST_ELEMENTS[current.companion] === element;
      current.progress.push({
        element,
        count,
        pieces,
        mods,
        value: modsScore(mods),
        active: count >= pieces,
        nearResonance:
          pieces === 2 && count === 1 && resonates && !current.resonance,
      });
    }
  }

  // doufa.Fight.fire / cast truncate cooldowns to whole frames. Reach only
  // affects melee attacks. Sword rain also uses piercing, even without a bow.
  const { haste, focus, reach, pierce } = current.mods;
  current.cooldowns = current.weapons.map((id) => {
    const weapon = content.weapons[id];
    return {
      id,
      frames: Math.max(4, div(weapon.cooldown * (100 - haste), 100)),
    };
  });
  if (current.skill) {
    const skill = skillOf({ skill: current.skill });
    current.cooldowns.push({
      id: current.skill,
      frames: div(skill.cooldown * (100 - focus), 100),
    });
  }
  if (current.weapons.length && current.skill) {
    const melee = current.weapons.filter(
      (id) => content.weapons[id].kind === 'melee',
    );
    if (reach && !melee.length) current.unused = 'reach';
    if (
      pierce &&
      melee.length === current.weapons.length &&
      current.skill !== 'sword_rain'
    )
      current.unused = 'pierce';
  }
  current.training = hero.cards.filter((c) => c?.up === true).length;

  const presets = [];
  for (const index of PRESET_SLOTS) {
    const preset = Array.isArray(view.presets) ? view.presets[index] : null;
    if (preset != null)
      presets.push(comparePreset(preset, index, view, snapshot, current));
  }
  return {
    current,
    presets,
    partial: snapshot.partial,
    suggestions: advice(snapshot, current, presets),
  };
}
