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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext } from '../context';
import StarObservatoryCard from './StarObservatoryCard';

const i18n = i18next.createInstance();
const day = '2024-01-01';
const board = {
  day,
  row_counts: [1, 1, 1],
  col_counts: [1, 1, 1],
  hits: 0,
  attempts: [],
  done: false,
  solves: 0,
  milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
};
const hit = (cell) => ({ cell, hit: true, line_hint: 0 });
const miss = (cell, nearest_dist, line_hint) => ({
  cell,
  hit: false,
  nearest_dist,
  line_hint,
});
const perfect = {
  ...board,
  done: true,
  hits: 3,
  solves: 1,
  milestones: board.milestones.map(({ at }) => ({ at, lit: at === 1 })),
  stars: [0, 4, 8],
  attempts: [hit(0), hit(4), miss(1, 3, 0), hit(8)],
  reward: { stone: 68, exp: 50 },
};
const send = mock();
const refresh = mock();
const clock = {
  subscribe: mock(() => () => {}),
  getSnapshot: () => 1704067200,
};
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  send.mockClear();
  refresh.mockClear();
  clock.getSnapshot = () => 1704067200;
});

function render(view = board, props = {}) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <StarObservatoryCard
          view={view}
          act={send}
          onRefresh={refresh}
          {...props}
        />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const cells = () =>
  tree.root
    .findAllByType('button')
    .filter((b) => b.props['data-cell'] !== undefined);
const toggle = () =>
  act(() =>
    tree.root
      .findByProps({ className: 'wd-observatory-toggle' })
      .props.onClick(),
  );
const kinds = () => cells().map((b) => b.props['data-kind']);
const markup = () => JSON.stringify(tree.toJSON());

test('默认折叠，展开后仅有外侧线索，不订阅时钟，忽略额外答案', () => {
  const open = { ...board, stars: [0, 4, 8], reward: perfect.reward };
  render(open);
  expect(cells()).toHaveLength(0);
  toggle();
  expect(clock.subscribe).not.toHaveBeenCalled();
  expect(kinds()).toEqual(Array(9).fill('unknown'));
  expect(
    tree.root.findAllByProps({ className: 'wd-observatory-count' }),
  ).toHaveLength(6);
  expect(markup()).not.toContain('Spirit stones');
  expect(markup()).not.toContain('Missed star');
  for (const [i, cell] of cells().entries()) {
    expect(cell.props.type).toBe('button');
    expect(cell.props['aria-label']).toContain(
      `Row ${Math.floor(i / 3) + 1} · Col ${(i % 3) + 1}`,
    );
  }
  const first = cells()[0].props;
  render(open);
  expect(cells()[0].props).toBe(first);
  expect(send).not.toHaveBeenCalled();
});

test('同帧双击只请求一次，断网刷新后同格同号，换日换号', async () => {
  let reject;
  const actProbe = mock(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  render(board, { act: actProbe });
  toggle();
  const initial = cells();
  let pending;
  act(() => {
    pending = initial[0].props.onClick();
    initial[1].props.onClick();
  });
  expect(actProbe).toHaveBeenCalledTimes(1);
  expect(cells().every((b) => b.props.disabled)).toBe(true);
  expect(markup()).toContain('Reading the starlight');
  toggle();
  toggle();
  await act(async () => cells()[1].props.onClick());
  expect(actProbe).toHaveBeenCalledTimes(1);
  await act(async () => {
    reject(new Error('offline'));
    await pending;
  });
  expect(refresh).toHaveBeenCalledWith({ summary: true });
  render();
  await act(async () => cells()[0].props.onClick());
  expect(send.mock.calls[0]).toEqual(actProbe.mock.calls[0]);
  expect(send).toHaveBeenCalledWith('star_observatory', {
    cell: 0,
    expected_day: day,
    request_id: expect.stringMatching(/^.{1,64}$/),
  });
  render({ ...board, day: '2024-01-02' });
  await act(async () => cells()[0].props.onClick());
  expect(send.mock.calls[1][1].request_id).not.toBe(
    send.mock.calls[0][1].request_id,
  );
});

test('已感应格、忙碌和满仓禁用，手动刷新不会发起探测', async () => {
  const partial = { ...board, hits: 2, attempts: perfect.attempts.slice(0, 3) };
  render(partial);
  toggle();
  expect(kinds().filter((k) => k === 'hit')).toHaveLength(2);
  expect(cells()[1].props['aria-label']).toContain(
    'Distance 3 · Row and column total 0',
  );
  expect(cells()[8].props['aria-label']).toContain('Probe this spot');
  expect(tree.root.findAllByProps({ className: 'is-lit' })).toHaveLength(3);
  for (const i of [0, 1, 4]) {
    expect(cells()[i].props.disabled).toBe(true);
    await act(async () => cells()[i].props.onClick());
  }
  render(partial, { busy: true });
  expect(cells().every((b) => b.props.disabled)).toBe(true);
  render({ ...partial, full: true });
  expect(cells().every((b) => b.props.disabled)).toBe(true);
  await act(async () => cells()[8].props.onClick());
  await act(async () =>
    tree.root
      .findByProps({ className: 'wd-observatory-refresh' })
      .props.onClick(),
  );
  expect(refresh).toHaveBeenCalledWith({ summary: true });
  expect(send).not.toHaveBeenCalled();
});

test('三颗提前结算或四次用尽才揭晓，四档实收和永久星印独立展示', () => {
  render();
  toggle();
  const rounds = [
    [miss(1, 1, 2), miss(2, 2, 2), miss(3, 1, 2), miss(5, 1, 2)],
    [hit(0), miss(1, 1, 1), miss(2, 2, 1), miss(3, 1, 1)],
    [hit(0), hit(4), miss(1, 3, 0), miss(2, 2, 1)],
    [hit(0), hit(4), hit(8)],
  ];
  for (const [hits, attempts] of rounds.entries()) {
    render({
      ...perfect,
      hits,
      attempts,
      reward: { stone: 1, exp: 0.5, capped: true },
    });
    expect(kinds().filter((kind) => kind === 'revealed')).toHaveLength(
      3 - hits,
    );
    expect(kinds().filter((kind) => kind === 'hit')).toHaveLength(hits);
    expect(cells().every((b) => b.props.disabled)).toBe(true);
    expect(markup()).toContain(i18n.t(`wendao.starObservatory.tier.${hits}`));
    expect(markup()).toContain('Spirit stones +1 · Cultivation +0.5');
    expect(markup()).toContain('Limit reached');
    expect(markup()).toContain('Seal earned');
  }
});

test('坏盘、提前结算、错误线索和超额回执不能展示主星', () => {
  for (const bad of [
    null,
    { ...board, day: '2024-02-31' },
    { ...board, row_counts: [0, 0, 1] },
    { ...board, col_counts: [1, 2] },
    { ...board, row_counts: [3, 0, 0] },
    { ...board, col_counts: [0, 2, 1], row_counts: [1, 2, 0] },
    { ...board, attempts: [miss(1, 3, 2)] },
    { ...board, hits: 1, attempts: [hit(0), miss(4, 1, 2), miss(4, 1, 2)] },
    { ...board, attempts: [hit(9)], hits: 1 },
    { ...board, attempts: [hit(1), hit(1)], hits: 2 },
    { ...perfect, attempts: [hit(0)], hits: 1 },
    { ...perfect, stars: [0, 4, 4] },
    { ...perfect, stars: [0, 3, 8] },
    { ...perfect, stars: [0, 5, 7] },
    { ...perfect, attempts: [hit(0), hit(4), miss(1, 1, 0), hit(8)] },
    { ...perfect, attempts: [hit(0), hit(4), hit(8), miss(1, 1, 0)] },
    { ...perfect, reward: null },
    { ...perfect, reward: { stone: 69, exp: 50 } },
    { ...perfect, milestones: board.milestones },
  ]) {
    render(bad);
    expect(tree.toJSON()).toBeNull();
  }
});

test('零点后的旧盘点击只拉摘要，未订阅时钟', async () => {
  render();
  toggle();
  clock.getSnapshot = () => 1704153600;
  await act(async () => cells()[0].props.onClick());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith({ summary: true });
  expect(send).not.toHaveBeenCalled();
  expect(clock.subscribe).not.toHaveBeenCalled();
});

test.each(['换日', '卸载'])(
  '%s后迟到的失败不能刷新或干扰新盘',
  async (change) => {
    let reject;
    const probe = () =>
      new Promise((_, fail) => {
        reject = fail;
      });
    render(board, { act: probe });
    toggle();
    let pending;
    act(() => {
      pending = cells()[0].props.onClick();
    });
    if (change === '换日') {
      render({ ...board, day: '2024-01-02' });
      await act(async () => cells()[1].props.onClick());
      expect(send).toHaveBeenCalledTimes(1);
    } else {
      act(() => tree.unmount());
    }
    await act(async () => {
      reject(new Error('offline'));
      await pending;
    });
    expect(refresh).not.toHaveBeenCalled();
  },
);
