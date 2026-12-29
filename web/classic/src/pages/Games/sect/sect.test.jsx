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
import {
  createSemiMock,
  mockSectDependencies,
  SEMI_KEYS,
} from './sectTestMocks';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectArrayPanel from './SectArrayPanel';
import { UserContext } from '../../../context/User';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import {
  PILLS,
  RARES,
  RESOURCES,
  getArenaRank,
  getArenaRankText,
  getItemText,
  getPathText,
  getPillText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from './text';

const i18n = i18next.createInstance();

function ensureModuleMock(specifier, requiredKeys, factory) {
  const resolved = require.resolve(specifier);
  const flag = Symbol.for(`wendao.test.mockSuperset:${resolved}`);
  const cached = require.cache[resolved];
  if (
    !globalThis[flag] &&
    cached?.exports &&
    requiredKeys.some((key) => !(key in cached.exports))
  ) {
    delete require.cache[resolved];
  }
  mock.module(specifier, factory);
  globalThis[flag] = true;
}

let API;
let Modal;
let WendaoContext;
let WendaoPanelContext;
let WendaoConfirmContext;
let SectTextProvider;
let Sect;
let DailyPanel, dailyPending;
let Overview;
let Disciples;
let Missions;
let Alchemy;
let Garden;
let Market;
let Tournament;
let DuelBoard;
let PathPanel;
let Arena;
let ArenaRankBadge;
let ArenaSeasonTrack;

const BASE_NOW = 1700003600;

function makeSect(overrides = {}) {
  return {
    founded: true,
    now: BASE_NOW - 1800,
    cap: 5,
    power: 420,
    hall_power: 400,
    mission_slots: 2,
    recruit_at: BASE_NOW + 600,
    next_event_at: BASE_NOW + 900,
    res: { stone: 1000, herb: 500, ore: 200, rep: 30 },
    rates: { stone: 120, herb: 60, ore: 20 },
    pills: { heal: 2, qi: 1, peiyuan: 0, break: 1, marrow: 0 },
    rare: { zhuguo: 1, lingzhi: 0, lotus: 0 },
    items: {},
    buildings: [
      {
        key: 'hall',
        level: 3,
        cost: { stone: 300 },
        blocked: false,
        current: { stone_h: 60, cap: 5, missions: 2 },
        next: { stone_h: 80, cap: 6, missions: 2 },
      },
      { key: 'field', level: 2, cost: { stone: 120 }, blocked: false },
      { key: 'alchemy', level: 2, cost: { stone: 150 }, blocked: false },
      { key: 'library', level: 1, cost: { stone: 100 }, blocked: false },
    ],
    disciples: [
      {
        id: 1,
        name: [0, 0, 1],
        element: 0,
        talent: 3,
        trait: 'diligent',
        realm: 1,
        layer: 3,
        exp: 40,
        need: 100,
        rate: 20,
        power: 220,
        job: 'cultivate',
        mission: 0,
        outpost: 0,
        injured: 0,
        break_chance: 0,
        qi_ready: 0,
        generation: 1,
      },
      {
        id: 2,
        name: [1, 2, 3],
        element: 1,
        talent: 2,
        trait: 'steady',
        realm: 0,
        layer: 9,
        exp: 100,
        need: 100,
        rate: 15,
        power: 200,
        job: 'field',
        mission: 0,
        outpost: 0,
        injured: 0,
        break_chance: 65,
        qi_ready: 0,
        generation: 1,
      },
    ],
    recruits: [],
    missions: [
      {
        id: 10,
        key: 'patrol',
        team: [1],
        start: BASE_NOW - 1800,
        end: BASE_NOW - 10,
      },
    ],
    catalog: [],
    recipes: [],
    garden: {
      plots: [
        { crop: 'qingcao', planted: BASE_NOW - 1000, ripe: BASE_NOW - 5 },
        { crop: '', planted: 0, ripe: 0 },
      ],
      crops: [],
      log: [],
      bumper: 10,
      water_bumper: 5,
    },
    daily: {
      tasks: [],
      reward: { stone: 50 },
      streak: 2,
      streak_bonus: 7,
      chest: false,
      rerolls_left: 1,
    },
    stats: { best_rounds: 3, tournaments: 2, champions: 0, breakthroughs: 1 },
    log: [],
    ...overrides,
  };
}

function makeShell(overrides = {}) {
  const backHandlers = [];
  const registerBackHandler = mock((fn, priority = 0) => {
    const entry = { fn, priority };
    backHandlers.push(entry);
    return () => {
      const idx = backHandlers.indexOf(entry);
      if (idx >= 0) backHandlers.splice(idx, 1);
    };
  });
  return {
    backHandlers,
    value: {
      inPhoneShell: true,
      info: {
        balance: 50,
        symbol: '币',
        sect: {
          rule: { daily_rewards: 3, tiers: [] },
          progress: {},
          tournament: { rounds: 5, team_size: 3, pouch_pills: 3 },
          path: {
            sects: [],
            found_realm: 1,
            found_cost: 500,
            rejoin_wait: 604800,
            rank_merit: [0, 100],
            rank_realm: [0, 1],
            rank_stipend: [{ stone: 50 }],
            donate_rate: { stone: 10, herb: 10, ore: 5 },
            daily_merit: 10,
            perks: {},
          },
          shop: { enabled: true, items: [] },
        },
        world: { contract_tries: 2, trial_tries: 5 },
      },
      setInfo: mock(),
      reload: mock(),
      balance: 50,
      setBalance: mock(),
      symbol: '币',
      part: 'sect',
      focus: null,
      clearFocus: mock(),
      go: mock(),
      now: BASE_NOW,
      heroState: {
        hero: { realm: 1 },
        loaded: true,
        loading: false,
        error: '',
      },
      worldState: { loaded: true, loading: false, error: '' },
      sectState: {
        sect: makeSect(),
        standing: { identity: 'founder', realm: 1 },
        outposts: null,
        lineage: null,
        loaded: true,
        loading: false,
        error: '',
      },
      patchState: mock(),
      syncSectState: mock(() => Promise.resolve()),
      refreshAgenda: mock(),
      openSheet: mock(),
      closeSheet: mock(),
      registerBackHandler,
      combatLock: false,
      setCombatLock: mock(),
      notify: mock(),
      triggerCelebrate: mock(),
      triggerWinBanner: mock(),
      portalContainer: () => null,
      ...overrides,
    },
  };
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && 'children' in node) {
    return textOf(node.children);
  }
  return '';
}

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  ensureModuleMock('@douyinfe/semi-ui', SEMI_KEYS, createSemiMock);
  mockSectDependencies();

  const helpers = await import('../../../helpers');
  API = helpers.API;
  ({ Modal } = await import('@douyinfe/semi-ui'));

  const sectPartsPath = require.resolve('./parts');
  const sectPartsFlag = Symbol.for(`wendao.test.mockSuperset:${sectPartsPath}`);
  const cachedSectParts = require.cache[sectPartsPath];
  if (
    !globalThis[sectPartsFlag] &&
    cachedSectParts?.exports &&
    !('SectTextProvider' in cachedSectParts.exports)
  ) {
    delete require.cache[sectPartsPath];
    const realSectParts = await import('./parts?real');
    mock.module('./parts', () => realSectParts);
    globalThis[sectPartsFlag] = true;
  }
  ({ SectTextProvider } = await import('./parts'));
  ({ WendaoContext, WendaoPanelContext } = await import('../wendao/store'));
  ({ WendaoConfirmContext } = await import('../wendao/confirm'));
  ({ default: Sect } = await import('./index'));
  ({ default: DailyPanel, dailyPending } = await import('./DailyPanel'));
  ({ default: Overview } = await import('./Overview'));
  ({ default: Disciples } = await import('./Disciples'));
  ({ default: Missions } = await import('./Missions'));
  await import('./ExpeditionPanel');
  await import('./ManualPanel');
  ({ default: Alchemy } = await import('./Alchemy'));
  ({ default: Garden } = await import('./Garden'));
  ({ default: Market } = await import('./Market'));
  ({ default: Tournament, DuelBoard } = await import('./Tournament'));
  ({ default: PathPanel } = await import('./PathPanel'));
  ({
    default: Arena,
    ArenaRankBadge,
    ArenaSeasonTrack,
  } = await import('./Arena'));
});

afterAll(() => {
  const sectPartsPath = require.resolve('./parts');
  const sectPartsFlag = Symbol.for(`wendao.test.mockSuperset:${sectPartsPath}`);
  if (!globalThis[sectPartsFlag]) {
    delete require.cache[sectPartsPath];
  }
});

let getSpy;
let postSpy;
let modalConfirmSpy;
let prevDocument;
let marketView;

beforeEach(() => {
  prevDocument = globalThis.document;
  globalThis.document = {
    hidden: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  marketView = {
    self: 1,
    now: BASE_NOW,
    page: 0,
    more: false,
    names: {},
    offers: [],
    listings: [],
    mine: [],
    trades: [],
    rules: {
      min_hall: 2,
      ttl: 259200,
      tax_pct: 5,
      max_listings: 6,
      max_price: 10_000_000,
      goods: [
        { key: 'herb', min: 10, max: 100000 },
        { key: 'ore', min: 10, max: 100000 },
      ],
    },
  };
  getSpy = spyOn(API, 'get').mockImplementation((url) => {
    if (url.includes('/sect/garden/neighbors')) {
      return Promise.resolve({
        data: {
          success: true,
          data: {
            neighbors: [
              { user_id: 42, name: '青云道友', hall: 3, water: 1, pick: 0 },
            ],
            water_left: 10,
            pick_left: 5,
          },
        },
      });
    }
    if (url.includes('/sect/garden/visit')) {
      return Promise.resolve({
        data: {
          success: true,
          data: {
            user_id: 42,
            name: '青云道友',
            plots: [
              {
                crop: 'qingcao',
                planted: BASE_NOW - 100,
                ripe: BASE_NOW + 500,
                can_water: true,
                can_pick: false,
              },
            ],
          },
        },
      });
    }
    if (url.includes('/sect/market')) {
      return Promise.resolve({
        data: { success: true, data: { ...marketView } },
      });
    }
    return Promise.resolve({ data: { success: true, data: {} } });
  });
  postSpy = spyOn(API, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        sect: makeSect({ res: { stone: 700, herb: 500, ore: 200, rep: 30 } }),
        events: [],
      },
    },
  });
  modalConfirmSpy = spyOn(Modal, 'confirm');
});

afterEach(() => {
  getSpy?.mockRestore();
  postSpy?.mockRestore();
  modalConfirmSpy?.mockRestore();
  globalThis.document = prevDocument;
});

function wrap(
  node,
  shellValue,
  { confirmMock = mock(), isActive = true } = {},
) {
  return (
    <I18nextProvider i18n={i18n}>
      <WendaoConfirmContext.Provider value={confirmMock}>
        <WendaoContext.Provider value={shellValue}>
          <WendaoPanelContext.Provider value={{ panelKey: 'sect', isActive }}>
            <SectTextProvider>{node}</SectTextProvider>
          </WendaoPanelContext.Provider>
        </WendaoContext.Provider>
      </WendaoConfirmContext.Provider>
    </I18nextProvider>
  );
}

describe('每日宝箱连签倒计时', () => {
  const resources = { 'zh-CN': zhCN, en, fr };
  for (const [lng, streak, chest, expected] of [
    ['zh-CN', 0, false, '再开 7 天宝箱得洗髓丹'],
    ['zh-CN', 6, true, '再开 1 天宝箱得洗髓丹'],
    ['zh-CN', 6, false, '今天开宝箱另得一颗洗髓丹'],
    ['zh-CN', 7, true, '再开 7 天宝箱得洗髓丹'],
    ['zh-CN', 8, true, '再开 6 天宝箱得洗髓丹'],
    ['zh-CN', 13, true, '再开 1 天宝箱得洗髓丹'],
    ['zh-CN', 13, false, '今天开宝箱另得一颗洗髓丹'],
    ['zh-CN', 14, true, '再开 7 天宝箱得洗髓丹'],
    ['en', 6, true, 'Open the chest 1 more day for a Marrow Cleansing Pill'],
    ['en', 5, true, 'Open the chest 2 more days for a Marrow Cleansing Pill'],
    ['en', 6, false, "Open today's chest for a bonus Marrow Cleansing Pill"],
    [
      'fr',
      6,
      true,
      'Ouvrez le coffre encore 1 jour pour une Pilule de purification de la moelle',
    ],
    [
      'fr',
      5,
      true,
      'Ouvrez le coffre encore 2 jours pour une Pilule de purification de la moelle',
    ],
    [
      'fr',
      6,
      false,
      "Ouvrez le coffre aujourd'hui pour une Pilule de purification de la moelle en prime",
    ],
  ]) {
    test(`${lng} 连签 ${streak} 天，今天${chest ? '已开' : '未开'}`, async () => {
      const locale = i18next.createInstance();
      await locale.init({ lng, resources, fallbackLng: false });
      const daily = {
        tasks: [{ key: 'harvest', have: 1, need: 1, claimed: true }],
        streak_bonus: 7,
        streak,
        chest,
      };
      const tree = create(
        <I18nextProvider i18n={locale}>
          <DailyPanel sect={{ daily }} now={BASE_NOW} />
        </I18nextProvider>,
      );
      const head = tree.root.findByProps({ className: 'sc-daily-head' });
      expect(textOf(head.findByType('h4').children.at(-1))).toBe(expected);
      tree.unmount();
    });
  }

  test('功德碑在 UTC 零点撤下旧回执，空闲后只刷新一次，领俸带新日期和收据', async () => {
    const { value } = makeShell();
    const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
    const preview = { stone: 20, herb: 10 };
    const card = { className: 'sc-merit' };
    const render = (now, day, loading = false) =>
      wrap(<Sect />, {
        ...value,
        now,
        sectState: {
          ...value.sectState,
          loading,
          sect: makeSect({
            now,
            merit_stele: {
              day,
              score: 60,
              tier: 0,
              thresholds: [0, 100, 300, 600, 1000],
              breakdown: {
                buildings: 30,
                disciples: 20,
                grades: 10,
                harvests: 0,
                manuals: 0,
              },
              preview,
              claimed: day === '2026-12-25',
              gain: day === '2026-12-25' ? preview : undefined,
            },
          }),
        },
      });
    let tree;
    await act(async () => {
      tree = create(render(midnight - 1, '2026-12-25'));
    });
    const button = () => tree.root.findByProps(card).findByType('button');
    expect(button().props.disabled).toBe(true);
    await act(async () => tree.update(render(midnight, '2026-12-25', true)));
    expect(tree.root.findAllByProps(card)).toHaveLength(0);
    expect(value.syncSectState).not.toHaveBeenCalled();
    await act(async () => tree.update(render(midnight + 1, '2026-12-25')));
    await act(async () => tree.update(render(midnight + 2, '2026-12-25')));
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    expect(postSpy).not.toHaveBeenCalled();
    await act(async () => tree.update(render(midnight + 3, '2026-12-26')));
    expect(button().props.disabled).toBe(false);
    postSpy.mockResolvedValueOnce({
      data: { success: false, message: '日期已变更' },
    });
    await act(async () => button().props.onClick());
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/sect/action');
    expect(body).toEqual({
      action: 'merit_stipend',
      expected_day: '2026-12-26',
      request_id: expect.any(String),
    });
    expect(body.request_id.trim()).not.toBe('');
    expect(value.syncSectState).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
  });

  test('周考核第零档走通用收据，UTC 周一与日常合并刷新并撤下旧按钮', async () => {
    const { value } = makeShell({ syncTravelHero: mock() });
    const monday = Date.parse('2026-12-28T00:00:00Z') / 1000;
    const exam = {
      week: '2026-W52',
      reset_at: monday,
      score: 30,
      sources: ['garden', 'study', 'patrol', 'alchemy', 'affairs'].map(
        (key, i) => ({ key, each: 5, points: i ? 5 : 10, max_points: 20 }),
      ),
      tiers: [30, 60, 100].map((threshold, tier) => ({
        tier,
        threshold,
        claimed: false,
        claimable: tier === 0,
        reward: { stone: 120, herb: 60, rep: 5 },
      })),
      perfect_weeks: 0,
      milestones: [3, 8, 16],
    };
    const render = (now, snapshot = exam) =>
      wrap(<Sect />, {
        ...value,
        now,
        sectState: {
          ...value.sectState,
          sect: makeSect({
            now,
            weekly_exam: snapshot,
            merit_stele: { day: '2026-12-27' },
          }),
        },
      });
    const reset = mock(() => monday);
    const snapshot = Object.defineProperty({ ...exam }, 'reset_at', {
      get: reset,
    });
    let tree;
    await act(async () => {
      tree = create(render(monday - 2, snapshot));
    });
    const card = { className: 'sc-exam' };
    // 全局秒表与无关宗门数据变化时复用整张碑，不能随每秒刷新重建按钮。
    const original = tree.root.findByProps(card).props;
    await act(async () => tree.update(render(monday - 1, snapshot)));
    expect(tree.root.findByProps(card).props).toBe(original);
    expect(reset).toHaveBeenCalledTimes(1);
    const button = tree.root.findByProps(card).findAllByType('button')[0];
    postSpy.mockResolvedValueOnce({
      data: { success: true, data: { events: [] } },
    });
    await act(async () => button.props.onClick());
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/sect/action');
    expect(body).toEqual({
      action: 'weekly_exam_claim',
      tier: 0,
      expected_week: '2026-W52',
      request_id: expect.any(String),
    });
    expect(body.request_id.trim()).not.toBe('');
    expect(value.syncTravelHero).not.toHaveBeenCalled();
    const updated = {
      ...exam,
      score: 60,
      sources: exam.sources.map((source, i) => ({
        ...source,
        points: i < 2 ? 15 : 10,
      })),
      tiers: exam.tiers.map((tier) => ({
        ...tier,
        claimed: tier.tier === 0,
        claimable: tier.tier === 1,
      })),
    };
    await act(async () => tree.update(render(monday - 1, updated)));
    const buttons = tree.root.findByProps(card).findAllByType('button');
    expect(buttons.map((b) => b.props.disabled)).toEqual([true, false, true]);
    postSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          events: [],
          replayed: true,
          weekly_exam_receipt: {
            week: exam.week,
            tier: 1,
            gain: { essence: 5 },
          },
        },
      },
    });
    await act(async () => buttons[1].props.onClick());
    expect(value.syncTravelHero).toHaveBeenCalledTimes(1);
    const advisor = tree.root.findByProps({
      'data-testid': 'sect-weekly-exam-advisor-panel',
    });
    const summary = advisor.findByType('summary');
    act(() => advisor.props.onToggle({ currentTarget: { open: true } }));
    expect(summary.props['aria-expanded']).toBe(true);
    await act(async () => tree.update(render(monday, updated)));
    expect(tree.root.findAllByProps(card)).toHaveLength(0);
    expect(
      tree.root.findByProps({
        'data-testid': 'sect-weekly-exam-advisor-toggle',
      }),
    ).toBe(summary);
    expect(summary.props['aria-expanded']).toBe(false);
    expect(advisor.findAllByType('dl')).toHaveLength(0);
    await act(async () => tree.update(render(monday + 1, updated)));
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    const nextExam = {
      ...exam,
      week: '2026-W53',
      reset_at: monday + 7 * 86400,
    };
    await act(async () => tree.update(render(monday + 2, nextExam)));
    expect(tree.root.findByProps(card).findByType('summary')).toBe(summary);
    expect(advisor.props.open).toBe(false);
    // A coherent future week is still not evidence for this week's claims.
    const future = {
      ...exam,
      week: '2027-W01',
      reset_at: monday + 14 * 86400,
    };
    await act(async () => tree.update(render(monday + 3, future)));
    expect(tree.root.findAllByProps(card)).toHaveLength(0);
    expect(advisor.props.open).toBe(false);
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  test('总览巡山跳过出战弟子，零号山路带收据提交，换日撤下旧令和结算提示', async () => {
    const { value } = makeShell();
    const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
    const patrol = {
      day: '2026-12-25',
      bonus_pct: 30,
      bounties: [
        { sector: 0, element: 0, reward: { stone: 42, herb: 16, ore: 8 } },
        { sector: 1, element: 4, reward: { stone: 18, herb: 48, ore: 10 } },
        { sector: 2, element: 2, reward: { stone: 24, herb: 14, ore: 34 } },
      ],
    };
    const render = (now) =>
      wrap(<Sect />, {
        ...value,
        now,
        sectState: {
          ...value.sectState,
          outposts: { busy: [1] },
          sect: makeSect({ now, patrol_bounty: patrol }),
        },
      });
    let tree;
    await act(async () => {
      tree = create(render(midnight - 1));
    });
    postSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: { events: [{ k: 'patrol_bounty', n: 1, who: [1, 2, 3] }] },
      },
    });
    const claim = tree.root.findByProps({
      'data-testid': 'patrol-bounty-claim',
    });
    await act(async () => claim.props.onClick());
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/sect/action');
    expect(body).toEqual({
      action: 'patrol_bounty',
      sector: 0,
      disciple: 2,
      expected_day: patrol.day,
      request_id: expect.any(String),
    });
    expect(body.request_id.trim()).not.toBe('');
    const notice = { className: 'sc-notice' };
    expect(tree.root.findAllByProps(notice)).toHaveLength(1);
    await act(async () => tree.update(render(midnight)));
    expect(tree.root.findAllByProps(notice)).toHaveLength(0);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'patrol-bounty-card' }),
    ).toHaveLength(0);
    await act(async () => tree.update(render(midnight + 1)));
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  test('宗门换日、功课完成、论剑和丹药容量变化只各校准一次过期的活跃快照', () => {
    const day = '2026-12-25';
    const syncTravelHero = mock();
    const { value } = makeShell({ syncTravelHero });
    const daily = {
      day,
      tasks: [
        { key: 'build', need: 1, have: 1 },
        { key: 'craft', need: 2, have: 0 },
        { key: 'abyss', need: 1, have: 1 },
      ],
      reward: {},
    };
    const snapshot = {
      day,
      points: 100,
      max_points: 100,
      sources: [
        { key: 'daily', each: 15, points: 0, max_points: 30 },
        { key: 'arena', each: 15, points: 0, max_points: 15 },
      ],
      tiers: [{ tier: 2, threshold: 100, claimed: false, claimable: true }],
    };
    const render = (activity, seconds, isActive = true, qi = 99) =>
      wrap(
        <DailyPanel
          sect={{
            daily: { ...daily },
            arena: { day, day_runs: 1 },
            pills: { qi },
          }}
          now={BASE_NOW + seconds}
          busy={false}
          act={mock()}
        />,
        { ...value, heroState: { hero: { activity_chests: { ...activity } } } },
        { isActive },
      );
    const yesterday = { ...snapshot, day: '2026-12-24' };
    let tree;
    act(() => {
      tree = create(render(yesterday, 0, false));
    });
    expect(syncTravelHero).not.toHaveBeenCalled();
    const dailyDone = {
      ...snapshot,
      sources: [{ ...snapshot.sources[0], points: 15 }, snapshot.sources[1]],
    };
    const arenaDone = {
      ...dailyDone,
      sources: [dailyDone.sources[0], { ...snapshot.sources[1], points: 15 }],
    };
    for (const [index, activity] of [
      yesterday,
      snapshot,
      dailyDone,
      arenaDone,
    ].entries()) {
      act(() => tree.update(render(activity, 2 * index + 1)));
      act(() => tree.update(render(activity, 2 * index + 2)));
      expect(syncTravelHero).toHaveBeenCalledTimes(index + 1);
      const nodes = tree.root.findAllByProps({
        className: 'jn-activity-node is-locked',
      });
      if (index === 0) {
        expect(tree.root.findAllByProps({ role: 'progressbar' })).toHaveLength(
          0,
        );
      } else {
        // A full pill stack already blocks the last chest while the refresh is in flight.
        expect(nodes[0].props.disabled).toBe(true);
      }
    }
    const current = {
      ...arenaDone,
      tiers: [{ ...arenaDone.tiers[0], claimable: false, pill_full: true }],
    };
    act(() => tree.update(render(current, 9)));
    expect(syncTravelHero).toHaveBeenCalledTimes(4);
    // 腾出空间只触发校准，等服务端重新确认可领后才放行。
    act(() => tree.update(render(current, 10, true, 98)));
    act(() => tree.update(render(current, 11, true, 98)));
    expect(syncTravelHero).toHaveBeenCalledTimes(5);
    expect(
      tree.root.findByProps({ className: 'jn-activity-node is-locked' }).props
        .disabled,
    ).toBe(true);
    act(() => tree.update(render(arenaDone, 12, true, 98)));
    expect(syncTravelHero).toHaveBeenCalledTimes(5);
    expect(
      tree.root.findByProps({ className: 'jn-activity-node is-claim' }).props
        .disabled,
    ).toBe(false);
    act(() => tree.unmount());
  });

  test('活跃礼盒通过主角接口带收据领取，回写主角与宗门资源', async () => {
    const { value } = makeShell();
    const day = '2026-12-24';
    const tier = {
      tier: 0,
      threshold: 30,
      claimed: false,
      claimable: true,
      reward: { stone: 100, herb: 50 },
    };
    const activity = {
      day,
      points: 30,
      max_points: 100,
      tiers: [tier],
      sources: [],
    };
    value.sectState.sect.daily.day = day;
    value.heroState.hero.activity_chests = activity;
    const result = {
      hero: {
        realm: 1,
        activity_chests: {
          ...activity,
          tiers: [{ ...tier, claimed: true, claimable: false }],
        },
      },
      res: { stone: 1100, herb: 550, ore: 200, rep: 30 },
      events: [
        { k: 'hero_activity_chest', n: 30 },
        { k: 'res', s: 'stone', n: 100 },
        { k: 'res', s: 'herb', n: 50 },
      ],
    };
    postSpy.mockResolvedValueOnce({ data: { success: true, data: result } });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    const chest = tree.root
      .findByType(DailyPanel)
      .findAllByType('button')
      .find((node) => node.props['aria-label']?.startsWith('30 · '));
    await act(async () => {
      await chest.props.onClick();
    });
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/hero/action');
    expect(body).toEqual({
      action: 'claim_activity_chest',
      tier: 0,
      expected_day: day,
      request_id: expect.any(String),
    });
    expect(body.request_id).not.toBe('');
    expect(value.patchState).toHaveBeenCalledWith(result);
    act(() => tree.unmount());
  });

  test('漏项顾问独立展开，采用当前游历进度，换日时与旧功课一起撤下', async () => {
    const locale = i18next.createInstance();
    await locale.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
    const reset = BASE_NOW + 3600;
    const daily = {
      day: '2023-11-14',
      reset_at: reset,
      tasks: [{ key: 'travel', need: 1, have: 0, claimed: false }],
      chest: false,
      streak: 4,
    };
    const action = mock();
    const page = (time) => (
      <I18nextProvider i18n={locale}>
        <DailyPanel
          sect={{ daily, now: BASE_NOW }}
          now={time}
          travel={{ started: BASE_NOW - 60 }}
          act={action}
        />
      </I18nextProvider>
    );
    let tree;
    act(() => {
      tree = create(page(BASE_NOW));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-daily-gap-advisor-toggle',
    });
    act(() => tree.update(page(reset - 61)));
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'sect-daily-gap-advisor-report',
    });
    expect(textOf(report)).toContain('还要等约 1 秒，之后剩 1 分 0 秒');
    const rewardsToggle = tree.root.findByProps({
      'data-testid': 'sect-daily-advisor-toggle',
    });
    expect(rewardsToggle.props['aria-expanded']).toBe(false);
    const { default: Advisor } = await import('./SectDailyGapAdvisorPanel');
    const render = spyOn(Advisor, 'type');
    try {
      act(() => tree.update(page(reset - 60)));
      expect(render).not.toHaveBeenCalled();
      expect(textOf(report)).toContain('还要等约 1 秒');
    } finally {
      render.mockRestore();
    }
    act(() => tree.update(page(reset)));
    expect(tree.toJSON()).toBeNull();
    expect(action).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  test('漏项顾问以游历信封为准，不能把已结束的旧行程或不可选的奇遇当成就绪', async () => {
    const locale = i18next.createInstance();
    await locale.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
    const reset = BASE_NOW + 1800;
    const readTrip = mock(() => ({ started: BASE_NOW - 7200 }));
    const hero = Object.defineProperty({}, 'travel', { get: readTrip });
    const readStone = mock(() => 100);
    const readTasks = mock(() => [
      { key: 'travel', need: 1, have: 0, claimed: false },
      { key: 'event', need: 1, have: 0, claimed: false },
    ]);
    const daily = {
      day: '2023-11-14',
      reset_at: reset,
      streak: 1,
      chest: false,
      reward: Object.defineProperty({}, 'stone', { get: readStone }),
      get tasks() {
        return readTasks();
      },
    };
    const page = (travel, choices) => (
      <I18nextProvider i18n={locale}>
        <WendaoContext.Provider
          value={{ heroState: { hero }, worldState: { travel } }}
        >
          <SectTextProvider>
            <DailyPanel
              sect={{
                daily,
                now: BASE_NOW,
                event: { key: 'caravan', at: BASE_NOW, choices },
              }}
              now={BASE_NOW}
            />
          </SectTextProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    let tree;
    act(() => {
      tree = create(page({ now: BASE_NOW, rates: [] }, [false, false]));
    });
    try {
      const toggle = tree.root.findByProps({
        'data-testid': 'sect-daily-gap-advisor-toggle',
      });
      act(() => toggle.props.onClick());
      const report = () =>
        textOf(
          tree.root.findByProps({
            'data-testid': 'sect-daily-gap-advisor-report',
          }),
        );
      expect(report()).toContain('来不及在换日前游历满一小时并归来');
      expect(report()).toContain('暂时无法确认');
      expect(report()).not.toContain('等待已结束');
      expect(readTrip).not.toHaveBeenCalled();
      act(() => tree.update(page(null, [false, true])));
      expect(report().match(/等待已结束/g)).toHaveLength(2);
      expect(readTasks).toHaveBeenCalledTimes(1);
      expect(readStone).toHaveBeenCalledTimes(1);
      expect(readTrip).toHaveBeenCalledTimes(1);
      act(() => tree.update(page({ now: reset, rates: [] }, [false, true])));
      expect(tree.toJSON()).toBeNull();
    } finally {
      act(() => tree.unmount());
    }
  });

  test('领取状态缺失、继承、冲突或读取失败时，功课和开箱入口保持关闭', () => {
    const task = { key: 'harvest', need: 1, have: 1 };
    const broken = mock(() => {
      throw Error('claimed');
    });
    for (const daily of [
      { tasks: [task], chest: false },
      {
        tasks: [Object.assign(Object.create({ claimed: false }), task)],
        chest: false,
      },
      {
        tasks: [Object.defineProperty({ ...task }, 'claimed', { get: broken })],
        chest: false,
      },
      { tasks: [{ ...task, claimed: false }], chest: true },
      { tasks: [{ ...task, claimed: true }] },
    ]) {
      const tree = create(
        wrap(<DailyPanel sect={{ daily }} now={BASE_NOW} />, {}),
      );
      expect(tree.root.findAllByType('button')).toHaveLength(0);
      tree.unmount();
    }
    expect(broken).toHaveBeenCalledTimes(1);
  });

  test('缺少开箱状态不能在宗门页签显示待领奖励', () => {
    const tasks = [{ key: 'water', need: 1, have: 1, claimed: false }];
    expect(dailyPending({ tasks, chest: false })).toBe(true);
    expect(dailyPending({ tasks })).toBe(false);
    expect(
      dailyPending(Object.assign(Object.create({ chest: false }), { tasks })),
    ).toBe(false);
  });

  test('没有功课或任务为空时不展示面板', () => {
    for (const daily of [undefined, { tasks: [] }]) {
      const tree = create(wrap(<DailyPanel sect={{ daily }} />, {}));
      expect(tree.toJSON()).toBeNull();
      tree.unmount();
    }
  });

  for (const { name, founded, chest, inFlight, error, before, after } of [
    {
      name: '已开宗漏开宝箱，刷新失败后等到新功课才显示重置的天数',
      founded: true,
      chest: false,
      inFlight: false,
      error: '加载失败',
      before: '今天开宝箱另得一颗洗髓丹',
      after: '再开 7 天宝箱得洗髓丹',
    },
    {
      name: '散修昨天已开宝箱，等在途同步返回旧功课后刷新续签提示',
      founded: false,
      chest: true,
      inFlight: true,
      error: '',
      before: '再开 1 天宝箱得洗髓丹',
      after: '今天开宝箱另得一颗洗髓丹',
    },
  ]) {
    test(name, async () => {
      const { value } = makeShell();
      const resetAt = BASE_NOW + 1;
      const daily = {
        ...value.sectState.sect.daily,
        tasks: [{ key: 'harvest', have: 1, need: 1, claimed: true }],
        streak: 6,
        chest,
        reset_at: resetAt,
      };
      const render = (now, snapshot = daily, status = {}) =>
        wrap(<Sect />, {
          ...value,
          now,
          sectState: {
            ...value.sectState,
            standing: founded
              ? value.sectState.standing
              : { identity: 'loose', realm: 1, path: {} },
            sect: { ...value.sectState.sect, founded, daily: snapshot },
            ...status,
          },
        });
      let tree;
      const head = { className: 'sc-daily-head' };
      await act(async () => {
        tree = create(render(resetAt - 1));
      });
      expect(textOf(tree.root.findByProps(head))).toContain(before);
      expect(value.syncSectState).not.toHaveBeenCalled();

      if (inFlight) {
        await act(async () =>
          tree.update(render(resetAt, daily, { loading: true })),
        );
        expect(tree.root.findAllByProps(head)).toHaveLength(0);
        expect(value.syncSectState).not.toHaveBeenCalled();
      }
      await act(async () => tree.update(render(resetAt)));
      expect(tree.root.findAllByProps({ className: 'sc-daily' })).toHaveLength(
        0,
      );
      expect(value.syncSectState).toHaveBeenCalledTimes(1);
      for (const now of [resetAt + 1, resetAt + 2]) {
        await act(async () =>
          tree.update(render(now, { ...daily }, { error })),
        );
        expect(tree.root.findAllByProps(head)).toHaveLength(0);
      }
      expect(value.syncSectState).toHaveBeenCalledTimes(1);

      const fresh = {
        ...daily,
        streak: chest ? 6 : 0,
        chest: false,
        reset_at: resetAt + 86400,
      };
      await act(async () => tree.update(render(resetAt + 3, fresh)));
      expect(textOf(tree.root.findByProps(head))).toContain(after);
      await act(async () => tree.unmount());
    });
  }
});

describe('PathPanel 藏经阁兑换', () => {
  const inventory = (weapons = [], skills = []) => ({
    data: { success: true, data: { book: { arms: { weapons, skills } } } },
  });

  async function mountDisciple(readBook) {
    const { value } = makeShell();
    value.sectState.sect = makeSect({ founded: false });
    value.sectState.standing = {
      identity: 'disciple',
      realm: 1,
      path: { sect: 'tianjian', rank: 0, merit: 1000 },
    };
    value.info.sect.path.sects = [
      {
        id: 'tianjian',
        goods: [
          { id: 'pill_heal', rank: 0, merit: 10 },
          { id: 'arm_flying_sword', rank: 0, merit: 180 },
          { id: 'skill_blades', rank: 0, merit: 480 },
        ],
      },
    ];
    // 与共享 GET 一样，普通读取复用同地址的在途请求。
    let pending;
    getSpy.mockImplementation((url, config) => {
      if (url !== '/api/game/wendao/duel/state') {
        return Promise.resolve({ data: { success: true, data: {} } });
      }
      if (config.disableDuplicate) return readBook();
      pending ??= readBook().finally(() => {
        pending = null;
      });
      return pending;
    });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    const goodsButton = (name) =>
      tree.root
        .findAllByProps({ className: 'sc-listing sc-goods-item' })
        .find((item) => textOf(item.findByType('strong')) === name)
        .findByType('button');
    return { tree, goodsButton, patchState: value.patchState };
  }

  test('购买前的在途请求最后返回也不能覆盖已有，贡献只扣一次', async () => {
    const old = Promise.withResolvers();
    const fresh = Promise.withResolvers();
    const readBook = mock()
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(fresh.promise);
    const { tree, goodsButton, patchState } = await mountDisciple(readBook);
    const standing = {
      identity: 'disciple',
      path: { sect: 'tianjian', merit: 820 },
    };
    postSpy.mockResolvedValue({ data: { success: true, data: { standing } } });
    await act(async () => {
      goodsButton('飞剑').props.onClick();
    });
    expect(readBook).toHaveBeenCalledTimes(2);
    expect(goodsButton('飞剑').props.disabled).toBe(true);
    await act(async () => fresh.resolve(inventory(['flying_sword'])));
    expect(textOf(goodsButton('飞剑'))).toBe('已有');
    await act(async () => old.resolve(inventory()));
    expect(textOf(goodsButton('飞剑'))).toBe('已有');
    expect(goodsButton('飞剑').props.disabled).toBe(true);
    expect(postSpy.mock.calls.map(([, body]) => body.goods)).toEqual([
      'arm_flying_sword',
    ]);
    const merits = patchState.mock.calls
      .filter(([patch]) => patch.standing)
      .map(([patch]) => patch.standing.path.merit);
    expect(merits).toEqual([820]);
    await act(async () => tree.unmount());
  });

  test('刷新失败仅禁用藏经阁，重试读取法术库存且不重复兑换', async () => {
    const readBook = mock()
      .mockResolvedValueOnce(inventory())
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockResolvedValueOnce(inventory([], ['blades']));
    const { tree, goodsButton } = await mountDisciple(readBook);
    await act(async () => goodsButton('剑阵').props.onClick());
    expect(goodsButton('剑阵').props.disabled).toBe(true);
    expect(goodsButton('飞剑').props.disabled).toBe(true);
    expect(goodsButton('回春丹').props.disabled).toBe(false);
    const retry = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '重试');
    await act(async () => retry.props.onClick());
    expect(textOf(goodsButton('剑阵'))).toBe('已有');
    expect(goodsButton('飞剑').props.disabled).toBe(false);
    expect(postSpy).toHaveBeenCalledTimes(1);
    await act(async () => tree.unmount());
  });

  test('藏经阁兑换被拒和普通丹药兑换成功都无需重新读取装备', async () => {
    const readBook = mock().mockResolvedValue(inventory());
    const { tree, goodsButton } = await mountDisciple(readBook);
    postSpy.mockResolvedValueOnce({
      data: { success: false, message: '贡献不足' },
    });
    await act(async () => goodsButton('飞剑').props.onClick());
    expect(goodsButton('飞剑').props.disabled).toBe(false);
    await act(async () => goodsButton('回春丹').props.onClick());
    expect(postSpy).toHaveBeenCalledTimes(2);
    expect(readBook).toHaveBeenCalledTimes(1);
    await act(async () => tree.unmount());
  });
});

describe('宗门战力与概率预览', () => {
  test('大比报名兼容缺展示字段的弟子，顾问不改勾选，离队弟子不占名额', () => {
    const { value } = makeShell();
    const onStart = mock();
    const disciples = [
      { id: 11, injured: 0 },
      { id: 12, injured: 0, name: [0, 0, -1] },
      { id: 13, injured: 0, element: 1 },
      { id: 14, injured: 0 },
    ];
    const page = (list) =>
      wrap(
        <Tournament
          sect={{ disciples: list }}
          now={BASE_NOW}
          turnstile={{ ready: true }}
          onStart={onStart}
        />,
        value,
      );
    let tree;
    try {
      act(() => {
        tree = create(page(disciples));
      });
      const start = () =>
        tree.root.findAllByType('button').find((b) => textOf(b) === '报名大比');
      const checks = () => tree.root.findAllByProps({ type: 'checkbox' });
      expect(start().props.disabled).toBe(false);
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'tournament-advisor-toggle' })
          .props.onClick(),
      );
      expect(checks().map((b) => b.props.checked)).toEqual([
        true,
        true,
        true,
        false,
      ]);
      act(() => checks()[3].props.onChange({ target: { checked: true } }));
      start().props.onClick();
      expect(onStart).toHaveBeenLastCalledWith([11, 12, 13]);
      act(() =>
        tree.update(
          page([{ ...disciples[0], mission: -1 }, ...disciples.slice(1)]),
        ),
      );
      act(() => checks()[2].props.onChange({ target: { checked: true } }));
      start().props.onClick();
      expect(onStart).toHaveBeenLastCalledWith([12, 13, 14]);
      act(() => tree.update(page(undefined)));
      expect(start().props.disabled).toBe(true);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('大比精简快照仍按原下标换人、出五招，坏档保留重试与返回', () => {
    const { value } = makeShell();
    const onMove = mock();
    const onRetry = mock();
    const onBack = mock();
    const page = (tournament, status = 'playing') =>
      wrap(
        <Tournament
          round={{ status, tournament }}
          onMove={onMove}
          onRetry={onRetry}
          onBack={onBack}
          error='503'
        />,
        value,
      );
    const fighters = [null, { hp: 0 }, { id: 18, hp: 10, max_hp: 15, qi: 2 }];
    const duel = {
      phase: 'duel',
      fighters,
      current: 2,
      pills: 1,
      opponent: {
        name: [0, {}, 0],
        element: -1,
        sect: '__proto__',
        power: Infinity,
      },
      intent: 'constructor',
      last: { mine: 'strike', theirs: 'guard', dealt: 26 },
    };
    let tree;
    try {
      act(() => {
        tree = create(page({ phase: 'pick', fighters }));
      });
      const picks = tree.root.findAllByProps({ className: 'sc-pick-fighter' });
      expect(picks.map((b) => b.props.disabled)).toEqual([true, false]);
      picks[1].props.onClick();
      expect(onMove).toHaveBeenCalledWith('pick', 2);
      act(() => tree.update(page(duel)));
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'tournament-advisor-toggle' })
          .props.onClick(),
      );
      const moves = () =>
        tree.root
          .findByProps({ className: 'sc-moves' })
          .findAllByType('button');
      expect(moves()).toHaveLength(5);
      for (const button of moves()) {
        expect(button.props.disabled).toBe(false);
        button.props.onClick();
      }
      expect(onMove.mock.calls.slice(1)).toEqual([
        ['strike'],
        ['spell'],
        ['guard'],
        ['meditate'],
        ['pill'],
      ]);
      expect(textOf(tree.toJSON())).toContain('造成 26 伤害');
      expect(textOf(tree.toJSON())).not.toMatch(
        /NaN|undefined|Infinity|object Object|{{/,
      );
      act(() =>
        tree.update(
          page({
            ...duel,
            fighters: [null, null, { hp: 15, max_hp: 15, qi: 1 }],
          }),
        ),
      );
      expect(moves().map((b) => b.props.disabled)).toEqual([
        false,
        true,
        false,
        false,
        true,
      ]);
      act(() => tree.update(page(undefined)));
      tree.root
        .findAllByType('button')
        .find((b) => textOf(b) === '重试')
        .props.onClick();
      expect(onRetry).toHaveBeenCalledTimes(1);
      act(() => tree.update(page(undefined, 'finished')));
      tree.root
        .findAllByType('button')
        .find((b) => textOf(b) === '回到宗门')
        .props.onClick();
      expect(onBack).toHaveBeenCalledTimes(1);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('大比结算兼容缺擂台的历史结果，保留实收和返丹，异常明细不阻断退出', () => {
    const { value } = makeShell();
    const page = (result) =>
      wrap(
        <Tournament
          info={{ symbol: '币' }}
          round={{ status: 'finished', result }}
        />,
        value,
      );
    const result = {
      score: 2,
      reward: 1.5,
      rule: { tiers: [{ score: 2, coins: 1.5 }] },
      detail: { wins: 2, abandoned: true, stone: 80, rep: 16, pills: 1 },
    };
    let tree;
    try {
      act(() => {
        tree = create(page(result));
      });
      expect(textOf(tree.toJSON())).toContain('已认输，连胜 2 场');
      expect(textOf(tree.toJSON())).toContain('获得 1.5 币');
      expect(textOf(tree.toJSON())).toContain('1 颗回春丹已放回丹房');
      act(() =>
        tree.update(
          page({
            score: NaN,
            reward: Infinity,
            rule: { tiers: [null] },
            detail: { wins: -1, stone: Infinity, rep: -1, pills: 0.5 },
          }),
        ),
      );
      expect(textOf(tree.toJSON())).toContain('回到宗门');
      expect(textOf(tree.toJSON())).not.toMatch(/NaN|Infinity|0\.5|连胜 -1/);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('大比、论剑攻守按加成后战力选人，缺少战斗战力时回退基础战力', async () => {
    const { value } = makeShell();
    const sect = makeSect();
    const [first, second] = sect.disciples;
    sect.disciples = [
      { ...first, power: 90 },
      { ...second, power: 80, combat_power: 96 },
      { ...first, id: 3, power: 85, combat_power: 102, outpost: 1 },
    ];
    const onStart = mock();
    getSpy.mockResolvedValueOnce({
      data: { success: true, data: { opponents: [], top: [], battles: [] } },
    });
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <>
            <Tournament
              info={{ tournament: { team_size: 1 } }}
              sect={sect}
              now={BASE_NOW}
              turnstile={{ ready: true }}
              onStart={onStart}
            />
            <Arena sect={sect} now={BASE_NOW} />
          </>,
          value,
        ),
      );
    });
    const pickers = tree.root.findAllByProps({ className: 'sc-picker' });
    expect(pickers.map((picker) => textOf(picker).match(/战力 \d+/g))).toEqual([
      ['战力 96', '战力 90'],
      ['战力 102', '战力 96', '战力 90'],
      ['战力 96', '战力 90'],
    ]);
    tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '报名大比')
      .props.onClick();
    expect(onStart).toHaveBeenCalledWith([second.id]);
    act(() => tree.unmount());
  });

  test.each([
    [80, 0, 70, {}],
    [80, 15, 85, {}],
    [4, 0, 10, {}],
    [4, 15, 25, {}],
    [
      4,
      15,
      40,
      {
        officer_bonus: { mission_pct: 8 },
        chronicle_bonus: { combat_pct: 5 },
        grand_array: { bonus: { mission_pct: 2 } },
      },
    ],
    [100, 15, 95, {}],
  ])(
    '日常派遣用基础战力 %i、体道 %i%%，两次限幅后得 %i%%',
    (power, bonus, expected, extra) => {
      const { value } = makeShell();
      const sect = makeSect({ buildings: [], missions: [], ...extra });
      sect.disciples = [{ ...sect.disciples[0], power, combat_power: 96 }];
      sect.manual_bonuses = { mission_pct: bonus };
      sect.catalog = [
        {
          key: 'patrol',
          unlocked: true,
          size: 1,
          power: 80,
          element: 1,
          seconds: 3600,
        },
      ];
      const tree = create(wrap(<Missions sect={sect} now={BASE_NOW} />, value));
      const dispatch = tree.root
        .findAllByType('button')
        .find((b) => textOf(b) === '派遣');
      act(() => dispatch.props.onClick());
      const picker = tree.root.findByProps({ className: 'sc-picker' });
      expect(textOf(picker)).toContain(`战力 ${power}`);
      expect(textOf(picker)).toContain(`成功率 ${expected}%`);
      act(() => tree.unmount());
    },
  );

  test('精简快照缺少展示字段仍可结算、召回和派遣，顾问不会接管操作', async () => {
    const { value } = makeShell();
    const confirmMock = mock();
    const action = mock(async () => true);
    const sect = {
      mission_slots: 4,
      missions: [
        { id: 11, key: 'patrol', end: BASE_NOW, team: [1] },
        { id: 12, end: BASE_NOW - 1 },
        { id: 13, key: 'old_mission', end: BASE_NOW + 60 },
      ],
      disciples: [{ id: 1, power: 99 }, { id: 2 }, { id: 2 }],
      catalog: [{ key: 'herbs', unlocked: true, size: 2 }],
    };
    const tree = create(
      wrap(
        <Missions sect={sect} now={BASE_NOW} busy={false} act={action} />,
        value,
        { confirmMock },
      ),
    );
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    try {
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'mission-advisor-toggle' })
          .props.onClick(),
      );
      expect(action).not.toHaveBeenCalled();
      await act(async () => {
        await button('结算收获').props.onClick();
        await button('全部结算（2）').props.onClick();
        button('召回').props.onClick();
        await confirmMock.mock.calls[0][0].onOk();
      });
      expect(button('派遣').props.disabled).toBe(false);
      act(() => button('派遣').props.onClick());
      const picker = tree.root.findByProps({ className: 'sc-picker' });
      expect(picker.findAllByType('input')).toHaveLength(1);
      expect(textOf(picker)).toContain('#2');
      expect(textOf(tree.root)).not.toMatch(
        /NaN|Infinity|undefined|\[object Object\]/,
      );
      await act(async () => button('出发').props.onClick());
      expect(action.mock.calls).toEqual([
        ['claim', { id: 11 }],
        ['claim_all'],
        ['recall', { id: 13 }],
        ['dispatch', { mission: 'herbs', team: [2] }],
      ]);
    } finally {
      act(() => tree.unmount());
    }
  });

  test('真实派遣页每秒更新归队按钮，折叠时不派生，展开后顾问不跟随时钟重绘', async () => {
    const { default: Advisor } = await import('./MissionAdvisorPanel');
    const advisor = await import('./mission_advisor');
    const { WendaoClockContext, useWendaoNow } =
      await import('../wendao/context');
    const { value } = makeShell();
    const sect = makeSect({
      missions: [{ id: 10, key: 'patrol', team: [1], end: BASE_NOW + 2 }],
      catalog: [
        {
          key: 'herbs',
          unlocked: true,
          power: 16,
          size: 2,
          seconds: 3600,
          reward: { herb: 160 },
        },
      ],
    });
    let second = BASE_NOW;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => second,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const tick = () =>
      act(() => {
        second++;
        for (const notify of listeners) notify();
      });
    function Parent() {
      const now = useWendaoNow();
      return <Missions sect={{ ...sect, res: { stone: now } }} now={now} />;
    }
    const render = spyOn(Advisor, 'type');
    const derive = spyOn(advisor, 'deriveMissionAdvisor');
    let tree;
    try {
      act(() => {
        tree = create(
          wrap(
            <WendaoClockContext.Provider value={clock}>
              <Parent />
            </WendaoClockContext.Provider>,
            value,
          ),
        );
      });
      tick();
      expect(derive).toHaveBeenCalledTimes(0);
      expect(textOf(tree.root)).toContain('召回');
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'mission-advisor-toggle' })
          .props.onClick(),
      );
      expect(derive).toHaveBeenCalledTimes(1);
      expect(render).toHaveBeenCalled();
      render.mockClear();
      tick();
      tick();
      expect(textOf(tree.root)).toContain('结算收获');
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(listeners.size).toBe(1);
    } finally {
      act(() => tree?.unmount());
      render.mockRestore();
      derive.mockRestore();
    }
    expect(listeners.size).toBe(0);
  });

  test('丹房精简快照保留炼制数量与原丹方编号，顾问只读且不接管按钮', () => {
    const action = mock();
    const page = (sect) =>
      wrap(<Alchemy sect={sect} busy={false} act={action} />, {});
    const snapshot = {
      buildings: [null, { key: 'alchemy', level: 3 }],
      officer_bonus: { alchemy_disc: 17 },
      res: { stone: 249, herb: 332, ore: 120 },
      recipes: [
        null,
        { id: 'unknown', key: 'unknown', alchemy: 1 },
        {
          id: 'break',
          key: 'break',
          alchemy: 3,
          cost: { stone: 150, herb: 200, ore: 60 },
        },
        { id: 'marrow', key: 'marrow', alchemy: 5 },
      ],
    };
    let tree;
    try {
      act(() => {
        tree = create(page(snapshot));
      });
      const recipe = tree.root.findByProps({ className: 'sc-recipe' });
      const input = recipe.findByType('input');
      const craft = recipe.findByType('button');
      act(() => input.props.onChange({ target: { value: '1.5' } }));
      expect(input.props.value).toBe(2);
      act(() => input.props.onChange({ target: { value: '11' } }));
      expect(input.props.value).toBe(10);
      expect(craft.props.disabled).toBe(true);
      act(() => input.props.onChange({ target: { value: '2' } }));
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'sect-alchemy-advisor-toggle' })
          .props.onClick(),
      );
      expect(action).not.toHaveBeenCalled();
      expect(input.props.value).toBe(2);
      expect(textOf(recipe)).toContain('249');
      expect(craft.props.disabled).toBe(false);
      act(() => craft.props.onClick());
      expect(action.mock.calls).toEqual([
        ['craft', { pill: 'break', count: 2 }],
      ]);
      act(() =>
        tree.update(
          page({ ...snapshot, res: { ...snapshot.res, stone: Infinity } }),
        ),
      );
      expect(craft.props.disabled).toBe(true);
      act(() =>
        tree.update(
          page({
            ...snapshot,
            recipes: [
              { ...snapshot.recipes[2], cost: { stone: 150, herb: 200 } },
            ],
          }),
        ),
      );
      expect(tree.root.findAllByType('input')).toHaveLength(0);
      act(() => tree.update(page({ buildings: null, recipes: null })));
      expect(tree.root.findAllByProps({ className: 'sc-recipe' })).toHaveLength(
        0,
      );
      act(() => tree.update(page(null)));
      expect(action).toHaveBeenCalledTimes(1);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('丹房在建筑基准上叠加丹道与离火阵，旧数据回退每级 4%', () => {
    const { value } = makeShell();
    const building = { key: 'alchemy', level: 1 };
    const sect = makeSect({ buildings: [building] });
    const tree = create(wrap(<Alchemy sect={sect} />, value));
    expect(textOf(tree.root)).toContain('每炉 4% 几率多出一颗');

    const withManual = { ...sect, manual_bonuses: { double_pill_pct: 15 } };
    tree.update(wrap(<Alchemy sect={withManual} />, value));
    expect(textOf(tree.root)).toContain('每炉 19% 几率多出一颗');

    const withArray = {
      ...withManual,
      buildings: [{ ...building, current: { double_pct: 7 } }],
      grand_array: { bonus: { double_pill_pct: 6 } },
    };
    tree.update(wrap(<Alchemy sect={withArray} />, value));
    expect(textOf(tree.root)).toContain('每炉 28% 几率多出一颗');
    act(() => tree.unmount());
  });
});

describe('M4 宗门移动端重构核心契约', () => {
  test('text.js 保留全部受保护跨页导出', () => {
    const t = (s) => s;
    expect(RESOURCES).toEqual(['stone', 'herb', 'ore', 'rep']);
    expect(PILLS).toEqual(['heal', 'qi', 'peiyuan', 'break', 'marrow']);
    expect(RARES).toEqual(['zhuguo', 'lingzhi', 'lotus']);
    expect(getRealmNames(t).length).toBe(7);
    expect(getRealmNames(t)[5]).toBe('炼虚');
    expect(getRealmNames(t)[6]).toBe('合体');
    expect(getArenaRank(1000).key).toBe('bronze');
    expect(getArenaRank(1150).key).toBe('gold');
    expect(getArenaRank(1750).key).toBe('apex');
    expect(getArenaRankText(t).apex).toBe('问道绝巅');
    expect(getPathText(t).sects.tianjian.name).toBe('天剑宗');
    expect(getItemText(t).spirit_talisman.name).toBe('聚灵符');
    expect(getResourceNames(t).stone).toBe('灵石');
    expect(getPillText(t).heal.name).toBe('回春丹');
    expect(getRareText(t).zhuguo).toBe('朱果');
  });

  test('Sect 首次挂载仅调用只读 syncSectState，不重复发 POST /sect/action，并按共享 now 推算资源', async () => {
    const { value } = makeShell({
      sectState: {
        sect: null,
        standing: null,
        outposts: null,
        lineage: null,
        loaded: false,
        loading: false,
        error: '',
      },
    });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    const syncPosts = postSpy.mock.calls.filter(
      ([url, body]) =>
        url === '/api/game/wendao/sect/action' && body?.action === 'sync',
    );
    expect(syncPosts).toHaveLength(0);

    // 注入已加载宗门：stone=1000, rate=120/h, elapsed=1800s -> 预计显示 1,060
    const loadedShell = makeShell();
    await act(async () => {
      tree.update(wrap(<Sect />, loadedShell.value));
    });
    const strip = tree.root.findByProps({
      'data-testid': 'sect-resource-strip',
    });
    expect(textOf(strip)).toContain('1,060');
    await act(async () => {
      tree.unmount();
    });
  });

  test('风物舞台和总览共用一次安全读取，冲突的主殿等级不能开启解锁', async () => {
    const { value } = makeShell();
    const active = mock(() => {
      throw Error('unreadable selection');
    });
    const themes = Object.defineProperty(
      {
        unlocked: ['bamboo'],
        catalog: [
          { key: 'bamboo' },
          { key: 'crimson', min_hall: 2, cost: { stone: 1200, rep: 120 } },
        ],
      },
      'active',
      { get: active },
    );
    const sect = makeSect({
      res: { stone: 1200, rep: 120 },
      courtyard_themes: themes,
    });
    sect.buildings.push({ key: 'hall', level: 1 });
    const page = (now) =>
      wrap(<Sect />, {
        ...value,
        now,
        sectState: { ...value.sectState, sect },
      });
    let tree;
    try {
      await act(async () => {
        tree = create(page(BASE_NOW));
      });
      const stage = tree.root.findByProps({
        className: 'games-stage sc-stage',
      });
      expect(stage.props['data-sect-theme']).toBe('bamboo');
      act(() =>
        stage.findByProps({ className: 'sc-theme-toggle' }).props.onClick(),
      );
      act(() =>
        stage
          .findByProps({ 'data-testid': 'sect-theme-advisor-toggle' })
          .props.onClick(),
      );
      await act(async () => tree.update(page(BASE_NOW + 1)));
      expect(active).toHaveBeenCalledTimes(1);
      const option = stage.findByProps({ 'data-swatch': 'crimson' });
      expect(option.findByType('button').props.disabled).toBe(true);
      const report = stage.findByProps({
        'data-testid': 'sect-theme-advisor-report',
      });
      expect(textOf(report)).toContain(
        'games.wendao.sectThemeAdvisor.unavailable',
      );
    } finally {
      await act(async () => tree?.unmount());
    }
  });

  test('宗门枢纽渲染 5x2 图标入口，点进子视图后显示返回头、注册返回栈并在操作后立即 patchState', async () => {
    const { value, backHandlers } = makeShell();
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });

    const launcher = tree.root.findByProps({ 'data-testid': 'sect-launcher' });
    const moduleKeys = [
      'disciples',
      'outposts',
      'missions',
      'garden',
      'alchemy',
      'market',
      'shop',
      'tournament',
      'arena',
      'alliance',
    ];
    for (const key of moduleKeys) {
      expect(
        launcher.findByProps({ 'data-testid': `sect-nav-${key}` }),
      ).toBeTruthy();
    }
    expect(backHandlers).toHaveLength(0);

    // 点击“万宝阁”进入子视图
    await act(async () => {
      launcher
        .findByProps({ 'data-testid': 'sect-nav-market' })
        .props.onClick();
    });
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-subview-header' }),
    ).toBeTruthy();
    expect(
      textOf(tree.root.findByProps({ 'data-testid': 'sect-subview-back' })),
    ).toContain('返回宗门');
    expect(backHandlers).toHaveLength(1);
    expect(backHandlers[0].priority).toBe(20);

    // 触发返回栈：应弹回宗门总览枢纽
    await act(async () => {
      backHandlers[0].fn();
    });
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-launcher' }),
    ).toBeTruthy();
    expect(backHandlers).toHaveLength(0);

    // 在总览里点击主殿“升级”，应立即调用 patchState 同步到共享 Store
    const upgradeBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '升级');
    await act(async () => {
      await upgradeBtn.props.onClick();
    });
    expect(value.patchState).toHaveBeenCalled();

    await act(async () => {
      tree.unmount();
    });
  });

  test('执事快报只在展开时读取仙盟，跳转远征后普通派遣仍默认日常', async () => {
    const { value, backHandlers } = makeShell();
    const { sect } = value.sectState;
    sect.disciples[1].realm = 1;
    sect.expedition = {
      min_team: 2,
      daily_limit: 2,
      runs_today: 0,
      sites: [{ key: 'ember_ruin', unlocked: true, min_realm: 1, power: 85 }],
    };
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    const find = (id) => tree.root.findByProps({ 'data-testid': id });
    const loads = () =>
      getSpy.mock.calls.filter(([url]) => url.endsWith('/sect/alliance'));
    try {
      const panel = find('sect-steward-brief');
      const initial = panel.props;
      await act(async () =>
        tree.update(wrap(<Sect />, { ...value, now: BASE_NOW + 1 })),
      );
      expect(panel.props).toBe(initial);
      expect(loads()).toHaveLength(0);
      getSpy.mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            alliance: { id: 3 },
            day: '2023-11-14',
            banquet: { day: '2023-11-14', toasted: false, claimable: false },
          },
        },
      });
      await act(async () =>
        panel.props.onToggle({ currentTarget: { open: true } }),
      );
      expect(find('sect-brief-item-banquet')).toBeTruthy();
      const expanded = panel.props;
      await act(async () =>
        tree.update(wrap(<Sect />, { ...value, now: BASE_NOW + 2 })),
      );
      expect(panel.props).toBe(expanded);
      expect(loads()).toHaveLength(1);
      await act(async () => find('sect-brief-item-expedition').props.onClick());
      expect(find('missions-tab-expedition').props['aria-selected']).toBe(true);
      expect(find('expedition-panel')).toBeTruthy();
      await act(async () => backHandlers[0].fn());
      await act(async () => find('sect-nav-missions').props.onClick());
      expect(find('missions-tab-daily').props['aria-selected']).toBe(true);
      expect(postSpy).not.toHaveBeenCalled();
    } finally {
      await act(async () => tree.unmount());
    }
  });

  test('响应外部 focus 目标直达对应子视图，且非活跃保活面板不抢占返回栈', async () => {
    const { value, backHandlers } = makeShell({
      focus: { part: 'sect', tab: 'alchemy', seq: 7 },
    });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value, { isActive: false }));
    });
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-subview-header' }),
    ).toBeTruthy();
    // 面板隐藏时不注册 backHandler
    expect(backHandlers).toHaveLength(0);

    await act(async () => {
      tree.update(wrap(<Sect />, value, { isActive: true }));
    });
    expect(backHandlers).toHaveLength(1);

    await act(async () => {
      tree.unmount();
    });
  });

  test('灵田护园提交零号畦田与药剂，换日后只同步一次且不代玩家施药', async () => {
    const { value } = makeShell({
      focus: { part: 'sect', tab: 'garden', seq: 1 },
    });
    const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
    value.sectState.sect.garden_ward = {
      day: '2026-12-25',
      // 即使快照的重置时间偏晚，UTC 零点也要收起昨日选择并同步当天的虫情。
      reset_at: midnight + 1,
      beds: [0, 1, 2],
      count: 2,
      milestones: [3, 10, 25],
      base_gain: { herb: 20, stone: 10 },
      matched_gain: { herb: 28, stone: 14 },
    };
    const render = (now) => wrap(<Sect />, { ...value, now });
    let tree;
    await act(async () => {
      tree = create(render(midnight - 1));
    });
    const card = tree.root.findByProps({ className: 'sc-ward' });
    act(() => {
      for (const group of card.findAllByProps({ role: 'group' })) {
        group.findAllByType('button')[0].props.onClick();
      }
    });
    await act(async () => {
      card.findByProps({ className: 'sc-ward-submit' }).props.onClick();
    });
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/sect/action');
    expect(body).toEqual({
      action: 'garden_ward',
      bed: 0,
      ward: 0,
      expected_day: '2026-12-25',
      request_id: expect.any(String),
    });
    expect(body.request_id.trim()).not.toBe('');
    expect(value.syncSectState).not.toHaveBeenCalled();
    await act(async () => tree.update(render(midnight)));
    expect(tree.root.findAllByProps({ className: 'sc-ward' })).toHaveLength(0);
    await act(async () => tree.update(render(midnight + 1)));
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    await act(async () => tree.unmount());
  });

  test('弟子顾问跳过无关心跳，伤愈、远征占用和下院满员时更新建议', async () => {
    const { value } = makeShell({
      focus: { part: 'sect', tab: 'disciples', seq: 1 },
    });
    const { sect } = value.sectState;
    sect.disciples[0].injured = BASE_NOW + 2;
    const region = { region: 2, built: true, slots: 2, members: [] };
    const outposts = { min_realm: 1, regions: [region] };
    const render = (now, expedition, posts = outposts) =>
      wrap(<Sect />, {
        ...value,
        now,
        sectState: {
          ...value.sectState,
          sect: { ...sect, expedition },
          outposts: posts,
        },
      });
    let tree;
    await act(async () => {
      tree = create(render(BASE_NOW));
    });
    try {
      const advisor = tree.root.findByProps({
        'data-testid': 'disciple-advisor-panel',
      });
      const toggle = advisor.findByType('button');
      act(() => toggle.props.onClick());
      const props = toggle.props;
      const suggestion = 'wendao.discipleAdvisor.outpostNeed';
      expect(textOf(advisor)).not.toContain(suggestion);
      await act(async () => tree.update(render(BASE_NOW + 1)));
      expect(toggle.props).toBe(props);
      await act(async () => tree.update(render(BASE_NOW + 2)));
      expect(textOf(advisor)).toContain(suggestion);
      await act(async () => tree.update(render(BASE_NOW + 3, { busy: [1] })));
      expect(textOf(advisor)).not.toContain(suggestion);
      await act(async () =>
        tree.update(
          render(BASE_NOW + 4, undefined, {
            ...outposts,
            regions: [{ ...region, members: [3, 4] }],
          }),
        ),
      );
      expect(textOf(advisor)).toContain('wendao.discipleAdvisor.noOutpostNeed');
      expect(postSpy).not.toHaveBeenCalled();
    } finally {
      await act(async () => tree.unmount());
    }
  });

  test('弟子页遇到残缺名单仍可展开顾问，切换空名单不残留推荐', async () => {
    const { value } = makeShell({
      focus: { part: 'sect', tab: 'disciples', seq: 1 },
    });
    const sect = value.sectState.sect;
    const render = (disciples) =>
      wrap(<Sect />, {
        ...value,
        sectState: {
          ...value.sectState,
          lineage: { teachers: [null, {}], busy: {}, slots: 2 },
          sect: {
            ...sect,
            disciples,
            expedition: { busy: true, active: { team: {} } },
            officers: [null, { post: 'alchemy' }],
            recruits: [
              null,
              {
                name: [0, 0, -1],
                talent: 2,
                layer: 1,
                power: 10,
                sum: 'slot-1',
              },
            ],
          },
        },
      });
    let tree;
    await act(async () => {
      tree = create(
        render([null, {}, { ...sect.disciples[0], exp: NaN, rate: Infinity }]),
      );
    });
    try {
      const panel = tree.root.findByProps({
        'data-testid': 'disciple-advisor-panel',
      });
      act(() => panel.findByType('button').props.onClick());
      expect(textOf(panel)).toContain('wendao.discipleAdvisor.appointment');
      expect(textOf(tree.root)).not.toMatch(/NaN|Infinity|\[object Object\]/);
      await act(async () => tree.update(render(null)));
      expect(textOf(panel)).toContain('wendao.discipleAdvisor.empty');
      expect(textOf(panel)).not.toContain('wendao.discipleAdvisor.appointment');
      expect(postSpy).not.toHaveBeenCalled();
    } finally {
      await act(async () => tree.unmount());
    }
  });

  test('游学经宗门接口带收据派遣，跨 UTC 零点只同步一次且不自动重发', async () => {
    const { value } = makeShell({
      focus: { part: 'sect', tab: 'disciples', seq: 1 },
    });
    const reset = Date.parse('2026-12-26T00:00:00Z') / 1000;
    value.sectState.sect.disciple_study = {
      day: '2026-12-25',
      reset_at: reset,
      drawn_today: false,
    };
    const render = (now) => wrap(<Sect />, { ...value, now });
    let tree;
    await act(async () => {
      tree = create(render(reset - 1));
    });
    await act(async () => {
      tree.root.findByProps({ className: 'sc-study-depart' }).props.onClick();
    });
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/sect/action');
    expect(body).toEqual({
      action: 'disciple_study',
      team: [1, 2],
      route: 0,
      expected_day: '2026-12-25',
      request_id: expect.any(String),
    });
    expect(body.request_id).not.toBe('');
    expect(value.syncSectState).not.toHaveBeenCalled();
    await act(async () => tree.update(render(reset)));
    expect(
      tree.root.findAllByProps({ className: 'sc-study-depart' }),
    ).toHaveLength(0);
    await act(async () => tree.update(render(reset + 1)));
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    await act(async () => tree.unmount());
  });

  test('PathPanel、Disciples、Missions 全部走手机壳 useWendaoConfirm，不调用静态 Modal.confirm', async () => {
    const confirmMock = mock(() => Promise.resolve(false));
    const { value } = makeShell();
    const sect = makeSect({ founded: false });

    // 1. PathPanel 开宗立派
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <PathPanel
            rules={value.info.sect.path}
            sect={sect}
            standing={{ identity: 'loose', realm: 2 }}
            now={BASE_NOW}
            busy={false}
            act={mock()}
            actPath={mock()}
            onDuelDone={mock()}
          />,
          value,
          { confirmMock },
        ),
      );
    });
    const foundBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '开宗立派');
    await act(async () => {
      foundBtn.props.onClick();
    });
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(modalConfirmSpy).not.toHaveBeenCalled();

    // 2. Disciples 逐出下山
    const foundedSect = makeSect();
    await act(async () => {
      tree.update(
        wrap(
          <Disciples
            sect={foundedSect}
            lineage={null}
            now={BASE_NOW}
            elapsed={0}
            busy={false}
            act={mock()}
            actLineage={mock()}
          />,
          value,
          { confirmMock },
        ),
      );
    });
    const dismissBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '下山');
    await act(async () => {
      dismissBtn.props.onClick();
    });
    expect(confirmMock).toHaveBeenCalledTimes(2);
    expect(modalConfirmSpy).not.toHaveBeenCalled();

    // 3. Missions 提前召回
    const activeMissionSect = makeSect({
      missions: [
        {
          id: 99,
          key: 'patrol',
          team: [1],
          manual_cult_pct: 5,
          manual_mission_pct: 3,
          manual_injury_pct: 8,
          start: BASE_NOW - 100,
          end: BASE_NOW + 600,
        },
      ],
    });
    await act(async () => {
      tree.update(
        wrap(
          <Missions
            sect={activeMissionSect}
            now={BASE_NOW}
            busy={false}
            act={mock()}
          />,
          value,
          { confirmMock },
        ),
      );
    });
    expect(textOf(tree.root)).toContain(
      '出发时的秘卷加成：修为 +5% · 成功率 +3% · 受伤时长 -8%',
    );
    const recallBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '召回');
    await act(async () => {
      recallBtn.props.onClick();
    });
    expect(confirmMock).toHaveBeenCalledTimes(3);
    expect(modalConfirmSpy).not.toHaveBeenCalled();

    await act(async () => {
      tree.unmount();
    });
  });

  test('DuelBoard 在 PhoneOverlay 内锁定战斗、竖屏展示敌上我下、走 useWendaoConfirm 认输并支持 503 重试', async () => {
    const confirmMock = mock(({ onOk }) => onOk?.());
    const onMove = mock();
    const onRetry = mock();
    const { value, backHandlers } = makeShell();
    const tour = {
      phase: 'duel',
      round: 0,
      rounds: 5,
      wins: 0,
      turn: 1,
      turns: 20,
      current: 0,
      intent: 'charge',
      pills: 2,
      edges: [1],
      last: {
        mine: 'guard',
        theirs: 'strike',
        dealt: 0,
        taken: 0,
        counter: 0,
        struck: 0,
      },
      fighters: [
        {
          id: 1,
          name: [0, 0, 1],
          element: 0,
          realm: 1,
          layer: 3,
          power: 220,
          hp: 180,
          max_hp: 200,
          qi: 2,
        },
      ],
      opponent: {
        sect: 0,
        name: [1, 2, 3],
        element: 1,
        realm: 1,
        layer: 2,
        power: 200,
        hp: 160,
        max_hp: 190,
        qi: 1,
      },
    };

    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <DuelBoard
            tour={tour}
            busy={false}
            onMove={onMove}
            title='宗门大比 · 第 1 / 5 轮'
            abandonContent='认输后按已经连胜的场数结算。'
            error='结算暂时不可用，请重试'
            onRetry={onRetry}
          />,
          value,
          { confirmMock },
        ),
      );
    });

    expect(
      tree.root.findByProps({ 'data-testid': 'wendao-immersive-overlay' }),
    ).toBeTruthy();
    expect(value.setCombatLock).toHaveBeenCalledWith(true);

    // 五项直接参与桌面网格，DOM 保留竖屏阅读顺序。
    const arena = tree.root.findByProps({ className: 'sc-arena' });
    const items = arena.findAll(
      (node) => typeof node.type === 'string' && node !== arena,
      { deep: false },
    );
    expect(items.map((node) => node.props.className)).toEqual([
      expect.stringContaining('sc-fighter is-them'),
      'sc-versus',
      expect.stringContaining('sc-intent'),
      'sc-turn-log',
      expect.stringContaining('sc-fighter is-me'),
    ]);

    // 503 错误提示与重试按钮在浮层内可见可点
    const retryBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '重试');
    await act(async () => {
      retryBtn.props.onClick();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    // 返回键（priority 40）唤起手机壳确认弹窗并执行认输
    expect(backHandlers).toHaveLength(1);
    expect(backHandlers[0].priority).toBe(40);
    await act(async () => {
      backHandlers[0].fn();
    });
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith('abandon');
    expect(modalConfirmSpy).not.toHaveBeenCalled();

    await act(async () => {
      tree.unmount();
    });
    expect(value.setCombatLock).toHaveBeenCalledWith(false);
  });

  test('灵田串门拜访压入高优先级本地返回栈 (priority 30)，返回后回到道友列表', async () => {
    const { value, backHandlers } = makeShell();
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Garden
            sect={makeSect()}
            now={BASE_NOW}
            busy={false}
            act={mock()}
            post={mock()}
            onEvents={mock()}
            onSync={mock()}
          />,
          value,
        ),
      );
    });

    const loadBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '去串门');
    await act(async () => {
      await loadBtn.props.onClick();
    });

    const visitBtn = tree.root
      .findAllByType('button')
      .find((b) => textOf(b) === '拜访');
    await act(async () => {
      await visitBtn.props.onClick();
    });

    expect(
      tree.root.findByProps({ 'data-testid': 'sect-garden-visit' }),
    ).toBeTruthy();
    expect(backHandlers).toHaveLength(1);
    expect(backHandlers[0].priority).toBe(30);

    await act(async () => {
      await backHandlers[0].fn();
    });
    expect(
      tree.root.findAllByProps({ 'data-testid': 'sect-garden-visit' }),
    ).toHaveLength(0);
    expect(backHandlers).toHaveLength(0);

    await act(async () => {
      tree.unmount();
    });
  });

  test('未开宗散修收到 Go 序列化的 null 切片（disciples/missions/plots 为 null）时正常渲染身份页不崩溃', async () => {
    const unfoundedSect = makeSect({
      founded: false,
      disciples: null,
      missions: null,
      garden: { plots: null, unlocked: 2 },
    });
    const { value } = makeShell({
      sectState: {
        sect: unfoundedSect,
        standing: {
          identity: 'loose',
          realm: 0,
          path: {},
          stipend_ready: false,
        },
        outposts: null,
        lineage: null,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-resource-strip' }),
    ).toBeTruthy();
    expect(textOf(tree.root)).toContain('散修');
    await act(async () => {
      tree.unmount();
    });
  });

  test('精简快照仍能任免，顾问展开与父级心跳不影响原有按钮', async () => {
    const { default: OfficersPanel } = await import('./OfficersPanel');
    const { Select } = await import('@douyinfe/semi-ui');
    const advisor = await import('./officers_advisor');
    const derive = spyOn(advisor, 'deriveOfficersAdvisor');
    const action = mock();
    const sect = {
      officers: [
        null,
        { post: 'teaching', disciple_id: 1, active: true, teaching_pct: 19 },
        { post: 'teaching' },
        { post: 'garden', disciple_id: 42, suspended: true },
      ],
      disciples: [
        null,
        { id: 1, name: {}, realm: 2 },
        { id: 2, realm: 1 },
        { id: 2, realm: 2 },
        { id: 3, realm: 1, injured: BASE_NOW + 1 },
        { id: 4, realm: 2, mission: NaN },
        { id: 5, realm: 2, outpost: 1 },
        { id: 6, realm: 2, injured: Infinity },
      ],
    };
    const page = (now, busy = false) =>
      wrap(
        <OfficersPanel sect={sect} now={now} busy={busy} act={action} />,
        {},
      );
    let tree;
    try {
      act(() => {
        tree = create(page(BASE_NOW));
      });
      const card = (post) =>
        tree.root.findByProps({ 'data-testid': `sect-officer-${post}` });
      const select = card('alchemy').findByType(Select);
      const vacate = card('teaching').findByType('button');
      expect(textOf(card('teaching'))).toContain('全宗修炼 +19%');
      expect(textOf(card('garden'))).toContain('#42');
      expect(textOf(tree.root)).not.toMatch(
        /NaN|undefined|Infinity|object Object/,
      );
      expect(select.props.optionList).toEqual([
        { value: 2, label: '#2 · 筑基' },
      ]);
      expect(derive).toHaveBeenCalledTimes(0);
      const toggle = tree.root.findByProps({
        'data-testid': 'officers-advisor-toggle',
      });
      act(() => toggle.props.onClick());
      act(() => tree.update(page(BASE_NOW + 1)));
      expect(derive).toHaveBeenCalledTimes(1);
      expect(select.props.optionList.map((o) => o.value)).toEqual([2, 3]);
      expect(action).not.toHaveBeenCalled();
      act(() => {
        select.props.onChange('2');
        vacate.props.onClick();
        card('garden').findByType('button').props.onClick();
      });
      expect(action.mock.calls).toEqual([
        ['appoint_officer', { post: 'alchemy', disciple: 2 }],
        ['vacate_officer', { post: 'teaching' }],
        ['vacate_officer', { post: 'garden' }],
      ]);
      act(() => tree.update(page(BASE_NOW + 1, true)));
      expect(select.props.disabled).toBe(true);
      expect(vacate.props.disabled).toBe(true);
    } finally {
      derive.mockRestore();
      act(() => tree?.unmount());
    }
  });

  test('执事堂四席支持任命/卸任并展示增益，弟子奇遇支持抉择与山门纪事碑刻录', async () => {
    const { value } = makeShell();
    const actMock = mock(() => Promise.resolve(true));
    const sect = makeSect({
      has_outpost: false,
      officers: [
        {
          post: 'teaching',
          disciple_id: 1,
          active: true,
          teaching_pct: 19,
        },
        { post: 'alchemy', disciple_id: 0, active: false },
        { post: 'garden', disciple_id: 0, active: false },
        { post: 'guardian', disciple_id: 0, active: false },
      ],
      officer_bonus: { teaching_pct: 19 },
      pending_story: {
        key: 'herbal_codex',
        disciple_id: 1,
        name: [0, 0, 1],
        triggered: BASE_NOW - 60,
      },
      chronicles: [
        {
          key: 'ancient_sword',
          choice: 'temper_blade',
          disciple_id: 1,
          name: [0, 0, 1],
          at: BASE_NOW - 300,
        },
      ],
      chronicle_bonus: { combat_pct: 5 },
    });

    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Overview sect={sect} now={BASE_NOW} busy={false} act={actMock} />,
          value,
        ),
      );
    });

    // 执事堂展示四席与生效增益，点击卸任调用 vacate_officer
    const officers = tree.root.findByProps({
      'data-testid': 'sect-officers-panel',
    });
    expect(textOf(officers)).toContain('传功长老');
    expect(textOf(officers)).toContain('全宗修炼 +19%');
    const vacateBtn = officers
      .findAllByType('button')
      .find((b) => textOf(b).includes('卸任'));
    await act(async () => {
      vacateBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('vacate_officer', {
      post: 'teaching',
    });

    // 弟子奇遇卡片展示残缺药典与无下院时的山路提示，点击选项调用 resolve_chronicle
    const story = tree.root.findByProps({
      'data-testid': 'sect-pending-story',
    });
    expect(textOf(story)).toContain('残缺药典');
    expect(textOf(story)).toContain('改走山路寻访故人');
    const restoreBtn = story
      .findAllByType('button')
      .find((b) => textOf(b) === '留守丹室修复');
    await act(async () => {
      restoreBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('resolve_chronicle', {
      option: 'restore',
    });

    // 山门纪事碑展示已刻录纪事与永久增益
    const stele = tree.root.findByProps({
      'data-testid': 'sect-chronicles-stele',
    });
    expect(textOf(stele)).toContain('古剑问心');
    expect(textOf(stele)).toContain('历练/论剑战力 +5%');

    await act(async () => {
      tree.unmount();
    });
  });

  test('纪事碑和大事记跳过损坏记录，无效时间不显示刚才，佩印与远征不再留白', async () => {
    const { value } = makeShell();
    const language = i18next.createInstance();
    await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
    const action = mock();
    const sect = makeSect({
      now: BASE_NOW,
      pending_story: { key: 'ancient_sword' },
      chronicles: [
        null,
        { key: 'ancient_sword', choice: 'temper_blade', name: {} },
        { key: 'ancient_sword', choice: 'return_tomb', at: BASE_NOW },
        { key: 'spirit_orphan', choice: 'shelter', at: BASE_NOW + 10 },
        { key: 'herbal_codex', choice: 'shelter', at: BASE_NOW },
      ],
      chronicle_bonus: { alchemy_score: 5, combat_pct: 5, garden_yield: Infinity },
      log: [
        null,
        { k: 'event', s: '__proto__' },
        { k: 'charm', n: 1, who: [0, 0, 1] },
        { k: 'expedition', s: 'ember_ruin', n: 1, at: BASE_NOW + 10 },
      ],
    });
    const page = (now) =>
      wrap(
        <I18nextProvider i18n={language}>
          <Overview sect={sect} now={now} busy={false} act={action} />
        </I18nextProvider>,
        value,
      );
    let tree;
    try {
      act(() => {
        tree = create(page(BASE_NOW));
      });
      const stele = tree.root.findByProps({
        'data-testid': 'sect-chronicles-stele',
      });
      expect(textOf(stele)).toContain('已刻录 2 / 3');
      expect(textOf(stele)).toContain('历练/论剑战力 +5%');
      expect(textOf(stele)).not.toMatch(/刚才|归剑入冢|丹室品质|Infinity/);
      expect(
        tree.root.findAllByProps({ 'data-testid': 'sect-pending-story' }),
      ).toHaveLength(0);
      const log = tree.root.findByProps({ className: 'sc-log' });
      expect(textOf(log)).toContain('青锋剑印');
      expect(textOf(log)).toContain('通关「焚天古墟」苍穹远征');
      expect(textOf(log)).not.toMatch(/刚才|NaN|undefined/);
      const toggle = stele.findByProps({
        'data-testid': 'chronicle-advisor-toggle',
      });
      expect(toggle.props['aria-expanded']).toBe(false);
      act(() => toggle.props.onClick());
      const report = stele.findByProps({
        'data-testid': 'chronicle-advisor-report',
      });
      expect(textOf(report)).toContain('2 条时间不明');
      const props = report.props;
      act(() => tree.update(page(BASE_NOW + 1)));
      expect(report.props).toBe(props);
      expect(action).not.toHaveBeenCalled();
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('仙市乱序议价盘展开参谋不发请求，三项操作仍携带原槽位、日期和收据', async () => {
    const day = '2026-12-25';
    marketView.now = Date.parse(day) / 1000;
    const item = {
      slot: 2,
      goods: 'ore',
      count: 60,
      list_price: 120,
      current_price: 96,
      patience: 2,
      status: 'open',
      hint: 'room',
    };
    const items = [
      item,
      {
        ...item,
        slot: 0,
        goods: 'herb',
        count: 120,
        status: 'walked',
        patience: 0,
        hint: 'refused',
      },
      {
        ...item,
        slot: 1,
        goods: 'rare_zhuguo',
        count: 1,
        list_price: 160,
        current_price: 136,
        status: 'bought',
        hint: 'bought',
      },
    ];
    const sect = makeSect({ haggle_booth: { day, items } });
    const { value } = makeShell();
    const onSect = mock();
    const post = async (url, body, send) =>
      (await send(url, body, i18n.t.bind(i18n))).data;
    let tree;
    try {
      await act(async () => {
        tree = create(
          wrap(
            <Market sect={sect} busy={false} post={post} onSect={onSect} />,
            value,
          ),
        );
      });
      const reads = getSpy.mock.calls.length;
      const toggle = tree.root.findByProps({
        'data-testid': 'haggle-advisor-toggle',
      });
      expect(toggle.props['aria-expanded']).toBe(false);
      act(() => toggle.props.onClick());
      expect(toggle.props['aria-expanded']).toBe(true);
      expect(getSpy).toHaveBeenCalledTimes(reads);
      expect(postSpy).not.toHaveBeenCalled();
      const stalls = tree.root.findAllByProps({
        className: 'sc-haggle-actions',
      });
      for (const closed of stalls.slice(1)) {
        expect(
          closed.findAllByType('button').every((b) => b.props.disabled),
        ).toBe(true);
      }
      const buttons = stalls[0].findAllByType('button');
      expect(buttons).toHaveLength(3);
      for (const button of buttons) {
        await act(async () => button.props.onClick());
      }
      const receipt = {
        slot: 2,
        expected_day: day,
        request_id: expect.any(String),
      };
      const endpoint = '/api/game/wendao/sect/action';
      expect(postSpy.mock.calls.map(([url, body]) => [url, body])).toEqual([
        [endpoint, { ...receipt, action: 'haggle_bid', option: 'gentle' }],
        [endpoint, { ...receipt, action: 'haggle_bid', option: 'firm' }],
        [endpoint, { ...receipt, action: 'haggle_buy' }],
      ]);
      expect(onSect).toHaveBeenCalledTimes(3);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('精简议价盘按实际槽位重试未确认的收据，再次议价换新收据，跨日撤下旧盘', async () => {
    const day = '2026-12-25';
    const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
    const item = {
      slot: 2,
      goods: 'ore',
      list_price: 120,
      current_price: 120,
      patience: 3,
      status: 'open',
    };
    const sect = makeSect({ haggle_booth: { day, items: [item] } });
    const next = makeSect({ res: { stone: 200 } });
    postSpy
      .mockResolvedValueOnce({ data: { success: true } })
      .mockResolvedValue({ data: { success: true, data: { sect: next } } });
    const { value } = makeShell();
    const onSect = mock();
    const post = async (url, body, send) =>
      (await send(url, body, i18n.t.bind(i18n))).data;
    const page = (now) =>
      wrap(
        <Market
          sect={sect}
          now={now}
          busy={false}
          post={post}
          onSect={onSect}
        />,
        value,
      );
    let tree;
    try {
      await act(async () => {
        tree = create(page(midnight - 1));
      });
      const gentle = tree.root
        .findByProps({ className: 'sc-haggle-actions' })
        .findAllByType('button')[0];
      await act(async () => gentle.props.onClick());
      expect(onSect).not.toHaveBeenCalled();
      await act(async () => gentle.props.onClick());
      expect(onSect).toHaveBeenCalledWith(next);
      await act(async () => gentle.props.onClick());
      const [first, retry, following] = postSpy.mock.calls;
      expect(first[0]).toBe('/api/game/wendao/sect/action');
      expect(first[1]).toEqual({
        action: 'haggle_bid',
        option: 'gentle',
        slot: 2,
        expected_day: day,
        request_id: expect.any(String),
      });
      expect(first[1].request_id).toBeTruthy();
      expect(retry[1]).toEqual(first[1]);
      expect(following[1].request_id).not.toBe(first[1].request_id);
      value.syncSectState.mockClear();
      act(() => tree.update(page(midnight)));
      act(() => tree.update(page(midnight + 1)));
      expect(tree.root.findAllByProps({ className: 'sc-haggle' })).toHaveLength(
        0,
      );
      expect(value.syncSectState).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledTimes(3);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('鉴宝沿用坊市收据，心跳不重绘，跨日撤下旧盘且只同步一次', async () => {
    const day = '2026-12-25';
    const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
    const sect = makeSect({
      haggle_booth: { day, items: [] },
      market_appraise: {
        day,
        probes: [],
        done: false,
        count: 0,
        milestones: [1, 3, 7, 21].map((at) => ({ at, lit: false })),
      },
    });
    const { value } = makeShell();
    const onSect = mock();
    const post = async (url, body, send) =>
      (await send(url, body, i18n.t.bind(i18n))).data;
    const page = (now) =>
      wrap(
        <Market
          sect={sect}
          now={now}
          busy={false}
          post={post}
          onSect={onSect}
        />,
        value,
      );
    let tree;
    try {
      await act(async () => {
        tree = create(page(midnight - 2));
      });
      act(() =>
        tree.root
          .findByProps({ className: 'sc-appraise-toggle' })
          .props.onClick(),
      );
      const table = () =>
        tree.root.findByProps({ className: 'sc-appraise-table' });
      const initial = table().props;
      act(() => tree.update(page(midnight - 1)));
      expect(table().props).toBe(initial);
      const probe = () =>
        table()
          .findByProps({ className: 'sc-appraise-actions' })
          .findAllByType('button')[0];
      postSpy.mockRejectedValueOnce({ response: { status: 429 } });
      await act(async () => probe().props.onClick());
      expect(onSect).not.toHaveBeenCalled();
      await act(async () => probe().props.onClick());
      expect(postSpy).toHaveBeenCalledTimes(2);
      const [url, body] = postSpy.mock.calls[0];
      expect(url).toBe('/api/game/wendao/sect/market/appraise');
      expect(body).toEqual({
        action: 'probe',
        method: 'weigh',
        expected_day: day,
        slot: 0,
        request_id: expect.any(String),
      });
      expect(body.request_id.length).toBeGreaterThan(0);
      expect(postSpy.mock.calls[1][1]).toEqual(body);
      expect(onSect).toHaveBeenCalledTimes(1);
      value.syncSectState.mockClear();
      act(() => tree.update(page(midnight)));
      act(() => tree.update(page(midnight + 1)));
      expect(
        tree.root.findAllByProps({ className: 'sc-appraise' }),
      ).toHaveLength(0);
      expect(value.syncSectState).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledTimes(2);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('万宝阁完整显示挂单总价、快捷定价、实收、抽成与成交金额', async () => {
    const prices = [99_999, 1_000_000, 1_049_999, 10_000_000];
    marketView.listings = prices.map((price, index) => ({
      id: index + 1,
      seller_id: 2,
      goods: price === 10_000_000 ? 'herb' : 'ore',
      count: 10,
      price,
      expires_at: BASE_NOW + 60,
    }));
    marketView.trades = [
      {
        id: 5,
        seller_id: 2,
        buyer_id: 1,
        goods: 'ore',
        count: 10,
        price: 1_000_000,
      },
      {
        id: 6,
        seller_id: 1,
        buyer_id: 2,
        goods: 'ore',
        count: 10,
        price: 1_049_999,
        tax: 52_499,
      },
    ];
    const { value } = makeShell();
    let tree;
    await act(async () => {
      tree = create(wrap(<Market sect={makeSect()} busy={false} />, value));
    });
    const listings = tree.root.findByProps({
      'data-testid': 'market-listings',
    });
    for (const price of prices) {
      expect(textOf(listings)).toContain(`${price.toLocaleString()} 灵石`);
    }
    const quick = tree.root.findByProps({
      'data-testid': 'market-quick-prices',
    });
    const reference = quick
      .findAllByType('button')
      .find((b) => textOf(b).includes('参考价'));
    expect(textOf(reference)).toBe(
      `参考价（${(10_000_000).toLocaleString()}）`,
    );
    await act(async () => reference.props.onClick());
    const text = textOf(tree.root);
    expect(text).toContain(
      `成交后得灵石 ${(9_500_000).toLocaleString()}（抽成 ${(500_000).toLocaleString()}）`,
    );
    expect(text).toContain(`花灵石 ${(1_000_000).toLocaleString()}`);
    expect(text).toContain(`得灵石 ${(997_500).toLocaleString()}`);
    await act(async () => tree.unmount());
  });

  test('万宝阁随宗门共享时钟倒计时，同秒到期的公开单、指名赠送和自己的挂单只刷新一次', async () => {
    const row = {
      seller_id: 2,
      goods: 'herb',
      count: 10,
      price: 100,
      expires_at: BASE_NOW + 2,
    };
    marketView.listings = [{ ...row, id: 1 }];
    marketView.offers = [{ ...row, id: 2, target_id: 1, price: 0 }];
    marketView.mine = [{ ...row, id: 3, seller_id: 1 }];
    const { value } = makeShell({
      focus: { part: 'sect', tab: 'market', seq: 1 },
    });
    const render = (now) => wrap(<Sect />, { ...value, now });
    let tree;
    await act(async () => {
      tree = create(render(BASE_NOW));
    });
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    const requests = () =>
      getSpy.mock.calls.filter(([url]) => url.includes('/sect/market'));
    const listings = tree.root.findByProps({
      'data-testid': 'market-listings',
    });
    expect(textOf(listings)).toContain('2 秒');
    await act(async () => tree.update(render(BASE_NOW + 1)));
    expect(textOf(listings)).toContain('1 秒');
    expect(button('买下').props.disabled).toBe(false);
    expect(button('收下').props.disabled).toBe(false);
    expect(button('撤下')).toBeTruthy();
    expect(requests()).toHaveLength(1);

    await act(async () => tree.update(render(BASE_NOW + 2)));
    expect(button('买下').props.disabled).toBe(true);
    expect(button('收下').props.disabled).toBe(true);
    expect(button('取回').props.disabled).toBe(false);
    expect(button('撤下')).toBeUndefined();
    expect(requests()).toHaveLength(2);
    // 刷新仍返回旧快照，后续秒钟不能重复拉取。
    await act(async () => tree.update(render(BASE_NOW + 3)));
    expect(requests()).toHaveLength(2);
    await act(async () => tree.unmount());
  });

  test('万宝阁 6/6 时禁挂，取回过期单后恢复挂出，晚到的刷新不能占回名额', async () => {
    marketView.mine = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      seller_id: 1,
      goods: 'herb',
      count: 10,
      price: 100,
      expires_at: BASE_NOW + 1 + index * 60,
    }));
    const { value } = makeShell();
    const post = mock(async () => ({
      ...marketView,
      mine: marketView.mine.slice(1),
    }));
    const render = (now) =>
      wrap(
        <Market sect={makeSect()} now={now} busy={false} post={post} />,
        value,
      );
    let tree;
    await act(async () => {
      tree = create(render());
    });
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    expect(textOf(tree.root)).toContain('1 秒后过期');
    expect(button('挂出').props.disabled).toBe(true);

    const refresh = Promise.withResolvers();
    getSpy.mockReturnValueOnce(refresh.promise);
    await act(async () => tree.update(render(BASE_NOW + 1)));
    expect(
      getSpy.mock.calls.filter(([url]) => url.includes('/sect/market')),
    ).toHaveLength(2);
    expect(button('挂出').props.disabled).toBe(true);
    await act(async () => button('取回').props.onClick());
    expect(button('挂出').props.disabled).toBe(false);
    await act(async () =>
      refresh.resolve({ data: { success: true, data: marketView } }),
    );
    expect(button('挂出').props.disabled).toBe(false);
    await act(async () => tree.unmount());
  });

  test('万宝阁支持分类筛选、单价/最新排序切换与快捷定价按钮', async () => {
    getSpy.mockImplementation((url) => {
      if (url.includes('/sect/garden/neighbors')) {
        return Promise.resolve({
          data: { success: true, data: { neighbors: [] } },
        });
      }
      if (url.includes('/sect/market')) {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              self: 1,
              now: BASE_NOW,
              page: 0,
              more: false,
              names: { 2: '青云掌门', 3: '丹霞道友' },
              offers: [],
              listings: [
                {
                  id: 101,
                  seller_id: 2,
                  goods: 'herb',
                  count: 100,
                  price: 300, // 单价 3
                  expires_at: BASE_NOW + 3000,
                },
                {
                  id: 102,
                  seller_id: 3,
                  goods: 'herb',
                  count: 100,
                  price: 150, // 单价 1.5
                  expires_at: BASE_NOW + 1000,
                },
                {
                  id: 103,
                  seller_id: 2,
                  goods: 'pill_qi',
                  count: 2,
                  price: 200,
                  expires_at: BASE_NOW + 5000,
                },
                {
                  id: 104,
                  seller_id: 3,
                  goods: 'rare_zhuguo',
                  count: 1,
                  price: 180,
                  expires_at: BASE_NOW + 2000,
                },
              ],
              mine: [],
              trades: [],
              rules: {
                min_hall: 2,
                ttl: 259200,
                tax_pct: 5,
                max_listings: 5,
                max_price: 999999,
                goods: [
                  { key: 'herb', min: 10, max: 1000 },
                  { key: 'pill_qi', min: 1, max: 20 },
                  { key: 'rare_zhuguo', min: 1, max: 20 },
                ],
              },
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    });

    const { value } = makeShell();
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Market
            sect={makeSect()}
            busy={false}
            post={mock()}
            onSect={mock()}
          />,
          value,
        ),
      );
    });

    const toolbar = tree.root.findByProps({ 'data-testid': 'market-toolbar' });
    const listingsNode = () =>
      tree.root.findByProps({ 'data-testid': 'market-listings' });

    // 切到「丹药」分类后只展示聚气丹挂单
    const pillTab = toolbar
      .findAllByType('button')
      .find((b) => textOf(b) === '丹药');
    await act(async () => {
      pillTab.props.onClick();
    });
    expect(textOf(listingsNode())).toContain('聚气丹');
    expect(textOf(listingsNode())).not.toContain('朱果');

    // 切回「资源」分类并验证单价从低到高排序 vs 最新挂单排序
    const resTab = toolbar
      .findAllByType('button')
      .find((b) => textOf(b) === '资源');
    await act(async () => {
      resTab.props.onClick();
    });
    const textAsc = textOf(listingsNode());
    expect(textAsc.indexOf('150 灵石')).toBeLessThan(
      textAsc.indexOf('300 灵石'),
    );

    const sortBtn = toolbar.findByProps({
      'data-testid': 'market-sort-toggle',
    });
    await act(async () => {
      sortBtn.props.onClick();
    });
    expect(textOf(sortBtn)).toContain('最新挂单');
    const textNewest = textOf(listingsNode());
    expect(textNewest.indexOf('300 灵石')).toBeLessThan(
      textNewest.indexOf('150 灵石'),
    );

    // 快捷定价按钮渲染并能一键设定价格
    const quickBox = tree.root.findByProps({
      'data-testid': 'market-quick-prices',
    });
    const quickMid = quickBox
      .findAllByType('button')
      .find((b) => textOf(b).includes('参考价'));
    expect(quickMid).toBeTruthy();
    await act(async () => {
      quickMid.props.onClick();
    });

    await act(async () => {
      tree.unmount();
    });
  });

  test('论剑六档段位徽章与月度赛季四档里程碑支持一键领取', async () => {
    const { value } = makeShell();
    const onClaim = mock();
    const season = {
      season: '2026-10',
      battles: 12,
      wins: 5,
      peak: 1180,
      claimed: 1,
      rank: { key: 'gold', tier: 3, min_rating: 1150, next_min: 1300 },
      goals: [
        {
          id: 1,
          kind: 'battles',
          target: 5,
          progress: 12,
          reached: true,
          claimed: true,
          reward: { stone: 300, rep: 30 },
        },
        {
          id: 2,
          kind: 'wins',
          target: 5,
          progress: 5,
          reached: true,
          claimed: false,
          reward: { stone: 500, herb: 250, rep: 50 },
          pill: 'qi',
          pill_count: 1,
        },
        {
          id: 3,
          kind: 'battles',
          target: 12,
          progress: 12,
          reached: true,
          claimed: false,
          reward: { stone: 800, ore: 300, rep: 80 },
          pill: 'break',
          pill_count: 1,
        },
        {
          id: 4,
          kind: 'peak',
          target: 1150,
          progress: 1180,
          reached: true,
          claimed: false,
          reward: { stone: 1200, rep: 120 },
          rare: 'zhuguo',
          rare_count: 1,
        },
      ],
    };

    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <>
            <ArenaRankBadge rating={1180} rank={season.rank} />
            <ArenaSeasonTrack season={season} busy={false} onClaim={onClaim} />
          </>,
          value,
        ),
      );
    });
    const hero = tree.root.findByProps({ 'data-testid': 'arena-rank-hero' });
    expect(textOf(hero)).toContain('黄金剑宗');
    expect(textOf(hero)).toContain('1180');

    const track = tree.root.findByProps({
      'data-testid': 'arena-season-track',
    });
    expect(textOf(track)).toContain('月度赛季 · 2026-10');
    expect(textOf(track)).toContain('聚气丹 ×1');
    expect(textOf(track)).toContain('破境丹 ×1');
    expect(textOf(track)).toContain('朱果 ×1');

    const goal2 = track.findByProps({ 'data-testid': 'arena-season-goal-2' });
    const claimBtn = goal2.findByType('button');
    expect(textOf(claimBtn)).toBe('领取');
    await act(async () => {
      claimBtn.props.onClick();
    });
    expect(onClaim).toHaveBeenCalledWith(2);

    await act(async () => {
      tree.unmount();
    });
  });

  test('护山大阵罗盘支持开启/升级、五行阵势切换、冷却提示、满级态与大事记展示', async () => {
    const { value } = makeShell();
    const actMock = mock(() => Promise.resolve(true));

    // 1. 0 级已解锁且资源充足：展示未开启与一键开启按钮，阵势按钮禁用。
    const sect0 = makeSect({
      res: { stone: 2000, herb: 500, ore: 500, rep: 100 },
      grand_array: {
        level: 0,
        max_level: 5,
        min_hall: 3,
        unlocked: true,
        element: 0,
        switch_at: 0,
        switch_cooldown: 3600,
        bonus: {},
        next_cost: { stone: 800, ore: 200, rep: 60 },
        next_bonus: { combat_pct: 5, mission_pct: 2 },
      },
    });
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Overview sect={sect0} now={BASE_NOW} busy={false} act={actMock} />,
          value,
        ),
      );
    });

    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'sect-array-panel' });
    expect(textOf(panel())).toContain('护山大阵');
    expect(textOf(panel())).toContain('未开启');
    expect(
      panel().findByProps({ 'data-testid': 'sect-array-stance-2' }).props
        .disabled,
    ).toBe(true);

    const openBtn = panel().findByProps({
      'data-testid': 'sect-array-upgrade-btn',
    });
    expect(textOf(openBtn)).toContain('开启护山大阵');
    await act(async () => {
      openBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('upgrade_array');

    // 2. 3 级离火炼丹阵（无冷却）：展示实时增益、4 级灵药花费，支持切换阵势与升级。
    const sect3 = makeSect({
      res: { stone: 10000, herb: 1000, ore: 3000, rep: 800 },
      rare: { zhuguo: 3, lingzhi: 0, lotus: 0 },
      grand_array: {
        level: 3,
        max_level: 5,
        min_hall: 3,
        unlocked: true,
        element: 3,
        switch_at: 0,
        switch_cooldown: 3600,
        bonus: { double_pill_pct: 9, alchemy_score: 9 },
        next_cost: {
          stone: 6800,
          ore: 1600,
          rep: 420,
          rare: 'zhuguo',
          rare_n: 2,
        },
        next_bonus: { double_pill_pct: 12, alchemy_score: 12 },
      },
      log: [
        { k: 'grand_array', n: 3, at: BASE_NOW - 120 },
        { k: 'grand_array_stance', n: 3, at: BASE_NOW - 60 },
      ],
    });
    await act(async () => {
      tree.update(
        wrap(
          <Overview sect={sect3} now={BASE_NOW} busy={false} act={actMock} />,
          value,
        ),
      );
    });

    expect(textOf(panel())).toContain('3 / 5 级');
    expect(textOf(panel())).toContain('离火炼丹阵');
    expect(textOf(panel())).toContain('宗门双倍出丹 +9% · 洞府丹室品质 +9');
    expect(textOf(panel())).toContain('朱果 ×2');
    expect(textOf(tree.root)).toContain('宗门护山大阵升至 3 级');
    expect(textOf(tree.root)).toContain('护山大阵切换为「离火炼丹阵」');

    const waterBtn = panel().findByProps({
      'data-testid': 'sect-array-stance-2',
    });
    expect(waterBtn.props.disabled).toBe(false);
    await act(async () => {
      waterBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('switch_array', { element: 2 });

    const upgradeBtn = panel().findByProps({
      'data-testid': 'sect-array-upgrade-btn',
    });
    expect(textOf(upgradeBtn)).toContain('升级护山大阵');
    await act(async () => {
      upgradeBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('upgrade_array');

    // 3. 冷却中：显示冷却倒计时，5 个阵势按钮全部禁用。
    const sectCooldown = {
      ...sect3,
      grand_array: {
        ...sect3.grand_array,
        switch_at: BASE_NOW + 1800,
      },
    };
    await act(async () => {
      tree.update(
        wrap(
          <Overview
            sect={sectCooldown}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });
    expect(
      panel().findByProps({ 'data-testid': 'sect-array-cooldown' }),
    ).toBeTruthy();
    expect(
      panel().findByProps({ 'data-testid': 'sect-array-stance-0' }).props
        .disabled,
    ).toBe(true);

    // 4. 5 级满级：展示圆满徽章，无升级按钮。
    const sectMax = {
      ...sect3,
      grand_array: {
        level: 5,
        max_level: 5,
        min_hall: 3,
        unlocked: true,
        element: 4,
        switch_at: 0,
        switch_cooldown: 3600,
        bonus: { stone_ore_pct: 30, outpost_pct: 20 },
      },
    };
    await act(async () => {
      tree.update(
        wrap(
          <Overview sect={sectMax} now={BASE_NOW} busy={false} act={actMock} />,
          value,
        ),
      );
    });
    expect(textOf(panel())).toContain('护山大阵已臻圆满（5 级）');
    expect(
      panel().findAllByProps({ 'data-testid': 'sect-array-upgrade-btn' }),
    ).toHaveLength(0);

    await act(async () => {
      tree.unmount();
    });
  });

  test('宗门概览展示折叠的晨钟并沿用主角同步回调', () => {
    const syncTravelHero = mock();
    const { value } = makeShell({ syncTravelHero });
    let tree;
    try {
      act(() => {
        tree = create(wrap(<Sect />, value));
      });
      const overview = tree.root.findByProps({ className: 'sc-overview' });
      const toggle = overview.findByProps({ className: 'sc-bell-chime-toggle' });
      expect(toggle.props['aria-expanded']).toBe(false);
      expect(
        overview.findAllByProps({ className: 'sc-bell-chime-ring' }),
      ).toHaveLength(0);
      expect(
        overview
          .findAllByProps({ onRefresh: syncTravelHero })
          .some((node) => node.findAllByType('button').includes(toggle)),
      ).toBe(true);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('护山大阵面板挂载八卦轮转卡片且折叠时不发请求', () => {
    const get = mock();
    const post = mock();
    let tree;
    try {
      act(() => {
        tree = create(
          <I18nextProvider i18n={i18n}>
            <UserContext.Provider value={[]}>
              <SectArrayPanel
                sect={makeSect()}
                now={BASE_NOW}
                busy={false}
                act={mock()}
                get={get}
                post={post}
              />
            </UserContext.Provider>
          </I18nextProvider>,
        );
      });
      const toggle = tree.root.findByProps({ className: 'sc-array-align-toggle' });
      expect(toggle.props['aria-expanded']).toBe(false);
      expect(get).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('弟子佩印徽章与一键赐予佩印条调用 bestow_charm，远征中弟子显示远征状态且不可赐印', async () => {
    const { value } = makeShell();
    const actMock = mock(() => Promise.resolve(true));
    const sect = makeSect({
      res: { stone: 2000, herb: 1000, ore: 1000, rep: 100 },
      charms: [
        { id: 1, key: 'sword', cost: { stone: 300, ore: 120 }, combat_pct: 15 },
        {
          id: 2,
          key: 'armor',
          cost: { stone: 600, ore: 280, herb: 100 },
          combat_pct: 25,
        },
        {
          id: 3,
          key: 'jade',
          cost: { stone: 400, herb: 240, ore: 60 },
          cultivate_pct: 20,
        },
      ],
      expedition: {
        active: {
          site: 'ember_ruin',
          team: [2],
          stage: 1,
          loot: {},
          team_power: 200,
          stage_power: 85,
          bold_chance: 90,
          steady_chance: 98,
        },
        clears: 0,
        runs_today: 1,
        daily_limit: 2,
        min_team: 2,
        max_team: 3,
        max_stage: 3,
        sites: [],
      },
      disciples: [
        {
          id: 1,
          name: [0, 0, 1],
          element: 0,
          talent: 3,
          trait: 'diligent',
          realm: 1,
          layer: 3,
          exp: 40,
          need: 100,
          rate: 20,
          power: 220,
          combat_power: 253,
          job: 'cultivate',
          mission: 0,
          outpost: 0,
          injured: 0,
          break_chance: 0,
          qi_ready: 0,
          generation: 1,
          charm: 1,
        },
        {
          id: 2,
          name: [1, 2, 3],
          element: 1,
          talent: 2,
          trait: 'steady',
          realm: 1,
          layer: 2,
          exp: 20,
          need: 100,
          rate: 0,
          power: 200,
          combat_power: 200,
          job: 'cultivate',
          mission: -1,
          outpost: 0,
          injured: 0,
          break_chance: 0,
          qi_ready: 0,
          generation: 1,
          charm: 0,
        },
      ],
    });

    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Disciples
            sect={sect}
            lineage={null}
            now={BASE_NOW}
            elapsed={0}
            busy={false}
            act={actMock}
            actLineage={mock()}
          />,
          value,
        ),
      );
    });

    // 弟子 1 展示已佩戴的青锋剑印徽章，点击「更换佩印」展开 3 种佩印。
    const badge = tree.root.findByProps({
      'data-testid': 'disciple-charm-badge-1',
    });
    expect(textOf(badge)).toContain('青锋剑印');
    expect(textOf(badge)).toContain('+15% 战力');

    // 远征中弟子 2 显示远征状态，且无赐予佩印按钮。
    expect(textOf(tree.root)).toContain('苍穹远征中 · 焚天古墟');
    expect(
      tree.root.findAllByProps({ 'data-testid': 'disciple-charm-toggle-2' }),
    ).toHaveLength(0);

    const toggleBtn = tree.root.findByProps({
      'data-testid': 'disciple-charm-toggle-1',
    });
    await act(async () => {
      toggleBtn.props.onClick();
    });

    const strip = tree.root.findByProps({
      'data-testid': 'disciple-charm-strip-1',
    });
    expect(textOf(strip)).toContain('玄铁甲印');
    expect(textOf(strip)).toContain('灵玉符印');

    // 已佩戴的剑印按钮禁用；点击灵玉符印触发 bestow_charm。
    expect(
      strip.findByProps({ 'data-testid': 'disciple-charm-btn-1-sword' }).props
        .disabled,
    ).toBe(true);
    const jadeBtn = strip.findByProps({
      'data-testid': 'disciple-charm-btn-1-jade',
    });
    expect(jadeBtn.props.disabled).toBe(false);
    await act(async () => {
      await jadeBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('bestow_charm', {
      id: 1,
      item: 'jade',
    });

    await act(async () => {
      tree.unmount();
    });
  });

  test('Missions 分段切换至苍穹远征：支持选址编队出发及三阶段战术交互', async () => {
    const { value } = makeShell();
    const actMock = mock(() => Promise.resolve(true));

    const sites = [
      {
        key: 'ember_ruin',
        min_hall: 3,
        min_realm: 1,
        power: 85,
        stage_loot: { stone: 180, herb: 90, ore: 60, rep: 15 },
        stage_essence: 12,
        clear_bonus: { stone: 260, herb: 130, ore: 90, rep: 25 },
        clear_essence: 18,
        rare_pool: 'zhuguo',
        rare_pct: 25,
        unlocked: true,
      },
      {
        key: 'frost_palace',
        min_hall: 4,
        min_realm: 2,
        power: 240,
        stage_loot: { stone: 360, herb: 180, ore: 120, rep: 30 },
        stage_essence: 24,
        clear_bonus: { stone: 520, herb: 260, ore: 180, rep: 45 },
        clear_essence: 32,
        rare_pool: 'lingzhi',
        rare_pct: 30,
        unlocked: false,
      },
      {
        key: 'star_isle',
        min_hall: 5,
        min_realm: 3,
        power: 680,
        stage_loot: { stone: 640, herb: 320, ore: 240, rep: 50 },
        stage_essence: 40,
        clear_bonus: { stone: 920, herb: 460, ore: 360, rep: 75 },
        clear_essence: 55,
        rare_pool: 'lotus',
        rare_pct: 35,
        unlocked: false,
      },
    ];

    const idleSect = makeSect({
      disciples: [
        {
          id: 1,
          name: [0, 0, 1],
          element: 0,
          talent: 3,
          trait: 'diligent',
          realm: 1,
          layer: 3,
          exp: 40,
          need: 100,
          rate: 20,
          power: 50,
          combat_power: 60,
          job: 'cultivate',
          mission: 0,
          outpost: 0,
          injured: 0,
          break_chance: 0,
          qi_ready: 0,
          generation: 1,
          charm: 1,
        },
        {
          id: 2,
          name: [1, 2, 3],
          element: 1,
          talent: 3,
          trait: 'lucky',
          realm: 1,
          layer: 4,
          exp: 20,
          need: 100,
          rate: 15,
          power: 55,
          combat_power: 55,
          job: 'cultivate',
          mission: 0,
          outpost: 0,
          injured: 0,
          break_chance: 0,
          qi_ready: 0,
          generation: 1,
          charm: 0,
        },
      ],
      expedition: {
        active: null,
        clears: 2,
        runs_today: 0,
        daily_limit: 2,
        min_team: 2,
        max_team: 3,
        max_stage: 3,
        sites,
      },
    });

    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Missions
            sect={idleSect}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });

    // 切换到「苍穹远征」分段
    const expTab = tree.root.findByProps({
      'data-testid': 'missions-tab-expedition',
    });
    await act(async () => {
      expTab.props.onClick();
      await new Promise((r) => setTimeout(r, 0));
    });

    const panel = tree.root.findByProps({ 'data-testid': 'expedition-panel' });
    expect(textOf(panel)).toContain('焚天古墟');
    expect(textOf(panel)).toContain('北冥冰宫');
    expect(textOf(panel)).toContain('归墟星岛');
    expect(textOf(panel)).toContain('累计通关 2 次');

    // 勾选两名筑基弟子并出发
    const checkboxes = panel.findAllByType('input');
    expect(checkboxes).toHaveLength(2);
    for (const cb of checkboxes) {
      await act(async () => {
        cb.props.onChange({ target: { checked: true } });
      });
    }
    expect(textOf(panel)).toContain('小队战力 115 / 推荐 85');

    const startBtn = panel.findByProps({
      'data-testid': 'expedition-start-btn',
    });
    expect(startBtn.props.disabled).toBe(false);
    await act(async () => {
      await startBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('start_expedition', {
      key: 'ember_ruin',
      team: [1, 2],
    });

    // 切换为进行中的第 2 重远征：校验进度条、累计战利品与 3 个战术按钮
    const activeSect = {
      ...idleSect,
      expedition: {
        ...idleSect.expedition,
        runs_today: 1,
        active: {
          site: 'ember_ruin',
          team: [1, 2],
          stage: 2,
          loot: { stone: 288, herb: 144, ore: 96, rep: 24 },
          essence: 19,
          rare: 'zhuguo',
          log: ['s1_bold_win'],
          started: BASE_NOW - 60,
          team_power: 115,
          stage_power: 106,
          bold_chance: 71,
          steady_chance: 97,
        },
      },
    };
    await act(async () => {
      tree.update(
        wrap(
          <Missions
            sect={activeSect}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });

    const activeBox = tree.root.findByProps({
      'data-testid': 'expedition-active',
    });
    expect(
      textOf(
        activeBox.findByProps({ 'data-testid': 'expedition-stage-badge' }),
      ),
    ).toContain('第 2 / 3 重');
    const spoils = activeBox.findByProps({
      'data-testid': 'expedition-spoils',
    });
    expect(textOf(spoils)).toContain('器魂 +19');
    expect(textOf(spoils)).toContain('朱果 ×1');

    await act(async () => {
      activeBox
        .findByProps({ 'data-testid': 'expedition-btn-bold' })
        .props.onClick();
      activeBox
        .findByProps({ 'data-testid': 'expedition-btn-steady' })
        .props.onClick();
      activeBox
        .findByProps({ 'data-testid': 'expedition-btn-extract' })
        .props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('expedition_step', { option: 'bold' });
    expect(actMock).toHaveBeenCalledWith('expedition_step', {
      option: 'steady',
    });
    expect(actMock).toHaveBeenCalledWith('expedition_step', {
      option: 'extract',
    });

    await act(async () => {
      tree.unmount();
    });
  });

  test('Overview 传递下院快照，收支面板跳过同日心跳并在 UTC 换日撤下旧数据', async () => {
    const { default: Economy } = await import('./SectEconomyPanel');
    const { default: Advisor } = await import('./SectEconomyAdvisorPanel');
    const { value } = makeShell();
    const start = Date.parse('2026-12-31T23:59:58Z') / 1000;
    const sect = makeSect({ now: start, has_outpost: true });
    const outposts = {
      total: { stone: 30 },
      regions: [{ region: 1, level: 3, built: true, rate: { stone: 30 } }],
    };
    const page = (now) =>
      wrap(<Overview sect={sect} outposts={outposts} now={now} />, value);
    const economy = spyOn(Economy, 'type');
    const advisor = spyOn(Advisor, 'type');
    let tree;
    try {
      act(() => {
        tree = create(page(start));
      });
      act(() =>
        tree.root.findByProps({ className: 'sc-economy-toggle' }).props.onClick(),
      );
      act(() =>
        tree.root
          .findByProps({ 'data-testid': 'sect-economy-advisor-toggle' })
          .props.onClick(),
      );
      const report = tree.root.findByProps({
        'data-testid': 'sect-economy-advisor-report',
      });
      expect(textOf(report)).toContain('25%');
      economy.mockClear();
      advisor.mockClear();
      act(() => tree.update(page(start + 1)));
      expect(economy).not.toHaveBeenCalled();
      expect(advisor).not.toHaveBeenCalled();
      act(() => tree.update(page(start + 2)));
      expect(economy).toHaveBeenCalledTimes(1);
      expect(advisor).toHaveBeenCalledTimes(1);
      expect(textOf(report.findByProps({ role: 'status' }))).toBe(
        i18n.t('games.wendao.sectEconomyAdvisor.stale'),
      );
      expect(textOf(report)).not.toContain('25%');
    } finally {
      act(() => tree?.unmount());
      advisor.mockRestore();
      economy.mockRestore();
    }
  });

  test('Overview 将秘卷、库存和换日边界传给典籍顾问，保留原精进动作', async () => {
    const { value } = makeShell();
    const submit = mock(() => Promise.resolve(true));
    const sect = makeSect({
      buildings: [{ key: 'hall', level: 4 }],
      res: { stone: 4500, ore: 1400, rep: 380 },
      rare: { zhuguo: 1 },
      manuals: [
        {
          id: 7,
          name: '青莲剑诀',
          school: 'sword',
          level: 3,
          next_cost: {
            stone: 4500,
            ore: 1400,
            rep: 380,
            rare: 'zhuguo',
            rare_n: 2,
          },
        },
      ],
      tome_study: {
        day: '2023-11-14',
        reset_at: BASE_NOW + 1,
        total_level: 3,
        studied_today: false,
        stone: 18,
        exp: 7,
        milestones: [
          {
            tier: 1,
            required: 3,
            claimed: false,
            claimable: true,
            reward: { stone: 90, herb: 40 },
          },
        ],
      },
    });
    const page = (snapshot, time) =>
      wrap(
        <Overview sect={snapshot} now={time} busy={false} act={submit} />,
        value,
      );
    let tree;
    const byId = (id) => tree.root.findByProps({ 'data-testid': id });
    try {
      await act(async () => {
        tree = create(page(sect, BASE_NOW));
      });
      expect(byId('tome-advisor-toggle').props['aria-expanded']).toBe(false);
      act(() => byId('tome-advisor-toggle').props.onClick());
      expect(textOf(byId('tome-advisor-volume-7'))).toContain('青莲剑诀');
      expect(textOf(byId('tome-advisor-volume-7'))).toContain('朱果 × 2');
      expect(textOf(byId('tome-advisor-volume-7'))).toContain(
        'games.wendao.sectManualAdvisor.short',
      );
      expect(byId('sect-manual-upgrade-7').props.disabled).toBe(true);
      const compact = {
        ...sect,
        tome_study: { ...sect.tome_study, reset_at: undefined },
      };
      const midnight = Date.parse('2023-11-15T00:00:00Z') / 1000;
      act(() => tree.update(page(compact, midnight - 1)));
      expect(textOf(byId('tome-advisor-report'))).toContain(
        'games.wendao.tomeAdvisor.before',
      );
      act(() => tree.update(page(compact, midnight)));
      expect(textOf(byId('tome-advisor-report'))).toContain(
        'games.wendao.tomeAdvisor.expired',
      );
      expect(
        tree.root.findAllByProps({ className: 'sc-tome-daily' }),
      ).toHaveLength(0);
      act(() =>
        tree.update(page({ ...sect, rare: { zhuguo: 2 } }, BASE_NOW + 1)),
      );
      expect(textOf(byId('tome-advisor-report'))).toContain(
        'games.wendao.tomeAdvisor.expired',
      );
      expect(textOf(byId('tome-advisor-volume-7'))).not.toContain(
        'games.wendao.sectManualAdvisor.short',
      );
      expect(submit).not.toHaveBeenCalled();
      expect(byId('sect-manual-upgrade-7').props.disabled).toBe(false);
      await act(async () => {
        await byId('sect-manual-upgrade-7').props.onClick();
      });
      expect(submit.mock.calls).toEqual([
        ['upgrade_manual', { id: 7, expected_level: 3 }],
      ]);
    } finally {
      act(() => tree?.unmount());
    }
  });

  test('研习重数过期时只读刷新宗门，不自动按新重数扣料', async () => {
    const { value } = makeShell();
    value.sectState.sect = makeSect({
      buildings: [{ key: 'hall', level: 4 }],
      res: { stone: 8000, herb: 1000, ore: 3000, rep: 800 },
      manuals: [
        {
          id: 7,
          name: '青莲剑诀',
          school: 'sword',
          level: 2,
          next_cost: { stone: 2400, ore: 800, rep: 240 },
        },
      ],
    });
    const message = '操作已过期，请刷新页面后重新确认';
    postSpy.mockResolvedValueOnce({ data: { success: false, message } });
    let tree;
    await act(async () => {
      tree = create(wrap(<Sect />, value));
    });
    await act(async () => {
      await tree.root
        .findByProps({ 'data-testid': 'sect-manual-upgrade-7' })
        .props.onClick();
    });
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][1]).toMatchObject({
      action: 'upgrade_manual',
      id: 7,
      expected_level: 2,
    });
    expect(value.syncSectState).toHaveBeenCalledTimes(1);
    expect(textOf(tree.root)).toContain(message);
    await act(async () => tree.unmount());
  });

  test('Overview 渲染藏经楼自创秘卷卡片：主殿门槛、编纂新秘卷、研习精进、满重与大事记', async () => {
    const { value } = makeShell();
    const actMock = mock(() => Promise.resolve(true));

    // 1. 主殿 3 级：展示未解锁提示与 5 大流派预览，不渲染编纂表单。
    const lockedSect = makeSect({
      buildings: [
        { key: 'hall', level: 3, cost: { stone: 300 }, blocked: false },
      ],
      manuals: [],
      manual_bonuses: {},
    });
    let tree;
    await act(async () => {
      tree = create(
        wrap(
          <Overview
            sect={lockedSect}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'sect-manual-panel' });
    expect(textOf(panel())).toContain('藏经楼 · 自创镇派秘卷');
    expect(
      panel().findByProps({ 'data-testid': 'sect-manual-locked' }),
    ).toBeTruthy();
    expect(
      panel().findAllByProps({ 'data-testid': 'sect-manual-form' }),
    ).toHaveLength(0);

    // 2. 主殿 4 级 + 已有 1 部剑道秘卷(3 重，待升 4 重需朱果×2)：展示总加成、研习精进与编纂新秘卷表单。
    const activeSect = makeSect({
      res: { stone: 8000, herb: 1000, ore: 3000, rep: 800 },
      rare: { zhuguo: 2, lingzhi: 0, lotus: 0 },
      buildings: [
        { key: 'hall', level: 4, cost: { stone: 600 }, blocked: false },
      ],
      manuals: [
        {
          id: 7,
          name: '青莲剑诀',
          school: 'sword',
          level: 3,
          author: '清风掌门',
          bonus: { combat_pct: 12 },
          next_cost: {
            stone: 4500,
            ore: 1400,
            rep: 380,
            rare: 'zhuguo',
            rare_n: 2,
          },
        },
      ],
      manual_bonuses: { combat_pct: 12 },
      log: [
        { k: 'manual_author', s: 'sword', n: 1, at: BASE_NOW - 120 },
        { k: 'manual_upgrade', s: 'sword', n: 3, at: BASE_NOW - 60 },
      ],
    });
    await act(async () => {
      tree.update(
        wrap(
          <Overview
            sect={activeSect}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });

    expect(
      textOf(panel().findByProps({ 'data-testid': 'sect-manual-count' })),
    ).toContain('1 / 3 部');
    expect(
      textOf(panel().findByProps({ 'data-testid': 'sect-manual-summary' })),
    ).toContain('斗法战力 +12%');
    const card7 = panel().findByProps({ 'data-testid': 'sect-manual-card-7' });
    expect(textOf(card7)).toContain('青莲剑诀');
    expect(textOf(card7)).toContain('清风掌门 撰');
    expect(textOf(card7)).toContain('3 / 5 重');
    expect(textOf(card7)).toContain('朱果 ×2');

    // 大事记文案渲染校验
    expect(textOf(tree.root)).toContain('藏经楼自创镇派剑道秘卷（1 重）');
    expect(textOf(tree.root)).toContain('镇派剑道秘卷研习精进至 3 重');

    // 点击「研习精进」调用 upgrade_manual
    const upBtn = card7.findByProps({ 'data-testid': 'sect-manual-upgrade-7' });
    expect(upBtn.props.disabled).toBe(false);
    await act(async () => {
      upBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('upgrade_manual', {
      id: 7,
      expected_level: 3,
    });

    // 已创的剑道按钮禁用；选择灵道并输入秘卷名号，点击「编纂新秘卷」调用 author_manual
    expect(
      panel().findByProps({ 'data-testid': 'sect-manual-school-sword' }).props
        .disabled,
    ).toBe(true);
    await act(async () => {
      panel()
        .findByProps({ 'data-testid': 'sect-manual-school-spirit' })
        .props.onClick();
    });
    const nameInput = panel().findByType('input');
    // 原生 maxLength 按 UTF-16 码元计数，会将 10 个补充平面汉字截为 5 个。
    expect(nameInput.props.maxLength).toBeUndefined();
    const fullName = '𠮷'.repeat(10);
    await act(async () => {
      nameInput.props.onChange({ target: { value: fullName + '𠮷' } });
    });
    const authorBtn = panel().findByProps({
      'data-testid': 'sect-manual-author-btn',
    });
    expect(textOf(panel())).toContain('11/10');
    expect(authorBtn.props.disabled).toBe(true);
    await act(async () => {
      nameInput.props.onChange({ target: { value: fullName } });
    });
    expect(nameInput.props.value).toBe(fullName);
    expect(textOf(panel())).toContain('10/10');
    expect(authorBtn.props.disabled).toBe(false);
    await act(async () => {
      await authorBtn.props.onClick();
    });
    expect(actMock).toHaveBeenCalledWith('author_manual', {
      name: fullName,
      item: 'spirit',
    });

    // 3. 已有 3 部且含 5 重满级秘卷：隐藏编纂表单，5 重展示「已臻化境（5 重）」。
    const fullSect = {
      ...activeSect,
      manuals: [
        {
          id: 7,
          name: '青莲剑诀',
          school: 'sword',
          level: 5,
          bonus: { combat_pct: 20 },
        },
        {
          id: 8,
          name: '九转丹经',
          school: 'alchemy',
          level: 2,
          bonus: { double_pill_pct: 6, alchemy_score: 4 },
          next_cost: { stone: 2400, ore: 800, rep: 240 },
        },
        {
          id: 9,
          name: '玄冥灵诀',
          school: 'spirit',
          level: 1,
          bonus: { cultivate_pct: 5 },
          next_cost: { stone: 1200, ore: 400, rep: 140 },
        },
      ],
      manual_bonuses: {
        combat_pct: 20,
        double_pill_pct: 6,
        alchemy_score: 4,
        cultivate_pct: 5,
      },
    };
    await act(async () => {
      tree.update(
        wrap(
          <Overview
            sect={fullSect}
            now={BASE_NOW}
            busy={false}
            act={actMock}
          />,
          value,
        ),
      );
    });
    expect(
      panel().findAllByProps({ 'data-testid': 'sect-manual-form' }),
    ).toHaveLength(0);
    expect(
      textOf(panel().findByProps({ 'data-testid': 'sect-manual-card-7' })),
    ).toContain('已臻化境（5 重）');
    expect(
      panel().findAllByProps({ 'data-testid': 'sect-manual-upgrade-7' }),
    ).toHaveLength(0);

    await act(async () => {
      tree.unmount();
    });
  });
});

test('论剑大厅挂接演武，逐秒心跳不重绘，跨日丢弃旧写回并仅同步本日结算', async () => {
  const syncTravelHero = mock();
  const { value } = makeShell({ syncTravelHero });
  const onSettled = mock();
  const onClearError = mock();
  const sect = makeSect();
  const post = async (url, body, send) => {
    const response = await send(url, body, i18n.t);
    return response.data;
  };
  const render = (now) =>
    wrap(
      <Arena
        sect={sect}
        now={now}
        busy={false}
        post={post}
        onSettled={onSettled}
        onClearError={onClearError}
      />,
      value,
    );
  const ok = (data) => ({ data: { success: true, data } });
  const day = '2023-11-14';
  const tomorrow = '2023-11-15';
  const fresh = { day, probes: [], done: false };
  const report = {
    ...fresh,
    done: true,
    enemy: [0, 2, 3],
    counters: [1, 0, 2],
    final: { combo: [1, 0, 2], exact: 3, misplaced: 0 },
    reward: { stone: 68, essence: 9, exp: 50 },
  };
  getSpy
    .mockResolvedValueOnce(ok({ opponents: [], top: [], battles: [] }))
    .mockResolvedValueOnce(ok(fresh))
    .mockResolvedValueOnce(ok({ ...fresh, day: tomorrow }))
    .mockResolvedValueOnce(ok({ ...report, day: tomorrow }));
  let finish;
  postSpy
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(ok({ ...report, day: tomorrow }));
  let tree;
  const drill = () => tree.root.findByProps({ className: 'sc-drill' });
  const confirm = () => drill().findByProps({ className: 'sc-drill-primary' });
  const prepare = async () => {
    await act(async () =>
      drill().findByProps({ className: 'sc-drill-toggle' }).props.onClick(),
    );
    for (const move of report.final.combo) {
      act(() => drill().findByProps({ 'data-move': move }).props.onClick());
    }
    act(() => confirm().props.onClick());
  };
  try {
    await act(async () => {
      tree = create(render(BASE_NOW));
    });
    expect(getSpy).toHaveBeenCalledTimes(1);
    await prepare();
    const props = drill().props;
    act(() => tree.update(render(BASE_NOW + 1)));
    expect(drill().props).toBe(props);
    let posting;
    act(() => {
      posting = confirm().props.onClick();
    });
    const [url, body] = postSpy.mock.calls[0];
    expect(url).toBe('/api/game/wendao/arena-drill/settle');
    expect(body.expected_day).toBe(day);
    expect(body.combo).toEqual(report.final.combo);
    expect(body.request_id.length).toBeGreaterThan(0);
    act(() => tree.update(render(BASE_NOW + 86400)));
    await act(async () => {
      finish(ok(report));
      await posting;
    });
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(onSettled).not.toHaveBeenCalled();
    expect(syncTravelHero).not.toHaveBeenCalled();
    expect(
      drill().findByProps({ className: 'sc-drill-toggle' }).props[
        'aria-expanded'
      ],
    ).toBe(false);
    await prepare();
    await act(async () => confirm().props.onClick());
    expect(postSpy.mock.calls[1][1].expected_day).toBe(tomorrow);
    expect(postSpy.mock.calls[1][1].request_id).not.toBe(body.request_id);
    expect(
      drill().findAllByProps({ className: 'sc-drill-review' }),
    ).toHaveLength(1);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(syncTravelHero).toHaveBeenCalledTimes(1);
    expect(getSpy.mock.calls.slice(1).map(([url]) => url)).toEqual(
      Array(3).fill('/api/game/wendao/arena-drill'),
    );
  } finally {
    act(() => tree?.unmount());
  }
});

test('精简灵田快照保留原田号和操作，顾问不随成熟倒计时重算或代为播种', async () => {
  const { value } = makeShell();
  const action = mock();
  const advisor = await import('./sect_garden_advisor');
  const derive = spyOn(advisor, 'deriveSectGardenAdvisor');
  const snapshot = {
    founded: true,
    now: BASE_NOW,
    buildings: [null, { key: 'field', level: 3 }],
    res: { stone: 25 },
    garden: {
      plots: [
        null,
        {},
        { crop: 'qingcao', ripe: BASE_NOW + 1, waters: Infinity },
        { crop: '__proto__', ripe: BASE_NOW + 2 },
      ],
      crops: [
        null,
        {
          key: 'qingcao',
          field: 1,
          seconds: 3600,
          seed: { stone: 10 },
          yield: { herb: 72 },
        },
      ],
    },
  };
  const page = (sect, now) =>
    wrap(<Garden sect={sect} now={now} busy={false} act={action} />, value);
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot, BASE_NOW));
    });
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    expect(button('全部收获').props.disabled).toBe(true);
    expect(derive).not.toHaveBeenCalled();
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-garden-advisor-toggle' })
        .props.onClick(),
    );
    act(() => tree.update(page({ ...snapshot }, BASE_NOW + 2)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(textOf(tree.root)).not.toMatch(
      /NaN|Infinity|undefined|object Object/,
    );
    expect(action).not.toHaveBeenCalled();
    expect(button('全部收获').props.disabled).toBe(false);
    tree.root
      .findByType('select')
      .props.onChange({ target: { value: 'qingcao' } });
    button('收获').props.onClick();
    button('种满空地').props.onClick();
    button('全部收获').props.onClick();
    expect(action.mock.calls).toEqual([
      ['plant', { index: 1, crop: 'qingcao' }],
      ['harvest', { index: 2 }],
      ['plant_all', { crop: 'qingcao' }],
      ['harvest_all'],
    ]);
    act(() => tree.update(page({ founded: true, garden: null }, BASE_NOW)));
    expect(button('全部收获').props.disabled).toBe(true);
    act(() => tree.update(page({ founded: false }, BASE_NOW)));
    expect(
      tree.root.findAllByProps({ 'data-testid': 'sect-garden-advisor-panel' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('论剑顾问在精简大厅只读切换目标，原有出战勾选和守擂顺序仍用于提交', async () => {
  const { value } = makeShell();
  const sect = {
    disciples: [
      null,
      { id: 1, power: 100, element: 0 },
      { id: 2, power: 200, element: 1, mission: -1 },
      { id: 3, power: 80, element: 4 },
      { id: 4, name: {}, injured: 0 },
    ],
  };
  const data = {
    me: { lineup: [1, 2], rank: { key: 'constructor' } },
    opponents: [
      null,
      { row: { user_id: 7 }, defenders: [{ element: 1, power: 100 }] },
      { row: { user_id: 8 }, defenders: [{ element: 3, power: 100 }] },
    ],
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data } });
  const post = mock(async () => null);
  const page = (now) =>
    wrap(<Arena sect={sect} now={now} busy={false} post={post} />, value);
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const pickers = tree.root.findAllByProps({ className: 'sc-picker' });
    const checks = () => pickers[1].findAllByType('input');
    expect(checks()).toHaveLength(3);
    act(() => checks()[0].props.onChange({ target: { checked: false } }));
    const panel = tree.root.findByProps({
      'data-testid': 'sect-arena-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const choices = panel
      .findByProps({ role: 'group' })
      .findAllByType('button');
    act(() => choices[1].props.onClick());
    const before = panel.props;
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(panel.props).toBe(before);
    expect(choices[1].props['aria-pressed']).toBe(true);
    expect(checks().map((box) => box.props.checked)).toEqual([
      false,
      true,
      true,
    ]);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    await act(async () => button('更新守擂阵容').props.onClick());
    await act(async () => button('挑战').props.onClick());
    expect(post.mock.calls).toEqual([
      ['/api/game/wendao/sect/arena/defense', { team: [1, 2] }],
      ['/api/game/wendao/sect/arena/start', { opponent: 7, team: [3, 4] }],
    ]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('论剑大厅忽略畸形战报和赛季奖励，不能凭损坏的目标或进度发起领取', async () => {
  const { value } = makeShell();
  const invalid = { toString: null };
  const data = {
    self: 10,
    me: { row: { rating: 0 }, rank: { key: 'apex' } },
    opponents: [{ row: { user_id: 1 }, defenders: [null] }],
    season: {
      season: '2026-12',
      battles: Infinity,
      goals: [
        {
          id: 1,
          kind: 'battles',
          target: 5,
          progress: 5,
          reached: true,
          claimed: false,
          rare: '__proto__',
          rare_count: 1,
          reward: { stone: invalid, rep: 30 },
        },
        { id: 2, kind: 'wins', target: 5, progress: -1, reached: true },
        { id: 3, kind: 'battles', target: 12, progress: 1, reached: 'yes' },
        { id: 404, kind: 'peak', target: 1, progress: 1, reached: true },
      ],
    },
    battles: [
      { id: 5, attacker: 10, defender: invalid, attacker_delta: invalid },
    ],
  };
  const sect = {
    disciples: [
      { id: 1, combat_power: invalid, element: 99 },
      { id: 2, power: 12, element: 0 },
    ],
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data } });
  const post = mock(async () => null);
  let tree;
  try {
    await act(async () => {
      tree = create(
        wrap(
          <Arena sect={sect} now={BASE_NOW} busy={false} post={post} />,
          value,
        ),
      );
    });
    const root = tree.root;
    const hero = root.findByProps({ 'data-testid': 'arena-rank-hero' });
    expect(textOf(hero)).toContain('青铜剑徒');
    expect(textOf(hero)).toContain('当前积分 0');
    const track = root.findByProps({ 'data-testid': 'arena-season-track' });
    const ready = track
      .findAllByType('button')
      .filter((b) => !b.props.disabled);
    expect(ready).toHaveLength(1);
    await act(async () => ready[0].props.onClick());
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      '/api/game/wendao/sect/arena/season/claim',
      { goal: 1 },
    ]);
    expect(textOf(root)).not.toMatch(
      /NaN|Infinity|undefined|\[object Object\]|\{\{/,
    );
  } finally {
    act(() => tree?.unmount());
  }
});

test('精简商店快照保留原货品、购买数量和符箓操作，顾问切换不请求或提交', async () => {
  const { default: Shop } = await import('./Shop');
  const { value } = makeShell();
  value.heroState.hero.treasure_shop = {
    day: '2026-12-25',
    version: 1,
    offers: [{ item: 'herb', count: 200, price_stone: 50, bought: false }],
  };
  const info = {
    shop: {
      enabled: true,
      items: [
        null,
        { id: 'constructor', price: 1 },
        { id: 'recruit_order', price: 0.1 },
        { id: 'pill_heal', price: 0.15 },
      ],
    },
  };
  value.heroState.res = { stone: 50 };
  value.heroState.pills = { heal: 96 };
  const sect = { founded: false, res: {}, pills: { heal: 99 } };
  const confirmMock = mock();
  const buy = mock();
  const action = mock();
  const page = (snapshot) =>
    wrap(<Shop info={info} sect={snapshot} act={action} onBuy={buy} />, value, {
      confirmMock,
    });
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    const cards = () =>
      tree.root.findAllByProps({ className: 'game-shop-card' });
    expect(cards()).toHaveLength(1);
    const count = cards()[0].findByType('input');
    act(() => count.props.onChange({ target: { value: '3' } }));
    const panel = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const herb = panel.findByProps({
      'data-testid': 'sect-shop-advisor-item-herb',
    });
    expect(herb.props['data-planned']).toBe(true);
    const choices = panel
      .findByProps({ role: 'group' })
      .findAllByType('button');
    act(() => choices[1].props.onClick());
    expect(count.props.value).toBe(3);
    expect(getSpy).not.toHaveBeenCalled();
    expect(postSpy).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    expect(confirmMock).not.toHaveBeenCalled();
    act(() => cards()[0].findByType('button').props.onClick());
    expect(buy).not.toHaveBeenCalled();
    confirmMock.mock.calls[0][0].onOk();
    expect(buy.mock.calls).toEqual([['pill_heal', 3]]);
    act(() =>
      tree.update(page({ founded: true, items: { recruit_order: 1 } })),
    );
    expect(cards()).toHaveLength(2);
    tree.root
      .findByProps({ className: 'sc-bag' })
      .findByType('button')
      .props.onClick();
    expect(action.mock.calls).toEqual([['item', { item: 'recruit_order' }]]);
    act(() => tree.update(page(null)));
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree?.unmount());
  }
});

test('商店顾问读取站点记账单位和共享余额，心跳保留展开内容，余额变动重算本次上限', async () => {
  const { default: Shop } = await import('./Shop');
  const { StatusContext } = await import('../../../context/Status');
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const { value } = makeShell();
  const status = [{ status: { quota_per_unit: 7 } }];
  const info = {
    balance: 50,
    shop: {
      enabled: true,
      items: [{ id: 'pill_heal', price: 0.1428571428571429 }],
    },
  };
  const page = (now, balance) =>
    wrap(
      <StatusContext.Provider value={status}>
        <I18nextProvider i18n={language}>
          <Shop info={info} sect={{ pills: value.sectState.sect.pills, now }} />
        </I18nextProvider>
      </StatusContext.Provider>,
      { ...value, now, info: { ...value.info, balance } },
    );
  let tree;
  try {
    act(() => {
      tree = create(page(BASE_NOW, 0.4285714285714286));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-report',
    });
    expect(textOf(report)).toContain('持有 0.4285714285714286 游戏币');
    expect(textOf(report)).toContain('本次最多 3 件');
    const before = report.props;
    act(() => tree.update(page(BASE_NOW + 1, 0.4285714285714286)));
    expect(report.props).toBe(before);
    act(() => tree.update(page(BASE_NOW + 2, 0)));
    expect(textOf(report)).toContain('还差 0.1428571428571429 游戏币');
    expect(textOf(report)).toContain('本次最多 0 件');
    act(() => tree.update(page(BASE_NOW + 3, 20)));
    expect(textOf(report)).toContain('本次最多 20 件');
  } finally {
    act(() => tree?.unmount());
  }
});

test('上交逐项舍去零头，仍提交原数量；入门试炼只提交所选宗门，不带任务日期', async () => {
  const { value } = makeShell();
  const actPath = mock(() => true);
  const rules = {
    ...value.info.sect.path,
    donate_rate: { stone: 20, herb: 10, ore: 5 },
    sects: [{ id: 'tianjian' }, { id: 'jingang' }],
  };
  const book = { day: '2026-12-25', trials: { tianjian: 5, jingang: 4 } };
  getSpy.mockResolvedValue({ data: { success: true, data: { book } } });
  postSpy.mockResolvedValueOnce({ data: { success: false, message: '过期' } });
  const page = (standing) =>
    wrap(
      <PathPanel
        rules={rules}
        standing={standing}
        sect={{ now: BASE_NOW, res: { stone: 1000, herb: 100, ore: 50 } }}
        now={BASE_NOW}
        actPath={actPath}
      />,
      value,
    );
  let tree;
  const buttons = (label) =>
    tree.root.findAllByType('button').filter((b) => textOf(b) === label);
  try {
    await act(async () => {
      tree = create(
        page({ identity: 'disciple', realm: 2, path: { sect: 'jingang' } }),
      );
    });
    const inputs = tree.root.findAllByType('input');
    act(() => {
      [39, 29, 14].forEach((value, i) =>
        inputs[i].props.onChange({ target: { value } }),
      );
    });
    expect(textOf(tree.root)).toContain('折合 5 贡献');
    await act(async () => buttons('上交')[0].props.onClick());
    expect(actPath.mock.calls).toEqual([
      ['donate', { stone: 39, herb: 29, ore: 14 }],
    ]);
    await act(async () => {
      tree.update(
        page({
          identity: 'loose',
          realm: 2,
          path: { left: BASE_NOW - 604800 },
        }),
      );
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-path-advisor-toggle' })
        .props.onClick(),
    );
    const trials = buttons('入门试炼');
    expect(trials.map((b) => !!b.props.disabled)).toEqual([true, false]);
    await act(async () => trials[1].props.onClick());
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/duel/start');
    expect(postSpy.mock.calls[0][1]).toEqual({
      kind: 'trial',
      id: 'jingang',
      request_id: expect.any(String),
    });
  } finally {
    act(() => tree?.unmount());
  }
});

test('精简的身份快照不显示无效数值，缺失限次或门槛不能放行，已完成的功课仍按原下标领取', async () => {
  const { value } = makeShell();
  const actDaily = mock();
  const day = '2026-12-25';
  const book = {
    day,
    trials: { taixu: NaN },
    tasks: [{ id: 't1', kind: 'task', tier: 1, region: 0, tries: Infinity }],
    open: [true],
  };
  getSpy.mockResolvedValue({ data: { success: true, data: { book } } });
  const rules = {
    sects: [{ id: 'taixu', perk: 'insight' }],
    found_realm: 1,
    rank_merit: [0, 300, 1200, 4000, 9999],
    rank_realm: [0, 1, 2, 3, 4],
    rank_stipend: [null, null, null, { stone: Infinity }],
    donate_rate: { stone: Infinity },
  };
  const daily = {
    day,
    tasks: [
      { key: 'water', need: 2, have: 0, claimed: false },
      { key: 'journey', need: 2, have: 2, claimed: false },
    ],
    chest: false,
  };
  const page = (standing) =>
    wrap(
      <PathPanel
        rules={rules}
        sect={{ daily, res: { stone: 2000 } }}
        standing={standing}
        now={BASE_NOW}
        act={actDaily}
      />,
      value,
    );
  let tree;
  const button = (label) =>
    tree.root.findAllByType('button').find((b) => textOf(b) === label);
  try {
    await act(async () => {
      tree = create(page({ identity: 'loose', realm: 3 }));
    });
    expect(textOf(tree.root)).not.toMatch(/NaN|Infinity|undefined|\{\{/);
    expect(button('开宗立派').props.disabled).toBe(true);
    expect(button('入门试炼').props.disabled).toBe(true);
    act(() => button('领取').props.onClick());
    expect(actDaily.mock.calls).toEqual([['daily_claim', { index: 1 }]]);
    await act(async () => {
      tree.update(
        page({
          identity: 'disciple',
          realm: 3,
          path: { sect: 'taixu', rank: 3, merit: Infinity, earned: NaN },
        }),
      );
    });
    expect(textOf(tree.root)).toContain('已是长老');
    expect(textOf(tree.root)).not.toMatch(/NaN|Infinity|undefined|\{\{|晋升/);
    expect(button('接下')?.props.disabled ?? true).toBe(true);
    expect(button('上交').props.disabled).toBe(true);
  } finally {
    act(() => tree?.unmount());
  }
});

test('宗门任务列表和契约顾问共用一次快照，异常报价不接取，跨日停用', async () => {
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const day = '2026-12-29';
  const reset = Date.parse(day + 'T16:00:00Z') / 1000;
  const { value } = makeShell();
  const task = {
    id: 't1',
    kind: 'task',
    region: 0,
    tier: 3,
    tries: 1,
    merit: 90,
    reward: { stone: 30 },
  };
  const broken = mock(() => {
    throw Error('bad reward');
  });
  const deadline = mock(() => reset);
  const tasks = mock(() =>
    Object.freeze([
      task,
      Object.defineProperty({ ...task, id: 't2' }, 'reward', { get: broken }),
    ]),
  );
  const book = Object.freeze(
    Object.defineProperty({ day, open: [true] }, 'tasks', { get: tasks }),
  );
  getSpy.mockResolvedValueOnce({ data: { success: true, data: { book } } });
  const sect = {
    founded: false,
    res: {},
    daily: Object.defineProperty({ day }, 'reset_at', { get: deadline }),
  };
  const page = (now) =>
    wrap(
      <I18nextProvider i18n={language}>
        <PathPanel
          rules={value.info.sect.path}
          sect={sect}
          standing={{
            identity: 'disciple',
            realm: 0,
            path: { sect: 'tianjian' },
          }}
          now={now}
          busy={false}
        />
      </I18nextProvider>,
      { ...value, now },
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(reset - 1));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'contracts-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'contracts-advisor-report',
    });
    expect(textOf(report)).toContain('每波约 30 贡献');
    expect(textOf(report)).toContain('仅剩一次');
    const actions = tree.root.findAllByProps({ className: 'dl-accept' });
    expect(actions.map((b) => b.props.disabled)).toEqual([false, true]);
    act(() => tree.update(page(reset)));
    expect(actions.map((b) => b.props.disabled)).toEqual([true, true]);
    expect(textOf(report)).toContain('榜单已过期');
    expect(postSpy).not.toHaveBeenCalled();
    for (const read of [tasks, broken, deadline])
      expect(read).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('道途顾问在精简契约上只读排序，不改变原接取顺序、日期或领取参数', async () => {
  const { value } = makeShell();
  const actPath = mock();
  const day = '2026-12-25';
  const task = {
    id: 't1',
    kind: 'task',
    region: 0,
    tier: 1,
    tries: 2,
    merit: 30,
    reward: { stone: 10 },
  };
  const book = {
    day,
    open: [true],
    tasks: [
      task,
      null,
      { ...task, id: 't3', tier: 3, merit: 90, reward: { stone: 30 } },
    ],
    arms: { weapons: null },
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: { book } } });
  postSpy.mockResolvedValueOnce({ data: { success: false, message: '过期' } });
  const rules = { sects: [null, { id: 'tianjian' }] };
  const page = (now) =>
    wrap(
      <PathPanel
        rules={rules}
        sect={{ founded: false, res: {} }}
        standing={{
          identity: 'disciple',
          realm: 0,
          path: { sect: 'tianjian' },
          stipend_ready: true,
        }}
        now={now}
        actPath={actPath}
      />,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'sect-path-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const before = panel.props;
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(panel.props).toBe(before);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).not.toHaveBeenCalled();
    expect(actPath).not.toHaveBeenCalled();
    expect(textOf(panel.findAllByType('li')[0])).toContain('斩首');
    const buttons = (name) =>
      tree.root.findAllByType('button').filter((b) => textOf(b) === name);
    act(() => buttons('领取')[0].props.onClick());
    expect(actPath.mock.calls).toEqual([['stipend']]);
    expect(buttons('接下')).toHaveLength(2);
    await act(async () => buttons('接下')[0].props.onClick());
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/duel/start');
    expect(postSpy.mock.calls[0][1]).toEqual({
      day,
      kind: 'task',
      id: 't1',
      request_id: expect.any(String),
    });
  } finally {
    act(() => tree?.unmount());
  }
});

test('总览精简快照可展开营造顾问，原建造、升级按钮仍按原参数派发', async () => {
  const { value } = makeShell();
  const action = mock();
  const page = (buildings, busy = false, now = BASE_NOW) =>
    wrap(
      <Overview
        sect={makeSect({ buildings })}
        now={now}
        busy={busy}
        act={action}
      />,
      value,
    );
  const buildings = [
    { key: 'hall', level: 1, cost: { stone: 300 } },
    { key: 'mine', level: 0, cost: { stone: 120 } },
    { key: 'field', level: 1, cost: { stone: 117 }, blocked: true },
  ];
  let tree;
  try {
    await act(async () => {
      tree = create(page(buildings));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const plan = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-report',
    });
    expect(plan.findAllByType('li')).toHaveLength(3);
    const tabs = plan.findByProps({ role: 'group' }).findAllByType('button');
    act(() => tabs[1].props.onClick());
    const paybackProps = plan.props;
    act(() => tree.update(page(buildings, false, BASE_NOW + 1)));
    expect(plan.props).toBe(paybackProps);
    expect(tabs[1].props['aria-pressed']).toBe(true);
    act(() => tabs[2].props.onClick());
    expect(getSpy).not.toHaveBeenCalled();
    expect(postSpy).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    const controls = tree.root
      .findByProps({ className: 'sc-buildings' })
      .findAllByType('button');
    expect(controls.map(textOf)).toEqual(['升级', '建造', '升级']);
    expect(controls.map((button) => button.props.disabled)).toEqual([
      false,
      false,
      true,
    ]);
    act(() => controls[0].props.onClick());
    act(() => controls[1].props.onClick());
    expect(action.mock.calls).toEqual([
      ['upgrade', { building: 'hall' }],
      ['upgrade', { building: 'mine' }],
    ]);
    act(() => tree.update(page(buildings, true)));
    expect(controls.every((button) => button.props.disabled)).toBe(true);
    act(() => tree.update(page([null, { key: 'future' }, ...buildings])));
    expect(
      tree.root.findAllByProps({ className: 'sc-buildings' }),
    ).toHaveLength(0);
    const fallback = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-toggle',
    });
    act(() => fallback.props.onClick());
    expect(
      tree.root.findByProps({
        'data-testid': 'sect-build-advisor-mine',
      }).props['data-status'],
    ).toBe('ready');
    for (const level of [-1, NaN, Infinity]) {
      act(() => tree.update(page([{ key: 'hall', level }, buildings[1]])));
      expect(
        tree.root.findAllByProps({ className: 'sc-buildings' }),
      ).toHaveLength(0);
      expect(
        tree.root.findByProps({
          'data-testid': 'sect-build-advisor-mine',
        }).props['data-status'],
      ).toBe('unknown');
    }
    expect(action).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
  }
});

test('功课顾问沿用道途契约与库存，切换折算不发请求，原功课领取下标不变', async () => {
  const { value } = makeShell();
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const day = '2023-11-14';
  const book = {
    day,
    tasks: [
      {
        id: 't1',
        kind: 'task',
        region: 0,
        tier: 3,
        tries: 1,
        merit: 90,
        reward: { stone: 30 },
      },
    ],
    bounties: [],
    open: [true],
    spar_wins: 3,
  };
  const sect = {
    now: BASE_NOW,
    res: { stone: 39, herb: 29, ore: 14 },
    daily: {
      day,
      tasks: [
        { key: 'sect', have: 0, need: 1, claimed: false },
        { key: 'water', have: 2, need: 2, claimed: false },
      ],
      reward: { stone: 60, herb: 30, rep: 2 },
      chest: false,
      streak: 6,
      streak_bonus: 7,
    },
  };
  const rules = {
    ...value.info.sect.path,
    daily_merit: 20,
    donate_rate: { stone: 20, herb: 10, ore: 5 },
    sects: [{ id: 'tianjian' }],
  };
  getSpy.mockResolvedValue({ data: { success: true, data: { book } } });
  const dailyAction = mock();
  let tree;
  try {
    await act(async () => {
      tree = create(
        wrap(
          <I18nextProvider i18n={language}>
            <PathPanel
              sect={sect}
              rules={rules}
              standing={{
                identity: 'disciple',
                realm: 1,
                path: { sect: 'tianjian' },
              }}
              now={BASE_NOW}
              act={dailyAction}
            />
          </I18nextProvider>,
          value,
        ),
      );
    });
    const panel = tree.root.findByType(DailyPanel);
    const byId = (id) =>
      panel.findByProps({ 'data-testid': 'sect-daily-advisor-' + id });
    expect(byId('toggle').props['aria-expanded']).toBe(false);
    act(() => byId('toggle').props.onClick());
    expect(textOf(byId('report'))).toContain('贡献 +130');
    act(() => byId('stock').props.onClick());
    expect(textOf(byId('report'))).toContain('当前库存最多可换 5 贡献');
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).not.toHaveBeenCalled();
    expect(dailyAction).not.toHaveBeenCalled();
    act(() =>
      panel
        .findAllByType('button')
        .find((b) => textOf(b) === '领取')
        .props.onClick(),
    );
    expect(dailyAction.mock.calls).toEqual([['daily_claim', { index: 1 }]]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('功课跨日只重载一次道途契约，UTC 换日先撤下旧演武，原功课不提前失效', async () => {
  const day = '2023-11-14';
  const next = '2023-11-15';
  const utc = Date.parse(next) / 1000;
  const reset = utc + 3600;
  const { value } = makeShell({
    heroState: {
      hero: {
        layer: 1,
        spar_bounty: {
          day,
          claimed: false,
          style: 'sword',
          omens: ['ember', 'jade', 'star'],
        },
      },
    },
  });
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  for (const date of [day, next]) {
    const book = { day: date, tasks: [], bounties: [], spar_wins: 0 };
    getSpy.mockResolvedValueOnce({ data: { success: true, data: { book } } });
  }
  const page = (time, date) =>
    wrap(
      <I18nextProvider i18n={language}>
        <PathPanel
          rules={value.info.sect.path}
          sect={{
            now: date === day ? BASE_NOW : reset,
            daily: {
              day: date,
              reset_at: date === day ? reset : reset + 86400,
              tasks: [{ key: 'water', have: 2, need: 2, claimed: false }],
              reward: { stone: 60, herb: 30, rep: 2 },
              chest: false,
              streak: 0,
              streak_bonus: 7,
            },
            res: {},
          }}
          standing={{
            identity: 'disciple',
            realm: 1,
            path: { sect: 'tianjian' },
            stipend_ready: false,
          }}
          now={time}
        />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(utc - 1, day));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'sect-daily-advisor-' + id });
    const path = tree.root.findByProps({
      'data-testid': 'sect-path-advisor-panel',
    });
    act(() => path.findByType('button').props.onClick());
    act(() => byId('toggle').props.onClick());
    expect(textOf(byId('report'))).toContain('3 胜可得');
    expect(textOf(path)).toContain(day + ' UTC');
    act(() => tree.update(page(utc, day)));
    expect(textOf(path)).not.toContain(day + ' UTC');
    expect(textOf(byId('report'))).not.toContain('3 胜可得');
    expect(textOf(byId('report'))).toContain('贡献 +10');
    expect(getSpy).toHaveBeenCalledTimes(1);
    await act(async () => tree.update(page(reset, next)));
    act(() => tree.update(page(reset + 1, next)));
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(textOf(byId('report'))).toContain('贡献 +10');
    expect(postSpy).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});

test('仙盟精简战况下镇魔顾问跟随选人，心跳保持快照，讨伐和领取仍发送原参数', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { gamePostOnce } = await import('../common/api');
  const { value } = makeShell();
  const sect = value.sectState.sect;
  sect.daily = { ...sect.daily, day: '2026-12-28', reset_at: BASE_NOW + 5 };
  sect.disciples = [
    ...sect.disciples,
    { ...sect.disciples[0], id: 3, power: 300, injured: BASE_NOW + 2 },
  ];
  const view = {
    day: '2026-12-28',
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { attack_day: '', pending_stone: 10 },
    members: [],
    names: {},
    rules: { max_level: 5, bonus_per_level: 0.03 },
    banquet: {
      day: '2026-12-28',
      count: 2,
      toasted: false,
      claimable: false,
      tea: { stone: 80, herb: 20, rep: 8 },
      tiers: [
        { target: 3, reward: { stone: 60, herb: 15, rep: 6 } },
        { target: 5, reward: { stone: 100, herb: 25, rep: 10 } },
        { target: 8, reward: { stone: 160, herb: 40, rep: 16 } },
      ],
      guests: [],
    },
    boss: { level: 1, kind: 'iron_shell', hp: 5000, max_hp: 5000 },
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const post = mock(async () => view);
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (now) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={sect} now={now} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'alliance-boss-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'alliance-boss-advisor-report' });
    const before = report().props;
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(report().props).toBe(before);
    const picker = tree.root.findByProps({ className: 'sc-picker' });
    expect(picker.findAllByType('input')).toHaveLength(2);
    act(() =>
      picker
        .findAllByType('input')[0]
        .props.onChange({ target: { checked: false } }),
    );
    expect(report().props).not.toBe(before);
    expect(textOf(report())).toContain('本阵单击 1,440–1,760');
    act(() => tree.update(page(BASE_NOW + 2)));
    expect(
      picker.findAllByType('input').map((node) => node.props.checked),
    ).toEqual([false, false, true]);
    expect(textOf(report())).toContain('单击期望提高 2,400');
    const recovered = report().props;
    act(() => tree.update(page(BASE_NOW + 3)));
    expect(report().props).toBe(recovered);
    expect(post).not.toHaveBeenCalled();
    expect(getSpy).toHaveBeenCalledTimes(1);
    const button = (label) =>
      tree.root.findAllByType('button').find((node) => textOf(node) === label);
    await act(async () => button('讨伐妖王').props.onClick());
    await act(async () => button('领取').props.onClick());
    expect(post.mock.calls).toEqual([
      ['/api/game/wendao/sect/alliance/attack', { team: [2] }, gamePostOnce],
      ['/api/game/wendao/sect/alliance/claim', {}, gamePostOnce],
    ]);
    const banquetToggle = tree.root.findByProps({
      'data-testid': 'banquet-advisor-toggle',
    });
    expect(banquetToggle.props['aria-expanded']).toBe(false);
    act(() => banquetToggle.props.onClick());
    const banquetReport = () =>
      tree.root.findByProps({ 'data-testid': 'banquet-advisor-report' });
    const active = banquetReport().props;
    expect(textOf(banquetReport())).toContain('灵石 +140');
    act(() => tree.update(page(BASE_NOW + 4)));
    expect(banquetReport().props).toBe(active);
    act(() => tree.update(page(BASE_NOW + 5)));
    expect(textOf(banquetReport())).toContain('行动前先刷新仙盟页面');
    expect(
      tree.root.findByProps({ className: 'sc-banquet-action' }).props.disabled,
    ).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
  }
});

test('弟子堂授业顾问不替换传功选项、普通招募位置或亲传候选摘要', async () => {
  const { Select } = await import('@douyinfe/semi-ui');
  const action = mock();
  const recruit = mock();
  const { value } = makeShell();
  const candidate = {
    name: [2, 3, 4],
    element: 0,
    talent: 2,
    trait: 'lucky',
    layer: 1,
    power: 60,
    sum: 'candidate-2',
    cost: { stone: 100 },
  };
  const sect = makeSect({
    disciples: [{ ...makeSect().disciples[0], realm: 2, need: 2240 }],
    recruits: [null, candidate],
    mentor_teaching: {
      day: '2023-11-14',
      reset_at: 1700006400,
      taught_today: false,
      preview: {
        dao_exp: 300,
        exp: 80,
        insight_max: 10,
        morale_hours: 24,
        relief_minutes: 30,
        stone: 30,
        herb: 12,
      },
    },
  });
  const lineage = {
    teachers: [{ id: 1, students: [] }],
    slots: 2,
    min_realm: 2,
    bonus_pct: 15,
    busy: [],
  };
  const page = (snapshot, now) =>
    wrap(
      <Disciples
        sect={snapshot}
        lineage={lineage}
        now={now}
        busy={false}
        act={action}
        actLineage={recruit}
      />,
      value,
    );
  let tree;
  try {
    act(() => {
      tree = create(page(sect, BASE_NOW));
    });
    const form = tree.root.findByProps({ className: 'sc-mentor' });
    const toggle = form.findByProps({ 'data-testid': 'mentor-advisor-toggle' });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() =>
      form.findByType('select').props.onChange({ target: { value: '1' } }),
    );
    act(() => form.findByProps({ value: 'craft' }).props.onChange());
    act(() => toggle.props.onClick());
    const panel = form.findByProps({ 'data-testid': 'mentor-advisor-report' });
    const before = panel.props;
    const overview = tree.root.findByProps({
      'data-testid': 'lineage-advisor-toggle',
    });
    act(() => overview.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'lineage-advisor-report',
    });
    const reportBefore = report.props;
    expect(textOf(report)).toContain('games.wendao.lineageAdvisor.extend');
    act(() => tree.update(page(sect, BASE_NOW + 1)));
    expect(panel.props).toBe(before);
    expect(report.props).toBe(reportBefore);
    expect(form.findByProps({ value: 'craft' }).props.checked).toBe(true);
    expect(action).not.toHaveBeenCalled();
    expect(recruit).not.toHaveBeenCalled();
    act(() =>
      form.findByProps({ className: 'sc-mentor-teach' }).props.onClick(),
    );
    const card = tree.root.findByProps({ className: 'sc-recruit' });
    act(() => card.findByType(Select).props.onChange(1));
    const buttons = card.findAllByType('button');
    act(() => buttons.find((b) => textOf(b) === '收为弟子').props.onClick());
    act(() => buttons.find((b) => textOf(b) === '收为亲传').props.onClick());
    expect(action.mock.calls).toEqual([
      [
        'mentor_teach',
        { disciple: 1, style: 'craft', expected_day: '2023-11-14' },
      ],
      ['recruit', { index: 1 }],
    ]);
    expect(recruit.mock.calls).toEqual([
      ['recruit', { index: 1, teacher: 1, candidate_sum: candidate.sum }],
    ]);
    // A sect-only refresh may arrive before the teacher list is refreshed.
    const student = {
      ...makeSect().disciples[1],
      realm: 2,
      teacher_id: 1,
      generation: 2,
      teaching_pct: 0,
    };
    const disciples = [
      ...sect.disciples,
      student,
      { ...student, id: 3, realm: 1 },
    ];
    act(() => tree.update(page({ ...sect, disciples }, BASE_NOW + 2)));
    expect(card.findByType(Select).props.optionList).toEqual([]);
    expect(buttons.find((b) => textOf(b) === '收为亲传').props.disabled).toBe(
      true,
    );
    act(() => tree.update(page(sect, sect.mentor_teaching.reset_at)));
    expect(
      tree.root.findAllByProps({ 'data-testid': 'mentor-advisor-panel' }),
    ).toHaveLength(0);
    act(() => tree.update(page(makeSect(), BASE_NOW)));
    expect(tree.root.findAllByProps({ className: 'sc-mentor' })).toHaveLength(
      0,
    );
  } finally {
    act(() => tree?.unmount());
  }
});

test('精简仙盟星盘按 UTC 周期提示，原注灵与领奖参数不变，跨日只提示刷新', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { gamePostOnce } = await import('../common/api');
  const { value } = makeShell();
  const sect = value.sectState.sect;
  const day = '2023-11-14';
  const week = '2023-W46';
  const astrolabe = {
    day,
    week,
    points: 2,
    tiers: [{ target: 3, reached: false, claimed: false }],
  };
  const view = {
    day: '2023-11-13',
    week,
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { contribution: 5 },
    members: [],
    names: {},
    rules: { max_level: 5, bonus_per_level: 0.03 },
    boss: { level: 1, hp: 0, max_hp: 100 },
    astrolabe,
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const infused = {
    ...astrolabe,
    points: 3,
    participated: true,
    infused: true,
    tiers: [{ target: 3, reached: true, claimable: true, claimed: false }],
  };
  const post = mock()
    .mockResolvedValueOnce({
      alliance_id: 7,
      astrolabe: infused,
      member_contribution: 11,
    })
    .mockResolvedValueOnce({
      alliance_id: 7,
      astrolabe: {
        ...infused,
        tiers: [{ target: 3, reached: true, claimable: false, claimed: true }],
      },
      member_contribution: 21,
    });
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (now) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={sect} now={now} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'astrolabe-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'astrolabe-advisor-report' });
    const before = report().props;
    expect(textOf(report())).toContain('还差 1 点，需 1 人次注灵');
    expect(textOf(report())).toContain('贡献 21');
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(report().props).toBe(before);
    expect(post).not.toHaveBeenCalled();

    const button = (name) =>
      tree.root.findByProps({ className: 'sc-astrolabe-' + name });
    await act(async () => button('action').props.onClick());
    expect(textOf(report())).toContain('今日剩 0 次');
    expect(textOf(report())).toContain('领完可领的 1 份星辉礼');
    expect(button('claim').props.disabled).toBe(false);
    await act(async () => button('claim').props.onClick());
    expect(textOf(report())).toContain('已领取');
    expect(textOf(report())).not.toContain('今天预计还可得');
    expect(button('claim').props.disabled).toBe(true);
    const path = '/api/game/wendao/sect/alliance/astrolabe';
    expect(post.mock.calls).toEqual([
      [
        path + '/infuse',
        { expected_day: day, expected_week: week },
        gamePostOnce,
      ],
      [path + '/claim', { expected_week: week, tier: 0 }, gamePostOnce],
    ]);
    act(() => tree.update(page(BASE_NOW + 86400)));
    expect(textOf(report())).toContain('请刷新星盘');
    expect(textOf(report())).not.toContain('今日剩');
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
  }
});

test('仙盟精简榜单展开后心跳零重绘，阵容与库存变化刷新，领取保留原请求参数', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { default: AllianceBountyPanel } =
    await import('./AllianceBountyPanel');
  const { gamePostOnce } = await import('../common/api');
  const { value } = makeShell();
  const sect = value.sectState.sect;
  const view = {
    day: '2026-12-30',
    week: '2026-W53',
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { attack_day: '' },
    rules: { max_level: 5, bonus_per_level: 0.03 },
    boss: { level: 1, hp: 5000, max_hp: 5000 },
    bounty_week: '2026-W53',
    bounty_active: true,
    bounties: [
      { index: 2, progress: 5 },
      { kind: 'donate', progress: 3 },
      { index: 1, progress: 6, completed: true, claimable: true },
    ],
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const post = mock(async () => ({
    ...view,
    bounties: [],
    boss: null,
    member: null,
    rules: null,
  }));
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const stock = { ...sect, res: { stone: 1 } };
  const page = (time, data = stock) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={data} now={time} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const panel = tree.root.findByType(AllianceBountyPanel);
    const toggle = panel.findByProps({
      'data-testid': 'bounty-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      panel.findByProps({ 'data-testid': 'bounty-advisor-report' });
    expect(textOf(report())).toContain('讨伐妖王还差 1 次');
    expect(textOf(report())).toContain('分 1 次捐献灵石');
    expect(textOf(report())).toContain('可领 1 项悬赏，共计贡献 +20');
    const before = report().props;
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(report().props).toBe(before);
    const picker = tree.root.findByProps({ className: 'sc-picker' });
    for (const checkbox of picker.findAllByType('input')) {
      if (checkbox.props.checked)
        act(() => checkbox.props.onChange({ target: { checked: false } }));
    }
    expect(textOf(report())).not.toContain('每日限一次');
    act(() => tree.update(page(BASE_NOW + 2, { ...stock, res: { ore: 4 } })));
    expect(textOf(report())).toContain('分 3 次捐献玄铁');
    expect(textOf(report())).toContain('捐献还差 3 次');
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
    const claim = panel
      .findAllByType('button')
      .find((node) => textOf(node) === '领取' && !node.props.disabled);
    await act(async () => claim.props.onClick());
    expect(post.mock.calls).toEqual([
      [
        '/api/game/wendao/sect/alliance/bounty/claim',
        { bounty_index: 1, expected_week: '2026-W53' },
        gamePostOnce,
      ],
    ]);
    expect(textOf(report())).toContain('暂无可用的悬赏数据');
  } finally {
    act(() => tree?.unmount());
  }
});

test('仙盟宝库沿用跨盟配额，普通心跳不重绘，服务器周一零点停用旧计划', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { default: Guide } = await import('./AllianceVaultGuide');
  const { default: Panel } = await import('./AllianceVaultAdvisorPanel');
  const advisor = await import('./alliance_vault_advisor');
  const { value } = makeShell();
  // Monday midnight on a UTC+8 server, still Sunday in UTC.
  const midnight = Date.UTC(2027, 0, 3, 16) / 1000;
  const sect = makeSect({
    pills: { qi: 93 },
    daily: { day: '2027-01-03', reset_at: midnight },
  });
  const view = {
    self: 1,
    day: '2027-01-03',
    week: '2026-W53',
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { contribution: 150 },
    members: [],
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 0, max_hp: 100 },
    vault: [
      {
        id: 'vault_qi',
        kind: 'pill',
        item: 'qi',
        amount: 2,
        cost: 50,
        weekly_limit: 3,
        bought: 0,
        remaining: 3,
        unlocked: true,
      },
    ],
    vault_bought: { vault_qi: 2 },
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const post = mock();
  const page = (now, data = sect) =>
    wrap(<Alliance sect={data} now={now} post={post} />, value);
  const guide = spyOn(Guide, 'type');
  const render = spyOn(Panel, 'type');
  const derive = spyOn(advisor, 'deriveAllianceVaultAdvisor');
  let tree;
  try {
    await act(async () => {
      tree = create(page(midnight - 3));
    });
    act(() => tree.update(page(midnight - 2)));
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'alliance-vault-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive.mock.results[0].value).toMatchObject({
      reset: '2027-01-04',
      lots: 1,
      balance: 100,
    });
    guide.mockClear();
    render.mockClear();
    act(() => tree.update(page(midnight - 1)));
    expect(guide).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'alliance-vault-advisor-report' });
    act(() => tree.update(page(midnight)));
    expect(textOf(report())).toContain('allianceVaultAdvisor.refresh');
    const daily = { day: '2027-01-04', reset_at: midnight + 86400 };
    act(() => tree.update(page(midnight + 1, { ...sect, daily })));
    expect(textOf(report())).toContain('allianceVaultAdvisor.refresh');
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
    guide.mockRestore();
  }
});

test('仙盟祈愿顾问按 UTC 换日，心跳保持报告，跨日停用旧榜且不发请求', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { value } = makeShell();
  const sect = value.sectState.sect;
  const midnight = Date.UTC(2026, 11, 29) / 1000;
  const view = {
    day: '2026-12-29',
    self: 1,
    alliance: {
      id: 7,
      level: 1,
      leader_id: 2,
      members: 1,
      funds: 0,
      notice: '',
    },
    member: { attack_day: '', contribution: Number.MAX_SAFE_INTEGER },
    members: [],
    names: {},
    cap: 5,
    rules: { max_level: 5, bonus_per_level: 0.03 },
    boss: { level: 1, kind: 'iron_shell', hp: 0, max_hp: 5000 },
    wish: {
      day: '2026-12-28',
      wishes: [],
      boost_used: 0,
      boost_limit: 3,
      required: 2,
    },
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const post = mock(async () => view);
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (at) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={sect} now={at} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(midnight - 2));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'wish-advisor-panel',
    });
    const toggle = panel.findByProps({ 'data-testid': 'wish-advisor-toggle' });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(
      panel.findAllByProps({ 'data-testid': 'wish-advisor-report' }),
    ).toHaveLength(0);
    act(() => toggle.props.onClick());
    const report = () =>
      panel.findByProps({ 'data-testid': 'wish-advisor-report' });
    expect(textOf(report())).toContain('今天可以发布祈愿');
    expect(textOf(report())).toContain('贡献上限');
    const before = report().props;
    act(() => tree.update(page(midnight - 1)));
    expect(report().props).toBe(before);
    act(() => tree.update(page(midnight)));
    expect(textOf(report())).toContain('祈愿日期已变化');
    expect(
      tree.root.findAllByProps({ 'data-testid': 'alliance-wish-publish' }),
    ).toHaveLength(0);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});

test('仙盟传道顾问使用 UTC 传功墙，局部回包显示实收，换日仅由原面板刷新', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { value } = makeShell();
  const sect = value.sectState.sect;
  const day = '2023-11-14';
  const mentor = {
    day,
    postable: true,
    learnable: true,
    posts: [{ user_id: 2, element: 4, learners: 2 }],
    generates: [2, 3, 1, 4, 0],
  };
  const view = {
    day: '2023-11-13',
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { contribution: Number.MAX_SAFE_INTEGER - 7 },
    members: [],
    names: { 2: '云岫' },
    rules: { max_level: 5, bonus_per_level: 0.03 },
    boss: { level: 1, hp: 0, max_hp: 100 },
    mentor,
  };
  const fresh = { day: '2023-11-15', posts: [], postable: true };
  getSpy
    .mockResolvedValueOnce({ data: { success: true, data: view } })
    .mockResolvedValueOnce({
      data: { success: true, data: { ...view, mentor: fresh } },
    });
  const post = mock().mockResolvedValueOnce({
    alliance_id: 7,
    member_contribution: Number.MAX_SAFE_INTEGER - 1,
    mentor: {
      ...mentor,
      learned: true,
      learnable: false,
      gain: { stone: 1, essence: 2, contribution: 6, bonus_pct: 0 },
    },
  });
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (at) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={sect} now={at} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(BASE_NOW));
    });
    const toggle = () =>
      tree.root.findByProps({
        'data-testid': 'alliance-mentor-advisor-toggle',
      });
    const report = () =>
      tree.root.findByProps({
        'data-testid': 'alliance-mentor-advisor-report',
      });
    expect(toggle().props['aria-expanded']).toBe(false);
    act(() => toggle().props.onClick());
    const before = report().props;
    expect(textOf(report())).toContain('相生顿悟还需腾出 1 点');
    expect(textOf(report())).toContain('改用土参悟');
    act(() => tree.update(page(BASE_NOW + 1)));
    expect(report().props).toBe(before);
    expect(post).not.toHaveBeenCalled();
    expect(getSpy).toHaveBeenCalledTimes(1);
    act(() =>
      tree.root
        .findByProps({ className: 'sc-mentor-wall' })
        .findByType('button')
        .props.onClick(),
    );
    act(() => tree.root.findByProps({ 'data-element': 4 }).props.onClick());
    const actions = () =>
      tree.root.findAllByProps({ className: 'sc-mentor-action' });
    await act(async () => actions()[1].props.onClick());
    expect(post.mock.calls).toEqual([
      [
        '/api/game/wendao/alliance/action',
        {
          action: 'mentor_learn',
          expected_alliance_id: 7,
          expected_day: day,
          target_user_id: 2,
          element: 4,
        },
        expect.any(Function),
      ],
    ]);
    expect(textOf(report())).toContain('今日请教 · 剩 0 次');
    expect(textOf(report())).toContain('今日参悟实收');
    expect(textOf(report())).toContain('灵石 +1 · 灵草 +0');
    expect(textOf(report())).not.toContain('优先请教');
    expect(actions()[0].props.disabled).toBe(false);
    expect(actions()[1].props.disabled).toBe(true);
    await act(async () => tree.update(page(BASE_NOW + 86400)));
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(toggle().props['aria-expanded']).toBe(false);
    act(() => toggle().props.onClick());
    expect(textOf(report())).toContain('今日请教 · 剩 1 次');
    expect(textOf(report())).not.toContain('云岫');
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('药圃灵畦阴阳默认读盘只认自有的响应数据和 401 状态', async () => {
  const { value } = makeShell();
  const read = mock(() => 401);
  let tree;
  try {
    await act(async () => {
      tree = create(
        wrap(
          <UserContext.Provider value={[]}>
            <Garden
              sect={makeSect()}
              now={BASE_NOW}
              busy={false}
              act={mock()}
            />
          </UserContext.Provider>,
          value,
        ),
      );
    });
    const panel = tree.root.findByProps({ className: 'sc-lotus' });
    const alert = () => textOf(panel.findByProps({ role: 'alert' }));
    const view = {
      day: '2026-12-29',
      initial: [
        [-1, -1, 1, -1],
        [-1, 1, 0, 0],
        [-1, -1, -1, -1],
        [0, -1, -1, 1],
      ],
      done: false,
      solves: 0,
    };
    const failures = [
      { response: Object.create({ status: 401 }) },
      Object.create({ response: { status: 401 } }),
      { response: Object.defineProperty({}, 'status', { get: read }) },
      { response: { status: 401 } },
    ];
    getSpy
      .mockResolvedValueOnce({
        data: Object.assign(Object.create({ data: view }), { success: true }),
      })
      .mockImplementation(async () => {
        throw failures.shift();
      });
    await act(async () => panel.findByType('button').props.onClick());
    for (let i = 0; i < 4; i++) {
      expect(alert()).toBe('games.wendao.lotusBalance.retry');
      await act(async () =>
        panel.findByProps({ 'data-recover': true }).props.onClick(),
      );
    }
    expect(read).not.toHaveBeenCalled();
    expect(alert()).toBe('登录已过期，请重新登录');
  } finally {
    act(() => tree?.unmount());
  }
});

test('药圃黄历顾问随 UTC 换日停用旧建议，不影响收获和图鉴原参数', async () => {
  const { value } = makeShell();
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const action = mock();
  const day = '2026-12-25';
  const midnight = Date.parse('2026-12-26') / 1000;
  const sect = {
    founded: true,
    now: midnight - 3,
    buildings: [{ key: 'field', level: 1 }],
    daily: { day },
    res: { stone: 10 },
    garden: {
      plots: [{}, { crop: 'qingcao', ripe: midnight - 3 }],
      crops: [
        {
          key: 'qingcao',
          field: 1,
          seconds: 3600,
          seed: { stone: 10 },
          yield: { herb: 60 },
        },
      ],
      almanac: {
        day,
        term: { key: 'spring_rain', harvest_pct: 15 },
        entries: [
          {
            key: 'qingcao',
            count: 1,
            milestones: [{ key: 'first', target: 1, claimable: true }],
          },
        ],
      },
    },
  };
  const page = (at, data = sect) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Garden sect={data} now={at} busy={false} act={action} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    act(() => {
      tree = create(page(midnight - 3));
    });
    const panel = tree.root.findByProps({ className: 'wendao-almanac' });
    const toggle = panel.findByProps({
      'data-testid': 'almanac-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      panel.findByProps({ 'data-testid': 'almanac-advisor-report' });
    expect(textOf(report())).toContain('第 2 块田');
    expect(textOf(report())).toContain('75.9');
    const before = report().props;
    act(() => tree.update(page(midnight - 1, { ...sect })));
    expect(report().props).toBe(before);
    act(() => tree.update(page(midnight)));
    expect(textOf(report())).toContain('请刷新');
    expect(textOf(report())).not.toContain('75.9');
    expect(textOf(panel)).not.toContain('春霖');
    expect(action).not.toHaveBeenCalled();
    const button = (label) =>
      tree.root.findAllByType('button').find((b) => textOf(b) === label);
    await act(async () => button('领取').props.onClick());
    act(() => button('收获').props.onClick());
    expect(action.mock.calls).toEqual([
      ['almanac_claim', { crop: 'qingcao', index: 0 }],
      ['harvest', { index: 1 }],
    ]);
    const unreadable = {
      get crop() {
        throw new Error('unreadable plot');
      },
    };
    const partial = {
      ...sect,
      garden: { ...sect.garden, plots: [unreadable, sect.garden.plots[1]] },
    };
    act(() => tree.update(page(midnight - 1, partial)));
    expect(textOf(report())).toContain('第 2 块田');
    expect(textOf(report())).not.toContain('第 1 块田');
    act(() => tree.update(page(midnight, { founded: false })));
    expect(
      tree.root.findAllByProps({ 'data-testid': 'almanac-advisor-panel' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});

test('灵礼顾问跟随捐献输入与精简收据，投赠和领取仍绑定原盟号与 UTC 日期', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { gamePostOnce } = await import('../common/api');
  const { value } = makeShell();
  const sect = { ...value.sectState.sect, res: { stone: 10, herb: 2, ore: 3 } };
  const day = '2027-01-05';
  const time = Date.UTC(2027, 0, 5) / 1000;
  const gift = { day, claimable: true, remaining: 1, claimed: 0 };
  const view = {
    day: '2027-01-04',
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    member: { contribution: 9 },
    rules: { bonus_per_level: 0.03 },
    gift,
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const sent = { ...gift, sent: true, remaining: 2, recent: [1, 2] };
  const post = mock()
    .mockResolvedValueOnce({
      alliance_id: 7,
      member_contribution: 11,
      gift: sent,
    })
    .mockResolvedValueOnce({
      alliance_id: 7,
      gift: { ...sent, claimed: 1, remaining: 1, claimable: false },
    });
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (at) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance sect={sect} now={at} post={post} />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(time));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'gift-advisor-report' });
    expect(textOf(report())).toContain('领取额度剩 3/3');
    expect(textOf(report())).toContain('最多可捐 21 盟资');
    const before = report().props;
    act(() => tree.update(page(time + 1)));
    expect(report().props).toBe(before);
    const ore = tree.root
      .findByProps({ className: 'sc-donate-grid' })
      .findAllByType('input')[2];
    act(() => ore.props.onChange({ target: { valueAsNumber: 3 } }));
    expect(textOf(report())).toContain('盟资与盟贡各 +9');
    expect(post).not.toHaveBeenCalled();

    const actions = tree.root.findByProps({
      className: 'sc-alliance-gift-actions',
    });
    const [send, claim] = actions.findAllByType('button');
    await act(async () => send.props.onClick());
    expect(textOf(report())).toContain('免费投赠剩 0 次');
    expect(send.props.disabled).toBe(true);
    await act(async () => claim.props.onClick());
    expect(textOf(report())).toContain('领取额度剩 2/3');
    expect(textOf(report())).toContain('只能领同门的礼');
    expect(claim.props.disabled).toBe(true);
    const path = '/api/game/wendao/sect/alliance/gift/';
    const body = { expected_day: day, expected_alliance_id: 7 };
    expect(post.mock.calls).toEqual([
      [path + 'send', body, gamePostOnce],
      [path + 'claim', body, expect.any(Function)],
    ]);
    expect(getSpy).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('灵礼回执兼容残缺成员行，捐献不提交超额、非安全整数或库存变动前的草稿', async () => {
  const { default: Alliance } = await import('./Alliance');
  const { value } = makeShell();
  const day = '2027-01-05';
  const time = Date.UTC(2027, 0, 5) / 1000;
  const gift = { day, remaining: 1, claimable: true };
  const view = {
    day,
    self: 1,
    alliance: {
      id: 7,
      level: 1,
      leader_id: 2,
      funds: Number.MAX_SAFE_INTEGER - 6,
    },
    member: { contribution: 1 },
    members: [null, { user_id: 1, contribution: 1 }, { user_id: 2 }],
    rules: { bonus_per_level: 0.03 },
    assist_used: 0,
    gift,
  };
  getSpy.mockResolvedValueOnce({ data: { success: true, data: view } });
  const post = mock().mockResolvedValueOnce({
    alliance_id: 7,
    member_contribution: 3,
    gift: { ...gift, sent: true },
  });
  const language = i18next.createInstance();
  await language.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const page = (ore) =>
    wrap(
      <I18nextProvider i18n={language}>
        <Alliance
          sect={{ ...value.sectState.sect, res: { ore } }}
          now={time}
          post={post}
        />
      </I18nextProvider>,
      value,
    );
  let tree;
  try {
    await act(async () => {
      tree = create(page(Number.MAX_SAFE_INTEGER));
    });
    const send = tree.root
      .findByProps({ className: 'sc-alliance-gift-actions' })
      .findAllByType('button')[0];
    await act(async () => send.props.onClick());
    expect(send.props.disabled).toBe(true);
    const assist = tree.root.findByProps({
      className: 'sc-alliance-btn sc-assist-btn is-solid',
    });
    expect(assist.props.disabled).toBe(true);
    const card = tree.root.findByProps({ className: 'sc-donate-card' });
    const setOre = (valueAsNumber) =>
      act(() =>
        card
          .findAllByType('input')[2]
          .props.onChange({ target: { valueAsNumber } }),
      );
    const donate = card.findByType('button');
    setOre(Number.MAX_SAFE_INTEGER);
    expect(donate.props.disabled).toBe(true);
    expect(textOf(card)).toContain('折合 — 盟资');
    setOre(3);
    expect(donate.props.disabled).toBe(true);
    setOre(2);
    expect(donate.props.disabled).toBe(false);
    act(() => tree.update(page(1)));
    expect(donate.props.disabled).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
  }
});
