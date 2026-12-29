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
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import { WendaoPanelContext } from '../context';
import TransmogCodexPanel from './TransmogCodexPanel';
import TransmogCodexAdvisorPanel from './TransmogCodexAdvisorPanel';
import { deriveTransmogCodexAdvisor as derive } from './transmog_codex_advisor';

function snapshot() {
  return {
    view: {
      equipped: 'azure_frost',
      skins: [
        { id: 'azure_frost', unlocked: true },
        {
          id: 'crimson_flame',
          unlocked: false,
          progress: 4,
          target: 5,
          stone: 60,
        },
        {
          id: 'violet_thunder',
          unlocked: false,
          progress: 4,
          target: 6,
          stone: 90,
        },
        {
          id: 'abyss_mist',
          unlocked: false,
          progress: 1,
          target: 2,
          stone: 120,
        },
        {
          id: 'jade_bamboo',
          unlocked: false,
          progress: 3,
          target: 4,
          stone: 100,
        },
        {
          id: 'star_river',
          unlocked: false,
          progress: 0,
          target: 1,
          stone: 180,
        },
      ],
    },
    codex: {
      qualities: [1, 0, 2, 1, 0],
      families: [
        'damage',
        'vigor',
        'speed',
        'haste',
        'regen',
        'dodge',
        'focus',
        'reach',
        'pierce',
        'ward',
      ].map((stat, i) => ({ stat, count: i < 3 || i === 8 ? 1 : 0 })),
    },
  };
}

function freeze(value) {
  if (!value || typeof value !== 'object') return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

test('冻结快照按来源列出未收录项，稀有族不重复计数，联动优先于单项目标', () => {
  const input = freeze(snapshot());
  const report = derive(input);
  expect(report).toMatchObject({
    owned: 1,
    total: 6,
    incomplete: false,
    collection: { found: 7, total: 15 },
    first: { id: 'jade_bamboo', ready: false },
  });
  expect(
    report.groups.map(({ source, goals, shared }) => [
      source,
      goals.map(({ id }) => id),
      shared,
    ]),
  ).toEqual([
    ['affixes', ['violet_thunder', 'abyss_mist'], true],
    ['qualities', ['jade_bamboo', 'star_river'], true],
    ['gear', ['crimson_flame'], false],
  ]);
  expect(report.groups.flatMap((group) => group.gaps)).toEqual([
    { kind: 'ordinary', items: ['haste', 'regen', 'dodge', 'focus', 'reach'] },
    { kind: 'rare', items: ['ward'] },
    { kind: 'quality', items: [1, 4] },
  ]);
  expect(input).toEqual(snapshot());
});

test('缓存报告逐层冻结，保留调用方快照的可写性', () => {
  const input = snapshot();
  const report = derive(input);
  const pending = [report];
  while (pending.length) {
    const value = pending.pop();
    expect(Object.isFrozen(value)).toBe(true);
    for (const field of Object.values(value)) {
      if (field && typeof field === 'object') pending.push(field);
    }
  }
  input.view.skins[4].progress = 2;
  input.codex.qualities[1] = 1;
  expect(report.first.progress).toBe(3);
  expect(report.groups[1].gaps[0].items).toEqual([1, 4]);
  expect(derive(input).collection.found).toBe(8);
});

test('已达标优先，仙器成就不要求仍持有仙器；已解锁的剑纹不因图鉴回退重新推荐', () => {
  const input = snapshot();
  const river = input.view.skins[5];
  river.progress = 1;
  river.stone = 0;
  expect(derive(input).first).toMatchObject({ id: river.id, ready: true });
  river.unlocked = true;
  river.progress = 0;
  const report = derive(input);
  expect(report.owned).toBe(2);
  expect(report.first.id).toBe('violet_thunder');
  expect(report.groups[1].shared).toBe(false);
  input.view.skins.reverse();
  expect(derive(input)).toEqual(report);
});

test('多个目标均达标时按固定图鉴顺序推荐，不受快照顺序影响', () => {
  const { view } = snapshot();
  for (const skin of view.skins) {
    if (skin.unlocked) continue;
    skin.progress = skin.target;
    skin.stone = 0;
  }
  const report = derive({ view });
  expect(report.first.id).toBe('violet_thunder');
  view.skins.reverse();
  expect(derive({ view })).toEqual(report);
});

test('图鉴计数取自明细，过期计数不推断联动，缺失明细时按目标完成比例排序', () => {
  const input = snapshot();
  const { codex, view } = input;
  codex.family_count = 9;
  codex.rare_count = 0;
  codex.quality_count = 1;
  expect(derive(input).collection).toEqual({ found: 7, total: 15 });
  codex.families[0].count = 0;
  codex.qualities[3] = 0;
  codex.qualities[4] = 1;
  const stale = derive(input);
  expect(stale.groups.some((group) => group.shared)).toBe(false);
  expect(stale.first.id).toBe('crimson_flame');
  const partial = derive({ view });
  expect(partial.collection).toBeNull();
  expect(partial.groups.flatMap((group) => group.gaps)).toEqual([]);
  expect(partial.first.id).toBe('crimson_flame');
  codex.families[1].stat = 'constructor';
  expect(derive(input)).toEqual(partial);
});

test('冲突、继承、异常或未知记录不冒充解锁，精简快照不宣称集齐', () => {
  const [frost, flame] = snapshot().view.skins;
  const broken = Proxy.revocable([], {});
  broken.revoke();
  for (const view of [
    null,
    {},
    { skins: broken.proxy },
    { skins: new Array(1000) },
  ]) {
    expect(derive({ view })).toBeNull();
  }
  const inherited = mock(() => flame);
  const skins = [
    frost,
    frost,
    flame,
    { ...flame, unlocked: true, stone: 0 },
    Object.create(flame),
    { id: '__proto__' },
    { id: 'constructor' },
    { ...flame, id: 'jade_bamboo', progress: NaN },
    ,
  ];
  Object.setPrototypeOf(
    skins,
    Object.defineProperty({}, 8, { get: inherited }),
  );
  const report = derive({ view: { skins } });
  expect(inherited).not.toHaveBeenCalled();
  expect(report).toMatchObject({
    owned: 1,
    incomplete: true,
    first: null,
    groups: [],
  });
  expect(derive(Object.create(snapshot()))).toBeNull();
});

test('只读取自有字段，支持无原型快照，不读取余额、执行回调或重试损坏的明细', () => {
  const input = snapshot();
  const expected = derive(input);
  const unexpected = mock(() => {
    throw Error('unrelated');
  });
  for (const record of [
    input,
    input.view,
    input.codex,
    ...input.view.skins,
    ...input.codex.families,
  ]) {
    Object.setPrototypeOf(record, null);
  }
  for (const key of ['stone', 'res', 'act', 'onUnlock']) {
    Object.defineProperty(input, key, { get: unexpected });
  }
  for (const skin of input.view.skins) {
    Object.defineProperty(skin, 'stone', { get: unexpected });
  }
  Object.defineProperty(input.view, 'equipped', { get: unexpected });
  input.view.skins[Symbol.iterator] = unexpected;
  input.codex.families.map = unexpected;
  expect(derive(input)).toEqual(expected);
  expect(unexpected).not.toHaveBeenCalled();
  const unreadable = mock(() => {
    throw Error('unreadable');
  });
  Object.defineProperty(input.codex.qualities, 1, { get: unreadable });
  expect(derive(input).collection).toBeNull();
  expect(unreadable).toHaveBeenCalledTimes(1);
});

test('缺失自有解锁标记或进度无效时不推断目标', () => {
  const flame = snapshot().view.skins[1];
  const { unlocked, ...unknown } = flame;
  const inherited = mock(() => unlocked);
  Object.setPrototypeOf(
    unknown,
    Object.defineProperty({}, 'unlocked', { get: inherited }),
  );
  expect(derive({ view: { skins: [unknown] } })).toBeNull();
  expect(inherited).not.toHaveBeenCalled();
  for (const progress of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])
    expect(derive({ view: { skins: [{ ...flame, progress }] } })).toBeNull();
});

test('剑纹和词条复用同一条记录时不从该图鉴推断缺项或联动', () => {
  const { view, codex } = snapshot();
  const frost = view.skins[0];
  codex.families[0] = Object.assign(frost, codex.families[0]);
  expect(derive({ view, codex })).toEqual(derive({ view }));
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(panel, locale = i18n) {
  const element = <I18nextProvider i18n={locale}>{panel}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
  return tree.root;
}
const click = (node) => act(() => node.props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test.each(['families', 'qualities'])(
  '剑纹与图鉴共用 %s 数组时只读一次槽位，保留剑纹但不采信图鉴',
  (field) => {
    const { view, codex } = snapshot();
    const rows = codex[field];
    const original = rows[0];
    const read = mock(() => original).mockReturnValueOnce(view.skins[0]);
    Object.defineProperty(rows, 0, { get: read });
    const input = { view: { skins: rows }, codex };
    const report = derive(input);
    expect(read).toHaveBeenCalledTimes(1);
    expect(report.owned).toBe(1);
    expect(report.collection).toBeNull();
    expect(report.groups).toEqual([]);

    read.mockClear();
    read.mockReturnValueOnce(view.skins[0]);
    const root = render(<TransmogCodexPanel {...input} />);
    click(root.findByProps({ className: 'wd-tm-toggle' }));
    const panel = root.findByProps({
      'data-testid': 'transmog-codex-advisor-panel',
    });
    click(panel.findByType('button'));
    expect(text(panel)).toContain('图鉴明细不全');
    expect(read).toHaveBeenCalledTimes(1);
  },
);

test('组件折叠与展开都忽略从原型继承的快照和预览标识', () => {
  const inherited = mock(() => snapshot().view);
  const keys = ['view', 'codex', 'skinId', 'pageKey', 'isActive'];
  const originals = keys.map((key) =>
    Object.getOwnPropertyDescriptor(Object.prototype, key),
  );
  let root;
  try {
    for (const key of keys)
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: inherited,
      });
    render(<TransmogCodexPanel />);
    expect(tree.toJSON()).toBeNull();
    root = render(<TransmogCodexAdvisorPanel />);
    click(root.findByType('button'));
  } finally {
    keys.forEach((key, i) => {
      if (originals[i])
        Object.defineProperty(Object.prototype, key, originals[i]);
      else delete Object.prototype[key];
    });
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(text(root)).toContain('暂无可核实的剑纹记录');
});

test('唯一按钮只控制本地展开，折叠零读取，重开复用结果，绝不请求或调用外部动作', () => {
  const input = snapshot();
  const read = mock(() => 4);
  Object.defineProperty(input.view.skins[1], 'progress', { get: read });
  const action = mock();
  const request = spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw Error('unexpected request');
  });
  try {
    const root = render(
      <TransmogCodexAdvisorPanel
        {...input}
        act={action}
        onUnlock={action}
        onEquip={action}
        onChange={action}
      />,
    );
    const section = root.findByType('section');
    const toggle = root.findByType('button');
    const body = root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(toggle.findByType('strong').props.id).toBe(
      section.props['aria-labelledby'],
    );
    expect(body.props.hidden).toBe(true);
    expect(read).not.toHaveBeenCalled();
    click(toggle);
    expect(body.props.hidden).toBe(false);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(
      body.findAll((node) =>
        ['button', 'a', 'input', 'select', 'textarea'].includes(node.type),
      ),
    ).toHaveLength(0);
    expect(text(body)).toContain('优先目标「翠竹剑意」· 还差 1');
    expect(text(body)).toContain('未收录的稀有词条（上品及以上） · 护心');
    expect(text(body)).toContain('未收录的品质 · 良品 · 仙器');
    expect(text(body)).not.toMatch(
      /灵石|游戏币|余额|NaN|undefined|wendao\.|{{/,
    );
    click(toggle);
    expect(body.children).toHaveLength(0);
    click(toggle);
    expect(read).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

test('达标、外观已集齐和部分缺失互相独立，图鉴缺项跟随新快照更新', () => {
  const { view, codex } = snapshot();
  const show = (skins, details) =>
    render(<TransmogCodexAdvisorPanel view={{ skins }} codex={details} />);
  const root = show([{ ...view.skins[1], progress: 5, stone: 0 }]);
  click(root.findByType('button'));
  expect(text(root)).toContain('「赤炎流火」已达标，建议优先解锁');
  expect(text(root)).toContain('5/5');
  expect(text(root)).not.toContain('免费');
  expect(text(root)).toContain('部分剑纹记录缺失');
  expect(text(root)).toContain('图鉴明细不全');
  const owned = view.skins.map(({ id }) => ({ id, unlocked: true }));
  show(owned, codex);
  expect(text(root)).toContain('剑纹已全部收录');
  expect(text(root)).toContain('未收录的品质 · 良品 · 仙器');
  expect(text(root)).not.toMatch(/优先|部分剑纹记录缺失|图鉴明细不全/);
  show(owned, {
    families: codex.families.map(({ stat }) => ({ stat, count: 1 })),
    qualities: [1, 1, 1, 1, 1],
  });
  expect(text(root)).toContain('词条图鉴 15/15');
  expect(root.findAllByType('dl')).toHaveLength(0);
});

test('切换目标或页面先收起再接收新快照，返回时不复开、不更换按钮', () => {
  const read = mock(() => []);
  const next = {
    view: {
      get skins() {
        return read();
      },
    },
    codex: {
      get families() {
        return read();
      },
    },
  };
  const show = (input, skinId, pageKey) =>
    render(
      <TransmogCodexAdvisorPanel
        {...input}
        skinId={skinId}
        pageKey={pageKey}
      />,
    ).findByType('button');
  const input = snapshot();
  const toggle = show(input, 'azure_frost', 'journey');
  for (const [skin, page] of [
    ['jade_bamboo', 'journey'],
    ['azure_frost', 'cave'],
  ]) {
    click(toggle);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(show(next, skin, page)).toBe(toggle);
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(show(input, 'azure_frost', 'journey')).toBe(toggle);
    expect(toggle.props['aria-expanded']).toBe(false);
  }
  expect(read).not.toHaveBeenCalled();
});

test('衣橱保活页离开即收起图鉴顾问，回到同一剑纹仍保留原按钮', () => {
  const input = freeze(snapshot());
  const page = (isActive) =>
    render(
      <WendaoPanelContext.Provider value={{ panelKey: 'journey', isActive }}>
        <TransmogCodexPanel {...input} />
      </WendaoPanelContext.Provider>,
    );
  const root = page(true);
  click(root.findByProps({ className: 'wd-tm-toggle' }));
  const props = { 'data-testid': 'transmog-codex-advisor-toggle' };
  const toggle = root.findByProps(props);
  click(toggle);
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(page(false).findByProps(props)).toBe(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(page(true).findByProps(props)).toBe(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
});

test('衣橱忽略继承的页面标识，页面状态损坏时安全收起且不重试', () => {
  const input = snapshot();
  const page = (value) =>
    render(
      <WendaoPanelContext.Provider value={value}>
        <TransmogCodexPanel {...input} />
      </WendaoPanelContext.Provider>,
    );
  const inherited = mock(() => 'journey');
  const context = Object.create(
    Object.defineProperty({}, 'panelKey', { get: inherited }),
  );
  context.isActive = true;
  const root = page(context);
  click(root.findByProps({ className: 'wd-tm-toggle' }));
  const toggle = root.findByProps({
    'data-testid': 'transmog-codex-advisor-toggle',
  });
  click(toggle);
  expect(toggle.props['aria-expanded']).toBe(true);
  const failed = mock(() => {
    throw Error('unavailable');
  });
  const broken = Object.defineProperty({}, 'isActive', { get: failed });
  page(broken);
  page(broken);
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(inherited).not.toHaveBeenCalled();
  expect(failed).toHaveBeenCalledTimes(1);
  page(null);
  click(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
});

test('页面标记不是有效布尔值时不展开或读取快照', () => {
  const read = mock(() => snapshot().view.skins);
  const view = Object.defineProperty({}, 'skins', { get: read });
  for (const isActive of [0, 'false', null]) {
    const root = render(
      <TransmogCodexAdvisorPanel view={view} isActive={isActive} />,
    );
    const toggle = root.findByType('button');
    click(toggle);
    expect(toggle.props['aria-expanded']).toBe(false);
  }
  expect(read).not.toHaveBeenCalled();
});

test('衣橱切换预览时收起顾问并保留按钮实例，切回不复开，不干扰旧顾问或提交', () => {
  const input = freeze(snapshot());
  const send = mock();
  const root = render(<TransmogCodexPanel {...input} act={send} stone={200} />);
  click(root.findByProps({ className: 'wd-tm-toggle' }));
  const old = root.findByProps({ 'data-testid': 'transmog-advisor-toggle' });
  click(old);
  const panel = root.findByProps({
    'data-testid': 'transmog-codex-advisor-panel',
  });
  const toggle = panel.findByType('button');
  const apply = root.findByProps({ className: 'wd-tm-apply' });
  const gallery = root.findByProps({ role: 'group' }).findAllByType('button');
  click(toggle);
  expect(text(panel)).toContain('已收录剑纹 1/6');
  expect(apply.props.disabled).toBe(true);
  click(gallery[1]);
  expect(panel.findByType('button')).toBe(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(old.props['aria-expanded']).toBe(true);
  expect(apply.props.disabled).toBe(false);
  expect(text(apply)).toBe('花 60 灵石解锁');
  click(gallery[0]);
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(input).toEqual(snapshot());
});

test.each(['zh-CN', 'zh-TW', 'en', 'fr', 'ja', 'ru', 'vi'])(
  '幻化图鉴顾问 %s 文案位于保护区后，插值一致且来源、缺项与优先目标均已本地化',
  async (lang) => {
    const { default: resource } = await import(
      `../../../../i18n/locales/${lang}.json`
    );
    const locale = i18next.createInstance();
    await locale.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: resource },
      interpolation: { escapeValue: false },
    });
    const prefix = 'games.wendao.transmogCodexAdvisor.';
    const keys = Object.keys(resource.translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toHaveLength(18);
    expect(labels).toEqual(
      Object.keys(zh.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    const variables = (value) => (value.match(/{{\w+}}/g) || []).sort();
    for (const key of labels) {
      const value = resource.translation[key];
      expect(variables(value)).toEqual(variables(zh.translation[key]));
      const label = value.replace(/{{\w+}}/g, '').trim();
      expect(label.length).toBeGreaterThan(0);
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[图鉴补录剑纹记仅进暂条质达标优锁还两较锻后获级时这换会]/,
        );
      if (!lang.startsWith('zh') && lang !== 'ja')
        expect(label).not.toMatch(/\p{Script=Han}/u);
    }
    const root = render(<TransmogCodexAdvisorPanel {...snapshot()} />, locale);
    click(root.findByType('button'));
    const body = text(root);
    for (const key of [
      'affixes',
      'qualities',
      'gear',
      'sharedRare',
      'sharedQuality',
    ]) {
      expect(body).toContain(locale.t(prefix + key));
    }
    for (const key of [
      'wendao.transmog.skin.jade_bamboo',
      'wendao.transmog.affix.ward',
      '良品',
      '仙器',
    ]) {
      expect(body).toContain(resource.translation[key]);
    }
    expect(body).not.toMatch(
      /wendao\.|[{}]|undefined|NaN|Infinity|jade_bamboo/,
    );
    if (lang === 'ja') expect(body).not.toMatch(/[a-z]/i);
    else if (!lang.startsWith('zh'))
      expect(body).not.toMatch(/\p{Script=Han}/u);
  },
);

test('一次展开只读取一次预览标识，变化的 getter 不会立即关掉面板', () => {
  const read = mock(() => 'star_river').mockReturnValueOnce('azure_frost');
  const input = Object.defineProperty(snapshot(), 'skinId', { get: read });
  function Panel() {
    return TransmogCodexAdvisorPanel.type(input);
  }
  const button = render(<Panel />).findByType('button');
  expect(read).not.toHaveBeenCalled();
  click(button);
  expect(read).toHaveBeenCalledTimes(1);
  expect(button.props['aria-expanded']).toBe(true);
});
