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

import { beforeAll, expect, spyOn, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import ChronicleAdvisorPanel from './ChronicleAdvisorPanel';
import * as advisor from './chronicle_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en, 'zh-CN': zhCN } });
});

const DAY = 86400;
const midnight = Date.parse('2027-01-01T00:00:00Z') / 1000;
const day = midnight / DAY;
const derive = advisor.deriveChronicleAdvisor;
const stories = [
  { key: 'herbal_codex', choice: 'restore', at: midnight },
  { key: 'ancient_sword', choice: 'temper_blade', at: midnight },
  { key: 'spirit_orphan', choice: 'shelter', at: midnight },
];
const bonus = { alchemy_score: 5, combat_pct: 5, garden_yield: 5 };

test('同秒的 30 种宗门大事分别计次，活跃日只计一次，纪事事件不能代替刻录', () => {
  const kinds = [
    'built',
    'joined',
    'left',
    'bottleneck',
    'realm',
    'break_fail',
    'talent',
    'mission',
    'event',
    'tournament',
    'arena',
    'sold',
    'bought',
    'path_found',
    'outpost_build',
    'outpost_upgrade',
    'outpost_station',
    'outpost_recall',
    'lineage_recruit',
    'officer_appoint',
    'officer_vacate',
    'chronicle',
    'grand_array',
    'grand_array_stance',
    'charm',
    'expedition',
    'manual_author',
    'manual_upgrade',
    'hero_beast_patrol_claim',
    'patrol_bounty',
  ];
  const log = kinds.map((k) => ({ k, at: midnight, n: 1 }));
  const sect = { now: midnight, log, chronicles: [] };
  const before = structuredClone(sect);
  const report = derive(sect);
  expect(sect).toEqual(before);
  expect(report.total).toBe(30);
  expect(report.counts).toEqual({
    construction: 6,
    roster: 7,
    training: 7,
    journeys: 4,
    contests: 2,
    trade: 2,
    stories: 2,
  });
  expect(report.activity).toEqual({
    day,
    today: 30,
    yesterday: 0,
    delta: 30,
    recent: 30,
    activeDays: 1,
  });
  expect(report.recorded).toBe(0);
  expect(report.stories.every((story) => !story.choice)).toBe(true);
});

test('保留末尾 30 条，乱序时按实际时间选最近里程碑，失败与普通大比胜场不算夺冠', () => {
  const log = [
    { k: 'path_found', at: midnight },
    ...Array.from({ length: 20 }, () => ({ k: 'joined', at: midnight - 20 })),
    { k: 'arena', n: 1, at: midnight - 7 },
    { k: 'realm', n: 6, at: midnight - 3 },
    { k: 'tournament', n: 5, at: midnight - 5 },
    { k: 'mission', n: 2, at: midnight - 2 },
    { k: 'mission', n: 1, at: midnight - 4 },
    { k: 'arena', at: midnight - 1 },
    { k: 'tournament', n: 4, at: midnight - 8 },
    { k: 'break_fail', at: midnight - 6 },
    { k: 'mission', at: midnight - 9 },
    { k: 'realm', n: 1, at: midnight - 10 },
  ];
  const report = derive({ log, now: midnight });
  expect(report.total).toBe(30);
  expect(report.latest).toEqual({ group: 'contests', at: midnight - 1 });
  expect(report.milestones).toEqual([
    { kind: 'mission', at: midnight - 2 },
    { kind: 'realm', at: midnight - 3 },
    { kind: 'tournament', at: midnight - 5 },
    { kind: 'arena', at: midnight - 7 },
  ]);
  expect(derive({ log: [log[0]] }).milestones).toEqual([
    { kind: 'path_found', at: midnight },
  ]);
});

test('跨年按 UTC 自然日比较，七日含首日零点，跨日重算不会移动原始事件', () => {
  const sect = {
    now: midnight,
    log: [0, 0, 1, DAY, DAY + 1, DAY * 6, DAY * 6 + 1].map((age) => ({
      k: 'joined',
      at: midnight - age,
    })),
  };
  expect(derive(sect).activity).toEqual({
    day,
    today: 2,
    yesterday: 2,
    delta: 0,
    recent: 6,
    activeDays: 4,
  });
  expect(derive(sect, day + 1).activity).toEqual({
    day: day + 1,
    today: 0,
    yesterday: 2,
    delta: -2,
    recent: 5,
    activeDays: 3,
  });
  expect(derive(sect, day + 7).activity).toMatchObject({
    activeDays: 0,
    recent: 0,
    today: 0,
    yesterday: 0,
  });
  expect(derive(sect, Infinity).activity).toEqual(derive(sect).activity);
  expect(advisor.chronicleDay(midnight - 1)).toBe(day - 1);
  expect(advisor.chronicleDay(midnight)).toBe(day);
});

test('不可信时间只计类型，不能变成近期事件、最近时间或里程碑', () => {
  const times = [
    undefined,
    null,
    false,
    '123',
    -1,
    -0,
    0.1,
    Infinity,
    -Infinity,
    NaN,
    Number.MAX_SAFE_INTEGER,
    midnight * 1000,
    midnight + 1,
    Symbol(),
    {},
  ];
  const log = times.map((at) => ({ k: 'mission', n: 2, at }));
  const report = derive({ now: midnight, log });
  expect(report.total).toBe(times.length);
  expect(report.undated).toBe(times.length);
  expect(report.activity).toBeNull();
  expect(report.latest).toBeNull();
  expect(report.milestones).toEqual([]);
  const valid = { k: 'arena', n: 1, at: midnight };
  const mixed = derive({ now: midnight, log: [...log, valid] });
  expect(mixed.activity).toMatchObject({
    today: 1,
    yesterday: 0,
    activeDays: 1,
  });
  expect(mixed.latest).toEqual({ at: midnight, group: 'contests' });
  expect(derive({ log: [valid] }).activity).toBeNull();
  expect(derive({ log: [valid] }, day).activity.today).toBe(1);
});

test('丢弃损坏的行和越界战果，不转换对象、泄漏非有限数或从统计栏伪造大事', () => {
  const trap = {
    valueOf() {
      throw Error('unexpected coercion');
    },
  };
  const log = [
    null,
    false,
    [],
    {},
    'realm',
    { k: '__proto__' },
    { k: 'res', n: 22 },
    { k: 'event', s: 'constructor' },
    { k: 'event', win: 'yes' },
    { k: 'bought', s: trap },
    { k: 'sold', v: -1 },
    { k: 'mission', n: 3 },
    { k: 'tournament', n: 6 },
    { k: 'arena', n: 2 },
    { k: 'realm', n: 7 },
    { k: 'realm', n: 0 },
    { k: 'expedition', n: 3 },
    ...[
      -1,
      Infinity,
      NaN,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      '2',
      null,
      trap,
      Symbol(),
    ].map((n) => ({ k: 'mission', n, at: midnight })),
    { k: 'mission', at: midnight },
  ];
  const report = derive({
    log,
    now: midnight,
    stats: { champions: 2, breakthroughs: 3 },
  });
  expect(report.total).toBe(1);
  expect(report.counts).toEqual({ journeys: 1 });
  expect(report.milestones).toEqual([]);
  expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity|undefined/);
});

test('永久记录按故事去重，核对两条路线，缺失或矛盾的增益不可补发', () => {
  const sect = {
    chronicles: [...stories, ...stories],
    pending_story: { key: 'herbal_codex' },
    chronicle_bonus: bonus,
  };
  expect(derive(sect).recorded).toBe(3);
  expect(derive(sect).stories.every((s) => !s.pending)).toBe(true);
  expect(advisor.chronicleView(sect).chronicle_bonus).toEqual(bonus);
  expect(
    advisor.chronicleView({ chronicles: stories }).chronicle_bonus,
  ).toEqual({});
  const alternate = [
    { key: 'herbal_codex', choice: 'visit_outpost', used_road: true },
    { key: 'ancient_sword', choice: 'return_tomb' },
    { key: 'spirit_orphan', choice: 'guide_wild' },
  ];
  const view = advisor.chronicleView({
    ...sect,
    chronicles: [...alternate, ...stories],
  });
  expect(view.chronicles[0].used_road).toBe(true);
  expect(view.chronicle_bonus).toEqual({});
  expect(derive(view).stories.map((row) => row.choice)).toEqual(
    alternate.map((row) => row.choice),
  );
  expect(
    advisor.chronicleView({
      chronicles: stories,
      chronicle_bonus: {
        combat_pct: Infinity,
        garden_yield: 6,
        alchemy_score: '5',
      },
    }).chronicle_bonus,
  ).toEqual({});
});

test('缺失、空列表、精简快照分开处理，未知故事与错配选项不能占用里程碑', () => {
  for (const sect of [
    null,
    undefined,
    false,
    {},
    [],
    { chronicles: {}, log: 'bad' },
  ]) {
    expect(derive(sect)).toMatchObject({
      total: null,
      recorded: null,
      activity: null,
    });
  }
  expect(derive({ log: [], chronicles: [] })).toMatchObject({
    total: 0,
    recorded: 0,
  });
  const report = derive({
    log: [{ k: 'built' }, { k: 'chronicle', s: 'ancient_sword' }],
    chronicles: [
      null,
      {},
      { key: 'constructor', choice: 'restore' },
      { key: 'herbal_codex', choice: 'shelter' },
      { key: 'ancient_sword', choice: 'return_tomb' },
    ],
    pending_story: { key: 'spirit_orphan' },
  });
  expect(report.recorded).toBe(1);
  expect(report.stories).toEqual([
    { key: 'herbal_codex', inscribed: false, choice: null, pending: false },
    {
      key: 'ancient_sword',
      inscribed: true,
      choice: 'return_tomb',
      pending: false,
    },
    { key: 'spirit_orphan', inscribed: false, choice: null, pending: true },
  ]);
  expect(report.undated).toBe(2);
  expect(report.latest).toBeNull();
  expect(report.milestones).toEqual([]);
});

test('只有故事键也能确认刻录，不能补写路线、时间、永久增益或重复催选', () => {
  const view = advisor.chronicleView({
    chronicles: [
      { key: 'herbal_codex' },
      {
        key: 'ancient_sword',
        get choice() {
          throw Error('unavailable');
        },
      },
    ],
    pending_story: { key: 'herbal_codex' },
    chronicle_bonus: bonus,
  });
  expect(view.pending_story).toBeNull();
  expect(view.chronicle_bonus).toEqual({});
  const report = derive(view);
  expect(report.recorded).toBe(2);
  expect(report.stories.slice(0, 2).map((row) => row.choice)).toEqual([
    null,
    null,
  ]);
  expect(report.milestones).toEqual([]);
  expect(report.activity).toBeNull();
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <ChronicleAdvisorPanel sect={view} />
        </I18nextProvider>,
      );
    });
    act(() => tree.root.findByType('button').props.onClick());
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Inscribed 2 / 3');
    expect(text).toContain('No event log');
    expect(text).not.toMatch(/Foundation|Golden Core|Awaiting|undefined/);
  } finally {
    act(() => tree?.unmount());
  }
});

test('同一快照和行的 getter 仅读一次，抛错的字段不影响其余有效记录', () => {
  const reads = new Map();
  const once = (target) =>
    new Proxy(target, {
      get(source, key) {
        const count = (reads.get(key) ?? 0) + 1;
        reads.set(key, count);
        if (count > 1) throw Error('second read');
        return source[key];
      },
    });
  const row = once({ k: 'mission', n: 2, at: midnight });
  const log = [
    row,
    row,
    {
      k: 'joined',
      get at() {
        throw Error('no date');
      },
    },
  ];
  Object.defineProperty(log, 3, {
    get() {
      throw Error('bad row');
    },
  });
  const sect = once({
    now: midnight,
    log,
    chronicles: [{ key: 'herbal_codex', choice: 'restore' }],
    get pending_story() {
      throw Error('no story');
    },
    get chronicle_bonus() {
      throw Error('no bonuses');
    },
  });
  const view = advisor.chronicleView(sect);
  const report = derive(view);
  expect(report.recorded).toBe(1);
  expect(report.total).toBe(2);
  expect(report.undated).toBe(1);
  expect(report.milestones).toEqual([{ kind: 'mission', at: midnight }]);
  expect(derive(view, day + 1).activity.yesterday).toBe(1);
  expect([...reads.values()].every((count) => count === 1)).toBe(true);
});

test('折叠不读快照，展开跳过心跳，换语不重算，收起卸载报告且无写入入口', async () => {
  const deriveSpy = spyOn(advisor, 'deriveChronicleAdvisor');
  const render = spyOn(ChronicleAdvisorPanel, 'type');
  let reads = 0;
  const sect = {
    now: midnight,
    chronicles: stories.slice(0, 1),
    pending_story: { key: 'ancient_sword' },
    get log() {
      reads++;
      return [{ k: 'tournament', at: midnight, n: 5 }];
    },
  };
  function Parent({ seconds }) {
    return (
      <ChronicleAdvisorPanel
        sect={sect}
        utcDay={advisor.chronicleDay(seconds)}
      />
    );
  }
  const page = (seconds) => (
    <I18nextProvider i18n={i18n}>
      <Parent seconds={seconds} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(midnight));
    });
    const toggle = tree.root.findByType('button');
    const details = tree.root.findByProps({
      id: toggle.props['aria-controls'],
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(details.props.hidden).toBe(true);
    expect(reads).toBe(0);
    expect(deriveSpy).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(details.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Tournament championship');
    render.mockClear();
    act(() => tree.update(page(midnight + 1)));
    expect(render).not.toHaveBeenCalled();
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('大比夺冠');
    expect(text).toContain('待掌门抉择');
    expect(text).toContain('留守丹室修复');
    expect(text).toContain('至少 3 名弟子');
    expect(text).not.toMatch(
      /games\.wendao\.|NaN|undefined|\{\{|永久炼丹|\+200/,
    );
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);
    act(() => toggle.props.onClick());
    expect(details.props.hidden).toBe(true);
    expect(tree.root.findAllByType('time')).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    deriveSpy.mockRestore();
    await i18n.changeLanguage('en');
  }
});
