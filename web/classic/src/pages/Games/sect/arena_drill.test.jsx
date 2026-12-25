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
import { beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../i18n/locales/zh-CN.json';
import ArenaDrillCard from './ArenaDrillCard';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const fresh = { day, probes: [], done: false };
const first = { combo: [0, 1, 2], exact: 1, misplaced: 2 };
const second = { combo: [1, 0, 2], exact: 3, misplaced: 0 };
const finished = {
  day,
  done: true,
  probes: [first, second],
  enemy: [0, 2, 3],
  counters: [1, 0, 2],
  final: second,
  grade: 'perfect',
  reward: { stone: 68, essence: 9, exp: 50 },
};

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

function drillFixture(load, submit) {
  let tree;
  const page = (busy) => (
    <I18nextProvider i18n={i18n}>
      <ArenaDrillCard busy={busy} load={load} submit={submit} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(false));
  });
  const button = (name) =>
    tree.root
      .findAllByType('button')
      .find(
        (node) => node.props['aria-label'] === name || textOf(node) === name,
      );
  const click = async (target) => {
    const node = typeof target === 'string' ? button(target) : target;
    expect(node.props.disabled).toBeFalsy();
    await act(async () => node.props.onClick());
  };
  return {
    tree,
    button,
    click,
    toggle: () =>
      click(tree.root.findByProps({ className: 'sc-drill-toggle' })),
    move: (index) => tree.root.findByProps({ 'data-move': index }),
    slot: (index) => tree.root.findByProps({ 'data-slot': index }),
    text: () => textOf(tree.root.findByType('section')),
    busy: (value) => act(() => tree.update(page(value))),
    unmount: () => act(() => tree.unmount()),
  };
}

test('展开才读盘，四势循环、撤槽与交换均保留槽位，忙碌和同帧双击只提交一次', async () => {
  const load = mock()
    .mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce({ ...fresh, probes: [first] });
  let resolve;
  const submit = mock(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const ui = drillFixture(load, submit);
  try {
    expect(load).not.toHaveBeenCalled();
    expect(ui.text()).toContain('演武破招阵');
    await ui.toggle();
    expect(ui.button('试招').props.disabled).toBe(true);
    expect(ui.button('破招三连').props.disabled).toBe(true);
    ['玄罡盾', '破军剑', '惊鸿刺', '灵犀步'].forEach((target, i) => {
      expect(textOf(ui.move(i))).toContain('克 ' + target);
    });
    await ui.click(ui.move(2));
    expect(ui.move(2).props['aria-pressed']).toBe(true);
    expect(ui.move(2).props.disabled).toBe(true);
    await ui.click(ui.move(3));
    await ui.click(ui.move(0));
    expect(ui.move(1).props.disabled).toBe(true);
    await ui.click(ui.slot(1));
    expect(ui.move(3).props.disabled).toBeFalsy();
    await ui.click(ui.move(1));
    await ui.click('交换第 1 式与第 3 式');
    expect([0, 1, 2].map((i) => textOf(ui.slot(i)))).toEqual([
      '1破军剑',
      '2灵犀步',
      '3玄罡盾',
    ]);
    ui.busy(true);
    expect(ui.button('试招').props.disabled).toBe(true);
    ui.busy(false);
    let posting;
    act(() => {
      const send = ui.button('试招').props.onClick;
      posting = send();
      send();
    });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('probe', {
      combo: first.combo,
      expected_day: day,
    });
    expect(ui.slot(1).props.disabled).toBe(true);
    await act(async () => {
      resolve(first);
      await posting;
    });
    expect(ui.text()).toContain('精准正克 1');
    expect(ui.text()).toContain('错位克制 2');
    expect(ui.button('已试过此连招').props.disabled).toBe(true);
    expect(ui.text()).not.toContain('金人真招');
    expect(ui.text()).not.toContain('灵石 +');
  } finally {
    ui.unmount();
  }
});

test('两次试招后只可结算，确认前可撤回，复盘按服务端实收展示', async () => {
  const submit = mock(async () => finished);
  const ui = drillFixture(
    async () => ({ ...fresh, probes: [first, second] }),
    submit,
  );
  try {
    await ui.toggle();
    for (const move of [0, 1, 3]) await ui.click(ui.move(move));
    expect(ui.button('试招').props.disabled).toBe(true);
    await ui.click('破招三连');
    await ui.click('再想想');
    expect(submit).not.toHaveBeenCalled();
    await ui.click(ui.slot(2));
    await ui.click(ui.move(2));
    await ui.click('交换第 1 式与第 2 式');
    await ui.click('破招三连');
    await ui.click('确认破阵');
    expect(submit).toHaveBeenCalledWith('settle', {
      combo: second.combo,
      expected_day: day,
    });
    expect(ui.text()).toContain('剑心通明·绝杀');
    expect(ui.text()).toContain('金人真招破军剑 · 玄罡盾 · 惊鸿刺');
    expect(ui.text()).toContain('正克剑势灵犀步 · 破军剑 · 玄罡盾');
    expect(ui.text()).toContain('灵石 +68 · 器魂 +9 · 修为 +50');
    expect(ui.button('试招')).toBeUndefined();
    expect(ui.button('破招三连')).toBeUndefined();
    expect(ui.tree.root.findAllByProps({ 'data-slot': 1 })).toHaveLength(0);
  } finally {
    ui.unmount();
  }
});

test('满仓禁用试招和结算，刷新后可直接结算，跨日拒绝后恢复新盘并清空连招', async () => {
  const load = mock()
    .mockResolvedValueOnce({ ...fresh, full: true })
    .mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce({ ...fresh, day: '2026-12-26' });
  const submit = mock(async () => null);
  const ui = drillFixture(load, submit);
  try {
    await ui.toggle();
    expect(ui.move(0).props.disabled).toBe(true);
    expect(ui.button('试招').props.disabled).toBe(true);
    expect(ui.button('破招三连').props.disabled).toBe(true);
    await ui.click('刷新演武战报');
    for (const move of [1, 0, 2]) await ui.click(ui.move(move));
    await ui.click('破招三连');
    await ui.click('确认破阵');
    expect(submit).toHaveBeenCalledWith('settle', {
      expected_day: day,
      combo: [1, 0, 2],
    });
    expect(ui.text()).toContain('2026-12-26');
    expect(ui.button('破招三连').props.disabled).toBe(true);
    expect(ui.move(1).props['aria-pressed']).toBe(false);
  } finally {
    ui.unmount();
  }
});

test('读盘失败后重试，未结算时即使收到意外终局字段也不渲染答案', async () => {
  const load = mock()
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockResolvedValueOnce({ ...finished, done: false });
  const ui = drillFixture(load, mock());
  try {
    await ui.toggle();
    expect(ui.tree.root.findByProps({ role: 'alert' })).toBeDefined();
    await ui.click('刷新演武战报');
    expect(ui.text()).toContain('精准正克 3');
    expect(ui.text()).not.toContain('金人真招');
    expect(ui.text()).not.toContain('正克剑势');
    expect(ui.text()).not.toContain('剑心通明');
    expect(ui.text()).not.toContain('器魂 +');
  } finally {
    ui.unmount();
  }
});

test('结算响应丢失时从战报恢复，保留真实修为且不再开放破阵', async () => {
  const load = mock()
    .mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce({
      ...finished,
      probes: [],
      reward: { stone: 68, essence: 9, exp: 0.001 },
    });
  const submit = mock(async () => null);
  const ui = drillFixture(load, submit);
  try {
    await ui.toggle();
    for (const move of second.combo) await ui.click(ui.move(move));
    await ui.click('破招三连');
    await ui.click('确认破阵');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(ui.text()).toContain('修为 +0.001');
    expect(ui.button('破招三连')).toBeUndefined();
    expect(ui.tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  } finally {
    ui.unmount();
  }
});

test('试招发送后卸载，迟到的回应不再触发读盘', async () => {
  let finish;
  const load = mock(async () => fresh);
  const ui = drillFixture(
    load,
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await ui.toggle();
  for (const move of first.combo) await ui.click(ui.move(move));
  let pending;
  act(() => {
    pending = ui.button('试招').props.onClick();
  });
  ui.unmount();
  finish(first);
  await pending;
  expect(load).toHaveBeenCalledTimes(1);
});

test('卸载时取消正在等待的读盘', async () => {
  let finish;
  const load = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const ui = drillFixture(load, mock());
  let pending;
  act(() => {
    pending = ui.tree.root
      .findByProps({ className: 'sc-drill-toggle' })
      .props.onClick();
  });
  ui.unmount();
  expect(load.mock.calls[0][0].aborted).toBe(true);
  finish(finished);
  await pending;
});

for (const replayed of [false, true]) {
  test(`迟到的结算不闪现昨日答案，回拉确认换阵后清空槽位（重放 ${replayed}）`, async () => {
    let finish;
    const load = mock()
      .mockResolvedValueOnce(fresh)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    const submit = mock(async () => ({ ...finished, replayed }));
    const ui = drillFixture(load, submit);
    try {
      await ui.toggle();
      for (const move of second.combo) await ui.click(ui.move(move));
      await ui.click('破招三连');
      let posting;
      await act(async () => {
        const send = ui.button('确认破阵').props.onClick;
        posting = send();
        send();
      });
      expect(submit).toHaveBeenCalledTimes(1);
      expect(load).toHaveBeenCalledTimes(2);
      expect(ui.text()).not.toContain('金人真招');
      expect(ui.text()).not.toContain('剑心通明');
      await act(async () => {
        finish({ ...fresh, day: '2026-12-26' });
        await posting;
      });
      expect(ui.text()).toContain('2026-12-26');
      expect(ui.text()).not.toContain('正克剑势');
      expect(ui.button('破招三连').props.disabled).toBe(true);
      expect(ui.move(1).props['aria-pressed']).toBe(false);
    } finally {
      ui.unmount();
    }
  });
}

test('写入抛错后回拉试招，若战报也断网则锁住提交直至恢复联网', async () => {
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const load = mock()
    .mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce({ ...fresh, probes: [first] })
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockResolvedValueOnce(finished);
  const submit = mock(async () => {
    throw new Error('offline');
  });
  const ui = drillFixture(load, submit);
  try {
    await ui.toggle();
    for (const move of first.combo) await ui.click(ui.move(move));
    await ui.click('试招');
    expect(ui.text()).toContain('精准正克 1');
    expect(ui.tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
    await ui.click('交换第 1 式与第 2 式');
    await ui.click('破招三连');
    await ui.click('确认破阵');
    expect(ui.button('破招三连').props.disabled).toBe(true);
    expect(ui.button('试招').props.disabled).toBe(true);
    expect(ui.tree.root.findByProps({ role: 'alert' })).toBeDefined();
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(ui.text()).toContain('剑心通明');
    expect(submit).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('online'));
    expect(load).toHaveBeenCalledTimes(4);
  } finally {
    ui.unmount();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
