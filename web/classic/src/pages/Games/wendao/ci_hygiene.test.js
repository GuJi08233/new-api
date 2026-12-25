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
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const games = join(import.meta.dir, '..');
const parser = new Bun.Transpiler({ loader: 'jsx' });
const imports = new Map();
const isSemi = (path) => /^@douyinfe\/semi-ui(?:\/|$)/.test(path);

function gameFiles(pattern) {
  return new Bun.Glob(`{wendao,sect}/**/${pattern}`).scanSync({ cwd: games });
}

// 只解析导入声明，避免执行组件、测试或它们的依赖。
function importsOf(file) {
  if (!imports.has(file)) {
    const code = readFileSync(join(games, file));
    imports.set(file, parser.scanImports(code));
  }
  return imports.get(file);
}

test('Round 9–15 轻量组件不直接引入 Semi UI', () => {
  const components = [
    'wendao/SparkCard.jsx',
    'wendao/NewbieTrack.jsx',
    'wendao/journey/BuildWorkbench.jsx',
    'wendao/journey/TransmogCodexPanel.jsx',
    'wendao/world/DivinationCard.jsx',
    'wendao/world/TreasurePavilion.jsx',
    'wendao/cave/BeastPatrolPanel.jsx',
    'wendao/DaoCardModal.jsx',
    'wendao/DaoTitlePanel.jsx',
    'wendao/journey/ActivityChestsBar.jsx',
    'wendao/doufa/BuildGuidePanel.jsx',
    'wendao/doufa/DamageBreakdown.jsx',
    'wendao/doufa/DoufaButton.jsx',
    'sect/AllianceBanquetPanel.jsx',
    'sect/SpiritSpringCard.jsx',
    'sect/AlchemyHearthCard.jsx',
    'wendao/doufa/MasteryTrialsPanel.jsx',
    'sect/SectThemePanel.jsx',
    'wendao/doufa/RiftHistoryPanel.jsx',
    'wendao/cave/BeastBondsPanel.jsx',
    'wendao/WeeklyDigestModal.jsx',
    'wendao/world/TravelAtlasPanel.jsx',
    'sect/HaggleBoothPanel.jsx',
  ];
  const leaks = components.filter((file) =>
    importsOf(file).some(({ path }) => isSemi(path)),
  );
  expect(leaks).toEqual([]);
});

test('声明无限循环动画的样式文件提供减少动效或轻量档保护', () => {
  // infinite 必须是独立的循环次数，不能把 infinite-pulse 等动画名算进去。
  const infinite =
    /(?:^|[;{])\s*(?:-\w+-)?animation(?:-iteration-count)?\s*:[^;{}]*?(?<![\w-])infinite(?![\w-])/i;
  const reduced = /@media\b[^{]*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i;
  const lite = /\[\s*data-motion\s*=\s*(['"]?)lite\1\s*\]/i;
  const styles = [...gameFiles('*.css')];
  expect(styles.length).toBeGreaterThan(0);
  const missing = [];
  for (const file of styles) {
    const css = readFileSync(join(games, file), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    if (infinite.test(css) && !reduced.test(css) && !lite.test(css)) {
      missing.push(file);
    }
  }
  expect(missing).toEqual([]);
});

const sources = new Set(gameFiles('*.{js,jsx}'));

// 静态导入和再导出会先于 mock.module 执行。沿本地依赖追到 Semi，遇到动态 import() 即停。
function semiImportChain(file, seen = new Set()) {
  if (seen.has(file)) return;
  seen.add(file);
  for (const { kind, path } of importsOf(file)) {
    if (kind !== 'import-statement') continue;
    if (isSemi(path)) return [file, path];
    if (!path.startsWith('.') && !path.startsWith('@/pages/Games/')) continue;
    const base = path.startsWith('.')
      ? join(dirname(file), path)
      : path.slice('@/pages/Games/'.length);
    const dependency = ['', '.js', '.jsx', '/index.js', '/index.jsx']
      .map((suffix) => base + suffix)
      .find((candidate) => sources.has(candidate));
    if (!dependency) continue;
    const chain = semiImportChain(dependency, seen);
    if (chain) return [file, ...chain];
  }
}

test('无 DOM 测试不通过静态导入链加载 Semi UI', () => {
  const tests = [...sources].filter((file) => /\.test\.jsx?$/.test(file));
  expect(tests.length).toBeGreaterThan(0);
  const leaks = [];
  for (const file of tests) {
    const chain = semiImportChain(file);
    if (chain) leaks.push(chain.join(' → '));
  }
  expect(leaks).toEqual([]);
});
