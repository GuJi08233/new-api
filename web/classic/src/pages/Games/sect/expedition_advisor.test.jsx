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
import zhCN from '../../../i18n/locales/zh-CN.json';
import ExpeditionAdvisorPanel from './ExpeditionAdvisorPanel';
import * as advisor from './expedition_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const sites = ['ember_ruin', 'frost_palace', 'star_isle'].map((key) => ({
  key,
  unlocked: true,
}));
const base = {
  founded: true,
  now: 100,
  buildings: [{ key: 'hall', level: 5 }],
  disciples: [
    { id: 1, realm: 3, power: 50, combat_power: 60, name: [0, 0, 1] },
    { id: 2, realm: 3, power: 55, trait: 'lucky' },
  ],
  expedition: { sites, daily_limit: 2, runs_today: 0 },
};
const derive = (changes = {}) =>
  advisor.deriveExpeditionAdvisor({ ...base, ...changes });
const page = (sect) => (
  <I18nextProvider i18n={i18n}>
    <ExpeditionAdvisorPanel {...advisor.expeditionAdvisorView(sect)} />
  </I18nextProvider>
);
const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('三处秘境分别按主殿、境界与人数判定，参考战力不锁出发', () => {
  const report = derive();
  expect(
    report.routes.map((r) => [
      r.site.key,
      r.site.min_hall,
      r.site.min_realm,
      r.site.rare_pool,
      r.site.rare_pct,
      r.outcomes.stages.map((s) => s.power),
    ]),
  ).toEqual([
    ['ember_ruin', 3, 1, 'zhuguo', 25, [85, 106, 132]],
    ['frost_palace', 4, 2, 'lingzhi', 30, [240, 300, 372]],
    ['star_isle', 5, 3, 'lotus', 35, [680, 850, 1054]],
  ]);
  expect(report.recommendation).toMatchObject({
    site: { key: 'star_isle' },
    ready: true,
    powerGap: 565,
    team: { power: 115, lucky: 1 },
  });
  expect(report.next).toBeNull();
  const early = derive({
    buildings: [{ key: 'hall', level: 3 }],
    disciples: [base.disciples[0], { ...base.disciples[1], realm: 1 }],
  });
  expect(early.recommendation.site.key).toBe('ember_ruin');
  expect(early.next).toMatchObject({
    site: { key: 'frost_palace' },
    hallGap: 1,
    eligible: 1,
    missing: 1,
    team: null,
  });
  expect(early.routes[2].hallGap).toBe(2);
  expect(derive({ founded: false }).recommendation).toBeNull();
  expect(
    derive({ buildings: [{ key: 'hall', level: 2 }] }).recommendation,
  ).toBeNull();
  expect(derive({ disciples: [] }).next.missing).toBe(2);
});

test('福缘逐重叠加，稳健遇险仍推进，强攻中途失败仅带回此前一半', () => {
  const [ember, frost, star] = derive().routes;
  const { stages, steady, bold } = ember.outcomes;
  expect(stages).toEqual([
    { power: 85, bold: 88, steady: 98 },
    { power: 106, bold: 71, steady: 97 },
    { power: 132, bold: 58, steady: 92 },
  ]);
  // 稳健第二重灵草 90 × 1.25 → 113，遇险再取整得到 57。器魂 15 / 2 截断到 7。
  expect(steady.clear).toBe(1);
  expect(steady.stone).toBeCloseTo(919.04, 8);
  expect(steady.herb).toBeCloseTo(460.06, 8);
  expect(steady.ore).toBeCloseTo(309.69, 8);
  expect(steady.rep).toBeCloseTo(80.71, 8);
  expect(steady.essence).toBeCloseTo(61.92, 8);
  expect(steady.rare).toBeCloseTo(
    1 - (1 - 0.98 * 0.25) * (1 - 0.97 * 0.25) * (1 - 0.92 * 0.25) * 0.75,
    10,
  );
  // 第 2/3 重败退、三重全胜三种非零结算情况。胜利时含宝箱的器魂共 90。
  const fail2 = 0.88 * 0.29;
  const fail3 = 0.88 * 0.71 * 0.42;
  const clear = 0.88 * 0.71 * 0.58;
  expect(bold.clear).toBeCloseTo(clear, 10);
  expect(bold.stone).toBeCloseTo(fail2 * 144 + fail3 * 324 + clear * 1340, 8);
  expect(bold.herb).toBeCloseTo(fail2 * 72 + fail3 * 163 + clear * 671, 8);
  expect(bold.ore).toBeCloseTo(fail2 * 48 + fail3 * 108 + clear * 450, 8);
  expect(bold.rep).toBeCloseTo(fail2 * 12 + fail3 * 27 + clear * 116, 8);
  expect(bold.essence).toBeCloseTo(fail2 * 9 + fail3 * 21 + clear * 90, 8);
  expect(bold.rare).toBeCloseTo(clear * (1 - 0.6 ** 3 * 0.75), 10);
  // 分别枚举三重胜负组合，按到达该分支的概率加权结算。
  expect(frost.outcomes).toEqual({
    stages: [
      { power: 240, bold: 34, steady: 85 },
      { power: 300, bold: 28, steady: 83 },
      { power: 372, bold: 23, steady: 81 },
    ],
    steady: {
      stone: 1753.45,
      herb: 876.81,
      ore: 591.15,
      rep: 148.34,
      essence: 114.23,
      clear: 1,
      rare: 0.7035235995,
    },
    bold: {
      stone: 176.684672,
      herb: 88.342336,
      ore: 59.040864,
      rep: 14.855416,
      essence: 11.656968,
      clear: 0.021896,
      rare: 0.0193459371,
    },
  });
  expect(star.outcomes).toEqual({
    stages: [
      { power: 680, bold: 20, steady: 78 },
      { power: 850, bold: 20, steady: 78 },
      { power: 1054, bold: 20, steady: 77 },
    ],
    steady: {
      stone: 3051.2,
      herb: 1525.6,
      ore: 1159.2,
      rep: 242.17,
      essence: 188.2,
      clear: 1,
      rare: 0.749041217575,
    },
    bold: {
      stone: 156.864,
      herb: 78.432,
      ore: 58.944,
      rep: 12.32,
      essence: 9.784,
      clear: 0.008,
      rare: 0.00735,
    },
  });
});

test('成功率上下限和福缘在四舍五入后生效', () => {
  expect(advisor.expeditionChances(1, 0, 0)).toEqual({
    bold: 62,
    steady: 92,
  });
  expect(advisor.expeditionChances(1, 680, 0)).toEqual({
    bold: 20,
    steady: 75,
  });
  expect(advisor.expeditionChances(600, 85, 3)).toEqual({
    bold: 90,
    steady: 98,
  });
  expect(advisor.expeditionChances(80, 85, 0)).toEqual({
    bold: 58,
    steady: 91,
  });
  expect(advisor.expeditionChances(60, 240, 2)).toEqual({
    bold: 24,
    steady: 83,
  });
  expect(advisor.expeditionChances(NaN, 85, 1)).toBeNull();
  expect(advisor.expeditionChances(80, Infinity, 1)).toBeNull();
  expect(advisor.expeditionChances(80, 85, 4)).toBeNull();
});

test('整数概率权重保留期望和通关率的中点，显示时才舍入', () => {
  const squad = (power) => ({
    ...base,
    disciples: [
      { id: 1, realm: 1, power: 40 },
      { id: 2, realm: 1, power: power - 40 },
    ],
  });
  const tree = create(page(squad(88)));
  try {
    act(() => tree.root.findByType('button').props.onClick());
    // 93%、89%、85% 稳健，对应器魂 12/6、15/7、18/9，另有宝箱 18。
    expect(
      advisor.deriveExpeditionAdvisor(squad(88)).recommendation.outcomes.steady
        .essence,
    ).toBe(60.35);
    expect(textOf(tree.root)).toContain('60.4');
    act(() => tree.update(page(squad(146))));
    // 90% × 85% × 69% = 52.785%。
    expect(
      advisor.deriveExpeditionAdvisor(squad(146)).recommendation.outcomes.bold
        .clear,
    ).toBe(0.52785);
    expect(textOf(tree.root)).toContain('52.79%');
  } finally {
    act(() => tree.unmount());
  }
});

test('护法出征影响全队，留守可胜过三人满编，同战力优先福缘', () => {
  const officers = [{ post: 'guardian', active: true, disciple_id: 1 }];
  const disciples = [
    { id: 1, realm: 1, combat_power: 11, power_without_guardian: 10 },
    { id: 2, realm: 1, combat_power: 110, power_without_guardian: 100 },
    { id: 3, realm: 1, combat_power: 110, power_without_guardian: 100 },
  ];
  const pair = derive({ disciples, officers }).recommendation.team;
  expect(pair.members.map((d) => d.id)).toEqual([2, 3]);
  expect(pair.power).toBe(220);
  const stronger = {
    id: 1,
    realm: 1,
    combat_power: 121,
    power_without_guardian: 110,
  };
  const trio = derive({
    disciples: [stronger, ...disciples.slice(1)],
    officers,
  }).recommendation.team;
  expect(trio.withGuardian).toBe(true);
  expect(trio.power).toBe(310);
  // 护法自己从不会带着护法加成上阵，精简快照可只给出随队战力。
  const compact = derive({
    disciples: [
      { ...stronger, combat_power: undefined },
      ...disciples.slice(1),
    ],
    officers,
  });
  expect(compact.recommendation.team?.power).toBe(310);
  const options = Object.freeze([
    ...disciples,
    { id: 4, realm: 1, combat_power: 11, trait: 'lucky' },
  ]);
  const top = derive({ disciples: options }).recommendation.team;
  expect(top.members.map((d) => d.id)).toEqual([2, 3, 4]);
  expect(top.lucky).toBe(1);
});

test('按快照剔除受伤、历练、下院、出战与重复编号，优先用远征占用名单', () => {
  const d = base.disciples[0];
  const disciples = [
    { ...d, injured: 100 },
    { ...d, power: 999 },
    { ...d, id: 2, injured: 101 },
    { ...d, id: 3, outpost: 1 },
    { ...d, id: 4, mission: -1 },
    { ...d, id: 5, mission: 7 },
    { ...d, id: 6 },
    { ...d, id: 7 },
    { ...d, id: 8 },
    { ...d, id: 9, realm: 0 },
  ];
  const sect = {
    ...base,
    disciples,
    missions: [{ team: [6] }],
    expedition: { sites, busy: [7] },
  };
  const view = advisor.expeditionAdvisorView(sect, [8]);
  expect(
    advisor
      .deriveExpeditionAdvisor(view)
      .recommendation.team.members.map((d) => d.id),
  ).toEqual([1, 8]);
  const fallback = advisor.expeditionAdvisorView(
    { ...sect, expedition: { sites } },
    [8],
  );
  expect(
    advisor
      .deriveExpeditionAdvisor(fallback)
      .recommendation.team.members.map((d) => d.id),
  ).toEqual([1, 7]);
  const locked = derive({
    expedition: { sites: [{ key: 'ember_ruin', unlocked: false }] },
  });
  expect(locked.recommendation).toBeNull();
  const home = derive({
    disciples: [{ ...base.disciples[0], mission: 0 }, base.disciples[1]],
    missions: [{ team: [1] }],
  });
  expect(home.recommendation.team.power).toBe(115);
});

test('伤愈按快照秒数含等号，缺时间或损坏的伤势不能提前归队', () => {
  const disciples = [
    { ...base.disciples[0], injured: 100 },
    base.disciples[1],
    ...[-1, NaN, Infinity, 101].map((injured, i) => ({
      id: i + 3,
      realm: 3,
      power: 900,
      injured,
    })),
  ];
  for (const now of [undefined, -1, 99, Infinity, NaN]) {
    const report = derive({ now, disciples });
    expect(report.idle).toBe(1);
    expect(report.recommendation).toBeNull();
  }
  const healed = derive({ disciples });
  expect(healed.idle).toBe(2);
  expect(healed.recommendation.team.power).toBe(115);
  expect(derive({ disciples, now: 101 }).recommendation.team.power).toBe(1015);
});

test('在途或达到每日上限不推荐新队，三重仍在途，结束自动结算', () => {
  const active = { site: 'ember_ruin', stage: 3, team: [1, 2] };
  const exp = { sites, active, runs_today: 1 };
  const report = derive({ expedition: exp });
  expect(report).toMatchObject({
    active: true,
    stage: 3,
    idle: 0,
    recommendation: null,
  });
  expect(
    derive({
      expedition: { ...exp, active: { team: [999], site: 'constructor' } },
    }).recommendation,
  ).toBeNull();
  expect(
    derive({ expedition: { sites, runs_today: 2 } }).recommendation,
  ).toBeNull();
  expect(
    derive({ expedition: { sites, runs_today: 1, clears: 1 } }).recommendation,
  ).not.toBeNull();
  const tree = create(page({ ...base, expedition: exp }));
  try {
    act(() => tree.root.findByType('button').props.onClick());
    expect(textOf(tree.root)).toContain('第 3 重进行中');
    expect(textOf(tree.root)).toContain('自动结算');
    expect(textOf(tree.root)).not.toContain('待领取');
    act(() =>
      tree.update(page({ ...base, expedition: { sites, runs_today: 2 } })),
    );
    expect(textOf(tree.root)).toContain('今日次数已用尽');
    expect(textOf(tree.root)).not.toContain('进行中');
  } finally {
    act(() => tree.unmount());
  }
});

test('空快照、精简字段、异常值及未知路线安全降级，不伪造胜率', () => {
  const bad = { toString: null };
  const tree = create(page(null));
  try {
    act(() => tree.root.findByType('button').props.onClick());
    for (const n of [
      -1,
      0.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      bad,
    ]) {
      const partial = {
        ...base,
        disciples: [
          null,
          { id: n, realm: 3, power: 999 },
          { id: 1, realm: n },
          { id: 2, realm: 3, combat_power: n, name: bad },
          { id: 3, realm: 3, name: [n, 0, 0] },
        ],
      };
      const invalid = derive({ expedition: { sites, runs_today: n } });
      expect(invalid.recommendation).toBeNull();
      expect(
        derive({ buildings: [null, { key: 'hall', level: n }] }).recommendation,
      ).toBeNull();
      expect(
        advisor.deriveExpeditionAdvisor(partial).routes[0].outcomes,
      ).toBeNull();
      act(() => tree.update(page(partial)));
      expect(textOf(tree.root)).toContain('战力资料不全');
      act(() =>
        tree.update(
          page({
            ...partial,
            expedition: {
              sites: [null, { key: '__proto__' }, { key: bad }],
              active: { stage: n, site: bad, team: bad },
            },
          }),
        ),
      );
      expect(textOf(tree.root)).not.toMatch(
        /NaN|Infinity|undefined|object Object|\{\{|__proto__/,
      );
      expect(textOf(tree.root)).toContain('已有队伍在途');
    }
    act(() => tree.update(page({ founded: false, disciples: null })));
    expect(textOf(tree.root)).toContain('开宗后才能远征');
    expect(tree.root.findAllByType('table')).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('超大稀疏数组仅读取各规则的有界前缀，不把不完整资料当作可出发', () => {
  // Use the actual Array protocol without allocating a huge backing store.
  const huge = new Proxy([], {
    get(target, key, receiver) {
      if (key === 'length') return 100_000_000;
      return Reflect.get(target, key, receiver);
    },
    has(target, key) {
      if (Number(key) >= 12) throw new Error('past roster cap');
      return Reflect.has(target, key);
    },
  });
  for (const changes of [
    { disciples: huge },
    { missions: huge },
    { missions: [{ team: huge }] },
    { buildings: huge },
    { officers: huge },
    { expedition: { sites: huge } },
    { expedition: { sites, busy: huge } },
    { expedition: { sites, active: { team: huge, log: huge } } },
  ]) {
    expect(derive(changes).recommendation).toBeNull();
  }
});

test('默认折叠时派生零次，展开只读且快照变化后撤下过期推荐', () => {
  const deriveSpy = spyOn(advisor, 'deriveExpeditionAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page(base));
    });
    const toggle = tree.root.findByType('button');
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const region = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(region.props.hidden).toBe(true);
    act(() =>
      tree.update(page({ ...base, disciples: base.disciples.slice() })),
    );
    expect(deriveSpy).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    expect(region.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(textOf(region)).toContain('推荐出发：归墟星岛');
    expect(textOf(region)).toContain('#2');
    expect(textOf(region)).toContain('36.24%');
    expect(textOf(region)).toContain('30.37%');
    act(() => tree.update(page({ ...base, disciples: [] })));
    expect(deriveSpy).toHaveBeenCalledTimes(2);
    expect(textOf(region)).not.toContain('推荐出发');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(base)));
    expect(deriveSpy).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    deriveSpy.mockRestore();
  }
});

test('旧档按主殿匹配默认秘境，精简表保留实发字段，损坏的门槛或奖励不能推荐', () => {
  const legacy = derive({
    buildings: [{ key: 'hall', level: 4 }],
    expedition: undefined,
  });
  expect(legacy.recommendation.site.key).toBe('frost_palace');
  const ember = sites[0];
  const oneSite = (fields) =>
    derive({ expedition: { sites: [{ ...ember, ...fields }] } });
  const compact = oneSite({ stage_loot: {}, clear_bonus: { stone: 300 } });
  expect(compact.routes).toHaveLength(1);
  expect(compact.recommendation.outcomes.steady.stone).toBeCloseTo(959.04, 8);
  expect(compact.recommendation.outcomes.steady.herb).toBeCloseTo(460.06, 8);
  for (const fields of [
    { min_hall: 0 },
    { min_realm: -1 },
    { power: NaN },
    { rare_pct: 101 },
    { rare_pool: '__proto__' },
    { stage_loot: { stone: Infinity } },
    { stage_loot: { rep: Number.MAX_SAFE_INTEGER } },
    { clear_bonus: { rep: 0.5 } },
    { clear_essence: -1 },
  ]) {
    expect(oneSite(fields).recommendation).toBeNull();
  }
});

test('坏档不向进行中的远征界面传递无效数值、奇珍或队员编号', () => {
  const run = advisor.expeditionRun({
    site: 'constructor',
    stage: NaN,
    team: [0, 9, 9],
    bold_chance: Infinity,
    steady_chance: -1,
    essence: Infinity,
    loot: { stone: NaN, ore: 33 },
    rare: '__proto__',
    log: [null, {}, 's1_bold_win'],
  });
  expect(run).toMatchObject({
    stage: null,
    team: [9],
    bold_chance: '—',
    steady_chance: '—',
    essence: 0,
    loot: { ore: 33 },
    rare: null,
    log: ['s1_bold_win'],
  });
  expect(run.loot.stone).toBeUndefined();
  expect(
    advisor.expeditionRun({ bold_chance: 91, steady_chance: 74 }),
  ).toMatchObject({ bold_chance: '—', steady_chance: '—' });
});
