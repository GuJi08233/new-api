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

import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { parse } from 'postcss';

function breakpointStyles(file, type, query) {
  const css = parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
  const styles = {};
  css.walkAtRules(type, (block) => {
    if (block.params !== query) return;
    block.walkRules((rule) => {
      const declarations = (styles[rule.selector] ??= {});
      rule.walkDecls(({ prop, value }) => {
        declarations[prop] = value.replace(/\s+/g, ' ');
      });
    });
  });
  return styles;
}

test('大比在 720px 起同排展示双方与回合，意图和可选战报各占一整行', () => {
  const arena = breakpointStyles(
    '../sect/sect.css',
    'container',
    'wendao-phone (min-width: 720px)',
  );
  expect(arena['.sc-arena']).toMatchObject({
    display: 'grid',
    'grid-template-columns': 'minmax(0, 1fr) auto minmax(0, 1fr)',
  });
  for (const [item, area] of [
    ['.sc-fighter.is-them', '1 / 1'],
    ['.sc-versus', '1 / 2'],
    ['.sc-fighter.is-me', '1 / 3'],
    ['.sc-intent', '2 / 1 / auto / -1'],
    ['.sc-turn-log', '3 / 1 / auto / -1'],
  ]) {
    expect(arena[`.sc-arena > ${item}`]).toMatchObject({ 'grid-area': area });
  }
  expect(arena['.sc-moves']['grid-template-columns']).toBe(
    'repeat(4, minmax(0, 1fr))',
  );
});

test('768px 起外壳为 HUD 和导航留出顶部及两侧安全区，抽屉单独保护底部', () => {
  const tablet = breakpointStyles(
    './wendao.css',
    'media',
    '(min-width: 768px)',
  );
  expect(tablet['.wd-phone-backdrop'].padding).toBe(
    'env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px)',
  );
  expect(tablet['.wd-sheet-footer'].padding).toBe(
    '12px 20px calc(12px + env(safe-area-inset-bottom, 0px))',
  );
});

test('900px 起侧栏和舞台并排，各自避开底部手势区', () => {
  const desktop = breakpointStyles(
    './wendao.css',
    'media',
    '(min-width: 900px)',
  );
  expect(desktop['.wd-phone.has-chrome > .wd-bottom-dock'].padding).toBe(
    '14px 10px calc(14px + env(safe-area-inset-bottom, 0px))',
  );
  expect(desktop['.wd-phone.has-chrome > .wd-stage']['padding-bottom']).toBe(
    'env(safe-area-inset-bottom, 0px)',
  );
});
