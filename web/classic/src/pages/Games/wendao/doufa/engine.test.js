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
  BTN_SWAP,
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

  test('supports whip, meteor_fall, shadow_step, and 2-phase array_warden deterministically with Go parity', () => {
    // whip: wide medium-long melee lash that deflects shots in its sweep
    const whipFight = createFight(21, {
      ...trialSetup('warrior', ['whip', 'sword'], 'quake', 'altar'),
      waves: [[{ foe: 'beetle', n: 1 }]],
    });
    expect(whipFight).not.toBeNull();
    for (let i = 0; i < 55; i++) step(whipFight, 0);
    whipFight.foes[0].x = whipFight.p.x + 7500;
    whipFight.foes[0].y = whipFight.p.y;
    const hp0 = whipFight.foes[0].hp;
    step(whipFight, pack(-1, 0, BTN_ATTACK));
    expect(whipFight.foes[0].hp).toBeLessThan(hp0);

    // meteor_fall: schedules 3 staggered AoE strikes that detonate after delay
    const meteorFight = createFight(23, {
      ...trialSetup('mage', ['whip'], 'meteor_fall', 'altar'),
      waves: [[{ foe: 'beetle', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(meteorFight, 0);
    meteorFight.foes[0].x = meteorFight.p.x + 12000;
    meteorFight.foes[0].y = meteorFight.p.y;
    meteorFight.foes[0].hp = 500;
    meteorFight.foes[0].maxHp = 500;
    step(meteorFight, pack(-1, -1, BTN_SKILL));
    expect(meteorFight.strikes).toHaveLength(3);
    let blasts = 0;
    for (let i = 0; i < 60 && meteorFight.strikes.length > 0; i++) {
      meteorFight.foes[0].x = meteorFight.strikes[0].x;
      meteorFight.foes[0].y = meteorFight.strikes[0].y;
      meteorFight.foes[0].kx = 0;
      meteorFight.foes[0].ky = 0;
      step(meteorFight, 0);
      blasts += meteorFight.events.filter((e) => e.k === 'meteor').length;
    }
    expect(blasts).toBe(3);
    expect(meteorFight.foes[0].hp).toBe(
      500 - 3 * content.skills.meteor_fall.damage,
    );

    // shadow_step: dash-through with invulnerability and multi-hit
    const shadowFight = createFight(29, {
      ...trialSetup('ranger', ['whip'], 'shadow_step', 'altar'),
      waves: [[{ foe: 'troll', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(shadowFight, 0);
    shadowFight.foes[0].x = shadowFight.p.x + 9000;
    shadowFight.foes[0].y = shadowFight.p.y;
    shadowFight.foes[0].cool = 999;
    const startX = shadowFight.p.x;
    step(shadowFight, pack(-1, 0, BTN_SKILL));
    expect(shadowFight.p.shadow).toBeGreaterThan(0);
    let slashes = 0;
    for (let i = 0; i < content.skills.shadow_step.ticks + 2; i++) {
      step(shadowFight, pack(-1, 0, 0));
      slashes += shadowFight.events.filter(
        (e) => e.k === 'shadow_slash',
      ).length;
    }
    expect(shadowFight.p.shadow).toBe(0);
    expect(shadowFight.p.x).toBeGreaterThan(startX + 10000);
    expect(slashes).toBe(content.skills.shadow_step.count);
    expect(shadowFight.taken).toBe(0);

    // Per-tick Go <-> JS bit-identical parity on array_warden (Phase 1 -> Phase 2 + array_node shield)
    const runScript = (seed, setup) => {
      const f = createFight(seed, setup);
      expect(f).not.toBeNull();
      for (let t = 0; t < 900 && !f.over; t++) {
        let move = 48;
        if (t >= 80) {
          if (t % 90 < 30) move = 0;
          else if (t % 90 < 60) move = 32;
          else move = 48;
        }
        let buttons = 0;
        if (t >= 52 && t % 2 === 0) buttons |= BTN_ATTACK;
        if (t >= 60 && t % 120 === 0) buttons |= BTN_SKILL;
        if (t >= 70 && t % 150 === 0) buttons |= BTN_DODGE;
        step(f, pack(move, -1, buttons));
      }
      return summary(f);
    };

    expect(
      runScript(20260401, {
        cls: 'mage',
        skill: 'meteor_fall',
        weapons: ['whip', 'talisman'],
        room: 'altar',
        waves: [[{ foe: 'array_warden', n: 1 }]],
        mods: { damage: 150, vigor: 300, regen: 80 },
      }),
    ).toEqual({
      tick: 508,
      hp: 335,
      mp: 9486,
      x: 40782,
      y: 4279,
      kills: 4,
      stones: 15,
      taken: 70,
      dealt: 1183,
      wave: 1,
      foes: 0,
      over: true,
      won: true,
      hash: 3773307719,
    });

    expect(
      runScript(20260402, {
        cls: 'ranger',
        skill: 'shadow_step',
        weapons: ['whip', 'flying_sword'],
        room: 'altar',
        waves: [[{ foe: 'array_warden', n: 1 }]],
        mods: { damage: 150, vigor: 300, regen: 80 },
      }),
    ).toEqual({
      tick: 645,
      hp: 304,
      mp: 10000,
      x: 49132,
      y: 4250,
      kills: 3,
      stones: 10,
      taken: 106,
      dealt: 1176,
      wave: 1,
      foes: 0,
      over: true,
      won: true,
      hash: 4197988183,
    });
  });

  test('supports active Spirit Beast companions (all 6 kinds + resonance) and mirror_cultivator with exact Go parity', () => {
    // Reject invalid beast setups.
    expect(
      createFight(1, {
        ...trialSetup('warrior'),
        beast: { kind: 'dragon', power: 20, stage: 0, resonance: false },
      }),
    ).toBeNull();
    expect(
      createFight(1, {
        ...trialSetup('warrior'),
        beast: { kind: 'baihu', power: 0, stage: 0, resonance: false },
      }),
    ).toBeNull();
    expect(
      createFight(1, {
        ...trialSetup('warrior'),
        beast: { kind: 'baihu', power: 201, stage: 0, resonance: false },
      }),
    ).toBeNull();
    expect(
      createFight(1, {
        ...trialSetup('warrior'),
        beast: { kind: 'baihu', power: 20, stage: 3, resonance: false },
      }),
    ).toBeNull();

    const runScript = (seed, setup) => {
      const f = createFight(seed, setup);
      expect(f).not.toBeNull();
      for (let t = 0; t < 720 && !f.over; t++) {
        let move = 48;
        if (t >= 70) {
          if (t % 90 < 30) move = 0;
          else if (t % 90 < 60) move = 32;
          else move = 48;
        }
        let buttons = 0;
        if (t >= 52 && t % 2 === 0) buttons |= BTN_ATTACK;
        if (t >= 60 && t % 120 === 0) buttons |= BTN_SKILL;
        if (t >= 75 && t % 150 === 0) buttons |= BTN_DODGE;
        step(f, pack(move, -1, buttons));
      }
      return summary(f);
    };

    const cases = [
      {
        name: 'baihu-res',
        seed: 20260501,
        setup: {
          cls: 'warrior',
          weapons: ['sword', 'talisman'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          mods: { damage: 80, vigor: 200 },
          beast: { kind: 'baihu', power: 60, stage: 2, resonance: true },
        },
        want: {
          tick: 317,
          hp: 299,
          mp: 5960,
          x: 38656,
          y: 4200,
          kills: 1,
          stones: 10,
          taken: 41,
          dealt: 421,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 901889449,
        },
      },
      {
        name: 'lu-heal',
        seed: 20260502,
        setup: {
          cls: 'mage',
          weapons: ['talisman', 'sword'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          hp: 60,
          mods: { damage: 80, vigor: 200 },
          beast: { kind: 'lu', power: 50, stage: 1, resonance: false },
        },
        want: {
          tick: 488,
          hp: 30,
          mp: 4650,
          x: 48602,
          y: 4279,
          kills: 1,
          stones: 10,
          taken: 70,
          dealt: 442,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 1868242545,
        },
      },
      {
        name: 'gui-res',
        seed: 20260503,
        setup: {
          cls: 'ranger',
          weapons: ['flying_sword', 'sword'],
          room: 'glade',
          waves: [
            [
              { foe: 'goblin', n: 3 },
              { foe: 'skeleton', n: 2 },
            ],
          ],
          mods: { vigor: 150 },
          beast: { kind: 'gui', power: 45, stage: 1, resonance: true },
        },
        want: {
          tick: 375,
          hp: 260,
          mp: 6020,
          x: 40390,
          y: 4220,
          kills: 5,
          stones: 2,
          taken: 14,
          dealt: 216,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 167536792,
        },
      },
      {
        name: 'que-fire',
        seed: 20260504,
        setup: {
          cls: 'mage',
          weapons: ['fan', 'sword'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          mods: { damage: 60, vigor: 200 },
          beast: { kind: 'que', power: 80, stage: 2, resonance: false },
        },
        want: {
          tick: 272,
          hp: 268,
          mp: 9090,
          x: 40782,
          y: 4279,
          kills: 1,
          stones: 10,
          taken: 37,
          dealt: 429,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 3162874066,
        },
      },
      {
        name: 'yuan-slam',
        seed: 20260505,
        setup: {
          cls: 'warrior',
          weapons: ['whip', 'sword'],
          room: 'glade',
          waves: [
            [
              { foe: 'beetle', n: 3 },
              { foe: 'goblin', n: 2 },
            ],
          ],
          mods: { vigor: 200 },
          beast: { kind: 'yuan', power: 70, stage: 0, resonance: true },
        },
        want: {
          tick: 720,
          hp: 340,
          mp: 6390,
          x: 40000,
          y: 4200,
          kills: 4,
          stones: 2,
          taken: 0,
          dealt: 338,
          wave: 1,
          foes: 1,
          over: false,
          won: false,
          hash: 490606242,
        },
      },
      {
        name: 'hu-slow',
        seed: 20260506,
        setup: {
          cls: 'ranger',
          weapons: ['flying_sword', 'whip'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          mods: { damage: 60, vigor: 200 },
          beast: { kind: 'hu', power: 90, stage: 2, resonance: true },
        },
        want: {
          tick: 262,
          hp: 281,
          mp: 6290,
          x: 40000,
          y: 4220,
          kills: 1,
          stones: 10,
          taken: 29,
          dealt: 429,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 1484738037,
        },
      },
      {
        name: 'mirror-solo',
        seed: 20260507,
        setup: {
          cls: 'warrior',
          skill: 'shadow_step',
          weapons: ['whip', 'sword'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          mods: { damage: 80, vigor: 200 },
        },
        want: {
          tick: 409,
          hp: 320,
          mp: 4280,
          x: 39274,
          y: 6072,
          kills: 1,
          stones: 10,
          taken: 20,
          dealt: 447,
          wave: 1,
          foes: 0,
          over: true,
          won: true,
          hash: 3229100856,
        },
      },
    ];

    for (const tc of cases) {
      expect({ name: tc.name, ...runScript(tc.seed, tc.setup) }).toEqual({
        name: tc.name,
        ...tc.want,
      });
    }
  });

  test('supports chakram, staff, sword_rain, void_nova, and leviathan with exact Go per-tick parity', () => {
    expect(content.weapon_pool).toContain('chakram');
    expect(content.weapon_pool).toContain('staff');

    // chakram fires twin piercing spread shots
    const chakramFight = createFight(
      61,
      trialSetup('ranger', ['chakram', 'staff'], 'sword_rain', 'frost'),
    );
    expect(chakramFight).not.toBeNull();
    step(chakramFight, pack(-1, 0, BTN_ATTACK));
    const chakramShots = chakramFight.shots.filter(
      (s) => !s.hostile && s.kind === 'chakram',
    );
    expect(chakramShots).toHaveLength(2);
    expect(chakramShots[0].pierce).toBe(2);
    expect(chakramShots[0].dmg).toBe(11);

    // staff sweeps wide melee arc and knocks foes back
    const staffFight = createFight(62, {
      ...trialSetup('warrior', ['staff', 'chakram'], 'void_nova', 'frost'),
      waves: [[{ foe: 'beetle', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(staffFight, 0);
    staffFight.foes[0].x = staffFight.p.x + 7800;
    staffFight.foes[0].y = staffFight.p.y;
    const staffHp0 = staffFight.foes[0].hp;
    step(staffFight, pack(-1, 0, BTN_ATTACK));
    expect(staffFight.foes[0].hp).toBe(staffHp0 - 28);
    expect(staffFight.foes[0].kx).toBeGreaterThan(0);

    // sword_rain launches 10 piercing spirit swords
    const rainFight = createFight(63, {
      ...trialSetup('ranger', ['chakram'], 'sword_rain', 'frost'),
      waves: [[{ foe: 'troll', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(rainFight, 0);
    step(rainFight, pack(-1, 0, BTN_SKILL));
    const blades = rainFight.shots.filter(
      (s) => !s.hostile && s.kind === 'sword_rain',
    );
    expect(blades).toHaveLength(10);
    expect(blades[0].pierce).toBe(1);
    expect(rainFight.events.some((e) => e.k === 'sword_rain')).toBe(true);

    // void_nova deals AoE damage, slows for 150 ticks, knocks back, and clears hostile shots
    const novaFight = createFight(64, {
      ...trialSetup('mage', ['staff'], 'void_nova', 'frost'),
      waves: [[{ foe: 'beetle', n: 1 }]],
    });
    for (let i = 0; i < 55; i++) step(novaFight, 0);
    novaFight.foes[0].x = novaFight.p.x + 12000;
    novaFight.foes[0].y = novaFight.p.y;
    novaFight.shots.push({
      id: 999,
      x: novaFight.p.x + 10000,
      y: novaFight.p.y,
      vx: -200,
      vy: 0,
      r: 700,
      a: 32,
      dmg: 10,
      hostile: true,
      life: 60,
      pierce: 0,
      hit: [],
      kind: 'leviathan',
      splash: 0,
      knock: 0,
      slow: 0,
    });
    step(novaFight, pack(-1, -1, BTN_SKILL));
    expect(novaFight.foes[0].hp).toBe(novaFight.foes[0].maxHp - 32);
    expect(novaFight.foes[0].slow).toBe(149);
    expect(novaFight.shots).toHaveLength(0);
    expect(novaFight.events.some((e) => e.k === 'void_nova')).toBe(true);

    // Go <-> JS per-tick hash identity across full Leviathan Phase 1 + Phase 2 battles
    const runScript = (seed, setup) => {
      const f = createFight(seed, setup);
      expect(f).not.toBeNull();
      for (let t = 0; t < 1100 && !f.over; t++) {
        let move = 48;
        if (t >= 70) {
          if (t % 90 < 30) move = 0;
          else if (t % 90 < 60) move = 32;
          else move = 48;
        }
        let buttons = 0;
        if (t >= 52 && t % 2 === 0) buttons |= BTN_ATTACK;
        if (t >= 60 && t % 120 === 0) buttons |= BTN_SKILL;
        if (t >= 75 && t % 150 === 0) buttons |= BTN_DODGE;
        if (t >= 180 && t % 180 === 0) buttons |= BTN_SWAP;
        step(f, pack(move, -1, buttons));
      }
      return summary(f);
    };

    expect(
      runScript(20260601, {
        cls: 'ranger',
        skill: 'sword_rain',
        weapons: ['chakram', 'staff'],
        room: 'frost',
        waves: [[{ foe: 'leviathan', n: 1 }]],
        mods: { damage: 120, vigor: 350, regen: 100 },
      }),
    ).toEqual({
      tick: 419,
      hp: 400,
      mp: 9800,
      x: 34566,
      y: 4220,
      kills: 5,
      stones: 11,
      taken: 60,
      dealt: 1427,
      wave: 1,
      foes: 0,
      over: true,
      won: true,
      hash: 746356393,
    });

    expect(
      runScript(20260602, {
        cls: 'warrior',
        skill: 'void_nova',
        weapons: ['staff', 'chakram'],
        room: 'frost',
        waves: [[{ foe: 'leviathan', n: 1 }]],
        mods: { damage: 120, vigor: 350, regen: 100 },
      }),
    ).toEqual({
      tick: 485,
      hp: 425,
      mp: 3580,
      x: 49375,
      y: 4200,
      kills: 5,
      stones: 10,
      taken: 89,
      dealt: 1398,
      wave: 1,
      foes: 0,
      over: true,
      won: true,
      hash: 633644914,
    });
  });

  test('tracks weapon/skill/beast damage breakdown, combo decay/reset, and training_dummy with exact Go parity', () => {
    expect(content.foes.training_dummy).toEqual({
      ai: 'dummy',
      hp: 50000,
      radius: 22,
      speed: 0,
      touch: 0,
      cooldown: 99999,
    });

    // training_dummy spawns at BossX/BossY, ignores knockback, never hurts player, and tracks combo decay.
    const f = createFight(701, {
      cls: 'warrior',
      skill: 'quake',
      weapons: ['staff', 'talisman'],
      room: 'altar',
      waves: [[{ foe: 'training_dummy', n: 1 }]],
      beast: { kind: 'yuan', power: 80, stage: 2, resonance: true },
    });
    expect(f).not.toBeNull();
    for (let i = 0; i < 50; i++) step(f, 0);
    expect(f.foes).toHaveLength(1);
    const dummy = f.foes[0];
    expect(dummy.kind).toBe('training_dummy');
    expect(dummy.x).toBe(f.bossX);
    expect(dummy.y).toBe(f.bossY);
    expect(dummy.hp).toBe(50000);

    f.p.x = dummy.x;
    f.p.y = dummy.y + 1000;
    f.p.face = 48;
    f.beast.cd = 1;
    step(f, pack(-1, 48, BTN_ATTACK | BTN_SKILL));
    expect(f.taken).toBe(0);
    expect(dummy.x).toBe(f.bossX);
    expect(dummy.y).toBe(f.bossY);
    expect(dummy.kx).toBe(0);
    expect(dummy.ky).toBe(0);
    expect(f.weaponDmg).toBeGreaterThan(0);
    expect(f.skillDmg).toBeGreaterThan(0);
    expect(f.beastDmg).toBeGreaterThan(0);
    expect(f.weaponDmg + f.skillDmg + f.beastDmg).toBe(f.dealt);
    expect(f.hits).toBe(3);
    expect(f.combo).toBe(3);
    expect(f.peakCombo).toBe(3);

    // 119 idle ticks keeps combo alive; 120th idle tick resets combo to 0.
    for (let i = 0; i < 119; i++) {
      f.beast.cd = 999;
      step(f, 0);
    }
    expect(f.combo).toBe(3);
    f.beast.cd = 999;
    step(f, 0);
    expect(f.combo).toBe(0);
    expect(f.peakCombo).toBe(3);

    // Go <-> JS bit-identical telemetry parity on 30-second training_dummy rotation & live boss combat.
    const run = (seed, setup, ticks) => {
      const fight = createFight(seed, setup);
      expect(fight).not.toBeNull();
      for (let t = 0; t < ticks && !fight.over; t++) {
        let move = 48;
        if (t >= 70) {
          if (t % 90 < 30) move = 0;
          else if (t % 90 < 60) move = 32;
          else move = 48;
        }
        let buttons = 0;
        if (t >= 52 && t % 2 === 0) buttons |= BTN_ATTACK;
        if (t >= 60 && t % 120 === 0) buttons |= BTN_SKILL;
        if (t >= 180 && t % 180 === 0) buttons |= BTN_SWAP;
        step(fight, pack(move, -1, buttons));
      }
      expect(fight.weaponDmg + fight.skillDmg + fight.beastDmg).toBe(
        fight.dealt,
      );
      return {
        summary: summary(fight),
        weaponDmg: fight.weaponDmg,
        skillDmg: fight.skillDmg,
        beastDmg: fight.beastDmg,
        hits: fight.hits,
        combo: fight.combo,
        peakCombo: fight.peakCombo,
      };
    };

    expect(
      run(
        20260701,
        {
          cls: 'ranger',
          skill: 'sword_rain',
          weapons: ['chakram', 'staff'],
          room: 'altar',
          waves: [[{ foe: 'training_dummy', n: 1 }]],
          mods: { damage: 60, haste: 20, regen: 80 },
          beast: { kind: 'baihu', power: 80, stage: 2, resonance: true },
        },
        30 * 60,
      ),
    ).toEqual({
      summary: {
        tick: 1800,
        hp: 110,
        mp: 9614,
        x: 40000,
        y: 4200,
        kills: 0,
        stones: 0,
        taken: 0,
        dealt: 1224,
        wave: 1,
        foes: 1,
        over: false,
        won: false,
        hash: 3927406084,
      },
      weaponDmg: 136,
      skillDmg: 640,
      beastDmg: 448,
      hits: 47,
      combo: 1,
      peakCombo: 17,
    });

    expect(
      run(
        20260702,
        {
          cls: 'mage',
          skill: 'meteor_fall',
          weapons: ['whip', 'talisman'],
          room: 'altar',
          waves: [[{ foe: 'mirror_cultivator', n: 1 }]],
          mods: { damage: 80, vigor: 200, regen: 60 },
          beast: { kind: 'yuan', power: 70, stage: 1, resonance: true },
        },
        720,
      ),
    ).toEqual({
      summary: {
        tick: 161,
        hp: 284,
        mp: 9640,
        x: 40000,
        y: 4296,
        kills: 1,
        stones: 10,
        taken: 21,
        dealt: 438,
        wave: 1,
        foes: 0,
        over: true,
        won: true,
        hash: 2190886173,
      },
      weaponDmg: 210,
      skillDmg: 172,
      beastDmg: 56,
      hits: 10,
      combo: 5,
      peakCombo: 5,
    });
  });

  test('rejects an unknown class or room', () => {
    expect(
      createFight(1, { ...trialSetup('warrior'), cls: 'monk' }),
    ).toBeNull();
    expect(
      createFight(1, { ...trialSetup('warrior'), room: 'cave' }),
    ).toBeNull();
    expect(
      createFight(1, { ...trialSetup('warrior'), weapons: ['bow'] }),
    ).toBeNull();
  });
});
