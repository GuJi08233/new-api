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
import { beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import MentorTeachingPanel from './MentorTeachingPanel';
import * as advisor from './mentor_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

const at = Date.UTC(2026, 11, 31, 23, 59, 59) / 1000;
const teaching = {
  day: '2026-12-31',
  reset_at: at + 1,
  taught_today: false,
  records: [],
  preview: {
    dao_exp: 300,
    exp: 80,
    insight_max: 10,
    morale_hours: 24,
    relief_minutes: 30,
    stone: 30,
    herb: 12,
  },
};
const student = {
  id: 7,
  name: [0, 2, 0],
  realm: 0,
  layer: 1,
  exp: 57,
  need: 100,
};
const teacher = {
  id: 1,
  name: [1, 2, 3],
  realm: 2,
  layer: 1,
  exp: 0,
  need: 1600,
};
const lineage = {
  min_realm: 2,
  slots: 2,
  bonus_pct: 15,
  teachers: [{ id: 1, students: [] }],
};
function snapshot(disciples = [student], overrides = {}) {
  return {
    founded: true,
    now: at,
    disciples,
    cap: 5,
    mentor_teaching: teaching,
    res: { stone: 200, herb: 100 },
    ...overrides,
  };
}
const derive = (sect, links) =>
  advisor.deriveMentorAdvisor({ sect, lineage: links });

test('mentoring accelerates passive cultivation only, and a 300 EXP lecture carries across layers', () => {
  // TestMentorTeachDaoKeepsLineageAndSettlesBeforeInsight: the server shows
  // 57 of 57.5 EXP. Layer 1 and 2 cost 100 and 120. No extra 15% on 300.
  const pupil = {
    ...student,
    teacher_id: 1,
    generation: 2,
    teaching_pct: 15,
    rate: 57.5,
  };
  const sect = snapshot([teacher, pupil]);
  const original = structuredClone(sect);
  const report = derive(sect, { ...lineage, busy: [1] });
  expect(report).toMatchObject({
    used: 0,
    remaining: 1,
    stoneAfter: 230,
    herbAfter: 112,
    today: { id: 7, style: 'dao', exp: 300, insight: 1, stone: 0, herb: 0 },
    lineage: { free: 1, total: 2, teacher: null, met: true, recruitsNeeded: 0 },
  });
  const row = report.rows[1];
  expect(row).toMatchObject({
    gap: 2,
    rate: 57.5,
    teachingPct: 15,
    room: 1563,
    realmLessons: 6,
    lectures: 10,
    resets: 9,
  });
  expect(row.lessons.map((l) => [l.style, l.exp, l.loss])).toEqual([
    ['dao', 300, 0],
    ['body', 80, 220],
    ['craft', 80, 220],
  ]);
  expect(row.lessons[1]).toMatchObject({ morale: 86400, relief: 0 });
  expect(row.lessons[2]).toMatchObject({ stone: 30, herb: 12, insight: 0 });
  expect(report.choices.map((l) => l.style)).toEqual(['dao', 'craft']);
  expect(sect).toEqual(original);
});

test('realm cap includes subsequent layers, clips all three lessons and preserves non-EXP benefits', () => {
  const almost = { ...student, layer: 8, exp: 230, need: 240, insight: 9 };
  const row = derive(snapshot([almost])).rows[0];
  expect(row).toMatchObject({
    room: 270,
    realmLessons: 1,
    lectures: 1,
    resets: 0,
  });
  expect(row.lessons.map((l) => l.exp)).toEqual([270, 80, 80]);
  for (const [realm, need] of [
    260, 1040, 4160, 18200, 78000, 312000, 1170000,
  ].entries()) {
    const d = {
      ...student,
      realm,
      layer: 9,
      need,
      exp: need - 13,
      insight: 10,
    };
    const report = derive(snapshot([d]));
    expect(report.rows[0].lessons.map((l) => l.exp)).toEqual([13, 13, 13]);
    expect(report.today).toMatchObject({
      style: 'craft',
      exp: 13,
      insight: 0,
      stone: 30,
    });
    const full = derive(snapshot([{ ...d, exp: need, insight: 9 }]));
    expect(full.rows[0]).toMatchObject({ room: 0, realmLessons: 0 });
    expect(full.today).toMatchObject({ style: 'dao', exp: 0, insight: 1 });
  }
});

test('body alone heals a wounded disciple and refreshes morale without stacking', () => {
  for (const [seconds, relief] of [
    [60, 60],
    [3600, 1800],
  ]) {
    const d = { ...student, injured: at + seconds, morale_until: at + 3700 };
    const report = derive(snapshot([d]));
    expect(report.choices).toHaveLength(1);
    expect(report.today).toMatchObject({
      style: 'body',
      exp: 80,
      relief,
      morale: 82700,
      insight: 0,
      stone: 0,
      herb: 0,
    });
    expect(report.rows[0].resets).toBeNull();
  }
  const healed = derive(snapshot([{ ...student, injured: at }]));
  expect(healed.rows[0].lessons).toHaveLength(3);
});

test('prioritizes effective EXP, then the nearest insight cap and offers distinct healing and supply alternatives', () => {
  const disciples = [
    { ...student, id: 4, insight: 9, layer: 9, need: 260, exp: 259 },
    { ...student, id: 1, insight: 6 },
    { ...student, id: 2, insight: 9 },
    { ...student, id: 3, injured: at + 60 },
    { ...student, id: 5, injured: at + 1801 },
  ];
  const report = derive(snapshot(disciples));
  expect(report.choices.map((l) => [l.id, l.style, l.loss])).toEqual([
    [2, 'dao', 0],
    [5, 'body', 220],
    [1, 'craft', 220],
  ]);
  expect(report.rows[0].lessons[0].loss).toBe(299);
  expect(report.today).toMatchObject({
    exp: 300,
    insight: 1,
    stone: 0,
    relief: 0,
  });
});

test('teacher must outrank a healthy student at home and a departed teacher leaves a record only', () => {
  const pupil = {
    ...student,
    teacher_id: 1,
    teacher_name: teacher.name,
    generation: 2,
  };
  for (const change of [
    { realm: 0 },
    { injured: at + 1 },
    { mission: 3 },
    { outpost: 1 },
  ]) {
    expect(
      derive(snapshot([pupil, { ...teacher, ...change }]), lineage).rows[0]
        .teachingPct,
    ).toBe(0);
  }
  const capped = { ...pupil, layer: 9, exp: 260, need: 260 };
  expect(derive(snapshot([capped, teacher]), lineage).rows[0].teachingPct).toBe(
    0,
  );
  const left = derive(snapshot([pupil]), lineage);
  expect(left.rows[0]).toMatchObject({
    teacherName: teacher.name,
    gap: null,
    teachingPct: 0,
  });
  expect(left.lineage.total).toBe(0);
  expect(left.lineage.met).toBe(true);
  const paused = derive(
    snapshot([{ ...pupil, teaching_pct: 0 }, teacher]),
    lineage,
  );
  expect(paused.rows[0].teachingPct).toBe(0);
});

test('reconciles teacher slots with newer recruits, roster cap and quoted recruitment costs', () => {
  const candidate = {
    name: student.name,
    sum: 'current',
    cost: { stone: 200, rep: 10 },
  };
  const sect = snapshot([teacher], {
    recruits: [
      null,
      { ...candidate, cost: { stone: 500, rep: 40 } },
      candidate,
    ],
    recruit_at: at + 1,
    res: { stone: 179, rep: 7 },
  });
  expect(derive(sect, lineage).lineage).toMatchObject({
    met: false,
    recruitsNeeded: 1,
    free: 2,
    total: 2,
    teacher: 1,
    recruit: {
      name: student.name,
      stone: 200,
      rep: 10,
      stoneGap: 21,
      repGap: 3,
    },
  });
  const partial = { ...lineage, teachers: [{ id: 1, students: [8] }] };
  const updated = {
    ...sect,
    disciples: [teacher, { ...student, teacher_id: 1 }],
  };
  expect(derive(updated, partial).lineage).toMatchObject({
    free: 0,
    teacher: null,
    recruit: null,
  });
  for (const change of [
    { cap: 1 },
    { recruit_at: at },
    { recruits: [null, { ...candidate, sum: '' }] },
  ]) {
    expect(derive({ ...sect, ...change }, lineage).lineage.recruit).toBeNull();
  }
  expect(derive(snapshot()).lineage.breakthroughs).toBe(2);
  expect(derive({ ...sect, has_outpost: true }, lineage).lineage.met).toBe(
    true,
  );
});

test('mission, outpost, battle and expedition occupants cannot receive a lesson', () => {
  const report = derive(
    snapshot(
      [
        { ...student, id: 1, mission: -1 },
        { ...student, id: 2, mission: 2 },
        { ...student, id: 3, outpost: 3 },
        { ...student, id: 4 },
        { ...student, id: 5 },
        { ...student, id: 6 },
      ],
      { expedition: { busy: [5], active: { team: [6] } } },
    ),
    { busy: [4] },
  );
  expect(report.rows.every((row) => row.busy && !row.lessons.length)).toBe(
    true,
  );
  expect(report.remaining).toBe(1);
  expect(report.choices).toEqual([]);
  expect(report.today.exp).toBe(0);
});

test('one shared UTC lesson survives dismissal, resets at midnight and rejects a stale view', () => {
  const records = [null, { day: teaching.day, disciple_id: 99 }];
  for (const change of [{ records }, { taught_today: true }]) {
    const report = derive(
      snapshot([student], { mentor_teaching: { ...teaching, ...change } }),
    );
    expect(report).toMatchObject({
      used: 1,
      remaining: 0,
      choices: [],
      today: { exp: 0, insight: 0, relief: 0, morale: 0, stone: 0, herb: 0 },
    });
    expect(report.rows[0].resets).toBe(10);
  }
  expect(derive(snapshot([student], { now: at + 1 }))).toBeNull();
  const next = {
    ...teaching,
    day: '2027-01-01',
    reset_at: at + 86401,
    records,
  };
  expect(
    derive(snapshot([student], { now: at + 1, mentor_teaching: next }))
      .remaining,
  ).toBe(1);
  expect(derive(snapshot([student], { mentor_teaching: next }))).toBeNull();
});

test('empty, unfounded and malformed views fail closed and sparse arrays stay bounded', () => {
  for (const input of [
    undefined,
    null,
    {},
    { sect: null },
    snapshot([], { founded: false }),
  ]) {
    expect(advisor.deriveMentorAdvisor(input)).toBeNull();
  }
  for (const invalid of [-1, -0, NaN, Infinity, Number.MAX_VALUE]) {
    const bad = { ...teaching, preview: { ...teaching.preview, exp: invalid } };
    expect(derive(snapshot([], { mentor_teaching: bad }))).toBeNull();
  }
  const sparse = [];
  sparse[0] = {
    ...student,
    exp: NaN,
    realm: Infinity,
    insight: -1,
    injured: -0,
  };
  sparse[1] = null;
  sparse[2] = student;
  sparse[200] = teacher;
  const report = derive(
    snapshot(sparse, {
      res: { stone: Number.MAX_SAFE_INTEGER, herb: -10 },
      expedition: { active: { team: {} }, busy: 5 },
    }),
    { teachers: sparse, busy: false },
  );
  expect(report.rows).toHaveLength(1);
  expect(report.choices).toEqual([]);
  expect(report.stoneAfter).toBeNull();
  JSON.stringify(report, (_, value) => {
    if (typeof value === 'number') {
      expect(Number.isFinite(value) && !Object.is(value, -0)).toBe(true);
    }
    return value;
  });
  expect(derive(snapshot(null)).rows).toEqual([]);
  expect(derive(snapshot([{ ...student, need: 1 }])).rows[0].room).toBe(1563);
  expect(
    derive(snapshot([{ ...student, realm: undefined }])).rows[0].room,
  ).toBeNull();
  expect(derive(snapshot([])).lineage.breakthroughs).toBeNull();
});

test('missing inventory stays unknown, but a present empty Go Cost means zero stock', () => {
  const absent = derive(snapshot([student], { res: null }));
  expect(absent).toMatchObject({ stoneAfter: null, herbAfter: null });
  expect(absent.rows[0].lessons[2]).toMatchObject({ stone: 30, herb: 12 });
  const empty = derive(snapshot([student], { res: {} }));
  expect(empty).toMatchObject({ stoneAfter: 30, herbAfter: 12 });
});

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('compact forms keep their original controls, collapsed advice never derives or dispatches actions', () => {
  const spy = spyOn(advisor, 'deriveMentorAdvisor');
  const submit = mock();
  const panel = (sect) => (
    <I18nextProvider i18n={i18n}>
      <MentorTeachingPanel sect={sect} now={at} act={submit} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel({ disciples: [student] }));
    });
    expect(tree.toJSON()).toBeNull();
    act(() =>
      tree.update(panel({ disciples: [student], mentor_teaching: teaching })),
    );
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const sect = snapshot();
    act(() => tree.update(panel(sect)));
    const toggle = tree.root.findByProps({
      'data-testid': 'mentor-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'mentor-advisor-report',
    });
    const text = textOf(report);
    expect(text).not.toMatch(/NaN|Infinity|games\.wendao|wendao\.mentor|\{\{/);
    expect(text).toContain('220 EXP below best');
    expect(text).toContain('230 Spirit Stones');
    expect(text).toContain('Li Qingyun');
    act(() => toggle.props.onClick());
    act(() => tree.update(panel(snapshot([]))));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});

test('invalid generations and quotes never leak into the lesson form or its scroll', () => {
  const entry = { name: student.name, style: 'craft', quote: 1 };
  const sect = snapshot([{ ...student, generation: Infinity }], {
    mentor_teaching: {
      ...teaching,
      records: [
        { ...entry, day: '2026-12-30', quote: NaN },
        { ...entry, day: '2026-12-29', quote: -0 },
        { ...entry, day: '2026-12-28' },
      ],
    },
  });
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <MentorTeachingPanel sect={sect} now={at} />
        </I18nextProvider>,
      );
    });
    expect(textOf(tree.root.findByType('select'))).toContain('Generation 1');
    expect(tree.root.findAllByType('blockquote').map(textOf)).toEqual([
      en.translation['wendao.mentor.quote.craft.1'],
    ]);
    expect(textOf(tree.root)).not.toMatch(/NaN|Infinity|wendao\.mentor\./);
  } finally {
    act(() => tree?.unmount());
  }
});

test('malformed occupancy arrays and a recorded lesson fail closed in the form', () => {
  const submit = mock();
  const sect = snapshot([student, { ...student, id: Infinity }], {
    mentor_teaching: {
      ...teaching,
      taught_today: false,
      records: [{ day: teaching.day }],
    },
    expedition: { busy: {}, active: { team: {} } },
  });
  const panel = (
    <I18nextProvider i18n={i18n}>
      <MentorTeachingPanel
        sect={sect}
        lineage={{ busy: {} }}
        now={at}
        act={submit}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel);
    });
    expect(
      tree.root.findAllByType('option').map((option) => option.props.value),
    ).toEqual([]);
    expect(
      tree.root.findAllByProps({ className: 'sc-mentor-teach' }),
    ).toHaveLength(0);
    expect(
      tree.root.findByProps({ 'data-testid': 'mentor-advisor-toggle' }),
    ).toBeDefined();
    expect(submit).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});
