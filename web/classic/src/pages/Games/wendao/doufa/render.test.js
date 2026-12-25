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
import { afterEach, describe, expect, test } from 'bun:test';
import { createFight, trialSetup } from './engine';
import { aggregateHitEvents, createRenderer } from './render';

const saved = {};

function makeContext() {
  const calls = { fillText: [], jadeStrokes: 0 };
  const state = {};
  const context = new Proxy(state, {
    get(target, property) {
      if (property === 'fillText') {
        return (...args) => calls.fillText.push(args);
      }
      if (property === 'stroke') {
        return () => {
          if (target.strokeStyle === '#3f7a5a') calls.jadeStrokes++;
        };
      }
      if (property === 'measureText') return () => ({ width: 20 });
      if (property === 'createLinearGradient') {
        return () => ({ addColorStop() {} });
      }
      if (!(property in target)) target[property] = () => {};
      return target[property];
    },
    set(target, property, value) {
      target[property] = value;
      return true;
    },
  });
  return { context, calls };
}

function installCanvas() {
  const root = makeContext();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => root.context,
  };
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.document = {
    documentElement: { classList: { contains: () => false } },
    body: { getAttribute: () => null },
    createElement: () => {
      const layer = makeContext();
      return {
        width: 0,
        height: 0,
        getContext: () => layer.context,
      };
    },
  };
  return { canvas, calls: root.calls };
}

function dummyFight() {
  const fight = createFight(
    17,
    trialSetup('warrior', ['sword'], 'quake', 'altar', [
      [{ foe: 'training_dummy', n: 1 }],
    ]),
  );
  const dummy = {
    id: 101,
    kind: 'training_dummy',
    x: 8000,
    y: 8000,
    r: 300,
    hp: 50000,
    maxHp: 50000,
    state: 0,
    t: 0,
    a: 0,
    n: 0,
    cool: 0,
    touch: 0,
    bladeHit: 0,
    kx: 0,
    ky: 0,
    flash: 0,
    slow: 0,
    phase: 0,
    pat: 0,
  };
  const other = { ...dummy, id: 102, kind: 'slime', x: 9000 };
  fight.foes = [dummy, other];
  fight.marks = [];
  fight.strikes = [];
  fight.drops = [];
  fight.shots = [];
  return fight;
}

function runMode(reduced) {
  const { canvas, calls } = installCanvas();
  const renderer = createRenderer(canvas, {
    reduced,
    labels: {},
    externalHud: true,
  });
  renderer.resize(160, 160);
  const fight = dummyFight();
  renderer.draw(fight, []);
  const events = [
    { k: 'hit', x: 8000, y: 8000, n: 100 },
    { k: 'hit', x: 8000, y: 8000, n: 200 },
    { k: 'hit', x: 9000, y: 8000, n: 400 },
  ];
  const original = events.map((event) => ({ ...event }));
  renderer.draw(fight, events);
  const firstBatchTexts = calls.fillText.map((args) => String(args[0]));
  renderer.draw(fight, [{ k: 'hit', x: 8000, y: 8000, n: 50 }]);
  const allTexts = calls.fillText.map((args) => String(args[0]));
  return {
    calls,
    events,
    original,
    firstBatchTexts,
    allTexts,
  };
}

afterEach(() => {
  if (saved.window === undefined) delete globalThis.window;
  else globalThis.window = saved.window;
  if (saved.document === undefined) delete globalThis.document;
  else globalThis.document = saved.document;
  if (saved.getComputedStyle === undefined) delete globalThis.getComputedStyle;
  else globalThis.getComputedStyle = saved.getComputedStyle;
});

describe('doufa renderer hit aggregation', () => {
  test.each([false, true])(
    'collapses one frame of dummy hits in %s motion mode',
    (reduced) => {
      const result = runMode(reduced);
      expect(result.events).toEqual(result.original);
      expect(
        result.firstBatchTexts.filter((text) => text === '300'),
      ).toHaveLength(1);
      expect(
        result.firstBatchTexts.filter((text) => text === '400'),
      ).toHaveLength(1);
      expect(result.allTexts.filter((text) => text === '50')).toHaveLength(1);
    },
  );

  test('keeps separate foes and batches independent', () => {
    const fight = dummyFight();
    const first = [
      { k: 'hit', x: 8000, y: 8000, n: 8 },
      { k: 'hit', x: 8000, y: 8000, n: 9 },
      { k: 'hit', x: 9000, y: 8000, n: 4 },
    ];
    const second = [{ k: 'hit', x: 8000, y: 8000, n: 3 }];
    expect(aggregateHitEvents(fight, first)).toEqual([
      { k: 'hit', x: 8000, y: 8000, n: 17 },
      { k: 'hit', x: 9000, y: 8000, n: 4 },
    ]);
    expect(aggregateHitEvents(fight, second)).toEqual(second);
    expect(first).toEqual([
      { k: 'hit', x: 8000, y: 8000, n: 8 },
      { k: 'hit', x: 8000, y: 8000, n: 9 },
      { k: 'hit', x: 9000, y: 8000, n: 4 },
    ]);
  });
});
