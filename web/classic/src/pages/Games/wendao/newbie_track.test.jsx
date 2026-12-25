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
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import zh from '../../../i18n/locales/zh-CN.json';
import NewbieTrack from './NewbieTrack';

const i18n = i18next.createInstance();
const goals = [
  ['create_hero', 'journey', 'create', '择道入仙途'],
  ['first_battle', 'journey', 'map', '首战后山试剑'],
  ['cave_awakening', 'cave', 'rooms', '初探洞府灵韵'],
  ['craft_or_brew', 'cave', 'furnace', '丹器入门'],
  ['enter_sect', 'sect', 'overview', '广开山门'],
];

function trackAt(step) {
  const [current_key, target_part, target_view] = goals[step - 1];
  return {
    step,
    total: goals.length,
    done_count: step - 1,
    current_key,
    target_part,
    target_view,
    completed: false,
    steps: goals.map(([key], i) => ({ key, done: i < step - 1 })),
  };
}

let tree;
const go = mock();
function render(track, props) {
  const element = (
    <I18nextProvider i18n={i18n}>
      <NewbieTrack track={track} go={go} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
}

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    keySeparator: false,
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  go.mockClear();
});

describe('问道五步新手引导', () => {
  test('五枚圆点、当前进度和单个主按钮随目标更新，点击精确跳转', () => {
    for (const [index, [, part, view, title]] of goals.entries()) {
      render(trackAt(index + 1));
      const progress = tree.root.findByProps({ role: 'progressbar' });
      expect(progress.children).toHaveLength(5);
      expect(progress.props['aria-valuenow']).toBe(index);
      expect(progress.children[index].props['aria-current']).toBe('step');
      expect(progress.findAllByProps({ 'data-done': true })).toHaveLength(
        index,
      );
      expect(tree.root.findByType('strong').children).toEqual([title]);
      expect(JSON.stringify(tree.toJSON())).toContain(`步骤 ${index + 1} / 5`);
      const buttons = tree.root.findAllByType('button');
      const actions = buttons.filter((btn) =>
        btn.children.includes('立即前往'),
      );
      expect(actions).toHaveLength(1);
      act(() => actions[0].props.onClick());
      expect(go.mock.calls[index]).toEqual([{ part, view }]);
    }
    expect(go).toHaveBeenCalledTimes(5);
  });

  test('先做完后续步骤时保留勾选，丹室未建和已有器室各有对应提示', () => {
    const track = trackAt(4);
    track.steps[4].done = true;
    track.done_count++;
    render({ ...track, target_view: 'rooms' });
    expect(tree.root.findByType('p').children[0]).toContain('先开辟丹室');
    const progress = tree.root.findByProps({ role: 'progressbar' });
    expect(progress.children[4].props['data-done']).toBe(true);
    expect(progress.children[3].props['aria-current']).toBe('step');
    render({ ...track, target_view: 'forge' });
    expect(tree.root.findByType('p').children[0]).toContain('祭炼');
  });

  test('临时收起后同步和完成都不再打扰', () => {
    render(trackAt(3));
    const collapse = tree.root.findByProps({ 'aria-label': '收起新手引导' });
    act(() => collapse.props.onClick());
    expect(tree.toJSON()).toBeNull();
    render(trackAt(4));
    expect(tree.toJSON()).toBeNull();
    render({ completed: true });
    expect(tree.toJSON()).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });

  test('首次载入已完成或没有引导的存档时隐藏，进行中的活动优先', () => {
    render({ completed: true });
    expect(tree.toJSON()).toBeNull();
    render(undefined);
    expect(tree.toJSON()).toBeNull();
    render(trackAt(2), { paused: true, children: <span>战斗</span> });
    expect(tree.root.findByType('span').children).toEqual(['战斗']);
    render(trackAt(2));
    expect(tree.root.findByType('strong').children).toEqual(['首战后山试剑']);
  });

  test('完成提示被活动替换后不会再次出现', () => {
    render(trackAt(5));
    render({ completed: true });
    expect(tree.root.findByProps({ role: 'status' }).children).toContain(
      '初窥大道',
    );
    render(undefined, { paused: true, children: <span>游历</span> });
    expect(tree.root.findByType('span').children).toEqual(['游历']);
    render(undefined);
    expect(tree.toJSON()).toBeNull();
  });

  test('引导完成只短暂提示一次，兼容省略字段和显式完成', () => {
    const timer = spyOn(globalThis, 'setTimeout').mockImplementation(
      () => undefined,
    );
    try {
      render(trackAt(5));
      render(undefined);
      expect(tree.root.findByProps({ role: 'status' }).children).toContain(
        '初窥大道',
      );
      expect(tree.root.findAllByType('button')).toHaveLength(0);
      render({ completed: true });
      expect(timer).toHaveBeenCalledTimes(1);
      const [hide, delay] = timer.mock.calls[0];
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(3000);
      act(() => hide());
      expect(tree.toJSON()).toBeNull();
      render(undefined);
      expect(tree.toJSON()).toBeNull();
    } finally {
      timer.mockRestore();
    }
  });
});
