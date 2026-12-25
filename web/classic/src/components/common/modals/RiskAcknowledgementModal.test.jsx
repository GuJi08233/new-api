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
import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import '../../../test/lazyModuleMocks';

mock.module('../../../hooks/common/useIsMobile', () => ({
  useIsMobile: () => false,
}));
let pending;
let failure;
const renderBody = mock(({ content }) => {
  if (pending) throw pending.promise;
  if (failure) throw failure;
  return <article>{content}</article>;
});
mock.module('../markdown/MarkdownRenderer', () => ({ default: renderBody }));
const { default: RiskAcknowledgementModal } = await import(
  './RiskAcknowledgementModal'
);

let renderer;
const onConfirm = mock();
const onCancel = mock();
const confirm = () =>
  renderer.root.findByProps({ type: 'danger', theme: 'solid' });
const dialog = (content, visible = true) => (
  <RiskAcknowledgementModal
    visible={visible}
    markdownContent={content}
    checklist={['first', 'second']}
    requiredText='yes'
    onConfirm={onConfirm}
    onCancel={onCancel}
    cancelText='cancel'
    confirmText='confirm'
  />
);

async function open(content) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => {
    renderer = create(dialog(content), { unstable_isConcurrent: true });
  });
}

function complete() {
  act(() => {
    for (const item of renderer.root.findAllByType('checkbox')) {
      item.props.onChange({ target: { checked: true } });
    }
    renderer.root.findByType('input').props.onChange('yes');
  });
}

afterEach(() => {
  act(() => renderer.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  pending = failure = null;
  mock.restore();
  onCancel.mockClear();
  onConfirm.mockClear();
  renderBody.mockClear();
});

test('正文挂起及失败时即使已勾选并输入也不能确认，局部重试成功才放行', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  pending = Promise.withResolvers();
  await open('risk');
  complete();
  expect(renderer.root.findAllByType('progress')).toHaveLength(1);
  expect(confirm().props.disabled).toBe(true);
  confirm().props.onClick();
  await act(async () => {
    failure = new Error('offline');
    pending.reject(failure);
    pending = null;
  });
  expect(confirm().props.disabled).toBe(true);
  confirm().props.onClick();
  expect(onConfirm).not.toHaveBeenCalled();
  failure = null;
  await act(async () => {
    renderer.root.findByProps({ children: '重试' }).props.onClick();
  });
  expect(renderer.root.findByType('article').children).toEqual(['risk']);
  expect(confirm().props.disabled).toBe(false);
  confirm().props.onClick();
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('取消后旧请求返回不放行，正文变更清空此前的勾选和输入', async () => {
  pending = Promise.withResolvers();
  await open('first');
  complete();
  renderer.root.findByProps({ children: 'cancel' }).props.onClick();
  expect(onCancel).toHaveBeenCalledTimes(1);
  await act(async () => {
    renderer.update(dialog('first', false));
  });
  await act(async () => {
    pending.resolve();
    pending = null;
  });
  expect(renderer.toJSON()).toBeNull();
  await act(async () => {
    renderer.update(dialog('second'));
  });
  expect(confirm().props.disabled).toBe(true);
  complete();
  expect(confirm().props.disabled).toBe(false);
  pending = Promise.withResolvers();
  await act(async () => {
    renderer.update(dialog('third'));
  });
  expect(renderer.root.findByType('input').props.value).toBe('');
  complete();
  expect(confirm().props.disabled).toBe(true);
  expect(onConfirm).not.toHaveBeenCalled();
});

test('无正文不加载渲染器，仍需勾选全部并输入正确文字', async () => {
  await open('');
  expect(renderBody).not.toHaveBeenCalled();
  const [first, second] = renderer.root.findAllByType('checkbox');
  act(() => {
    first.props.onChange({ target: { checked: true } });
    renderer.root.findByType('input').props.onChange('yes');
  });
  expect(confirm().props.disabled).toBe(true);
  act(() => {
    second.props.onChange({ target: { checked: true } });
    renderer.root.findByType('input').props.onChange('wrong');
  });
  expect(confirm().props.disabled).toBe(true);
  complete();
  confirm().props.onClick();
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
