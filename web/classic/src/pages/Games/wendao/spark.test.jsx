import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import { WendaoContext } from './context';
import SparkCard from './SparkCard';

const i18n = i18next.createInstance();
const spark = {
  id: '41',
  kind: 'immortal',
  expires_at: 1900,
  remaining: 2,
  limit: 6,
};
let renderer;

beforeAll(async () => {
  await i18n.init({
    resources: { 'zh-CN': zhCN },
    lng: 'zh-CN',
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

function render(props, now = 100) {
  const ui = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ now }}>
        <SparkCard {...props} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (renderer) renderer.update(ui);
    else renderer = create(ui);
  });
  return renderer.root.findAllByType('button');
}

test('无灵光和到期瞬间隐藏，有效期内显示主题、今日余次与三个选项', () => {
  render({});
  expect(renderer.toJSON()).toBeNull();
  const buttons = render({ spark });
  expect(buttons).toHaveLength(3);
  const text = JSON.stringify(renderer.toJSON());
  for (const label of [
    '灵光一闪',
    '云游散仙问心',
    '今日余次 2/6',
    '剩 30 分钟',
    '稳取物资',
    '萃取器魂',
    '70% 暴击',
  ]) {
    expect(text).toContain(label);
  }
  render({ spark }, spark.expires_at);
  expect(renderer.toJSON()).toBeNull();
});

for (const [choice, loot, expected] of [
  [0, { stone: 60, herb: 30, ore: 20 }, '收获灵石 +60 · 灵草 +30 · 玄铁 +20'],
  [1, { essence: 5, exp: 25 }, '萃取成功 · 器魂 +5 · 修为 +25'],
  [1, { essence: 5 }, '器魂 +5 · 修为已圆满'],
  [2, { stone: 120, essence: 10 }, '暴击！灵石 +120 · 器魂 +10'],
  [2, { stone: 30 }, '保底收获 · 灵石 +30'],
]) {
  test(`选项 ${choice} 只发送一次并提示${expected}`, async () => {
    const send = mock(async () => ({
      hero: {},
      events: [
        { k: 'hero_layer', n: 1 },
        { k: 'hero_spark', s: spark.kind, n: choice, ...loot },
      ],
    }));
    const notify = mock();
    const buttons = render({ spark, act: send, notify });
    await act(async () => {
      const pending = buttons[choice].props.onClick();
      await buttons[(choice + 1) % 3].props.onClick();
      await pending;
    });
    expect(send.mock.calls).toEqual([
      ['claim_spark', { spark_id: '41', choice }],
    ]);
    expect(notify.mock.calls).toEqual([[expected, 'success']]);
  });
}

test('忙碌时禁用，领取失败不误报奖励，允许再次点击', async () => {
  const send = mock(async () => null);
  const notify = mock();
  const props = { spark, act: send, notify };
  expect(render({ ...props, busy: true }).every((b) => b.props.disabled)).toBe(
    true,
  );
  const [safe] = render(props);
  await act(async () => {
    await safe.props.onClick();
    await safe.props.onClick();
  });
  expect(send).toHaveBeenCalledTimes(2);
  expect(notify).not.toHaveBeenCalled();
  expect(renderer.root.findAllByType('button')).toHaveLength(3);
});
