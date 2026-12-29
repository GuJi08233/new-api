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

import { describe, expect, test } from 'bun:test';
import {
  deriveSectStewardAdvisor,
  sectStewardView,
  stewardAllianceView,
  stewardBoard,
  stewardBriefDeadlines,
} from './sect_steward_advisor';

const NOW = 1_700_003_600;
const DAY = '2023-11-14';
const next = NOW + 60;
const UTC_RESET = Date.parse('2023-11-15T00:00:00Z') / 1000;

function snapshot(overrides = {}) {
  return {
    founded: true,
    now: NOW,
    daily: { day: DAY, reset_at: NOW + 3600, chest: false, tasks: [] },
    dao_riddle: { day: DAY, key: 'riddle-1', answered: false },
    event: { key: 'event-1', choices: [true, false] },
    missions: [{ id: 9, end: NOW + 300 }],
    garden: { plots: [{ crop: 'qingcao', ripe: NOW + 600 }] },
    buildings: [{ key: 'hall', level: 3, blocked: false }],
    disciples: [],
    ...overrides,
  };
}

describe('R33-FE steward priority derivation', () => {
  test('local reset, UTC reset and permanent claims remain independent', () => {
    const sect = snapshot({
      daily: {
        day: DAY,
        reset_at: next,
        chest: false,
        tasks: [{ key: 'claim', claimed: true, have: 2, need: 2 }],
      },
      spirit_spring: { day: DAY, drawn_today: false },
      tome_study: {
        day: DAY,
        reset_at: UTC_RESET,
        studied_today: false,
        total_level: 3,
        milestones: [{ tier: 1, required: 3, claimed: false, claimable: true }],
      },
    });
    const allianceView = {
      day: DAY,
      member: { pending_rep: 1 },
      banquet: { day: DAY, toasted: true, claimable: true },
      gift: { day: DAY, sent: false, sendable: true },
      wish: { day: DAY, claimed: false, claimable: true },
      mentor: { day: DAY, locked: false, posted: false, postable: true },
    };
    const input = { sect, allianceView };
    const { ready } = deriveSectStewardAdvisor(input);
    expect(ready.map(({ id }) => id)).toEqual([
      'daily',
      'banquet',
      'spirit_spring',
      'alliance_wish_claim',
      'dao_riddle',
      'tome_study',
      'alliance_send',
      'alliance_mentor',
      'event',
      'tome_milestone',
      'alliance_reward',
    ]);
    expect(ready.slice(-3).every((item) => item.time === null)).toBe(true);
    expect(
      deriveSectStewardAdvisor(input, next).ready.map((item) => item.id),
    ).toEqual(ready.slice(3).map((item) => item.id));
    expect(
      deriveSectStewardAdvisor(input, UTC_RESET).ready.map((item) => item.id),
    ).toEqual([
      'missions',
      'garden_harvest',
      'event',
      'tome_milestone',
      'alliance_reward',
    ]);
    sect.daily.reset_at = UTC_RESET + 3600;
    expect(
      deriveSectStewardAdvisor(input, UTC_RESET).ready.map((item) => item.id),
    ).toEqual([
      'daily',
      'banquet',
      'spirit_spring',
      'missions',
      'garden_harvest',
      'event',
      'tome_milestone',
      'alliance_reward',
    ]);
  });

  test('a prepared board promotes due missions and individual plots exactly once', () => {
    const plot = Object.freeze({ crop: 'qingcao', ripe: next });
    const sect = Object.freeze(
      snapshot({
        missions: Object.freeze([
          { id: 2, end: -1 },
          { id: 2, end: next },
          { id: 2, end: next },
          { id: 3, end: next + 3 },
          { id: 4, end: next + 3 },
        ]),
        garden: { plots: Object.freeze([plot, plot]) },
        recruit_at: next,
        recruits: [{ sum: 'a', cost: { stone: 1 } }],
        res: { stone: 2 },
        cap: 2,
      }),
    );
    const board = stewardBoard(sectStewardView(sect));
    const initial = deriveSectStewardAdvisor(board);
    expect(initial.ready[0]).toMatchObject({
      id: 'recruit',
      priority: 'urgent',
    });
    expect(initial.waiting.map(({ id, count }) => [id, count])).toEqual([
      ['missions', 1],
      ['garden_harvest', 2],
    ]);
    const report = deriveSectStewardAdvisor(board, next);
    expect(report.ready.map(({ id, count }) => [id, count])).toEqual([
      ['dao_riddle', 1],
      ['missions', 1],
      ['garden_harvest', 2],
      ['event', 1],
    ]);
    expect(report.waiting).toMatchObject([{ id: 'missions', count: 2 }]);
    expect(deriveSectStewardAdvisor(board)).toEqual(initial);
  });

  test('a clock tick cannot unlock a future receipt in an old snapshot', () => {
    const sect = snapshot({
      dao_riddle: { day: '2023-11-15', key: 'q01', answered: false },
      weekly_exam: {
        week: '2023-W46',
        reset_at: UTC_RESET + 5 * 86400,
        tiers: [{ tier: 0, claimed: false, claimable: true }],
      },
    });
    const board = stewardBoard(sectStewardView(sect), UTC_RESET);
    expect(board.brief.today).toEqual([]);
    expect(deriveSectStewardAdvisor(board).ready[0]).toMatchObject({
      id: 'weekly_exam',
      priority: 'timed',
    });
  });

  test('malformed daily rows, week keys and unavailable roster cannot enable actions', () => {
    const task = { key: 'claim', need: 2, have: 2, claimed: true };
    for (const tasks of [
      [task, null],
      [task, task],
      [{ ...task, have: -1 }],
      [{ ...task, have: 3, claimed: false }],
    ]) {
      const sect = snapshot({
        daily: { day: DAY, reset_at: next, chest: false, tasks },
        weekly_exam: {
          week: '2023-W45',
          reset_at: UTC_RESET + 5 * 86400,
          tiers: [{ tier: 0, claimed: false, claimable: true }],
        },
        disciples: null,
        cap: 1,
        recruits: [{ sum: 'a', cost: { stone: 1 } }],
        res: { stone: 10 },
      });
      expect(
        deriveSectStewardAdvisor(sect).ready.map((item) => item.id),
      ).toEqual(['dao_riddle', 'event']);
    }
  });

  test('inherited envelope fields never supply a board or agenda', () => {
    const input = snapshot();
    try {
      Object.defineProperties(Object.prototype, {
        brief: { configurable: true, value: {} },
        todos: {
          configurable: true,
          value: [{ key: 'alliance_reward', n: 1 }],
        },
      });
      expect(
        deriveSectStewardAdvisor(input).ready.map((item) => item.id),
      ).toEqual(['dao_riddle', 'event']);
    } finally {
      delete Object.prototype.brief;
      delete Object.prototype.todos;
    }
  });

  test('invalid slots, unknown tiers and partial prices never advertise actions', () => {
    const disciple = {
      id: 1,
      realm: 1,
      mission: 0,
      injured: 0,
      get officer_post() {
        throw new Error('unknown assignment');
      },
    };
    const sect = snapshot({
      res: { stone: 100 },
      cap: 1,
      disciples: [disciple],
      officers: [{ post: 'teaching' }],
      recruits: [{ sum: 'a', cost: { stone: 10 } }],
      grand_array: {
        unlocked: true,
        level: 3,
        max_level: 5,
        next_cost: { stone: 100, rare_n: 2 },
      },
      patrol_bounty: { day: DAY, claimed: false, bounties: [{ sector: 3 }] },
      weekly_exam: {
        week: '2023-W46',
        reset_at: UTC_RESET + 5 * 86400,
        tiers: [{ tier: 3, claimed: false, claimable: true }],
      },
    });
    for (const disciples of [[disciple], [null]]) {
      expect(
        deriveSectStewardAdvisor({ ...sect, disciples }).ready.map(
          (item) => item.id,
        ),
      ).toEqual(['dao_riddle', 'event']);
    }
  });

  test('invalid clocks, balances and countdowns never become actionable', () => {
    for (const invalid of [
      NaN,
      Infinity,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      const sect = snapshot({
        res: { stone: invalid },
        buildings: [{ key: 'hall', blocked: false, cost: { stone: 1 } }],
        garden: { plots: [{ crop: 'qingcao', ripe: invalid }] },
        missions: [{ id: 1, end: invalid }],
        daily: { day: DAY, reset_at: invalid },
        spirit_spring: { day: DAY, drawn_today: false },
      });
      expect(deriveSectStewardAdvisor({ sect, now: invalid }).missing).toBe(
        true,
      );
      const { ready, waiting } = deriveSectStewardAdvisor(sect);
      expect(ready.map((item) => item.id)).toEqual(['dao_riddle', 'event']);
      expect(waiting).toEqual([]);
    }
  });

  test('shared frozen almanac entries are read once and duplicate tiers count once', () => {
    let reads = 0;
    const tier = Object.freeze({
      key: 'first',
      claimed: false,
      get claimable() {
        reads++;
        return true;
      },
    });
    const almanac = Object.freeze({
      entries: [{ key: 'qingcao', milestones: [tier, tier] }],
    });
    const report = deriveSectStewardAdvisor(
      snapshot({
        garden: { almanac },
        garden_almanac: almanac,
      }),
    );
    expect(report.ready.find(({ id }) => id === 'garden_almanac')?.count).toBe(
      1,
    );
    expect(reads).toBe(1);
  });

  test('an unreadable reset cannot make spring available or break deadline collection', () => {
    let reads = 0;
    const sect = snapshot({
      daily: {
        day: DAY,
        get reset_at() {
          reads++;
          throw new Error('reset');
        },
      },
      spirit_spring: { day: DAY, drawn_today: false },
    });
    expect(stewardBriefDeadlines(sect)).toContain(UTC_RESET);
    expect(reads).toBe(1);
    const view = sectStewardView(sect);
    expect(deriveSectStewardAdvisor(view).ready.map((item) => item.id)).toEqual(
      ['dao_riddle', 'event'],
    );
    expect(reads).toBe(2);
  });

  test('a broken daily view and missing roster slot do not hide independent work', () => {
    const sect = snapshot({
      spirit_spring: { day: DAY, drawn_today: false },
      disciples: [null, { id: 1, mission: 0, injured: 0, break_chance: 70 }],
      cap: 3,
      recruits: [{ sum: 'a', cost: { stone: 1 } }],
      res: { stone: 1 },
    });
    Object.defineProperty(sect, 'daily', {
      get() {
        throw new Error('no local clock');
      },
    });
    expect(deriveSectStewardAdvisor(sect).ready.map((item) => item.id)).toEqual(
      ['dao_riddle', 'event', 'disciple_break'],
    );
    const times = stewardBriefDeadlines(
      snapshot({ daily: { day: DAY, reset_at: UTC_RESET } }),
    );
    expect(times.filter((at) => at === UTC_RESET)).toHaveLength(1);
  });

  test('uses the Go brief fields, places timed work before undated work, and reports returns', () => {
    const board = stewardBoard(sectStewardView({ sect: snapshot() }));
    const report = deriveSectStewardAdvisor(board);
    expect(report.missing).toBe(false);
    expect(report.ready[0].id).toBe('dao_riddle');
    expect(report.ready.some((item) => item.id === 'event')).toBe(true);
    expect(report.waiting).toEqual([
      {
        id: 'missions',
        count: 1,
        time: expect.objectContaining({ at: NOW + 300 }),
      },
      {
        id: 'garden_harvest',
        count: 1,
        time: expect.objectContaining({ at: NOW + 600 }),
      },
    ]);
  });

  test('projects hostile snapshots safely and reads an exceptional getter once', () => {
    let reads = 0;
    const source = snapshot();
    Object.defineProperty(source, 'disciples', {
      get() {
        reads += 1;
        throw new Error('unreadable roster');
      },
    });
    Object.assign(source, {
      missions: [
        { id: 9, end: next },
        { id: 9, end: next + 1 },
        { id: Number.MAX_SAFE_INTEGER + 1, end: Number.MAX_SAFE_INTEGER + 1 },
      ],
      garden: {
        plots: [
          { crop: 'bad', ripe: -1 },
          { crop: 'good', ripe: next },
        ],
      },
    });
    const view = sectStewardView({ sect: source });
    expect(reads).toBe(1);
    expect(view.sect.disciples).toBeUndefined();
    expect(view.sect.missions).toHaveLength(1);
    expect(view.sect.missions[0].id).toBe(9);
    expect(deriveSectStewardAdvisor(view).missing).toBe(false);
  });

  test('rejects inherited founded flags, invalid clocks, duplicate alliance rows, and stale deadlines', () => {
    const inherited = Object.create({ founded: true });
    inherited.now = NOW;
    expect(sectStewardView(inherited).sect.founded).toBe(false);
    expect(
      deriveSectStewardAdvisor({ sect: { founded: true, now: Infinity } })
        .missing,
    ).toBe(true);
    const alliance = stewardAllianceView({
      members: [{ user_id: 3 }, { user_id: 3 }, { user_id: 4 }],
      assisted_ids: [3, 3, 4],
      wish: { wishes: [{ user_id: 8 }, { user_id: 8 }] },
    });
    expect(alliance.members).toHaveLength(2);
    expect(alliance.assisted_ids).toHaveLength(2);
    expect(alliance.wish.wishes).toHaveLength(1);
    const deadlines = stewardBriefDeadlines(
      snapshot({
        recruit_at: -10,
        weekly_exam: { reset_at: Number.MAX_SAFE_INTEGER + 1 },
      }),
    );
    expect(deadlines).toContain(NOW + 3600);
    expect(deadlines).not.toContain(Number.MAX_SAFE_INTEGER + 1);
  });
});
