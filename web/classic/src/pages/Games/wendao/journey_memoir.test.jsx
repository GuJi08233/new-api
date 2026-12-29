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
import { afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
const get = mock();
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);
const memoir = {
  persona: 'sword',
  title: 'dao_starwalker',
  radar: { realm: 66, relic: 45, beast: 36, sect: 51, experience: 26 },
  chapters: [
    { id: 'realm', done: true, stats: { realm: 4, layer: 6 } },
    { id: 'tree', done: true, stats: { level: 4 } },
    { id: 'relic', done: true, stats: { refine: 5, ascended: 1 } },
    { id: 'alchemy', done: true, stats: { mastery: 9 } },
    { id: 'beast', done: true, stats: { species: 1, awaken: 2 } },
    { id: 'atlas', done: true, stats: { found: 3, total: 18 } },
    { id: 'sect', done: true, stats: { hall: 4, records: 2 } },
    { id: 'riddle', done: true, stats: { streak: 3 } },
    { id: 'alliance', done: false, stats: { level: 0 } },
    { id: 'tower', done: true, stats: { best: 12 } },
  ],
  private: 'secret',
  rift: { reward: 123 },
  game_coin: 999,
};
let JourneyMemoirModal;
let renderer;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
  mock.module('../../../helpers', () => ({ API: { get }, showError: mock() }));
  ({ default: JourneyMemoirModal } = await import('./JourneyMemoirModal'));
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  get.mockReset();
  get.mockResolvedValue({ data: { success: true, data: memoir } });
});

afterEach(() => {
  act(() => renderer?.unmount());
  if (originalNavigator)
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
});

const modal = (open, onClose) => (
  <I18nextProvider i18n={i18n}>
    <JourneyMemoirModal open={open} onClose={onClose} />
  </I18nextProvider>
);

function setClipboard(clipboard) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard },
  });
}

test('only opening the dialog fetches the self memoir, with five scores and ten milestones', async () => {
  const close = mock();
  await act(async () => {
    renderer = create(modal(false, close));
  });
  expect(renderer.toJSON()).toBeNull();
  expect(get).not.toHaveBeenCalled();
  await act(async () => renderer.update(modal(true, close)));
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.calls[0][0]).toBe('/api/game/wendao/memoir');
  const chart = renderer.root.findByProps({ role: 'img' });
  expect(chart.type).toBe('svg');
  expect(chart.findAllByType('text')).toHaveLength(5);
  expect(renderer.root.findAllByType('b').map((el) => el.children[0])).toEqual([
    '66',
    '45',
    '36',
    '51',
    '26',
  ]);
  const chapters = renderer.root.findByProps({
    className: 'wd-memoir-chapters',
  });
  expect(chapters.findAllByType('li')).toHaveLength(10);
  const content = JSON.stringify(renderer.toJSON());
  expect(content).toContain('Starwalker');
  expect(content).toContain('Sovereign of the Sword');
  expect(content).toContain('Curios collected 3 / 18');
  expect(content).toContain('Recent teaching notes 2');
  expect(content).toContain('Dao debate streak 3');
  expect(content).toContain('Reached');
  expect(content).toContain('Ahead');
  expect(content).toContain('No alliance yet');
  expect(content).not.toMatch(
    /wendao\.|game_coin|rift|secret|reward|NaN|\p{Script=Han}/u,
  );
  act(() =>
    renderer.root.findByProps({ 'aria-label': 'Close' }).props.onClick(),
  );
  expect(close).toHaveBeenCalledTimes(1);
});

test('copies a localized bio with only completed milestones and no private fields', async () => {
  const readLevel = mock(() => {
    if (readLevel.mock.calls.length > 1) throw new Error('duplicate read');
    return 0;
  });
  const data = structuredClone(memoir);
  Object.defineProperty(data.chapters[8].stats, 'level', { get: readLevel });
  get.mockResolvedValueOnce({ data: { success: true, data } });
  const writeText = mock(async () => {});
  setClipboard({ writeText });
  await act(async () => {
    renderer = create(modal(true));
  });
  const toggle = renderer.root.findByProps({
    'data-testid': 'journey-memoir-advisor-toggle',
  });
  expect(toggle.props['aria-expanded']).toBe(false);
  act(() => toggle.props.onClick());
  expect(JSON.stringify(renderer.toJSON())).toContain('Join an alliance.');
  await act(async () =>
    renderer.root
      .findByProps({ 'data-testid': 'journey-memoir-copy' })
      .props.onClick(),
  );
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(readLevel).toHaveBeenCalledTimes(1);
  const text = writeText.mock.calls[0][0];
  expect(text).toStartWith(
    'My Path to the Dao\nStarwalker · Sovereign of the Sword',
  );
  expect(text).toContain('Spirit Transformation · Layer 6');
  expect(text).not.toContain('Reach Lv. 2');
  expect(text).toContain('Star Abyss Tower · Best floor 12');
  expect(text).not.toMatch(
    /alliance|game_coin|rift|secret|reward|\p{Script=Han}/iu,
  );
  expect(JSON.stringify(renderer.toJSON())).toContain('Story copied');
  expect(renderer.root.findAllByType('textarea')).toHaveLength(0);
});

test('switching languages keeps the open review and only acknowledges the story actually copied', async () => {
  const data = structuredClone(memoir);
  const readLevel = mock(() => 0);
  Object.defineProperty(data.chapters[8].stats, 'level', { get: readLevel });
  get.mockResolvedValue({ data: { success: true, data } });
  const writeText = mock(async () => {});
  setClipboard({ writeText });
  await act(async () => {
    renderer = create(modal(true));
  });
  const toggle = renderer.root.findByProps({
    'data-testid': 'journey-memoir-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  const copy = renderer.root.findByProps({
    'data-testid': 'journey-memoir-copy',
  });
  await act(async () => copy.props.onClick());
  expect(JSON.stringify(renderer.toJSON())).toContain('Story copied');
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(get).toHaveBeenCalledTimes(1);
  expect(readLevel).toHaveBeenCalledTimes(1);
  expect(toggle.props['aria-expanded']).toBe(true);
  const content = JSON.stringify(renderer.toJSON());
  expect(content).toContain('下个纪念目标 · 结盟同修');
  expect(content).toContain('复制问道小传');
  expect(content).not.toContain('小传已复制');
  await act(async () => copy.props.onClick());
  expect(writeText.mock.calls[1][0]).toStartWith('《个人问道小传》');
});

test('an unreadable chapter offers retry without a partial review or a share action', async () => {
  const data = structuredClone(memoir);
  const readChapter = mock(() => {
    throw new Error('private chapter');
  });
  Object.defineProperty(data.chapters, 7, { get: readChapter });
  get.mockResolvedValueOnce({ data: { success: true, data } });
  await act(async () => {
    renderer = create(modal(true));
  });
  expect(readChapter).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(renderer.toJSON())).not.toMatch(
    /private chapter|journey-memoir-(advisor|copy)/,
  );
  const retry = renderer.root
    .findByProps({ role: 'alert' })
    .findByType('button');
  await act(async () => retry.props.onClick());
  expect(JSON.stringify(renderer.toJSON())).toContain(
    'journey-memoir-advisor-toggle',
  );
  expect(readChapter).toHaveBeenCalledTimes(1);
});

for (const reason of ['denied', 'missing']) {
  test(`clipboard ${reason} leaves the Chinese bio selected and read-only`, async () => {
    await i18n.changeLanguage('zh-CN');
    setClipboard(
      reason === 'missing'
        ? undefined
        : {
            writeText: async () => {
              throw new Error('denied');
            },
          },
    );
    const focus = mock();
    const select = mock();
    await act(async () => {
      renderer = create(modal(true), {
        createNodeMock: ({ type }) =>
          type === 'textarea' ? { focus, select } : null,
      });
    });
    await act(async () =>
      renderer.root
        .findByProps({ 'data-testid': 'journey-memoir-copy' })
        .props.onClick(),
    );
    const field = renderer.root.findByType('textarea');
    expect(field.props.readOnly).toBe(true);
    expect(field.props.value).toStartWith(
      '《个人问道小传》\n星渊行者 · 剑道独尊',
    );
    expect(field.props.value).toContain('星渊塔最佳 12 层');
    expect(field.props.value).not.toMatch(/仙盟|游戏币|九幽|secret/);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledTimes(1);
    // 取消选区后再次点击，也要重新选中。
    await act(async () =>
      renderer.root
        .findByProps({ 'data-testid': 'journey-memoir-copy' })
        .props.onClick(),
    );
    expect(select).toHaveBeenCalledTimes(2);
  });
}

test('a failed request shows a retry without exposing internal errors or a copy action', async () => {
  get.mockResolvedValueOnce({
    data: { success: false, message: 'private error' },
  });
  await act(async () => {
    renderer = create(modal(true));
  });
  expect(JSON.stringify(renderer.toJSON())).not.toContain('private error');
  expect(
    renderer.root.findAllByProps({ 'data-testid': 'journey-memoir-copy' }),
  ).toHaveLength(0);
  const retry = renderer.root
    .findByProps({ role: 'alert' })
    .findByType('button');
  await act(async () => retry.props.onClick());
  expect(get).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(renderer.toJSON())).toContain('Starwalker');
});

test('an empty save offers no fictional layer, persona, or share action', async () => {
  const empty = {
    persona: 'wanderer',
    title: '',
    radar: { realm: 0, relic: 0, beast: 0, sect: 0, experience: 0 },
    chapters: memoir.chapters.map(({ id, stats }) => ({
      id,
      done: false,
      stats: Object.fromEntries(
        Object.keys(stats).map((key) => [key, key === 'total' ? 18 : 0]),
      ),
    })),
  };
  get.mockResolvedValueOnce({ data: { success: true, data: empty } });
  await act(async () => {
    renderer = create(modal(true));
  });
  const content = JSON.stringify(renderer.toJSON());
  expect(content).toContain('Choose a path to begin your memoir.');
  expect(content).not.toMatch(/Layer 0|Wandering Immortal|journey-memoir-copy/);
});

test('a broken radar or incomplete chapter cannot be displayed or copied', async () => {
  const missingStats = memoir.chapters.map((chapter) =>
    chapter.id === 'atlas' ? { ...chapter, stats: { found: 1 } } : chapter,
  );
  get
    .mockResolvedValueOnce({
      data: { success: true, data: { ...memoir, radar: {} } },
    })
    .mockResolvedValueOnce({
      data: { success: true, data: { ...memoir, chapters: missingStats } },
    });
  await act(async () => {
    renderer = create(modal(true));
  });
  for (let i = 0; i < 2; i++) {
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(
      /NaN|undefined|journey-memoir-copy|{{/,
    );
    const retry = renderer.root
      .findByProps({ role: 'alert' })
      .findByType('button');
    await act(async () => retry.props.onClick());
  }
  expect(JSON.stringify(renderer.toJSON())).toContain('Starwalker');
});

test('a closed request cannot replace the next memoir or expose a private title', async () => {
  let finish;
  const late = new Promise((resolve) => {
    finish = resolve;
  });
  get.mockReturnValueOnce(late).mockResolvedValueOnce({
    data: {
      success: true,
      data: {
        ...memoir,
        title: 'rift_breaker',
        chapters: memoir.chapters.map((chapter) =>
          chapter.id === 'tower'
            ? {
                ...chapter,
                stats: { best: 22, lng: 'zh-CN', reward: 'secret' },
              }
            : chapter,
        ),
      },
    },
  });
  await act(async () => {
    renderer = create(modal(true));
  });
  expect(JSON.stringify(renderer.toJSON())).toContain('Loading');
  await act(async () => renderer.update(modal(false)));
  await act(async () => renderer.update(modal(true)));
  await act(async () => {
    finish({ data: { success: true, data: memoir } });
  });
  expect(get).toHaveBeenCalledTimes(2);
  const content = JSON.stringify(renderer.toJSON());
  expect(content).toContain('No Dao title');
  expect(content).toContain('Best floor 22');
  expect(content).not.toMatch(/Starwalker|Rift|secret|\p{Script=Han}/u);
  const writeText = mock(async () => {});
  setClipboard({ writeText });
  await act(async () =>
    renderer.root
      .findByProps({ 'data-testid': 'journey-memoir-copy' })
      .props.onClick(),
  );
  expect(writeText.mock.calls[0][0]).toContain('Best floor 22');
  expect(writeText.mock.calls[0][0]).not.toMatch(
    /Starwalker|Rift|secret|\p{Script=Han}/u,
  );
});
