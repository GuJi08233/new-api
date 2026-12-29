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
import { afterEach, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../../pkg/wendao/testdata/talisman_codex.json';
import { getRelicText } from '../../dungeon/text';
import { getChapterText, getNodeText } from '../journey/text';
import { deriveTalismanCodex, talismanView } from './talisman_codex';
import TalismanCodexPanel from './TalismanCodexPanel';
import TalismanCodexAdvisorPanel from './TalismanCodexAdvisorPanel';
import * as advisor from './talisman_codex_advisor';

const derive = advisor.deriveTalismanCodexAdvisor;
const base = talismanView(golden);
const rewards = [
  { id: 'c2_troll', relic: 'hawk_eye', chapter: 1 },
  { id: 'c1_chief', relic: 'whetstone', chapter: 0 },
  { id: 'c1_boss', relic: 'jade', chapter: 0 },
];
const sample = {
  ...base,
  rewards,
  relics: ['iron_plate', 'iron_plate'],
  levels: { iron_plate: 2 },
  nodes: {},
};
const prefix = 'games.wendao.talismanCodexAdvisor.';
let tree;

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

test('the Go snapshot and the codex props agree on starting relics, chapter drops and refinement ranks', () => {
  const report = derive(golden);
  expect(derive(base)).toEqual(report);
  expect(report).toMatchObject({
    total: 16,
    collected: 4,
    missing: 12,
    milestone: null,
    priority: { id: 'hawk_eye', source: 'c2_troll' },
    ranks: [0, 3, 4, 5].map((rank) => ({ rank, count: 1 })),
    study: { id: 'warrior_heart', rank: 0, next: 1, active: true },
  });
});

test('the next chapter counts unique gaps and skips first clears already consumed', () => {
  const snapshot = Object.freeze({
    ...sample,
    rewards: Object.freeze([...rewards, rewards[1]]),
    nodes: { c1_chief: { clears: 1 } },
  });
  const before = JSON.stringify(snapshot);
  expect(derive(snapshot)).toMatchObject({
    total: 4,
    collected: 1,
    missing: 3,
    milestone: { chapter: 0, remaining: 2 },
    priority: { source: 'c1_boss', id: 'jade' },
    ranks: [{ rank: 2, count: 1 }],
  });
  expect(JSON.stringify(snapshot)).toBe(before);
  expect(derive({ ...sample, relics: ['jade', 'whetstone'] })).toMatchObject({
    milestone: { chapter: 1, remaining: 1 },
    priority: { id: 'hawk_eye' },
  });
});

test('empty snapshots, a fresh collection and all ranks complete stay distinct', () => {
  for (const input of [undefined, null, {}, [], talismanView(), { hero: {} }])
    expect(derive(input)).toBeNull();
  expect(derive({ rewards })).toMatchObject({
    total: 3,
    collected: 0,
    missing: 3,
    ranks: [],
    study: null,
  });
  const relics = rewards.map((node) => node.relic);
  const levels = Object.fromEntries(relics.map((id) => [id, 10]));
  expect(derive({ ...sample, relics, levels })).toEqual({
    total: 3,
    collected: 3,
    missing: 0,
    ranks: [{ rank: 10, count: 3 }],
    priority: null,
    milestone: null,
    study: null,
  });
});

test('study favors a worn relic at the lowest verified rank and never guesses a missing next step', () => {
  const view = {
    ...sample,
    relics: ['jade', 'iron_plate', 'whetstone'],
    worn: ['iron_plate', 'whetstone'],
    levels: { jade: 0, iron_plate: 3, whetstone: 1 },
  };
  expect(derive(view).study).toEqual({
    id: 'whetstone',
    rank: 1,
    next: 2,
    active: true,
  });
  expect(derive({ ...view, steps: view.steps.slice(0, 1) }).study).toEqual({
    id: 'jade',
    rank: 0,
    next: 1,
    active: false,
  });
  for (const steps of [
    [],
    [{ level: 2 }],
    [{ level: '1' }],
    [...base.steps, {}],
  ])
    expect(derive({ ...view, steps }).study).toBeNull();
});

test('invalid ranks stay unknown and corrupt clear counts cannot justify repeat drops', () => {
  for (const value of [
    null,
    -1,
    1.5,
    '0',
    NaN,
    Infinity,
    Number.MAX_VALUE,
    11,
  ]) {
    const result = derive({
      ...sample,
      levels: { iron_plate: value },
      rewards: [{ id: 'c1_chief', relic: 'whetstone', chapter: value }],
      nodes: { c1_chief: { clears: value } },
    });
    expect(result.ranks).toEqual([{ rank: null, count: 1 }]);
    expect(result.study).toBeNull();
    expect(result.priority).toBeNull();
    expect(result.milestone).toBeNull();
  }
  for (const list of [
    null,
    {},
    'jade',
    { length: 1 },
    new Array(2 ** 32 - 1),
  ]) {
    expect(derive({ ...sample, rewards: list })).toBeNull();
    expect(derive({ ...sample, relics: list })).toBeNull();
  }
});

test('inherited fields, polluted array holes and unsafe identifiers cannot add ownership or drops', () => {
  const relics = [
    'jade',
    'whetstone',
    'constructor',
    '__proto__',
    'prototype',
    '../x',
    4,
  ];
  delete relics[1];
  Object.setPrototypeOf(relics, { 1: 'whetstone' });
  const report = derive({
    relics,
    rewards: [
      Object.create(rewards[0]),
      { id: 'constructor', relic: 'scroll' },
      { id: 'valid', relic: '__proto__' },
      rewards[1],
    ],
    levels: Object.create({ jade: 10 }),
    nodes: Object.create({ c1_chief: { clears: 1 } }),
  });
  expect(report).toMatchObject({
    total: 2,
    collected: 1,
    missing: 1,
    priority: { id: 'whetstone' },
    ranks: [{ rank: 0, count: 1 }],
  });
  expect(derive(Object.create(sample))).toBeNull();
});

test('throwing accessors degrade locally and aliases are read once per snapshot', () => {
  const calls = new Map();
  const once = (name, value) => () => {
    calls.set(name, (calls.get(name) ?? 0) + 1);
    if (value === undefined || calls.get(name) > 1) throw Error(name);
    return value;
  };
  const record = Object.defineProperty({}, 'clears', {
    get: once('clears', 0),
  });
  const good = Object.defineProperty({ id: 'one' }, 'relic', {
    get: once('reward', 'jade'),
  });
  const broken = Object.defineProperty({}, 'relic', { get: once('broken') });
  const levels = Object.defineProperty({}, 'iron_plate', { get: once('rank') });
  const input = Object.defineProperty(
    { rules: { nodes: [good, good, broken, { id: 'two', relic: 'scroll' }] } },
    'hero',
    {
      get: once('hero', {
        relics: ['iron_plate', 'iron_plate'],
        refine: levels,
        nodes: { one: record, two: record },
      }),
    },
  );
  expect(derive(input)).toMatchObject({
    collected: 1,
    missing: 2,
    priority: { id: 'jade' },
    ranks: [{ rank: null, count: 1 }],
    study: null,
  });
  expect(Object.fromEntries(calls)).toEqual({
    hero: 1,
    reward: 1,
    broken: 1,
    clears: 1,
    rank: 1,
  });
  expect(
    derive({
      get relics() {
        throw Error();
      },
      rewards,
    }),
  ).toBeNull();
});

test('a node grants only one reward and alternative first clears use journey order within the earliest chapter', () => {
  const data = {
    ...sample,
    rewards: [
      { id: 'late', relic: 'jade', chapter: 2 },
      { id: 'late', relic: 'phantom', chapter: 2 },
      { id: 'old', relic: 'jade', chapter: 0 },
      { id: 'first', relic: 'whetstone', chapter: 0 },
      { id: 'other', relic: 'jade', chapter: 0 },
    ],
    nodes: { old: { clears: 1 } },
  };
  expect(derive(data)).toMatchObject({
    collected: 1,
    missing: 2,
    milestone: { chapter: 0, remaining: 2 },
    priority: { source: 'first', id: 'whetstone' },
  });
  expect(deriveTalismanCodex(data).relics.map((row) => row.id)).toEqual([
    'iron_plate',
    'jade',
    'whetstone',
  ]);
  expect(
    derive({
      ...data,
      rewards: [{ ...rewards[0], chapter: Number.MAX_SAFE_INTEGER }],
    }).milestone,
  ).toBeNull();
});

test('study stops at the same incomplete or unreadable quote as the planner', () => {
  const steps = base.steps.slice(0, 3);
  const sparse = steps.slice();
  delete sparse[1];
  Object.setPrototypeOf(sparse, { 1: steps[1] });
  for (const table of [
    sparse,
    [steps[0], { ...steps[1], chance: Infinity }, steps[2]],
    [steps[0], { ...steps[1], cost: Object.create(steps[1].cost) }, steps[2]],
    [
      steps[0],
      {
        ...steps[1],
        cost: {
          get stone() {
            throw Error('broken');
          },
          ore: 1,
        },
      },
      steps[2],
    ],
  ]) {
    const data = { ...sample, steps: table };
    expect(derive(data).study).toBeNull();
    expect(deriveTalismanCodex(data).relics[0].next).toBeUndefined();
  }
});

test('the flat view preserves unreadable lists and ignores inherited ownership, ranks and drops', () => {
  for (const value of [null, {}, new Array(2 ** 32 - 1)]) {
    expect(derive(talismanView({ ...sample, rewards: value }))).toBeNull();
    expect(derive(talismanView({ ...sample, relics: value }))).toBeNull();
  }
  const hero = Object.create({ relics: ['jade'], refine: { jade: 8 } });
  const rules = Object.create({ nodes: rewards });
  expect(derive(talismanView({ hero, rules }))).toBeNull();
  expect(
    derive(
      talismanView({
        hero: {
          get relics() {
            throw Error('damaged');
          },
        },
        rules: { nodes: rewards },
      }),
    ),
  ).toBeNull();
  const data = {
    ...sample,
    relics: ['jade', 'prototype', 'constructor', '__proto__'],
    levels: Object.create({ jade: 8 }),
    rewards: [Object.create(rewards[1]), { id: 'prototype', relic: 'scroll' }],
  };
  expect(deriveTalismanCodex(data).relics).toMatchObject([
    { id: 'jade', level: 0 },
  ]);
});

async function locale(lang) {
  const source = await import(`../../../../i18n/locales/${lang}.json`);
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: lang,
    fallbackLng: false,
    resources: { [lang]: source.default },
    interpolation: { escapeValue: false },
  });
  return i18n;
}

const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'talisman-codex-' + id });
const toggle = () => act(() => find('advisor-toggle').props.onClick());
const rendered = () => JSON.stringify(tree.toJSON());

test('keyboard disclosure is lazy, reuses the same read on reopen, and ignores parent heartbeats', async () => {
  const i18n = await locale('en');
  const compute = spyOn(advisor, 'deriveTalismanCodexAdvisor');
  const paint = spyOn(TalismanCodexAdvisorPanel, 'type');
  const view = (second, data) => (
    <I18nextProvider i18n={i18n}>
      <time>{second}</time>
      <TalismanCodexAdvisorPanel {...data} />
    </I18nextProvider>
  );
  try {
    act(() => {
      tree = create(view(1, sample));
    });
    const button = find('advisor-toggle');
    expect(button.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    const region = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(region.props.hidden).toBe(true);
    expect(compute).not.toHaveBeenCalled();
    toggle();
    expect(region.props.hidden).toBe(false);
    expect(compute).toHaveBeenCalledTimes(1);
    paint.mockClear();
    act(() => tree.update(view(2, sample)));
    expect(tree.root.findByType('time').children).toEqual(['2']);
    expect(paint).not.toHaveBeenCalled();
    toggle();
    toggle();
    expect(compute).toHaveBeenCalledTimes(1);
    toggle();
    act(() => tree.update(view(3, {})));
    expect(compute).toHaveBeenCalledTimes(1);
    toggle();
    expect(rendered()).toContain(i18n.t(prefix + 'empty'));
    expect(compute).toHaveBeenCalledTimes(2);
  } finally {
    compute.mockRestore();
    paint.mockRestore();
  }
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s renders the integrated chapter, source, rank, study and completion messages',
  async (lang) => {
    const i18n = await locale(lang);
    const t = i18n.t.bind(i18n);
    const page = (props) => (
      <I18nextProvider i18n={i18n}>
        <TalismanCodexPanel {...props} />
      </I18nextProvider>
    );
    act(() => {
      tree = create(page(sample));
    });
    act(() => find('toggle').props.onClick());
    expect(rendered()).toContain(t(prefix + 'title'));
    toggle();
    const names = getRelicText(t);
    const body = rendered();
    expect(body).toContain(
      t(prefix + 'chapter', {
        chapter: getChapterText(t)[0].place,
        n: 2,
      }),
    );
    expect(body).toContain(
      t(prefix + 'priority', {
        node: getNodeText(t).c1_chief.name,
        relic: names.whetstone.name,
      }),
    );
    expect(body).toContain(
      t(prefix + 'study', {
        relic: names.iron_plate.name,
        rank: 2,
        next: 3,
      }),
    );
    expect(body).toContain(t(prefix + 'ranks'));
    expect(body).not.toMatch(
      /talismanCodexAdvisor\.|{{|NaN|Infinity|undefined/,
    );
    expect(find('advisor-panel').findAllByType('button')).toHaveLength(1);
    act(() => tree.update(page({ ...sample, rewards: [] })));
    expect(rendered()).toContain(t(prefix + 'complete'));
    expect(rendered()).not.toContain(
      t(prefix + 'priority', {
        node: getNodeText(t).c1_chief.name,
        relic: names.whetstone.name,
      }),
    );
  },
);

test('the planner and advisor share one snapshot while chapter and clear access stay lazy', async () => {
  const i18n = await locale('en');
  const reads = { rank: 0, reward: 0, step: 0, chapter: 0, clears: 0 };
  const props = {
    ...sample,
    levels: {
      get iron_plate() {
        reads.rank++;
        throw Error('damaged rank');
      },
    },
    steps: [
      {
        ...base.steps[0],
        get level() {
          reads.step++;
          return 1;
        },
      },
    ],
    rewards: [
      {
        id: 'c1_boss',
        get relic() {
          reads.reward++;
          return 'jade';
        },
        get chapter() {
          reads.chapter++;
          return 0;
        },
      },
    ],
    nodes: {
      c1_boss: {
        get clears() {
          reads.clears++;
          throw Error('damaged clear count');
        },
      },
    },
  };
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <TalismanCodexPanel {...props} stone={stone} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(10));
  });
  expect(reads).toEqual({ rank: 0, reward: 0, step: 0, chapter: 0, clears: 0 });
  act(() => find('toggle').props.onClick());
  expect(reads).toEqual({ rank: 1, reward: 1, step: 1, chapter: 0, clears: 0 });
  toggle();
  act(() => tree.update(page(20)));
  toggle();
  toggle();
  expect(reads).toEqual({ rank: 1, reward: 1, step: 1, chapter: 1, clears: 1 });
  expect(rendered()).toContain(i18n.t(prefix + 'noSource'));
  expect(rendered()).toContain(i18n.t(prefix + 'unknown'));
  expect(rendered()).toContain(i18n.t(prefix + 'next', { n: 2, total: 2 }));
  expect(rendered()).not.toMatch(/NaN|Infinity|undefined/);
});

test('the integrated report distinguishes corrupt rewards from a complete collection', async () => {
  const i18n = await locale('en');
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TalismanCodexPanel {...sample} rewards={{}} />
      </I18nextProvider>,
    );
  });
  act(() => find('toggle').props.onClick());
  toggle();
  expect(rendered()).toContain(i18n.t(prefix + 'empty'));
  expect(rendered()).not.toContain(i18n.t(prefix + 'complete'));
});

test('the planner and report read shared costs and clear records only once across inventory changes', async () => {
  const i18n = await locale('en');
  const reads = { stone: 0, ore: 0, clears: 0 };
  const cost = {
    get stone() {
      reads.stone++;
      return 100;
    },
    get ore() {
      reads.ore++;
      return 50;
    },
  };
  const record = {
    get clears() {
      reads.clears++;
      return 1;
    },
  };
  const props = {
    ...sample,
    levels: {},
    steps: base.steps.slice(0, 2).map((step) => ({ ...step, cost })),
    rewards: [rewards[1]],
    nodes: { c1_chief: record, gx_warden: record },
    realm: 0,
    forge: 0,
    forgeCosts: [cost],
  };
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <TalismanCodexPanel {...props} stone={stone} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(100));
  });
  expect(reads).toEqual({ stone: 0, ore: 0, clears: 0 });
  act(() => find('toggle').props.onClick());
  toggle();
  act(() => tree.update(page(200)));
  toggle();
  toggle();
  expect(reads).toEqual({ stone: 1, ore: 1, clears: 1 });
  expect(rendered()).toContain(i18n.t(prefix + 'noSource'));
  expect(rendered()).toContain(
    i18n.t(prefix + 'study', {
      relic: getRelicText(i18n.t.bind(i18n)).iron_plate.name,
      rank: 0,
      next: 1,
    }),
  );
});

test('a malformed rank is unknown in both disclosures and a foreign collection cannot override the snapshot', async () => {
  const i18n = await locale('en');
  const data = {
    ...sample,
    levels: { iron_plate: Number.MAX_SAFE_INTEGER + 1 },
  };
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TalismanCodexPanel {...data} />
      </I18nextProvider>,
    );
  });
  act(() => find('toggle').props.onClick());
  const unknown = i18n.t(prefix + 'unknown');
  expect(
    find('item-iron_plate')
      .findAllByType('span')
      .some((span) => span.children.includes(unknown)),
  ).toBe(true);
  toggle();
  expect(
    find('advisor-report')
      .findAllByType('dt')
      .some((dt) => dt.children.includes(unknown)),
  ).toBe(true);
  expect(derive(data, { ...sample, relics: ['prototype'] })).toEqual(
    derive(data),
  );
});
