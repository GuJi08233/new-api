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
import zhCN from '../../../i18n/locales/zh-CN.json';
import MissionAdvisorPanel from './MissionAdvisorPanel';
import * as advisor from './mission_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

// MissionView entries from pkg/wendao/content.go and view.go.
const patrol = {
  key: 'patrol',
  unlocked: true,
  hall: 1,
  power: 10,
  size: 1,
  seconds: 1800,
  element: -1,
  reward: { stone: 60, herb: 30, rep: 5 },
};
const herbs = {
  key: 'herbs',
  unlocked: true,
  hall: 1,
  power: 16,
  size: 2,
  seconds: 3600,
  element: 1,
  reward: { herb: 160, rep: 5 },
  drops: [{ pill: 'heal', pct: 30 }],
};
const secret = {
  key: 'secret',
  unlocked: true,
  hall: 5,
  power: 250,
  size: 3,
  seconds: 28800,
  element: 3,
  reward: { stone: 1000, ore: 400, rep: 60 },
  drops: [
    { pill: 'break', pct: 35 },
    { pill: 'marrow', pct: 8 },
  ],
};
const abyss = {
  key: 'abyss',
  hall: 7,
  unlocked: true,
  size: 3,
  power: 600,
  seconds: 28800,
  element: 2,
  reward: { stone: 2500, herb: 600, ore: 800, rep: 120 },
};
const heaven = {
  key: 'heaven',
  hall: 9,
  unlocked: true,
  size: 3,
  power: 1500,
  seconds: 43200,
  element: -1,
  reward: { stone: 6000, herb: 1500, ore: 2000, rep: 250 },
};
const disciple = (id, power, element = 0, extra = {}) => ({
  id,
  power,
  element,
  mission: 0,
  injured: 0,
  ...extra,
});
const snapshot = {
  now: 100,
  founded: true,
  buildings: [{ key: 'hall', level: 3 }],
  disciples: [disciple(1, 14, 1, { name: [0, 0, 1] }), disciple(2, 13)],
  missions: [],
  mission_slots: 2,
  catalog: [herbs, patrol],
};
const report = (sect) =>
  advisor.deriveMissionAdvisor(advisor.missionAdvisorView(sect));

test('Go TestMissionChance 的采药向量与日常选择器使用同一公式', () => {
  for (const [members, library, expected] of [
    [[disciple(1, 16)], 0, 70],
    [[disciple(1, 16, 1)], 2, 84],
    [[disciple(1, 40, 1), disciple(2, 40, 1)], 0, 95],
    [[disciple(1, 1)], 0, 10],
    [[disciple(1, 4, 1), disciple(2, 4, 1)], 2, 59],
    [[disciple(1, 12)], 0, 53],
  ]) {
    expect(advisor.missionChance(herbs, members, library)).toBe(expected);
    const { ranking } = report({
      buildings: [{ key: 'library', level: library }],
      mission_slots: 1,
      catalog: [herbs],
      disciples: members,
    });
    expect(ranking[0].chance).toBe(expected);
  }
});

test('只用基础战力，先保底 10% 再叠护法、纪事、大阵、秘卷，最后封顶 95%', () => {
  const sect = {
    mission_slots: 1,
    catalog: [secret],
    officer_bonus: { mission_pct: 8 },
    chronicle_bonus: { combat_pct: 5 },
    grand_array: { bonus: { mission_pct: 2 } },
    manual_bonuses: { mission_pct: 15, injury_reduce_pct: 40 },
    disciples: [disciple(1, 1, 0, { combat_power: 600 })],
  };
  expect(report(sect)).toMatchObject({
    bonusPct: 30,
    injurySeconds: 4320,
    recommendations: [{ chance: 40, failure: 60, power: 1 }],
  });
  expect(
    report({ ...sect, disciples: [disciple(1, 250)] }).ranking[0].chance,
  ).toBe(95);
});

test('结算逐项取整，失败也有三成收益；排行按小时而非单次奖励', () => {
  const { ranking, injurySeconds } = report({
    ...snapshot,
    disciples: [disciple(1, 10)],
  });
  expect(injurySeconds).toBe(7200);
  expect(ranking.map((r) => r.key)).toEqual(['patrol', 'herbs']);
  // 23 great wins (90/45/8), 47 normal (60/30/5), 30 failures (18/9/2).
  expect(ranking[0]).toMatchObject({
    chance: 70,
    great: 23,
    failure: 30,
    seconds: 1800,
    expected: 86.24,
    hourly: 172.48,
    resources: { stone: 54.3, herb: 27.15, rep: 4.79 },
  });
  expect(ranking[1].expected).toBeGreaterThan(ranking[0].expected);
});

test('机敏先加收获再逐项取整；大胜和普通成功分别计算掉丹概率', () => {
  const { ranking } = report({
    ...snapshot,
    catalog: [herbs],
    disciples: [disciple(1, 16, 1, { trait: 'clever' })],
  });
  expect(ranking[0]).toMatchObject({
    chance: 80,
    great: 26,
    failure: 20,
    expected: 188.1,
    resources: { herb: 182.12, rep: 5.98 },
    drops: [{ pill: 'heal', pct: 27.9 }],
  });
});

test('多名福缘在同一次掷点中优先判大胜，不出现负的普通成功率', () => {
  const { ranking } = report({
    mission_slots: 1,
    catalog: [secret],
    disciples: [1, 2, 3].map((id) => disciple(id, 1, 0, { trait: 'lucky' })),
  });
  expect(ranking[0]).toMatchObject({
    chance: 10,
    great: 18,
    failure: 82,
    expected: 753.36,
    hourly: 94.17,
    drops: [
      { pill: 'break', pct: 9.36 },
      { pill: 'marrow', pct: 2.16 },
    ],
  });
});

test('单项独立组队，同时派遣为采药留木灵根，巡山让出战力最高者', () => {
  const { ranking, recommendations } = report(snapshot);
  expect(ranking[0].key).toBe('patrol');
  expect(ranking[0].team).toEqual([snapshot.disciples[0]]);
  expect(ranking[1].team).toEqual(snapshot.disciples);
  expect(
    recommendations.map((r) => [r.key, r.team.map((d) => d.id), r.chance]),
  ).toEqual([
    ['patrol', [2], 91],
    ['herbs', [1], 71],
  ]);
  expect(recommendations[1].elementBonus).toBe(10);
});

test('满编四槽的总产出与枚举所有掷点及互斥队伍的最优值一致', () => {
  const traits = ['clever', 'diligent', 'steady', 'lucky'];
  const disciples = Array.from({ length: 12 }, (_, i) =>
    disciple(i + 1, (i + 1) * 11, (i + 1) % 5, { trait: traits[i % 4] }),
  );
  const { recommendations } = report({
    buildings: [
      { key: 'hall', level: 10 },
      { key: 'library', level: 2 },
    ],
    manual_bonuses: { mission_pct: 3 },
    disciples,
    catalog: [patrol, herbs, abyss, heaven],
  });
  // Giving the best solo team to heaven would leave weaker teams elsewhere.
  expect(recommendations.map((r) => [r.key, r.hourly])).toEqual([
    ['abyss', 503.30375],
    ['heaven', 455.9975],
    ['patrol', 217.96],
    ['herbs', 212.8],
  ]);
});

test('空槽是上限，三名弟子合成两队的总收益更高', () => {
  const { recommendations, free } = report({
    buildings: [{ key: 'hall', level: 9 }],
    disciples: [disciple(1, 800), disciple(2, 800, 1), disciple(3, 800, 2)],
    catalog: [patrol, abyss, heaven],
  });
  expect(free).toBe(4);
  // Splitting into three teams yields only 1278.8975 per hour.
  expect(
    recommendations.map((r) => [r.key, r.team.map((d) => d.id), r.hourly]),
  ).toEqual([
    ['heaven', [1, 2], 771.875],
    ['abyss', [3], 562.8],
  ]);
});

test('四槽同抢机敏和福缘弟子时仍找到全局最优，等收益时节省总战力', () => {
  const traits = ['clever', 'lucky', 'steady', 'lucky', 'diligent'];
  const data = {
    buildings: [
      { key: 'hall', level: 10 },
      { key: 'library', level: 5 },
    ],
    disciples: Array.from({ length: 12 }, (_, i) =>
      disciple(i + 1, 210 + i, i % 5, { trait: traits[i % traits.length] }),
    ),
    catalog: [patrol, secret, abyss, heaven],
  };
  const { recommendations, limited } = report(data);
  expect(limited).toBe(false);
  expect(recommendations.map((r) => [r.key, r.hourly])).toEqual([
    ['abyss', 731.64125],
    ['heaven', 655.9558333333333],
    ['patrol', 217.96],
    ['secret', 213.525],
  ]);
  const ids = recommendations.flatMap((row) => row.team.map((d) => d.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(recommendations.find((row) => row.key === 'patrol').power).toBe(213);
});

test('机敏仍会增加封顶后的资源，但无额外收益的第三人留在宗门', () => {
  const { recommendations } = report({
    ...snapshot,
    catalog: [secret],
    buildings: [{ key: 'hall', level: 5 }],
    disciples: [
      disciple(1, 400),
      disciple(2, 6, 0, { trait: 'clever' }),
      disciple(3, 500),
    ],
  });
  expect(recommendations[0].chance).toBe(95);
  expect(recommendations[0].team.map((d) => d.id)).toEqual([1, 2]);
});

test('相同收益时优先少用人和战力，五行加成恰好封顶，不占用额外弟子', () => {
  const disciples = [disciple(1, 300), disciple(2, 20, 1), disciple(3, 22)];
  const data = Object.freeze({
    ...snapshot,
    disciples: Object.freeze(disciples),
    catalog: [herbs],
  });
  const { recommendations } = report(data);
  expect(recommendations[0]).toMatchObject({
    team: [disciples[1]],
    chance: 95,
    elementBonus: 10,
  });
  expect(report(data).recommendations).toEqual(recommendations);
  expect(disciples.map((d) => d.id)).toEqual([1, 2, 3]);
});

test('归队未领仍占槽，重复、未解锁、在途、受伤、下院和远征不会进入推荐', () => {
  const data = {
    ...snapshot,
    mission_slots: undefined,
    missions: [{ key: 'patrol', team: [1], end: 80 }],
    catalog: [
      herbs,
      herbs,
      patrol,
      secret,
      { ...secret, key: 'ore', unlocked: false, hall: 2 },
    ],
    expedition: { active: { team: [3] } },
    disciples: [
      disciple(1, 30),
      disciple(2, 10, 1, { injured: 100, job: 'field' }),
      disciple(3, 30),
      disciple(4, 30, 1, { mission: -1 }),
      disciple(5, 30, 1, { injured: 101 }),
      disciple(6, 30, 1, { outpost: 1 }),
      disciple(7, 30, 1, { mission: 8 }),
      disciple(2, 999),
    ],
  };
  expect(report(data)).toMatchObject({
    slots: 2,
    used: 1,
    free: 1,
    available: 1,
    traveling: 4,
    injured: 1,
    stationed: 1,
    ranking: [{ key: 'herbs' }],
    recommendations: [{ team: [data.disciples[1]] }],
  });
  for (const [hall, slots] of [
    [1, 1],
    [2, 1],
    [3, 2],
    [6, 3],
    [10, 4],
  ]) {
    expect(report({ buildings: [{ key: 'hall', level: hall }] }).slots).toBe(
      slots,
    );
  }
});

test('未知五行互不匹配，损坏数字、未知任务和缺失奖励不生成虚假收益', () => {
  for (const invalid of [NaN, Infinity, -1, 1.5, '2', {}, null]) {
    const data = {
      ...snapshot,
      buildings: [null, { key: 'library', level: invalid }],
      officer_bonus: { mission_pct: invalid },
      manual_bonuses: { injury_reduce_pct: invalid },
      disciples: [null, disciple(1, invalid), disciple(2, 10, invalid)],
      catalog: [
        null,
        { ...patrol, element: invalid, drops: [null, { pill: 'bad' }] },
        { ...herbs, power: invalid },
        { ...herbs, seconds: invalid },
        { ...herbs, size: invalid },
        { ...herbs, key: 'constructor' },
        { ...herbs, reward: { herb: invalid } },
        { ...herbs, reward: undefined },
      ],
    };
    expect(report(data)).toMatchObject({
      available: 1,
      injurySeconds: 7200,
      ranking: [
        {
          key: 'patrol',
          chance: 70,
          elementBonus: 0,
          expected: 86.24,
          drops: [],
        },
      ],
    });
  }
});

test('槽位与主殿冲突时遵循主殿上限，损坏记录仍占槽但不冒领', () => {
  const data = {
    ...snapshot,
    buildings: [{ key: 'hall', level: 2 }],
    mission_slots: 4,
    missions: [{ id: 99, key: 'patrol', team: [1], end: NaN }],
  };
  expect(report(data)).toMatchObject({
    slots: 1,
    free: 0,
    traveling: 1,
    recommendations: [],
  });
  const board = advisor.missionBoard(data);
  expect(board.slotsFull).toBe(true);
  expect(board.missions[0]).toMatchObject({ id: 99, end: null });
  for (const level of [-1, 1.1, 11, NaN, Infinity]) {
    expect(
      report({ ...snapshot, buildings: [{ key: 'hall', level }] })
        .recommendations,
    ).toEqual([]);
  }
  expect(report({ ...snapshot, founded: false }).recommendations).toEqual([]);
});

test('损坏状态、越界战力与奖励不会冒充可用的估算数据', () => {
  const data = {
    ...snapshot,
    disciples: [
      disciple(1, 12, 0, { mission: NaN }),
      disciple(2, 17, 1, { outpost: -1 }),
      disciple(3, 10, 1, { injured: Infinity }),
      disciple(4, 10, 2, { injured: -1 }),
      disciple(5, 10, 3, { injured: 1.2 }),
      disciple(6, Number.MAX_SAFE_INTEGER),
      disciple(7, 10, 4),
    ],
    catalog: [patrol, { ...herbs, reward: { herb: Number.MAX_SAFE_INTEGER } }],
  };
  expect(report(data)).toMatchObject({
    available: 1,
    recommendations: [{ key: 'patrol', team: [data.disciples[6]] }],
  });
  expect(advisor.missionChance(herbs, data.disciples)).toBe(0);
  expect(advisor.missionChance(patrol, [disciple(1, 10, -1)])).toBe(70);
});

test('超长稀疏快照的截断发生在遍历前，四个槽位的名单互斥', () => {
  const huge = (head) => {
    const values = [...head];
    values.length = 1_000_000;
    Object.defineProperty(values, head.length, {
      get() {
        throw new Error('read beyond server capacity');
      },
    });
    return values;
  };
  const catalog = huge([
    patrol,
    herbs,
    secret,
    ...['ore', 'bandits', 'ruins', 'beasts', 'abyss', 'heaven'].map((key) => ({
      ...secret,
      key,
    })),
  ]);
  const disciples = huge(
    Array.from({ length: 12 }, (_, i) => disciple(i + 1, 90 + i, i % 5)),
  );
  const data = { buildings: [{ key: 'hall', level: 10 }], catalog, disciples };
  const { recommendations, ranking, truncated } = report(data);
  expect(truncated).toBe(true);
  expect(ranking).toHaveLength(9);
  expect(recommendations).toHaveLength(4);
  expect(new Set(recommendations.map((r) => r.key)).size).toBe(4);
  const ids = recommendations.flatMap((r) => r.team.map((d) => d.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(advisor.missionBoard(data).disciples).toHaveLength(12);
  expect(
    report({ ...data, missions: huge([null, null, null, null]) })
      .recommendations,
  ).toEqual([]);
});

test('百人名单只估算宗门上限内的弟子，截断和未完成的比较均明确提示', () => {
  const traits = ['clever', 'lucky', 'steady', 'lucky', 'diligent'];
  const data = {
    buildings: [
      { key: 'hall', level: 10 },
      { key: 'library', level: 5 },
    ],
    catalog: [patrol, secret, abyss, heaven],
    disciples: Array.from({ length: 120 }, (_, i) =>
      disciple(i + 1, i < 12 ? 210 + i : 5000, i % 5, {
        trait: traits[i % traits.length],
      }),
    ),
  };
  const result = report(data);
  expect(result.truncated).toBe(true);
  expect(result.available).toBe(12);
  expect(result.ranking).toEqual(
    report({ ...data, disciples: data.disciples.slice(0, 12) }).ranking,
  );
  const ids = result.recommendations.flatMap((row) =>
    row.team.map((d) => d.id),
  );
  expect(new Set(ids).size).toBe(ids.length);
  expect(Math.max(...ids)).toBeLessThanOrEqual(12);
  let tree;
  try {
    act(() => {
      tree = create(page(data));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('超出宗门上限');
    expect(text.includes('已比较方案')).toBe(result.limited);
  } finally {
    act(() => tree?.unmount());
  }
});

const page = (sect) => (
  <I18nextProvider i18n={i18n}>
    <MissionAdvisorPanel {...advisor.missionAdvisorView(sect)} />
  </I18nextProvider>
);

test('折叠和折叠期间刷新都不派生，展开只读且只有一个原生切换按钮', () => {
  const derive = spyOn(advisor, 'deriveMissionAdvisor');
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
    act(() => tree.update(page(snapshot)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(button.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('已有空槽，可立即派队');
    expect(text).toContain('李云风');
    expect(text).toContain('单任务收益率排行');
    expect(text).toContain('30 分钟');
    expect(text).not.toContain('games.wendao.missionAdvisor.');
    act(() => button.props.onClick());
    act(() => tree.update(page(null)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(true);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('快照不完整、没有空闲弟子或已满时撤下派队建议，损坏姓名回退编号', () => {
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    act(() => tree.root.findByType('button').props.onClick());
    for (const [data, message] of [
      [null, '槽位信息不全'],
      [{}, '槽位信息不全'],
      [{ ...snapshot, disciples: null }, '弟子不足'],
      [{ ...snapshot, missions: [null, { key: 'unknown' }] }, '全部槽位已满'],
      [{ ...snapshot, catalog: null }, '暂无可评估'],
      [{ ...snapshot, catalog: [{ ...herbs, reward: null }] }, '暂无可评估'],
      [
        {
          ...snapshot,
          missions: null,
          buildings: null,
          disciples: [disciple(5, 10, NaN, { name: [{}, 1, Infinity] })],
        },
        '#5',
      ],
    ]) {
      act(() => tree.update(page(data)));
      const text = JSON.stringify(tree.toJSON());
      expect(text).toContain(message);
      expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]|{{/);
      if (message !== '#5') expect(text).not.toContain('mission-advisor-team-');
    }
  } finally {
    act(() => tree?.unmount());
  }
});
