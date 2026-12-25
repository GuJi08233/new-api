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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import DiscipleAdvisorPanel from './DiscipleAdvisorPanel';
import {
  advisorTime,
  analyzeDiscipleAdvisor,
  counterElement,
  discipleStudyFit,
} from './disciple_advisor';

const i18n = i18next.createInstance();
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const disciples = [
  {
    id: 1,
    name: [0, 0, 1],
    realm: 2,
    layer: 4,
    talent: 5,
    trait: 'brave',
    power: 800,
    combat_power: 800,
    element: 1,
    mission: 0,
    outpost: 0,
    injured: 0,
    charm: 0,
  },
  {
    id: 2,
    name: [0, 0, 2],
    realm: 1,
    layer: 6,
    talent: 4,
    trait: 'clever',
    power: 500,
    element: 4,
    mission: 0,
    outpost: 0,
    injured: 0,
    charm: 3,
  },
  {
    id: 3,
    name: [0, 0, 3],
    realm: 0,
    layer: 9,
    talent: 5,
    trait: 'diligent',
    power: 200,
    element: 2,
    mission: 0,
    outpost: 0,
    injured: 0,
    charm: 0,
  },
];

test('counter and study calculations are finite and follow the sect rules', () => {
  expect(counterElement(0)).toBe(3);
  expect(counterElement(4)).toBe(1);
  expect(counterElement(99)).toBeNull();
  expect(discipleStudyFit(disciples[0], disciples[1])).toBe(100);
  expect(discipleStudyFit(null, disciples[1])).toBe(0);
  const first = { talent: 2, realm: 1, trait: 'lucky' };
  const second = { talent: 1, realm: 0, trait: 'brave' };
  expect(discipleStudyFit(first, second)).toBe(53);
  expect(discipleStudyFit(first, { ...second, trait: 'lucky' })).toBe(69);
});

test('advisor derives vacancies, patrol counters, outpost assignments and duo', () => {
  const result = analyzeDiscipleAdvisor({
    disciples,
    officers: [
      { post: 'teaching', disciple_id: 0 },
      { post: 'alchemy', disciple_id: 2, active: true },
      { post: 'garden', disciple_id: 0 },
      { post: 'guardian', disciple_id: 0 },
    ],
    outposts: {
      min_realm: 1,
      regions: [{ region: 2, built: true, slots: 2, members: [] }],
    },
    patrolBounty: { bounties: [{ sector: 0, element: 4 }] },
    discipleStudy: {
      drawn_today: false,
      preview: [{ route: 0, gain: { herb: 20 } }],
    },
    now: 100,
  });
  expect(result.empty).toBe(false);
  expect(result.officers.vacancies).toBe(3);
  expect(result.officers.slots[0].recommendation.id).toBe(1);
  expect(result.roles.patrol[0].discipleId).toBe(1);
  expect(result.roles.patrol[0].bonus).toBe(true);
  expect(result.roles.outpost.assignments.map((row) => row.discipleId)).toEqual(
    [2, 1],
  );
  expect(result.roles.study.pair.discipleIds).toEqual([1, 2]);
  expect(Number.isFinite(result.roles.study.pair.fit)).toBe(true);
});

test('empty and malformed snapshots return safe empty recommendations', () => {
  const result = analyzeDiscipleAdvisor({
    disciples: null,
    officers: null,
    patrolBounty: { bounties: null },
    outposts: { regions: null },
    discipleStudy: { preview: null },
    now: Number.NaN,
  });
  expect(result.empty).toBe(true);
  expect(result.total).toBe(0);
  expect(result.roles.patrol).toEqual([]);
  expect(result.roles.study.pair).toBeNull();
});

const text = (node) =>
  typeof node === 'string' ? node : (node?.children || []).map(text).join('');

function render(props = {}) {
  const panel = (
    <I18nextProvider i18n={i18n}>
      <DiscipleAdvisorPanel disciples={disciples} now={100} {...props} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(panel);
  });
  return tree.root;
}

test('panel starts collapsed and expands without Semi UI', () => {
  const root = render();
  expect(
    root.findByProps({ 'data-testid': 'disciple-advisor-panel' }),
  ).toBeTruthy();
  expect(text(root)).toContain('Disciple route advisor');
  expect(text(root)).not.toContain('Officer appointments');
  act(() => root.findByType('button').props.onClick());
  expect(text(root)).toContain('Officer appointments');
  expect(text(root)).toContain('Expedition main force');
});

const recruit = { name: [1, 2, -1], talent: 5, layer: 1, sum: 'recruit-1' };
const outposts = {
  min_realm: 1,
  regions: [
    { region: 1, built: false, reached: true, slots: 2, members: [] },
    { region: 2, built: true, slots: 3, members: [4, 5] },
    { region: 3, built: true, slots: 2, members: [6] },
  ],
  busy: [],
};
const expedition = {
  sites: [
    { unlocked: true, min_realm: 1 },
    { unlocked: false, min_realm: 2 },
  ],
  min_team: 2,
  max_team: 3,
  daily_limit: 2,
  runs_today: 1,
};
const study = {
  day: '1970-01-01',
  reset_at: 86400,
  drawn_today: false,
  preview: [
    { route: 0, gain: { stone: 5, herb: 20, ore: 2 } },
    { route: 1, gain: { stone: 14, herb: 3, ore: 16 } },
    { route: 2, gain: { stone: 9, herb: 9, ore: 9, rep: 3 } },
  ],
};
const patrol = { day: study.day, bounties: [{ sector: 0, element: 4 }] };

test('sect management response keeps sparse recruit indexes and honors each source of occupancy', () => {
  const roster = Array.from({ length: 11 }, (_, i) => ({
    ...disciples[0],
    id: i + 1,
  }));
  roster[0].mission = -1;
  roster[1].mission = 51;
  roster[2].outpost = 3;
  roster[3].injured = 101;
  roster[8].injured = 100;
  roster[9].officer_post = 'garden';
  roster[10].teacher_id = 9;
  const result = analyzeDiscipleAdvisor({
    sect: {
      now: 100,
      cap: 12,
      disciples: roster,
      officers: [{ post: 'teaching', disciple_id: 1, suspended: true }],
      expedition: { ...expedition, active: { team: [1, 5] }, busy: [6] },
      patrol_bounty: patrol,
      disciple_study: study,
      recruits: [null, recruit, { ...recruit, talent: 1, sum: 'other' }],
    },
    outposts: { ...outposts, busy: [7] },
    lineage: {
      min_realm: 2,
      slots: 2,
      busy: [8],
      teachers: [
        { id: 1, students: [] },
        { id: 5, students: [] },
        { id: 6, students: [] },
        { id: 7, students: [] },
        { id: 8, students: [] },
        { id: 9, students: [10, 11] },
        { id: 10, students: [3] },
      ],
    },
  });
  expect(result.available).toBe(3);
  expect(result.officers.slots.map((row) => row.currentId)).toEqual([
    1, 0, 10, 0,
  ]);
  expect(result.officers.slots.map((row) => row.recommendation?.id)).toEqual([
    undefined,
    9,
    undefined,
    11,
  ]);
  expect(result.roles.expedition).toEqual([]);
  expect(result.patrol[0].discipleId).toBe(9);
  expect(result.study.pair.discipleIds).toEqual([9, 10]);
  expect(result.study.route.route).toBe(1);
  expect(result.charms.map((row) => row.discipleId)).toEqual([9, 10, 11]);
  expect(result.lineage.best).toMatchObject({
    index: 1,
    teacherId: 10,
    candidate: recruit,
  });
  expect(result.outpost.vacancies).toBe(2);
  expect(
    result.outpost.assignments.map((row) => [row.region, row.discipleId]),
  ).toEqual([
    [2, 9],
    [3, 10],
  ]);
});

test('all five patrol counters outrank combat power, including element zero', () => {
  // tournament.go maps each disciple element to the element it defeats.
  for (const [element, target] of [1, 4, 3, 0, 2].entries()) {
    const result = analyzeDiscipleAdvisor({
      disciples: [
        { ...disciples[0], element: (element + 1) % 5, combat_power: 200000 },
        { ...disciples[1], element, combat_power: 25 },
      ],
      patrol_bounty: { bounties: [{ sector: 0, element: target }] },
    });
    expect(result.patrol[0]).toMatchObject({
      discipleId: 2,
      bonus: true,
      counterElement: element,
    });
  }
  for (const invalid of [true, null, '', '0', -1, 1.5, NaN, Infinity, 5]) {
    expect(counterElement(invalid)).toBeNull();
  }
});

test('patrol fallback uses actual combat power and does not treat malformed elements as metal', () => {
  const result = analyzeDiscipleAdvisor({
    disciples: [
      { ...disciples[0], charm: 2, element: null, combat_power: 100 },
      { ...disciples[1], combat_power: 101 },
    ],
    patrolBounty: { bounties: [{ sector: 0, element: 1 }] },
    expedition,
  });
  expect(result.patrol[0]).toMatchObject({ discipleId: 2, bonus: false });
  expect(result.roles.expedition.map((d) => d.score)).toEqual([101, 100]);
});

test('expeditions require an unlocked site, remaining runs and enough qualified disciples', () => {
  const plan = (overrides) =>
    analyzeDiscipleAdvisor({
      disciples,
      expedition: { ...expedition, ...overrides },
    }).roles.expedition;
  expect(plan({}).map((row) => row.discipleId)).toEqual([1, 2]);
  expect(plan({ sites: [{ unlocked: false, min_realm: 1 }] })).toEqual([]);
  expect(plan({ sites: [{ unlocked: true, min_realm: 2 }] })).toEqual([]);
  expect(plan({ runs_today: 2 })).toEqual([]);
  expect(plan({ busy: [2] })).toEqual([]);
});

test('a guardian joining the expedition suspends the entire party bonus', () => {
  const result = analyzeDiscipleAdvisor({
    disciples: [
      { ...disciples[0], combat_power: 115, power_without_guardian: 100 },
      { ...disciples[1], combat_power: 109, power_without_guardian: 95 },
      { ...disciples[1], id: 3, combat_power: 105, power_without_guardian: 91 },
    ],
    officers: [{ post: 'guardian', disciple_id: 1, active: true }],
    expedition: { ...expedition, max_team: 2 },
  });
  expect(result.roles.expedition.map((row) => row.discipleId)).toEqual([2, 3]);
});

test('officer score favors the actual bonus over power and assigns each disciple once', () => {
  const result = analyzeDiscipleAdvisor({
    disciples: [
      { ...disciples[0], talent: 1, combat_power: 1000 },
      { ...disciples[1], talent: 5, combat_power: 500 },
    ],
  });
  expect(result.officers.slots.map((row) => row.recommendation?.id)).toEqual([
    2,
    1,
    undefined,
    undefined,
  ]);
});

test('full posts, outposts, roster and seals leave no further advice after the daily actions', () => {
  const posts = ['teaching', 'alchemy', 'garden', 'guardian'];
  const props = {
    disciples: posts.map((post, i) => ({
      ...disciples[0],
      id: i + 1,
      officer_post: post,
      charm: 1,
    })),
    cap: 4,
    officers: posts.map((post, i) => ({
      post,
      disciple_id: i + 1,
      active: true,
    })),
    expedition: { ...expedition, runs_today: 2 },
    discipleStudy: { ...study, drawn_today: true },
    patrolBounty: { ...patrol, claimed: true },
    outposts: {
      regions: [{ region: 2, built: true, slots: 2, members: [5, 6] }],
    },
    recruits: [recruit],
    lineage: { teachers: [{ id: 1, students: [] }], slots: 2 },
  };
  const result = analyzeDiscipleAdvisor(props);
  expect(result.officers.vacancies).toBe(0);
  expect(result.outpost.vacancies).toBe(0);
  expect(result.study.pair).toBeNull();
  expect(result.patrol).toEqual([]);
  expect(result.lineage.best).toBeNull();
  expect(result.charms).toEqual([]);
  const root = render(props);
  act(() => root.findByType('button').props.onClick());
  expect(text(root)).toContain('All posts filled');
  expect(text(root)).toContain('already have a seal');
  expect(text(root)).toContain('The sect is full');
  expect(text(root)).toContain('No further suggestions');
});

test('lineage only uses eligible listed teachers with free slots', () => {
  const props = { disciples, recruits: [null, recruit] };
  expect(analyzeDiscipleAdvisor(props).lineage.best).toBeNull();
  for (const teachers of [
    [],
    [{ id: 1, students: [2, 3] }],
    [{ id: 2, students: [] }],
  ]) {
    const result = analyzeDiscipleAdvisor({
      ...props,
      lineage: { teachers, slots: 2 },
    });
    expect(result.lineage.best.teacher).toBeNull();
    expect(result.lineage.teachers).toEqual([]);
  }
});

test('a newer teacher_id fills a slot without double counting the lineage view', () => {
  const props = {
    disciples: [disciples[0], { ...disciples[1], teacher_id: 1 }],
    recruits: [recruit],
    lineage: { slots: 2, teachers: [{ id: 1, students: [2] }] },
  };
  expect(analyzeDiscipleAdvisor(props).lineage.best.teacherId).toBe(1);
  const updated = {
    ...props,
    disciples: [...props.disciples, { ...disciples[2], teacher_id: 1 }],
  };
  expect(analyzeDiscipleAdvisor(updated).lineage.best.teacher).toBeNull();
});

test('expired recruit slots, study and patrol receipts never suggest an unavailable action', () => {
  const sect = {
    disciples,
    recruits: [recruit],
    recruit_at: 200,
    patrol_bounty: patrol,
    disciple_study: study,
  };
  const lineage = { teachers: [{ id: 1, students: [] }], slots: 2 };
  const plan = (now) =>
    analyzeDiscipleAdvisor({ sect, lineage, now: advisorTime(sect, now) });
  expect(plan(199).lineage.best.teacherId).toBe(1);
  expect(plan(200).lineage.best).toBeNull();
  expect(plan(86399).study.pair.fit).toBe(100);
  expect(plan(86400).study.pair).toBeNull();
  expect(plan(86400).patrol).toEqual([]);
  for (const status of ['clock_stale', 'full', 'claimed']) {
    expect(
      analyzeDiscipleAdvisor({
        disciples,
        patrolBounty: { ...patrol, [status]: true },
      }).patrol,
    ).toEqual([]);
  }
});

test('expanded panel rejects malformed rows, duplicate IDs and invalid translation indexes', () => {
  expect(analyzeDiscipleAdvisor(null).empty).toBe(true);
  const props = {
    disciples: [
      null,
      {},
      5,
      { id: -1 },
      { id: NaN },
      { ...disciples[0], name: {}, combat_power: Infinity, element: null },
      disciples[0],
      { ...disciples[1], name: [{}, 5, -1], layer: NaN, power: null },
      { ...disciples[2], talent: NaN, realm: {}, name: null },
    ],
    now: NaN,
    officers: [null, { post: 'alchemy', disciple_id: 3 }],
    outposts: {
      regions: [
        null,
        3,
        { region: 2, built: true, slots: Infinity, members: {} },
      ],
      busy: {},
    },
    expedition: { busy: true, active: { team: {} } },
    lineage: { teachers: [null, { students: false }], busy: 4 },
    recruits: [
      null,
      false,
      {},
      { talent: 2, layer: 1, name: {}, sum: 'valid' },
    ],
    patrolBounty: {
      bounties: [
        null,
        {},
        { sector: 3, element: 0 },
        { sector: 0, element: 2.5 },
      ],
    },
    discipleStudy: { preview: [null, {}, { route: 9, gain: { stone: 2 } }] },
  };
  const result = analyzeDiscipleAdvisor(props);
  expect(result.total).toBe(3);
  expect(result.study.pair.discipleIds).toEqual([1, 2]);
  expect(result.study.route).toBeNull();
  expect(result.outpost.vacancies).toBe(0);
  expect(result.patrol).toEqual([]);
  expect(result.charms.every((row) => Number.isFinite(row.score))).toBe(true);
  const root = render(props);
  act(() => root.findByType('button').props.onClick());
  expect(text(root)).toContain('Unknown disciple');
  expect(text(root)).not.toMatch(
    /NaN|Infinity|undefined|\[object Object\]|wendao\.|{{/,
  );
});
