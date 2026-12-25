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
import { beforeAll, expect, mock, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceMentorPanel from './AllianceMentorPanel';

const i18n = createInstance();
const day = '2027-01-05';
const mentor = {
  day,
  posted: false,
  learned: false,
  postable: true,
  learnable: true,
  posts: [{ user_id: 2, element: 0, learners: 3 }],
  generates: [2, 3, 1, 4, 0],
  taught_today: 0,
  total_taught: 5,
  reward: {
    stone: 80,
    herb: 20,
    ore: 12,
    essence: 4,
    contribution: 6,
    bonus_pct: 0,
  },
  bonus_reward: {
    stone: 108,
    herb: 27,
    ore: 16,
    essence: 5,
    contribution: 8,
    bonus_pct: 35,
  },
};
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});
const panel = (props) => (
  <I18nextProvider i18n={i18n}>
    <AllianceMentorPanel
      allianceId={7}
      self={1}
      names={{ 2: '云岫' }}
      utcDay={day}
      {...props}
    />
  </I18nextProvider>
);

test('旧页面隐藏演武台，空墙可以发布金系心法，自己帖不可参悟', () => {
  const onAction = mock();
  const rendered = create(panel({}));
  try {
    expect(rendered.toJSON()).toBeNull();
    rendered.update(
      panel({ mentor: { ...mentor, posts: [], learnable: false }, onAction }),
    );
    expect(JSON.stringify(rendered.toJSON())).toContain('今日尚无心法帖');
    const [post, learn] = rendered.root.findAllByProps({
      className: 'sc-mentor-action',
    });
    expect(post.props.disabled).toBe(false);
    expect(learn.props.disabled).toBe(true);
    post.props.onClick();
    expect(onAction).toHaveBeenCalledWith('mentor_post', {
      expected_alliance_id: 7,
      expected_day: day,
      element: 0,
    });
    rendered.update(
      panel({
        mentor: {
          ...mentor,
          posted: true,
          posts: [{ user_id: 1, element: 0, learners: 2 }],
          taught_today: 2,
          feedback: { stone: 47, herb: 9 },
        },
      }),
    );
    expect(
      rendered.root.findByType('li').findByType('button').props.disabled,
    ).toBe(true);
    expect(
      rendered.root
        .findAllByProps({ className: 'sc-mentor-action' })
        .every((b) => b.props.disabled),
    ).toBe(true);
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('今日授业 2 次 · 累计 5 次');
    expect(text).toContain('已收回礼 · 灵石 +47 · 灵草 +9');
  } finally {
    rendered.unmount();
  }
});

test('传功五行生参悟五行才预览顿悟，提交所选同门和五行，实收以服务器为准', () => {
  const onAction = mock();
  const rendered = create(panel({ mentor, onAction }));
  try {
    const learn = () =>
      rendered.root.findAllByProps({ className: 'sc-mentor-action' })[1];
    const pick = (element) =>
      act(() =>
        rendered.root.findByProps({ 'data-element': element }).props.onClick(),
      );
    expect(learn().props.disabled).toBe(true);
    act(() =>
      rendered.root.findByType('li').findByType('button').props.onClick(),
    );
    pick(1);
    expect(JSON.stringify(rendered.toJSON())).not.toContain('相生顿悟');
    expect(JSON.stringify(rendered.toJSON())).toContain('器魂 +4 · 盟贡 +6');
    pick(2);
    expect(JSON.stringify(rendered.toJSON())).toContain('相生顿悟 +35%');
    expect(JSON.stringify(rendered.toJSON())).toContain('灵石 +108 · 灵草 +27');
    expect(learn().props.disabled).toBe(false);
    learn().props.onClick();
    expect(onAction).toHaveBeenCalledWith('mentor_learn', {
      element: 2,
      target_user_id: 2,
      expected_day: day,
      expected_alliance_id: 7,
    });
    for (const change of [
      { stock_full: true },
      { learnable: false },
      { posts: [] },
      { learned: true, gain: { ...mentor.bonus_reward, stone: 1 } },
    ]) {
      rendered.update(panel({ mentor: { ...mentor, ...change }, onAction }));
      expect(learn().props.disabled).toBe(true);
    }
    expect(JSON.stringify(rendered.toJSON())).toContain('灵石 +1 · 灵草 +27');
    expect(JSON.stringify(rendered.toJSON())).toContain('今日已参悟');
    rendered.update(panel({ mentor, busy: true, onAction }));
    expect(
      rendered.root
        .findAllByType('button')
        .every((button) => button.props.disabled),
    ).toBe(true);
  } finally {
    rendered.unmount();
  }
});

test('跨日先隐藏旧帖，忙碌结束后只刷新一次，回拨时不开放操作', () => {
  const onRefresh = mock();
  const rendered = create(panel({ mentor, onRefresh }));
  try {
    const next = { mentor, utcDay: '2027-01-06', onRefresh };
    act(() => rendered.update(panel({ ...next, busy: true })));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(JSON.stringify(rendered.toJSON())).not.toContain('云岫');
    act(() => rendered.update(panel(next)));
    act(() => rendered.update(panel({ ...next, busy: true })));
    act(() => rendered.update(panel(next)));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() =>
      rendered.update(
        panel({ mentor: { ...mentor, locked: true }, onRefresh }),
      ),
    );
    expect(rendered.root.findAllByType('button')).toHaveLength(1);
    rendered.root.findByProps({ 'aria-label': '刷新传功墙' }).props.onClick();
    expect(onRefresh).toHaveBeenCalledTimes(2);
  } finally {
    rendered.unmount();
  }
});
