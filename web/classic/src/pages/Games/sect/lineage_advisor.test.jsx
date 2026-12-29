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
import { beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import { LineageOverview } from './LineageDetails';
import { deriveLineageAdvisor as derive } from './lineage_advisor';
import { discipleName } from './text';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

const elder = {
  id: 1,
  name: [0, 2, -1],
  realm: 4,
  generation: 1,
  mission: 0,
  injured: 0,
  teaching_pct: 0,
};
const pupil = {
  ...elder,
  id: 2,
  name: [3, 2, 1],
  realm: 2,
  generation: 2,
  teacher_id: 1,
  teaching_pct: 15,
};
const recruit = { name: [1, 1, 1], sum: 'candidate-1', talent: 2, layer: 1 };
const sect = {
  disciples: [elder, pupil],
  recruits: [null, recruit, null],
  cap: 6,
  now: 100,
  recruit_at: 120,
};
const lineage = {
  min_realm: 2,
  slots: 2,
  bonus_pct: 15,
  busy: [],
  teachers: [
    { id: 1, students: [2] },
    { id: 2, students: [] },
  ],
};

test('按在册代际排列，师承留档、授业、待授和推算出师互斥，出师仍占位', () => {
  const waiting = {
    ...pupil,
    id: 3,
    generation: 3,
    teacher_id: 2,
    realm: 1,
    teaching_pct: 0,
  };
  const graduated = { ...waiting, id: 4, realm: 2 };
  const orphan = {
    ...waiting,
    id: 5,
    generation: 6,
    teacher_id: 19,
    teacher_name: [1, 0, -1],
  };
  const disciples = Object.freeze([orphan, waiting, elder, graduated, pupil]);
  const result = derive({
    sect: { ...sect, disciples },
    lineage: {
      ...lineage,
      busy: [1, 2],
      teachers: [...lineage.teachers, { id: 4, students: [] }],
    },
  });
  expect(result).toMatchObject({
    depth: 6,
    enrolled: 5,
    missing: 2,
    active: 1,
    graduated: 1,
    waiting: 1,
    departed: 1,
    plan: { total: 6, free: 3, teacher: { id: 4, generation: 3 } },
  });
  expect(result.generations.map((g) => g.generation)).toEqual([1, 2, 3, 6]);
  expect(result.generations[1].members[0]).toMatchObject({
    teacherName: elder.name,
    status: 'active',
    pct: 15,
  });
  expect(result.generations[2].members.map((m) => m.status)).toEqual([
    'waiting',
    'graduated',
  ]);
  expect(result.generations[3].members[0]).toMatchObject({
    teacherName: orphan.teacher_name,
    status: 'departed',
    pct: 0,
  });
  expect(disciples[0]).toBe(orphan);
});

test('只信快照的自然修为加成，结缘旧名优先，出战不影响授业', () => {
  const changed = { ...pupil, teacher_name: [5, 6, 7] };
  const report = derive({
    disciples: [elder, changed],
    lineage: { ...lineage, busy: [1] },
  });
  expect(report.generations[1].members[0].teacherName).toEqual(
    changed.teacher_name,
  );
  expect(report.active).toBe(1);
  expect(
    derive({ disciples: [elder, { ...pupil, teaching_pct: 0 }] }),
  ).toMatchObject({
    active: 0,
    waiting: 1,
    graduated: 0,
  });
  expect(
    derive({ disciples: [elder, { ...pupil, teaching_pct: 0, realm: 5 }] })
      .graduated,
  ).toBe(1);
});

test('空宗、旧档、离宗和缺少师长视图不虚构空位或授业', () => {
  expect(derive({ disciples: null })).toMatchObject({
    enrolled: 0,
    depth: 0,
    generations: [],
  });
  expect(derive({ disciples: [{ id: 9, realm: 0 }] })).toMatchObject({
    depth: 1,
    departed: 0,
    waiting: 0,
    plan: null,
  });
  const max = Number.MAX_SAFE_INTEGER;
  const distant = { ...pupil, generation: max, teaching_pct: 0 };
  const result = derive({
    ...sect,
    disciples: [distant],
    lineage: {
      ...lineage,
      teachers: [{ id: 2, students: [] }],
    },
  });
  expect(result).toMatchObject({
    depth: max,
    missing: max - 1,
    departed: 1,
    plan: { teacher: null },
  });
  expect(result.generations).toHaveLength(1);
  expect(derive({ sect, lineage: null }).plan).toBeNull();
});

test('优先延续最深分支，同代优先首徒，再按编号稳定选择', () => {
  expect(derive({ sect, lineage }).plan).toMatchObject({
    free: 3,
    teacher: { id: 2 },
  });
  const other = { ...pupil, id: 3 };
  const leaf = { ...pupil, id: 4, teacher_id: 2, realm: 0, generation: 3 };
  const branches = {
    ...lineage,
    teachers: [{ id: 3, students: [] }, ...lineage.teachers],
  };
  const disciples = [other, elder, pupil];
  expect(
    derive({ ...sect, disciples, lineage: branches }).plan.teacher.id,
  ).toBe(2);
  const plan = derive({
    ...sect,
    disciples: [...disciples, leaf],
    lineage: branches,
  }).plan;
  expect(plan).toMatchObject({ free: 3, teacher: { id: 3 } });
  expect(branches.teachers[1].students).toEqual([2]);
});

test('按结算时点检查师长在宗、伤势和出战，不把空位当成可收徒资格', () => {
  for (const unavailable of [
    { mission: 8 },
    { mission: -0 },
    { outpost: 3 },
    { outpost: -0 },
    { outpost: null },
    { injured: 101 },
    { injured: NaN },
  ]) {
    const disciples = [elder, { ...pupil, ...unavailable }];
    expect(derive({ ...sect, disciples, lineage }).plan.teacher.id).toBe(1);
  }
  const recovered = [elder, { ...pupil, injured: 100 }];
  expect(
    derive({ ...sect, disciples: recovered, lineage }).plan.teacher.id,
  ).toBe(2);
  expect(derive({ sect, lineage: { ...lineage, busy: [1, 2] } }).plan).toEqual({
    total: 4,
    free: 3,
    teacher: null,
    reason: 'away',
  });
});

test('宗门满员、亲传已满、未到金丹及空缺或过期候选各有提示', () => {
  const novice = { ...pupil, realm: 1 };
  const noSeat = derive({
    ...sect,
    disciples: [elder, novice, { ...novice, id: 3 }],
    lineage: { ...lineage, teachers: [lineage.teachers[0]] },
  });
  expect(noSeat.plan).toMatchObject({
    free: 0,
    teacher: null,
    reason: 'noSeat',
  });
  expect(
    derive({
      ...sect,
      disciples: [{ ...elder, realm: 1 }],
      lineage: { ...lineage, teachers: [] },
    }).plan.reason,
  ).toBe('noTeacher');
  expect(derive({ ...sect, cap: 2, lineage }).plan.reason).toBe('full');
  for (const change of [
    { recruits: null },
    { recruits: [null, null] },
    { recruit_at: 100 },
    { recruits: [{ ...recruit, sum: ' ' }] },
    { recruits: [{ ...recruit, talent: 6 }] },
    { recruits: [{ ...recruit, layer: -1 }] },
    { recruits: [{ ...recruit, layer: 4 }] },
    { recruits: [{ ...recruit, name: [32, 1, 1] }] },
  ]) {
    expect(derive({ ...sect, ...change, lineage }).plan).toMatchObject({
      reason: 'noCandidate',
      teacher: null,
    });
  }
});

test('师承缺失或相互矛盾时不把亲传改算为开山弟子或虚报授业', () => {
  const stale = {
    ...lineage,
    teachers: lineage.teachers.map(({ id }) => ({ id, students: [] })),
  };
  for (const change of [
    { teacher_id: 0, teaching_pct: 0 },
    { teacher_id: 99, generation: 1, teaching_pct: 0 },
    { realm: elder.realm },
    { realm: elder.realm + 1 },
  ]) {
    expect(
      derive({
        ...sect,
        disciples: [elder, { ...pupil, ...change }],
        lineage: stale,
      }),
    ).toBeNull();
  }
  const graduated = Object.freeze({
    ...pupil,
    realm: elder.realm,
    teaching_pct: 0,
  });
  const disciples = Object.freeze([Object.freeze({ ...elder }), graduated]);
  expect(
    derive(Object.freeze({ ...sect, disciples, lineage: stale })),
  ).toMatchObject({
    graduated: 1,
    plan: { free: 3, total: 4 },
  });
});

test('异常数值、自指、环、重复 ID 与不可信师长位不会产生推算', () => {
  for (const n of [
    -1,
    -0,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '2',
  ]) {
    for (const key of [
      'id',
      'realm',
      'generation',
      'teacher_id',
      'teaching_pct',
    ]) {
      expect(derive({ disciples: [{ ...pupil, [key]: n }] }), key).toBeNull();
    }
    expect(derive({ ...sect, lineage, cap: n }).plan).toBeNull();
    expect(derive({ ...sect, lineage, now: n }).plan).toBeNull();
    expect(derive({ sect, lineage: { ...lineage, slots: n } }).plan).toBeNull();
  }
  const circular = [];
  circular.push(circular);
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  for (const disciples of [
    revoked.proxy,
    [elder, { ...pupil, id: 1 }],
    [elder, { ...pupil, generation: 3 }],
    [{ ...elder, teacher_id: 1 }],
    [{ ...elder, teacher_id: 2 }, pupil],
    circular,
    new Array(2 ** 30),
    [null],
    [pupil],
    [Object.create(elder)],
  ])
    expect(derive({ ...sect, disciples, lineage })).toBeNull();
  const linked = { ...elder };
  linked.teacher_name = linked;
  const report = derive({ disciples: [linked] });
  expect(report.generations[0].members[0].teacherName).toBeNull();
  for (const change of [
    { teachers: [lineage.teachers[0], ...lineage.teachers] },
    { teachers: [{ id: 1, students: [2, 2] }, lineage.teachers[1]] },
    { teachers: [{ id: 1, students: [99] }, lineage.teachers[1]] },
    { teachers: [] },
    { min_realm: 0 },
    { busy: {} },
    { busy: [NaN] },
    { busy: [1, 1] },
  ]) {
    expect(derive({ sect, lineage: { ...lineage, ...change } })).toMatchObject({
      enrolled: 2,
      active: 1,
      plan: null,
    });
  }
});

test('只读自有字段和数组槽，别名共享的 getter 即使抛错也只取一次', () => {
  const inherited = Object.assign(
    Object.create({ teacher_id: 99, generation: 7 }),
    { id: 2, realm: 1 },
  );
  expect(derive({ disciples: [inherited] })).toMatchObject({
    depth: 1,
    departed: 0,
  });
  const sparse = new Array(1);
  Object.setPrototypeOf(sparse, [elder]);
  expect(derive({ disciples: sparse })).toBeNull();
  const poisoned = Object.create({ sum: 'forged' });
  Object.assign(poisoned, { name: recruit.name, talent: 1, layer: 1 });
  expect(
    derive({ ...sect, recruits: [poisoned], lineage }).plan.teacher,
  ).toBeNull();
  let lookups = 0;
  const shared = [0, 1, 2];
  Object.defineProperty(shared, '1', {
    get() {
      lookups++;
      throw new Error('bad name');
    },
  });
  const disciples = [
    { ...elder, name: shared },
    { ...pupil, teacher_name: shared },
  ];
  const result = derive({ ...sect, disciples, lineage });
  expect(lookups).toBe(1);
  expect(result.generations[1].members[0].teacherName).toBeNull();
  let hits = 0;
  const duplicate = {
    ...elder,
    get id() {
      return ++hits;
    },
  };
  expect(derive({ disciples: [duplicate, duplicate] })).toBeNull();
  expect(hits).toBe(1);
  const broken = {
    ...lineage,
    get busy() {
      throw new Error('bad occupancy');
    },
  };
  expect(derive({ sect, lineage: broken }).plan).toBeNull();
  expect(
    derive({
      get sect() {
        throw new Error('bad view');
      },
    }),
  ).toBeNull();
});

test('入口折叠不读取快照，展开只读一次自有 getter，损坏快照可恢复', () => {
  let reads = 0;
  const broken = {
    ...sect,
    get disciples() {
      reads++;
      throw new Error('bad roster');
    },
  };
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <LineageOverview sect={snapshot} lineage={lineage} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(broken));
    });
    expect(reads).toBe(0);
    act(() => tree.root.findByType('button').props.onClick());
    expect(reads).toBe(1);
    act(() => tree.update(page(broken)));
    expect(reads).toBe(1);
    for (const snapshot of [null, Object.create(sect)]) {
      act(() => tree.update(page(snapshot)));
      expect(tree.root.findByType('p').children.join('')).toContain(
        'Lineage records are incomplete',
      );
    }
    act(() => tree.update(page(sect)));
    expect(tree.root.findByProps({ className: 'sc-la-plan' })).toBeDefined();
  } finally {
    act(() => tree?.unmount());
  }
});

test('全宗只读开关，展开后显示师徒、加成与续代建议，换档不保留旧建议', () => {
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <LineageOverview sect={snapshot} lineage={lineage} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    const [toggle] = tree.root.findAllByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const text = () =>
      body
        .findAll((node) => typeof node.type === 'string')
        .flatMap((node) =>
          node.children.filter((child) => typeof child === 'string'),
        )
        .join(' ');
    expect(text()).toContain(
      discipleName(pupil.name, 'en') +
        ' studies under ' +
        discipleName(elder.name, 'en'),
    );
    expect(text()).toContain('Natural cultivation +15%');
    expect(text()).toContain('generation 3');
    const disciples = [
      elder,
      pupil,
      ...Array.from({ length: 10 }, (_, i) => ({ id: i + 3, realm: 0 })),
    ];
    act(() => tree.update(page({ ...sect, disciples, cap: 12 })));
    expect(text()).toContain('The sect is full');
    expect(text()).not.toContain('Upgrade the Main Hall');
    act(() => tree.update(page({ ...sect, disciples: null })));
    expect(text()).toContain('No disciples yet');
    expect(text()).not.toContain('generation 3');
    act(() => tree.update(page({ ...sect, disciples: [elder, elder] })));
    expect(text()).toContain('Lineage records are incomplete');
    act(() => toggle.props.onClick());
    expect(body.children).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});
