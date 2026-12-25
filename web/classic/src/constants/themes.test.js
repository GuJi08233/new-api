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
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import ts from 'typescript';
import {
  checkBuild,
  checkHead,
  registersLayerOrder,
} from '../../scripts/check-css-layers.mjs';
import {
  DEFAULT_THEME_PRESET,
  THEME_PRESETS,
  THEME_PRESET_SET,
  getThemeMetaColor,
  groupThemePresets,
} from './themes';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLASSIC_ROOT = path.resolve(__dirname, '../..');
const beautifyCss = fs.readFileSync(
  path.join(CLASSIC_ROOT, 'src/styles/beautify.css'),
  'utf8',
);
const LOCALES = ['zh-CN', 'zh-TW', 'en', 'fr', 'ru', 'ja', 'vi'];
const SOLID_COLOR_RE =
  /^(?:#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/;

const parseIndexHtmlThemeMaps = () => {
  const html = fs.readFileSync(path.join(CLASSIC_ROOT, 'index.html'), 'utf8');
  const validMatch = html.match(/var VALID = (\{[\s\S]*?\});/);
  const metaMatch = html.match(/var META = (\{[\s\S]*?\});/);
  expect(validMatch).toBeTruthy();
  expect(metaMatch).toBeTruthy();
  const valid = Function(`return (${validMatch[1]});`)();
  const meta = Function(`return (${metaMatch[1]});`)();
  return { valid, meta };
};

describe('theme registry and parity invariants', () => {
  test('THEME_PRESETS matches index.html VALID and META maps 1-to-1', () => {
    const { valid, meta } = parseIndexHtmlThemeMaps();
    const presetIds = THEME_PRESETS.map((preset) => preset.id);

    expect(new Set(presetIds).size).toBe(presetIds.length);
    expect(THEME_PRESET_SET.has(DEFAULT_THEME_PRESET)).toBe(true);
    expect(Object.keys(valid).sort()).toEqual([...presetIds].sort());
    expect(Object.keys(meta).sort()).toEqual([...presetIds].sort());

    for (const preset of THEME_PRESETS) {
      expect(valid[preset.id]).toBe(1);
      expect(meta[preset.id]).toEqual([
        preset.light.metaColor,
        preset.dark.metaColor,
      ]);
      expect(getThemeMetaColor(preset.id, 'light')).toBe(
        preset.light.metaColor,
      );
      expect(getThemeMetaColor(preset.id, 'dark')).toBe(preset.dark.metaColor);
    }
  });

  test('every preset key and category heading exists in all 7 locales', () => {
    const requiredKeys = new Set(['特色主题', '经典配色']);
    for (const preset of THEME_PRESETS) {
      requiredKeys.add(preset.nameKey);
      requiredKeys.add(preset.descKey);
      if (preset.tagKey) {
        requiredKeys.add(preset.tagKey);
      }
    }

    for (const lang of LOCALES) {
      const localePath = path.join(
        CLASSIC_ROOT,
        'src/i18n/locales',
        `${lang}.json`,
      );
      const { translation } = JSON.parse(fs.readFileSync(localePath, 'utf8'));
      for (const key of requiredKeys) {
        expect(typeof translation[key]).toBe('string');
        expect(translation[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('featured theme stylesheets satisfy selector, solid-bg, offline, and import-order contracts', () => {
    const indexJsx = fs.readFileSync(
      path.join(CLASSIC_ROOT, 'src/index.jsx'),
      'utf8',
    );
    const themesCssPos = indexJsx.indexOf("import './styles/themes.css';");
    const beautifyCssPos = indexJsx.indexOf("import './styles/beautify.css';");
    expect(themesCssPos).toBeGreaterThan(-1);
    expect(beautifyCssPos).toBeGreaterThan(themesCssPos);

    const featuredPresets = THEME_PRESETS.filter(
      (preset) => preset.category === 'featured',
    );
    expect(featuredPresets.length).toBe(6);

    for (const preset of featuredPresets) {
      const importLine = `import './styles/themes/${preset.id}.css';`;
      const importPos = indexJsx.indexOf(importLine);
      expect(importPos).toBeGreaterThan(themesCssPos);
      expect(importPos).toBeLessThan(beautifyCssPos);

      const cssPath = path.join(
        CLASSIC_ROOT,
        'src/styles/themes',
        `${preset.id}.css`,
      );
      expect(fs.existsSync(cssPath)).toBe(true);
      const rawCss = fs.readFileSync(cssPath, 'utf8');
      const cssNoComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

      expect(cssNoComments).toContain(
        `html[data-theme-preset='${preset.id}'] body`,
      );
      expect(cssNoComments).toContain(
        `html[data-theme-preset='${preset.id}'] body[theme-mode='dark']`,
      );

      for (let level = 0; level <= 4; level += 1) {
        const bgMatches = [
          ...cssNoComments.matchAll(
            new RegExp(`--semi-color-bg-${level}\\s*:\\s*([^;]+);`, 'g'),
          ),
        ];
        expect(bgMatches.length).toBeGreaterThanOrEqual(2);
        for (const [, value] of bgMatches) {
          expect(value.trim()).toMatch(SOLID_COLOR_RE);
        }
      }

      const cssWithoutSvgXmlns = cssNoComments.replace(
        /xmlns=(?:'|")?http:\/\/www\.w3\.org\/2000\/svg(?:'|")?/g,
        '',
      );
      expect(cssWithoutSvgXmlns).not.toMatch(/https?:\/\//i);
    }
  });

  test('groupThemePresets places featured themes first and classic palettes second', () => {
    const groups = groupThemePresets(THEME_PRESETS);
    expect(groups.map((group) => group.id)).toEqual(['featured', 'classic']);
    expect(groups.map((group) => group.labelKey)).toEqual([
      '特色主题',
      '经典配色',
    ]);
    expect(groups[0].presets.map((preset) => preset.id)).toEqual([
      'purcarte',
      'halo-academy',
      'comet-twilight',
      'cyber-hud',
      'washi-ink',
      'industrial-ops',
    ]);
    expect(groups[1].presets.length).toBe(8);
    expect(groups.flatMap((group) => group.presets).length).toBe(
      THEME_PRESETS.length,
    );
  });

  test('overlay stylesheets target .semi-popover-wrapper instead of inner .semi-popover-content', () => {
    const stylesDir = path.join(CLASSIC_ROOT, 'src/styles');
    const styleFiles = [
      path.join(stylesDir, 'beautify.css'),
      ...THEME_PRESETS.filter((preset) => preset.category === 'featured').map(
        (preset) => path.join(stylesDir, 'themes', `${preset.id}.css`),
      ),
    ];

    for (const filePath of styleFiles) {
      const cssNoComments = fs
        .readFileSync(filePath, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '');
      expect(cssNoComments).not.toContain('.semi-popover-content');
    }

    expect(beautifyCss).toContain('.semi-popover-wrapper');
    expect(beautifyCss).toContain('.na-appearance-popover');
    expect(beautifyCss).toContain('.semi-popover-icon-arrow');
    expect(beautifyCss).toContain(
      '.semi-select-filterable .semi-input-wrapper',
    );
    expect(beautifyCss).toContain(
      '.semi-datepicker-range-input-wrapper .semi-input-wrapper',
    );
    expect(beautifyCss).toContain(
      '.semi-tagInput-wrapper .semi-tagInput-wrapper-input',
    );
  });

  test('control surface overrides preserve composite and disabled states', () => {
    const stylesDir = path.join(CLASSIC_ROOT, 'src/styles');
    const normalizeCss = (css) =>
      css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, ' ')
        .replace(/\s*([(),])\s*/g, '$1');
    const beautifyCss = normalizeCss(
      fs.readFileSync(path.join(stylesDir, 'beautify.css'), 'utf8'),
    );
    const washiCss = normalizeCss(
      fs.readFileSync(path.join(stylesDir, 'themes/washi-ink.css'), 'utf8'),
    );

    expect(beautifyCss).toContain(
      '.semi-tagInput:not(.semi-tagInput-disabled):hover',
    );
    expect(beautifyCss).not.toContain('.semi-tagInput:hover');
    expect(beautifyCss).not.toContain(
      '.semi-input-wrapper.semi-input-wrapper__with-prepend,.semi-input-wrapper.semi-input-wrapper__with-append{',
    );
    expect(beautifyCss).not.toContain(
      '.semi-input-borderless:not(:focus-within):not(:hover),.semi-select-borderless:not(:focus-within):not(:hover){',
    );

    for (const selector of [
      '.semi-input-wrapper.semi-input-wrapper__with-prepend:not(.semi-input-wrapper-focus)',
      '.semi-input-wrapper.semi-input-wrapper__with-append:not(.semi-input-wrapper-focus)',
    ]) {
      expect(beautifyCss).toContain(selector);
    }

    for (const selector of [
      '.semi-input-borderless:not(:focus-within):not(:hover):not(.semi-input-wrapper-error):not(.semi-input-wrapper-warning):not(.semi-input-wrapper-disabled)',
      '.semi-select-borderless:not(:focus-within):not(:hover):not(.semi-select-error):not(.semi-select-warning):not(.semi-select-disabled)',
    ]) {
      expect(beautifyCss).toContain(selector);
    }

    for (const mode of [
      "html[data-theme-preset='washi-ink']",
      "html.dark[data-theme-preset='washi-ink']",
    ]) {
      expect(washiCss).toContain(
        `${mode} .semi-tagInput:not(.semi-tagInput-disabled)`,
      );
      expect(washiCss).toContain(
        `${mode} .semi-datepicker-range-input:not(.semi-datepicker-range-input-disabled)`,
      );
    }
    expect(washiCss).not.toContain(
      "html[data-theme-preset='washi-ink'] .semi-tagInput,html[data-theme-preset='washi-ink'] .semi-datepicker-range-input{",
    );
    expect(washiCss).not.toContain(
      "html.dark[data-theme-preset='washi-ink'] .semi-tagInput,html.dark[data-theme-preset='washi-ink'] .semi-datepicker-range-input{",
    );
  });
});

describe('theme surface backgrounds', () => {
  const styles = postcss.parse(beautifyCss);
  const declarationsFor = (container, selector) => {
    const rule = container.nodes.find(
      (node) =>
        node.type === 'rule' &&
        node.selectors.some((s) => s.replace(/\s+/g, ' ') === selector),
    );
    expect(rule, selector).toBeDefined();
    return Object.fromEntries(
      rule.nodes.map(({ prop, value }) => [prop, value]),
    );
  };

  test('both fixed header cells cover scrolling columns with the solid theme background', () => {
    const header =
      'html[data-theme-preset] .semi-table-thead > .semi-table-row > .semi-table-row-head';
    for (const side of ['left', 'right']) {
      const fixed = declarationsFor(
        styles,
        `${header}.semi-table-cell-fixed-${side}`,
      );
      expect(fixed['background-color']).toBe('var(--semi-color-bg-1)');
    }
  });

  test('glass surfaces fall back to solid colors only when both filter variants are unsupported', () => {
    const fallback = styles.nodes.find(
      (node) =>
        node.name === 'supports' &&
        node.params.replace(/\s+/g, '') ===
          'not((backdrop-filter:blur(1px))or(-webkit-backdrop-filter:blur(1px)))',
    );
    expect(fallback).toBeDefined();

    for (const selector of [
      'html[data-theme-preset]',
      'html[data-theme-preset] body',
      'html.dark[data-theme-preset]',
      'html.dark[data-theme-preset] body',
      "html[data-theme-preset] body[theme-mode='dark']",
    ]) {
      const variables = declarationsFor(fallback, selector);
      for (const surface of ['card', 'table-card', 'sider', 'header']) {
        expect(variables[`--na-${surface}-bg`]).toBe('var(--semi-color-bg-1)');
      }
      for (const surface of ['card', 'sider', 'header']) {
        expect(variables[`--na-${surface}-backdrop`]).toBe('none');
      }
    }

    for (const root of ['html', 'html.dark']) {
      const bar = declarationsFor(
        fallback,
        `${root}[data-theme-preset='purcarte']:not([data-theme-glass='off']) .na-hero-url-bar`,
      );
      expect(bar['background-color']).toBe('var(--semi-color-bg-1)');
    }
  });
});

function importsEntryCssFirst(jsx) {
  const source = ts.createSourceFile(
    'index.jsx',
    jsx,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JSX,
  );
  const imports = source.statements
    .filter(ts.isImportDeclaration)
    .map((node) => node.moduleSpecifier.text);
  const entry = imports.indexOf('./index.css');
  return (
    entry >= 0 &&
    imports.indexOf('./components/layout/PageLayout') > entry &&
    imports.indexOf('./styles/themes.css') > entry &&
    imports.findIndex((name) => /^@douyinfe\/semi-ui(\/|$)/.test(name)) > entry
  );
}

describe('CSS cascade layer order', () => {
  const order =
    '@layer tailwind-base, semi, tailwind-components, tailwind-utils;';
  const inline = `<style>${order}</style>`;

  test('the head and entry CSS establish the order before the Tailwind directives and Semi imports', async () => {
    await checkHead(
      fs.readFileSync(path.join(CLASSIC_ROOT, 'index.html'), 'utf8'),
    );
    const css = postcss.parse(
      fs.readFileSync(path.join(CLASSIC_ROOT, 'src/index.css'), 'utf8'),
    );
    expect(registersLayerOrder(css)).toBe(true);
    const directives = [];
    css.walkAtRules('tailwind', (rule) => {
      directives.push([rule.params, rule.parent.name, rule.parent.params]);
    });
    expect(directives).toEqual([
      ['base', 'layer', 'tailwind-base'],
      ['components', 'layer', 'tailwind-components'],
      ['utilities', 'layer', 'tailwind-utils'],
    ]);
    expect(
      importsEntryCssFirst(
        fs.readFileSync(path.join(CLASSIC_ROOT, 'src/index.jsx'), 'utf8'),
      ),
    ).toBe(true);
  });

  test('only the first actual import of Semi or a subpath counts, regardless of quotes and aliases', () => {
    const jsx = `
      import "./index.css";
      import Layout from "./components/layout/PageLayout";
      import { LocaleProvider as Provider } from "@douyinfe/semi-ui";
      import "./styles/themes.css";
    `;
    expect(importsEntryCssFirst(jsx)).toBe(true);
    expect(
      importsEntryCssFirst('import { Button } from "@douyinfe/semi-ui";' + jsx),
    ).toBe(false);
    expect(
      importsEntryCssFirst('import "@douyinfe/semi-ui/lib/es/button";' + jsx),
    ).toBe(false);
  });

  test.each([
    ['early registration', `<style>@layer semi;</style>${inline}`],
    ['layer block', `<style>@layer semi {}</style>${inline}`],
    ['HTML comment', `<!-- ${inline} -->`],
    ['CSS comment', `<style>/* ${order} */</style>`],
    ['media attribute', `<style media="print">${order}</style>`],
    [
      'conditional rule',
      `<style>@supports (display:grid) { ${order} }</style>`,
    ],
    ['stylesheet', `<link rel="alternate STYLESHEET" href="x.css">${inline}`],
    ['CSS import', `<style>@import "x.css"; ${order}</style>`],
  ])('rejects an ineffective head order due to %s', async (_, head) => {
    await expect(checkHead(`<head>${head}</head>`)).rejects.toThrow(/layer/);
  });

  test('an early sublayer in the entry CSS cannot be reordered later', () => {
    const css = postcss.parse(`@layer semi.buttons {} ${order}`);
    expect(() => registersLayerOrder(css)).toThrow(/semi.buttons/);
  });

  const semi =
    '.semi-button { padding-left: 12px; padding-right: 12px } .semi-button-primary { background-color: var(--semi-color-primary) }';
  const preflight =
    '@layer tailwind-base{button,input{padding:0}button,[type=button]{background:#0000}}';
  const links =
    '<link rel="stylesheet" href="/assets/a.css"><link rel="stylesheet" href="./assets/b.css">';
  const html = `<head><link rel="preload" as="style" href="later.css">${inline}${links}</head>`;
  const assets = new Map([
    ['assets/a.css', `@layer semi { ${semi} }`],
    [
      'assets/b.css',
      `${preflight} .semi-button { color: blue; border-radius: 6px }`,
    ],
  ]);

  test('accepts Semi first in split CSS or combined with Preflight', async () => {
    await checkBuild(html, assets);
    await checkBuild(
      `<head>${inline}<link rel="stylesheet" href="/all.css"></head>`,
      new Map([
        [
          'all.css',
          `${preflight}@layer semi{.semi-button{padding:6px 12px}.semi-button-primary{background:var(--semi-color-primary)}}`,
        ],
      ]),
    );
  });

  test('built HTML still needs the inline order before any stylesheet or Semi layer', async () => {
    await expect(checkBuild(html.replace(inline, ''), assets)).rejects.toThrow(
      /stylesheet/,
    );
    await expect(
      checkBuild(
        html.replace(inline, `<style>@layer semi;</style>${inline}`),
        assets,
      ),
    ).rejects.toThrow(/@layer semi/);
  });

  test('initial CSS must contain the actual rules, even if a lazy chunk has them', async () => {
    const lazy = new Map(assets);
    lazy.set('assets/lazy.css', lazy.get('assets/a.css'));
    lazy.set('assets/a.css', '@layer semi;');
    await expect(checkBuild(html, lazy)).rejects.toThrow(
      /missing button rules/,
    );
    lazy.delete('assets/b.css');
    await expect(checkBuild(html, lazy)).rejects.toThrow(/b.css/);
  });

  test('rejects Preflight or Semi inside the wrong outer layer', async () => {
    const misplaced = new Map(assets).set(
      'assets/b.css',
      `@layer semi { ${preflight} }`,
    );
    await expect(checkBuild(html, misplaced)).rejects.toThrow(
      /expected @layer tailwind-base, found semi/,
    );
    const nested = new Map(assets).set(
      'assets/a.css',
      `@layer theme { @layer semi { ${semi} } }`,
    );
    await expect(checkBuild(html, nested)).rejects.toThrow(
      /expected @layer semi, found theme/,
    );
  });

  test.each(['assets/a.css', 'assets/async.css'])(
    'rejects unlayered Semi defaults in %s',
    async (file) => {
      await expect(
        checkBuild(html, new Map(assets).set(file, semi)),
      ).rejects.toThrow(/unlayered/);
    },
  );
});
