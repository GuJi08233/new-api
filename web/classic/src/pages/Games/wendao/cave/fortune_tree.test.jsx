import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import { WendaoContext } from '../context';
import FortuneTreeCard from './FortuneTreeCard';

const i18n = i18next.createInstance();
const today = { day: '2026-12-24', used: 0, remaining: 3, limit: 3 };
let rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function showTree(tree, submit, busy = false, state = null) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <FortuneTreeCard tree={tree} act={submit} busy={busy} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(card);
    else rendered = create(card);
  });
}

const button = () => rendered.root.findByType('button');
const receipt = () => rendered.root.findByProps({ role: 'status' });
const label = (value) =>
  rendered.root.findAll((node) => node.children.includes(value));

test('三枚灵叶按服务端次数消耗，第三摇预告、双倍回执和次日恢复同步更新', async () => {
  const submit = mock(async () => null);
  showTree(today, submit);
  expect(
    rendered.root.findByProps({ className: 'wd-ft-beads' }).children,
  ).toHaveLength(3);
  expect(label('剩余 3 / 3 次')).toHaveLength(1);
  expect(label('第 3 摇 · 金叶双倍')).toHaveLength(1);
  expect(button().children).toEqual(['摇动灵树']);
  expect(receipt().children).toHaveLength(0);

  showTree(
    {
      ...today,
      used: 2,
      remaining: 1,
      last_reward: { kind: 'herb', amount: 10 },
    },
    submit,
  );
  expect(
    rendered.root.findAllByProps({ className: 'wd-ft-leaf is-spent' }),
  ).toHaveLength(2);
  expect(label('下一摇 · 金叶双倍')).toHaveLength(1);
  expect(receipt().findByType('strong').children).toEqual(['灵草 +10']);
  await act(async () => button().props.onClick());
  expect(submit).toHaveBeenCalledWith('shake_fortune_tree', {
    expected_day: today.day,
  });

  showTree(
    {
      ...today,
      used: 3,
      remaining: 0,
      last_reward: { kind: 'stone', amount: 36, golden: true },
    },
    submit,
  );
  expect(label('金叶瑞兆 · 2× 落宝')).toHaveLength(1);
  expect(receipt().findByType('strong').children).toEqual(['灵石 +36']);
  expect(label('灵草 +10')).toHaveLength(0);
  expect(button().props.disabled).toBe(true);
  await act(async () => button().props.onClick());
  expect(submit).toHaveBeenCalledTimes(1);

  showTree({ ...today, day: '2026-12-25' }, submit);
  expect(button().props.disabled).toBe(false);
  expect(receipt().children).toHaveLength(0);
  await act(async () => button().props.onClick());
  expect(submit).toHaveBeenLastCalledWith('shake_fortune_tree', {
    expected_day: '2026-12-25',
  });
});

test('忙碌、连点与失败均不额外扣次数或虚构落宝', async () => {
  const submit = mock(async () => null);
  showTree(today, submit, true);
  expect(button().props.disabled).toBe(true);
  await act(async () => button().props.onClick());
  expect(submit).not.toHaveBeenCalled();
  showTree(today, submit);
  await act(async () => {
    const click = button().props.onClick;
    await Promise.all([click(), click()]);
  });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(receipt().children).toHaveLength(0);
  expect(label('剩余 3 / 3 次')).toHaveLength(1);
  await act(async () => button().props.onClick());
  expect(submit).toHaveBeenCalledTimes(2);
});

test.each([
  ['ore', 2, '玄铁 +2', '库房已满'],
  ['stone', 0, null, '库房已满'],
  ['exp', 0.25, '闭关修为露 · 修为 +0.25', '修为已至瓶颈'],
  ['exp', 0.999, '闭关修为露 · 修为 +0.99', '修为已至瓶颈'],
  ['exp', 0.001, '闭关修为露 · 修为 +<0.01', '修为已至瓶颈'],
  ['exp', 0, null, '修为已至瓶颈'],
])('容量不足只显示实际入账量 %s %d', (kind, amount, gain, reason) => {
  showTree(
    {
      ...today,
      used: 3,
      remaining: 0,
      last_reward: { kind, amount, golden: true, capped: true },
    },
    mock(),
  );
  const gains = receipt().findAllByType('strong');
  expect(gains.map((node) => node.children.join(''))).toEqual(
    gain ? [gain] : [],
  );
  expect(label(reason)).toHaveLength(1);
});

test('旧版主角视图缺少聚宝树时不显示操作入口', () => {
  showTree(undefined, mock());
  expect(rendered.toJSON()).toBeNull();
});

test('UTC 零点清掉旧回执，同步失败可手动刷新，只有新快照可以再次摇树', async () => {
  const submit = mock();
  const syncTravelHero = mock(async () => {});
  const midnight = Date.parse('2026-12-25T00:00:00Z') / 1000;
  const exhausted = {
    ...today,
    used: 3,
    remaining: 0,
    last_reward: { kind: 'stone', amount: 36, golden: true },
  };
  showTree(exhausted, submit, false, { now: midnight - 1, syncTravelHero });
  expect(syncTravelHero).not.toHaveBeenCalled();
  expect(button().props.disabled).toBe(true);
  expect(label('灵石 +36')).toHaveLength(1);

  const state = { now: midnight, syncTravelHero, heroState: { loading: true } };
  showTree(exhausted, submit, false, state);
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(receipt().children).toHaveLength(0);
  expect(label('金叶瑞兆 · 2× 落宝')).toHaveLength(0);
  expect(label('剩余 0 / 3 次')).toHaveLength(0);
  expect(button().props.disabled).toBe(true);
  expect(button().children).toEqual(['同步中…']);

  const failed = { ...state, now: midnight + 1, heroState: { loading: false } };
  showTree(exhausted, submit, false, failed);
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(button().children).toEqual(['刷新今日次数']);
  expect(button().props.disabled).toBe(false);
  await act(async () => button().props.onClick());
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();

  showTree({ ...today, day: '2026-12-25' }, submit, false, failed);
  expect(label('剩余 3 / 3 次')).toHaveLength(1);
  await act(async () => button().props.onClick());
  expect(submit).toHaveBeenCalledWith('shake_fortune_tree', {
    expected_day: '2026-12-25',
  });
});

test('摇树触控区不小于 44px，树身和落叶动效在轻量模式和系统减弱动效下均关闭', () => {
  const css = parse(
    readFileSync(new URL('./fortune_tree.css', import.meta.url), 'utf8'),
  );
  const animated = new Set();
  const lite = new Set();
  const reduced = new Set();
  const sizes = {};
  css.walkDecls((decl) => {
    const rule = decl.parent;
    if (
      rule.selector === '.wd-ft-shake' &&
      /^min-(width|height)$/.test(decl.prop)
    ) {
      sizes[decl.prop] = Number(decl.value.replace(/px$/, ''));
    }
    if (!decl.prop.startsWith('animation')) return;
    expect(decl.value).not.toMatch(/\binfinite\b/);
    if (decl.prop !== 'animation') return;
    for (const selector of rule.selectors) {
      if (decl.value !== 'none') animated.add(selector);
      else if (rule.parent.params === '(prefers-reduced-motion: reduce)')
        reduced.add(selector);
      else if (selector.startsWith("[data-motion='lite'] "))
        lite.add(selector.slice("[data-motion='lite'] ".length));
    }
  });
  expect(sizes['min-width']).toBeGreaterThanOrEqual(44);
  expect(sizes['min-height']).toBeGreaterThanOrEqual(44);
  expect(animated.size).toBeGreaterThan(0);
  expect(lite).toEqual(animated);
  expect(reduced).toEqual(animated);
});
