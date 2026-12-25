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
import React, { useState } from 'react';
import { act, create } from 'react-test-renderer';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import {
  createCachedLoader,
  preloadRoute,
  routeModuleLoaders,
} from './routeLoaders';

import '../test/lazyModuleMocks';

const { default: ErrorBoundary } = await import(
  '../components/common/ErrorBoundary'
);
const { lazyModal, lazyWithRetry } = await import(
  '../components/common/lazyWithRetry'
);

const originalTrade = routeModuleLoaders.Trade;
let renderer;

afterEach(() => {
  act(() => renderer?.unmount());
  routeModuleLoaders.Trade = originalTrade;
  mock.restore();
});

test('预加载单独失败后首次访问仍可重新请求', async () => {
  const load = mock()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ default: () => <main /> });
  routeModuleLoaders.Trade = createCachedLoader(load);
  expect(await preloadRoute('/trade/a')).toBeNull();
  const Page = lazyWithRetry(routeModuleLoaders.Trade);
  await act(async () => {
    renderer = create(<Page />);
  });
  expect(renderer.root.findAllByType('main')).toHaveLength(1);
  expect(load).toHaveBeenCalledTimes(2);
});

test('预加载与导航共用失败请求，切换路径清错，返回重试且正常导航保留状态', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  const request = Promise.withResolvers();
  const load = mock()
    .mockReturnValueOnce(request.promise)
    .mockResolvedValue({ default: () => <main /> });
  routeModuleLoaders.Trade = createCachedLoader(load);
  const Page = lazyWithRetry(routeModuleLoaders.Trade, <progress />);
  let navigate;
  function Layout() {
    navigate = useNavigate();
    const { pathname } = useLocation();
    return (
      <ErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path='/trade/:id' element={<Page />} />
          <Route path='/ok/:id' element={<Draft />} />
        </Routes>
      </ErrorBoundary>
    );
  }
  const preload = preloadRoute('/trade/a');
  await act(async () => {
    renderer = create(
      <MemoryRouter initialEntries={['/trade/a']}>
        <Layout />
      </MemoryRouter>,
    );
  });
  expect(renderer.root.findAllByType('progress')).toHaveLength(1);
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => {
    request.reject(new Error('offline'));
    expect(await preload).toBeNull();
  });
  expect(renderer.root.findAllByType('empty')).toHaveLength(1);
  await act(async () => {
    navigate('/ok/a');
  });
  expect(renderer.root.findAllByType('empty')).toHaveLength(0);
  act(() => renderer.root.findByType('input').props.onChange('draft'));
  await act(async () => {
    navigate('/ok/b');
  });
  expect(renderer.root.findByType('input').props.value).toBe('draft');
  await act(async () => {
    navigate('/trade/a');
  });
  expect(renderer.root.findAllByType('main')).toHaveLength(1);
  expect(load).toHaveBeenCalledTimes(2);
});

function Draft({ children }) {
  const [value, setValue] = useState('');
  return (
    <form>
      <input value={value} onChange={setValue} />
      {children}
    </form>
  );
}

test('子弹窗失败只显示局部提示，重试及再次渲染保留草稿', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  const request = Promise.withResolvers();
  const load = mock()
    .mockReturnValueOnce(request.promise)
    .mockResolvedValue({ default: () => <section /> });
  const Editor = lazyModal(load);
  const dialog = (
    <Draft>
      <Editor visible onCancel={mock()} />
    </Draft>
  );
  act(() => {
    renderer = create(<Draft />);
  });
  expect(load).not.toHaveBeenCalled();
  act(() => renderer.root.findByType('input').props.onChange('draft'));
  act(() => renderer.update(dialog));
  await act(async () => {
    request.reject(new Error('offline'));
  });
  expect(renderer.root.findByType('input').props.value).toBe('draft');
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => {
    renderer.root.findByType('modal').props.onOk();
  });
  act(() => renderer.root.findByType('input').props.onChange('changed'));
  expect(renderer.root.findAllByType('section')).toHaveLength(1);
  expect(renderer.root.findByType('input').props.value).toBe('changed');
  expect(load).toHaveBeenCalledTimes(2);
});
