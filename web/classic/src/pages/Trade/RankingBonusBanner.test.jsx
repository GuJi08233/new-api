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
import { afterEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

const get = mock();
const post = mock();
const showError = mock();
mock.module('../../helpers', () => ({
  API: { get, post },
  showError,
  showSuccess: mock(),
}));
mock.module('@douyinfe/semi-ui', () => ({
  Button: 'button',
  Tag: 'span',
  Typography: { Text: 'span' },
}));
mock.module('react-i18next', () => ({
  useTranslation: () => ({ t: (s) => s }),
}));
mock.module('../Games/common/usePlayTurnstile', () => ({
  usePlayTurnstile: () => ({ ready: true, required: false }),
  PlayTurnstile: () => null,
}));

const { default: RankingBonusBanner } = await import('./RankingBonusBanner');
let renderer;
let router;

async function renderRankings() {
  router = createMemoryRouter(
    [
      { path: '/rankings', element: <RankingBonusBanner /> },
      { path: '/login', element: <div>Login</div> },
    ],
    { initialEntries: ['/rankings'] },
  );
  await act(async () => {
    renderer = create(<RouterProvider router={router} />);
  });
}

afterEach(() => {
  act(() => renderer?.unmount());
  router?.dispose();
  get.mockClear();
  post.mockClear();
  showError.mockClear();
});

test('匿名访问公开排行榜时，奖励查询 401 只隐藏横幅', async () => {
  get.mockImplementationOnce(async (_, config) => {
    if (!config?.skipErrorHandler) await router.navigate('/login?expired=true');
    throw { response: { status: 401 } };
  });
  await renderRankings();
  expect(get).toHaveBeenCalledWith('/api/trade/bonus/ranking', {
    skipErrorHandler: true,
  });
  expect(router.state.location.pathname).toBe('/rankings');
  expect(renderer.toJSON()).toBeNull();
  expect(showError).not.toHaveBeenCalled();
});

test('上榜后展示奖励，主动领取仍走正常错误处理', async () => {
  const data = {
    enabled: true,
    period_key: '2026-W46',
    my_rank: 2,
    reward_usd: 14,
    can_claim: true,
  };
  get.mockResolvedValueOnce({ data: { success: true, data } });
  post.mockImplementationOnce(async () => {
    throw { response: { data: { message: '资格已过期' } } };
  });
  await renderRankings();
  expect(
    renderer.root.findByProps({ children: data.period_key }),
  ).toBeDefined();
  const button = renderer.root.findByType('button');
  await act(async () => button.props.onClick());
  expect(post).toHaveBeenCalledWith('/api/trade/bonus/ranking/claim', {});
  expect(showError).toHaveBeenCalledWith('资格已过期');
});
