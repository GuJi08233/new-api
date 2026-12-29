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
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../i18n/locales/zh-CN.json';
import en from '../../../i18n/locales/en.json';
import NewbieTrack from './NewbieTrack';
import NewbieTrackAdvisorPanel from './NewbieTrackAdvisorPanel';
import { deriveNewbieTrackAdvisor } from './newbie_track_advisor';

const goals = [
  ['create_hero', 'journey', 'create'],
  ['first_battle', 'journey', 'map'],
  ['cave_awakening', 'cave', 'rooms'],
  ['craft_or_brew', 'cave', 'furnace'],
  ['enter_sect', 'sect', 'overview'],
];

function trackAt(step, later = []) {
  const completed = step > goals.length;
  const [current_key, target_part, target_view] = goals[step - 1] ?? [
    '',
    '',
    '',
  ];
  const steps = goals.map(([key], i) => ({
    key,
    done: i + 1 < step || later.includes(i + 1),
  }));
  return {
    step: completed ? 5 : step,
    total: 5,
    done_count: steps.filter((item) => item.done).length,
    current_key,
    target_part,
    target_view,
    completed,
    steps,
  };
}

const daily = Object.freeze({
  key: 'daily',
  part: 'sect',
  tab: 'overview',
  n: 2,
});
const stipend = Object.freeze({ key: 'stipend', part: 'sect', n: 1 });

describe('R33-FT 五步里程碑与宗门待领分开统计', () => {
  test('按首个未完成步骤推荐，未到的步骤不计卡点', () => {
    for (const [index, [key]] of goals.entries()) {
      const report = deriveNewbieTrackAdvisor(trackAt(index + 1), {
        todos: [],
      });
      expect(report).toMatchObject({
        state: 'active',
        done: index,
        blocked: 0,
        claims: { count: 0 },
        next: { key, hint: 'hint' },
      });
      expect(
        report.milestones
          .filter((step) => step.current)
          .map((step) => step.key),
      ).toEqual([key]);
    }
  });

  test('提前完成也计入总数，后面已完成的目标不会遮住前面的缺口', () => {
    const track = trackAt(2, [3, 5]);
    const report = deriveNewbieTrackAdvisor(track);
    expect(report.done).toBe(3);
    expect(report.next.key).toBe('first_battle');
    expect(report.blocked).toBe(2);
    expect(
      report.milestones.filter((step) => step.blocker).map((step) => step.key),
    ).toEqual(['first_battle', 'craft_or_brew']);
  });

  test('丹室前置卡点与跳步缺口去重，器室和丹炉各有正确提示', () => {
    for (const [target_view, hint, blocked] of [
      ['rooms', 'build', 1],
      ['forge', 'refine', 0],
      ['furnace', 'hint', 0],
    ]) {
      const report = deriveNewbieTrackAdvisor({ ...trackAt(4), target_view });
      expect(report.next).toEqual({ key: 'craft_or_brew', hint });
      expect(report.blocked).toBe(blocked);
    }
    expect(
      deriveNewbieTrackAdvisor({ ...trackAt(4, [5]), target_view: 'rooms' })
        .blocked,
    ).toBe(1);
  });

  test('完整毕业快照无下一目标，奖励只取功课与俸禄，不把完成或其他待办当作可领', () => {
    const track = trackAt(6);
    const trap = mock(() => {
      throw new Error('unexpected reward field');
    });
    Object.defineProperty(track.steps[0], 'claimable', { get: trap });
    const todos = Object.freeze([
      daily,
      { key: 'furnace_done', part: 'journey', n: 2 },
      stipend,
      { key: 'missions', part: 'sect', n: 6 },
    ]);
    expect(
      deriveNewbieTrackAdvisor(Object.freeze(track), { todos }),
    ).toMatchObject({
      state: 'complete',
      done: 5,
      blocked: 0,
      claims: { daily: 2, stipend: 1, count: 3 },
      next: null,
    });
    expect(trap).not.toHaveBeenCalled();
  });

  test('待办缺失、越界、重复或来自原型时保留里程碑，不报告虚假数量', () => {
    const track = trackAt(2);
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    for (const agenda of [
      undefined,
      Object.create({ todos: [daily] }),
      { todos: {} },
      { todos: new Array(1) },
      { todos: new Array(1000000) },
      { todos: [Object.create(daily)] },
      { todos: [daily, daily] },
      { todos: [daily, { ...daily }] },
      { todos: [stipend, { ...stipend }] },
      { todos: [{ ...daily, part: 'journey' }] },
      { todos: [{ ...stipend, n: 2 }] },
      ...[0, -2, 1.5, 4, NaN, Infinity, unsafe, '1', true, {}].map((n) => ({
        todos: [{ ...daily, n }],
      })),
    ]) {
      expect(deriveNewbieTrackAdvisor(track, agenda)).toMatchObject({
        done: 1,
        claims: null,
        next: { key: 'first_battle' },
      });
    }
  });

  test('三份功课与一份俸禄可以同时待领，冻结的快照只读取一次', () => {
    const track = trackAt(2, [5]);
    track.steps.forEach(Object.freeze);
    Object.freeze(track.steps);
    const count = mock(() => 3);
    const task = Object.freeze(
      Object.defineProperty({ ...daily }, 'n', { get: count }),
    );
    const agenda = Object.freeze({ todos: Object.freeze([task, stipend]) });
    expect(
      deriveNewbieTrackAdvisor(Object.freeze(track), agenda),
    ).toMatchObject({
      done: 2,
      blocked: 3,
      claims: { daily: 3, stipend: 1, count: 4 },
    });
    expect(count).toHaveBeenCalledTimes(1);
  });
});

describe('不可信快照', () => {
  test('拒绝伪造目标、错序、错误类型、汇总冲突与失效代理', () => {
    const track = trackAt(2);
    const { proxy, revoke } = Proxy.revocable([], {});
    revoke();
    for (const input of [
      null,
      [],
      true,
      42,
      'step',
      {},
      proxy,
      { ...track, steps: proxy },
      ...[
        { step: 3 },
        { step: '2' },
        { step: -1 },
        { total: 6 },
        { total: Infinity },
        { done_count: 0 },
        { done_count: NaN },
        { done_count: Number.MAX_SAFE_INTEGER + 1 },
        { completed: true },
        { completed: 0 },
        { current_key: 'constructor' },
        { target_part: 'sect' },
        { target_view: 'forge' },
        { target_view: {} },
        { steps: new Array(5) },
        { steps: { length: 5 } },
        { steps: track.steps.slice(1) },
        { steps: track.steps.toReversed() },
      ].map((fields) => ({ ...track, ...fields })),
      ...[
        null,
        [],
        { key: 'create_hero', done: 1 },
        { key: '__proto__', done: true },
        { key: Symbol(), done: true },
        { key: 'create_hero', done: 'true' },
      ].map((row) => ({ ...track, steps: [row, ...track.steps.slice(1)] })),
    ]) {
      expect(deriveNewbieTrackAdvisor(input)).toEqual({ state: 'incomplete' });
    }
  });

  test('拒绝继承字段和数组原型补洞，支持无原型的合法对象', () => {
    const inherited = mock(() => true);
    const track = trackAt(2);
    const prototype = Object.defineProperty({}, 'done', { get: inherited });
    const row = Object.assign(Object.create(prototype), { key: 'create_hero' });
    const steps = track.steps.slice();
    delete steps[0];
    Object.setPrototypeOf(
      steps,
      Object.defineProperty([], 0, { get: inherited }),
    );
    for (const input of [
      Object.create(track),
      { ...track, steps },
      { ...track, steps: [row, ...track.steps.slice(1)] },
    ]) {
      expect(deriveNewbieTrackAdvisor(input).state).toBe('incomplete');
    }
    expect(inherited).not.toHaveBeenCalled();
    expect(
      deriveNewbieTrackAdvisor(Object.assign(Object.create(null), track)).done,
    ).toBe(1);
  });

  test('里程碑和待办共用一行时不会二次读取或误报奖励', () => {
    const track = trackAt(2);
    const key = mock(() => 'create_hero');
    Object.defineProperty(track.steps[0], 'key', { get: key });
    const report = deriveNewbieTrackAdvisor(track, {
      todos: [track.steps[0], daily],
    });
    expect(report.done).toBe(1);
    expect(report.claims).toBeNull();
    expect(key).toHaveBeenCalledTimes(1);
  });

  test('异常访问中止当前分支，重复行不重读 getter', () => {
    const key = mock(() => 'create_hero');
    const repeated = Object.defineProperty({ done: true }, 'key', { get: key });
    const track = trackAt(3);
    track.steps[0] = track.steps[1] = repeated;
    expect(deriveNewbieTrackAdvisor(track).state).toBe('incomplete');
    expect(key).toHaveBeenCalledTimes(1);

    const broken = mock(() => {
      throw new Error('unavailable');
    });
    const failing = trackAt(2);
    Object.defineProperty(failing.steps, 1, { get: broken });
    expect(deriveNewbieTrackAdvisor(failing).state).toBe('incomplete');
    expect(broken).toHaveBeenCalledTimes(1);
    const agenda = {
      todos: [Object.defineProperty({ ...daily }, 'n', { get: broken })],
    };
    expect(deriveNewbieTrackAdvisor(trackAt(2), agenda).claims).toBeNull();
    expect(broken).toHaveBeenCalledTimes(2);
  });
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh, en } });
});
afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('zh-CN');
});

function render(child) {
  const element = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
}

const find = (part) =>
  tree.root.findByProps({ 'data-testid': 'newbie-track-advisor-' + part });
const toggle = () => act(() => find('toggle').props.onClick());

describe('新手顾问与原引导条', () => {
  test('跳步时进度条播报实际完成数，标题仍指向首个未完成步骤', () => {
    render(<NewbieTrack track={trackAt(2, [3, 5])} />);
    expect(tree.root.findByProps({ role: 'progressbar' }).props).toMatchObject({
      'aria-label': '已完成',
      'aria-valuenow': 3,
      'aria-valuemax': 5,
      'aria-valuetext': '3 / 5',
    });
    expect(tree.root.findByProps({ 'aria-label': '步骤 2 / 5' }).type).toBe(
      'section',
    );
  });

  test('丹器入门和广开山门的提示涵盖器室与开宗路线', () => {
    const track = { ...trackAt(4), target_view: 'rooms' };
    render(<NewbieTrack track={track} />);
    toggle();
    const hints = () => find('report').findAllByType('p')[0].children.join('');
    expect(hints()).toMatch(/丹室.*开炉.*器室.*祭炼/);
    render(<NewbieTrack track={trackAt(5)} />);
    expect(hints()).toMatch(/拜入宗门.*开宗收徒.*每日功课/);
  });

  test('加载中、继承引导或残缺的完成标记不会误报毕业或吞掉下一次引导', () => {
    const inherited = mock(() => trackAt(3));
    const missing = mock(() => undefined);
    const base = { goal: {}, todos: [], guide: [] };
    render(<NewbieTrack agenda={{ ...base, newbie_track: trackAt(2) }} />);
    for (const agenda of [
      null,
      undefined,
      {},
      Object.assign(
        Object.create(
          Object.defineProperty({}, 'newbie_track', { get: inherited }),
        ),
        base,
      ),
      Object.defineProperty({ ...base }, 'newbie_track', { get: missing }),
      { ...base, newbie_track: { completed: true, steps: undefined } },
      { ...base, newbie_track: { completed: true, done_count: -1 } },
      { ...base, newbie_track: { completed: true, current_key: 'enter_sect' } },
    ]) {
      render(<NewbieTrack agenda={agenda} />);
      expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
      expect(
        tree.root.findAllByProps({ className: 'wd-newbie-go' }),
      ).toHaveLength(0);
    }
    expect(inherited).not.toHaveBeenCalled();
    expect(missing).toHaveBeenCalledTimes(1);
    render(<NewbieTrack agenda={{ ...base, newbie_track: trackAt(3) }} />);
    expect(tree.root.findByType('strong').children).toEqual(['初探洞府灵韵']);
    render(<NewbieTrack agenda={base} />);
    expect(tree.root.findByProps({ role: 'status' }).children).toContain(
      '初窥大道',
    );
  });

  test('只读报告默认关闭，未展开不读快照，展开后随快照更新', () => {
    const completed = mock(() => {
      throw new Error('track already read');
    }).mockReturnValueOnce(false);
    const track = Object.defineProperty(trackAt(2, [5]), 'completed', {
      get: completed,
    });
    render(
      <NewbieTrackAdvisorPanel
        track={track}
        agenda={{ todos: [daily, stipend] }}
      />,
    );
    expect(completed).not.toHaveBeenCalled();
    const button = find('toggle');
    const region = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props['aria-expanded']).toBe(false);
    expect(region.props.hidden).toBe(true);
    toggle();
    expect(button.props['aria-expanded']).toBe(true);
    expect(region.props.hidden).toBe(false);
    expect(find('panel').findAllByType('button')).toHaveLength(1);
    expect(
      find('report')
        .findAllByType('dd')
        .map((item) => item.children.join('')),
    ).toEqual(['2 / 5', '3', '3']);
    expect(find('report').findAllByType('li')).toHaveLength(5);
    expect(
      find('report').findByProps({ 'aria-current': 'step' }).findByType('span')
        .children,
    ).toEqual(['首战后山试剑']);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('功课有 2 份奖励可领');
    expect(text).toContain('今天的宗门俸禄还没领');
    expect(completed).toHaveBeenCalledTimes(1);
    render(<NewbieTrackAdvisorPanel track={track} agenda={{ todos: [] }} />);
    expect(completed).toHaveBeenCalledTimes(1);
    expect(find('report').findAllByType('dd')[1].children).toEqual(['0']);
    render(
      <NewbieTrackAdvisorPanel track={trackAt(6)} agenda={{ todos: [] }} />,
    );
    expect(JSON.stringify(tree.toJSON())).toContain('初窥大道');
    expect(
      find('report').findAllByProps({ 'aria-current': 'step' }),
    ).toHaveLength(0);
    toggle();
    expect(region.props.hidden).toBe(true);
    expect(region.children).toHaveLength(0);
  });

  test('引导条和报告共用一次快照，折叠、换语言和父级更新不重复触发 getter', async () => {
    const track = trackAt(4);
    const view = mock(() => 'forge');
    const steps = track.steps;
    const list = mock(() => steps);
    const done = mock(() => false);
    Object.defineProperty(track, 'target_view', { get: view });
    Object.defineProperty(track, 'steps', { get: list });
    Object.defineProperty(steps[3], 'done', { get: done });
    const source = mock(() => track);
    const todos = mock(() => {
      throw new Error('offline');
    });
    const agenda = Object.defineProperties(
      {},
      { newbie_track: { get: source }, todos: { get: todos } },
    );
    const go = mock();
    render(<NewbieTrack agenda={agenda} go={go} />);
    expect(todos).not.toHaveBeenCalled();
    toggle();
    expect(JSON.stringify(tree.toJSON())).toContain('暂时无法确认宗门待领数量');
    expect(find('report').findByType('strong').children).toEqual([
      '下一目标 · 丹器入门',
    ]);
    expect(find('report').findAllByType('p')[0].children[0]).toContain('祭炼');
    toggle();
    render(
      <NewbieTrack agenda={agenda} go={go}>
        <span />
      </NewbieTrack>,
    );
    toggle();
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(find('report').findByType('strong').children[0]).toContain(
      'Next goal',
    );
    expect(go).not.toHaveBeenCalled();
    act(() =>
      tree.root.findByProps({ className: 'wd-newbie-go' }).props.onClick(),
    );
    expect(go.mock.calls).toEqual([[{ part: 'cave', view: 'forge' }]]);
    for (const getter of [source, view, list, done, todos]) {
      expect(getter).toHaveBeenCalledTimes(1);
    }
  });

  test('异常数据不会触发完成提示或提供不安全跳转，修复后恢复原引导', () => {
    render(<NewbieTrack track={trackAt(2)} />);
    const fail = mock(() => {
      throw new Error('invalid');
    });
    const agenda = Object.defineProperty({}, 'newbie_track', { get: fail });
    render(
      <NewbieTrack agenda={agenda}>
        <span>待办</span>
      </NewbieTrack>,
    );
    toggle();
    expect(JSON.stringify(tree.toJSON())).toContain('进度信息不完整');
    expect(JSON.stringify(tree.toJSON())).toContain('待办');
    expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
    expect(
      tree.root.findAllByProps({ className: 'wd-newbie-go' }),
    ).toHaveLength(0);
    expect(fail).toHaveBeenCalledTimes(1);
    const track = Object.defineProperty(trackAt(2), 'target_view', {
      get: fail,
    });
    render(<NewbieTrack track={track} />);
    expect(
      tree.root.findAllByProps({ className: 'wd-newbie-go' }),
    ).toHaveLength(0);
    expect(fail).toHaveBeenCalledTimes(2);
    render(<NewbieTrack track={trackAt(3)} />);
    expect(tree.root.findByType('strong').children).toEqual(['初探洞府灵韵']);
  });
});
