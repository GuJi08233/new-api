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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
const post = mock();
const notify = mock();
let WendaoContext;
let Sect;
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Input: 'input',
    Tooltip: ({ children }) => children,
    Checkbox: 'input',
    InputNumber: 'input',
    Select: 'select',
    Tag: 'span',
    Spin: () => null,
    Empty: () => null,
    Banner: () => null,
    Typography: {},
    Modal: {},
    Toast: {},
  }));
  mock.module('../../../helpers', () => ({
    API: { get: async () => success({}), post },
    showError: () => {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  mock.module('../common/sound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));
  mock.module('../common/useVisiblePolling', () => ({
    useVisiblePolling: () => {},
  }));
  ({ WendaoContext } = await import('../wendao/store'));
  ({ default: Sect } = await import('./index'));
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  post.mockReset();
  notify.mockClear();
});

const sword = {
  id: 7,
  name: '青莲剑诀',
  school: 'sword',
  level: 1,
  next_cost: { stone: 1200, ore: 400, rep: 140 },
};

function success(data) {
  return { data: { success: true, data } };
}

function renderSect({ rules, hall = 4, stone = 8000, manuals = [] } = {}) {
  const sect = {
    founded: true,
    buildings: [{ key: 'hall', level: hall }],
    res: { stone, herb: 500, ore: 3000, rep: 800 },
    rare: { zhuguo: 2 },
    manuals,
    disciples: [],
    stats: {},
    log: [],
  };
  const shell = {
    inPhoneShell: true,
    now: 1700003600,
    info: { sect: { manuals: rules } },
    sectState: { loaded: true, sect },
    notify,
  };
  const page = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={shell}>
        <Sect />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const manual = (id) =>
  tree.root.findByProps({ 'data-testid': `sect-manual-${id}` });
const input = () => manual('form').findByType('input');
const typeName = (name) => act(() => input().props.onChange(name));
const submit = () => manual('author-btn').props.onClick();

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

test('刷新占用草稿流派后须重新选择，不能把原名号提交到其他流派', async () => {
  renderSect();
  expect(manual('school-sword').props['aria-pressed']).toBe(true);
  typeName('浮光剑诀');
  expect(manual('author-btn').props.disabled).toBe(false);

  renderSect({ manuals: [sword] });
  expect(input().props.value).toBe('浮光剑诀');
  expect(manual('school-sword').props.disabled).toBe(true);
  expect(manual('form').findAllByProps({ 'aria-pressed': true })).toHaveLength(
    0,
  );
  expect(manual('author-btn').props.disabled).toBe(true);
  await act(submit);
  expect(post).not.toHaveBeenCalled();

  act(() => manual('school-spirit').props.onClick());
  expect(manual('author-btn').props.disabled).toBe(false);
  post.mockResolvedValueOnce(success({ events: [] }));
  await act(submit);
  expect(post.mock.calls[0][1]).toMatchObject({
    action: 'author_manual',
    item: 'spirit',
    name: '浮光剑诀',
  });
  expect(input().props.value).toBe('');
});

test('空草稿刷新后自动选择首个可用流派，开始输入后保持选中', () => {
  renderSect();
  renderSect({ manuals: [sword] });
  expect(manual('school-alchemy').props['aria-pressed']).toBe(true);
  typeName('丹经');
  expect(manual('school-alchemy').props['aria-pressed']).toBe(true);
  expect(manual('author-btn').props.disabled).toBe(false);
});

test('编纂延迟成功不清空后输入的草稿，失败也保留草稿', async () => {
  renderSect();
  typeName('青莲剑诀');
  const pending = Promise.withResolvers();
  post.mockReturnValueOnce(pending.promise);
  let request;
  act(() => {
    request = submit();
  });
  expect(manual('author-btn').props.disabled).toBe(true);
  typeName('九转丹经');
  await act(async () => {
    pending.resolve(success({ events: [] }));
    await request;
  });
  expect(input().props.value).toBe('九转丹经');

  post.mockResolvedValueOnce({ data: { success: false, message: '编纂失败' } });
  await act(submit);
  expect(post).toHaveBeenCalledTimes(2);
  expect(input().props.value).toBe('九转丹经');
});

test('页面按 info.manuals 的编纂费用展示和校验，旧接口回退到 600 灵石', async () => {
  const rules = { author_cost: { stone: 700, ore: 200, rep: 80 } };
  renderSect({ rules, stone: 650 });
  typeName('青莲剑诀');
  expect(textOf(manual('form'))).toContain('700');
  expect(manual('author-btn').props.disabled).toBe(true);
  await act(submit);
  expect(post).not.toHaveBeenCalled();

  renderSect({ rules, stone: 700 });
  expect(manual('author-btn').props.disabled).toBe(false);
  renderSect({ stone: 650 });
  expect(textOf(manual('form'))).toContain('600');
  expect(manual('author-btn').props.disabled).toBe(false);
});

test('门槛、卷数、重数、名号与流派预览跟随规则，当前加成优先取秘卷快照', () => {
  const rules = {
    min_hall: 5,
    max_manuals: 2,
    max_level: 3,
    max_name_runes: 2,
    schools: [
      { school: 'alchemy', primary_per: 12, secondary_per: 6 },
      { school: 'sword', primary_per: 7 },
    ],
  };
  renderSect({ rules });
  expect(textOf(manual('locked'))).toContain('主殿 5 级');
  expect(textOf(manual('locked'))).toContain(
    '每重双倍出丹概率 +12% · 丹室品质 +6',
  );

  const manuals = [{ ...sword, bonus: { combat_pct: 9 } }];
  renderSect({ rules, hall: 5, manuals });
  expect(textOf(manual('count'))).toBe('1 / 2 部');
  expect(textOf(manual('level-7'))).toBe('1 / 3 重');
  expect(textOf(manual('card-7'))).toContain('大比/论剑/远征战力 +9%');
  expect(textOf(manual('card-7'))).toContain(
    '精进至 2 重：大比/论剑/远征战力 +14%',
  );
  expect(input().props.placeholder).toContain('2 字');
  typeName('𠮷丹经');
  expect(manual('author-btn').props.disabled).toBe(true);
  typeName('𠮷丹');
  expect(manual('author-btn').props.disabled).toBe(false);

  renderSect({
    rules,
    hall: 5,
    manuals: [
      { ...sword, level: 3 },
      { id: 8, school: 'alchemy', level: 2, name: '丹经' },
    ],
  });
  expect(textOf(manual('card-7'))).toContain('已臻化境（3 重）');
  expect(textOf(manual('card-8'))).toContain(
    '宗门双倍出丹 +24% · 洞府丹室品质 +12',
  );
  expect(textOf(manual('card-8'))).not.toContain('已臻化境');
  expect(manual('upgrade-8').props.disabled).toBe(true);
  expect(
    tree.root.findAllByProps({ 'data-testid': 'sect-manual-form' }),
  ).toHaveLength(0);
});

test('研习费用优先取秘卷快照，缺失时按目标重数查规则表', () => {
  const rules = { upgrade_costs: [{ stone: 900 }, { stone: 1800 }] };
  renderSect({ rules, manuals: [sword], stone: 1000 });
  expect(manual('upgrade-7').props.disabled).toBe(true);

  const manuals = [{ ...sword, level: 2, next_cost: undefined }];
  renderSect({ rules, manuals, stone: 1799 });
  expect(manual('upgrade-7').props.disabled).toBe(true);
  renderSect({ rules, manuals, stone: 1800 });
  expect(manual('upgrade-7').props.disabled).toBe(false);
});

test('编纂、研习成功通知同时展示结果和扣料汇总，空事件重放不重复播报', async () => {
  renderSect();
  const noticeLines = () =>
    tree.root
      .findByProps({ className: 'sc-notice' })
      .findAllByType('p')
      .map(textOf);
  typeName(sword.name);
  post.mockResolvedValueOnce(
    success({
      events: [
        { k: 'res', s: 'stone', n: -600 },
        { k: 'res', s: 'ore', n: -200 },
        { k: 'res', s: 'rep', n: -80 },
        { k: 'manual_author', s: 'sword', n: 1 },
      ],
    }),
  );
  await act(submit);
  expect(noticeLines()).toEqual([
    '藏经楼自创镇派剑道秘卷（1 重）',
    '-600 灵石 · -200 玄铁 · -80 声望',
  ]);

  renderSect({
    manuals: [
      {
        ...sword,
        level: 3,
        next_cost: {
          stone: 4500,
          ore: 1400,
          rep: 380,
          rare: 'zhuguo',
          rare_n: 2,
        },
      },
    ],
  });
  const upgrade = () => manual('upgrade-7').props.onClick();
  post.mockResolvedValueOnce(
    success({
      events: [
        { k: 'res', s: 'stone', n: -4500 },
        { k: 'res', s: 'ore', n: -1400 },
        { k: 'res', s: 'rep', n: -380 },
        { k: 'rare', s: 'zhuguo', n: -2 },
        { k: 'manual_upgrade', s: 'sword', n: 4 },
      ],
    }),
  );
  await act(upgrade);
  expect(noticeLines()).toEqual([
    '镇派剑道秘卷研习精进至 4 重',
    '-4500 灵石 · -1400 玄铁 · -380 声望 · 朱果 -2',
  ]);

  post.mockResolvedValueOnce(success({ replayed: true, events: [] }));
  await act(upgrade);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByProps({ className: 'sc-notice' })).toHaveLength(0);
});
