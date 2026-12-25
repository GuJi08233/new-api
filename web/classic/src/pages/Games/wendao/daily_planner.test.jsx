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
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import { WendaoClockContext, WendaoContext } from './context';
import { buildDailyPlanner } from './daily_planner';
import DailyPlannerModal, { DailyPlannerCard } from './DailyPlannerModal';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});
const day = '2026-12-25';
const now = Date.parse(day + 'T10:00:00Z') / 1000;
const claimed = [1, 2, 3].map(() => ({ claimed: true, claimable: false }));
const partial = [
  claimed[0],
  { claimed: false, claimable: true },
  { claimed: false, claimable: false },
];
const hero = {
  now,
  spirit_tree_dew: { day, claimed_today: true },
  fortune_tree: { day, remaining: 1, used: 2, limit: 3 },
  incense: { day, receipt: { kind: 0 } },
  array_tuning: { day, solved: false, solves: 8 },
  beast_care: { day, remaining: 1, limit: 2, petted_ids: [7] },
  beasts: [{ id: 7 }, { id: 8 }],
  beast_hunt: { day, remaining: 0, found: 1, total: 3 },
  heart_mirror: { day, step: 2 },
  divination: { day, lot: 1, can_draw: false, can_reroll: true },
  leyline_gather: { day, claimed: true },
  spar_bounty: { day, claimed: false, wins: 8 },
  gazette: { day, read_today: false, collected: 14 },
  duel_insight: { day, answered: true, chosen: 0, correct: 1 },
  activity_chests: { day, points: 60, tiers: partial },
  tower: { unlocked: true, floor: 5, milestones: claimed },
};
const sect = {
  founded: true,
  spirit_spring: {
    day,
    drawn_today: false,
    last_report: { day: '2026-12-24' },
  },
  garden_ward: { day, last_report: { day } },
  patrol_bounty: { day, claimed: true, claimed_sector: 0 },
  tome_study: { day, total_level: 1, studied_today: false },
  merit_stele: { day, claimed: true },
  weekly_exam: { score: 60, tiers: partial },
};

function statuses(plan) {
  return Object.fromEntries(
    plan.groups.flatMap(({ items }) =>
      items.map(({ key, status }) => [key, status]),
    ),
  );
}

describe('daily planner projections', () => {
  test('counts all 18 daily and two weekly activities by their own receipts and limits', () => {
    const snapshot = structuredClone({ hero, sect });
    const result = buildDailyPlanner({ hero, sect });
    expect(statuses(result)).toEqual({
      spirit_tree_dew: 'done',
      fortune_tree: 'available',
      cave_incense: 'done',
      array_tuning: 'available',
      beast_care: 'available',
      beast_hunt: 'done',
      heart_mirror: 'available',
      divination: 'done',
      leyline_gather: 'done',
      spar_bounty: 'available',
      gazette: 'available',
      spirit_spring: 'available',
      garden_ward: 'done',
      patrol_bounty: 'done',
      tome_study: 'available',
      merit_stele: 'done',
      weekly_exam: 'available',
      alliance: 'unknown',
      duel_insight: 'done',
      activity_chests: 'available',
      tower: 'done',
    });
    expect(result.daily).toEqual({ done: 9, total: 18, percent: 50 });
    expect(result.weekly).toEqual({ done: 1, total: 2, percent: 50 });
    expect({ hero, sect }).toEqual(snapshot);
  });

  test('an unvisited area is unknown, an explicit prerequisite is locked, and neither counts against progress', () => {
    const empty = buildDailyPlanner();
    expect(new Set(Object.values(statuses(empty)))).toEqual(
      new Set(['unknown']),
    );
    expect(empty.daily).toEqual({ done: 0, total: 0, percent: 0 });
    expect(empty.weekly).toEqual(empty.daily);
    const plan = buildDailyPlanner({
      hero: {
        spirit_tree_dew: hero.spirit_tree_dew,
        tower: { unlocked: false },
        beast_care: hero.beast_care,
        beasts: [{ id: 8, hatch: now + 30 }],
      },
      sect: { founded: false, spirit_spring: sect.spirit_spring },
    });
    expect(plan.daily).toEqual({ done: 1, total: 1, percent: 100 });
    expect(statuses(plan)).toMatchObject({
      tower: 'locked',
      spirit_spring: 'locked',
      alliance: 'locked',
      weekly_exam: 'locked',
      beast_care: 'locked',
      gazette: 'unknown',
    });
  });

  test('requires all chests to be claimed, even at max score or above the last floor', () => {
    const plan = buildDailyPlanner({
      hero: {
        tower: { unlocked: true, floor: 9, milestones: partial },
        activity_chests: { points: 100, tiers: claimed },
      },
      sect: { founded: true, weekly_exam: { score: 100, tiers: claimed } },
    });
    expect(statuses(plan)).toMatchObject({
      tower: 'available',
      weekly_exam: 'done',
      activity_chests: 'done',
    });
    expect(
      plan.groups
        .find(({ key }) => key === 'doufa')
        .items.find(({ key }) => key === 'tower'),
    ).toMatchObject({
      progress: { done: 1, total: 3 },
      claimable: true,
    });
    const missing = buildDailyPlanner({
      hero: { tower: { unlocked: true }, activity_chests: { tiers: [] } },
      sect: { weekly_exam: { tiers: [null] } },
    });
    expect(statuses(missing)).toMatchObject({
      tower: 'unknown',
      weekly_exam: 'unknown',
      activity_chests: 'unknown',
    });
  });

  test('honors separate server and UTC days, stale clocks, and expired weekly snapshots', () => {
    const plan = buildDailyPlanner({
      hero: {
        ...hero,
        gazette: { day, clock_skew: true, read_today: false },
        tower: { ...hero.tower, ends: now },
      },
      world: { duelBook: { day: '2026-12-26' }, travel: { now } },
      sect: {
        ...sect,
        weekly_exam: { ...sect.weekly_exam, clock_stale: true },
      },
    });
    expect(statuses(plan)).toMatchObject({
      spirit_tree_dew: 'done',
      gazette: 'unknown',
      divination: 'unknown',
      activity_chests: 'unknown',
      spirit_spring: 'unknown',
      weekly_exam: 'unknown',
      tower: 'unknown',
    });
    const tomorrow = buildDailyPlanner({
      hero,
      world: { travel: { now: now + 86400 } },
    });
    expect(statuses(tomorrow).spirit_tree_dew).toBe('unknown');
  });

  test('rejects conflicting local-day snapshots and old weekly keys without reset metadata', () => {
    const plan = buildDailyPlanner({
      hero: {
        now,
        tide: { day },
        divination: { day: '2026-12-26', lot: 0, can_draw: true },
      },
      sect: {
        founded: true,
        weekly_exam: { week: '2026-W01', tiers: partial },
      },
    });
    expect(statuses(plan)).toMatchObject({
      divination: 'unknown',
      spirit_spring: 'unknown',
      weekly_exam: 'unknown',
    });
  });

  test('normalizes malformed clocks and numeric limits without NaN output', () => {
    const plan = buildDailyPlanner({
      hero: {
        now: 'not-a-timestamp',
        fortune_tree: { remaining: 1, limit: Infinity },
      },
      sect: { now: null, founded: true },
      world: { travel: { now: NaN } },
    });
    expect(() => JSON.stringify(plan)).not.toThrow();
    expect(JSON.stringify(plan)).not.toContain('NaN');
    expect(
      plan.groups
        .find(({ key }) => key === 'cave')
        .items.find(({ key }) => key === 'fortune_tree'),
    ).not.toHaveProperty('progress');
  });

  test('uses current choices and pets, never lifetime counters, to recognize remaining opportunities', () => {
    const plan = buildDailyPlanner({
      hero: {
        ...hero,
        incense: { day, options: [{ kind: 0 }], total_days: 7 },
        heart_mirror: { day, step: 3, gift: {} },
        fortune_tree: { day, remaining: 0 },
        divination: { day, lot: 0, can_draw: true },
        beasts: [{ id: 7 }],
      },
      sect: {
        ...sect,
        tome_study: { studied_today: false, total_level: 0 },
        garden_ward: { day, count: 10 },
      },
    });
    expect(statuses(plan)).toMatchObject({
      cave_incense: 'available',
      heart_mirror: 'done',
      fortune_tree: 'done',
      divination: 'available',
      beast_care: 'done',
      tome_study: 'locked',
      garden_ward: 'available',
    });
  });

  test('only positive alliance signals surface actionable shortcuts, without changing completion rates', () => {
    const plan = buildDailyPlanner({
      hero,
      sect,
      todos: [
        { key: 'alliance_boss' },
        { key: 'alliance_reward' },
        { key: 'abyss_reward' },
      ],
    });
    expect(statuses(plan)).toMatchObject({
      alliance_boss: 'available',
      alliance_reward: 'available',
    });
    expect(plan.daily).toEqual(buildDailyPlanner({ hero, sect }).daily);
    expect(plan.weekly).toEqual(buildDailyPlanner({ hero, sect }).weekly);
  });
});

function renderPlanner(node, shell) {
  let renderer;
  const subscribe = mock(() => () => {});
  const clock = { subscribe, getSnapshot: () => now };
  const wrap = (value) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <WendaoContext.Provider value={value}>{node}</WendaoContext.Provider>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    renderer = create(wrap(shell));
  });
  return {
    renderer,
    update: (value) => act(() => renderer.update(wrap(value))),
    subscribe,
    find: (id) => renderer.root.findByProps({ 'data-testid': id }),
  };
}

describe('DailyPlannerModal', () => {
  test('journey card opens a filtered checklist, skips completed actions, and never subscribes to the clock', () => {
    const go = mock();
    const { renderer, find, subscribe } = renderPlanner(<DailyPlannerCard />, {
      go,
      heroState: { hero },
      sectState: { sect },
    });
    const modal = () => renderer.root.findAllByProps({ role: 'dialog' });
    expect(modal()).toHaveLength(0);
    act(() => find('daily-planner-card').props.onClick());
    expect(modal()).toHaveLength(1);
    expect(JSON.stringify(renderer.toJSON())).not.toContain(
      'wendao.dailyPlanner.',
    );
    expect(find('daily-planner-item-tower').type).toBe('div');
    const rows = () =>
      renderer.root.findAll((node) =>
        node.props['data-testid']?.startsWith('daily-planner-item-'),
      );
    expect(rows()).toHaveLength(21);
    act(() => find('daily-planner-filter-daily').props.onClick());
    expect(rows()).toHaveLength(18);
    act(() => find('daily-planner-filter-weekly').props.onClick());
    expect(rows()).toHaveLength(2);
    act(() =>
      renderer.root
        .findByType('select')
        .props.onChange({ target: { value: 'sect' } }),
    );
    expect(rows()).toHaveLength(1);
    expect(
      rows()[0].findByProps({ className: 'wd-planner-state' }).children,
    ).toEqual(['Reward ready']);
    act(() => find('daily-planner-item-weekly_exam').props.onClick());
    expect(go).toHaveBeenCalledWith({
      part: 'sect',
      tab: 'overview',
      anchor: 'sc-exam',
    });
    expect(modal()).toHaveLength(0);
    expect(subscribe).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  test('the current filter follows late sect snapshots and newly claimed rewards', () => {
    const { renderer, find, update } = renderPlanner(
      <DailyPlannerModal open />,
      {},
    );
    act(() => find('daily-planner-filter-weekly').props.onClick());
    const exam = () => find('daily-planner-item-weekly_exam');
    const progress = () =>
      renderer.root
        .findByProps({ className: 'wd-planner-progress na-tabular-nums' })
        .findAllByType('strong')[1].children;
    expect(
      exam().findByProps({ className: 'wd-planner-state' }).children,
    ).toEqual(['Go check']);
    expect(progress()).toEqual(['—']);
    update({ heroState: { hero }, sectState: { sect } });
    expect(progress()).toEqual(['50%']);
    update({
      heroState: { hero },
      sectState: { sect: { ...sect, weekly_exam: { tiers: claimed } } },
    });
    expect(progress()).toEqual(['100%']);
    expect(exam().type).toBe('div');
    expect(find('daily-planner-filter-weekly').props['aria-pressed']).toBe(
      true,
    );
    act(() => renderer.unmount());
  });

  test('compact HUD entry can inspect an unvisited sect without fetching or writing state', () => {
    const shell = {
      go: mock(),
      syncSectState: mock(),
      patchState: mock(),
      sectState: { loaded: false, sect: null },
    };
    const { renderer, find, subscribe } = renderPlanner(
      <DailyPlannerCard compact />,
      shell,
    );
    act(() => find('wendao-hud-daily-planner').props.onClick());
    const row = find('daily-planner-item-garden_ward');
    expect(row.findByProps({ className: 'wd-planner-state' }).children).toEqual(
      ['Go check'],
    );
    act(() => row.props.onClick());
    expect(shell.go).toHaveBeenCalledWith({
      part: 'sect',
      tab: 'garden',
      anchor: 'sc-ward',
    });
    expect(shell.syncSectState).not.toHaveBeenCalled();
    expect(shell.patchState).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  test('directs unfinished and locked rows to their actual tabs or sheets after closing', () => {
    const events = [];
    const { renderer, find } = renderPlanner(
      <DailyPlannerModal open onClose={() => events.push('close')} />,
      {
        go: (target) => events.push(target),
        heroState: { hero: { tower: { unlocked: false } } },
      },
    );
    for (const [key, target] of Object.entries({
      beast_hunt: { part: 'cave', view: 'beasts', anchor: 'wd-beast-hunt' },
      cave_incense: { part: 'cave', view: 'rooms', anchor: 'wd-incense' },
      leyline_gather: { part: 'world', anchor: 'wd-leyline' },
      spar_bounty: { part: 'world', view: 'bounties' },
      duel_insight: { part: 'journey', tab: 'doufa' },
      activity_chests: { part: 'sect', tab: 'overview', anchor: 'jn-activity' },
      tower: { part: 'journey', tab: 'tower' },
      alliance: { part: 'sect', tab: 'alliance', anchor: 'sc-alliance' },
    })) {
      act(() => find(`daily-planner-item-${key}`).props.onClick());
      expect(events.splice(0)).toEqual(['close', target]);
    }
    act(() => renderer.unmount());
  });
});
