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
import * as advisor from './officers_advisor';
import {
  deriveOfficersAdvisor,
  officerPostBonus,
  officerRankScore,
  officersAdvisorView,
} from './officers_advisor';
import OfficersAdvisorPanel from './OfficersAdvisorPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN, en },
    fallbackLng: false,
  });
});

const posts = ['teaching', 'alchemy', 'garden', 'guardian'];
const officers = posts.map((post, i) => ({
  post,
  disciple_id: i + 1,
  active: true,
}));
const disciples = [
  { id: 1, realm: 1, talent: 1, name: [0, 0, -1] },
  { id: 2, realm: 1, talent: 3, name: [1, 1, -1] },
  { id: 3, realm: 2, talent: 3, name: [2, 2, -1] },
  { id: 4, realm: 3, talent: 3, name: [3, 3, -1] },
  { id: 5, realm: 6, talent: 5, name: [4, 4, -1] },
];
const sect = { now: 100, founded: true, officers, disciples };

function page(snapshot) {
  return (
    <I18nextProvider i18n={i18n}>
      <OfficersAdvisorPanel {...officersAdvisorView(snapshot)} />
    </I18nextProvider>
  );
}

const picks = (report) =>
  report.slots.map((row) => row.recommended?.id ?? null);

test('四席在开宗时一同开放，升殿只增加弟子容量，筑基凡品零分仍能任职', () => {
  for (const snapshot of [
    null,
    {},
    { founded: false, disciples },
    { buildings: [{ key: 'hall', level: 0 }], disciples },
  ]) {
    const report = deriveOfficersAdvisor(snapshot);
    expect(report.unlocked).toBe(0);
    expect(report.slots).toEqual([]);
    expect(report.bonus).toEqual({});
  }
  for (const level of [1, 2, 10]) {
    const report = deriveOfficersAdvisor({
      buildings: [{ key: 'hall', level }],
      disciples: [disciples[0]],
    });
    expect(report).toMatchObject({
      total: 4,
      unlocked: 4,
      active: 0,
      vacancies: 4,
      eligible: 1,
    });
    expect(report.slots.map((s) => s.post)).toEqual(posts);
    expect(report.priorities.map((s) => s.post)).toEqual(['guardian']);
    expect(report.slots[3]).toMatchObject({
      vacant: true,
      recommended: { id: 1, score: 0 },
      delta: { mission_pct: 8, combat_pct: 6 },
    });
  }
  expect(
    deriveOfficersAdvisor({ founded: true, disciples: null }).vacancies,
  ).toBe(4);
});

test('Go officerRankScore 仅使用境界和资质，七种加成覆盖全部取整边界', () => {
  expect(officerRankScore({ realm: 0, talent: 5 })).toBeNull();
  expect(officerRankScore({ realm: 4, talent: 5 })).toBe(10);
  expect(officerRankScore({ realm: 6, talent: 5 })).toBe(10);
  // Rows from pkg/wendao Sect.View().OfficerBonus, ordered by rank 0..10.
  const expected = [
    [12, 6, 10, 12, 10, 8, 6],
    [14, 7, 11, 13, 12, 9, 7],
    [16, 8, 12, 15, 13, 10, 8],
    [17, 10, 13, 16, 15, 10, 9],
    [19, 11, 14, 17, 16, 11, 10],
    [21, 12, 15, 19, 18, 12, 11],
    [23, 13, 16, 20, 19, 13, 11],
    [25, 14, 17, 21, 21, 14, 12],
    [26, 16, 18, 22, 22, 14, 13],
    [28, 17, 19, 24, 24, 15, 14],
    [30, 18, 20, 25, 25, 16, 15],
  ];
  for (const [score, values] of expected.entries()) {
    const rank = officerRankScore({
      realm: 1 + Math.floor(score / 2),
      talent: 1 + (score % 2),
      trait: 'brave',
      element: -1,
      layer: 9,
      combat_power: Infinity,
    });
    expect(rank).toBe(score);
    const [
      teaching_pct,
      alchemy_score,
      alchemy_disc,
      garden_time_pct,
      garden_yield,
      mission_pct,
      combat_pct,
    ] = values;
    expect(officerPostBonus('teaching', rank)).toEqual({ teaching_pct });
    expect(officerPostBonus('alchemy', rank)).toEqual({
      alchemy_score,
      alchemy_disc,
    });
    expect(officerPostBonus('garden', rank)).toEqual({
      garden_time_pct,
      garden_yield,
    });
    expect(officerPostBonus('guardian', rank)).toEqual({
      mission_pct,
      combat_pct,
    });
  }
});

test('满席换人会统筹连锁调任，不重复、不降低任何已生效的加成', () => {
  const report = deriveOfficersAdvisor(sect);
  expect(report).toMatchObject({
    active: 4,
    vacancies: 0,
    eligible: 5,
    bonus: {
      teaching_pct: 12,
      alchemy_score: 8,
      alchemy_disc: 12,
      garden_time_pct: 17,
      garden_yield: 16,
      mission_pct: 13,
      combat_pct: 11,
    },
  });
  expect(report.slots.map((s) => s.current.score)).toEqual([0, 2, 4, 6]);
  // Assigning #5 directly to teaching gives 18/30 = 0.6. The chain
  // improves all four posts for a combined normalized gain above 0.61.
  expect(picks(report)).toEqual([2, 3, 4, 5]);
  expect(report.slots.map((s) => s.delta)).toEqual([
    { teaching_pct: 4 },
    { alchemy_score: 3, alchemy_disc: 2 },
    { garden_time_pct: 3, garden_yield: 3 },
    { mission_pct: 3, combat_pct: 4 },
  ]);
  expect(report.priorities[0].post).toBe('guardian');
  expect(
    picks(
      deriveOfficersAdvisor({ ...sect, disciples: disciples.toReversed() }),
    ),
  ).toEqual(picks(report));
});

test('席位已最佳时留任，候选在截断分上并列也不产生零收益换人', () => {
  const tied = Array.from({ length: 5 }, (_, i) => ({
    ...disciples[0],
    id: i + 1,
  }));
  const other = officers.map((slot) => ({
    ...slot,
    disciple_id: slot.disciple_id + 1,
  }));
  const best = deriveOfficersAdvisor({ officers: other, disciples: tied });
  expect(picks(best)).toEqual([2, 3, 4, 5]);
  expect(best.priorities).toEqual([]);
  const better = deriveOfficersAdvisor({
    ...sect,
    disciples: [...tied.slice(0, 4), disciples[4]],
  });
  expect(picks(better)).toEqual([5, 2, 3, 4]);
  expect(better.priorities.map((s) => s.post)).toEqual(['teaching']);
});

test('出征、历练、驻守、受伤和暂停均不计入收益，伤愈边界以宗门快照为准', () => {
  const roster = [
    { ...disciples[0], injured: 101 },
    { ...disciples[1], mission: -1 },
    { ...disciples[2], mission: 12 },
    { ...disciples[3], outpost: 1 },
    { ...disciples[4], injured: 100, job: 'field' },
    { ...disciples[4], id: 6, realm: 0 },
    { ...disciples[4], id: 7 },
  ];
  const input = {
    now: 100,
    disciples: roster,
    expedition: { active: { team: [7] } },
    officers: [
      { ...officers[0], active: false, suspended: true, teaching_pct: 12 },
      ...officers.slice(1),
    ],
  };
  const paused = deriveOfficersAdvisor(input);
  expect(paused).toMatchObject({
    active: 0,
    vacancies: 0,
    eligible: 1,
    bonus: {},
  });
  expect(paused.slots.every((s) => s.suspended)).toBe(true);
  expect(picks(paused).filter(Boolean)).toEqual([5]);
  expect(paused.slots[0].delta).toEqual({ teaching_pct: 30 });
  const healed = deriveOfficersAdvisor({ ...input, now: 101, officers });
  expect(healed.bonus).toEqual({ teaching_pct: 12 });
  expect(healed.eligible).toBe(2);
  const stale = deriveOfficersAdvisor({ ...input, now: 101 });
  expect(stale.eligible).toBe(1);
  expect(stale.bonus).toEqual({});
});

test('大比或论剑的占用提示不暂停在任增益，也不影响任命资格', () => {
  const report = deriveOfficersAdvisor({
    ...sect,
    expedition: { busy: [1, 2, 3, 4, 5] },
  });
  expect(report.active).toBe(4);
  expect(report.eligible).toBe(5);
  expect(report.bonus.teaching_pct).toBe(12);
  expect(picks(report)).toEqual([2, 3, 4, 5]);
});

test('精简视图可用弟子职位补全，无法核实的在任者保留服务端加成', () => {
  const report = deriveOfficersAdvisor({
    disciples: [{ ...disciples[0], officer_post: 'teaching' }, disciples[4]],
    officers: [
      null,
      { post: 'alchemy', disciple_id: 42, active: true, alchemy_score: 11 },
    ],
    officer_bonus: { alchemy_disc: 14, mission_pct: 12 },
  });
  expect(report.bonus).toEqual({
    teaching_pct: 12,
    alchemy_score: 11,
    alchemy_disc: 14,
    mission_pct: 12,
  });
  expect(report.slots[0].current.id).toBe(1);
  expect(report.slots[1]).toMatchObject({
    incomplete: true,
    recommended: null,
  });
  expect(report.slots[3]).toMatchObject({
    incomplete: true,
    recommended: null,
  });
});

test('重复职位和编号按 Go 职位顺序去重，缺编号的在任席不能当成空位', () => {
  const report = deriveOfficersAdvisor({
    disciples: [
      { ...disciples[4], officer_id: 7, officer_post: 'guardian' },
      { ...disciples[0], officer_id: 7, officer_post: 'garden' },
      { ...disciples[4], id: 1 },
    ],
    officers: [
      { post: 'alchemy', disciple_id: 5, active: true, alchemy_score: 18 },
      { post: 'teaching', disciple_id: 5, active: true },
      { post: 'teaching', disciple_id: 0 },
      { post: 'teaching', disciple_id: NaN },
      { post: 'garden', active: true, officer_id: -1 },
      { post: 'guardian', active: true, officer_id: 5 },
    ],
  });
  expect(report).toMatchObject({
    active: 3,
    vacancies: 1,
    eligible: 2,
    bonus: { teaching_pct: 30, garden_time_pct: 12, garden_yield: 10 },
  });
  expect(report.slots.map((s) => s.current?.id ?? null)).toEqual([
    5,
    null,
    1,
    null,
  ]);
  expect(report.slots[3]).toMatchObject({
    incomplete: true,
    recommended: null,
  });
  expect(picks(report)).toEqual([5, null, 1, null]);
  expect(report.priorities).toEqual([]);
});

test('快照收益与评分不符时保留原任，不将同一弟子调往其他职位', () => {
  const report = deriveOfficersAdvisor({
    officers: [officers[0], officers[1], officers[2]],
    officer_bonus: { teaching_pct: 19, alchemy_score: 18 },
    disciples: [
      disciples[0],
      disciples[1],
      { ...disciples[2], injured: 90 },
      disciples[4],
    ],
  });
  expect(report.slots[1].bonus).toEqual({ alchemy_score: 18 });
  expect(report.slots[2]).toMatchObject({
    active: true,
    incomplete: true,
    bonus: { garden_time_pct: 17, garden_yield: 16 },
    recommended: null,
  });
  expect(report.slots[0]).toMatchObject({
    current: { id: 1 },
    incomplete: true,
    bonus: { teaching_pct: 19 },
    recommended: null,
    delta: {},
  });
  expect(picks(report).filter(Boolean)).toEqual([5]);
});

test('坏档和未知职位安全降级，异常显示属性不影响合法弟子，重复编号只分配一次', () => {
  for (const bad of [
    -1,
    1.5,
    NaN,
    Infinity,
    2 ** 54,
    {},
    'constructor',
    '__proto__',
  ]) {
    const d = disciples[4];
    const report = deriveOfficersAdvisor({
      founded: true,
      now: bad,
      officers: [
        null,
        { post: bad, disciple_id: 1 },
        { post: 'teaching', disciple_id: bad, active: true, teaching_pct: bad },
      ],
      officer_bonus: { alchemy_score: bad },
      disciples: [
        null,
        {},
        { ...d, id: bad },
        { ...d, id: 2, realm: bad },
        { ...d, id: 3, talent: bad },
        { ...d, id: 4, injured: bad },
        { ...d, id: 5, mission: bad },
        { ...d, id: 6, outpost: bad },
        { ...d, id: 1, element: bad, trait: bad, name: [bad, 1, -1] },
        { ...d, id: 1 },
      ],
    });
    expect(report.eligible).toBe(1);
    expect(report.bonus).toEqual({});
    expect(picks(report).filter(Boolean)).toEqual([1]);
    expect(officerPostBonus(bad, 1)).toEqual({});
    expect(officerPostBonus('teaching', bad)).toEqual({});
  }
});

test('超长名单线性读取至末尾，保留最后四名强者，返回和渲染规模仅取决于四席', () => {
  let reads = 0;
  const roster = Array.from({ length: 20000 }, (_, i) =>
    Object.freeze({
      id: i + 1,
      realm: i < 19996 ? 1 : 6,
      get talent() {
        reads++;
        return 1;
      },
    }),
  );
  const report = deriveOfficersAdvisor(
    Object.freeze({ disciples: Object.freeze(roster) }),
  );
  expect(reads).toBeLessThanOrEqual(2 * roster.length);
  expect(picks(report)).toEqual([19997, 19998, 19999, 20000]);
  expect(report.slots).toHaveLength(4);
  expect(report.priorities).toHaveLength(4);
});

test('折叠和折叠期更新派生零次，展开只读展示当前、推荐、净增益，切换快照不残留', async () => {
  const derive = spyOn(advisor, 'deriveOfficersAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page(sect)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(body.findAllByType('li')).toHaveLength(4);
    const text = () => JSON.stringify(tree.toJSON());
    expect(text()).toContain('建议换人');
    expect(text()).toContain('李云 · 评分 0/10');
    expect(text()).toContain('王风 · 评分 2/10');
    const teaching = body.findByProps({ 'data-post': 'teaching' });
    expect(teaching.findByType('b').children.join('')).toBe('(+4%)');
    expect(
      body
        .findByProps({ 'data-post': 'alchemy' })
        .findAllByType('b')
        .map((b) => b.children.join('')),
    ).toEqual(['(+3)', '(+2%)']);
    act(() => tree.update(page({ ...sect, res: { stone: 1000 } })));
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page({ ...sect, disciples: disciples.slice(0, 4) })));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(text()).toContain('已最佳');
    act(() => button.props.onClick());
    act(() => tree.update(page({ founded: true, disciples: null })));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(body.props.hidden).toBe(true);
    act(() => button.props.onClick());
    expect(text()).toContain('空缺待补');
    expect(text()).not.toContain('李云');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(text()).toContain('No candidate available');
    act(() =>
      tree.update(
        page({
          founded: true,
          officers: [null],
          disciples: [
            null,
            {
              id: 23,
              realm: 2,
              talent: 3,
              name: [{}, 0, -1],
              element: Infinity,
            },
          ],
        }),
      ),
    );
    expect(text()).toContain('#23');
    expect(text()).not.toMatch(
      /undefined|NaN|Infinity|object Object|games\.wendao|{{/,
    );
    act(() => tree.update(page(null)));
    expect(text()).toContain('0/4 posts unlocked');
    expect(body.findAllByType('li')).toHaveLength(0);
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
    await i18n.changeLanguage('zh-CN');
  }
});
