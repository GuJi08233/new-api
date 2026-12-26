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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import golden from '../../../../../../../pkg/wendao/testdata/talisman_codex.json';
import combat from '../../../../../../../pkg/doufa/content.json';
import {
  BTN_ATTACK,
  BTN_SKILL,
  createFight,
  pack,
  step,
  trialSetup,
} from '../doufa/engine';
import ArmsAdvisorPanel from './ArmsAdvisorPanel';
import * as advisor from './arms_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zhCN },
    fallbackLng: false,
  });
});

const { hero, rules, sects } = golden;
const { arms } = hero;
const full = {
  ...arms,
  weapons: Object.keys(combat.weapons),
  skills: [
    ...Object.values(combat.classes).map((c) => c.skill.kind),
    ...Object.keys(combat.skills),
  ],
};
const derive = advisor.deriveArmsAdvisor;
const unlock = (report, id) =>
  report.styles.sustain.unlocks.find((item) => item.id === id);
const pairOf = (report, weapon, skill) =>
  report.pairs.find((p) => p.weapon.id === weapon && p.skill.id === skill);

test.each(Object.entries(combat.classes))(
  '新号 %s 只推荐流派起手的两件法宝与一门神通',
  (_, cls) => {
    const starter = {
      weapons: cls.weapons,
      skills: [cls.skill.kind],
      loadout: { weapons: cls.weapons, skill: cls.skill.kind },
    };
    const report = derive({ book: { arms: starter } });
    expect(report.pairs).toHaveLength(2);
    expect(report.current.map((p) => p.weapon.id)).toEqual(cls.weapons);
    expect(report.complete).toBe(false);
    for (const style of Object.values(report.styles)) {
      expect(style.best.skill.id).toBe(cls.skill.kind);
      expect([style.best.weapon.id, style.backup.id].sort()).toEqual(
        [...cls.weapons].sort(),
      );
      expect(style.unlocks).toEqual([]);
    }
  },
);

test('精简 HeroView 只有额外解锁时仍补回 Go 的流派起手法宝与神通', () => {
  const report = derive({
    hero: {
      class: 'warrior',
      arms: { weapons: ['whip'], skills: ['shadow_step'] },
      realm: 2,
    },
  });
  expect(report.pairs).toHaveLength(6);
  expect(report.weapons).toEqual(['sword', 'talisman', 'whip']);
  expect(report.current.map((pair) => pair.weapon.id)).toEqual([
    'sword',
    'talisman',
  ]);
  expect(
    report.pairs.some(
      (pair) => pair.weapon.id === 'sword' && pair.skill.id === 'quake',
    ),
  ).toBe(true);
});

test('全图鉴只生成已拥有的笛卡尔积，三种倾向按实际能力选主副手', () => {
  const report = derive({ ...golden, arms: full });
  expect(report.complete).toBe(true);
  expect(report.pairs).toHaveLength(full.weapons.length * full.skills.length);
  expect(report.unknown).toEqual([]);
  const { sustain, burst, control } = report.styles;
  for (const style of Object.values(report.styles)) {
    expect(style.unlocks).toEqual([]);
    expect(style.backup.melee).not.toBe(style.best.weapon.melee);
    expect(style.ranks).toHaveLength(2);
  }
  expect(sustain.best).toMatchObject({
    weapon: { id: 'staff', cost: 0 },
    skill: { id: 'lotus_ward', damage: 0, heal: 20, ward: 1, clear: true },
  });
  expect(control.best).toMatchObject({
    weapon: { id: 'bell', arc: 32 },
    skill: { id: 'frost_ring', slow: 180 },
    clears: 2,
  });
  expect(burst.best).toMatchObject({
    weapon: { id: 'halberd', damage: 34 },
    skill: { id: 'meteor_fall', damage: 51, splash: 0, slow: 0 },
    hit: 85,
  });
  expect(pairOf(report, 'thunder', 'thunder_seal')).toMatchObject({
    weapon: { damage: 19, splash: 9 },
    skill: { damage: 47, splash: 23 },
    hit: 66,
  });
  expect(pairOf(report, 'fan', 'sword_rain')).toMatchObject({
    hit: 21,
    clears: 0,
    weapon: { knock: 480 },
    skill: { damage: 14 },
  });
  expect(pairOf(report, 'chakram', 'shadow_step').skill).toMatchObject({
    clear: true,
    slow: 0,
  });
  expect(pairOf(report, 'spear', 'void_nova').skill.slow).toBe(150);
});

test('世界契约按境界加成，逐击取整后再减伤，与斗法引擎双阵眼实测一致', () => {
  const report = derive({ ...golden, hero: { ...hero, realm: 3 } });
  const pair = report.current[0];
  expect(report.damage).toBe(12);
  expect(pair).toMatchObject({
    weapon: { damage: 20, cooldown: 20 },
    skill: { damage: 38, cooldown: 300 },
    hit: 58,
    shielded: 29,
  });
  const fight = createFight(1, {
    ...trialSetup('warrior', ['sword'], 'quake', 'altar', [
      [
        { foe: 'array_warden', n: 1 },
        { foe: 'array_node', n: 2 },
      ],
    ]),
    mods: { damage: 12 },
  });
  const spawn = fight.markT;
  for (let tick = 0; tick < spawn; tick++) step(fight, 0);
  const boss = fight.foes[0];
  boss.x = fight.p.x;
  boss.y = fight.p.y;
  step(fight, pack(-1, 0, BTN_ATTACK | BTN_SKILL));
  expect(boss.maxHp - boss.hp).toBe(pair.shielded);
  expect(fight.p.cool).toBe(pair.weapon.cooldown);
  expect(fight.p.skillCool).toBe(pair.skill.cooldown);
  expect(pair.balance).toBe(0);
  expect(report.current[1].balance).toBe(-7.5);
});

test('历练只用下发的 fight_mods，武器冷却保底、神通冷却与回灵按帧截断', () => {
  const mods = { damage: 10, haste: 80, focus: 17, regen: 15 };
  const report = derive({ journey: true, hero: { ...hero, fight_mods: mods } });
  const pair = report.current[0];
  expect(pair).toMatchObject({
    weapon: { damage: 19, cooldown: 4 },
    skill: { damage: 37, cooldown: 249 },
    hit: 56,
    shielded: 27,
  });
  const fight = createFight(1, { ...trialSetup('warrior'), mods });
  step(fight, pack(-1, 0, BTN_ATTACK | BTN_SKILL));
  expect(pair.weapon.cooldown).toBe(fight.p.cool);
  expect(pair.skill.cooldown).toBe(fight.p.skillCool);
  expect(report.regen).toBe(6.6);
  expect(pair.balance).toBeCloseTo(6.6 - (30 * 60) / 249);
});

test('斗法簿保留已保存的顺序，主角新增解锁参与推荐，不改写任意输入', () => {
  const duel = {
    arms: {
      ...arms,
      loadout: { weapons: ['talisman', 'sword'], skill: 'quake' },
    },
  };
  const snapshot = {
    duel,
    hero: { ...hero, arms: { weapons: ['staff'], skills: ['lotus_ward'] } },
    rules,
    sects,
  };
  const before = structuredClone(snapshot);
  const report = derive(snapshot);
  expect(report.current.map((p) => p.weapon.id)).toEqual(['talisman', 'sword']);
  expect(report.styles.sustain.best).toMatchObject({
    weapon: { id: 'staff' },
    skill: { id: 'lotus_ward' },
  });
  expect(report.styles.sustain.ranks[0]).toBeGreaterThan(
    report.styles.sustain.ranks[1],
  );
  expect(unlock(report, 'staff')).toBeUndefined();
  expect(unlock(report, 'lotus_ward')).toBeUndefined();
  expect(snapshot).toEqual(before);
});

test('Go 图鉴里的参悟和各宗兑换并列，同一件只排一次，优先可行路线', () => {
  const report = derive(golden);
  const { unlocks } = report.styles.sustain;
  expect(unlocks).toHaveLength(full.weapons.length + full.skills.length - 3);
  expect(new Set(unlocks.map((u) => u.id)).size).toBe(unlocks.length);
  expect(unlocks[0]).toMatchObject({ id: 'whip', upgrade: true, beaten: 2 });
  expect(unlocks[0].routes).toHaveLength(2);
  for (const sect of sects) {
    for (const good of sect.goods) {
      if (!/^(arm|skill)_/.test(good.id)) continue;
      const id = good.id.slice(good.id.indexOf('_') + 1);
      if ([...arms.weapons, ...arms.skills].includes(id)) continue;
      const route = unlock(report, id).routes.find((r) => r.sect === sect.id);
      expect(route.rank).toBe(good.rank);
      expect(route.materials[0].need).toBe(good.merit);
      expect(route.ready).toBe(
        sect.id === hero.path.sect &&
          hero.path.rank >= good.rank &&
          hero.path.merit >= good.merit,
      );
    }
  }
  const poor = derive({ ...golden, res: { stone: 0 } });
  expect(unlock(poor, 'whip').routes[0]).toMatchObject({
    ready: true,
    sect: 'wanhua',
  });
  expect(unlock(poor, 'whip').routes[1].materials[1].missing).toBe(600);
  const busy = derive({ ...golden, hero: { ...hero, battle: {} } });
  expect(unlock(busy, 'whip').routes.map((r) => r.ready)).toEqual([
    true,
    false,
  ]);
  const master = derive({ ...golden, hero: { ...hero, identity: 'master' } });
  expect(unlock(master, 'flying_sword').routes.every((r) => !r.ready)).toBe(
    true,
  );
});

test.each(rules.arm_comprehend.map((rule) => [rule.id, rule]))(
  '参悟 %s 的境界、替代关卡及两种资源各自生效',
  (_, rule) => {
    const study = (realm, clears, deficit) => {
      const report = derive({
        rules,
        res: { stone: rule.stone - deficit },
        hero: {
          arms,
          realm,
          essence: rule.essence - deficit,
          nodes: { [rule.alt_node]: { clears } },
        },
      });
      return unlock(report, rule.target).routes[0];
    };
    const below = rule.min_realm - 1;
    expect(study(below, 0, 0)).toMatchObject({ realmGap: 1, ready: false });
    expect(study(below, 1, 0).ready).toBe(!!rule.alt_node);
    expect(study(rule.min_realm, 0, 0)).toMatchObject({
      realmGap: 0,
      ready: true,
    });
    expect(study(rule.min_realm, 0, 1)).toMatchObject({
      ready: false,
      materials: [
        { key: 'essence', need: rule.essence, missing: 1 },
        { key: 'stone', need: rule.stone, missing: 1 },
      ],
    });
  },
);

test('晋升看境界与累计贡献，兑换只看当前身份和可用贡献', () => {
  const path = {
    sects,
    rank_realm: [0, 1, 2, 3],
    rank_merit: [0, 300, 1200, 4000],
  };
  const report = derive({
    info: { sect: { path } },
    hero: {
      ...hero,
      realm: 1,
      path: { ...hero.path, earned: 1190, merit: 500 },
    },
  });
  expect(unlock(report, 'lotus_ward').routes[0]).toMatchObject({
    rankGap: 1,
    realmGap: 1,
    earnedGap: 10,
    ready: false,
    materials: [{ key: 'merit', need: 520, missing: 20 }],
  });
  const foreign = unlock(report, 'halberd').routes[0];
  expect(foreign.foreign).toBe(true);
  expect(foreign.materials[0].missing).toBe(320);
});

test('精简宗门快照缺少晋升表时仍沿用 Go 的固定境界与累计贡献门槛', () => {
  const report = derive({
    ...golden,
    hero: {
      ...hero,
      realm: 1,
      path: { ...hero.path, earned: 1190, merit: 500 },
    },
  });
  expect(unlock(report, 'lotus_ward').routes[0]).toMatchObject({
    rankGap: 1,
    realmGap: 1,
    earnedGap: 10,
  });
});

test('同样改善主手时，按库存占比比较性价比，缺少资源时优先已可入手的目标', () => {
  const rich = derive({
    hero: { arms, realm: 3, essence: 200 },
    res: { stone: 1500 },
    rules,
  });
  expect(rich.styles.sustain.unlocks[0].id).toBe('staff');
  const poor = derive({
    hero: { arms, realm: 3, essence: 70 },
    res: { stone: 500 },
    rules,
  });
  expect(
    poor.styles.sustain.unlocks
      .filter((u) => u.routes[0].ready)
      .map((u) => u.id),
  ).toEqual(['staff', 'chakram']);
  expect(poor.styles.sustain.unlocks[0].id).toBe('staff');
});

test('坏档和未知标识不能生成虚假配装或免费解锁，超长数组按图鉴有界读取', () => {
  for (const data of [
    null,
    {},
    { book: { arms: null } },
    { weapons: ['constructor'], skills: ['toString'] },
  ]) {
    expect(derive(data)).toBeNull();
  }
  const long = new Array(1000000);
  long[0] = 'sword';
  Object.defineProperty(long, full.weapons.length, {
    get() {
      throw Error('past catalog');
    },
  });
  for (const invalid of [
    -1,
    0.25,
    NaN,
    Infinity,
    Number.MAX_VALUE,
    '70',
    null,
    {},
  ]) {
    const data = {
      arms: {
        weapons: long,
        skills: ['quake', 'quake', 'toString', 'unknown', invalid],
        loadout: { weapons: ['sword', 'unknown'], skill: 'quake' },
      },
      hero: {
        realm: invalid,
        essence: invalid,
        nodes: { gx_warden: { clears: invalid } },
      },
      res: { stone: invalid },
      rules: {
        arm_comprehend: [
          null,
          {},
          { ...rules.arm_comprehend[0], stone: invalid },
          rules.arm_comprehend[3],
        ],
      },
      sects: [
        null,
        { id: 'constructor', goods: [] },
        {
          id: 'taixu',
          goods: [null, { id: 'arm_fan', merit: invalid, rank: 0 }],
        },
      ],
    };
    const report = derive(data);
    expect(report.pairs).toHaveLength(1);
    expect(report.current).toEqual([]);
    expect(report.styles.sustain.unlocks.map((item) => item.id)).toEqual([
      'shadow_step',
    ]);
    expect(unlock(report, 'shadow_step').routes[0]).toMatchObject({
      ready: false,
      realmGap: 3,
    });
    expect(report.damage).toBe(0);
    expect(JSON.stringify(report)).not.toMatch(
      /NaN|Infinity|undefined|constructor|toString/,
    );
  }
});

test('折叠和收起后的快照更新均零派生，展开可切换策略与查看全部解锁缺口', async () => {
  const spy = spyOn(advisor, 'deriveArmsAdvisor');
  const page = (data) => (
    <I18nextProvider i18n={i18n}>
      <ArmsAdvisorPanel {...advisor.armsAdvisorView(data)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    const toggle = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page(golden)));
    expect(spy).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    const text = () => JSON.stringify(tree.toJSON());
    const buttons = body.findAllByType('button');
    expect(buttons.every((btn) => btn.props.type === 'button')).toBe(true);
    expect(body.findAllByType('li')).toHaveLength(1);
    act(() => buttons[1].props.onClick());
    expect(buttons[1].props['aria-pressed']).toBe(true);
    expect(text()).toContain('25% reduction per node');
    act(() => buttons.at(-1).props.onClick());
    expect(body.findAllByType('li')).toHaveLength(18);
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
    expect(text()).toContain('击败守阵古尊');
    expect(text()).toContain('通关天外星宫');
    expect(text()).not.toMatch(/NaN|Infinity|undefined|games\.wendao|\{\{/);
    act(() => toggle.props.onClick());
    const calls = spy.mock.calls.length;
    act(() => tree.update(page({ arms: full })));
    expect(spy).toHaveBeenCalledTimes(calls);
    act(() => toggle.props.onClick());
    expect(text()).toContain('神兵与神通均已解锁');
    act(() => tree.update(page(null)));
    expect(text()).toContain('配置不完整');
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
    await i18n.changeLanguage('en');
  }
});

test('逐件对比显示全体名次，切换武器、神通和快照不会修改原配置', () => {
  const page = (available) => (
    <I18nextProvider i18n={i18n}>
      <ArmsAdvisorPanel {...advisor.armsAdvisorView({ arms: available })} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(full));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const ranking = tree.root.findByProps({ className: 'wd-aa-ranking' });
    act(() => ranking.findByType('button').props.onClick());
    const groups = ranking.findAllByProps({ role: 'group' });
    expect(groups[0].findAllByType('button')).toHaveLength(full.weapons.length);
    expect(groups[1].findAllByType('button')).toHaveLength(full.skills.length);
    const click = (group, label) =>
      act(() =>
        groups[group]
          .findAllByType('button')
          .find((btn) => btn.children.includes(label))
          .props.onClick(),
      );
    click(0, 'Thunder Seal');
    click(1, 'Nine-Heavens Thunder Seal');
    const text = () => JSON.stringify(tree.toJSON());
    expect(text()).toContain('Splash 9');
    expect(text()).toContain('Splash 22');
    expect(text()).toContain('110 builds');
    expect(full.loadout.weapons).toEqual(['sword', 'talisman']);
    act(() => tree.update(page(arms)));
    expect(text()).not.toContain('Splash 22');
    expect(groups[1].findAllByType('button')).toHaveLength(1);
    expect(groups[1].findByType('button').props['aria-pressed']).toBe(true);
  } finally {
    act(() => tree?.unmount());
  }
});
