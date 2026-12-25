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

import { expect, test } from 'bun:test';
import {
  diffBuildSnapshots,
  evaluateBuild,
  workbenchGearScore,
} from '../journey/build_workbench';

test('enhancement scales only the affixes and the enchant is scored exactly once', () => {
  const robe = {
    id: 3,
    slot: 'robe',
    quality: 1,
    enhance: 2,
    enchant: 'guard',
    base: { stat: 'vigor', val: 13 },
    affixes: [{ stat: 'damage', val: 4 }],
  };
  const info = {
    equip: {
      enchant_score: 19,
      enchants: [{ key: 'guard', mods: { vigor: 21 } }],
    },
  };
  // 40 quality + 40 enhancement + 16 vigor + 5*4 damage + 19 enchant.
  for (const gear of [robe, { ...robe, score: 135 }]) {
    const hero = { gear_bag: [gear] };
    const preview = evaluateBuild(hero, { equip: { robe: 3 } }, info);
    expect(workbenchGearScore(gear, info.equip)).toBe(135);
    expect(diffBuildSnapshots(evaluateBuild(hero), preview)).toMatchObject({
      deltaScore: 135,
      deltaHP: 37,
      deltaDmgPct: 5,
    });
  }
});

test('sheet bonuses reach the beast with partial awakening rules and only unlocked seals count', () => {
  const hero = {
    realm: 1,
    tribulation: {
      trials: [{ seal: {} }, { seal: {} }],
      seal_hp: 15,
      seal_damage: 2,
    },
    sheet: {
      meridian: { mods: { damage: 4 }, beast_pct: 15 },
      beast_bond: { mods: { vigor: 15 }, power_pct: 10 },
    },
    beasts: [
      {
        id: 2,
        kind: 'gui',
        stage: 2,
        power: 14,
        awaken: 3,
        mods: { vigor: 14, ward: 1 },
      },
    ],
  };
  const preview = evaluateBuild(
    hero,
    { beast: 2 },
    { beast: { awaken_power_pct: [0] } },
  );
  // Base 10, awakening 40%, meridians 15% and bonds 10%, rounded once.
  expect(preview.beastSetup.power).toBe(17);
  expect(preview.mods).toMatchObject({ damage: 6, vigor: 44, ward: 1 });
  expect(diffBuildSnapshots(evaluateBuild(hero), preview)).toMatchObject({
    deltaHP: 14,
    deltaWard: 1,
    deltaDmgPct: 0,
  });
});

test('a malformed affix cannot mask a valid roll or make the score or deltas non-finite', () => {
  const hero = {
    gear_bag: [
      {
        id: 1,
        slot: 'robe',
        base: { stat: 'vigor', val: '-' },
        affixes: [
          { stat: 'vigor', val: '12' },
          { stat: 'vigor', val: 8 },
        ],
      },
    ],
    meridian_summary: { mods: { speed: 'invalid', damage: '5' } },
    beast_bonds: { mods: { damage: 3 } },
  };
  const current = evaluateBuild(hero);
  const candidate = evaluateBuild(hero, { equip: { robe: 1 } });
  expect(candidate.mods).toMatchObject({ vigor: 20, speed: 0, damage: 8 });
  expect(diffBuildSnapshots(current, candidate)).toMatchObject({
    deltaHP: 20,
    deltaScore: 40,
    deltaSpeedPct: 0,
  });
});
