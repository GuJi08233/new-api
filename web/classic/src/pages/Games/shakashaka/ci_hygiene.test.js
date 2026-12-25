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

import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('.', import.meta.url).pathname;
const sourceFiles = readdirSync(root).filter(
  (name) => name !== 'ci_hygiene.test.js' && /\.(js|jsx|css)$/.test(name),
);

test('Shakashaka stays lightweight and accessible', () => {
  const source = sourceFiles
    .map((name) => readFileSync(join(root, name), 'utf8'))
    .join('\n');
  expect(source).toContain('contain: layout style');
  expect(source).toContain('44px');
  expect(source).toContain('prefers-reduced-motion');
  expect(source).toContain('Copyright (C) 2025 QuantumNous');
  expect(source).not.toMatch(
    /requestAnimationFrame|cancelAnimationFrame|setInterval/,
  );
  expect(source).not.toMatch(/from ['"]@douyinfe\/semi-ui/);
  expect(source).not.toMatch(/mock\.module/);
});
