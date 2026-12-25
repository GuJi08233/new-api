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
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import postcss from 'postcss';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  mock,
  test,
} from 'bun:test';
import * as gameConstants from '../../../constants/game.constants';

const i18n = i18next.createInstance();
const post = mock(async () => ({
  data: { success: true, data: { seed: 1234, session_id: 1 } },
}));
const info = { balance: 123456.123456, symbol: 'G', max_bet: 100, rule: {} };
const round = {
  session_id: 1,
  version: 1,
  status: 'playing',
  current: 0,
  actions: ['hit', 'stand', 'double', 'split'],
  dealer: { cards: [], total: 5 },
  hands: [{ cards: [], total: 10, bet: 2 }],
};
let playing;
let unavailable;
let tree;
let Blackjack, Tetris, G2048;
const original = {
  window: globalThis.window,
  document: globalThis.document,
  Element: globalThis.Element,
  HTMLElement: globalThis.HTMLElement,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
};

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
  });
  const Stub = ({ children }) => <>{children}</>;
  const semiPath = require.resolve('@douyinfe/semi-ui');
  globalThis[Symbol.for(`wendao.test.mockSuperset:${semiPath}`)] = false;
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Input: 'input',
    Empty: Stub,
    Tooltip: Stub,
    Switch: Stub,
    Spin: Stub,
    Modal: Stub,
    Banner: Stub,
  }));
  mock.module('@douyinfe/semi-illustrations', () => ({
    IllustrationConstruction: Stub,
    IllustrationConstructionDark: Stub,
  }));
  mock.module('../../../constants', () => ({
    CHANNEL_OPTIONS: [],
    MODEL_FETCHABLE_CHANNEL_TYPES: new Set(),
    ...gameConstants,
  }));
  mock.module('../../../context/User', () => ({
    UserContext: React.createContext([{}]),
  }));
  mock.module('../registry', () => ({
    GAME_PAGES: { blackjack: true, 2048: true },
    GAME_ICONS: {},
  }));
  mock.module('./usePendingReplay', () => ({
    usePendingReplay: () => ({
      pending: [],
      hasPending: () => false,
      beginSession: () => {},
    }),
  }));
  mock.module('./usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
    PlayTurnstile: Stub,
  }));
  mock.module('../../../helpers', () => ({
    showError: mock(),
    API: {
      get: async (url) => ({
        data: {
          success: !unavailable,
          message: '加载失败',
          data: url.endsWith('/round')
            ? { round: playing ? round : null }
            : info,
        },
      }),
      post,
    },
  }));
  const realGameLayout = await import('./GameLayout?real');
  mock.module('./GameLayout', () => realGameLayout);
  const realUseGameInfo = await import('./useGameInfo?real');
  mock.module('./useGameInfo', () => ({
    useGameInfo: realUseGameInfo.useGameInfo,
  }));
  const realSideBox = await import('./SideBox?real');
  mock.module('./SideBox', () => realSideBox);
  const realSkill = await import('./skill?real');
  mock.module('./skill', () => realSkill);
  const realLocalBest = await import('./LocalBest?real');
  mock.module('./LocalBest', () => realLocalBest);
  const realUseLocalBest = await import('./useLocalBest?real');
  mock.module('./useLocalBest', () => realUseLocalBest);
  const realSound = await import('./sound?real');
  mock.module('./sound', () => realSound);
  Blackjack = (await import('../blackjack')).default;
  Tetris = (await import('../tetris')).default;
  G2048 = (await import('../g2048')).default;
});

beforeEach(() => {
  globalThis.window = Object.assign(new EventTarget(), {
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  globalThis.Element = class {
    focus() {
      document.activeElement = this;
    }
  };
  globalThis.HTMLElement = Element;
  globalThis.cancelAnimationFrame = () => {};
  const body = new Element();
  globalThis.document = Object.assign(new EventTarget(), {
    body,
    activeElement: body,
    querySelector: () => null,
  });
  playing = true;
  unavailable = false;
  post.mockClear();
});

afterEach(() => {
  act(() => tree?.unmount());
  Object.assign(globalThis, original);
});

afterAll(() => {
  mock.restore();
});

async function renderGame(Game, key) {
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/games/' + key]}>
          <Routes>
            <Route path='/games/:game' element={<Game />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => {
          if (props.role !== 'dialog') return null;
          const first = new Element();
          const last = new Element();
          return {
            querySelector: () => first,
            querySelectorAll: () => [first, last],
          };
        },
      },
    );
  });
}

// 按实际的冒泡顺序派发。抽屉要允许控件的默认行为，同时阻止后台游戏收到事件。
async function press(code, shiftKey = false) {
  const event = new Event('keydown', { bubbles: true, cancelable: true });
  let stopped = false;
  Object.defineProperty(event, 'target', {
    value: document.activeElement,
    configurable: true,
  });
  Object.assign(event, {
    code,
    key: code,
    shiftKey,
    stopPropagation: () => {
      stopped = true;
    },
  });
  await act(async () => {
    document.dispatchEvent(event);
    if (!stopped) window.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

const css = postcss.parse(
  await Bun.file(new URL('../games.css', import.meta.url)).text(),
);
function style(selector, property) {
  let value;
  css.walkRules((rule) => {
    if (rule.selectors.includes(selector))
      rule.walkDecls(property, (decl) => {
        value = decl.value;
      });
  });
  return value;
}

test('俄罗斯方块的加载失败和棋盘都位于单屏内部滚动容器', async () => {
  for (const failed of [true, false]) {
    unavailable = failed;
    await renderGame(Tetris, 'tetris');
    const page = tree.root.findByProps({ className: 'games-page' });
    const container = page.findByProps({
      className: 'games-container game-page tetris-page',
    });
    expect(
      container.findAllByType(unavailable ? 'button' : 'canvas').length,
    ).toBeGreaterThan(0);
    act(() => tree.unmount());
  }
  expect(
    style(
      '.is-game-viewport .games-page > .games-container.game-page:not(.is-shell)',
      'overflow-y',
    ),
  ).toBe('auto');
});

test('长余额完整展示，顶栏和余额组均能换行，按钮不收缩', async () => {
  await renderGame(Blackjack, 'blackjack');
  const right = tree.root.findByProps({ className: 'game-topbar-right' });
  expect(right.findAllByType('button')).toHaveLength(3);
  expect(right.findByType('strong').children.join('')).toBe(
    info.balance.toLocaleString(undefined, { maximumFractionDigits: 6 }),
  );
  expect(style('.game-page.is-shell .game-topbar', 'flex-wrap')).toBe('wrap');
  expect(style('.game-topbar-right', 'flex-wrap')).toBe('wrap');
  expect(style('.game-topbar-right', 'max-width')).toBe('100%');
  for (const side of ['left', 'right']) {
    expect(style('.game-page.is-shell .game-topbar-' + side, 'flex')).toBe(
      '0 0 100%',
    );
  }
  expect(style('.game-topbar-right > button', 'flex-shrink')).toBe('0');
  expect(style('.game-topbar-right .game-topbar-balance', 'max-width')).toBe(
    '100%',
  );
  expect(
    style('.game-topbar-right .game-topbar-balance', 'overflow-wrap'),
  ).toBe('anywhere');
});

for (const kind of ['switcher', 'side']) {
  const open = async () => {
    await act(async () =>
      tree.root
        .findByProps({ className: 'game-topbar-' + kind + '-btn' })
        .props.onClick(),
    );
  };

  test(kind + ' 抽屉阻止牌局操作，反复开合后 D 只加倍一次', async () => {
    await renderGame(Blackjack, 'blackjack');
    const trigger = document.activeElement;
    for (let i = 0; i < 2; i++) {
      await open();
      const first = document.activeElement;
      expect(first).not.toBe(trigger);
      expect(await press('Tab', true)).toBe(true);
      expect(document.activeElement).not.toBe(first);
      expect(await press('Tab')).toBe(true);
      expect(document.activeElement).toBe(first);
      for (const code of ['KeyH', 'KeyS', 'KeyD', 'KeyP']) {
        expect(await press(code)).toBe(false);
      }
      expect(post).not.toHaveBeenCalled();
      await press('Escape');
      expect(document.activeElement).toBe(trigger);
    }
    await press('KeyD');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      '/api/game/blackjack/action',
      { action: 'double', session_id: 1, version: 1 },
    ]);
  });

  test(kind + ' 抽屉中空格保留默认行为且不发牌', async () => {
    playing = false;
    await renderGame(Blackjack, 'blackjack');
    await open();
    expect(await press('Space')).toBe(false);
    expect(post).not.toHaveBeenCalled();
    await press('Escape');
    await press('Space');
    expect(post.mock.calls[0][0]).toBe('/api/game/blackjack/deal');
  });

  test(kind + ' 抽屉中 2048 方向键和 WASD 不移动棋盘', async () => {
    await renderGame(G2048, '2048');
    await act(async () =>
      tree.root
        .findByProps({ className: 'games-play-button is-free' })
        .props.onClick(),
    );
    const moves = () =>
      tree.root
        .findByProps({ className: 'game-hud' })
        .findAllByType('strong')[2].children[0];
    await open();
    for (const code of ['ArrowRight', 'KeyA', 'Space'])
      expect(await press(code)).toBe(false);
    expect(moves()).toBe('0');
    await press('Escape');
    await press('ArrowRight');
    expect(moves()).toBe('1');
  });
}
