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
import { expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import rules from './meridian_rules.fixture.json';
import MeridianAdvisorPanel from './MeridianAdvisorPanel';
import MeridianCodexPanel from './MeridianCodexPanel';
import {
  MERIDIAN_CHANNELS,
  MERIDIAN_IDS,
  meridianSpecs,
  meridianView,
} from './meridian_codex';

test('星图沿用八脉规则顺序，14 条无向通道按服务端权重下标一一对应', () => {
  const ids = rules.meridian.specs.map((spec) => spec.id);
  expect(MERIDIAN_IDS).toEqual(ids);
  const edges = MERIDIAN_CHANNELS.map((ends) =>
    ends
      .map((id) => ids.indexOf(id))
      .sort()
      .join('-'),
  );
  expect(edges).toEqual([
    '1-2',
    '1-3',
    '0-2',
    '0-3',
    '0-1',
    '2-3',
    '1-4',
    '2-4',
    '1-5',
    '3-5',
    '2-6',
    '0-6',
    '3-7',
    '0-7',
  ]);
});

test('面板从精简规则切换到历史快照与完整规则时，图鉴和顾问沿用实际脉位和等级', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
  const { specs } = rules.meridian;
  const reduced = [
    specs[0],
    specs[1],
    null,
    specs[1],
    { id: 'unknown', min_realm: 0 },
  ];
  const legacy = { meridian_summary: { levels: { ren: 2, du: 1, yinwei: 3 } } };
  const panel = (info, hero) => (
    <I18nextProvider i18n={i18n}>
      <MeridianAdvisorPanel {...meridianView({ info, hero })} />
      <MeridianCodexPanel {...meridianView({ info, hero })} />
    </I18nextProvider>
  );
  const advisor = (id) =>
    tree.root.findByProps({ 'data-testid': 'meridian-advisor-' + id });
  const channels = () =>
    tree.root.findAllByType('article').map((n) => n.props['data-testid']);
  const progress = () =>
    tree.root
      .findByProps({ className: 'wd-mc-stock' })
      .findByProps({ className: 'wd-mc-number' })
      .children.join('');
  let tree;
  try {
    expect(meridianSpecs(reduced)).toEqual(specs.slice(0, 2));
    act(() => {
      tree = create(panel({ meridian: { specs: reduced } }, legacy));
    });
    expect(advisor('toggle').props['aria-expanded']).toBe(false);
    act(() => advisor('toggle').props.onClick());
    expect(advisor('route').findAllByType('li')).toHaveLength(3);
    expect(advisor('report').findAllByType('button')).toHaveLength(1);
    expect(advisor('goal-rendu').props['aria-pressed']).toBe(true);
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'meridian-codex-toggle' })
        .props.onClick(),
    );
    expect(channels()).toEqual([
      'meridian-codex-channel-ren',
      'meridian-codex-channel-du',
    ]);
    expect(progress()).toContain('3 / 6');
    act(() =>
      tree.update(panel({ journey: { meridian: rules.meridian } }, legacy)),
    );
    expect(channels()).toHaveLength(8);
    expect(advisor('report').findAllByType('button')).toHaveLength(4);
    expect(advisor('node-ren').findByType('strong').children).toContain(
      'Level 3',
    );
    expect(progress()).toContain('6 / 24');
    act(() => tree.update(panel(rules, { ...legacy, meridians: {} })));
    expect(progress()).toContain('0 / 24');
    expect(advisor('node-ren').findByType('strong').children).toContain(
      'Level 1',
    );
    act(() => tree.update(panel({}, {})));
    expect(channels()).toHaveLength(0);
    expect(advisor('report').findAllByType('li')).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});
