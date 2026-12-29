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
import en from '../../../i18n/locales/en.json';
import DaoTitlePanel, { DaoTitleSeal } from './DaoTitlePanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});
const wrap = (node) => <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;

const titles = [
  { id: 'dao_initiate', progress: 1, target: 1, unlocked: true },
  { id: 'dao_smith', progress: 0, target: 1, unlocked: false },
  { id: 'dao_alchemist', progress: 6, target: 10, unlocked: false },
  { id: 'dao_tamer', progress: 5, target: 6, unlocked: false },
  { id: 'dao_starwalker', progress: 5, target: 5, unlocked: true },
  { id: 'dao_pillar', progress: 0, target: 1, unlocked: false },
  { id: 'dao_roamer', progress: 1, target: 9, unlocked: false },
  { id: 'dao_evergreen', progress: 8, target: 30, unlocked: false },
];

test('eight seals show server progress and hints, with actions only for unlocked titles', () => {
  const renderer = create(
    wrap(<DaoTitlePanel titles={titles} activeTitle='dao_initiate' busy />),
  );
  const { root } = renderer;
  expect(root.findAllByType(DaoTitleSeal)).toHaveLength(8);
  const meters = root.findAllByType('progress');
  expect(meters.map(({ props }) => [props.value, props.max])).toEqual(
    titles.map(({ progress, target }) => [progress, target]),
  );
  const buttons = root
    .findAllByType('button')
    .filter(({ props }) => 'aria-pressed' in props);
  expect(buttons).toHaveLength(2);
  expect(buttons.map(({ props }) => props['aria-label'])).toEqual([
    'Equipped · Remove · Dao Initiate',
    'Equip Starwalker',
  ]);
  expect(buttons.every(({ props }) => props.disabled)).toBe(true);
  const text = JSON.stringify(renderer.toJSON());
  expect(text).toContain('2/8 unlocked');
  expect(text).toContain('Reach 10 total recipe mastery.');
  expect(text).toContain('Claim 30 Immortal Path Codex rewards.');
  expect(text).not.toMatch(/wendao\.titles|[{][{]|\p{Script=Han}/u);
  renderer.update(wrap(<DaoTitlePanel />));
  expect(renderer.toJSON()).toBeNull();
  renderer.unmount();
});

test('the Dao Card shows the selected red seal and shares its translated name', async () => {
  const { default: DaoCardModal, buildDaoCardText } =
    await import('./DaoCardModal');
  const card = { class: 'mage', title: 'dao_starwalker', seals: 2 };
  const renderer = create(wrap(<DaoCardModal open card={card} />));
  expect(renderer.root.findByType(DaoTitleSeal).props.id).toBe(card.title);
  expect(renderer.root.findAllByType('strong')[0].children).toEqual([
    'Starwalker',
  ]);
  const shared = buildDaoCardText(card, i18n.t);
  expect(shared).toContain('Title: Starwalker');
  expect(shared).toContain('Tribulation seals: 2/6');
  expect(shared).not.toMatch(/dao_starwalker|wendao\.titles/);
  renderer.update(
    wrap(<DaoCardModal open card={{ ...card, title: 'star_walker' }} />),
  );
  expect(renderer.root.findAllByType(DaoTitleSeal)).toHaveLength(0);
  expect(JSON.stringify(renderer.toJSON())).toContain('Beyond-Realm Walker');
  renderer.unmount();
});

test('switching and removing use the equipped ID returned by the server', () => {
  const onEquip = mock(() => {});
  const panel = (activeTitle) =>
    wrap(
      <DaoTitlePanel
        titles={titles}
        activeTitle={activeTitle}
        onEquip={onEquip}
      />,
    );
  const renderer = create(panel('dao_initiate'));
  const action = (label) =>
    renderer.root.findByProps({ 'aria-label': label }).props;
  act(() => action('Equip Starwalker').onClick());
  expect(onEquip).toHaveBeenCalledWith('dao_starwalker');
  expect(action('Equipped · Remove · Dao Initiate')['aria-pressed']).toBe(true);
  act(() => renderer.update(panel('dao_starwalker')));
  expect(action('Equipped · Remove · Starwalker')['aria-pressed']).toBe(true);
  act(() => action('Equipped · Remove · Starwalker').onClick());
  expect(onEquip).toHaveBeenLastCalledWith('');
  act(() => renderer.update(panel('')));
  expect(renderer.root.findAllByProps({ 'aria-pressed': true })).toHaveLength(
    0,
  );
  renderer.unmount();
});
