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
import { WendaoClockContext } from '../wendao/context';
import { describe, expect, mock, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectStewardBriefPanel from './SectStewardBriefPanel';
import { buildSectStewardBrief } from './sect_brief';

const NOW = 1_700_003_600;
const DAY = '2023-11-14';
const MIDNIGHT = Date.parse('2023-11-15T00:00:00Z') / 1000;

function tasks(snapshot, extra = {}) {
  const brief = buildSectStewardBrief({
    sect: { founded: true, now: NOW, ...snapshot },
    ...extra,
  });
  const rows = brief.groups.flatMap((group) => group.items);
  expect(new Set(rows.map((item) => item.id)).size).toBe(rows.length);
  expect(brief.total).toBe(rows.reduce((n, item) => n + item.count, 0));
  return Object.fromEntries(
    rows.map(({ id, group, tab, count }) => [id, [group, tab, count]]),
  );
}

function sect(overrides = {}) {
  return {
    founded: true,
    now: NOW,
    cap: 5,
    res: { stone: 2000, herb: 600, ore: 400, rep: 50 },
    buildings: [
      { key: 'hall', level: 3, cost: { stone: 100 }, blocked: false },
    ],
    disciples: [
      {
        id: 1,
        realm: 1,
        mission: 0,
        outpost: 0,
        injured: 0,
        talent: 3,
      },
      {
        id: 2,
        realm: 1,
        mission: 0,
        outpost: 0,
        injured: 0,
        talent: 3,
      },
    ],
    missions: [{ id: 9, end: NOW - 1 }],
    garden: {
      plots: [
        { crop: 'qingcao', ripe: NOW - 1 },
        { crop: '', ripe: 0 },
      ],
    },
    daily: {
      tasks: [{ key: 'harvest', need: 1, have: 1, claimed: false }],
      chest: false,
    },
    garden_ward: {
      day: '2023-11-14',
      base_gain: { herb: 20 },
      last_report: null,
    },
    spirit_spring: { day: '2023-11-14', drawn_today: false },
    dao_riddle: { day: DAY, key: 'q01', answered: false },
    disciple_study: { day: '2023-11-14', drawn_today: false },
    expedition: {
      daily_limit: 2,
      runs_today: 0,
      min_team: 2,
      sites: [{ key: 'ember_ruin', unlocked: true, min_realm: 1 }],
    },
    ...overrides,
  };
}

describe('sect steward brief pure derivation', () => {
  test('groups actionable snapshot state and preserves tab destinations', () => {
    const result = buildSectStewardBrief({
      sect: sect(),
      outposts: {
        min_realm: 1,
        regions: [
          {
            region: 1,
            reached: true,
            built: false,
            build_hall: 3,
            cost: { stone: 2000, herb: 600, ore: 400, rep: 50 },
          },
        ],
      },
      agendaTodos: [
        { key: 'alliance_reward', part: 'sect', tab: 'alliance', n: 1 },
      ],
    });
    expect(result.founded).toBe(true);
    expect(result.groups.map(({ items }) => items.map(({ id }) => id))).toEqual(
      [
        ['missions', 'garden_harvest', 'daily', 'alliance_reward'],
        [
          'garden_ward',
          'spirit_spring',
          'disciple_study',
          'dao_riddle',
          'expedition',
        ],
        ['building', 'outpost_build'],
      ],
    );
    expect(result.total).toBe(11);
    expect(result.immediate.find((item) => item.id === 'missions').tab).toBe(
      'missions',
    );
    expect(result.today.find((item) => item.id === 'spirit_spring').tab).toBe(
      'overview',
    );
  });

  test('does not repeat completed daily work and tolerates malformed snapshots', () => {
    const result = buildSectStewardBrief({
      sect: sect({
        event: { choices: [false, false] },
        missions: [{ end: Number.NaN }],
        garden: { plots: [{ crop: 'bad', ripe: Number.POSITIVE_INFINITY }] },
        daily: {
          tasks: [{ need: 1, have: 1, claimed: true }],
          chest: true,
        },
        garden_ward: {
          day: '2023-11-14',
          base_gain: { herb: 0, stone: 0 },
          last_report: { day: '2023-11-14' },
        },
        spirit_spring: { day: '2023-11-14', drawn_today: true },
        dao_riddle: { day: '2023-11-14', answered: true },
        disciple_study: { day: '2023-11-14', drawn_today: true },
        expedition: null,
        buildings: null,
        disciples: null,
      }),
      outposts: { regions: [{ built: false, reached: 'yes' }] },
    });
    expect(result.total).toBe(0);
    expect(result.allClear).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/NaN|Infinity/);
  });

  test('returns a quiet result for a loose cultivator', () => {
    const result = buildSectStewardBrief({ sect: { founded: false } });
    expect(result).toMatchObject({
      founded: false,
      total: 0,
      allClear: true,
      empty: true,
    });
    expect(result.groups.every((group) => group.items.length === 0)).toBe(true);
  });
});

test('panel is collapsed by default and uses localized copy', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SectStewardBriefPanel
          sect={{
            founded: true,
            get disciples() {
              throw new Error('collapsed aggregation');
            },
          }}
          onOpenTab={() => {}}
        />
      </I18nextProvider>,
    );
  });
  try {
    const details = tree.root.findByProps({
      'data-testid': 'sect-steward-brief',
    });
    expect(details.props.open).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('宗门执事巡检');
    expect(
      details.findAllByProps({ className: 'sc-sect-brief-body' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('UTC receipts, the server-local spring and daily chest expire independently', () => {
  const local = '2023-11-15';
  const snapshot = {
    garden_ward: { day: DAY, base_gain: { herb: 10 }, reset_at: MIDNIGHT },
    merit_stele: { day: DAY, claimed: false, preview: { stone: 12 } },
    daily: {
      day: local,
      reset_at: MIDNIGHT + 3600,
      tasks: [{ key: 'claim', need: 2, have: 2, claimed: true }],
      chest: false,
    },
    spirit_spring: {
      day: local,
      drawn_today: false,
      last_report: { day: DAY },
    },
    dao_riddle: { day: DAY, key: 'q01', answered: false },
    alchemy_hearth: { day: DAY, remaining: 1, claimed: false },
    haggle_booth: {
      day: DAY,
      items: [{ status: 'walked' }, { status: 'open' }],
    },
    tome_study: {
      day: DAY,
      total_level: 4,
      studied_today: false,
      milestones: [{ tier: 1, required: 3, claimed: false, claimable: true }],
    },
  };
  const localTasks = {
    spirit_spring: ['today', 'overview', 1],
    daily: ['immediate', 'overview', 1],
  };
  expect(tasks(snapshot)).toEqual({
    ...localTasks,
    garden_ward: ['today', 'garden', 1],
    merit_stele: ['immediate', 'overview', 1],
    dao_riddle: ['today', 'overview', 1],
    alchemy_hearth: ['today', 'alchemy', 1],
    haggle_booth: ['today', 'market', 1],
    tome_study: ['today', 'overview', 1],
    tome_milestone: ['immediate', 'overview', 1],
  });
  const permanent = { tome_milestone: ['immediate', 'overview', 1] };
  expect(tasks(snapshot, { now: MIDNIGHT })).toEqual({
    ...localTasks,
    ...permanent,
  });
  expect(tasks(snapshot, { now: MIDNIGHT + 3600 })).toEqual(permanent);
  expect(
    tasks({
      ...snapshot,
      daily: { ...snapshot.daily, chest: true },
      garden_ward: { ...snapshot.garden_ward, last_report: { day: DAY } },
      merit_stele: { ...snapshot.merit_stele, claimed: true },
      spirit_spring: { ...snapshot.spirit_spring, drawn_today: true },
      dao_riddle: { ...snapshot.dao_riddle, answered: true },
      alchemy_hearth: { ...snapshot.alchemy_hearth, claimed: true },
      haggle_booth: {
        day: DAY,
        items: [{ status: 'walked' }, { status: 'bought' }],
      },
      tome_study: {
        ...snapshot.tome_study,
        studied_today: true,
        milestones: [{ tier: 1, required: 3, claimed: true, claimable: false }],
      },
    }),
  ).toEqual({});
});

test('weekly and almanac tiers use claim flags, including tier zero and the duplicated almanac view', () => {
  const tiers = [
    { tier: 0, claimed: false, claimable: true },
    { tier: 1, claimed: true, claimable: false },
    { tier: 2, claimed: false, claimable: false, full: true },
  ];
  const exam = {
    week: '2023-W46',
    reset_at: MIDNIGHT + 5 * 86400,
    score: 100,
    tiers,
  };
  const almanac = { entries: [{ key: 'qingcao', milestones: tiers }] };
  expect(
    tasks({ weekly_exam: exam, garden_almanac: almanac, garden: { almanac } }),
  ).toEqual({
    weekly_exam: ['immediate', 'overview', 1],
    garden_almanac: ['immediate', 'garden', 1],
  });
  expect(tasks({ weekly_exam: { ...exam, reset_at: NOW } })).toEqual({});
  expect(
    tasks({
      weekly_exam: { ...exam, clock_stale: true },
      garden_ward: { day: DAY, clock_stale: true, base_gain: { stone: 10 } },
      merit_stele: {
        day: DAY,
        claimed: false,
        clock_stale: true,
        preview: { herb: 10 },
      },
    }),
  ).toEqual({});
  expect(
    tasks({
      weekly_exam: {
        ...exam,
        tiers: [
          { tier: 0, claimed: true, claimable: true },
          { tier: 1, full: true, claimed: false, claimable: true },
        ],
      },
      garden_ward: { day: DAY, base_gain: {}, matched_gain: {} },
      merit_stele: { day: DAY, claimed: false, preview: {} },
    }),
  ).toEqual({});
});

test('busy fighters, outpost, expedition marker and healing time distinguish study, teaching, patrol and expedition', () => {
  const { disciples, expedition, disciple_study } = sect();
  const snapshot = {
    disciples,
    expedition,
    disciple_study,
    patrol_bounty: { day: DAY, claimed: false, bounties: [{ sector: 0 }] },
    mentor_teaching: {
      day: DAY,
      taught_today: false,
      preview: { relief_minutes: 30 },
    },
  };
  const available = {
    disciple_study: ['today', 'disciples', 1],
    expedition: ['today', 'missions', 1],
    patrol_bounty: ['today', 'overview', 1],
    mentor_teaching: ['today', 'disciples', 1],
  };
  expect(tasks(snapshot)).toEqual(available);
  const injured = { ...disciples[0], injured: NOW + 1 };
  const away = [
    { id: 3, mission: -1, injured: 0, realm: 1 },
    { id: 4, mission: 1, injured: 0, realm: 1 },
    { id: 5, mission: 0, outpost: 2, injured: 0, realm: 1 },
  ];
  const healing = { ...snapshot, disciples: [injured, disciples[1], ...away] };
  expect(tasks(healing, { outposts: { busy: [2] } })).toEqual({
    mentor_teaching: available.mentor_teaching,
  });
  expect(tasks(healing, { now: NOW + 1 })).toEqual(available);
  expect(
    tasks(
      { ...snapshot, expedition: { ...expedition, busy: [1] } },
      { occupied: [2] },
    ),
  ).toEqual({});
  expect(
    tasks({ ...snapshot, disciples: [disciples[0], disciples[0]] }),
  ).toEqual({
    patrol_bounty: available.patrol_bounty,
    mentor_teaching: available.mentor_teaching,
  });
  expect(
    tasks({
      ...snapshot,
      expedition: {
        ...expedition,
        runs_today: 2,
        max_stage: 3,
        active: { stage: 3, run_id: 'run:2023-11-14:2', team: [1, 2] },
      },
    }),
  ).toEqual({
    expedition: ['immediate', 'missions', 1],
  });
  expect(
    tasks({
      ...snapshot,
      expedition: { ...expedition, runs_today: 2 },
      disciple_study: { ...disciple_study, drawn_today: true },
      patrol_bounty: { ...snapshot.patrol_bounty, claimed: true },
      mentor_teaching: { ...snapshot.mentor_teaching, taught_today: true },
    }),
  ).toEqual({});
  expect(
    tasks({
      disciples: [disciples[0], { ...disciples[1], realm: 0 }],
      expedition,
    }),
  ).toEqual({});
  expect(
    tasks({
      disciples,
      expedition: {
        ...expedition,
        sites: [{ key: 'star_isle', min_realm: 1, unlocked: false }],
      },
    }),
  ).toEqual({});
});

test('outposts respect the regional and global hall thresholds, affordability, upgrade cap and shared roster', () => {
  const { disciples, res } = sect();
  const hall = (level) => ({
    buildings: [{ key: 'hall', level }],
    disciples,
    res,
  });
  const cost = { ...res };
  const outposts = {
    hall_need: 3,
    slots: 2,
    min_realm: 1,
    max_level: 3,
    busy: [2],
    total: { stone: 100, herb: 50, ore: 20 },
    regions: [
      { region: 1, built: false, reached: true, cost },
      {
        region: 2,
        built: true,
        level: 1,
        members: [],
        upgrade_hall: 5,
        upgrade_cost: cost,
      },
      { region: 3, built: true, level: 3, members: [], slots: 4 },
      { region: 4, built: false, reached: false, build_hall: 3, cost },
      { region: 5, built: false, reached: true, build_hall: 5, cost },
    ],
  };
  expect(tasks(hall(3), { outposts })).toEqual({
    outpost_build: ['longTerm', 'outposts', 1],
    outpost_station: ['longTerm', 'outposts', 1],
  });
  expect(tasks(hall(5), { outposts })).toEqual({
    outpost_build: ['longTerm', 'outposts', 2],
    outpost_station: ['longTerm', 'outposts', 1],
    outpost_upgrade: ['longTerm', 'outposts', 1],
  });
  expect(
    tasks(
      { ...hall(5), res: { ...res, rep: 49 } },
      { outposts: { ...outposts, busy: [1, 2] } },
    ),
  ).toEqual({});
});

test('upgrades check rare herbs, assigned officers, null recruit slots, fields, themes and blocked buildings', () => {
  const { res, disciples } = sect();
  const cost = { stone: 10 };
  const snapshot = {
    res,
    cap: 3,
    disciples,
    recruits: [null, { sum: 'a', cost }, { sum: 'b', cost }],
    officers: [
      { post: 'guardian', disciple_id: 1 },
      { post: 'teaching' },
      { post: 'garden' },
    ],
    buildings: [
      { key: 'hall', level: 4, cost, blocked: false },
      { key: 'field', level: 4, cost, blocked: true },
    ],
    grand_array: {
      level: 3,
      max_level: 5,
      unlocked: true,
      next_cost: { ...cost, rare: 'zhuguo', rare_n: 2 },
    },
    rare: { zhuguo: 2 },
    courtyard_themes: {
      unlocked: ['bamboo'],
      catalog: [{ key: 'crimson', min_hall: 2, cost }],
    },
    garden: {
      plots: [{}, null, { crop: 33 }],
      crops: [{ field: 1, seed: cost }],
    },
    pending_story: { key: 'herbal_codex' },
    event: { key: 'wanderer', choices: [true, false] },
  };
  expect(tasks(snapshot)).toEqual({
    building: ['longTerm', 'overview', 1],
    officer: ['longTerm', 'overview', 1],
    theme: ['longTerm', 'overview', 1],
    recruit: ['longTerm', 'disciples', 1],
    garden_empty: ['longTerm', 'garden', 1],
    grand_array: ['longTerm', 'overview', 1],
    event: ['immediate', 'overview', 1],
    pending_story: ['immediate', 'overview', 1],
  });
  expect(
    tasks({
      ...snapshot,
      recruits: [null],
      disciples: [disciples[0]],
      res: { stone: 9 },
      event: null,
      chronicles: [{ key: 'herbal_codex' }],
    }),
  ).toEqual({});
  expect(
    tasks({ grand_array: snapshot.grand_array, res, rare: { zhuguo: 1 } }),
  ).toEqual({});
  expect(
    tasks({
      grand_array: { level: 5, max_level: 5, unlocked: true, switch_at: NOW },
    }),
  ).toEqual({});
});

test('alliance completion flags override stale agenda, separate toasts from new blessings and exclude self from assists', () => {
  const agendaTodos = [
    { key: 'alliance_reward', n: 1 },
    { key: 'alliance_boss', n: 1 },
  ];
  const view = {
    alliance: { id: 9 },
    self: 1,
    day: DAY,
    member: { pending_stone: 1, attack_day: '' },
    boss: { hp: 100 },
    members: [{ user_id: 1 }, { user_id: 2 }, { user_id: 3 }],
    assist_limit: 3,
    assist_used: 1,
    assisted_ids: [2],
    banquet: { day: DAY, toasted: false, claimable: false },
    gift: {
      day: DAY,
      claimed: 1,
      claim_limit: 3,
      claimable: true,
      sent: false,
      sendable: true,
    },
    mentor: {
      day: DAY,
      postable: true,
      posted: false,
      learnable: false,
      locked: false,
    },
    wish: {
      day: DAY,
      claimed: false,
      claimable: true,
      published: true,
      boost_limit: 3,
      boost_used: 1,
      required: 2,
      wishes: [
        { user_id: 2, boosted: true, boosts: 1 },
        { user_id: 3, boosts: 0 },
        { user_id: 4, boosts: 2 },
      ],
    },
  };
  const snapshot = { disciples: sect().disciples, daily: { day: DAY } };
  const extra = { agendaTodos: [...agendaTodos, ...agendaTodos] };
  expect(tasks(snapshot, extra)).toEqual({
    alliance_reward: ['immediate', 'alliance', 1],
    alliance_boss: ['today', 'alliance', 1],
  });
  expect(tasks(snapshot, { ...extra, allianceView: view })).toEqual({
    alliance_reward: ['immediate', 'alliance', 1],
    alliance_boss: ['today', 'alliance', 1],
    banquet: ['today', 'alliance', 1],
    alliance_assist: ['today', 'alliance', 1],
    alliance_gift: ['immediate', 'alliance', 1],
    alliance_send: ['today', 'alliance', 1],
    alliance_mentor: ['today', 'alliance', 1],
    alliance_wish_claim: ['immediate', 'alliance', 1],
    alliance_wish: ['today', 'alliance', 1],
  });
  const done = {
    ...view,
    member: { pending_stone: 0, attack_day: DAY },
    assist_used: 3,
    banquet: { ...view.banquet, toasted: true },
    gift: {
      ...view.gift,
      claimed: 3,
      sent: true,
      claimable: false,
      sendable: false,
    },
    mentor: { ...view.mentor, posted: true, postable: false },
    wish: { ...view.wish, claimed: true, claimable: false, boost_used: 3 },
  };
  expect(tasks(snapshot, { ...extra, allianceView: done })).toEqual({});
  expect(
    tasks(snapshot, { ...extra, allianceView: { day: DAY, list: [] } }),
  ).toEqual({});
  expect(
    tasks(snapshot, {
      ...extra,
      allianceView: { ...done, banquet: { ...done.banquet, claimable: true } },
    }),
  ).toEqual({
    banquet: ['immediate', 'alliance', 1],
  });
});

test('malformed scalars and partial arrays cannot create free purchases or bogus deadlines', () => {
  for (const value of [
    null,
    undefined,
    {},
    -1,
    '0',
    '5',
    [],
    false,
    NaN,
    Infinity,
    1.5,
    Number.MAX_VALUE,
  ]) {
    expect(buildSectStewardBrief(value).total).toBe(0);
    expect(
      tasks(
        {
          missions: [null, { end: value }],
          garden: { plots: [null, { crop: 'qingcao', ripe: value }] },
          daily: {
            chest: false,
            tasks: [{ have: value, need: 1, claimed: false }],
          },
          buildings: [{ key: 'hall', blocked: false, cost: { stone: value } }],
          res: { stone: 100 },
          officers: [null, {}],
          disciples: [
            null,
            { id: 1, mission: value, injured: -1, break_chance: 40 },
          ],
          spirit_spring: { day: DAY, drawn_today: value },
          pending_story: value,
          expedition: { active: value },
          weekly_exam: { tiers: value },
          garden_almanac: { entries: [null] },
        },
        {
          outposts: { regions: [null, value] },
          agendaTodos: [null, { key: 'alliance_boss', n: value }],
        },
      ),
    ).toEqual(
      value === false ? { spirit_spring: ['today', 'overview', 1] } : {},
    );
  }
});

test('collapsed panel never reads the roster or loads alliance details, and normal clock ticks do not rerender', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  let time = NOW;
  const subscribers = new Set();
  const clock = {
    getSnapshot: () => time,
    subscribe: (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
  };
  const tick = (seconds) =>
    act(() => {
      time = seconds;
      subscribers.forEach((fn) => fn());
    });
  const snapshot = {
    founded: true,
    now: NOW,
    garden: { plots: [{ crop: 'qingcao', ripe: NOW + 2 }] },
    missions: [{ id: 11, end: NOW + 3 }],
    garden_ward: { day: DAY, reset_at: MIDNIGHT, base_gain: { stone: 10 } },
    grand_array: { level: 5, max_level: 5, unlocked: true, switch_at: NOW + 4 },
  };
  const onOpenTab = mock();
  const loadAlliance = mock(async () => ({
    day: DAY,
    alliance: { id: 1 },
    banquet: { day: DAY, toasted: false, claimable: false },
  }));
  const onRender = mock();
  const view = (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <React.Profiler id='brief' onRender={onRender}>
          <SectStewardBriefPanel
            sect={snapshot}
            onOpenTab={onOpenTab}
            loadAlliance={loadAlliance}
          />
        </React.Profiler>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  await act(async () => {
    tree = create(view);
  });
  const items = (id) =>
    tree.root.findAllByProps({ 'data-testid': 'sect-brief-item-' + id });
  const toggle = (open) =>
    tree.root.findByType('details').props.onToggle({ currentTarget: { open } });
  try {
    expect(loadAlliance).not.toHaveBeenCalled();
    expect(subscribers.size).toBe(0);
    await act(async () => toggle(true));
    expect(loadAlliance).toHaveBeenCalledTimes(1);
    expect(items('banquet')).toHaveLength(1);
    expect(items('garden_harvest')).toHaveLength(0);
    expect(items('garden_ward')).toHaveLength(1);
    const renders = onRender.mock.calls.length;
    const wardProps = items('garden_ward')[0].props;
    tick(NOW + 1);
    expect(onRender).toHaveBeenCalledTimes(renders);
    expect(items('garden_ward')[0].props).toBe(wardProps);
    tick(NOW + 2);
    expect(items('garden_harvest')).toHaveLength(1);
    expect(items('missions')).toHaveLength(0);
    tick(NOW + 3);
    expect(items('missions')).toHaveLength(1);
    expect(items('grand_array')).toHaveLength(0);
    tick(NOW + 4);
    const scrollIntoView = mock();
    const querySelector = mock(() => ({ scrollIntoView }));
    items('grand_array')[0].props.onClick({
      currentTarget: { closest: () => ({ querySelector }) },
    });
    expect(querySelector).toHaveBeenCalledWith('.sc-ga-panel');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    items('garden_harvest')[0].props.onClick();
    items('banquet')[0].props.onClick();
    expect(onOpenTab.mock.calls).toEqual([
      ['overview'],
      ['garden'],
      ['alliance'],
    ]);
    tick(MIDNIGHT);
    expect(items('garden_ward')).toHaveLength(0);
    expect(loadAlliance).toHaveBeenCalledTimes(1);
    act(() => toggle(false));
    expect(subscribers.size).toBe(0);
    expect(items('garden_harvest')).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('empty, unfounded and automatic income states never render phantom claims or invalid numbers', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const loadAlliance = mock(async () => ({ list: [] }));
  const render = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <SectStewardBriefPanel
        sect={snapshot}
        outposts={{ total: { stone: 13.25, herb: -10, ore: NaN } }}
        loadAlliance={loadAlliance}
      />
    </I18nextProvider>
  );
  let tree;
  act(() => {
    tree = create(render(null));
  });
  try {
    act(() =>
      tree.root
        .findByType('details')
        .props.onToggle({ currentTarget: { open: true } }),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('开宗立派后');
    expect(loadAlliance).not.toHaveBeenCalled();
    await act(async () =>
      tree.update(render({ founded: true, now: NOW, disciples: null })),
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('眼下没有未办事项');
    expect(text).toContain('每小时');
    expect(text).toContain('13.25');
    expect(text).not.toMatch(/NaN|Infinity|-10|收取下院收益|wendao\.|{{/);
  } finally {
    act(() => tree.unmount());
  }
});
