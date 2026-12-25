/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
