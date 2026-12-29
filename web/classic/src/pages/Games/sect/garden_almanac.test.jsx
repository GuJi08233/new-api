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
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';

// Keep this test isolated from the Semi-based sect shell. The component under
// test uses native controls, so CI can execute it with --isolate and no DOM.
const i18n = i18next.createInstance();
let GardenAlmanacPanel;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
  ({ default: GardenAlmanacPanel } = await import('./GardenAlmanacPanel'));
});

const almanac = {
  term: { key: 'spring_rain' },
  entries: [
    {
      key: 'qingcao',
      count: 10,
      milestones: [
        {
          key: 'first',
          target: 1,
          reward: { herb: 20 },
          claimed: true,
          claimable: false,
        },
        {
          key: 'familiar',
          target: 10,
          reward: { stone: 40, herb: 40 },
          claimed: false,
          claimable: true,
        },
      ],
    },
  ],
};

const renderPanel = (props = {}) => {
  const actFn = mock(() => Promise.resolve(true));
  const tree = create(
    <I18nextProvider i18n={i18n}>
      <GardenAlmanacPanel almanac={almanac} act={actFn} {...props} />
    </I18nextProvider>,
  );
  return { tree, actFn };
};

describe('GardenAlmanacPanel', () => {
  test('renders the UTC term banner and compact progress card without Semi', () => {
    const { tree } = renderPanel();
    expect(tree.root.findByProps({ className: 'wendao-almanac' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Spring rain');
    expect(JSON.stringify(tree.toJSON())).toContain(
      'Spirit Herb and Dark Iron yields by 15%',
    );
    expect(
      tree.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
    ).toBe(10);
  });

  test('folds the grid and sends an almanac claim through the sect action', async () => {
    const { tree, actFn } = renderPanel();
    const toggle = tree.root.findByProps({
      className: 'wendao-almanac-toggle',
    });
    act(() => toggle.props.onClick());
    expect(tree.root.findAllByProps({ role: 'progressbar' })).toHaveLength(0);
    act(() => toggle.props.onClick());
    const claim = tree.root
      .findAllByType('button')
      .find((button) => button.props.children === 'Claim');
    await act(async () => claim.props.onClick());
    expect(actFn).toHaveBeenCalledWith('almanac_claim', {
      crop: 'qingcao',
      index: 1,
    });
  });
});

test('advisor uses the explicit compact almanac and leaves the grid and onClaim indices independent', async () => {
  const day = '2026-12-25';
  const onClaim = mock(async () => true);
  const { tree, actFn } = renderPanel({
    almanac: { day, term: almanac.term, herbs: almanac.entries },
    sect: {
      founded: true,
      daily: { day },
      now: Date.parse(day) / 1000,
      garden_almanac: { term: { key: 'summer_sun' } },
    },
    onClaim,
  });
  try {
    const toggle = tree.root.findByProps({
      'data-testid': 'almanac-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain('×1.15');
    const grid = tree.root.findByProps({ className: 'wendao-almanac-toggle' });
    act(() => grid.props.onClick());
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByProps({ role: 'progressbar' })).toHaveLength(0);
    act(() => grid.props.onClick());
    expect(onClaim).not.toHaveBeenCalled();
    const claim = tree.root
      .findAllByType('button')
      .find((b) => b.props.children === 'Claim');
    await act(async () => claim.props.onClick());
    expect(onClaim.mock.calls).toEqual([['qingcao', 1]]);
    expect(actFn).not.toHaveBeenCalled();
  } finally {
    act(() => tree.unmount());
  }
});

test('missing term and malformed compact entries do not invent spring rain or enable claims', () => {
  const { tree } = renderPanel({
    almanac: {
      herbs: [null, { key: 'qingcao', count: Infinity, milestones: {} }],
    },
  });
  try {
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'almanac-advisor-toggle' })
        .props.onClick(),
    );
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('almanac is incomplete');
    expect(output).not.toMatch(/Spring rain|Infinity|NaN/);
    expect(
      tree.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
    ).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('精简药圃快照经图鉴传递时保留日常、灵田、地块与同步时刻', () => {
  const day = '2026-12-25';
  const { tree } = renderPanel({
    almanac: { day, term: almanac.term },
    sect: {
      day,
      snapshotAt: Date.parse(day) / 1000,
      field: { level: 1 },
      plots: [{}],
      res: { stone: 10 },
      crops: [
        {
          key: 'qingcao',
          field: 1,
          seconds: 3600,
          seed: { stone: 10 },
          yield: { herb: 60 },
        },
      ],
    },
  });
  try {
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'almanac-advisor-toggle' })
        .props.onClick(),
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('01:00:00 UTC');
    expect(text).toContain('75.9');
  } finally {
    act(() => tree.unmount());
  }
});

test('跨日、未结算或与服务端倍率冲突时横幅不再宣称今日有加成', () => {
  const day = '2026-12-25';
  const at = Date.parse(day) / 1000;
  const sect = { now: at, daily: { day } };
  const data = { day, ...almanac };
  for (const props of [
    { sect: { ...sect, now: at + 86400 } },
    { almanac, utcDayIndex: at / 86400 + 1 },
    { sect: { ...sect, daily: { day: '' } } },
    { almanac: { ...data, term: { key: 'winter_frost' } } },
    { almanac: { ...data, term: { ...almanac.term, harvest_pct: 10 } } },
    { almanac: { ...data, day: '2026-02-30' } },
  ]) {
    const { tree } = renderPanel({ sect, almanac: data, ...props });
    try {
      expect(
        tree.root
          .findAllByType('svg')
          .filter((svg) => svg.props.role === 'img'),
      ).toHaveLength(0);
      expect(tree.root.findAllByProps({ role: 'progressbar' })).toHaveLength(1);
    } finally {
      act(() => tree.unmount());
    }
  }
});

test('精简图鉴领取使用 Go 档位，累计收成超过目标时进度条仍在范围内', async () => {
  const { tree, actFn } = renderPanel({
    almanac: {
      entries: [
        {
          key: 'qingcao',
          count: 42,
          milestones: [
            { key: 'master', target: 30, claimable: true },
            {
              key: 'first',
              target: 1,
              claimable: 'false',
              reward: { herb: Infinity },
            },
            { key: 'familiar', target: -1, claimable: true },
          ],
        },
      ],
    },
  });
  try {
    const progress = tree.root.findByProps({ role: 'progressbar' });
    expect(progress.props['aria-valuemax']).toBe(30);
    expect(progress.props['aria-valuenow']).toBe(30);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Infinity');
    const claims = tree.root
      .findAllByType('button')
      .filter((button) => button.props.children === 'Claim');
    expect(claims).toHaveLength(1);
    await act(async () => claims[0].props.onClick());
    expect(actFn.mock.calls).toEqual([
      ['almanac_claim', { crop: 'qingcao', index: 2 }],
    ]);
  } finally {
    act(() => tree.unmount());
  }
});

test('黄历与图鉴读取相互隔离，损坏的条目不影响其他作物', () => {
  const data = {
    get term() {
      throw new Error('unreadable term');
    },
    entries: [
      {
        get key() {
          throw new Error('unreadable entry');
        },
      },
      {
        key: '__proto__',
        count: 500,
        milestones: almanac.entries[0].milestones,
      },
      almanac.entries[0],
    ],
  };
  const { tree } = renderPanel({
    almanac: undefined,
    sect: { garden_almanac: data },
  });
  try {
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'almanac-advisor-toggle' })
        .props.onClick(),
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('almanac is incomplete');
    expect(text).toContain('Azure grass');
    expect(text).not.toContain('__proto__');
    expect(tree.root.findAllByProps({ role: 'progressbar' })).toHaveLength(1);
  } finally {
    act(() => tree.unmount());
  }
});
