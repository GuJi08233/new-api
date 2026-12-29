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

import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import ja from '../../../../i18n/locales/ja.json';
import ru from '../../../../i18n/locales/ru.json';
import vi from '../../../../i18n/locales/vi.json';
import traditional from '../../../../i18n/locales/zh-TW.json';
import TowerClimbAdvisor from './TowerClimbAdvisor';
import { analyzeTowerClimb } from './tower_advisor';

const info = {
  companion_max: 2,
  beast: { feeds_per_day: 6 },
  tower: {
    affixes: [
      { key: 'ember_storm', dmg_bonus: 20, hero_mods: { damage: 15 } },
      { key: 'swift_tide', dmg_bonus: 15, hero_mods: { speed: 12, dodge: 10 } },
      { key: 'iron_bastion', hp_bonus: 25, hero_mods: { ward: 1, vigor: 25 } },
    ],
  },
};
const second = {
  floor: 2,
  kind: 'combat',
  enemies: ['abyss_guard', 'void_walker'],
  hp: 220,
  dmg: 165,
  affixes: ['swift_tide', 'iron_bastion'],
};
const boss = {
  floor: 5,
  kind: 'boss',
  boss: true,
  enemies: ['flame_lord'],
  hp: 287,
  dmg: 207,
};
const tower = {
  unlocked: true,
  week: '2026-W52',
  floor: 1,
  best_floor: 45,
  total_clear: 50,
  affixes: second.affixes,
  next_floor: second,
  ladder: [
    { ...boss, floor: 10, enemies: ['abyss_drake'] },
    { ...second, floor: 1, hp: 197, dmg: 151 },
    { ...second, floor: 3, hp: 242, dmg: 179 },
    second,
    boss,
  ],
  milestones: [
    { tier: 3, floor: 5, claimed: false, claimable: false },
    { tier: 1, floor: 1, claimed: false, claimable: true },
    { tier: 2, floor: 3, claimed: false, claimable: false },
  ],
};
const hero = {
  tower,
  class: 'warrior',
  realm: 3,
  fight_max_hp: 200,
  fight_mods: { damage: 20, vigor: 60, ward: 1, haste: 10 },
  arms: {
    weapons: ['spear', 'sword', 'talisman'],
    skills: ['quake', 'lotus_ward'],
    loadout: { weapons: ['sword', 'talisman'], skill: 'quake' },
  },
  relics: ['warrior_heart', 'iron_plate'],
  worn: ['warrior_heart'],
  relic_slots: 5,
  companions: [
    { id: 3, ready: true, damage_pct: 5, hp: 9 },
    { id: 6, ready: false, damage_pct: 9, hp: 17 },
  ],
  beasts: [
    {
      id: 1,
      kind: 'baihu',
      element: 0,
      level: 8,
      cap: 10,
      fed_today: 0,
      resonance: true,
      skill_cd: 270,
      power: 12,
      mods: { damage: 5, haste: 8 },
    },
  ],
  beast_out: 1,
  beast_mods: { damage: 5, haste: 8 },
  beast_resonance: true,
  potion_slots: 3,
  potions: { heal: 1, fire: 1, iron: 2, strength: 3, weakness: 2 },
  equip_summary: {
    equipped: {
      weapon_charm: { id: 1, slot: 'weapon_charm', element: 0 },
      robe: { id: 2, slot: 'robe', element: 0 },
      pendant: { id: 3, slot: 'pendant', element: 2 },
      boots: { id: 4, slot: 'boots', element: 2 },
    },
    active_element: 0,
    score: 102,
    sets: [
      { element: 0, pieces: 2, count: 2 },
      { element: 2, pieces: 2, count: 2 },
    ],
    total_mods: { damage: 10, vigor: 30 },
  },
};

test('按本周快照合并下一战、最近的未达标冲层箱和首领，不以历史纪录或阶梯末端推断上限', () => {
  const original = structuredClone(hero);
  const result = analyzeTowerClimb(hero, info, [3, 6]);
  expect(result).toMatchObject({
    status: 'ready',
    floor: 1,
    best: 45,
    total: 50,
    last: { floor: 1, hpScale: 197, damageScale: 151 },
    claim: 1,
    chest: { floor: 3, remaining: 2 },
  });
  expect(result.targets.map((t) => [t.floor, t.chest, t.boss])).toEqual([
    [2, false, false],
    [3, true, false],
    [5, false, true],
  ]);
  expect(hero).toEqual(original);

  const merged = analyzeTowerClimb(
    {
      ...hero,
      tower: {
        ...tower,
        floor: 4,
        next_floor: boss,
        milestones: [
          { tier: 1, floor: 1, claimed: true, claimable: true },
          { tier: 2, floor: 3, claimed: false, claimable: false },
          { tier: 3, floor: 5, claimed: false, claimable: false },
        ],
      },
    },
    info,
  );
  expect(merged.claim).toBeUndefined();
  expect(merged.targets).toHaveLength(1);
  expect(merged.targets[0]).toMatchObject({
    floor: 5,
    boss: true,
    chest: true,
  });
  expect(merged.chest.remaining).toBe(1);
});

test('战斗属性只叠加当场加成，按丹符槽序和已选可用弟子计算，按两波逐只截断生命', () => {
  const { player, targets, actions } = analyzeTowerClimb(hero, info, [3, 3, 6]);
  expect(player).toMatchObject({
    hp: 254,
    ward: 3,
    damage: 40,
    weakness: 0,
    skill: 'quake',
    worn: ['warrior_heart'],
    canAddAlly: false,
  });
  expect(player.weapons[0]).toMatchObject({
    id: 'sword',
    hit: 25,
    volley: 25,
    cooldown: 16,
    dps: 93.75,
  });
  expect(player.weapons[1]).toMatchObject({
    hit: 11,
    volley: 33,
    cooldown: 19,
  });
  // 3 × 132 + 3 × (132 + 70), then 3 × 172 + 2870 on the boss floor.
  expect(targets[0]).toMatchObject({
    totalHP: 1002,
    peak: 23,
    seconds: 11,
    survives: 14,
    slow: false,
  });
  expect(targets[2]).toMatchObject({
    totalHP: 3386,
    peak: 37,
    seconds: 37,
    survives: 9,
    slow: true,
  });
  expect(actions).toEqual(['swap', 'relic', 'set']);
  expect(analyzeTowerClimb(hero, info).actions[0]).toBe('team');
});

test('生命只增加剩余容量，丹符虚弱按次向下取整，护心与增伤封顶', () => {
  const result = analyzeTowerClimb(
    {
      ...hero,
      fight_max_hp: 635,
      fight_mods: { vigor: 495, damage: 298, ward: 5, haste: 80 },
      potions: { swift: 1, weakness: 3 },
    },
    info,
    [3],
  );
  expect(result.player).toMatchObject({
    hp: 640,
    damage: 300,
    ward: 5,
    weakness: 2,
  });
  expect(result.player.weapons[0]).toMatchObject({
    id: 'sword',
    hit: 72,
    cooldown: 4,
    dps: 1080,
  });
  expect(result.targets[2]).toMatchObject({ damageScale: 207, peak: 30 });
});

test('恰好致死的一击不能算扛住，检查已解锁法术，先给能立刻执行的建议', () => {
  const weak = {
    tower: { ...tower, floor: 4, next_floor: boss, affixes: [] },
    fight_max_hp: 185,
    fight_mods: {},
    arms: hero.arms,
    beasts: [
      { id: 1, kind: 'baihu', hatch: 1800000000 },
      { id: 2, kind: 'gui', power: 50 },
      { id: 3, kind: 'lu' },
    ],
    beast_patrols: [{ beast_id: 2 }],
    beast_out: 2,
    beast_mods: { ward: 2 },
  };
  const result = analyzeTowerClimb(weak, info);
  expect(result.current).toBeNull();
  expect(result.top.kind).toBe('lu');
  expect(result.targets[0]).toMatchObject({
    survives: 4,
    fragile: true,
    slow: true,
  });
  expect(result.actions).toEqual(['deploy', 'shield', 'swap']);
  const safe = analyzeTowerClimb({ ...weak, fight_max_hp: 186 }, info);
  expect(safe.targets[0]).toMatchObject({ survives: 5, fragile: false });
  expect(safe.actions).not.toContain('shield');
});

test('金行零值、双套、四件套和灵兽共鸣按视图判断，推演不改变敌我伤害', () => {
  const first = analyzeTowerClimb(hero, info);
  expect(first.gear).toMatchObject({
    pieces: 2,
    element: 0,
    score: 102,
    empty: [],
    sets: [
      { element: 0, pieces: 2 },
      { element: 2, pieces: 2 },
    ],
  });
  const full = analyzeTowerClimb(
    {
      ...hero,
      relics: hero.worn,
      equip_summary: {
        ...hero.equip_summary,
        equipped: Object.fromEntries(
          Object.entries(hero.equip_summary.equipped).map(([slot, item]) => [
            slot,
            { ...item, element: 1 },
          ]),
        ),
        active_element: 1,
        sets: [
          { element: 1, count: 4, pieces: 2 },
          { element: 1, count: 4, pieces: 4 },
        ],
      },
      beasts: [{ ...hero.beasts[0], resonance: false }],
      beast_resonance: false,
    },
    info,
    [3],
  );
  expect(full.gear.pieces).toBe(4);
  expect(full.gear.sets).toEqual([{ element: 1, pieces: 4 }]);
  expect(full.player.weapons).toEqual(
    analyzeTowerClimb(hero, info, [3]).player.weapons,
  );
  expect(full.targets[0].peak).toBe(first.targets[0].peak);
  expect(full.actions).toEqual(['swap', 'resonate', 'feed']);
});

test('未开放、登顶、过期层号及残缺资料都保守退化，空配装不给出虚构秒伤', () => {
  expect(analyzeTowerClimb(null).status).toBe('locked');
  expect(analyzeTowerClimb({ tower: { unlocked: false } }).status).toBe(
    'locked',
  );
  expect(
    analyzeTowerClimb({ tower: { ...tower, next_floor: null } }).status,
  ).toBe('unavailable');
  expect(
    analyzeTowerClimb({
      tower: {
        unlocked: true,
        week: tower.week,
        completed: true,
        floor: Number('368934881474191029'),
      },
    }).status,
  ).toBe('complete');
  for (const floor of [
    -1,
    NaN,
    Infinity,
    0,
    5,
    '1',
    null,
    {},
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(analyzeTowerClimb({ tower: { ...tower, floor } }).status).toBe(
      'unavailable',
    );
  }
  const bare = analyzeTowerClimb({ tower });
  expect(bare.current).toBeNull();
  expect(bare.gear.sets).toEqual([]);
  expect(bare.targets[0].seconds).toBeUndefined();
  expect(bare.targets[0].survives).toBeUndefined();
  expect(bare.actions).toEqual(['equip', 'pair']);
});

// 2026-W34 Hero.View snapshot and the corresponding HeroApply("tower")
// setup. Heal and fire leave room for only one weakness potion.
const warden = {
  ...hero,
  tower: {
    unlocked: true,
    week: '2026-W34',
    floor: 24,
    best_floor: 95,
    total_clear: 0,
    next_floor: {
      ...boss,
      floor: 25,
      hp: 590,
      dmg: 567,
      enemies: ['array_warden'],
      affixes: ['ember_storm', 'swift_tide'],
    },
  },
  fight_max_hp: 230,
  fight_mods: { damage: 15, vigor: 90, reach: 8 },
  companions: [{ id: 8, ready: true, damage_pct: 5, hp: 9 }],
  potions: { fire: 1, heal: 1, weakness: 3 },
  beasts: [{ id: 1, kind: 'baihu', level: 8, resonance: false, skill_cd: 300 }],
  beast_mods: { damage: 2, haste: 5 },
  beast_resonance: false,
  equip_summary: { active_element: -1, equipped: {}, sets: [], score: 0 },
};

test('守阵古尊半血阵眼减伤与虚弱倍率分开核算，周词缀只加一次', () => {
  const { player, targets } = analyzeTowerClimb(warden, info, [8]);
  expect(player).toMatchObject({ hp: 259, damage: 47, ward: 0, weakness: 1 });
  expect(player.weapons[0].hit).toBe(26);
  expect(targets[0]).toMatchObject({
    floor: 25,
    totalHP: 7257,
    peak: 91,
    damageScale: 567,
    effectiveDamageScale: 510,
    groups: [
      { id: 'abyss_guard', count: 3, hp: 354, damage: 71 },
      { id: 'array_warden', count: 1, hp: 6195, damage: 91 },
    ],
    shield: { nodes: 2, each: 25, reduction: 50 },
  });
});

test('六位轮值首领的满倍率血量和单次最高伤害含首波，镜像层重击来自幽冥卫', () => {
  for (const [floor, id, hp, peak] of [
    [5, 'flame_lord', 10000, 180],
    [10, 'abyss_drake', 9500, 180],
    [15, 'fox_emperor', 10500, 170],
    [20, 'patriarch', 12500, 200],
    [25, 'array_warden', 10500, 180],
    [30, 'mirror_cultivator', 4200, 140],
  ]) {
    const next = { ...boss, floor, enemies: [id], hp: 1000, dmg: 1000 };
    const report = analyzeTowerClimb(
      {
        ...hero,
        tower: {
          ...tower,
          floor: floor - 1,
          next_floor: next,
          ladder: [],
        },
      },
      info,
    );
    expect(report.targets[0]).toMatchObject({ totalHP: hp + 1800, peak });
    expect(Boolean(report.targets[0].shield)).toBe(id === 'array_warden');
  }
});

test('新周按第 1 层重新计算，不拿旧周战斗、历史层数或畸形奖励推断可领取', () => {
  const fresh = {
    ...tower,
    week: '2027-W01',
    floor: 0,
    next_floor: tower.ladder[1],
    ends: 200,
    milestones: [
      { tier: 1, floor: 1, claimed: false, claimable: true },
      { tier: 2, floor: 4, claimable: true },
      { tier: 3, floor: 5, claimed: 'false', claimable: true },
    ],
  };
  const view = { ...hero, tower: fresh, now: 199 };
  const report = analyzeTowerClimb(view, info);
  expect(report.last).toBeUndefined();
  expect(report.targets[0]).toMatchObject({ floor: 1, chest: true });
  expect(report.claim).toBeUndefined();
  expect(report.chest).toEqual({ floor: 1, remaining: 1 });
  expect(analyzeTowerClimb({ ...view, now: 200 }, info).status).toBe(
    'unavailable',
  );
  expect(
    analyzeTowerClimb({ ...view, battle: { tower_floor: 1 } }, info).status,
  ).toBe('unavailable');
  for (const week of ['', '2027-W00', '2027-W54', false, {}])
    expect(analyzeTowerClimb({ tower: { ...fresh, week } }, info).status).toBe(
      'unavailable',
    );
});

test('异常加成不生成虚假伤害或承伤，损坏的第一把神兵不会让副手充当主手', () => {
  const partial = analyzeTowerClimb(
    {
      ...hero,
      fight_mods: { ward: '2', damage: -3, vigor: Infinity },
      companions: [null, ...hero.companions],
      potions: { weakness: '3' },
    },
    info,
  );
  expect(partial.player).toMatchObject({
    damage: null,
    hp: null,
    ward: null,
    weakness: 0,
  });
  expect(partial.targets[0].survives).toBeUndefined();
  expect(partial.targets[0].seconds).toBeUndefined();
  const broken = analyzeTowerClimb(
    {
      ...hero,
      arms: {
        loadout: {
          weapons: ['__proto__', 'sword'],
        },
      },
    },
    info,
  );
  expect(broken.targets[0].seconds).toBeUndefined();
  expect(analyzeTowerClimb(hero, {}).player.hp).toBeNull();
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    resources: { 'zh-CN': zh, en, fr, ja, ru, vi, 'zh-TW': traditional },
    interpolation: { escapeValue: false },
  });
});
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
function renderPanel(data, team) {
  const { class: heroClass, ...view } = data;
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TowerClimbAdvisor
        {...view}
        heroClass={heroClass}
        team={team}
        info={info}
      />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(panel);
    else tree = create(panel);
  });
  return tree.root;
}
function text(node) {
  return typeof node === 'string' ? node : node.children.map(text).join('');
}

test('折叠时跳过战力计算，父级秒刷不重绘，随行改变时重新比较，点击只切换本地展示', () => {
  let reads = 0;
  const data = {
    ...hero,
    fight_mods: {
      ...hero.fight_mods,
      get damage() {
        reads++;
        return 20;
      },
    },
  };
  const team = [];
  const root = renderPanel(data, team);
  const button = root.findByType('button');
  expect(button.props['aria-expanded']).toBe(false);
  expect(reads).toBe(0);
  act(() => button.props.onClick());
  expect(reads).toBeGreaterThan(0);
  const previous = reads;
  const section = root.findByType('section').props;
  renderPanel({ ...data }, team);
  expect(root.findByType('section').props).toBe(section);
  expect(reads).toBe(previous);
  expect(text(root)).toContain('245');
  renderPanel(data, [3]);
  const report = text(root);
  expect(report).toContain('254');
  expect(report).toContain('赤炎魔君');
  expect(report).not.toMatch(/克制|反制|被克|五行推演|暴击/);
  expect(report).toContain('金行 2/4 件');
  expect(report).toContain('水行 2/4 件');
  expect(report).toContain('灵兽战技冷却 4.5 秒');
  expect(report).toContain('输出不足');
  expect(report).toContain('第 1 层冲层箱已可领取');
  expect(report).toContain('第 3 层冲层箱只差 2 层');
  expect(report).toContain('神兵 1 · 长剑 · 每击 25');
  expect(report).toContain('金刚舍利');
  expect(report).not.toMatch(/NaN|Infinity|undefined|wendao\.|{{/);
  expect(root.findAllByType('button')).toHaveLength(1);
  act(() => button.props.onClick());
  const closedReads = reads;
  renderPanel(data, []);
  expect(reads).toBe(closedReads);
  expect(root.findAllByType('ol')).toHaveLength(0);
});

test('异常敌人、数值和非数组资料不泄漏到界面，登顶和未解锁时不显示提战动作', () => {
  const broken = {
    tower: {
      ...tower,
      next_floor: { ...second, hp: 0, dmg: NaN, enemies: [{}, '__proto__'] },
      ladder: {},
      milestones: [null, { tier: 4, floor: 0 }],
    },
    arms: { loadout: { weapons: ['constructor'], skill: {} } },
    beasts: [null, { kind: 'baihu', id: 1, hatch: -1 }],
    equip_summary: { equipped: { robe: null }, sets: [null], score: NaN },
    fight_mods: { ward: -4, damage: Infinity },
    fight_max_hp: Infinity,
    companions: true,
    worn: ['constructor'],
    potions: null,
  };
  const root = renderPanel(broken);
  act(() => root.findByType('button').props.onClick());
  expect(text(root)).toContain('暂无法估算');
  expect(text(root)).not.toMatch(
    /NaN|Infinity|constructor|undefined|__proto__|wendao\.|{{/,
  );
  renderPanel({ tower: { ...tower, next_floor: null } });
  expect(text(root)).toContain('暂无法估算');
  renderPanel({
    tower: {
      unlocked: true,
      week: tower.week,
      floor: 85899342,
      completed: true,
    },
  });
  expect(text(root)).toContain('本周已登顶');
  expect(root.findAllByType('ol')).toHaveLength(0);
  renderPanel({ tower: { unlocked: false } });
  expect(tree.toJSON()).toBeNull();
});

test('七语实装词条与动态敌名、配装、战技插值均可独立渲染', async () => {
  const root = renderPanel(warden, [8]);
  act(() => root.findByType('button').props.onClick());
  try {
    for (const language of ['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi']) {
      await act(async () => {
        await i18n.changeLanguage(language);
      });
      const report = text(root);
      expect(report).toContain('510');
      expect(report).toContain('6195');
      expect(report).toContain('25');
      expect(report).toContain('50');
      expect(report).not.toMatch(
        /NaN|Infinity|undefined|wendao\.|{{|五行推演|克制|elemental matchup/,
      );
      if (['en', 'fr', 'ru', 'vi'].includes(language))
        expect(report).not.toMatch(/\p{Script=Han}/u);
    }
  } finally {
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
  }
});

test('冲层建议必须有明确的未领取和可领标记，不能采用继承的档位或重复的冲突状态', () => {
  const box = { tier: 1, floor: 1, claimable: true };
  const ready = { ...box, claimed: false };
  for (const milestones of [
    [box],
    [Object.create(ready)],
    [ready, { ...ready, claimed: true, claimable: false }],
  ]) {
    expect(
      analyzeTowerClimb({ tower: { ...tower, milestones } }).claim,
    ).toBeUndefined();
  }
});
