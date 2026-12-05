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

import { describe, expect, test } from 'bun:test';
import golden from '../../../../../../../pkg/doufa/testdata/golden.json';
import goContent from '../../../../../../../pkg/doufa/content.json';
import {
  BTN_ATTACK,
  BTN_DODGE,
  BTN_SKILL,
  content,
  createFight,
  decodeInputs,
  encodeInputs,
  pack,
  skillOf,
  step,
  summary,
  trialSetup,
} from './engine';

// 黄金回放是这份规则跑出来、Go 重放核对过的记录：改了规则而记录没重新生成(或 Go 没跟着改)，这里或 Go 的测试会失败。
describe('doufa engine', () => {
  test('replays every golden record to the same summary and per-tick hash', () => {
    expect(golden.length).toBeGreaterThan(0);
    for (const record of golden) {
      const fight = createFight(record.seed, record.setup);
      expect(fight).not.toBeNull();
      for (const input of decodeInputs(record.inputs)) step(fight, input);
      expect({ name: record.name, ...summary(fight) }).toEqual({
        name: record.name,
        ...record.summary,
      });
    }
  });

  test('reads the same content as the server', () => {
    expect(content).toEqual(goContent);
  });

  test('round-trips inputs through the transfer format', () => {
    const inputs = [
      0,
      0,
      0,
      pack(3, -1, BTN_ATTACK),
      pack(3, -1, BTN_ATTACK),
      pack(63, 12, BTN_ATTACK | BTN_DODGE),
      0,
    ];
    expect(decodeInputs(encodeInputs(inputs))).toEqual(inputs);
    expect(encodeInputs([])).toBe('');
  });

  test('swaps the class skill when the setup names one', () => {
    const cast = (skill) => {
      const fight = createFight(5, { ...trialSetup('warrior'), skill });
      expect(fight).not.toBeNull();
      step(fight, pack(-1, -1, BTN_SKILL));
      return fight;
    };
    expect(cast(undefined).p.skill.kind).toBe('quake');
    const nova = cast('nova');
    expect(nova.p.skill.kind).toBe('nova');
    expect(nova.p.cls).toBe('warrior');
    expect(
      nova.shots.filter((s) => !s.hostile && s.kind === 'fire'),
    ).toHaveLength(content.classes.mage.skill.count);
    expect(cast('blades').p.blades).toBeGreaterThan(0);
    expect(skillOf(trialSetup('ranger')).kind).toBe('blades');
    expect(
      createFight(1, { ...trialSetup('warrior'), skill: 'teleport' }),
    ).toBeNull();
  });

  test('trialSetup supports custom practice weapons and spells while defaulting cleanly', () => {
    const def = trialSetup('warrior');
    expect(def.weapons).toEqual(content.classes.warrior.weapons);
    expect(def.skill).toBeUndefined();

    const custom = trialSetup('warrior', ['spear', 'thunder'], 'blades');
    expect(custom.weapons).toEqual(['spear', 'thunder']);
    expect(custom.skill).toBe('blades');
    const fight = createFight(9, custom);
    expect(fight).not.toBeNull();
    expect(fight.p.weapons).toEqual(['spear', 'thunder']);
    expect(fight.p.skill.kind).toBe('blades');

    const sameSkill = trialSetup('mage', ['thunder'], 'nova');
    expect(sameSkill.weapons).toEqual(['thunder']);
    expect(sameSkill.skill).toBeUndefined();
  });

  test('supports new weapons, skills, and room biomes deterministically', () => {
    for (const room of ['bamboo', 'altar', 'frost']) {
      const f = createFight(
        7,
        trialSetup('warrior', ['halberd', 'bell'], 'frost_ring', room),
      );
      expect(f).not.toBeNull();
      expect(f.room).toBe(room);
    }

    // fan fires 5 knockback wind shots
    const fanFight = createFight(
      11,
      trialSetup('mage', ['fan'], 'thunder_seal'),
    );
    expect(fanFight).not.toBeNull();
    step(fanFight, pack(-1, 0, BTN_ATTACK));
    const fanShots = fanFight.shots.filter(
      (s) => !s.hostile && s.kind === 'fan',
    );
    expect(fanShots).toHaveLength(content.weapons.fan.count);
    expect(fanShots[0].knock).toBe(content.weapons.fan.knock);

    // frost_ring hits, slows nearby foes, and emits frost event
    const frostFight = createFight(13, {
      ...trialSetup('warrior', ['bell'], 'frost_ring'),
      waves: [[{ foe: 'slime', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(frostFight, 0);
    expect(frostFight.foes.length).toBe(1);
    frostFight.foes[0].x = frostFight.p.x + 2000;
    frostFight.foes[0].y = frostFight.p.y;
    step(frostFight, pack(-1, -1, BTN_SKILL));
    expect(frostFight.events.some((e) => e.k === 'frost')).toBe(true);
    expect(frostFight.foes[0].slow).toBe(content.skills.frost_ring.ticks - 1);

    // thunder_seal strikes closest foes with splash
    const thunderFight = createFight(17, {
      ...trialSetup('mage', ['fan'], 'thunder_seal'),
      waves: [[{ foe: 'slime', n: 2 }]],
    });
    for (let i = 0; i < 55; i++) step(thunderFight, 0);
    thunderFight.foes[0].x = thunderFight.p.x + 3000;
    thunderFight.foes[0].y = thunderFight.p.y;
    thunderFight.foes[1].x = thunderFight.p.x + 5000;
    thunderFight.foes[1].y = thunderFight.p.y;
    step(thunderFight, pack(-1, -1, BTN_SKILL));
    expect(thunderFight.events.some((e) => e.k === 'strike')).toBe(true);
    expect(thunderFight.dealt).toBeGreaterThan(0);

    // lotus_ward heals, grants ward, and emits lotus event
    const lotusFight = createFight(19, {
      ...trialSetup('ranger', ['halberd'], 'lotus_ward'),
      hp: 50,
    });
    step(lotusFight, pack(-1, -1, BTN_SKILL));
    expect(lotusFight.events.some((e) => e.k === 'lotus')).toBe(true);
    expect(lotusFight.p.hp).toBeGreaterThan(50);
    expect(lotusFight.p.ward).toBe(1);
  });

  test('rejects an unknown class or room', () => {
    expect(
      createFight(1, { ...trialSetup('warrior'), cls: 'monk' }),
    ).toBeNull();
    expect(
      createFight(1, { ...trialSetup('warrior'), room: 'cave' }),
    ).toBeNull();
    expect(
      createFight(1, { ...trialSetup('warrior'), weapons: ['whip'] }),
    ).toBeNull();
  });
});
