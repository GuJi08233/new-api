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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import * as advisor from './tournament_advisor';
import {
  deriveTournamentAdvisor,
  elementEdge,
  tournamentAdvisorView,
  tournamentBoardView,
  tournamentCandidates,
} from './tournament_advisor';
import TournamentAdvisorPanel from './TournamentAdvisorPanel';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: false,
    resources: { en, 'zh-CN': zhCN },
  });
});

const disciple = {
  id: 1,
  name: [0, 0, -1],
  power: 100,
  element: 0,
  mission: 0,
  injured: 0,
};
const me = { ...disciple, hp: 400, max_hp: 800, qi: 2 };
const opponent = { id: 0, element: 1, power: 80, hp: 640, max_hp: 640, qi: 2 };
const tour = {
  phase: 'duel',
  turn: 0,
  turns: 12,
  current: 0,
  intent: 'strike',
  pills: 1,
  fighters: [me],
  opponent,
};

function page(input) {
  return (
    <I18nextProvider i18n={i18n}>
      <TournamentAdvisorPanel {...tournamentAdvisorView(input)} />
    </I18nextProvider>
  );
}

test('报名沿用 Go 的在家条件、合并后的战力和八倍生命，优先覆盖不同五行', () => {
  const disciples = Object.freeze(
    [
      disciple,
      {
        ...disciple,
        id: 2,
        combat_power: 110,
        power: 70,
        charm: 1,
        injured: 100,
      },
      { ...disciple, id: 3, power: 90, element: 4 },
      { ...disciple, id: 4, power: 80, element: 2 },
      { ...disciple, id: 5, power: 300, element: 1, mission: -1 },
      { ...disciple, id: 6, power: 200, element: 1, mission: 1 },
      { ...disciple, id: 7, power: 200, element: 1, outpost: 2 },
      { ...disciple, id: 8, power: 200, element: 1, injured: 101 },
      { ...disciple, id: 4, power: 300, element: 1 },
    ].map(Object.freeze),
  );
  const sect = {
    now: 100,
    disciples,
    pills: { heal: 7 },
    officer_bonus: { combat_pct: 15 },
  };
  const view = tournamentAdvisorView({ sect });
  const plan = deriveTournamentAdvisor(view);
  expect(plan).toMatchObject({ coverage: 3, stock: 7, carry: 3 });
  expect(plan.team.map((f) => [f.id, f.power, f.hp, f.beats])).toEqual([
    [2, 110, 880, 1],
    [3, 90, 720, 2],
    [4, 80, 640, 3],
  ]);
  const rules = { team_size: 2, pouch_pills: 1 };
  const next = deriveTournamentAdvisor({ sect, rules, now: 101 });
  expect(next.team.map((f) => f.id)).toEqual([8, 2]);
  expect(next.carry).toBe(1);
});

test('五行不足时按战力补齐，同战力保留名单顺序，库存不足照实提示', () => {
  const disciples = [5, 4, 3, 2].map((id) => ({ ...disciple, id }));
  const report = deriveTournamentAdvisor({
    sect: { disciples, pills: { heal: 1 } },
  });
  expect(report.team.map((f) => f.id)).toEqual([5, 4, 3]);
  expect(report.coverage).toBe(1);
  expect(report.carry).toBe(1);
  expect(
    deriveTournamentAdvisor({ sect: { disciples: [disciple] } }).team,
  ).toHaveLength(1);
});

test('同战力跨五行补员按原序，人数不足、缺战力和未知五行不虚构数值', () => {
  const disciples = [0, 0, 1].map((element, i) => ({
    ...disciple,
    element,
    id: i + 1,
  }));
  const suggest = (disciples) =>
    deriveTournamentAdvisor({ sect: { disciples } });
  expect(suggest(disciples).team.map((f) => f.id)).toEqual([1, 2, 3]);
  expect(suggest(disciples.slice(0, 2)).team).toHaveLength(2);
  const partial = { id: 4, injured: 0 };
  expect(suggest([partial]).phase).toBe('missing');
  const unknown = suggest([partial, { ...disciple, element: 5 }]);
  expect(unknown.coverage).toBe(0);
  expect(unknown.team).toMatchObject([{ id: 1, element: null, beats: null }]);
  for (const n of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    expect(
      suggest([disciple, { ...disciple, id: 2, combat_power: n }]).team,
    ).toHaveLength(1);
    expect(suggest([{ ...disciple, injured: n }]).team).toEqual([]);
  }
});

test('超大名单遍历至末尾，读取战力次数线性，候选渲染量有界', () => {
  let reads = 0;
  const disciples = Array.from({ length: 20000 }, (_, i) => ({
    ...disciple,
    id: i + 1,
    get combat_power() {
      reads++;
      return ((i * 7919) % 20000) + 1;
    },
  }));
  disciples.push(
    { ...disciple, id: 20001, power: 20001 },
    { ...disciple, id: 20002, power: 1, element: 3 },
    { ...disciple, id: 20003, power: 2, element: 4 },
  );
  const plan = deriveTournamentAdvisor({ sect: { disciples } });
  expect(plan.team.map((d) => d.id)).toEqual([20001, 20003, 20002]);
  expect(reads).toBeLessThanOrEqual(2 * disciples.length);
  const home = tournamentCandidates(disciples, 0);
  expect(home.length).toBeLessThanOrEqual(72);
  expect(home.map((d) => d.id)).toContain(20002);
});

test('Go ElementEdge 的五种正克、反克及其余中性组合', () => {
  const pairs = [
    [0, 1],
    [1, 4],
    [4, 2],
    [2, 3],
    [3, 0],
  ];
  for (const [a, b] of pairs) {
    expect(elementEdge(a, b)).toBe(1);
    expect(elementEdge(b, a)).toBe(-1);
    expect(elementEdge(a, a)).toBe(0);
    const c = pairs.find(([attacker]) => attacker === b)[1];
    expect(elementEdge(a, c)).toBe(0);
    expect(elementEdge(c, a)).toBe(0);
  }
});

test('精简擂台保留选手下标，缺失或损坏的展示数据不参与推演', () => {
  const fighters = Object.freeze([me, { ...me, id: 2 }]);
  const snapshot = Object.freeze({
    phase: 'duel',
    current: 1,
    fighters,
    opponent,
    last: { mine: 'meditate', theirs: 'guard', healed: 48 },
  });
  const board = tournamentBoardView(snapshot);
  expect(board.fighters.map((f) => f.id)).toEqual([1, 2]);
  expect(board.current).toBe(1);
  expect(board.last).toEqual(snapshot.last);
  expect(board).toMatchObject({ turn: 0, turns: 12, rounds: 5, edges: [] });
  expect(tournamentBoardView({ ...snapshot, current: -1 })).toBeNull();
  expect(tournamentBoardView({ ...snapshot, fighters: [me, null] })).toBeNull();
  expect(
    tournamentBoardView({ ...snapshot, fighters: [null, me] }).current,
  ).toBe(1);
  for (const bad of [null, { ...opponent, hp: NaN }]) {
    const state = { ...snapshot, opponent: bad };
    expect(tournamentBoardView(state).fighters[1].id).toBe(2);
    expect(deriveTournamentAdvisor(state).phase).toBe('missing');
  }
  expect(
    tournamentBoardView({
      ...snapshot,
      rounds: Infinity,
      intent: '__proto__',
      last: { ...snapshot.last, healed: Infinity },
    }),
  ).toMatchObject({ rounds: 5, last: null, intent: '—' });
});

test('选人只看当前对手和存活者，斗法保留原始 current 下标且排除本人', () => {
  const fighters = [
    { ...me, id: 2, hp: 0 },
    { ...me, id: 3, element: 4, power: 200 },
    me,
  ];
  const state = { ...tour, current: 1, fighters, edges: [0, 1, -1] };
  const pick = deriveTournamentAdvisor({ tour: { ...state, phase: 'pick' } });
  expect(pick.team.map((f) => [f.id, f.edge])).toEqual([
    [1, 1],
    [3, -1],
  ]);
  const duel = deriveTournamentAdvisor({ tour: state });
  expect(duel.me.id).toBe(3);
  expect(duel.me.edge).toBe(-1);
  expect(duel.bench.map((f) => f.id)).toEqual([1]);
  expect(duel.moves[0]).toMatchObject({ dealt: [144, 176], taken: [94, 114] });
  expect(deriveTournamentAdvisor({ ...state, current: 2 }).bench).toEqual([]);
});

// Bounds from Tournament.Play with both endpoints of Rng.Range(90,110).
test.each([
  ['strike', [117, 143], [234, 286], [58, 70], [17, 21], 52, 0],
  ['heavy', [117, 143], [234, 286], [150, 183], [45, 55], 52, 0],
  ['spell', [117, 143], [234, 286], [115, 141], [69, 84], 0, 0],
  ['guard', [35, 43], [140, 172], [0, 0], [0, 0], 0, 26],
  ['charge', [146, 179], [293, 358], [0, 0], [0, 0], 0, 0],
])(
  '对手 %s 时的伤害上下界、穿盾、双向反震与灵力',
  (intent, strike, spell, taken, guarded, reflected, struck) => {
    const { moves } = deriveTournamentAdvisor({ tour: { ...tour, intent } });
    expect(moves.map((m) => m.move)).toEqual([
      'strike',
      'spell',
      'guard',
      'pill',
    ]);
    expect(moves[0]).toMatchObject({
      dealt: strike,
      taken: struck ? [struck, struck] : taken,
      struck,
      qi: 3,
    });
    expect(moves[1]).toMatchObject({
      dealt: spell,
      taken,
      struck: 0,
      qiChange: -2,
      qi: 0,
    });
    expect(moves[2]).toMatchObject({
      dealt: [reflected, reflected],
      reflected,
      taken: guarded,
      qi: 3,
    });
    expect(moves[3]).toMatchObject({ heal: 280, dealt: [0, 0], taken, qi: 2 });
  },
);

test('灵力封顶、气不足、无丹、满血及服丹先截断再封顶', () => {
  const at = (patch, pills = 1) =>
    deriveTournamentAdvisor({ ...tour, fighters: [{ ...me, ...patch }], pills })
      .moves;
  expect(at({ qi: 1 })[1].blocked).toBe('qi');
  expect(at({ qi: 5 })[0]).toMatchObject({ qi: 5, qiChange: 0 });
  expect(at({ qi: 5 })[2]).toMatchObject({ qi: 5, qiChange: 0 });
  expect(at({}, 0)[3].blocked).toBe('pills');
  expect(at({ hp: 800 })[3].blocked).toBe('full');
  expect(at({ hp: 799 })[3].heal).toBe(1);
  expect(at({ hp: 20, max_hp: 104 })[3]).toMatchObject({
    heal: 36,
    risk: 'loss',
  });
  expect(at({ hp: 20 })[3].risk).toBeNull();
});

test('最小一伤、重击风险、同时击倒先判对方倒下、末回合按比例平局判负', () => {
  const weak = { ...me, power: 1, hp: 1 };
  const duel = { ...tour, fighters: [weak], intent: 'guard' };
  const strike = deriveTournamentAdvisor(duel).moves[0];
  expect(strike).toMatchObject({ dealt: [1, 1], risk: 'loss' });
  const trade = deriveTournamentAdvisor({
    ...duel,
    opponent: { ...opponent, hp: 1 },
  });
  expect(trade.moves[0]).toMatchObject({ win: true, risk: null });
  const heavy = deriveTournamentAdvisor({
    ...tour,
    intent: 'heavy',
    fighters: [{ ...me, hp: 170 }],
  });
  expect(heavy.moves.map((f) => f.risk)).toEqual([
    'danger',
    'danger',
    null,
    null,
  ]);
  const end = {
    ...tour,
    intent: 'guard',
    turn: 11,
    opponent: { ...opponent, hp: 320 },
  };
  const result = deriveTournamentAdvisor(end);
  expect(result.finalTurn).toBe(true);
  expect(result.moves[2].risk).toBe('loss');
  expect(result.moves[3].win).toBe(true);
  expect(
    deriveTournamentAdvisor({ ...end, turn: 10 }).moves[2].risk,
  ).toBeNull();
});

test('超出回合、气量或药囊上限时不预测非法操作', () => {
  for (const bad of [-1, 1.1, Infinity, NaN, 13]) {
    expect(deriveTournamentAdvisor({ ...tour, turn: bad }).moves).toEqual([]);
    expect(deriveTournamentAdvisor({ ...tour, turns: bad }).moves).toEqual([]);
    expect(
      deriveTournamentAdvisor({ ...tour, fighters: [{ ...me, qi: bad }] })
        .moves,
    ).toEqual([]);
    expect(
      deriveTournamentAdvisor({ ...tour, pills: bad }).moves[3].blocked,
    ).toBe('missing');
  }
  expect(deriveTournamentAdvisor({ ...tour, turn: 12 }).moves).toEqual([]);
  expect(
    deriveTournamentAdvisor({ ...tour, fighters: [{ ...me, qi: 6 }] }).moves,
  ).toEqual([]);
  expect(deriveTournamentAdvisor({ ...tour, pills: 4 }).moves[3].blocked).toBe(
    'missing',
  );
  expect(
    deriveTournamentAdvisor({ ...tour, phase: 'pick', fighters: [] }).phase,
  ).toBe('missing');
});

test('折叠挂载及快照更新派生调用为零，展开一次，实局变化才更新', async () => {
  const derive = spyOn(advisor, 'deriveTournamentAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page({ sect: { disciples: [disciple] } }));
    });
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    const next = { ...tour, intent: 'guard' };
    act(() => tree.update(page({ tour: next })));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(button.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(tree.root.findAllByType('li')).toHaveLength(4);
    const text = () => JSON.stringify(tree.toJSON());
    expect(text()).toContain('Includes 26 counter damage taken');
    expect(text()).toContain('140–172');
    act(() => tree.update(page({ tour: { ...next } })));
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page({ tour })));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Includes 52 counter damage dealt');
    act(() => button.props.onClick());
    act(() => tree.update(page({ tour: { ...tour, phase: 'pick' } })));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(body.props.hidden).toBe(true);
    act(() => button.props.onClick());
    expect(text()).toContain('Against Wood');
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
    expect(text()).toContain('迎战木属性对手');
    expect(text()).toContain('李云');
    expect(text()).not.toMatch(/NaN|undefined|Infinity|games\.wendao|\{\{/);
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
    await i18n.changeLanguage('en');
  }
});

test('空、残缺、异常及完赛快照安全降级，未知五行或招式不冒充中性伤害', () => {
  const cases = [
    null,
    {},
    { sect: null },
    { sect: { disciples: null } },
    { tour: {} },
    { tour: { ...tour, fighters: [null] } },
    { tour: { ...tour, opponent: null } },
    { tour: { ...tour, phase: 'over' } },
    { tour: { ...tour, phase: 'unknown' } },
  ];
  for (const bad of [
    null,
    -1,
    0.5,
    NaN,
    Infinity,
    123456789123456789,
    {},
    'constructor',
    '__proto__',
  ]) {
    expect(elementEdge(0, bad)).toBeNull();
    const invalid = { ...tour, intent: bad };
    expect(deriveTournamentAdvisor(invalid).moves).toEqual([]);
    const missing = { ...tour, fighters: [{ ...me, element: bad }] };
    expect(deriveTournamentAdvisor(missing).moves).toEqual([]);
    cases.push(
      { tour: invalid },
      { tour: missing },
      { tour: { ...tour, current: bad, pills: bad, turn: bad } },
      { tour: { ...tour, fighters: [{ ...me, power: bad, name: bad }] } },
      { tour: { ...tour, opponent: { ...opponent, hp: bad } } },
      { tour: { ...tour, pills: bad, fighters: [{ ...me, qi: bad }] } },
      {
        sect: {
          pills: { heal: bad },
          disciples: [
            null,
            {},
            { ...disciple, name: bad, element: bad },
            { ...disciple, id: 2, power: bad },
          ],
        },
        rules: { team_size: bad, pouch_pills: bad },
      },
    );
  }
  expect(deriveTournamentAdvisor(null).team).toEqual([]);
  expect(deriveTournamentAdvisor({ tour: { ...tour, phase: 'over' } })).toEqual(
    { phase: 'over' },
  );
  let tree;
  try {
    act(() => {
      tree = create(page({ tour }));
    });
    act(() => tree.root.findByType('button').props.onClick());
    for (const data of cases) {
      act(() => tree.update(page(data)));
      expect(JSON.stringify(tree.toJSON())).not.toMatch(
        /NaN|undefined|Infinity|\[object Object\]|games\.wendao|\{\{/,
      );
    }
  } finally {
    act(() => tree?.unmount());
  }
});
