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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { WendaoClockContext } from '../context';
import BeastPatrolAdvisorPanel from './BeastPatrolAdvisorPanel';
import BeastPatrolPanel from './BeastPatrolPanel';
import * as advisor from './beast_patrol_advisor';
import {
  deriveBeastPatrolAdvisor,
  readBeastPatrolView,
} from './beast_patrol_advisor';
import en from '../../../../i18n/locales/en.json';

let i18n;
let tree;

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    fallbackLng: false,
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const rules = [
  {
    site: 'mist_valley',
    duration: 7200,
    stone: 90,
    herb: 120,
    ore: 0,
    essence: 8,
    rare_pct: 4,
  },
  {
    site: 'star_mine',
    duration: 14400,
    stone: 150,
    herb: 0,
    ore: 150,
    essence: 16,
    rare_pct: 7,
  },
  {
    site: 'ancient_ruin',
    duration: 28800,
    stone: 260,
    herb: 130,
    ore: 90,
    essence: 38,
    rare_pct: 16,
  },
];

const base = {
  now: 100,
  beast_out: 9,
  beast_patrol_slots: 2,
  beasts: [
    { id: 1, name: 'Azure', hatch: 0, patrol_bonus_pct: 45 },
    { id: 2, name: 'Cinder', hatch: 0, patrol_bonus_pct: 5 },
    { id: 3, hatch: 100, patrol_bonus_pct: 90 },
    { id: 9, name: 'Deployed', hatch: 0, patrol_bonus_pct: 30 },
  ],
  beast_patrols: [],
};

const input = (overrides = {}) => ({
  info: { beast_patrol: rules },
  hero: { ...base, ...overrides },
});

const patrol = {
  id: 7,
  beast_id: 1,
  site: 'star_mine',
  start_at: 100,
  end_at: 200,
  bonus_pct: 45,
  ready: false,
  remaining: 100,
};

test('derives an empty idle snapshot and a read-only dispatch recommendation', () => {
  const report = deriveBeastPatrolAdvisor(input());
  expect(report.state).toBe('idle');
  expect(report.patrols).toEqual([]);
  expect(report.slots).toEqual({ used: 0, max: 2, remaining: 2 });
  expect(report.recommendation).toMatchObject({
    kind: 'dispatch',
    beast_id: 1,
    site: 'ancient_ruin',
    bonus_pct: 45,
  });
  expect(input().hero.beast_patrols).toEqual([]);
});

test('reports running and ready patrols with frozen rewards and remaining time', () => {
  const running = deriveBeastPatrolAdvisor(input({ beast_patrols: [patrol] }));
  expect(running.state).toBe('patrolling');
  expect(running.running[0]).toMatchObject({
    status: 'running',
    remaining: 100,
    reward: { stone: 217, ore: 217, essence: 23 },
  });
  const ready = deriveBeastPatrolAdvisor(
    input({ now: 200, beast_patrols: [patrol] }),
  );
  expect(ready.state).toBe('claimable');
  expect(ready.ready[0]).toMatchObject({ ready: true, remaining: 0 });
  expect(ready.recommendation).toMatchObject({ kind: 'dispatch', beast_id: 2 });
});

test('Go HeroView has two slots, frozen per-resource rewards and no daily allowance', () => {
  const report = deriveBeastPatrolAdvisor({
    now: 200,
    beast_out: 0,
    beasts: [{ id: 1, patrol_bonus_pct: 120 }, { id: 2 }, { id: 3 }],
    beast_patrol_rules: rules,
    beast_patrols: [
      { ...patrol, ready: true, remaining: 0 },
      { ...patrol, id: 8, beast_id: 2, end_at: 300 },
    ],
  });
  expect(report.slots).toEqual({ used: 2, max: 2, remaining: 0 });
  expect(report.daily).toMatchObject({
    known: false,
    remaining: null,
    expired: false,
  });
  expect(report.claimable).toBe(1);
  expect(report.ready[0].reward).toEqual({
    stone: 217,
    herb: 0,
    ore: 217,
    essence: 23,
  });
  expect(report.running[0].remaining).toBe(100);
  expect(report.nextChangeAt).toBe(300);
  expect(report.recommendation).toBeNull();
});

test('an egg, deployed beast or missing roster entry cannot yield a claimable reward', () => {
  for (const beast_id of [3, 9, 99]) {
    const result = deriveBeastPatrolAdvisor(
      input({
        now: 200,
        beast_patrols: [{ ...patrol, beast_id, ready: true, remaining: 0 }],
      }),
    );
    expect(result.claimable).toBe(0);
    expect(result.recommendation).toBeNull();
  }
});

test('missing rules preserve status without estimating unverified rewards', () => {
  const snapshot = { ...base, beast_patrols: [patrol] };
  const report = deriveBeastPatrolAdvisor(snapshot);
  expect(report.running[0]).toMatchObject({ remaining: 100, reward: null });
  expect(report.recommendation).toBeNull();
  const fallback = deriveBeastPatrolAdvisor(
    input({ ...snapshot, beast_patrol_rules: [] }),
  );
  expect(fallback.running[0].reward.stone).toBe(217);
  expect(fallback.recommendation.site).toBe('ancient_ruin');
});

test('allowance uses validated counts, explicit reset and the original UTC snapshot day', () => {
  const view = readBeastPatrolView(
    input({
      beast_patrol_daily: { limit: 3, used: 2, reset_at: 150 },
    }),
  );
  const before = deriveBeastPatrolAdvisor(view, 149);
  expect(before.daily).toMatchObject({ remaining: 1, expired: false });
  expect(before.nextChangeAt).toBe(150);
  expect(before.recommendation).not.toBeNull();
  const after = deriveBeastPatrolAdvisor(view, 150);
  expect(after.daily.expired).toBe(true);
  expect(after.recommendation).toBeNull();
  expect(after.nextChangeAt).toBe(86400);
  const zero = deriveBeastPatrolAdvisor(
    input({ beast_patrol_daily_remaining: 0 }),
  );
  expect(zero.daily).toMatchObject({ known: true, remaining: 0 });
  expect(zero.recommendation).toBeNull();
  const yesterday = deriveBeastPatrolAdvisor(
    input({
      now: 86399,
      beast_patrol_daily: { remaining: 1 },
    }),
    86400,
  );
  expect(yesterday.daily).toMatchObject({ expired: true, remaining: null });
  expect(yesterday.recommendation).toBeNull();
  for (const daily of [
    { day: '2026-02-30', remaining: 1 },
    { limit: 1, used: 2 },
    { used: 1 },
    { limit: 2, used: 2, remaining: 1 },
    { remaining: -1 },
    { remaining: 1.5 },
    { remaining: Infinity },
    { remaining: Number.MAX_SAFE_INTEGER + 1 },
    { remaining: 1, reset_at: NaN },
  ]) {
    const result = deriveBeastPatrolAdvisor(
      input({ beast_patrol_daily: daily }),
    );
    expect(result.daily).toMatchObject({ known: false, remaining: null });
    expect(result.recommendation).toBeNull();
  }
});

test('invalid clocks, identifiers, bonuses and overflowing rewards cannot create advice', () => {
  expect(deriveBeastPatrolAdvisor(null).hasSnapshot).toBe(false);
  for (const value of [
    Infinity,
    NaN,
    -1,
    0.2,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
  ]) {
    const result = deriveBeastPatrolAdvisor(input({ now: value }));
    expect(result.hasSnapshot).toBe(false);
    expect(result.recommendation).toBeNull();
    const malformed = deriveBeastPatrolAdvisor(
      input({
        beasts: [
          { id: 1, hatch: value },
          { id: 2, patrol_bonus_pct: value },
        ],
        beast_patrols: [{ ...patrol, id: value }],
      }),
    );
    expect(malformed.idleBeasts).toEqual([]);
    expect(malformed.patrols).toEqual([]);
  }
  for (const bonus_pct of [121, Infinity, -1, Number.MAX_SAFE_INTEGER]) {
    const report = deriveBeastPatrolAdvisor(
      input({ beast_patrols: [{ ...patrol, bonus_pct }] }),
    );
    expect(report.patrols).toEqual([]);
    expect(report.recommendation).toBeNull();
  }
  const unsafe = deriveBeastPatrolAdvisor(
    input({
      beast_patrols: [patrol],
      beast_patrol_rules: [{ ...rules[1], stone: Number.MAX_SAFE_INTEGER }],
    }),
  );
  expect(unsafe.running[0].reward).toBeNull();
  expect(unsafe.recommendation).toBeNull();
  const score = deriveBeastPatrolAdvisor(
    input({
      beasts: [{ id: 5, patrol_bonus_pct: 0 }],
      beast_patrol_rules: [{ ...rules[1], stone: Number.MAX_SAFE_INTEGER }],
    }),
  );
  expect(score.recommendation).toBeNull();
});

test('ignores inherited array slots, throwing fields, unknown sites and duplicate keys', () => {
  let reads = 0;
  const invalid = {
    get id() {
      reads++;
      throw Error('no id');
    },
  };
  const patrols = [
    ,
    invalid,
    invalid,
    { ...patrol, site: '__proto__' },
    patrol,
    { ...patrol, beast_id: 2 },
    { ...patrol, id: 8 },
  ];
  Object.setPrototypeOf(patrols, { 0: { ...patrol, id: 80, beast_id: 4 } });
  Object.defineProperty(patrols, 'map', {
    get() {
      throw Error('not a method');
    },
  });
  const view = readBeastPatrolView(
    input({
      beast_patrols: patrols,
      beast_patrol_rules: [rules[1], { ...rules[1], ore: 999 }],
      beasts: [
        { id: 1 },
        { id: 2 },
        { id: 2 },
        {
          id: 3,
          get hatch() {
            throw Error('no hatch');
          },
        },
      ],
    }),
  );
  expect(reads).toBe(1);
  expect(view.beasts.map((b) => b.id)).toEqual([1, 2]);
  expect(view.rules).toHaveLength(1);
  const report = deriveBeastPatrolAdvisor(view, 200);
  expect(report.claimable).toBe(1);
  expect(report.ready[0].reward.ore).toBe(217);
  expect(report.recommendation).toBeNull();
  const badRules = [
    Object.defineProperty({ ...rules[1] }, 'stone', {
      get() {
        throw Error('unreadable');
      },
    }),
  ];
  const bad = deriveBeastPatrolAdvisor(
    input({ beast_patrol_rules: badRules, beast_patrols: [patrol] }),
  );
  expect(bad.running[0].reward).toBeNull();
  expect(bad.recommendation).toBeNull();
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  expect(
    deriveBeastPatrolAdvisor(input({ beast_patrols: revoked.proxy }))
      .recommendation,
  ).toBeNull();
});

test('operation panel and advisor share one snapshot and agree on the ready threshold', () => {
  const reads = { teams: 0, bonus: 0, daily: 0 };
  const hero = {
    ...base,
    beast_patrol_rules: [],
    get beast_patrols() {
      reads.teams++;
      return [
        {
          ...patrol,
          get bonus_pct() {
            reads.bonus++;
            return 45;
          },
        },
      ];
    },
    get beast_patrol_daily() {
      reads.daily++;
      return { limit: 2, used: 1 };
    },
  };
  const info = { beast_patrol: rules };
  const page = (now) => (
    <I18nextProvider i18n={i18n}>
      <BeastPatrolPanel hero={hero} info={info} now={now} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(199));
  });
  const byId = (id) =>
    tree.root.findByProps({ 'data-testid': 'beast-patrol-' + id });
  expect(reads).toEqual({ teams: 1, bonus: 1, daily: 0 });
  const toggle = byId('advisor-toggle');
  const togglePanel = () => act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(false);
  togglePanel();
  expect(
    tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
  ).toBe(false);
  expect(byId('claim-7').props.disabled).toBe(true);
  const text = () => JSON.stringify(tree.toJSON());
  expect(text()).toContain('1 s left at last update');
  expect(text()).toContain('Rewards: stone 217');
  expect(text()).not.toContain('No patrol status is available');
  act(() => tree.update(page(200)));
  expect(byId('claim-7').props.disabled).toBe(false);
  expect(text()).toContain('Patrol rewards are ready');
  togglePanel();
  togglePanel();
  expect(reads).toEqual({ teams: 1, bonus: 1, daily: 1 });
});

test('resets a crossed daily snapshot without trusting invalid numbers', () => {
  const report = deriveBeastPatrolAdvisor(
    input({
      now: Date.parse('2026-12-29T01:00:00Z') / 1000,
      beast_patrol_daily: {
        day: '2026-12-28',
        limit: 3,
        used: 3,
        remaining: 0,
      },
    }),
  );
  expect(report.daily).toMatchObject({
    known: true,
    expired: true,
    remaining: 3,
    used: 0,
  });
  const malformed = deriveBeastPatrolAdvisor({
    hero: {
      beasts: [{ id: Number.MAX_SAFE_INTEGER + 1, hatch: 0 }],
      beast_patrols: [
        { id: -1, beast_id: 1, start_at: 0, end_at: Infinity },
        { __proto__: { id: 9 }, id: 4, beast_id: 1, site: 'bad' },
      ],
    },
    info: { beast_patrol: [{ site: 'bad', duration: NaN }] },
  });
  expect(malformed.patrols).toEqual([]);
  expect(malformed.idleBeasts).toEqual([]);
  expect(JSON.stringify(malformed)).not.toMatch(/NaN|Infinity|undefined/);
});

test('reads accessor-backed records once and ignores prototype fields', () => {
  let siteReads = 0;
  const patrol = {
    id: 1,
    beast_id: 1,
    start_at: 0,
    end_at: 10,
    bonus_pct: 0,
    get site() {
      siteReads++;
      if (siteReads > 1) throw Error('read twice');
      return 'mist_valley';
    },
  };
  const view = readBeastPatrolView({
    hero: { now: 0, beasts: [{ id: 1, hatch: 0 }], beast_patrols: [patrol] },
    info: { beast_patrol: rules },
  });
  expect(siteReads).toBe(1);
  expect(view.patrols[0].site).toBe('mist_valley');
  const polluted = Object.create({ beast_patrols: [patrol] });
  expect(readBeastPatrolView(polluted).patrols).toEqual([]);
});

test('collapsed disclosure does not derive or subscribe, and ordinary heartbeats do not repaint', () => {
  let now = 100;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const derive = spyOn(advisor, 'deriveBeastPatrolAdvisor');
  const page = () => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <BeastPatrolAdvisorPanel
          hero={
            input({ beast_patrol_daily: { remaining: 1, reset_at: 110 } }).hero
          }
          info={{ beast_patrol: rules }}
        />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  try {
    act(() => {
      tree = create(page());
    });
    expect(derive).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
    const toggle = tree.root.findByProps({
      'data-testid': 'beast-patrol-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(1);
    const report = tree.root.findByProps({
      'data-testid': 'beast-patrol-advisor-report',
    });
    now = 101;
    act(() => listeners.forEach((listener) => listener()));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(
      tree.root.findByProps({ 'data-testid': 'beast-patrol-advisor-report' })
        .props,
    );
    for (const [time, count] of [
      [110, 2],
      [111, 2],
      [86400, 3],
      [86401, 3],
      [172800, 4],
    ]) {
      now = time;
      act(() => listeners.forEach((listener) => listener()));
      expect(derive).toHaveBeenCalledTimes(count);
      expect(JSON.stringify(tree.toJSON())).toContain(
        i18n.t('games.wendao.beastPatrolAdvisor.dailyExpired'),
      );
    }
    act(() => toggle.props.onClick());
    expect(listeners.size).toBe(0);
  } finally {
    derive.mockRestore();
  }
});

async function locale(lang) {
  const source = await import(`../../../../i18n/locales/${lang}.json`);
  const instance = i18next.createInstance();
  await instance.init({
    lng: lang,
    fallbackLng: false,
    resources: { [lang]: source.default },
    interpolation: { escapeValue: false },
  });
  return instance;
}

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s renders the patrol advisor without untranslated keys',
  async (lang) => {
    const instance = await locale(lang);
    act(() => {
      tree = create(
        <I18nextProvider i18n={instance}>
          <BeastPatrolAdvisorPanel
            {...input({
              beasts: [...base.beasts, { id: 4, name: 'Fox' }],
              beast_patrols: [
                patrol,
                {
                  ...patrol,
                  id: 8,
                  beast_id: 2,
                  start_at: 0,
                  end_at: 100,
                  ready: true,
                  remaining: 0,
                },
              ],
            })}
          />
        </I18nextProvider>,
      );
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'beast-patrol-advisor-toggle' })
        .props.onClick(),
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(instance.t('games.wendao.beastPatrolAdvisor.title'));
    expect(text).toContain(
      instance.t('games.wendao.beastPatrolAdvisor.running'),
    );
    expect(text).toContain(
      instance.t('games.wendao.beastPatrolAdvisor.readyNow'),
    );
    expect(text).toContain(
      instance.t('games.wendao.beastPatrolAdvisor.fullHint'),
    );
    expect(text).toContain(instance.t('wendao.beastPatrol.site.star_mine'));
    expect(text).not.toMatch(/beastPatrolAdvisor\.|{{|undefined|NaN|Infinity/);
  },
);
