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
import { list, parse } from 'postcss';

const games = join(import.meta.dir, '..');
const parser = new Bun.Transpiler({ loader: 'jsx' });
const imports = new Map();
const isSemi = (path) => /^@douyinfe\/semi-ui(?:\/|$)/.test(path);

function gameFiles(pattern, scope = '{wendao,sect}') {
  return new Bun.Glob(`${scope}/**/${pattern}`).scanSync({ cwd: games });
}

// 只解析导入声明，避免执行组件、测试或它们的依赖。
function importsOf(file) {
  if (!imports.has(file)) {
    const code = readFileSync(join(games, file));
    imports.set(file, parser.scanImports(code));
  }
  return imports.get(file);
}

test('Round 9–19 轻量组件不直接引入 Semi UI', () => {
  const components = [
    'wendao/SparkCard.jsx',
    'wendao/NewbieTrack.jsx',
    'wendao/journey/BuildWorkbench.jsx',
    'wendao/journey/TransmogCodexPanel.jsx',
    'wendao/world/DivinationCard.jsx',
    'wendao/world/FolkloreGazetteCard.jsx',
    'wendao/world/TreasurePavilion.jsx',
    'wendao/world/SpiritTreeDewCard.jsx',
    'wendao/world/CurioBoxCard.jsx',
    'wendao/cave/BeastPatrolPanel.jsx',
    'wendao/cave/BeastCareCard.jsx',
    'wendao/cave/BeastHuntCard.jsx',
    'wendao/cave/FortuneTreeCard.jsx',
    'wendao/cave/CaveIncenseCard.jsx',
    'wendao/cave/ArrayTuningCard.jsx',
    'wendao/DaoCardModal.jsx',
    'wendao/DaoTitlePanel.jsx',
    'wendao/journey/ActivityChestsBar.jsx',
    'wendao/journey/ForgePityBar.jsx',
    'wendao/journey/TowerIntelPanel.jsx',
    'wendao/journey/GearRatingCard.jsx',
    'wendao/journey/ArtifactComparePanel.jsx',
    'wendao/journey/artifact_compare.js',
    'wendao/journey/TribulationPrepCard.jsx',
    'wendao/journey/TribulationPanel.jsx',
    'wendao/doufa/BuildGuidePanel.jsx',
    'wendao/doufa/DamageBreakdown.jsx',
    'wendao/doufa/DoufaButton.jsx',
    'sect/AllianceBanquetPanel.jsx',
    'sect/AllianceWishPanel.jsx',
    'sect/AllianceGiftPanel.jsx',
    'sect/GardenAlmanacPanel.jsx',
    'sect/GardenWardCard.jsx',
    'sect/AllianceAstrolabePanel.jsx',
    'sect/Alliance.jsx',
    'sect/SpiritSpringCard.jsx',
    'sect/AlchemyHearthCard.jsx',
    'wendao/doufa/MasteryTrialsPanel.jsx',
    'wendao/doufa/DuelInsightCard.jsx',
    'sect/SectThemePanel.jsx',
    'wendao/doufa/RiftHistoryPanel.jsx',
    'wendao/cave/BeastBondsPanel.jsx',
    'wendao/cave/MeridianResonancePanel.jsx',
    'wendao/cave/HeartMirrorCard.jsx',
    'wendao/WeeklyDigestModal.jsx',
    'wendao/JourneyMemoirModal.jsx',
    'wendao/CodexHubModal.jsx',
    'wendao/world/TravelAtlasPanel.jsx',
    'sect/HaggleBoothPanel.jsx',
    'sect/TomeStudyPanel.jsx',
    'sect/MeritSteleCard.jsx',
    'sect/DiscipleStudyCard.jsx',
    'sect/PatrolBountyCard.jsx',
  ];
  const leaks = components.filter((file) =>
    importsOf(file).some(({ path }) => isSemi(path)),
  );
  expect(leaks).toEqual([]);
});

// 静态依赖可能跨游戏目录或经过 Games/common。
const sources = new Set(new Bun.Glob('**/*.{js,jsx}').scanSync({ cwd: games }));

// 静态导入和再导出会先于 mock.module 执行。沿本地依赖追到 Semi，遇到动态 import() 即停。
function semiImportChain(file, seen = new Set()) {
  if (seen.has(file)) return;
  seen.add(file);
  for (const { kind, path } of importsOf(file)) {
    if (kind !== 'import-statement') continue;
    if (isSemi(path)) return [file, path];
    let base;
    if (path.startsWith('.')) base = join(dirname(file), path);
    else if (path === '@/pages/Games') base = '.';
    else if (path.startsWith('@/pages/Games/'))
      base = path.slice('@/pages/Games/'.length);
    else continue;
    const dependency = [
      base,
      base + '.js',
      base + '.jsx',
      join(base, 'index.js'),
      join(base, 'index.jsx'),
    ].find((candidate) => sources.has(candidate));
    if (!dependency) continue;
    const chain = semiImportChain(dependency, seen);
    if (chain) return [file, ...chain];
  }
}

test('无 DOM 测试与仙途手札不通过静态导入链加载 Semi UI', () => {
  const tests = [...gameFiles('*.test.{js,jsx}')];
  expect(tests.length).toBeGreaterThan(0);
  const leaks = [];
  for (const file of [
    ...tests,
    'wendao/JourneyMemoirModal.jsx',
    'wendao/CodexHubModal.jsx',
  ]) {
    const chain = semiImportChain(file);
    if (chain) leaks.push(chain.join(' → '));
  }
  expect(leaks).toEqual([]);
});

const infiniteCount = /(?<![\w-])infinite(?![\w-])/i;
const reducedMotion = /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i;
const motionAllowed = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/i;

// 按选择器核对，不能用另一个组件的 reduce 规则掩盖无限动画。
function unguardedAnimations(css, shell = false) {
  const loops = [];
  const overrides = [];
  css.walkDecls(/^(?:-\w+-)?animation(?:-iteration-count|-name)?$/i, (decl) => {
    const rule = decl.parent;
    if (rule.type !== 'rule') return;
    let reduced = false;
    for (let node = rule.parent; node; node = node.parent) {
      if (node.type !== 'atrule' || node.name !== 'media') continue;
      if (list.comma(node.params).every((query) => motionAllowed.test(query)))
        return;
      if (reducedMotion.test(node.params)) reduced = true;
    }
    const prop = decl.prop.toLowerCase();
    if (!prop.endsWith('-name') && infiniteCount.test(decl.value)) {
      if (
        shell &&
        list
          .comma(decl.value)
          .every(
            (part) =>
              !infiniteCount.test(part) || /^var\(\s*--wd-loop\s*,/.test(part),
          )
      )
        return;
      loops.push(decl);
    } else if (
      reduced &&
      (/^none$/i.test(decl.value) ||
        (prop.endsWith('-iteration-count') &&
          /^\d+(?:\.\d+)?$/.test(decl.value)))
    ) {
      overrides.push(decl);
    }
  });
  const leaks = [];
  for (const loop of loops) {
    for (const selector of loop.parent.selectors) {
      const guarded = overrides.some((stop) => {
        const stronger = stop.important && !loop.important;
        if (stronger && stop.parent.selectors.includes('*')) return true;
        if (!stop.parent.selectors.includes(selector)) return false;
        if (loop.important && !stop.important) return false;
        return stronger || stop.source.start.offset > loop.source.start.offset;
      });
      if (!guarded) leaks.push(selector);
    }
  }
  return leaks;
}

test('减弱动效覆盖必须匹配循环选择器并在层叠中生效', () => {
  const css = parse(`
    @media (prefers-reduced-motion: reduce) {
      .early { animation: none }
    }
    .early, .missing, .safe { animation: pulse 1s infinite }
    .strong { animation-iteration-count: infinite !important }
    .once { animation: infinite-pulse 1s }
    @media (prefers-reduced-motion: no-preference) {
      .opt-in { animation: pulse 1s infinite }
    }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none }
      .safe, .strong { animation-iteration-count: 1 }
    }
  `);
  expect(unguardedAnimations(css)).toEqual(['.early', '.missing', '.strong']);
});

test('问道与宗门的无限动画逐项响应减弱动效或使用手机壳开关', () => {
  const leaks = [];
  const guards = new Set();
  for (const file of gameFiles('*.css')) {
    const css = parse(readFileSync(join(games, file), 'utf8'), { from: file });
    if (file === 'wendao/wendao.css') {
      css.walkDecls('--wd-loop', ({ parent, value }) => {
        if (value !== 'none' || parent.type !== 'rule') return;
        if (parent.selectors.includes(".wd-page[data-motion='lite']"))
          guards.add('lite');
        if (
          parent.selectors.includes('.wd-page') &&
          parent.parent.name === 'media' &&
          reducedMotion.test(parent.parent.params)
        )
          guards.add('reduce');
      });
    }
    for (const selector of unguardedAnimations(css, true)) {
      leaks.push(`${file} → ${selector}`);
    }
  }
  expect(guards).toEqual(new Set(['lite', 'reduce']));
  expect(leaks).toEqual([]);
});

test('游戏中心六款小游戏的无 DOM 测试隔离 Semi UI，无限动画遵循系统减弱动效设置', () => {
  const leaks = [];
  for (const game of [
    'suika',
    'blockblast',
    'ballz',
    'triplematch',
    'solitaire',
    'wordle',
  ]) {
    const tests = [...gameFiles('*.test.{js,jsx}', game)];
    const styles = [...gameFiles('*.css', game)];
    expect(tests.length).toBeGreaterThan(0);
    expect(styles.length).toBeGreaterThan(0);
    for (const file of tests) {
      const chain = semiImportChain(file);
      if (chain) leaks.push(chain.join(' → '));
    }
    for (const file of styles) {
      const css = parse(readFileSync(join(games, file), 'utf8'), {
        from: file,
      });
      for (const selector of unguardedAnimations(css)) {
        leaks.push(`${file} → ${selector}`);
      }
    }
  }
  expect(leaks).toEqual([]);
});
