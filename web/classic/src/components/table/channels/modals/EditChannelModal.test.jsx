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
import { afterEach, expect, mock, test } from 'bun:test';

import { formApi } from '../../../../test/lazyModuleMocks';
import * as realConstants from '../../../../constants';

mock.module('../../../../hooks/common/useIsMobile', () => ({
  useIsMobile: () => true,
}));
mock.module('../../../../constants', () => ({
  ...realConstants,
  CHANNEL_OPTIONS: [],
  MODEL_FETCHABLE_CHANNEL_TYPES: new Set(),
}));
const put = mock(async () => ({ data: { success: true } }));
mock.module('../../../../helpers', () => ({
  API: {
    get: async (path) => {
      const id = path.match(/^\/api\/channel\/(\d+)$/)?.[1];
      const data = id
        ? {
            id: Number(id),
            type: 1,
            name: 'channel-' + id,
            models: 'model',
            group: 'default',
            param_override: '{"channel":' + id + '}',
            model_mapping: '',
            base_url: '',
          }
        : [];
      return { data: { success: true, data } };
    },
    put,
  },
  showInfo: mock(),
  showSuccess: mock(),
  showError: mock(),
  verifyJSON: () => true,
  getChannelModels: () => ['model'],
  copy: mock(),
  getChannelIcon: () => null,
  getModelCategories: () => ({}),
  selectFilter: mock(),
}));
mock.module('../../../../helpers/token', () => ({
  parseChannelConnectionString: mock(),
}));
mock.module('../../../../services/secureVerification', () => ({
  createApiCalls: {},
}));
mock.module('../../../../pages/TaskPlugin/requestPluginUtils', () => ({
  isPluginTask: () => false,
}));
for (const name of [
  './ModelSelectModal',
  './SingleModelSelectModal',
  './OllamaModelModal',
  './CodexOAuthModal',
  './ClientHeaderPresetDropdown',
  './ChannelRequestPluginsField',
  './StatusCodeRiskGuardModal',
  '../../../common/ui/ChannelKeyDisplay',
  '../../../common/ui/JSONEditor',
]) {
  mock.module(name, () => ({ default: () => null }));
}

const originalStorage = globalThis.localStorage;
let pending;
const fetchSnapshot = mock();
const mounted = mock();
const started = mock();
function Child(props) {
  started();
  if (pending) throw pending.promise;
  return <LoadedChild {...props} />;
}

function LoadedChild(props) {
  React.useEffect(() => {
    mounted(props);
    if (props.channelId !== undefined) fetchSnapshot(props.channelId);
  }, []);
  return <dialog {...props} />;
}
mock.module('./ParamOverrideEditorModal', () => ({ default: Child }));
mock.module('./ChannelRequestCaptureModal', () => ({ default: Child }));
const { default: EditChannelModal } = await import('./EditChannelModal');

let renderer;
const handleClose = mock();
const refresh = mock();
const editor = (id, visible = true) => (
  <EditChannelModal
    visible={visible}
    editingChannel={{ id }}
    handleClose={handleClose}
    refresh={refresh}
  />
);
afterEach(() => {
  act(() => renderer?.unmount());
  globalThis.localStorage = originalStorage;
  started.mockClear();
  mounted.mockClear();
  fetchSnapshot.mockClear();
  put.mockClear();
  handleClose.mockClear();
});

for (const action of ['可视化编辑', '录制真实请求']) {
  for (const scenario of [
    '取消',
    '关闭后编辑另一条',
    '直接切换',
    '关闭后再次新增',
    '成功提交',
  ]) {
    test(`${action}加载中执行「${scenario}」，迟到内容不能挂载或修改其他渠道`, async () => {
      const id = scenario === '关闭后再次新增' ? undefined : 1;
      globalThis.localStorage = { getItem: () => null };
      formApi.reset();
      pending = Promise.withResolvers();
      await act(async () => {
        renderer = create(editor(id));
      });
      const openChild = async () => {
        await act(async () => {
          renderer.root.findByProps({ children: action }).props.onClick();
        });
      };
      expect(started).not.toHaveBeenCalled();
      await openChild();
      expect(started).toHaveBeenCalled();
      expect(renderer.root.findAllByType('dialog')).toHaveLength(0);
      if (scenario === '成功提交') {
        await act(async () => {
          await renderer.root.findByType('form').props.onSubmit();
        });
        expect(put).toHaveBeenCalledTimes(1);
        expect(handleClose).toHaveBeenCalledTimes(1);
      } else if (scenario !== '直接切换') {
        if (scenario !== '关闭后再次新增') {
          act(() => renderer.root.findByType('sheet').props.onCancel());
          expect(handleClose).toHaveBeenCalledTimes(1);
        }
        await act(async () => {
          renderer.update(editor(id, false));
        });
      }
      const switchChannel =
        scenario === '关闭后编辑另一条' || scenario === '直接切换';
      if (switchChannel || id === undefined) {
        await act(async () => {
          renderer.update(editor(switchChannel ? 2 : undefined));
        });
      }
      const draft = formApi.getValue('param_override');
      await act(async () => {
        pending.resolve();
        pending = null;
      });
      expect(mounted).not.toHaveBeenCalled();
      expect(fetchSnapshot).not.toHaveBeenCalled();
      expect(formApi.getValue('param_override')).toBe(draft);
      if (!switchChannel) return;
      await openChild();
      expect(mounted).toHaveBeenCalledTimes(1);
      const child = renderer.root.findByType('dialog');
      if (action === '可视化编辑') {
        expect(child.props.value).toBe('{"channel":2}');
        act(() => child.props.onSave('{"updated":true}'));
        expect(formApi.getValue('param_override')).toBe('{"updated":true}');
        expect(renderer.root.findAllByType('dialog')).toHaveLength(0);
      } else {
        expect(fetchSnapshot).toHaveBeenCalledTimes(1);
        expect(fetchSnapshot).toHaveBeenCalledWith(2);
      }
    });
  }
}
