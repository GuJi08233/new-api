/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { useVisiblePolling } from './polling';

let renderer;
let originalDocument;
let originalSetTimeout;
let originalClearTimeout;
let timers;

function Probe({ poll, enabled = true }) {
  useVisiblePolling(poll, 100, enabled);
  return null;
}

function installClock() {
  timers = new Map();
  let nextId = 1;
  originalSetTimeout = globalThis.setTimeout;
  originalClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (callback, delay) => {
    const id = nextId++;
    timers.set(id, { callback, delay });
    return id;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);
}

function installDocument() {
  const listeners = new Set();
  originalDocument = globalThis.document;
  globalThis.document = {
    hidden: false,
    addEventListener: (name, listener) => {
      if (name === 'visibilitychange') listeners.add(listener);
    },
    removeEventListener: (name, listener) => {
      if (name === 'visibilitychange') listeners.delete(listener);
    },
    dispatchVisibility: () => listeners.forEach((listener) => listener()),
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function runNextTimer() {
  const [id, timer] = timers.entries().next().value || [];
  if (!timer) return null;
  timers.delete(id);
  await act(async () => {
    timer.callback();
  });
  await flush();
  return timer;
}

beforeEach(() => {
  installClock();
  installDocument();
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.clearTimeout = originalClearTimeout;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
});

test('慢请求完成前不启动重叠轮询', async () => {
  let resolvePoll;
  const poll = mock(
    () =>
      new Promise((resolve) => {
        resolvePoll = resolve;
      }),
  );
  act(() => {
    renderer = create(<Probe poll={poll} />);
  });
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([100]);
  await runNextTimer();
  expect(poll).toHaveBeenCalledTimes(1);
  expect(timers.size).toBe(0);
  await runNextTimer();
  expect(poll).toHaveBeenCalledTimes(1);
  resolvePoll();
  await flush();
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([100]);
});

test('失败指数退避，成功后恢复正常间隔', async () => {
  const poll = mock()
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockImplementationOnce(() => Promise.resolve());
  act(() => {
    renderer = create(<Probe poll={poll} />);
  });
  await runNextTimer();
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([200]);
  await runNextTimer();
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([400]);
  await runNextTimer();
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([100]);
});

test('隐藏页面停止计时器，恢复可见时立即校准一次', async () => {
  const poll = mock(() => Promise.resolve());
  act(() => {
    renderer = create(<Probe poll={poll} />);
  });
  document.hidden = true;
  document.dispatchVisibility();
  expect(timers.size).toBe(0);
  document.hidden = false;
  document.dispatchVisibility();
  expect(poll).toHaveBeenCalledTimes(1);
  expect(timers.size).toBe(0);
  await flush();
  expect([...timers.values()].map(({ delay }) => delay)).toEqual([100]);
});

test('卸载后取消计时器与后续轮询', async () => {
  const poll = mock(() => Promise.resolve());
  act(() => {
    renderer = create(<Probe poll={poll} />);
  });
  expect(timers.size).toBe(1);
  act(() => renderer.unmount());
  expect(timers.size).toBe(0);
  await runNextTimer();
  expect(poll).not.toHaveBeenCalled();
});
