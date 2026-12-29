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
import { beforeAll, expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceMentorAdvisorPanel from './AllianceMentorAdvisorPanel';
import { deriveAllianceMentorAdvisor as derive } from './alliance_mentor_advisor';

const day = '2027-01-05';
const reward = {
  stone: 80,
  herb: 20,
  ore: 12,
  essence: 4,
  contribution: 6,
  bonus_pct: 0,
};
const bonus = {
  stone: 108,
  herb: 27,
  ore: 16,
  essence: 5,
  contribution: 8,
  bonus_pct: 35,
};
const snapshot = {
  alliance: { id: 7 },
  self: 1,
  names: { 2: '云岫', 3: '长风' },
  day: '2027-01-04',
  utcDay: day,
  member: { contribution: 50 },
  mentor: {
    day,
    postable: true,
    learnable: true,
    generates: [2, 3, 1, 4, 0],
    posts: [{ user_id: 2, element: 0, learners: 2 }],
    reward,
    bonus_reward: bonus,
  },
};
const wall = (changes, props) => ({
  ...snapshot,
  ...props,
  mentor: { ...snapshot.mentor, ...changes },
});
const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

test('五行相生顺序、逐项取整、请教差额与每位学员回礼分别按传功规则计算', () => {
  for (const [from, next] of [
    [0, 2],
    [2, 1],
    [1, 3],
    [3, 4],
    [4, 0],
  ]) {
    const posts = [{ user_id: 2, element: from }];
    const result = derive(wall({ posts }, { element: next }));
    expect(result).toMatchObject({
      canPost: true,
      canLearn: true,
      postRemaining: 1,
      learnRemaining: 1,
      suggested: next,
      expected: bonus,
      maximumOnly: false,
      extra: { stone: 28, herb: 7, ore: 4, essence: 1, contribution: 2 },
      focus: { userId: 2, name: '云岫', matched: true },
      teaching: {
        from: next,
        stone: 20,
        herb: 4,
        bonusStone: 27,
        bonusHerb: 5,
      },
    });
    expect(derive(wall({ posts }, { element: from }))).toMatchObject({
      focus: { matched: false },
      suggested: next,
      teaching: { from, next },
    });
  }
});

test('不改动原墙，排除自己，相生优先，再按人数和用户编号稳定排序，保留手选同门', () => {
  const posts = Object.freeze(
    [
      { user_id: 1, element: 1, learners: 0 },
      { user_id: 2, element: 0, learners: 20 },
      { user_id: 9, element: 4, learners: 2 },
      { user_id: 3, element: 4, learners: 2 },
      { user_id: 4, element: 4, learners: 4 },
    ].map(Object.freeze),
  );
  const result = derive(wall({ posts }, { target: 2 }));
  expect(result.teachers.map((row) => row.userId)).toEqual([4, 3, 9, 2]);
  expect(result.teachers[0].name).toBe('#4');
  expect(result.focus).toMatchObject({ userId: 2, selected: true });
  expect(result.suggested).toBe(2);
  expect(result).toMatchObject({
    postRemaining: 0,
    canPost: false,
    canLearn: true,
    teaching: { from: 1, next: 3, waiting: true },
  });
  expect(derive(wall({ posts }, { target: 1 })).focus.userId).toBe(4);
  expect(derive(wall({ posts }, { target: 99, element: 2 })).focus.userId).toBe(
    2,
  );
});

test('普通与相生预览分别受库存截断，省略的资源为零，已参悟只读实收', () => {
  const capped = wall({
    reward: { herb: 1, essence: 1, contribution: 6 },
    bonus_reward: { herb: 1, essence: 1, contribution: 8, bonus_pct: 35 },
  });
  expect(derive(capped)).toMatchObject({
    expected: { stone: 0, herb: 1, ore: 0, essence: 1, contribution: 8 },
    extra: { stone: 0, herb: 0, ore: 0, essence: 0, contribution: 2 },
  });
  expect(
    derive(wall({ reward: capped.mentor.reward, bonus_reward: undefined })),
  ).toMatchObject({
    maximumOnly: true,
    expected: { stone: 0, herb: 1, ore: 0, essence: 1, contribution: 8 },
  });
  const gain = { ...bonus, stone: 1, ore: 0 };
  expect(derive(wall({ learned: true, gain }))).toMatchObject({
    postRemaining: 1,
    canPost: true,
    learnRemaining: 0,
    canLearn: false,
    expected: null,
    gain,
    teachers: [],
  });
  expect(
    derive(
      wall({
        posted: true,
        learned: true,
        taught_today: 2,
        total_taught: 5,
        feedback: { stone: 47, herb: 9 },
      }),
    ),
  ).toMatchObject({
    canPost: false,
    postRemaining: 0,
    learnRemaining: 0,
    teaching: null,
    taught: 2,
    total: 5,
    feedback: { stone: 47, herb: 9 },
    gain: null,
    expected: null,
  });
});

test('同一库存下两档预览必须一致，未创角暂存的器魂不能单独解锁参悟', () => {
  for (const key of ['stone', 'herb', 'ore', 'essence']) {
    expect(derive(wall({ reward: { ...reward, [key]: 1 } }))).toEqual({
      status: 'refresh',
    });
  }
  const onlyEssence = {
    reward: { contribution: 6, essence: 1 },
    bonus_reward: { contribution: 8, essence: 1, bonus_pct: 35 },
  };
  expect(derive(wall(onlyEssence, { has_hero: true }))).toMatchObject({
    canLearn: true,
    expected: { essence: 1, contribution: 8 },
  });
  for (const data of [
    wall(onlyEssence, { has_hero: false }),
    wall({ reward: { contribution: 6, essence: 0 }, bonus_reward: null }),
    wall({ reward: null, bonus_reward: { contribution: 8, essence: 0 } }),
  ])
    expect(derive(data)).toMatchObject({
      canLearn: false,
      stockFull: true,
      learnRemaining: 1,
      expected: null,
    });
});

test('精简授业记录不重复发帖、不臆造回礼和累计次数，拒绝矛盾的收据', () => {
  const own = { user_id: 1, element: 2 };
  expect(derive(wall({ taught_today: 2, posts: [own] }))).toMatchObject({
    teaching: { waiting: false },
    own: { learners: 2 },
    feedback: null,
    total: null,
  });
  expect(
    derive(wall({ taught_today: 1, feedback: { stone: 1 } })),
  ).toMatchObject({
    canPost: false,
    postRemaining: 0,
    teaching: null,
    feedback: { stone: 1, herb: 0 },
  });
  for (const changes of [
    { taught_today: 2, total_taught: 1 },
    { taught_today: 1, posts: [{ ...own, learners: 2 }] },
    { taught_today: 1, feedback: { stone: 28 } },
    { taught_today: 1, feedback: { herb: 6 } },
    { taught_today: 2, feedback: { stone: 1 } },
    { taught_today: 1, feedback: [] },
    { learned: true, gain: { ...bonus, ore: Infinity } },
  ])
    expect(derive(wall(changes))).toEqual({ status: 'refresh' });
  const compactGain = { ...bonus, bonus_pct: undefined };
  expect(derive(wall({ gain: compactGain }))).toMatchObject({
    learned: true,
    gain: bonus,
    expected: null,
  });
});

test('次数与可操作资格分离，满仓、无同门、墙满和服务端禁用均不虚报收益', () => {
  for (const [changes, missingTeacher] of [
    [{ posts: [] }, 1],
    [{ posts: [{ user_id: 1, element: 0 }] }, 1],
    [{ stock_full: true }, 0],
    [{ learnable: false }, 0],
  ]) {
    expect(derive(wall(changes))).toMatchObject({
      canLearn: false,
      learnRemaining: 1,
      expected: null,
      teachers: [],
      missingTeacher,
    });
  }
  const posts = Array.from({ length: 30 }, (_, i) => ({
    user_id: i + 2,
    element: 0,
  }));
  expect(derive(wall({ posts }))).toMatchObject({
    wallFull: true,
    canPost: false,
    postRemaining: 1,
    canLearn: true,
  });
  expect(derive(wall({ postable: false }))).toMatchObject({
    canPost: false,
    postRemaining: 1,
    teaching: null,
  });
});

test('精简快照缺发帖数组仍可传功，缺预览只给理论上限，不推算已领取金额', () => {
  const compact = { allianceId: 7, self: 1, mentor: { day, postable: true } };
  expect(derive(compact)).toMatchObject({
    canPost: true,
    canLearn: false,
    missingTeacher: 1,
  });
  const mentor = { day, learnable: true, posts: [{ user_id: 2, element: 4 }] };
  expect(derive({ ...compact, mentor })).toMatchObject({
    expected: bonus,
    maximumOnly: true,
    extra: null,
    suggested: 0,
    focus: { name: '#2', learners: 0 },
  });
  expect(
    derive({ ...compact, mentor: { ...mentor, learned: true } }),
  ).toMatchObject({
    gain: null,
    expected: null,
    learnRemaining: 0,
  });
  const partial = { stone: 1, herb: 1, contribution: 8 };
  expect(derive(wall({ reward: null, bonus_reward: partial }))).toMatchObject({
    expected: { ...partial, ore: 0, essence: 5 },
    maximumOnly: true,
    extra: null,
  });
  expect(derive(wall({ gain: partial }))).toMatchObject({
    gain: null,
    learned: true,
    expected: null,
  });
});

test('盟贡入账必须小于 2^53，空间不足时先选普通参悟，给出相生及普通缺口', () => {
  const posts = [
    { user_id: 2, element: 4 },
    { user_id: 3, element: 2 },
  ];
  const at = (room, target) =>
    derive(
      wall(
        { posts },
        { memberContribution: Number.MAX_SAFE_INTEGER - room, target },
      ),
    );
  expect(at(8)).toMatchObject({
    focus: { userId: 2 },
    expected: bonus,
    bonusGap: 0,
  });
  expect(at(7)).toMatchObject({
    focus: { userId: 3 },
    expected: reward,
    suggested: 0,
    bonusGap: 1,
  });
  expect(at(6, 2)).toMatchObject({
    canLearn: true,
    focus: { userId: 2 },
    suggested: 4,
    expected: reward,
    gap: 0,
    bonusGap: 2,
    extra: null,
  });
  expect(at(5)).toMatchObject({
    canLearn: false,
    learnRemaining: 1,
    gap: 1,
    bonusGap: 3,
    expected: null,
    teachers: [],
  });
});

test('UTC 切日和回拨均丢弃旧墙，锁定、非成员与异常数据不泄露旧推荐', () => {
  for (const utcDay of ['2027-01-04', '2027-01-06'])
    expect(derive({ ...snapshot, utcDay })).toEqual({ status: 'stale' });
  for (const data of [{ alliance: null }, { list: [] }, { allianceId: 0 }])
    expect(derive(data)).toEqual({ status: 'join' });
  const trap = {
    get day() {
      throw new Error('unreadable');
    },
  };
  for (const data of [
    null,
    undefined,
    {},
    { mentor: trap },
    wall({ day: '2027-02-29' }),
    wall({ locked: true }),
    wall({ locked: 0 }),
    wall({ learnable: 'true' }),
    wall({}, { allianceId: 8 }),
    wall({}, { has_hero: 'false' }),
    wall({
      posts: [
        {
          user_id: 2,
          get element() {
            throw new Error('bad post');
          },
        },
      ],
    }),
    wall({ posts: {} }),
    wall({ posts: new Array(1000000) }),
    wall({ posts: [null] }),
    wall({ posts: [{ user_id: 2, element: 5 }] }),
    wall({ posts: [{ user_id: 2, element: 0, learners: -1 }] }),
    wall({ posts: [snapshot.mentor.posts[0], snapshot.mentor.posts[0]] }),
    wall({ generates: [2, 3, 1, 4, 1] }),
    wall({ feedback: { herb: Infinity } }),
    wall({ bonus_reward: { ...bonus, essence: -3 } }),
    wall({ reward: { ...reward, stone: NaN } }),
    wall({ taught_today: 2 ** 53 }),
    wall({}, { self: Symbol('bad') }),
    wall({}, { memberContribution: -1 }),
    wall(
      {},
      {
        element: {
          valueOf: () => {
            throw new Error('coercion');
          },
        },
      },
    ),
  ])
    expect(derive(data)).toEqual({ status: 'refresh' });
  const result = derive(
    wall(
      {
        posts: [{ user_id: 2, element: -0, learners: -0 }],
        taught_today: -0,
        feedback: { stone: -0 },
      },
      { element: -0, names: { 2: {} } },
    ),
  );
  expect(result.focus.name).toBe('#2');
  JSON.stringify(result, (_, value) => {
    if (typeof value === 'number') {
      expect(Number.isSafeInteger(value)).toBe(true);
      expect(Object.is(value, -0)).toBe(false);
    }
    return value;
  });
});

test('顾问仅有折叠开关，缺导师、等待授业、失效与换盟时不展示错误的行动建议', () => {
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <AllianceMentorAdvisorPanel snapshot={value} />
    </I18nextProvider>
  );
  const tree = create(page(snapshot));
  try {
    const toggle = tree.root.findByType('button');
    const content = () => JSON.stringify(tree.toJSON());
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(content()).not.toContain('云岫');
    act(() => toggle.props.onClick());
    expect(
      tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(content()).toContain('改用水参悟');
    expect(content()).toContain('其中相生多得');
    expect(content()).toContain('器魂 +1 · 盟贡 +2');
    for (const [data, label] of [
      [wall({ posts: [{ user_id: 1, element: 4 }] }), '还没有盟友参悟此帖'],
      [wall({ posts: [] }), '还缺 1 位盟友发帖'],
      [wall({ posted: true, learned: true }), '换盟不会恢复次数'],
      [wall({ stock_full: true }), '仓库已满'],
      [wall({ locked: true }), '请刷新传功墙'],
      [{ ...snapshot, utcDay: '2027-01-06' }, '传功日期已变化'],
      [{ alliance: null }, '加入仙盟'],
    ]) {
      act(() => tree.update(page(data)));
      expect(content()).toContain(label);
      expect(content()).not.toContain('云岫');
      expect(content()).not.toMatch(/NaN|Infinity|\{\{|games\.wendao/);
    }
    act(() => toggle.props.onClick());
    expect(
      tree.root.findAllByProps({
        'data-testid': 'alliance-mentor-advisor-report',
      }),
    ).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
  }
});
