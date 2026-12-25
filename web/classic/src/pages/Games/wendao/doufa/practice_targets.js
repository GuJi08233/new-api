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

import { FPS, trialSetup } from './engine';

export const PRACTICE_DURATION_TICKS = 30 * FPS;

// 只数实际受击事件。一次重击只算一次，身法无敌与护体抵挡都不算。
export function countPracticeHitsTaken(events) {
  let hits = 0;
  for (const event of events) {
    if (event.k === 'hurt') hits++;
  }
  return hits;
}

export const getPracticeTargets = (t) => [
  {
    id: 'training_dummy',
    target: 'dummy',
    name: t('wendao.practiceTarget.dummy'),
    desc: t('wendao.practiceTarget.dummyDesc'),
    waves: [[{ foe: 'training_dummy', n: 1 }]],
  },
  {
    id: 'armored',
    target: 'armored',
    name: t('wendao.practiceTarget.armored'),
    desc: t('wendao.practiceTarget.armoredDesc'),
    waves: [[{ foe: 'array_warden', n: 1 }]],
  },
  {
    id: 'swarm',
    target: 'swarm',
    name: t('wendao.practiceTarget.swarm'),
    desc: t('wendao.practiceTarget.swarmDesc'),
    waves: [
      [
        { foe: 'werewolf', n: 4 },
        { foe: 'void_walker', n: 4 },
      ],
    ],
  },
];

export function buildPracticeSetup({
  encounter,
  cls,
  weapons,
  skill,
  room,
  heroProfile,
  hpScale = 100,
  dmgScale = 100,
}) {
  const setup = trialSetup(
    cls,
    weapons,
    skill,
    room || 'altar',
    encounter.waves,
  );
  if (encounter.target) {
    setup.practiceTarget = encounter.target;
  } else if (hpScale !== 100 || dmgScale !== 100) {
    setup.scale = { hp: hpScale, dmg: dmgScale };
  }
  if (heroProfile) {
    setup.mods = heroProfile.mods;
    if (heroProfile.beast) setup.beast = heroProfile.beast;
  }
  return setup;
}
