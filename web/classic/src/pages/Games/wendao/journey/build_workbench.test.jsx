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
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import zh from '../../../../i18n/locales/zh-CN.json';
import BuildWorkbench from './BuildWorkbench';
import { diffBuildSnapshots, evaluateBuild } from './build_workbench';

const equip = { weapon_charm: 1, robe: 2, pendant: 3, boots: 4 };
const hero = {
  class: 'warrior',
  gear_bag: [
    {
      id: 1,
      slot: 'weapon_charm',
      element: 0,
      enhance: 1,
      base: { stat: 'damage', val: 5 },
      enchant: 'haste',
    },
    { id: 2, slot: 'robe', element: 0, base: { stat: 'vigor', val: 20 } },
    {
      id: 3,
      slot: 'pendant',
      element: 3,
      affixes: [{ stat: 'focus', val: 3 }],
    },
    { id: 4, slot: 'boots', element: 3, base: { stat: 'speed', val: 4 } },
  ],
  equip: { robe: 2 },
  equip_summary: { total_mods: { vigor: 20 } },
  beasts: [
    { id: 1, kind: 'gui', power: 12, mods: { vigor: 12, ward: 1 } },
    {
      id: 2,
      kind: 'que',
      power: 14,
      awaken: 3,
      stage: 2,
      mods: { damage: 5, speed: 8 },
    },
    { id: 3, kind: 'hu', power: 4 },
    { id: 4, kind: 'baihu', hatch: 1000 },
  ],
  beast_out: 1,
  arms: {
    weapons: ['sword', 'fan'],
    skills: ['quake', 'nova'],
    loadout: { weapons: ['sword'], skill: 'quake' },
  },
  build_presets: [
    { name: 'Fire', equip, beast: 2, weapons: ['fan'], skill: 'nova' },
    null,
    { weapons: ['sword'], skill: 'quake' },
  ],
  max_hp: 110,
  sheet: { hp: [{ key: 'class', n: 100 }] },
  block: 12,
  strength: 1,
  cards: [{ up: true }],
  meridian_summary: { mods: { damage: 4, haste: 3 }, beast_pct: 10 },
  beast_bonds: { mods: { focus: 2 }, power_pct: 20 },
  tribulation: {
    trials: [{ seal: true }, { seal: false }],
    seal_hp: 15,
    seal_damage: 2,
  },
  fight_mods: { vigor: 57, damage: 12, haste: 3, ward: 1, focus: 2 },
};

describe('journey build snapshots', () => {
  test('2+2 scores both sets, resonates with the second element and counts permanent sources once', () => {
    const before = structuredClone(hero);
    const current = evaluateBuild(hero);
    const preview = evaluateBuild(hero, { presetIndex: 0 });
    expect(preview).toEqual(
      evaluateBuild(hero, { equip, beast: 2, weapons: ['fan'], skill: 'nova' }),
    );
    expect(current.mods).toMatchObject({ vigor: 69, damage: 12, ward: 2 });
    expect(preview.score).toBe(310);
    expect(preview.mods).toMatchObject({
      vigor: 57,
      damage: 41,
      speed: 12,
      haste: 16,
      focus: 5,
      pierce: 1,
      ward: 1,
    });
    expect(preview.sets).toEqual([
      { element: 0, pieces: 2 },
      { element: 3, pieces: 2 },
    ]);
    expect(preview.beastSetup).toEqual({
      kind: 'que',
      power: 17,
      stage: 2,
      resonance: true,
    });
    expect(preview.style).toBe('resonance');
    expect(diffBuildSnapshots(current, preview)).toMatchObject({
      deltaScore: 270,
      deltaHP: -12,
      deltaDmgPct: 29,
      deltaSpeedPct: 12,
      deltaCdPct: 13,
      deltaSkillCdPct: 3,
      deltaPierce: 1,
      deltaWard: -1,
      resonanceChange: 1,
      setChange: { gained: preview.sets, lost: [] },
    });
    expect(diffBuildSnapshots(preview, current)).toMatchObject({
      resonanceChange: -1,
      setChange: { gained: [], lost: preview.sets },
    });
    expect(hero).toEqual(before);
  });

  test('four-piece bonuses stack, fox matches any set and capped modifiers stay capped when swapping', () => {
    const full = {
      ...hero,
      equip,
      gear_bag: hero.gear_bag.map((item) => ({
        ...item,
        element: 0,
        score: 100,
      })),
      relic_bonuses: [{ mods: { pierce: 5, haste: 80 } }],
      fight_mods: { pierce: 5, haste: 80 },
      equip_summary: { total_mods: { pierce: 2, haste: 5 } },
    };
    const current = evaluateBuild(full);
    expect(current.sets).toEqual([
      { element: 0, pieces: 2 },
      { element: 0, pieces: 4 },
    ]);
    expect(current.score).toBe(576);
    expect(current.resonance).toBe(false);
    expect(current.style).toBe('sword');
    expect(evaluateBuild(full, { beast: 3 }).resonance).toBe(true);
    const empty = evaluateBuild(full, { presetIndex: 2 });
    expect(empty).toMatchObject({
      beast: 0,
      equip: {},
      sets: [],
      style: 'balanced',
      score: 0,
    });
    expect(diffBuildSnapshots(current, empty)).toMatchObject({
      deltaPierce: 0,
      deltaCdPct: 0,
      deltaReachPct: -15,
    });
  });

  test('invalid saved gear is skipped, an egg cannot replace a hatched beast, and empty presets clear slots', () => {
    const preset = { equip: { boots: 2, pendant: 99, robe: 2 }, beast: 4 };
    expect(
      evaluateBuild({ ...hero, build_presets: [preset] }, { presetIndex: 0 }),
    ).toMatchObject({
      equip: { robe: 2 },
      beast: 1,
      style: 'guard',
      resonance: false,
    });
    expect(evaluateBuild(hero, { equip: { boots: 4 }, beast: 0 }).style).toBe(
      'swift',
    );
    expect(evaluateBuild(hero, { equip: {}, beast: 3 }).resonance).toBe(false);
  });
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});
let rendered;
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});
const find = (id) =>
  rendered.root.findByProps({ 'data-testid': 'workbench-' + id });
const click = (id) =>
  act(async () => {
    await find(id).props.onClick();
  });
const choose = (id, value) =>
  act(() => find(id).props.onChange({ target: { value: String(value) } }));
function mount(action = mock(async () => ({ hero }))) {
  const onEquip = mock(async () => true);
  const onPractice = mock();
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <BuildWorkbench
          hero={hero}
          act={action}
          onEquip={onEquip}
          onPractice={onPractice}
        />
      </I18nextProvider>,
    );
  });
  return { action, onEquip, onPractice };
}

describe('local workbench', () => {
  test('switching, editing and sending the candidate to practice never fetch or submit', async () => {
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw Error('unexpected request');
    });
    try {
      const { action, onEquip, onPractice } = mount();
      expect(find('mode-1').props.disabled).toBe(true);
      expect(
        find('beast')
          .findAllByType('option')
          .map((o) => o.props.value),
      ).toEqual([0, 1, 2, 3]);
      await click('mode-2');
      expect(find('robe').props.value).toBe(0);
      await click('mode-current');
      expect(find('robe').props.value).toBe(2);
      choose('weapon_charm', 1);
      choose('beast', 2);
      choose('skill', 'nova');
      choose('weapon-0', 'fan');
      await click('mode-0');
      expect(find('delta-damage').children).toEqual(['+29%']);
      expect(find('delta-vigor').children).toEqual(['-12']);
      await click('mode-free');
      await click('practice');
      expect(onPractice.mock.calls[0][0]).toMatchObject({
        weapons: ['fan'],
        skill: 'nova',
        beast: { kind: 'que', resonance: false },
        mods: { damage: 31 },
      });
      expect(action).not.toHaveBeenCalled();
      expect(onEquip).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
  test('applying saved slot zero sends exactly one preset action', async () => {
    const { action, onEquip } = mount();
    await click('mode-0');
    await click('apply');
    expect(action.mock.calls).toEqual([['apply_build_preset', { index: 0 }]]);
    expect(onEquip).not.toHaveBeenCalled();
  });
  test('free edits apply only changed slots and save after successful writes', async () => {
    const { action, onEquip } = mount();
    choose('weapon-1', 'fan');
    choose('skill', 'nova');
    choose('robe', 0);
    choose('boots', 4);
    choose('beast', 0);
    choose('save', 1);
    await click('apply');
    expect(onEquip.mock.calls[0].slice(0, 2)).toEqual([
      ['sword', 'fan'],
      'nova',
    ]);
    expect(action.mock.calls).toEqual([
      ['unequip_gear', { item: 'robe' }],
      ['equip_gear', { index: 4 }],
      ['summon', { beast: 0 }],
      ['save_build_preset', { index: 1, name: '' }],
    ]);
  });
  test('a rejected change stops the sequence before summon or overwrite', async () => {
    const { action } = mount(mock(async () => null));
    choose('boots', 4);
    choose('beast', 2);
    choose('save', 0);
    await click('apply');
    expect(action.mock.calls).toEqual([['equip_gear', { index: 4 }]]);
    expect(find('boots').props.value).toBe(4);
  });
});

test('advisor uses the worn baseline through previews and keeps the draft and action payloads intact', async () => {
  const { action, onEquip } = mount();
  const toggle = () =>
    rendered.root.findByProps({ 'data-testid': 'build-advisor-toggle' });
  expect(toggle().props['aria-expanded']).toBe(false);
  choose('boots', 4);
  act(() => toggle().props.onClick());
  const report = () =>
    rendered.root.findByProps({ 'data-testid': 'build-advisor-report' });
  const baseline = report().props;
  expect(find('boots').props.value).toBe(4);
  await click('mode-0');
  expect(report().props).toBe(baseline);
  expect(find('delta-damage').children).toEqual(['+29%']);
  await click('mode-free');
  act(() => toggle().props.onClick());
  expect(action).not.toHaveBeenCalled();
  expect(onEquip).not.toHaveBeenCalled();
  choose('save', 0);
  await click('apply');
  expect(action.mock.calls).toEqual([
    ['equip_gear', { index: 4 }],
    ['save_build_preset', { index: 0, name: 'Fire' }],
  ]);
});

test('compact workbench can open the advisor with no bag or saved slots', () => {
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <BuildWorkbench hero={{}} />
      </I18nextProvider>,
    );
  });
  act(() =>
    rendered.root
      .findByProps({ 'data-testid': 'build-advisor-toggle' })
      .props.onClick(),
  );
  expect(find('mode-0').props.disabled).toBe(true);
  expect(find('apply').props.disabled).toBe(true);
  expect(JSON.stringify(rendered.toJSON())).toContain(
    i18n.t('games.wendao.buildAdvisor.noPresets'),
  );
});

test('compact fight totals and summary gear give the same baseline and clear delta', () => {
  const bag = [hero.gear_bag[1]];
  for (const source of [
    { gear_bag: bag, equip: { robe: 2 } },
    { sheet: { equip: { equipped: { robe: bag[0] } } } },
  ]) {
    const data = { ...source, fight_mods: { vigor: 56, damage: 7 } };
    const current = evaluateBuild(data);
    expect(current.mods).toMatchObject({ vigor: 56, damage: 7 });
    expect(current.equip).toEqual({ robe: 2 });
    const empty = evaluateBuild(data, { equip: {} });
    expect(empty.mods).toMatchObject({ vigor: 36, damage: 7 });
    expect(diffBuildSnapshots(current, empty).deltaHP).toBe(-20);
  }
});

test('the workbench cannot summon a patrolling beast or submit its blocked preset', async () => {
  const action = mock(async () => true);
  const away = { ...hero, beast_patrols: [{ beast_id: 2, ready: true }] };
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <BuildWorkbench hero={away} act={action} />
      </I18nextProvider>,
    );
  });
  const values = find('beast')
    .findAllByType('option')
    .map((o) => o.props.value);
  expect(values).toEqual([0, 1, 3]);
  await click('mode-0');
  expect(find('apply').props.disabled).toBe(true);
  await click('apply');
  expect(action).not.toHaveBeenCalled();
});

test('a damaged snapshot cannot break the workbench before the advisor opens', () => {
  const bad = {
    gear_bag: [null, { id: 3, slot: '__proto__' }],
    beasts: [null, { id: 9, kind: 'constructor' }],
    arms: { weapons: {}, skills: 9, loadout: { weapons: 42, skill: {} } },
    cards: {},
    sheet: { hp: 123 },
    relic_bonuses: [null],
    tribulation: { trials: {} },
    build_presets: [{ name: {}, weapons: 1, skill: {} }],
  };
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <BuildWorkbench hero={bad} initialSelection={{ mode: 0 }} />
      </I18nextProvider>,
    );
  });
  const toggle = rendered.root.findByProps({
    'data-testid': 'build-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  expect(find('apply').props.disabled).toBe(true);
  expect(JSON.stringify(rendered.toJSON())).toContain(
    i18n.t('games.wendao.buildAdvisor.invalid'),
  );
});
