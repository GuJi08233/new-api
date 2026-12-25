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
import zh from '../../../../i18n/locales/zh-CN.json';
import TransmogCodexPanel from './TransmogCodexPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const view = {
  equipped: 'azure_frost',
  skins: [
    { id: 'azure_frost', unlocked: true, progress: 0, target: 0, stone: 0 },
    { id: 'crimson_flame', unlocked: false, progress: 5, target: 5, stone: 0 },
    {
      id: 'violet_thunder',
      unlocked: false,
      progress: 4,
      target: 6,
      stone: 90,
    },
    { id: 'abyss_mist', unlocked: false, progress: 1, target: 2, stone: 120 },
    { id: 'jade_bamboo', unlocked: true, progress: 3, target: 4, stone: 0 },
    { id: 'star_river', unlocked: false, progress: 0, target: 1, stone: 180 },
  ],
};

const codex = {
  family_count: 4,
  rare_count: 1,
  quality_count: 3,
  qualities: [1, 0, 2, 1, 0],
  families: [
    { stat: 'damage', count: 2 },
    { stat: 'vigor', count: 1 },
    { stat: 'speed', count: 0 },
    { stat: 'haste', count: 0 },
    { stat: 'regen', count: 1 },
    { stat: 'dodge', count: 0 },
    { stat: 'focus', count: 0 },
    { stat: 'reach', count: 0 },
    { stat: 'pierce', count: 1, rare: true },
    { stat: 'ward', count: 0, rare: true },
  ],
};

let renderer;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

function renderPanel(send, props = {}) {
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TransmogCodexPanel view={view} codex={codex} act={send} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (renderer) renderer.update(panel);
    else renderer = create(panel);
  });
  return renderer.root;
}

function text(node) {
  return typeof node === 'string' ? node : node.children.map(text).join('');
}

function choose(root, name) {
  const gallery = root.findByProps({ role: 'group' });
  const choice = gallery
    .findAllByType('button')
    .find((button) => text(button).includes(name));
  act(() => choice.props.onClick());
  return root.findByProps({ className: 'wd-tm-apply' });
}

test('旧视图不挂空面板，折叠时显示当前外观和图鉴完成度', () => {
  renderPanel(mock(), { view: undefined });
  expect(renderer.toJSON()).toBeNull();
  const root = renderPanel(mock());
  const toggle = root.findByProps({ 'aria-expanded': false });
  expect(text(toggle)).toContain('青霜剑影 · 词条图鉴 7/15');
  expect(root.findAllByType('button')).toHaveLength(1);
  act(() => toggle.props.onClick());
  const meter = root.findByType('progress');
  expect([meter.props.value, meter.props.max]).toEqual([7, 15]);
  expect(text(root)).toContain('稀有词条 · 1/2');
  expect(text(root)).toContain('法器品质 · 3/5');
  expect(text(root)).toContain('上品2');
  expect(text(root)).toContain('穿透1');
  expect(text(root)).toContain('护心0');
  expect(text(root)).not.toMatch(/wendao\.|{{/);
  act(() => toggle.props.onClick());
  expect(root.findAllByType('progress')).toHaveLength(0);
});

test('六种剑纹可预览，预览不触发消费，余额不足或操作忙碌时禁止提交', () => {
  const send = mock();
  const root = renderPanel(send);
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  const gallery = root.findByProps({ role: 'group' });
  expect(gallery.findAllByType('svg')).toHaveLength(6);
  for (const skin of view.skins) {
    const button = choose(root, i18n.t(`wendao.transmog.skin.${skin.id}`));
    const preview = root.findByProps({ 'aria-live': 'polite' });
    expect(preview.findByProps({ 'data-skin': skin.id })).toBeDefined();
    expect(button.props.disabled).toBe(
      skin.stone > 0 || skin.id === view.equipped,
    );
    expect(text(preview)).not.toMatch(/wendao\.|{{/);
  }
  expect(text(root)).toContain('还差 180 灵石');
  renderPanel(send, { stone: 200, busy: true });
  const button = choose(root, '星河剑魄');
  expect(button.props.disabled).toBe(true);
  expect(text(button)).toContain('花 180 灵石解锁');
  expect(send).not.toHaveBeenCalled();
});

test('只有付费解锁带灵石选项，同一帧连点和请求未完成时均只发一次', async () => {
  let finish;
  const send = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const root = renderPanel(send, { stone: 90 });
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  const button = choose(root, '紫霄雷纹');
  expect(text(button)).toBe('花 90 灵石解锁');
  const click = button.props.onClick;
  let request;
  act(() => {
    request = click();
    click();
  });
  expect(button.props.disabled).toBe(true);
  expect(text(button)).toBe('处理中…');
  expect(send.mock.calls).toEqual([
    ['transmog_unlock', { item: 'violet_thunder', option: 'stone' }],
  ]);
  await act(async () => {
    finish(null);
    await request;
  });
  expect(button.props.disabled).toBe(false);
});

test('免费领取后等待服务端确认，再免费穿戴并显示新徽章', async () => {
  const send = mock(async () => ({}));
  const root = renderPanel(send);
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  const button = choose(root, '赤炎流火');
  expect(text(button)).toBe('免费解锁');
  await act(async () => {
    await button.props.onClick();
  });
  expect(send.mock.calls).toEqual([
    ['transmog_unlock', { item: 'crimson_flame' }],
  ]);
  const unlocked = {
    ...view,
    skins: view.skins.map((skin) =>
      skin.id === 'crimson_flame' ? { ...skin, unlocked: true } : skin,
    ),
  };
  renderPanel(send, { view: unlocked });
  expect(text(button)).toBe('穿戴');
  await act(async () => {
    await button.props.onClick();
  });
  expect(send.mock.calls[1]).toEqual([
    'transmog_equip',
    { item: 'crimson_flame' },
  ]);
  renderPanel(send, { view: { ...unlocked, equipped: 'crimson_flame' } });
  expect(button.props.disabled).toBe(true);
  expect(text(root.findByProps({ 'aria-expanded': true }))).toContain(
    '赤炎流火',
  );
});

test('道牒只以合法外观标识渲染徽章与分享文案', async () => {
  const { default: DaoCardModal, buildDaoCardText } =
    await import('../DaoCardModal');
  const card = { class: 'mage', transmog: 'jade_bamboo', mask: 31 };
  act(() => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <DaoCardModal open card={card} />
      </I18nextProvider>,
    );
  });
  expect(
    renderer.root.findByProps({ 'data-skin': 'jade_bamboo' }),
  ).toBeDefined();
  const share = buildDaoCardText(card, i18n.t);
  expect(share).toContain('法宝幻化 · 翠竹剑意');
  expect(share).not.toMatch(/mask|jade_bamboo|wendao\./);
  expect(
    buildDaoCardText({ ...card, transmog: 'unknown' }, i18n.t),
  ).not.toContain('法宝幻化');
});
