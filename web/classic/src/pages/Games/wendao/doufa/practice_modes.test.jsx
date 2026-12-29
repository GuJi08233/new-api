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
import { describe, expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import DamageBreakdown from './DamageBreakdown';
import DoufaPractice from './index';
import Fight from './Fight';
import {
  BTN_ATTACK,
  BTN_SKILL,
  FPS,
  createFight,
  pack,
  step,
  summary,
  trialSetup,
} from './engine';
import {
  buildPracticeSetup,
  getPracticeTargets,
  PRACTICE_DURATION_TICKS,
} from './practice_targets';
import {
  choosePracticeBaseline,
  practiceDamageShares,
  practiceHistoryReducer,
} from './practice_history';

const targets = getPracticeTargets((key) => key);

function startPractice(target, heroProfile) {
  const setup = buildPracticeSetup({
    encounter: targets.find((item) => item.target === target),
    cls: 'warrior',
    heroProfile,
    hpScale: 200,
    dmgScale: 150,
  });
  expect(setup.practiceTarget).toBe(target);
  expect(setup).not.toHaveProperty('scale');
  const fight = createFight(11, setup);
  expect(fight).not.toBeNull();
  for (let i = 0; i < 50; i++) step(fight, 0);
  return fight;
}

describe('timed practice targets', () => {
  test('the default dummy remains alone, stationary and harmless for 30 seconds', () => {
    expect(targets[0]).toMatchObject({ id: 'training_dummy', target: 'dummy' });
    const fight = startPractice('dummy');
    expect(PRACTICE_DURATION_TICKS).toBe(1800);
    for (let i = fight.tick; i < PRACTICE_DURATION_TICKS; i++) step(fight, 0);
    expect(fight.foes).toHaveLength(1);
    expect(fight.foes[0]).toMatchObject({
      kind: 'training_dummy',
      hp: 50000,
      x: fight.bossX,
      y: fight.bossY,
    });
    expect(fight.taken).toBe(0);
  });

  test('the same inputs yield the original dummy replay and damage totals', () => {
    const waves = [[{ foe: 'training_dummy', n: 1 }]];
    const old = createFight(
      37,
      trialSetup('ranger', undefined, undefined, 'altar', waves),
    );
    const current = createFight(
      37,
      buildPracticeSetup({ encounter: targets[0], cls: 'ranger' }),
    );
    const attack = pack(-1, -1, BTN_ATTACK);
    for (let i = 0; i < PRACTICE_DURATION_TICKS; i++) {
      step(old, attack);
      step(current, attack);
    }
    expect(old.dealt).toBeGreaterThan(0);
    expect(summary(current)).toEqual(summary(old));
    expect(current).toMatchObject({
      weaponDmg: old.weaponDmg,
      hits: old.hits,
      peakCombo: old.peakCombo,
    });
  });

  test('the general fires, shields for two seconds, then takes full damage again', () => {
    const fight = startPractice('armored');
    expect(fight.foes).toHaveLength(1);
    const general = fight.foes[0];
    expect(general.hp).toBe(60000);
    let fired = false;
    for (let i = fight.tick; i < 4 * FPS - 1; i++) {
      step(fight, 0);
      if (fight.shots.some((shot) => shot.hostile)) fired = true;
    }
    expect(fired).toBe(true);
    const swing = () => {
      fight.p.x = general.x;
      fight.p.y = general.y + 5000;
      step(fight, pack(-1, -1, BTN_ATTACK));
    };
    swing();
    expect(fight).toMatchObject({ dealt: 9, maxHit: 9, weaponDmg: 9 });
    for (let i = fight.tick; i < 6 * FPS - 1; i++) step(fight, 0);
    swing();
    expect(fight).toMatchObject({
      dealt: 27,
      maxHit: 18,
      weaponDmg: 27,
      hits: 2,
    });
    expect(general.hp).toBe(60000 - 27);
  });

  test('area damage counts each enemy and the next pack joins the survivors', () => {
    const fight = startPractice('swarm', { mods: { damage: 100 } });
    expect(fight.foes).toHaveLength(8);
    for (const foe of fight.foes.slice(0, 5)) {
      foe.x = fight.p.x;
      foe.y = fight.p.y - 5000;
    }
    step(fight, pack(-1, -1, BTN_SKILL));
    expect(fight).toMatchObject({
      kills: 5,
      hits: 5,
      maxHit: 68,
      dealt: 340,
      skillDmg: 340,
    });
    expect(fight.foes).toHaveLength(3);
    for (let i = 0; i < 50; i++) step(fight, 0);
    expect(fight.foes).toHaveLength(11);
    expect(fight.won).toBe(false);
  });
});

describe('per-target comparisons', () => {
  test('switching targets restores each history and session best without a DOM', async () => {
    const i18n = createInstance();
    await i18n.init({ lng: 'zh-CN', resources: {} });
    let view;
    act(() => {
      view = create(
        <I18nextProvider i18n={i18n}>
          <DoufaPractice />
        </I18nextProvider>,
      );
    });
    const byId = (id) =>
      view.root.findByProps({ 'data-testid': 'doufa-' + id });
    const click = (node) => act(() => node.props.onClick());
    const cases = [
      ['training_dummy', 'dummy', 3000],
      ['armored', 'armored', 1200],
      ['swarm', 'swarm', 15000],
    ];
    try {
      expect(byId('encounter-training_dummy').props['aria-pressed']).toBe(true);
      for (const [id, target, dealt] of cases) {
        if (target !== 'dummy') click(byId('encounter-' + id));
        expect(
          view.root.findAllByProps({ 'data-testid': 'doufa-session-best' }),
        ).toHaveLength(0);
        click(view.root.findByProps({ theme: 'solid', block: true }));
        const fight = view.root.findByType(Fight).props;
        expect(fight.durationTicks).toBe(1800);
        expect(fight.setup.practiceTarget).toBe(target);
        act(() =>
          fight.onFinish({
            timedOut: true,
            tick: 1800,
            hp: 100,
            dealt,
            weaponDmg: dealt,
            maxHit: 77,
          }),
        );
        expect(byId('damage-recap').findByProps({ children: 77 })).toBeTruthy();
        click(view.root.findByProps({ children: i18n.t('换个搭配') }));
      }
      for (const [id, , dealt] of cases) {
        click(byId('encounter-' + id));
        const rows = byId('practice-history')
          .findAllByType('button')
          .filter((node) => node.props['aria-pressed'] !== undefined);
        expect(rows).toHaveLength(1);
        expect(rows[0].props['aria-pressed']).toBe(true);
        expect(
          rows[0].findByProps({ role: 'img' }).props['aria-label'],
        ).toContain('法宝 100%');
        const stats = rows[0]
          .findAllByType('small')
          .map((node) => node.children.join(''))
          .join(' ');
        expect(stats).toContain(i18n.t('总伤 {{dealt}}', { dealt }));
        expect(stats).toContain('77');
        expect(
          byId('session-best').findByProps({ className: 'na-tabular-nums' })
            .children[0],
        ).toContain(String(dealt));
        click(byId('clear-history'));
        expect(byId('practice-history').findAllByType('button')).toHaveLength(
          0,
        );
      }
    } finally {
      act(() => view.unmount());
    }
  });

  test('keeps five runs per target, with independent best, pin, eviction and clear', () => {
    let state = {};
    const append = (target, id, dps, complete = true) => {
      state = practiceHistoryReducer(state, {
        type: 'append',
        target,
        record: { id, dps, complete },
      });
    };
    const baseline = (target) =>
      choosePracticeBaseline(state[target].records, state[target].pinnedId);

    append('dummy', 1, 100);
    append('armored', 2, 50);
    append('dummy', 3, 120);
    state = practiceHistoryReducer(state, {
      type: 'pin',
      target: 'dummy',
      id: 1,
    });
    for (let id = 4; id <= 9; id++) append('swarm', id, id * 100, id !== 9);
    expect(state.swarm.records.map((r) => r.id)).toEqual([9, 8, 7, 6, 5]);
    expect(baseline('swarm')).toBe(8);
    expect(baseline('dummy')).toBe(1);
    expect(baseline('armored')).toBe(2);
    state = practiceHistoryReducer(state, { type: 'clear', target: 'swarm' });
    expect(state.swarm.records).toEqual([]);
    expect(baseline('swarm')).toBeNull();
    expect(baseline('dummy')).toBe(1);
    for (let id = 10; id <= 13; id++) append('dummy', id, 90);
    expect(state.dummy.records.map((r) => r.id)).toEqual([13, 12, 11, 10, 3]);
    expect(baseline('dummy')).toBe(3);
    append('dummy', 14, 150);
    expect(baseline('dummy')).toBe(14);
    expect(baseline('armored')).toBe(2);
  });
});

describe('damage breakdown', () => {
  test('three simultaneous hits retain their individual sources and largest hit', () => {
    const fight = startPractice('dummy', {
      beast: { kind: 'yuan', power: 80, stage: 2 },
    });
    fight.p.x = fight.bossX;
    fight.p.y = fight.bossY + 5000;
    fight.beast.cd = 1;
    step(fight, pack(-1, -1, BTN_ATTACK | BTN_SKILL));
    expect(fight).toMatchObject({
      weaponDmg: 18,
      skillDmg: 34,
      beastDmg: 52,
      dealt: 104,
      hits: 3,
      combo: 3,
      peakCombo: 3,
      maxHit: 52,
    });
    expect(
      practiceDamageShares(fight.weaponDmg, fight.skillDmg, fight.beastDmg),
    ).toEqual({ weaponPct: 17, skillPct: 33, beastPct: 50 });
  });

  test.each([
    [1, 1, 1],
    [1, 1, 4],
    [0, 0, 10],
    [1, 0, 199],
  ])(
    'integer shares for %i / %i / %i sum to 100 without crediting absent sources',
    (weapon, skill, beast) => {
      const { weaponPct, skillPct, beastPct } = practiceDamageShares(
        weapon,
        skill,
        beast,
      );
      expect(weaponPct + skillPct + beastPct).toBe(100);
      if (!weapon) expect(weaponPct).toBe(0);
      if (!skill) expect(skillPct).toBe(0);
    },
  );

  test('invalid damage sources and zero totals yield zero shares without coercion', () => {
    const empty = { weaponPct: 0, skillPct: 0, beastPct: 0 };
    for (const value of [0, NaN, Infinity, -1, 1e307, 1n, Symbol()]) {
      expect(practiceDamageShares(value, 0, 0)).toEqual(empty);
    }
    expect(practiceDamageShares(0.5, 0.5, 0)).toEqual(empty);
    expect(practiceDamageShares(Number.MAX_SAFE_INTEGER, 0, 1)).toEqual(empty);
  });

  test('recap and compact bars expose the same safe percentages', async () => {
    const i18n = createInstance();
    await i18n.init({ lng: 'zh-CN', resources: {} });
    for (const compact of [false, true]) {
      const view = create(
        <I18nextProvider i18n={i18n}>
          <DamageBreakdown compact={compact} />
          <DamageBreakdown
            compact={compact}
            weaponDmg={10}
            skillDmg={20}
            beastDmg={70}
          />
          <DamageBreakdown
            compact={compact}
            weaponDmg={NaN}
            skillDmg={Infinity}
            beastDmg={-1}
          />
        </I18nextProvider>,
      );
      try {
        const bars = view.root.findAllByProps({ role: 'img' });
        expect(bars.map((bar) => bar.props['aria-label'])).toEqual([
          '伤害占比：法宝 0%，法术 0%，灵兽 0%',
          '伤害占比：法宝 10%，法术 20%，灵兽 70%',
          '伤害占比：法宝 0%，法术 0%，灵兽 0%',
        ]);
        expect(
          bars[2].children.map((node) => node.props.style.flexGrow),
        ).toEqual([0, 0, 0]);
      } finally {
        view.unmount();
      }
    }
  });
});
