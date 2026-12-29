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
import en from '../../../../i18n/locales/en.json';
import AbyssAdvisorPanel from './AbyssAdvisorPanel';
import * as advisor from './abyss_advisor';
import { deriveAbyssAdvisor, readAbyssAdvisorView } from './abyss_advisor';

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

const snapshot = {
  session: {
    floor_pool: 'nether',
    max_hp: 140,
    max_mp: 100,
    max_retreats: 4,
    tribulation: 2,
    mods: { damage: 20, ward: 1 },
    synergies: [{ tag: 'thunder', tier: 1 }],
    run: {
      cls: 'mage',
      floor: 3,
      step: 6,
      hp: 100,
      mp: 65,
      cleared: 14,
      retreats: 2,
      used: 1,
      weapons: ['thunder'],
      blessings: ['focus'],
      choices: ['boss'],
    },
  },
};

const firstFight = Object.freeze({
  floor_pool: 'mist',
  status: 'playing',
  max_hp: 140,
  max_mp: 70,
  max_retreats: 4,
  tribulation: 1,
  run: Object.freeze({
    cls: 'warrior',
    floor: 1,
    step: 0,
    cleared: 0,
    hp: 140,
    mp: 70,
    retreats: 2,
    choices: Object.freeze(['fight']),
  }),
});

test('derives the current pool, scaling, boss threat, counters and rewards', () => {
  const report = deriveAbyssAdvisor(snapshot);
  expect(report).toMatchObject({
    valid: true,
    state: 'ready',
    floor: 3,
    stepNumber: 7,
    pool: 'nether',
    roomKind: 'boss',
    threat: { level: 'boss', hpPct: 190, dmgPct: 148, enemyCount: 1 },
    strategy: { key: 'boss' },
  });
  expect(report.threat.enemies[0]).toMatchObject({
    id: 'abyss_drake',
    ai: 'boss',
  });
  expect(report.affixes).toEqual([
    { key: 'damage', value: 20 },
    { key: 'ward', value: 1 },
  ]);
  expect(report.rewards.current).toMatchObject({
    crystals: 72,
    stone: 655,
    herb: 238,
    ore: 226,
  });
  expect(report.counters).toEqual([
    { key: 'boss', value: 2 },
    { key: 'defense', value: 1 },
  ]);
  expect(report.rewards.onBoss).toMatchObject({
    cleared: 15,
    floors: 3,
    crystals: 92,
    stone: 882,
    herb: 315,
    ore: 315,
  });
});

test('rejects inherited arrays, polluted records and throwing getters without rereading', () => {
  let reads = 0;
  const run = {
    floor: 1,
    step: 0,
    cleared: 0,
    cls: 'warrior',
    hp: 100,
    mp: 50,
    retreats: 2,
    weapons: [],
    blessings: [],
    choices: ['fight'],
  };
  const session = {
    floor_pool: 'mist',
    max_hp: 100,
    run,
    get tribulation() {
      reads += 1;
      if (reads > 1) throw new Error('read twice');
      return 0;
    },
  };
  const choices = ['fight'];
  Object.setPrototypeOf(choices, { 1: 'boss' });
  run.choices = choices;
  const input = { session };
  const view = readAbyssAdvisorView(input);
  expect(reads).toBe(1);
  expect(view.choices).toEqual(['fight']);
  expect(view.valid).toBe(true);
  const polluted = Object.create({ session });
  expect(readAbyssAdvisorView(polluted).hasSnapshot).toBe(false);

  const throwing = {
    session: {
      floor_pool: 'mist',
      get run() {
        throw new Error('no run');
      },
    },
  };
  expect(deriveAbyssAdvisor(throwing).valid).toBe(false);
  expect(JSON.stringify(deriveAbyssAdvisor(throwing))).not.toMatch(
    /undefined|NaN|Infinity/,
  );

  const pollutedGroup = { foe: '__proto__', n: 1 };
  const room = { kind: 'fight', setup: { waves: [[pollutedGroup]] } };
  const report = deriveAbyssAdvisor({
    session: firstFight,
    fightRoom: room,
  });
  expect(report.threat.enemies.some(({ id }) => id === '__proto__')).toBe(
    false,
  );
});

test('hidden rooms and unissued fights list possibilities without inventing counts or a boss payout', () => {
  const room = Object.freeze({
    kind: 'fight',
    hidden: true,
    get setup() {
      throw new Error('hidden setup must not be read');
    },
  });
  for (const session of [
    firstFight,
    {
      ...firstFight,
      run: { ...firstFight.run, choices: undefined, room },
    },
  ]) {
    const report = deriveAbyssAdvisor({ session });
    expect(report.threat).toMatchObject({
      exact: false,
      enemyCount: null,
      ranged: null,
      chargers: null,
      hpPct: 115,
      dmgPct: 112,
    });
    expect(report.threat.enemies.map(({ id, n }) => [id, n])).toEqual([
      ['slime', null],
      ['skeleton', null],
      ['moth', null],
      ['goblin', null],
      ['gargoyle', null],
    ]);
    expect(report.rewards.onBoss).toBeNull();
    expect(report.rewards.current).toMatchObject({
      crystals: 0,
      stone: 0,
      herb: 0,
      ore: 0,
    });
    expect(report.strategy.key).toBe('steady');
  }
});

test('delivered waves use cls and scale, sum repeated species across waves and round HP per foe', () => {
  let reads = 0;
  const skeleton = Object.freeze({
    foe: 'skeleton',
    get n() {
      if (++reads > 1) throw new Error('duplicate getter read');
      return 2;
    },
  });
  const setup = Object.freeze({
    cls: 'warrior',
    scale: Object.freeze({ hp: 115, dmg: 112 }),
    waves: Object.freeze([
      Object.freeze([skeleton, Object.freeze({ foe: 'goblin', n: 1 })]),
      Object.freeze([skeleton, Object.freeze({ foe: 'gargoyle', n: 1 })]),
    ]),
  });
  const view = readAbyssAdvisorView(
    Object.freeze({
      session: firstFight,
      fightRoom: Object.freeze({ kind: 'fight', setup }),
    }),
  );
  const report = deriveAbyssAdvisor(view);
  expect(reads).toBe(1);
  expect(report.threat).toMatchObject({
    exact: true,
    enemyCount: 6,
    ranged: 5,
    chargers: 1,
    hpPct: 115,
    dmgPct: 112,
  });
  expect(report.threat.enemies).toHaveLength(3);
  expect(report.threat.enemies[0]).toEqual({
    id: 'skeleton',
    ai: 'shoot',
    n: 4,
    hp: 120,
    scaledHp: 136,
  });
  expect(report.strategy.key).toBe('projectiles');
  expect(report.counters.map(({ key }) => key)).toEqual([
    'projectiles',
    'rush',
  ]);
  expect(Object.isFrozen(view.room.setup.groups[0])).toBe(true);
});

test('does not mix old rooms into a newer session or expose a truncated wave as the whole room', () => {
  const session = { ...firstFight, session_id: 9, version: 3 };
  const fightRoom = {
    kind: 'fight',
    session_id: 9,
    version: 3,
    setup: { cls: 'warrior', waves: [[{ foe: 'slime', n: 3 }]] },
  };
  expect(deriveAbyssAdvisor({ session, fightRoom }).threat.exact).toBe(false);
  expect(
    deriveAbyssAdvisor({ session, fightRoom: { ...fightRoom, version: 2 } })
      .valid,
  ).toBe(false);
  expect(
    deriveAbyssAdvisor({ session, fightRoom: { ...fightRoom, session_id: 8 } })
      .valid,
  ).toBe(false);
});

test('all five floor bosses use the server pool and the capped scale on deep runs', () => {
  for (const [floor_pool, boss] of [
    ['mist', 'slime_king'],
    ['flame', 'flame_lord'],
    ['nether', 'abyss_drake'],
    ['wanyao', 'fox_emperor'],
    ['jiuyou', 'patriarch'],
  ]) {
    const floor = 81 + Object.keys(advisor.ABYSS_POOLS).indexOf(floor_pool);
    const report = deriveAbyssAdvisor({
      session: {
        ...snapshot.session,
        floor_pool,
        tribulation: 3,
        run: { ...snapshot.session.run, floor, cleared: floor, retreats: 0 },
      },
    });
    expect(report.threat).toMatchObject({
      hpPct: 1000,
      dmgPct: 1000,
      enemyCount: 1,
      enemies: [{ id: boss, n: 1, ai: 'boss' }],
    });
    expect(report.counters).toContainEqual({ key: 'boss', value: 0 });
  }
});

test('camp follows the selected tribulation without a run or cached battle data', () => {
  const page = (level) => (
    <I18nextProvider i18n={i18n}>
      <AbyssAdvisorPanel tribulation={level} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(0));
  });
  act(() => tree.root.findByType('button').props.onClick());
  const message = () =>
    tree.root
      .findByProps({ 'data-testid': 'abyss-advisor-camp' })
      .children.join('');
  expect(message()).toContain('100% of base and damage at 100%');
  act(() => tree.update(page(3)));
  expect(message()).toContain('145% of base and damage at 136%');
  expect(message()).toContain('60%');
});

test('does not count partial waves, duplicate groups or foes outside the floor', () => {
  const valid = { foe: 'slime', n: 3 };
  const sparse = [valid, ,];
  Object.setPrototypeOf(sparse, { 1: { foe: 'goblin', n: 2 } });
  for (const wave of [
    [valid, valid],
    sparse,
    [valid, { foe: 'troll', n: 1 }],
    [valid, { foe: 'moth', n: -1 }],
    [valid, { foe: 'moth', n: Infinity }],
    [valid, { foe: 'moth', n: Number.MAX_SAFE_INTEGER + 1 }],
  ]) {
    const report = deriveAbyssAdvisor({
      session: firstFight,
      fightRoom: {
        kind: 'fight',
        setup: { cls: 'warrior', waves: [wave, [valid]] },
      },
    });
    expect(report.threat.enemyCount).toBeNull();
  }
});

test('only recommends recovery when available and handles the post-boss blessing before step one', () => {
  const run = { ...firstFight.run, step: 2, cleared: 1, hp: 20 };
  const choose = (choices) =>
    deriveAbyssAdvisor({
      session: {
        ...firstFight,
        run: { ...run, choices },
      },
    });
  for (const kind of ['rest', 'altar'])
    expect(choose(['fight', kind]).strategy.key).toBe('recover');
  const elite = choose(['fight', 'elite']);
  expect(elite.strategy.key).toBe('steady');
  expect(elite.threat.enemies.at(-1).id).toBe('goblin_chief');
  const report = deriveAbyssAdvisor({
    session: {
      ...firstFight,
      floor_pool: 'flame',
      run: {
        ...run,
        floor: 2,
        step: -1,
        cleared: 2,
        choices: undefined,
        offer: { kind: 'blessing', items: ['edge'] },
      },
    },
  });
  expect(report).toMatchObject({
    state: 'offer',
    stepNumber: 0,
    roomKind: null,
    strategy: { key: 'sustain' },
    rewards: {
      current: { crystals: 19, stone: 208, herb: 72, ore: 79 },
      onBoss: null,
    },
  });
});

test('rejects malformed sessions, invalid progress and unsafe quantities', () => {
  for (const invalid of [
    NaN,
    -1,
    Infinity,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
  ]) {
    for (const field of [
      'hp',
      'mp',
      'retreats',
      'floor',
      'step',
      'used',
      'cleared',
    ]) {
      expect(
        deriveAbyssAdvisor({
          session: {
            ...firstFight,
            run: { ...firstFight.run, [field]: invalid },
          },
        }).valid,
        field,
      ).toBe(false);
    }
    for (const field of ['max_hp', 'max_mp', 'max_retreats', 'tribulation']) {
      expect(
        deriveAbyssAdvisor({ session: { ...firstFight, [field]: invalid } })
          .valid,
        field,
      ).toBe(false);
    }
  }
  for (const data of [
    { hp: 0 },
    { hp: 141 },
    { mp: 71 },
    { retreats: 5 },
    { used: 4 },
    { step: 7 },
    { over: true },
    { floor: 2, cleared: 1 },
    { cleared: 1 },
    { cls: 'constructor' },
    { choices: ['__proto__'] },
    { choices: ['boss'] },
  ]) {
    expect(
      deriveAbyssAdvisor({
        session: {
          ...firstFight,
          run: { ...firstFight.run, ...data },
        },
      }).valid,
    ).toBe(false);
  }
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const data of [
    null,
    revoked.proxy,
    { session: null, info: { session: firstFight } },
    { session: { ...firstFight, floor_pool: '__proto__' } },
    { session: { ...firstFight, outdated: true } },
    { session: { ...firstFight, status: 'finished' } },
    { session: { ...firstFight, tribulation: 4 } },
  ])
    expect(deriveAbyssAdvisor(data).valid).toBe(false);
});

test('deduplicates own entries and ignores inherited or invalid modifier values', () => {
  const mods = Object.assign(Object.create({ ward: 1, vigor: 30 }), {
    damage: 25,
    speed: NaN,
    haste: 81,
    pierce: 6,
    focus: Infinity,
    dodge: -5,
    regen: Number.MAX_SAFE_INTEGER + 1,
    reach: 1.5,
  });
  const session = {
    ...firstFight,
    mods: Object.freeze(mods),
    synergies: [
      { tag: 'wind', tier: 2 },
      { tag: 'wind', tier: 1 },
      { tag: '__proto__', tier: 2 },
    ],
    run: {
      ...firstFight.run,
      choices: ['fight', 'fight'],
      blessings: ['edge', 'edge'],
      weapons: ['fan', 'fan'],
    },
  };
  const view = readAbyssAdvisorView(session);
  expect(view.choices).toEqual(['fight']);
  expect(view.weapons).toEqual(['fan']);
  expect(view.blessings).toEqual(['edge']);
  expect(view.synergies).toEqual([{ tag: 'wind', tier: 2 }]);
  const report = deriveAbyssAdvisor(view);
  expect(report.affixes).toEqual([{ key: 'damage', value: 25 }]);
  expect(report.counters.some(({ key }) => key === 'defense')).toBe(false);
});

test('the panel never trusts a forged marker or rereads a throwing session getter', () => {
  let reads = 0;
  const input = Object.freeze({
    get __abyssAdvisorView() {
      throw new Error('untrusted marker');
    },
    get session() {
      reads++;
      throw new Error('broken session');
    },
  });
  const inherited = Object.create({
    __abyssAdvisorView: true,
    valid: true,
    hasSnapshot: true,
    hasSession: true,
  });
  expect(deriveAbyssAdvisor(inherited).valid).toBe(false);
  expect(
    deriveAbyssAdvisor({ ...inherited, __abyssAdvisorView: true, valid: true })
      .valid,
  ).toBe(false);
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <AbyssAdvisorPanel snapshot={input} />
      </I18nextProvider>,
    );
  });
  expect(reads).toBe(0);
  const toggle = tree.root.findByType('button');
  const controlled = tree.root.findByProps({
    id: toggle.props['aria-controls'],
  });
  expect(controlled.props.hidden).toBe(true);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(controlled.props.hidden).toBe(false);
  expect(JSON.stringify(tree.toJSON())).toContain('No estimate');
  act(() => toggle.props.onClick());
  act(() => toggle.props.onClick());
  expect(reads).toBe(1);
});

test('does not derive while collapsed and derives once when opened', () => {
  const derive = spyOn(advisor, 'deriveAbyssAdvisor');
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <AbyssAdvisorPanel snapshot={snapshot} />
      </I18nextProvider>,
    );
  });
  expect(derive).not.toHaveBeenCalled();
  const toggle = tree.root.findByProps({
    'data-testid': 'abyss-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  expect(derive).toHaveBeenCalledTimes(1);
  expect(
    tree.root.findByProps({ 'data-testid': 'abyss-advisor-report' }),
  ).toBeDefined();
  act(() => toggle.props.onClick());
  act(() => toggle.props.onClick());
  expect(derive).toHaveBeenCalledTimes(1);
  derive.mockRestore();
});
