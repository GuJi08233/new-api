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

const stylesheets = new Map();

// 只读取目标层级的样式，避免其他断点或嵌套媒体查询让守卫误判。
function breakpointStyles(file, type, query) {
  if (!stylesheets.has(file)) {
    const url = new URL(file, import.meta.url);
    stylesheets.set(file, parse(readFileSync(url, 'utf8')));
  }
  const css = stylesheets.get(file);
  const styles = {};
  css.walkRules((rule) => {
    const block = rule.parent;
    if (
      type
        ? block.parent !== css || block.name !== type || block.params !== query
        : block !== css
    )
      return;
    for (const selector of rule.selectors) {
      const declarations = (styles[selector] ??= {});
      for (const node of rule.nodes) {
        if (node.type === 'decl')
          declarations[node.prop] = node.value.replace(/\s+/g, ' ');
      }
    }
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

test('320–430px 的顶栏为角色、资源和八个快捷键留出独立空间', () => {
  const small = breakpointStyles(
    './wendao.css',
    'container',
    'wendao-phone (max-width: 479px)',
  );
  expect(small['.has-chrome .wd-top-hud']).toMatchObject({
    display: 'grid',
    'grid-template-columns': 'repeat(8, minmax(0, 1fr))',
  });
  expect(small['.has-chrome .wd-hud-left']['grid-column']).toBe('1 / 7');
  expect(small['.has-chrome .wd-hud-resources']).toMatchObject({
    'grid-column': '7 / -1',
    'min-width': '0',
  });
  expect(small['.has-chrome .wd-hud-right'].display).toBe('contents');
  expect(small['.wd-phone .wd-hud-sound .game-sound-toggle'].width).toBe(
    '100%',
  );
});

test('横屏按扣除安全区后的宽度展开资源和快捷键，长称号可换行', () => {
  const base = breakpointStyles('./wendao.css');
  expect(base['.wd-hud-realm-row']['flex-wrap']).toBe('wrap');
  const tablet = breakpointStyles(
    './wendao.css',
    'media',
    '(min-width: 768px)',
  );
  expect(tablet['.wd-hud-resources']).toBeUndefined();
  const wide = breakpointStyles(
    './wendao.css',
    'container',
    'wendao-phone (min-width: 900px)',
  );
  expect(wide['.wd-hud-resources']['flex-direction']).toBe('row');
  expect(wide['.wd-hud-resources']['max-width']).toMatch(/^\d+px$/);
  const desktop = breakpointStyles(
    './wendao.css',
    'container',
    'wendao-phone (min-width: 1280px)',
  );
  expect(desktop['.wd-hud-btn-label'].display).toBe('inline');
});

test('游历图鉴的卷轴、顾问和领印按钮均保留 44px 触控高度', () => {
  const atlas = breakpointStyles('./world/travel_atlas.css');
  const advisor = breakpointStyles('./world/atlas_advisor.css');
  for (const rule of [
    atlas['.wd-atlas-summary'],
    atlas['.wd-atlas footer button'],
    advisor['.wd-atlas-advisor button'],
  ]) {
    expect(rule['min-height']).toBe('44px');
  }
});

test('手机导航、页签、弹窗和高频面板的触控高度至少 40px', () => {
  const mobile = breakpointStyles(
    './wendao.css',
    'container',
    'wendao-phone (max-width: 1023px)',
  );
  for (const selector of [
    '.wd-phone .wd-hud-icon-btn',
    '.wd-phone .game-sound-toggle',
    '.wd-hud-hero',
    '.wd-hud-resources',
    '.wd-context-action',
    '.wd-phone .wd-context-toggle',
    '.wd-phone .wd-sheet-close',
    '.wd-confirm-btn',
    ".wd-phone button[role='tab']",
    '.wd-phone .wd-sheet-panel .semi-button',
  ]) {
    expect(mobile[selector]['min-height']).toBe('40px');
  }
  for (const [file, ...selectors] of [
    ['./wendao.css', '.wd-dock-tab'],
    ['./newbie_track.css', '.wd-newbie-go', '.wd-newbie-collapse'],
    ['./spark.css', '.wd-spark-choices button'],
    [
      './journey/activity_chests.css',
      '.jn-activity-head button',
      '.jn-activity-reward button',
    ],
    [
      './cave/beast_patrol.css',
      '.beast-patrol-button',
      '.beast-patrol-field select',
    ],
    ['./cave/beast_bonds.css', '.beast-bonds-details > summary'],
    ['./cave/beast_bonds_advisor.css', '.wd-bba-panel button'],
    ['./doufa/mastery_trials.css', '.df-mastery-btn'],
    ['./doufa/rift_history.css', '.df-history-toggle'],
    ['../sect/sect_theme.css', '.sc-theme-panel .sc-theme-action'],
    ['../sect/spirit_spring.css', '.sc-spirit-spring-draw'],
    [
      '../sect/alliance_banquet.css',
      '.sc-banquet-action',
      '.sc-banquet-head button',
    ],
    ['./dao_card.css', '.wd-dao-card-close', '.wd-dao-card-copy'],
    [
      './weekly_digest.css',
      '.wd-weekly-digest-close',
      '.wd-weekly-digest-copy',
    ],
  ]) {
    const base = breakpointStyles(file);
    for (const selector of selectors) {
      expect(base[selector]['min-height']).toMatch(/^(4[0-9]|[5-9]\d)px$/);
    }
  }
  const banquet = breakpointStyles('../sect/alliance_banquet.css');
  expect(banquet['.sc-banquet strong']?.['min-height']).toBeUndefined();
  const digest = breakpointStyles('./weekly_digest.css');
  expect(digest['.wd-weekly-digest-kicker']['padding-inline']).toBe(
    digest['.wd-weekly-digest-close'].width,
  );
});

test('衣橱和幻形顾问按钮至少 44px，处理中和余额不足时文字对比度至少 4.5', () => {
  const wardrobe = breakpointStyles('./journey/transmog_codex.css');
  const advisor = breakpointStyles('./journey/transmog_advisor.css');
  const gallery = wardrobe['.wd-tm-gallery button'];
  const apply = wardrobe['.wd-tm .wd-tm-apply:disabled'];
  for (const button of [
    gallery,
    wardrobe['.wd-tm .wd-tm-toggle'],
    wardrobe['.wd-tm .wd-tm-apply'],
    advisor['.jn-transmog-advisor button'],
  ]) {
    expect(button['min-height']).toBe('44px');
  }
  const luminance = (hex) => {
    expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)
      .map((pair) => {
        const value = parseInt(pair, 16) / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const pressed = wardrobe[".wd-tm-gallery button[aria-pressed='true']"];
  for (const [fg, bg] of [
    [apply.color, apply.background],
    ...[gallery, pressed].flatMap(({ background }) => [
      [wardrobe['.wd-tm'].color, background],
      [wardrobe['.wd-tm-gallery small'].color, background],
    ]),
  ]) {
    const [low, high] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
    expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});

test('R34-GL 幻化图鉴顾问窄屏单列、触控与焦点可见，双主题对比度达标', () => {
  const file = './journey/transmog_codex_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.jn-transmog-codex-advisor';
  expect(styles[root]['overflow-wrap']).toBe('anywhere');
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.jn-tca-summary']['flex-wrap']).toBe('wrap');
  expect(styles['.jn-tca-report dl']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  const wide = breakpointStyles(file, 'container', '(min-width: 480px)');
  expect(wide['.jn-tca-report dl']['grid-template-columns']).toBe(
    'repeat(2, minmax(0, 1fr))',
  );
  expectPaperContrast((prefix) => [styles[prefix + root]['--tca-accent']]);
});

test('Dock 和弹窗避开手势区，横屏短视口仍能滚动到最后一个操作', () => {
  const base = breakpointStyles('./wendao.css');
  const bottom = 'env(safe-area-inset-bottom, 0px)';
  expect(base['.wd-phone-backdrop'].padding).toContain(
    'env(safe-area-inset-left, 0px)',
  );
  expect(base['.wd-phone-backdrop'].padding).toContain(
    'env(safe-area-inset-right, 0px)',
  );
  expect(base['.wd-bottom-dock']['grid-template-columns']).toBe(
    'repeat(5, minmax(0, 1fr))',
  );
  for (const selector of [
    '.wd-bottom-dock',
    '.wd-sheet-footer',
    '.wd-confirm-backdrop',
  ]) {
    expect(base[selector].padding).toContain(bottom);
  }
  expect(base['.wd-sheet-body:last-child']['padding-bottom']).toContain(bottom);
  expect(base['.wd-sheet-body']).toMatchObject({
    'min-height': '0',
    'overflow-y': 'auto',
  });
  expect(base['.wd-confirm-card']).toMatchObject({
    'max-height': '100%',
    overflow: 'auto',
  });
  for (const [file, selector, width] of [
    ['./dao_card.css', '.wd-dao-card-layer', 430],
    ['./weekly_digest.css', '.wd-weekly-digest-layer', 480],
  ]) {
    expect(breakpointStyles(file)[selector].padding).toContain(bottom);
    expect(
      breakpointStyles(file, 'media', `(max-width: ${width}px)`)[selector]
        .padding,
    ).toContain(bottom);
  }
  const landscape = breakpointStyles(
    './wendao.css',
    'media',
    '(orientation: landscape) and (max-height: 480px)',
  );
  expect(landscape['.wd-dock-tab']['min-height']).toBe('44px');
  expect(landscape['.wd-sheet-panel.is-full']['max-height']).toBe('100%');
  expect(landscape['.wd-phone .wd-newbie-track']['overflow-y']).toBe('auto');
});

test('窄屏卦签为旋转印章留出边距，顾问标题和长译文可收缩换行', () => {
  const card = breakpointStyles('./world/divination.css');
  expect(card['.wd-divination-heading']['flex-wrap']).toBe('wrap');
  expect(card['.wd-divination-seal']['margin-inline']).toBe('2px');
  expect(card['.wd-divination-content']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  const panel = breakpointStyles('./world/divination_advisor.css');
  expect(panel['.wd-divination-advisor button strong']['min-width']).toBe('0');
  expect(panel['.wd-divination-advisor button']).toMatchObject({
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(panel['.wd-da-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
});

test('长列表隔离布局，离屏逐行跳过并记住实际高度', () => {
  const shell = breakpointStyles('./wendao.css');
  const sect = breakpointStyles('../sect/sect.css');
  const history = breakpointStyles('./doufa/rift_history.css');
  for (const [styles, list, row] of [
    [shell, '.wd-rank-list', '.wd-rank-row'],
    [shell, '.wd-codex-list', '.wd-codex-card'],
    [history, '.df-history-runs', '.df-history-runs > li'],
    [sect, '.sc-disciple-list', '.sc-disciple-list > .sc-disciple'],
    [sect, '.sc-outposts', '.sc-outpost'],
  ]) {
    expect(styles[list].contain).toBe('layout style');
    expect(styles[row]['content-visibility']).toBe('auto');
    expect(styles[row]['contain-intrinsic-size']).toMatch(
      /^none auto [1-9]\d*px$/,
    );
  }
});

test('晨钟按钮至少 44px，明暗两色的禁用文字及音阶符号对比度至少 4.5:1', () => {
  const css = breakpointStyles('../sect/bell_chime.css');
  for (const selector of [
    '.sc-bell-chime button',
    '.sc-bell-chime .sc-bell-chime-toggle',
    '.sc-bell-chime .sc-bell-chime-strike',
    '.sc-bell-chime-controls button',
    '.sc-bell-chime-session > button',
  ]) {
    expect(css[selector]['min-height'], selector).toMatch(/^\d+px$/);
    expect(
      parseInt(css[selector]['min-height'], 10),
      selector,
    ).toBeGreaterThanOrEqual(44);
  }
  expect(css['.sc-bell-chime button:disabled'].opacity).toBe('1');
  const palettes = Object.values(css).filter((style) => style['--chime-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    const luminance = (variable) => {
      const hex = palette[variable.slice(4, -1)];
      expect(hex).toMatch(/^#[\da-f]{6}$/i);
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map((pair) => {
          const c = parseInt(pair, 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const background = css['.sc-bell-chime button'].background;
    expect(css['.sc-bell-chime-strike text'].fill).toBe(background);
    for (const color of [
      css['.sc-bell-chime button:disabled:not([data-note])'].color,
      ...[0, 1, 2].map((n) => css[`.sc-bell-chime [data-note='${n}']`].color),
    ]) {
      const a = luminance(color);
      const b = luminance(background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      expect(ratio, color).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('演武试炼与顾问的触控区域至少 44px，禁用时保留纸墨对比度', () => {
  const trials = breakpointStyles('./doufa/mastery_trials.css');
  const advisor = breakpointStyles('./doufa/mastery_advisor.css');
  for (const button of [
    trials['.df-mastery-btn'],
    trials['.df-mastery-toggle'],
    advisor['.wd-mastery-advisor button'],
  ]) {
    for (const dim of ['min-width', 'min-height']) {
      expect(button[dim]).toMatch(/^\d+px$/);
      expect(parseInt(button[dim], 10)).toBeGreaterThanOrEqual(44);
    }
  }
  expect(trials['.df-mastery-btn:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
});

test('剑意辨势窄屏可换行，触控至少 44px，明暗主题所有文字对比度达标', () => {
  const css = breakpointStyles('./doufa/sword_stance.css');
  expect(css['.df-sword']).toMatchObject({
    'overflow-wrap': 'anywhere',
    'min-width': '0',
    container: 'sword / inline-size',
  });
  expect(css['.df-sword button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.df-sword button:focus-visible'].outline).toContain('solid');
  expect(css['.df-sword button:disabled'].opacity).toBe('1');
  // 提交按钮启用时文字立即换成纸色，背景若渐变，首帧二者同色。
  expect(css['.df-sword button'].transition ?? '').not.toMatch(
    /(?:all|background|color)/,
  );
  expect(css['.df-sword-choices']['grid-template-columns']).toBe(
    'repeat(6, minmax(0, 1fr))',
  );
  expect(css['.df-sword-choices button']['grid-column']).toBe('span 2');
  expect(css['.df-sword-rounds button']['grid-template-columns']).toBe(
    '1.5rem minmax(0, 1fr) minmax(0, 1.3fr)',
  );
  const palettes = Object.values(css).filter((style) => style['--sword-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    const luminance = (name) => {
      const hex = palette['--sword-' + name];
      expect(hex).toMatch(/^#[\da-f]{6}$/i);
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map((pair) => {
          const c = parseInt(pair, 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const background of ['paper', 'wash']) {
      for (const color of ['ink', 'jade', 'red', 'muted']) {
        const a = luminance(color);
        const b = luminance(background);
        expect(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          color,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('灵符顾问允许窄屏标题、品阶与长译文换行并保留 44px 触控区域', () => {
  const panel = breakpointStyles('./world/talisman_codex_advisor.css');
  expect(panel['.wd-talisman-advisor']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(panel['.wd-talisman-advisor button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(panel['.wd-talisman-advisor button strong']['min-width']).toBe('0');
  expect(panel['.wd-tca-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(panel['.wd-tca-ranks']['flex-wrap']).toBe('wrap');
});

test('图鉴选中项用正文墨色保持深色渐变背景上的可读性', () => {
  const panel = breakpointStyles('./world/talisman_codex.css');
  expect(panel[".wd-tc-tabs button[aria-pressed='true']"]).toMatchObject({
    color: 'var(--wd-ink)',
    'border-color': 'var(--wd-tc-accent)',
  });
});

test('R34-GI 八脉图鉴顾问在窄屏换行，明暗主题保持对比度和键盘焦点', () => {
  const styles = breakpointStyles('./cave/meridian_codex_advisor.css');
  const root = '.wd-mca-panel';
  expect(styles[root]).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  for (const selector of ['.wd-mca-plans', '.wd-mca-nodes']) {
    expect(styles[selector]['grid-template-columns']).toContain('min(100%,');
  }
  expect(styles['.wd-mca-gaps']['flex-wrap']).toBe('wrap');
  expectPaperContrast((prefix) => [styles[prefix + root]['--mca-accent']]);
});

test('R32-EV 共鸣顾问窄屏自适应，明暗主题均保留焦点和禁用对比度', () => {
  const styles = breakpointStyles('./cave/meridian_resonance_advisor.css');
  expect(styles['.wd-mra-panel']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    contain: 'layout style',
  });
  expect(styles['.wd-mra-panel button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles['.wd-mra-panel button:focus-visible'].outline).toContain(
    'solid',
  );
  expect(styles['.wd-mra-panel button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  for (const selector of ['.wd-mra-plans', '.wd-mra-nodes']) {
    expect(styles[selector]['grid-template-columns']).toContain('min(100%,');
  }
  expect(styles['.wd-mra-steps']['flex-wrap']).toBe('wrap');
  const chart = breakpointStyles('./cave/meridian_resonance.css');
  expect(chart['.mrc-level-bg'].fill).toContain('var(--wd-paper,');
  expect(chart['.mrc-node-level'].fill).toContain('var(--wd-ink-2,');
  for (const selector of [
    '.mrc-subtitle',
    '.mrc-muted',
    '.mrc-card-desc',
    '.mrc-progress',
    '.mrc-state',
    '.mrc-required-node',
  ]) {
    expect(chart[selector].color, selector).toContain('var(--wd-ink-2,');
  }
  expect(chart['.mrc-chip'].color).toBe('var(--mrc-jade)');
  expect(chart['.mrc-master'].color).toBe('var(--mrc-red)');
  expect(chart['.mrc-card-bonus'].color).toBe('var(--mrc-gold)');
  const theme = breakpointStyles('./wendao.css');
  const luminance = (hex) => {
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)
      .map((pair) => {
        const n = parseInt(pair, 16) / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  for (const prefix of ['', 'html.dark ', "body[theme-mode='dark'] "]) {
    const palette = theme[prefix + '.wd-page'];
    const accent = styles[prefix + '.wd-mra-panel']['--mra-accent'];
    const colors = chart[prefix + '.mrc-panel'];
    for (const ink of [
      palette['--wd-ink'],
      palette['--wd-ink-2'],
      accent,
      colors['--mrc-gold'],
      colors['--mrc-jade'],
      colors['--mrc-red'],
    ]) {
      for (const paper of [palette['--wd-paper'], palette['--wd-paper-2']]) {
        const a = luminance(ink);
        const b = luminance(paper);
        expect(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('灵兽巡游顾问在窄屏可换行，触控区域和布局隔离符合要求', () => {
  const panel = breakpointStyles('./cave/beast_patrol_advisor.css');
  expect(panel['.wd-bpa-panel']).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(panel['.wd-bpa-panel button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  const mobile = breakpointStyles(
    './cave/beast_patrol_advisor.css',
    'media',
    '(max-width: 520px)',
  );
  for (const selector of [
    '.wd-bpa-summary',
    '.wd-bpa-line',
    '.wd-bpa-recommendation',
  ]) {
    expect(mobile[selector]).toMatchObject({
      'flex-direction': 'column',
      'flex-wrap': 'nowrap',
    });
  }
  expect(mobile['.wd-bpa-recommendation p']['flex-basis']).toBe('auto');
  const form = breakpointStyles('./cave/beast_patrol.css');
  for (const selector of [
    '.beast-patrol-button',
    '.beast-patrol-field select',
  ]) {
    expect(form[selector]).toMatchObject({
      'min-height': '44px',
      'min-width': '44px',
    });
    expect(form[selector + ':disabled'].opacity).toBe('1');
  }
  expect(panel['.wd-bpa-toggle strong']['min-width']).toBe('0');
  expect(panel['.wd-bpa-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
});

test('R32-EX 渡劫顾问的资源缺口可换行，双主题正文、禁用和强调色均可读', () => {
  const styles = breakpointStyles('./journey/tribulation_advisor.css');
  const root = '.wd-tribulation-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-trib-grid']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--trib-accent'], colors['--trib-risk']];
  });
});

test('R33-EZ 套装顾问在窄屏换行，双主题保留键盘焦点和禁用态墨色', () => {
  const styles = breakpointStyles('./cave/gear_set_advisor.css');
  expect(styles['.wd-gsa-panel']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    contain: 'layout style',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  for (const theme of ["body[theme-mode='dark']", 'html.dark']) {
    expect(styles[theme + ' .wd-gsa-panel']['--gsa-accent']).not.toBe(
      styles['.wd-gsa-panel']['--gsa-accent'],
    );
  }
  expect(styles['.wd-gsa-panel button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles['.wd-gsa-panel button:focus-visible'].outline).toContain(
    'solid',
  );
  expect(styles['.wd-gsa-panel button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expectPaperContrast((prefix) => [
    styles[prefix + '.wd-gsa-panel']['--gsa-accent'],
  ]);
  for (const selector of ['.wd-gsa-sets', '.wd-gsa-sets dl']) {
    expect(styles[selector]['grid-template-columns']).toContain('min(100%,');
  }
});

test('R34-GG 道牒顾问窄屏可换行，保留键盘焦点与 4.5:1 文字对比度', () => {
  const modal = breakpointStyles('./dao_card.css');
  for (const control of ['.wd-dao-card-close', '.wd-dao-card-copy']) {
    expect(modal[control]['min-height']).toBe('44px');
    expect(modal[control + ':focus-visible'].outline).toContain('solid');
  }
  // Darkest base stop under the full gold overlay, before the lighter tiles.
  const paper = rgbChannels('#e7d3a5');
  for (const label of [
    '.wd-dao-card-affiliation',
    '.wd-dao-card-grid small',
    '.wd-dao-card-grid span',
  ]) {
    expectTextContrast(rgbChannels(modal[label].color), paper);
  }
  const css = breakpointStyles('./dao_card_advisor.css');
  const root = '.wd-dao-card-advisor';
  expect(css[root]).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    background: 'transparent',
  });
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  expect(css['.wd-dca-dimensions']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(css['.wd-dca-dimensions > div']['flex-wrap']).toBe('wrap');
  for (const selector of [
    root,
    root + ' button',
    '.wd-dca-summary',
    '.wd-dca-dimensions dd',
  ]) {
    expectTextContrast(
      rgbChannels(css[selector].color),
      rgbChannels(css[root].background),
    );
  }
});

test('道号顾问的佩戴信息、解锁差额与长译文可换行，触控区域至少 44px', () => {
  const panel = breakpointStyles('./dao_title_advisor.css');
  expect(panel['.wd-dao-title-advisor']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(panel['.wd-dao-title-advisor button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(panel['.wd-dao-title-advisor button strong']['min-width']).toBe('0');
  expect(panel['.wd-dta-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(panel['.wd-dta-counts']['grid-template-columns']).toBe(
    'repeat(2, minmax(0, 1fr))',
  );
  for (const row of ['.wd-dta-worn', '.wd-dta-goal'])
    expect(panel[row]['flex-wrap']).toBe('wrap');
  const stele = breakpointStyles('./dao_titles.css');
  expect(stele['.wd-titles summary']['min-height']).toBe('44px');
  expect(stele['.wd-title-tile button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
  });
  expect(stele['.wd-title-tile button:disabled'].opacity).toBe('1');
});

test('R33-FD 宗门收支的长数字和七语标签可换行，两种主题的盈余和缺口都清晰可读', () => {
  const styles = breakpointStyles('../sect/sect_economy_advisor.css');
  const root = '.sc-economy-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  for (const group of ['.sc-sea-totals', '.sc-sea-columns']) {
    expect(styles[group]['grid-template-columns']).toContain('min(100%,');
  }
  expect(styles['.sc-sea-columns dl > div']['flex-wrap']).toBe('wrap');
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--sea-jade'], colors['--sea-red']];
  });
});

test('R33-FI 层情顾问可换行，触控区保留焦点，双主题文字对比度至少 4.5', () => {
  const styles = breakpointStyles('./journey/tower_intel_advisor.css');
  const root = '.wd-tower-intel-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-tia-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-tia-report p']['min-width']).toBe('0');
  expect(styles['.wd-tia-plan'].background).toBe('var(--wd-paper-2)');
  expect(styles['.wd-tia-gap'].color).toBe('var(--wd-ink-2)');
  expectPaperContrast(() => []);
});

test('R33-FJ 战史复盘窄屏可换行，保留触控尺寸、键盘焦点和双主题 4.5:1 对比度', () => {
  const styles = breakpointStyles('./doufa/rift_history_advisor.css');
  const root = '.wd-rift-history-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    background: 'var(--wd-paper-2)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' dl']['grid-template-columns']).toContain('min(100%,');
  expect(styles[root + ' dl > div']['min-width']).toBe('0');
  const narrow = breakpointStyles(
    './doufa/rift_history_advisor.css',
    'container',
    '(max-width: 355px)',
  );
  expect(narrow[root + ' dl']['grid-template-columns']).toBe('minmax(0, 1fr)');
  expectPaperContrast((prefix) => [styles[prefix + root]['--rift-accent']]);
});

test('R34-GK 图鉴顾问窄屏单列，保留触控尺寸、键盘焦点、减弱动效与 4.5:1 对比度', () => {
  const file = './doufa/rift_codex_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.wd-rift-codex-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' dl']['grid-template-columns']).toBe('minmax(0, 1fr)');
  expect(styles[root + ' dl > div']['min-width']).toBe('0');
  for (const [width, columns] of [
    [440, 2],
    [860, 4],
  ]) {
    const wide = breakpointStyles(file, 'container', `(min-width: ${width}px)`);
    expect(wide[root + ' dl']['grid-template-columns']).toBe(
      `repeat(${columns}, minmax(0, 1fr))`,
    );
  }
  const reduced = breakpointStyles(
    file,
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  expect(reduced[root + ' button svg'].transition).toBe('none');
  for (const { color, background } of Object.values(styles)) {
    if (color) expect(['var(--wd-ink)', 'var(--wd-ink-2)']).toContain(color);
    if (background)
      expect(['var(--wd-paper)', 'var(--wd-paper-2)']).toContain(background);
  }
  expectPaperContrast(() => []);
});

test('R34-GN 灵植图鉴顾问窄屏单列换行，触控、焦点和双主题对比度达标', () => {
  const styles = breakpointStyles('../sect/garden_almanac_advisor.css');
  const root = '.sc-garden-almanac-advisor';
  const report = '.sc-garden-almanac-report';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[report + ' dl']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles[report + ' li']['flex-wrap']).toBe('wrap');
  expect(styles[report + ' strong'].color).toBe('var(--garden-accent)');
  expectPaperContrast((prefix) => [styles[prefix + root]['--garden-accent']]);
});

test('R33-FL 榜单顾问的标题和差距可换行，触控、焦点及双主题文字均可读', () => {
  const styles = breakpointStyles('./rankings_advisor.css');
  const root = '.wd-rankings-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    'white-space': 'normal',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    color: 'var(--rankings-accent)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-rankings-report dl']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(styles['.wd-rankings-report dl > div']).toMatchObject({
    'min-width': '0',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-rankings-report p:last-child'].color).toBe(
    'var(--wd-ink-2)',
  );
  expectPaperContrast((prefix) => [styles[prefix + root]['--rankings-accent']]);
});

test('R33-FA 丹方顾问窄屏可换行，双主题强调色与触控区域保持可读', () => {
  const styles = breakpointStyles('./cave/alchemy_codex_advisor.css');
  const root = '.wd-aca-panel';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-aca-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-aca-order']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast((prefix) => [styles[prefix + root]['--aca-accent']]);
});

test('R32-EX 渡劫顾问的资源缺口可换行，双主题正文、禁用和强调色均可读', () => {
  const styles = breakpointStyles('./journey/tribulation_advisor.css');
  const root = '.wd-tribulation-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-trib-grid']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--trib-accent'], colors['--trib-risk']];
  });
});

test('R32-EX 渡劫顾问的资源缺口可换行，双主题正文、禁用和强调色均可读', () => {
  const styles = breakpointStyles('./journey/tribulation_advisor.css');
  const root = '.wd-tribulation-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-trib-grid']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--trib-accent'], colors['--trib-risk']];
  });
});

function expectPaperContrast(highlights, themedPaper = () => []) {
  const theme = breakpointStyles('./wendao.css');
  const luminance = (hex) => {
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)
      .map((pair) => {
        const n = parseInt(pair, 16) / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  for (const prefix of ['', 'html.dark ', "body[theme-mode='dark'] "]) {
    const palette = theme[prefix + '.wd-page'];
    for (const ink of [
      palette['--wd-ink'],
      palette['--wd-ink-2'],
      ...highlights(prefix),
    ]) {
      for (const paper of [
        palette['--wd-paper'],
        palette['--wd-paper-2'],
        ...themedPaper(prefix),
      ]) {
        const a = luminance(ink);
        const b = luminance(paper);
        expect(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
}

test('四宫道阵在窄屏保持四列和触控尺寸，明暗主题含冲突反馈对比度达标', () => {
  const css = breakpointStyles('./journey/four_palace.css');
  expect(css['.jn-palace']).toMatchObject({
    'overflow-wrap': 'anywhere',
    'min-width': '0',
    container: 'palace / inline-size',
  });
  expect(css['.jn-palace button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.jn-palace button:focus-visible'].outline).toContain('solid');
  expect(css['.jn-palace button:disabled'].opacity).toBe('1');
  // 提交按钮反色时，单独渐变背景会使第一帧文字与背景同色。
  expect(css['.jn-palace button'].transition ?? '').not.toMatch(
    /\b(?:all|background(?:-color)?|color)\b/,
  );
  for (const part of ['grid', 'choices']) {
    expect(css['.jn-palace-' + part]['grid-template-columns']).toBe(
      'repeat(4, minmax(0, 1fr))',
    );
  }
  expect(css[".jn-palace-grid button[aria-invalid='true']"].color).toBe(
    'var(--palace-red)',
  );
  expectPuzzleContrast(css, 'palace');
});

function expectPuzzleContrast(css, name) {
  const prefix = '--' + name + '-';
  const palettes = Object.values(css).filter(
    (style) => style[prefix + 'paper'],
  );
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    const luminance = (name) => {
      const hex = palette[prefix + name];
      expect(hex).toMatch(/^#[\da-f]{6}$/i);
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map((pair) => {
          const c = parseInt(pair, 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const background of ['paper', 'wash']) {
      for (const color of ['ink', 'jade', 'red', 'muted']) {
        const a = luminance(color);
        const b = luminance(background);
        expect(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          color,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
}

test('R33-FH 法宝对比顾问允许长标题和差值换行，触控与键盘焦点可见', () => {
  const styles = breakpointStyles('./journey/artifact_compare_advisor.css');
  const panel = '.jn-artifact-compare-advisor';
  expect(styles[panel]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[panel + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(styles[panel + ' button strong']['min-width']).toBe('0');
  expect(styles[panel + ' button:focus-visible'].outline).toContain(
    'currentColor',
  );
  expect(styles['.jn-aca-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.jn-aca-deltas']['grid-template-columns']).toContain(
    'min(100%, 12rem)',
  );
  expect(styles['.jn-aca-deltas dd']['flex-wrap']).toBe('wrap');
});

test('R33-FM 道途顾问在 320px 窄屏换行，双主题沿用高对比正文和 44px 控件', () => {
  const styles = breakpointStyles('./road_advisor.css');
  const root = '.rd-road-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain(
    'solid var(--wd-ink-2)',
  );
  const reduced = breakpointStyles(
    './road_advisor.css',
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  for (const [selector, style] of Object.entries(styles)) {
    if (style.transition) expect(reduced[selector]?.transition).toBe('none');
  }
  expect(styles['.rd-order ol']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast(() => []);
});

test('R33-FR 伤害顾问窄屏换行，双主题文字和焦点对比度至少 4.5', () => {
  const recap = breakpointStyles('./doufa/doufa.css');
  expect(recap['.df-dmg-recap']['overflow-wrap']).toBe('anywhere');
  expect(recap['.df-dmg-recap-head small'].color).toBe('var(--wd-ink-2)');
  expect(recap['.df-dmg-kpi small'].color).toBe('var(--wd-ink-2)');
  const css = breakpointStyles('./doufa/damage_breakdown_advisor.css');
  const root = '.wd-damage-advisor';
  expect(
    css['.df-dmg-breakdown:not(.is-compact) .df-dmg-legend-item small'].color,
  ).toBe('var(--wd-ink-2)');
  expect(css[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(css[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + ' button strong']['min-width']).toBe('0');
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  expect(css['.wd-damage-overkill'].color).toBe('var(--wd-ink-2)');
  expect(css['.wd-damage-lead'].color).toBe('var(--damage-accent)');
  expectPaperContrast((prefix) => [css[prefix + root]['--damage-accent']]);
});

test('R33-FT 新手进阶触控区至少 44px，里程碑可换行且双主题对比度达标', () => {
  const strip = breakpointStyles('./newbie_track.css');
  const styles = breakpointStyles('./newbie_track_advisor.css');
  const root = '.wd-newbie-track-advisor';
  expect(strip['.wd-newbie-track']['overflow-y']).toBe('auto');
  for (const button of [
    strip['.wd-newbie-go'],
    strip['.wd-newbie-collapse'],
    strip['.wd-newbie-track .wd-context-strip button'],
    styles[root + ' button'],
  ]) {
    expect(button).toMatchObject({ 'min-width': '44px', 'min-height': '44px' });
  }
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button span']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  for (const selector of [
    '.wd-newbie-go',
    '.wd-newbie-collapse',
    '.wd-newbie-track .wd-context-strip button',
  ]) {
    expect(strip[selector + ':focus-visible'].outline).toContain('solid');
  }
  expect(strip['.wd-newbie-track .wd-context-toggle'].color).toBe(
    'var(--wd-ink-2)',
  );
  expect(strip['.wd-newbie-dots > span']['box-shadow']).toContain(
    'var(--wd-ink-2)',
  );
  expect(strip[".wd-newbie-dots > [data-done='true']"].background).toBe(
    'var(--nta-accent)',
  );
  expect(strip[".wd-newbie-dots > [aria-current='step']"].background).toBe(
    'var(--nta-blocked)',
  );
  expect(styles[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--wd-ink-2)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-nta-counts']['grid-template-columns']).toContain(
    'minmax(0, 1fr)',
  );
  expectPaperContrast((prefix) => {
    const palette = styles[prefix + root];
    const dots = styles[prefix + '.wd-newbie-track'];
    return [
      palette['--nta-accent'],
      palette['--nta-blocked'],
      dots['--nta-accent'],
      dots['--nta-blocked'],
    ];
  });
});

test('R33-FY 日程效率顾问可换行，战报按钮和双主题文字满足触控与对比度要求', () => {
  const styles = breakpointStyles('./agenda_report_advisor.css');
  const root = '.wd-agenda-report-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  for (const button of [root + ' button', '.wd-back .wd-back-close']) {
    expect(styles[button]).toMatchObject({
      'min-width': '44px',
      'min-height': '44px',
      'white-space': 'normal',
      'overflow-wrap': 'anywhere',
    });
  }
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(
    styles[".wd-sheet-panel[data-sheet-id='return-report'] .wd-sheet-close"],
  ).toMatchObject({ 'min-width': '44px', 'min-height': '44px' });
  expect(styles['.wd-ara-item']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-ara-item dl > div']['flex-wrap']).toBe('wrap');
  expect(styles['.wd-ara-heading']['flex-wrap']).toBe('wrap');
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--ara-accent'], colors['--ara-pending']];
  });
});

function rgbChannels(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map((pair) => parseInt(pair, 16));
}

function expectTextContrast(foreground, background) {
  const [low, high] = [foreground, background]
    .map((rgb) => {
      const [r, g, b] = rgb.map((channel) => {
        const n = channel / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    })
    .sort((a, b) => a - b);
  expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
}

test('R33-FU 周报建议支持窄屏换行、44px 控件与双主题 4.5:1 对比度', () => {
  const styles = breakpointStyles('./weekly_digest_advisor.css');
  const root = '.wd-weekly-digest-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    background: 'var(--wd-paper-2)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-digest-review .wd-digest-note'].color).toBe(
    'var(--wd-ink-2)',
  );
  expect(
    breakpointStyles('./weekly_digest.css')['.wd-weekly-digest-close'],
  ).toMatchObject({
    width: '44px',
    'min-height': '44px',
  });
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--digest-accent'], colors['--digest-gap']];
  });
});

test('R33-FV 手札顾问可在窄屏换行，章号、目标和按钮在两种纸色上均清晰', () => {
  const modal = breakpointStyles('./journey_memoir.css');
  for (const end of ['::before', '::after']) {
    expect(modal['.wd-memoir-scroll' + end]['inset-inline']).toBe('0');
  }
  for (const control of [
    '.wd-memoir-scroll .wd-sheet-close',
    '.wd-memoir-status button',
    '.wd-memoir-footer button',
  ]) {
    expect(modal[control]['min-height']).toBe('44px');
    expect(modal[control]['min-width']).toBe('44px');
  }
  const styles = breakpointStyles('./journey_memoir_advisor.css');
  const root = '.wd-memoir-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    background: 'var(--wd-paper)',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    color: 'var(--memoir-jade)',
    background: 'var(--wd-paper-2)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-memoir-missing']['flex-wrap']).toBe('wrap');
  expect(styles['.wd-memoir-stamps']['grid-template-columns']).toBe(
    'repeat(10, minmax(0, 1fr))',
  );
  expectPaperContrast((prefix) => [styles[prefix + root]['--memoir-jade']]);
});

test('R33-FV 章节达成标记滚至卷轴金色渐变处仍有 4.5 的对比度', () => {
  const theme = breakpointStyles('./wendao.css');
  const modal = breakpointStyles('./journey_memoir.css');
  expect(modal['.is-done > .wd-memoir-mark'].color).toBe('var(--wd-red)');
  expect(modal['.wd-memoir-footer button:focus-visible']['outline-color']).toBe(
    'var(--wd-on-red)',
  );
  for (const prefix of ['', 'html.dark ', "body[theme-mode='dark'] "]) {
    const palette = theme[prefix + '.wd-page'];
    const red = modal[prefix + '.wd-memoir-scroll']['--wd-red'];
    // Bound the gradient by compositing its peak opacity over the paper edge.
    const gold = palette['--wd-gold-soft'].match(/[\d.]+/g).map(Number);
    const alpha = gold[3];
    const edge = rgbChannels(palette['--wd-paper-3']).map((c, i) =>
      Math.round(c * (1 - alpha) + gold[i] * alpha),
    );
    expectTextContrast(rgbChannels(red), edge);
  }
});

test('R33-FX 深渊顾问在窄屏单列换行并保留 44px 触控区域', () => {
  const file = './doufa/abyss_advisor.css';
  const panel = breakpointStyles(file);
  expect(panel['.wd-abyss-advisor']).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
  });
  expect(panel['.wd-abyss-advisor button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(panel['.wd-aaa-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(panel['.wd-abyss-advisor button:focus-visible'].outline).toContain(
    'solid',
  );
  const mobile = breakpointStyles(file, 'media', '(max-width: 520px)');
  expect(mobile['.wd-aaa-summary']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  for (const selector of ['.wd-aaa-enemies li', '.wd-aaa-affixes li']) {
    expect(mobile[selector]['flex-direction']).toBe('column');
  }
});

test('R34-GM 法器评分顾问在窄屏换行，支持键盘焦点和双主题', () => {
  const css = breakpointStyles('./journey/gear_rating_advisor.css');
  const root = '.jn-gear-rating-advisor';
  expect(css[root]).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(css[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
  });
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  expect(css['.jn-gra-report dl']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(css['.jn-gra-report dl > div']['flex-wrap']).toBe('wrap');
  expectPaperContrast((prefix) => [css[prefix + root]['--gra-accent']]);
});

test('R34-GH 万灵羁绊顾问适应窄屏和长译文，双主题下正文和加成均可读', () => {
  const css = breakpointStyles('./cave/beast_bonds_advisor.css');
  const root = '.wd-bba-panel';
  expect(css[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(css[root + ' button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + ' button strong']['min-width']).toBe('0');
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  expect(css['.wd-bba-columns']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(css['.wd-bba-goal']['flex-wrap']).toBe('wrap');
  expectPaperContrast((prefix) => [css[prefix + root]['--bba-accent']]);
});

test('R33-FQ 羁绊顾问窄屏单列换行，双主题增益与正文对比度达标', () => {
  const file = './doufa/beast_synergy_advisor.css';
  const css = breakpointStyles(file);
  expect(css['.df-bsa']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    container: 'beast-bonds / inline-size',
  });
  expect(css['.df-bsa-columns']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(css['.df-bsa-label']['flex-wrap']).toBe('wrap');
  expect(css['.df-bsa button']['white-space']).toBe('normal');
  expect(css['.df-bsa button:focus-visible'].outline).toContain('solid');
  const wide = breakpointStyles(
    file,
    'container',
    'beast-bonds (min-width: 520px)',
  );
  expect(wide['.df-bsa-columns']['grid-template-columns']).toBe(
    'repeat(2, minmax(0, 1fr))',
  );
  expectPaperContrast((prefix) => [css[prefix + '.df-bsa']['--bsa-accent']]);
});

test('R33-FS 战败清单在窄屏可折行，双主题归因、序号和操作均可读', () => {
  const styles = breakpointStyles('./journey/defeat_review_advisor.css');
  const root = '.wd-defeat-review-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-defeat-report li']['grid-template-columns']).toContain(
    'minmax(0, 1fr)',
  );
  const journey = breakpointStyles('./journey/journey.css');
  for (const button of [
    styles[root + ' button'],
    journey['.jn-review-back'],
    journey['.jn-review-link'],
    journey['.jn-review-action-row button'],
  ]) {
    expect(button).toMatchObject({
      'min-width': '44px',
      'min-height': '44px',
      'white-space': 'normal',
      'overflow-wrap': 'anywhere',
    });
  }
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--defeat-accent'], colors['--defeat-focus']];
  });
});

test('山门景致和风物顾问在窄屏保留 44px 按钮，搭配和差额可换行', () => {
  const themes = breakpointStyles('../sect/sect_theme.css');
  const advisor = breakpointStyles('../sect/sect_theme_advisor.css');
  for (const button of [
    themes['.sc-theme-panel button'],
    advisor['.sc-theme-advisor button'],
  ]) {
    expect(button).toMatchObject({
      'min-height': '44px',
      'min-width': '44px',
      'white-space': 'normal',
      'overflow-wrap': 'anywhere',
    });
  }
  expect(themes['.sc-theme-panel .sc-theme-action']['min-height']).toBe('44px');
  // The parent stylesheet can load last. Keep the nested guide's type and focus ring.
  expect(themes['.sc-theme-panel button'].font).toBeUndefined();
  expect(themes['.sc-theme-panel button:focus-visible']).toBeUndefined();
  expect(advisor['.sc-theme-advisor button'].font).toContain('15px');
  expect(advisor['.sc-theme-advisor button:focus-visible'].outline).toContain(
    'var(--sta-jade)',
  );
  expect(advisor['.sc-theme-advisor']).toMatchObject({
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
  });
  expect(advisor['.sc-sta-scenes']['grid-template-columns']).toContain(
    'minmax(min(100%,',
  );
  expect(advisor['.sc-sta-gaps']['flex-wrap']).toBe('wrap');
});

test('R33-FO 仙盟宝库窄屏换行、触控区、焦点和双主题可读性', () => {
  const styles = breakpointStyles('../sect/alliance_vault_advisor.css');
  const root = '.sc-alliance-vault-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.sc-ava-grid']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(styles['.sc-ava-grid li']['min-width']).toBe('0');
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--ava-jade'], colors['--ava-rust']];
  });
});

test('谱系顾问窄屏允许长师徒名和标题换行，宽屏按容器扩展统计列', () => {
  const file = '../sect/lineage_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.sc-lineage-advisor';
  expect(styles[root]).toMatchObject({
    'container-type': 'inline-size',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles['.sc-la-generation li']['flex-wrap']).toBe('wrap');
  expect(styles['.sc-la-generation li > *']['min-width']).toBe('0');
  expect(styles['.sc-la-metrics']['grid-template-columns']).toBe(
    'repeat(2, minmax(0, 1fr))',
  );
  const wide = breakpointStyles(file, 'container', '(min-width: 420px)');
  expect(wide['.sc-la-metrics']['grid-template-columns']).toBe(
    'repeat(3, minmax(0, 1fr))',
  );
});

test('R33-FW 日常漏项、长标题和时间可折行，双主题正文与风险提示可读', () => {
  const styles = breakpointStyles('../sect/sect_daily_gap_advisor.css');
  const root = '.sc-daily-gap-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.sc-gap-report ul']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--gap-accent'], colors['--gap-risk']];
  });
});

test('R34-GO 宗门周考顾问窄屏单列，保留键盘焦点、减弱动效和双主题 4.5:1 对比度', () => {
  const file = '../sect/sect_weekly_exam_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.sc-exam-advisor';
  expect(styles[root]).toMatchObject({
    'container-type': 'inline-size',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' summary']).toMatchObject({
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' summary:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' li']['flex-wrap']).toBe('wrap');
  expect(styles[root + ' dl']['grid-template-columns']).toBe('minmax(0, 1fr)');
  const reduced = breakpointStyles(
    file,
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  expect(reduced[root + ' summary svg'].transition).toBe('none');
  for (const { color, background } of Object.values(styles)) {
    if (color) expect(['var(--wd-ink)', 'var(--wd-ink-2)']).toContain(color);
    if (background)
      expect(['var(--wd-paper)', 'var(--wd-paper-2)']).toContain(background);
  }
  expectPaperContrast(() => []);
});

test('R33-FZ 契约比较卡允许窄屏换行，双主题的优先级和风险提示均可读', () => {
  const styles = breakpointStyles('./duel/contracts_advisor.css');
  const root = '.wd-contracts-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles[root + ' button:disabled'].opacity).toBe('1');
  expect(styles['.wd-contract-heading']['flex-wrap']).toBe('wrap');
  expect(styles['.wd-contract-card']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--contracts-accent'], colors['--contracts-risk']];
  });
  const list = breakpointStyles('./duel/duel.css');
  for (const button of ['.dl-accept', '.dl-give-up']) {
    expect(list[button]).toMatchObject({
      'min-width': '44px',
      'min-height': '44px',
      'white-space': 'normal',
    });
  }
});

test('图鉴、路引、榜单和功课在窄屏保留 44px 控件并遵循减弱动效设置', () => {
  const css = breakpointStyles('./wendao.css');
  for (const selector of [
    ".wd-phone .wd-codex button[role='tab']",
    ".wd-phone .wd-rank-tabs button[role='tab']",
    '.wd-rank-row .wd-dao-card-player',
    '.wd-rank-tab',
    '.wd-rank-action',
    '.wd-codex-title-chip',
    '.wd-codex-tab',
    '.wd-codex-claim',
    '.wd-codex .wd-path-secondary',
    '.wd-road-claim',
    '.sc-daily-action',
  ]) {
    expect(css[selector]['min-height'], selector).toBe('44px');
  }
  for (const selector of ['.wd-codex', '.wd-road']) {
    expect(css[selector]['overflow-wrap']).toBe('anywhere');
  }
  const reduced = breakpointStyles(
    './wendao.css',
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  for (const selector of [
    '.wd-rank-tab',
    '.wd-rank-row',
    '.wd-codex-title-chip',
    '.wd-codex-progress-fill',
    '.wd-road-progress-fill',
  ]) {
    expect(reduced[selector].transition, selector).toBe('none');
  }
});

test('双主题下图鉴、路引、榜单和功课的奖励、进度与按钮文字对比度至少 4.5', () => {
  const css = breakpointStyles('./wendao.css');
  const sect = breakpointStyles('../sect/sect.css');
  for (const mode of ['', 'html.dark ']) {
    const theme = css[mode + '.wd-page'];
    for (const selector of [
      '.wd-codex-hint',
      '.wd-codex-title-badge',
      '.wd-codex-step-num',
      '.wd-codex-done-label',
      '.wd-codex-lock-label',
      '.wd-road-grand-tag',
      '.wd-road-done-label',
      '.wd-road-lock-label',
      '.wd-road-reward-chip.is-featured',
      '.wd-rank-score small',
      '.wd-rank-empty',
      '.sc-daily-claimed',
      '.sc-daily .sc-muted',
    ]) {
      const ink = (css[selector] ?? sect[selector]).color.slice(4, -1);
      expectTextContrast(
        rgbChannels(theme[ink]),
        rgbChannels(theme['--wd-paper-2']),
      );
    }
    for (const selector of [
      '.wd-codex-claim',
      '.wd-road-claim',
      '.wd-rank-action',
      '.sc-daily-action',
      '.sc-daily-action.is-primary',
      '.wd-codex-claim:disabled',
      '.wd-road-claim:disabled',
      '.wd-rank-action:disabled',
      '.sc-daily-action:disabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(theme[color.slice(4, -1)]),
        rgbChannels(theme[background.slice(4, -1)]),
      );
    }
  }
});

test('R33-FK 总图鉴收集统筹顾问可在窄屏折行，双主题正文对比度至少 4.5', () => {
  const styles = breakpointStyles('./codex_overview_advisor.css');
  const root = '.wd-codex-overview-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    background: 'var(--wd-paper)',
    color: 'var(--wd-ink)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    color: 'inherit',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-coa-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-coa-line']['flex-wrap']).toBe('wrap');
  expect(styles['.wd-coa-groups']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(styles['.wd-coa-groups > div'].background).toBe('var(--wd-paper-2)');
  expect(styles['.wd-coa-goal small'].color).toBe('var(--wd-ink-2)');
  expectPaperContrast(() => []);
});

test('阴阳斜翻在窄屏保留四列、触控尺寸、焦点和长译文换行', () => {
  const file = './cave/yin_yang_flip.css';
  const css = breakpointStyles(file);
  expect(css['.cv-flip']).toMatchObject({
    container: 'flip / inline-size',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.cv-flip button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.cv-flip button:focus-visible'].outline).toContain('solid');
  expect(css['.cv-flip button:disabled'].opacity).toBe('1');
  expect(css['.cv-flip-grid']['grid-template-columns']).toBe(
    'repeat(4, minmax(0, 1fr))',
  );
  expect(css['.cv-flip-grid button']['aspect-ratio']).toBe('1');
  const small = breakpointStyles(file, 'container', 'flip (max-width: 320px)');
  expect(small['.cv-flip-actions .cv-flip-submit']['flex-basis']).toBe('100%');
  expect(small['.cv-flip-grid'].gap).toBe('6px');
  expect(css['.cv-flip-actions']['flex-wrap']).toBe('wrap');
});

test('阴阳斜翻的按钮从首帧起保持对比度，翻格和领奖时不插值反色', () => {
  const css = breakpointStyles('./cave/yin_yang_flip.css');
  expect(css['.cv-flip button'].transition).toBe('none');
  for (const value of [0, 1]) {
    const cell = css[`.cv-flip-grid button[data-yang='${value}']`];
    expectTextContrast(rgbChannels(cell.color), rgbChannels(cell.background));
  }
  for (const palette of [
    css['.cv-flip'],
    css[":is(html.dark, body.dark, body[theme-mode='dark']) .cv-flip"],
  ]) {
    for (const ink of ['--flip-ink', '--flip-soft', '--flip-accent']) {
      expectTextContrast(
        rgbChannels(palette[ink]),
        rgbChannels(palette['--flip-paper']),
      );
    }
    expectTextContrast(
      rgbChannels(palette['--flip-accent']),
      rgbChannels(palette['--flip-tint']),
    );
    expectTextContrast(
      rgbChannels(palette['--flip-soft']),
      rgbChannels(palette['--flip-tint']),
    );
  }
});

test('玉简归序在窄屏保留四个触控区和换行，启用、禁用及提交首帧文字均达标', () => {
  const css = breakpointStyles('./cave/jade_sort.css');
  expect(css['.cv-jade']).toMatchObject({
    'overflow-wrap': 'anywhere',
    'min-width': '0',
    container: 'jade / inline-size',
  });
  expect(css['.cv-jade-slips']['grid-template-columns']).toBe(
    'repeat(5, minmax(0, 1fr))',
  );
  expect(css['.cv-jade-swaps']['grid-template-columns']).toBe(
    'repeat(4, minmax(0, 1fr))',
  );
  expect(css['.cv-jade button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
    color: 'var(--jade-ink)',
    background: 'var(--jade-paper)',
  });
  expect(css['.cv-jade button:focus-visible'].outline).toContain('solid');
  expect(css['.cv-jade button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--jade-muted)',
    background: 'var(--jade-wash)',
  });
  expect(css['.cv-jade .cv-jade-submit:enabled']).toMatchObject({
    color: 'var(--jade-paper)',
    background: 'var(--jade-accent)',
  });
  const palettes = Object.values(css).filter((style) => style['--jade-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of [
      '--jade-ink',
      '--jade-accent',
      '--jade-warning',
      '--jade-muted',
    ]) {
      for (const bg of ['--jade-paper', '--jade-wash']) {
        expectTextContrast(rgbChannels(palette[fg]), rgbChannels(palette[bg]));
      }
    }
    expectTextContrast(
      rgbChannels(palette['--jade-paper']),
      rgbChannels(palette['--jade-accent']),
    );
  }
});

test('R34-GF 今日规划支持窄屏折行、44px 触控和键盘焦点，双主题文字对比度至少 4.5', () => {
  const styles = breakpointStyles('./daily_planner_advisor.css');
  const root = '.wd-daily-planner-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-dpa-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-dpa-summary']['flex-wrap']).toBe('wrap');
  expect(styles['.wd-dpa-row']['flex-wrap']).toBe('wrap');
  expect(
    styles['.wd-planner-modal:has(.wd-dpa-report) .wd-planner-list'],
  ).toMatchObject({
    overflow: 'visible',
    flex: 'none',
  });
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--dpa-accent'], colors['--dpa-risk']];
  });
});

test('R34-GE 图鉴补全顾问窄屏换行、焦点可见，双主题文字对比度至少 4.5', () => {
  const file = './codex_hub_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.wd-codex-hub-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'min-width': '0',
    'overflow-wrap': 'anywhere',
    background: 'var(--wd-paper)',
    color: 'var(--wd-ink)',
  });
  expect(breakpointStyles(file, 'media', '(max-width: 430px)')[root]).toEqual({
    'margin-inline': '12px',
  });
  expect(styles[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    color: 'inherit',
  });
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles[root + ' button:focus-visible'].outline).toContain('solid');
  expect(styles['.wd-cha-report']['grid-template-columns']).toBe(
    'minmax(0, 1fr)',
  );
  expect(styles['.wd-cha-report dl']['grid-template-columns']).toContain(
    'min(100%,',
  );
  expect(styles['.wd-cha-report dl > div']).toMatchObject({
    'flex-wrap': 'wrap',
    background: 'var(--wd-paper-2)',
  });
  expect(styles['.wd-cha-note'].color).toBe('var(--wd-ink-2)');
  expectPaperContrast(() => []);
});

test('玉盘归位三列触控、焦点及双主题启用、禁用和提交文字对比度达标', () => {
  const css = breakpointStyles('./world/qi_slide.css');
  const root = '.cv-qi-slide';
  expect(css[root]).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + '-grid']['grid-template-columns']).toBe(
    'repeat(3, minmax(0, 1fr))',
  );
  expect(css[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
    color: 'var(--qi-ink)',
    background: 'var(--qi-paper)',
  });
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  expect(css[root + ' button:disabled']).toMatchObject({
    opacity: '1',
    color: 'var(--qi-muted)',
    background: 'var(--qi-wash)',
  });
  expect(css[root + ' .cv-qi-slide-submit:enabled']).toMatchObject({
    color: 'var(--qi-paper)',
    background: 'var(--qi-accent)',
  });
  const palettes = Object.values(css).filter((style) => style['--qi-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of [
      '--qi-ink',
      '--qi-accent',
      '--qi-warning',
      '--qi-muted',
    ]) {
      for (const bg of ['--qi-paper', '--qi-wash']) {
        expectTextContrast(rgbChannels(palette[fg]), rgbChannels(palette[bg]));
      }
    }
    expectTextContrast(
      rgbChannels(palette['--qi-paper']),
      rgbChannels(palette['--qi-accent']),
    );
  }
});

test('丹秤窄屏三列可换行，两种主题的盘面和按钮文字对比度均达标', () => {
  const css = breakpointStyles('./cave/pill_balance.css');
  expect(css['.cv-balance']).toMatchObject({
    'overflow-wrap': 'anywhere',
    'min-width': '0',
    container: 'balance / inline-size',
  });
  expect(css['.cv-balance-pills']['grid-template-columns']).toBe(
    'repeat(3, minmax(0, 1fr))',
  );
  expect(css['.cv-balance button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.cv-balance button:focus-visible'].outline).toContain('solid');
  expect(css['.cv-balance button:disabled'].opacity).toBe('1');
  const themes = Object.values(css).filter((style) => style['--pb-paper']);
  expect(themes).toHaveLength(2);
  for (const theme of themes) {
    for (const fg of ['--pb-ink', '--pb-jade', '--pb-rust', '--pb-brass']) {
      for (const bg of ['--pb-paper', '--pb-wash']) {
        expectTextContrast(rgbChannels(theme[fg]), rgbChannels(theme[bg]));
      }
    }
  }
});

test('R34-GJ 流派顾问在窄屏保留隔离布局、触控高度与减弱动效', () => {
  const file = './doufa/build_guide_advisor.css';
  const css = breakpointStyles(file);
  const root = '.wd-build-guide-advisor';
  expect(css[root]).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'min-height': '44px',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + ' button']).toMatchObject({
    'min-width': '44px',
    'min-height': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
  });
  expect(css[root + ' button strong']['min-width']).toBe('0');
  expect(css[root + ' button:focus-visible'].outline).toContain('solid');
  for (const [suffix, width] of [
    ['-columns', 440],
    ['-list', 900],
  ]) {
    const wide = breakpointStyles(file, 'container', `(min-width: ${width}px)`);
    expect(css[root + suffix]['grid-template-columns']).toBe('minmax(0, 1fr)');
    expect(wide[root + suffix]['grid-template-columns']).toBe(
      'repeat(2, minmax(0, 1fr))',
    );
  }
  const reduced = breakpointStyles(
    file,
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  expect(reduced[root + ' button svg'].transition).toBe('none');
  for (const { color, background } of Object.values(css)) {
    if (color) expect(['var(--wd-ink)', 'var(--wd-ink-2)']).toContain(color);
    if (background)
      expect(['var(--wd-paper)', 'var(--wd-paper-2)']).toContain(background);
  }
  expectPaperContrast(() => []);
});

test('灵符数织四列触控、焦点及双主题提交首帧与禁用对比度达标', () => {
  const css = breakpointStyles('../sect/rune_nonogram.css');
  expect(css['.sc-rune-grid']['grid-template-columns']).toContain(
    'repeat(4, minmax(44px, 1fr))',
  );
  expect(css['.sc-rune button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
  });
  expect(css['.sc-rune button:focus-visible'].outline).toContain('solid');
  expect(css['.sc-rune button:disabled'].opacity).toBe('1');
  const palettes = Object.values(css).filter((s) => s['--rune-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of ['ink', 'muted', 'jade', 'seal']) {
      for (const bg of ['paper', 'wash']) {
        expectTextContrast(
          rgbChannels(palette['--rune-' + fg]),
          rgbChannels(palette['--rune-' + bg]),
        );
      }
    }
    for (const selector of [
      '.sc-rune button',
      '.sc-rune button:disabled',
      ".sc-rune button[aria-disabled='true']",
      ".sc-rune .sc-rune-cell[aria-pressed='true']",
      '.sc-rune .sc-rune-submit:enabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(palette[color.slice(4, -1)]),
        rgbChannels(palette[background.slice(4, -1)]),
      );
    }
  }
});

test('R35-GP 镜像顾问在 320px 下单列折行，焦点和双主题文字对比度达标', () => {
  const file = './duel/spar_advisor.css';
  const styles = breakpointStyles(file);
  const root = '.wd-spar-advisor';
  expect(styles[root]).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  for (const control of [' button', ' select']) {
    const selector = root + control;
    expect(styles[selector]).toMatchObject({
      'min-width': '44px',
      'min-height': '44px',
      'box-sizing': 'border-box',
      width: '100%',
      'white-space': 'normal',
      'overflow-wrap': 'anywhere',
    });
    expect(styles[selector + ':focus-visible'].outline).toContain('solid');
  }
  for (const selector of ['.wd-spar-report', '.wd-spar-match']) {
    expect(styles[selector]['grid-template-columns']).toBe('minmax(0, 1fr)');
  }
  expect(styles[root + ' button strong']['min-width']).toBe('0');
  expect(styles['.wd-spar-totals']['flex-wrap']).toBe('wrap');
  const reduced = breakpointStyles(
    file,
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  expect(reduced[root + ' button svg'].transition).toBe('none');
  expectPaperContrast((prefix) => {
    const colors = styles[prefix + root];
    return [colors['--spar-accent'], colors['--spar-risk']];
  });
});

test('灵灯照殿四列触控、明暗主题亮格、冲突及提交首帧的对比度达标', () => {
  const css = breakpointStyles('./world/lantern_hall.css');
  expect(css['.wd-lantern']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.wd-lantern-grid']).toMatchObject({
    'grid-template-columns': 'repeat(4, minmax(44px, 1fr))',
    gap: '5px',
    width: 'min(100%, 308px)',
  });
  expect(css['.wd-lantern button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
  });
  expect(css['.wd-lantern button:focus-visible'].outline).toContain('solid');
  expect(css['.wd-lantern button:disabled'].opacity).toBe('1');
  const palettes = Object.values(css).filter((s) => s['--lh-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of ['ink', 'muted', 'accent', 'warning']) {
      expectTextContrast(
        rgbChannels(palette['--lh-' + fg]),
        rgbChannels(palette['--lh-paper']),
      );
    }
    for (const selector of [
      '.wd-lantern button',
      '.wd-lantern button:disabled',
      ".wd-lantern button[aria-disabled='true']",
      '.wd-lantern-wall',
      ".wd-lantern .wd-lantern-cell[data-lit='true']",
      ".wd-lantern .wd-lantern-cell[aria-pressed='true']",
      ".wd-lantern .wd-lantern-cell[data-conflict='true']",
      ".wd-lantern .wd-lantern-wall[data-conflict='true']",
      '.wd-lantern .wd-lantern-submit:enabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(palette[color.slice(4, -1)]),
        rgbChannels(palette[background.slice(4, -1)]),
      );
    }
  }
});

test('R36-GU 灵畦阴阳 320px 四列触控、明暗主题提示、阴阳、冲突及提交首帧的对比度达标', () => {
  const css = breakpointStyles('../sect/lotus_balance.css');
  expect(css['.sc-lotus']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.sc-lotus-grid']).toMatchObject({
    'grid-template-columns': 'repeat(4, minmax(44px, 1fr))',
    gap: '5px',
    width: 'min(100%, 308px)',
  });
  // 320px 屏幕扣除宿主两侧各 40px 与卡片两条边框。
  const inner = 320 - 80 - 2;
  const padding = css['.sc-lotus-session'].padding.split(' ')[1];
  expect(padding).toBe('3%');
  expect(
    4 * 44 + 3 * parseFloat(css['.sc-lotus-grid'].gap),
  ).toBeLessThanOrEqual(inner * (1 - (2 * parseFloat(padding)) / 100));
  expect(css['.sc-lotus button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
  });
  expect(css['.sc-lotus button:focus-visible'].outline).toContain('solid');
  expect(css['.sc-lotus button:disabled'].opacity).toBe('1');
  const palettes = Object.values(css).filter((s) => s['--lotus-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of ['ink', 'muted', 'accent', 'warning']) {
      expectTextContrast(
        rgbChannels(palette['--lotus-' + fg]),
        rgbChannels(palette['--lotus-paper']),
      );
    }
    for (const selector of [
      '.sc-lotus button',
      '.sc-lotus button:disabled',
      ".sc-lotus button[aria-disabled='true']",
      ".sc-lotus .sc-lotus-cell[data-fixed='true']",
      ".sc-lotus .sc-lotus-cell[data-value='0']",
      ".sc-lotus .sc-lotus-cell[data-value='1']",
      ".sc-lotus .sc-lotus-cell[data-conflict='true']",
      '.sc-lotus .sc-lotus-submit:enabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(palette[color.slice(4, -1)]),
        rgbChannels(palette[background.slice(4, -1)]),
      );
    }
  }
});

test('R36-GW 游艺录 320px 单列、44px 控件、键盘焦点、减弱动效和双主题 4.5:1', () => {
  const file = './daily_games_hub.css';
  const css = breakpointStyles(file);
  expect(css['.wd-games-hub']).toMatchObject({
    contain: 'layout style',
    'container-type': 'inline-size',
    'container-name': 'daily-games',
    'min-width': '0',
    'max-width': '100%',
    'overflow-wrap': 'anywhere',
    color: 'var(--wd-ink)',
    background: 'var(--wd-paper)',
  });
  expect(css['.wd-games-list']['grid-template-columns']).toBe('minmax(0, 1fr)');
  expect(css['.wd-games-item']['min-width']).toBe('0');
  expect(css['.wd-games-controls']['flex-wrap']).toBe('wrap');
  const wide = breakpointStyles(
    file,
    'container',
    'daily-games (min-width: 560px)',
  );
  expect(wide['.wd-games-list']['grid-template-columns']).toBe(
    'repeat(2, minmax(0, 1fr))',
  );
  for (const button of [
    '.wd-phone .wd-hud-left .wd-games-trigger',
    '.wd-phone .wd-games-hub button',
  ]) {
    expect(css[button]).toMatchObject({
      'min-width': '44px',
      'min-height': '44px',
      'box-sizing': 'border-box',
      'overflow-wrap': 'anywhere',
      'white-space': 'normal',
    });
  }
  const reduced = breakpointStyles(
    file,
    'media',
    '(prefers-reduced-motion: reduce)',
  );
  for (const button of [
    '.wd-phone .wd-games-trigger',
    '.wd-phone .wd-games-hub button',
  ]) {
    expect(css[button + ':focus-visible'].outline).toContain('solid');
    expect(reduced[button].transition).toBe('none');
  }
  expect(reduced['.wd-phone .wd-games-hub'].animation).toBe('none');
  expect(css['.wd-phone .wd-games-item button']).toMatchObject({
    color: 'var(--wd-paper)',
    background: 'var(--hub-jade)',
  });
  expectPaperContrast((prefix) => {
    const colors = css[prefix + '.wd-games-hub'];
    expect(css[prefix + '.wd-games-trigger']['--hub-jade']).toBe(
      colors['--hub-jade'],
    );
    return [colors['--hub-jade'], colors['--hub-cinnabar']];
  });
});

test('玉算归元在 320px 内保留四列触控区、算笼边框与明暗主题对比度', () => {
  const css = breakpointStyles('./cave/rune_sum.css');
  expect(css['.cv-rune-sum']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.cv-rune-sum-grid']).toMatchObject({
    'grid-template-columns': 'repeat(4, minmax(44px, 1fr))',
    gap: '0',
    width: 'min(100%, 304px)',
  });
  expect(css['.cv-rune-sum button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
  });
  expect(css['.cv-rune-sum button:focus-visible'].outline).toContain('solid');
  expect(css['.cv-rune-sum button:disabled'].opacity).toBe('1');
  for (const side of ['left', 'right', 'top', 'bottom']) {
    const selector = `.cv-rune-sum .cv-rune-sum-cell[data-${side}='true']`;
    expect(css[selector]['border-' + side]).toBe('2px solid var(--rs-accent)');
  }
  expect(css['.cv-rune-sum-clue'].position).toBe('absolute');
  expect(css['.cv-rune-sum-digits']['grid-template-columns']).toBe(
    'repeat(4, minmax(44px, 1fr))',
  );
  const palettes = Object.values(css).filter((s) => s['--rs-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of ['ink', 'muted', 'accent', 'warning']) {
      expectTextContrast(
        rgbChannels(palette['--rs-' + fg]),
        rgbChannels(palette['--rs-paper']),
      );
    }
    for (const selector of [
      '.cv-rune-sum button',
      '.cv-rune-sum button:disabled',
      ".cv-rune-sum button[aria-disabled='true']",
      ".cv-rune-sum .cv-rune-sum-cell[data-active='true']",
      ".cv-rune-sum .cv-rune-sum-cell[aria-pressed='true']",
      ".cv-rune-sum .cv-rune-sum-cell[data-conflict='true']",
      ".cv-rune-sum .cv-rune-sum-cell[data-fixed='true']",
      ".cv-rune-sum .cv-rune-sum-cell[aria-pressed='true'][data-conflict='true']",
      '.cv-rune-sum .cv-rune-sum-submit:enabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(palette[color.slice(4, -1)]),
        rgbChannels(palette[background.slice(4, -1)]),
      );
    }
  }
});


test('群峰观澜的触控、明暗主题线索、选中、冲突、禁用及提交首帧对比度达标', () => {
  const css = breakpointStyles('./journey/peak_sight.css');
  expect(css['.jn-peak']).toMatchObject({
    'min-width': '0',
    'overflow-wrap': 'anywhere',
  });
  expect(css['.jn-peak-grid']).toMatchObject({
    'grid-template-columns': '0.56fr repeat(4, minmax(44px, 1fr)) 0.56fr',
    'grid-template-rows': '0.56fr repeat(4, minmax(44px, 1fr)) 0.56fr',
    gap: '3px',
    width: 'min(100%, 324px)',
  });
  expect(css['.jn-peak-choices']['grid-template-columns']).toBe(
    'repeat(5, minmax(44px, 1fr))',
  );
  expect(css['.jn-peak button']).toMatchObject({
    'min-height': '44px',
    'min-width': '44px',
    'white-space': 'normal',
    'overflow-wrap': 'anywhere',
    transition: 'none',
  });
  expect(css['.jn-peak button:focus-visible'].outline).toContain('solid');
  expect(css['.jn-peak button:disabled'].opacity).toBe('1');
  const palettes = Object.values(css).filter((s) => s['--ps-paper']);
  expect(palettes).toHaveLength(2);
  for (const palette of palettes) {
    for (const fg of ['ink', 'muted', 'accent', 'warning']) {
      expectTextContrast(
        rgbChannels(palette['--ps-' + fg]),
        rgbChannels(palette['--ps-paper']),
      );
    }
    for (const selector of [
      '.jn-peak button',
      '.jn-peak button:disabled',
      '.jn-peak-clue',
      ".jn-peak-clue[data-match='false']",
      ".jn-peak-clue[data-match='true']",
      '.jn-peak .jn-peak-cell',
      ".jn-peak .jn-peak-cell[aria-pressed='true']",
      ".jn-peak .jn-peak-cell[data-conflict='true']",
      '.jn-peak .jn-peak-submit:enabled',
    ]) {
      const { color, background } = css[selector];
      expectTextContrast(
        rgbChannels(palette[color.slice(4, -1)]),
        rgbChannels(palette[background.slice(4, -1)]),
      );
    }
  }
});
