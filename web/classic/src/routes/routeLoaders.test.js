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

import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  createCachedLoader,
  resolveRouteLoader,
  routeModuleLoaders,
} from './routeLoaders';

describe('routeLoaders', () => {
  test('createCachedLoader deduplicates calls and clears cache after failure', async () => {
    let calls = 0;
    const loader = createCachedLoader(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(new Error('network blip'));
      }
      return Promise.resolve({ default: 'ok' });
    });

    await expect(loader()).rejects.toThrow('network blip');
    expect(calls).toBe(1);

    const p1 = loader();
    const p2 = loader();
    expect(p1).toBe(p2);
    expect(await p1).toEqual({ default: 'ok' });
    expect(calls).toBe(2);
  });

  test('resolveRouteLoader matches exact, query, trailing-slash, and prefix routes', () => {
    expect(resolveRouteLoader('/console/channel')).toBe(
      routeModuleLoaders.Channel,
    );
    expect(resolveRouteLoader('/console/channel/?page=2#top')).toBe(
      routeModuleLoaders.Channel,
    );
    expect(resolveRouteLoader('/')).toBe(routeModuleLoaders.Home);
    expect(resolveRouteLoader('/console/chat/0')).toBe(routeModuleLoaders.Chat);
    expect(resolveRouteLoader('/trade/futures')).toBe(routeModuleLoaders.Trade);
    expect(resolveRouteLoader('/games/tetris')).toBe(
      routeModuleLoaders.GamePage,
    );
    expect(resolveRouteLoader('/games/lobby')).toBe(
      routeModuleLoaders.GameLobby,
    );
    expect(resolveRouteLoader('/oauth/github')).toBe(
      routeModuleLoaders.OAuth2Callback,
    );
    expect(resolveRouteLoader('/unknown/route')).toBeNull();
  });

  test('BrowserRouter disables React transitions so lazy routes show Suspense fallback immediately', () => {
    const indexJsx = fs.readFileSync(
      path.resolve(import.meta.dir, '../index.jsx'),
      'utf8',
    );
    expect(indexJsx).toContain('<BrowserRouter useTransitions={false}>');
    expect(indexJsx).not.toContain('v7_startTransition');
  });
});
