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

import React, { useMemo } from 'react';
import { Button, Select, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconArrowDown, IconArrowUp, IconDelete } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { getPluginDisplayName } from '../../../../pages/TaskPlugin/requestPluginUtils';

const { Text } = Typography;

const ChannelRequestPluginsField = ({
  value = [],
  onChange,
  instances = [],
  plugins = [],
  loading = false,
  loadFailed = false,
  disabled = false,
}) => {
  const { t, i18n } = useTranslation();
  const selectedIds = Array.isArray(value) ? value : [];

  const instanceMap = useMemo(() => {
    const map = new Map();
    instances.forEach((inst) => {
      if (inst?.id) map.set(inst.id, inst);
    });
    return map;
  }, [instances]);

  const pluginMap = useMemo(() => {
    const map = new Map();
    plugins.forEach((plugin) => {
      if (plugin?.key) map.set(plugin.key, plugin);
    });
    return map;
  }, [plugins]);

  // 排除已绑定和自动按 plugin_scope 匹配的实例
  const candidateOptions = useMemo(() => {
    return instances
      .filter(
        (inst) =>
          inst &&
          inst.id &&
          !inst.plugin_scope &&
          !selectedIds.includes(inst.id),
      )
      .map((inst) => {
        const plugin = pluginMap.get(inst.plugin);
        const pluginLabel = plugin
          ? getPluginDisplayName(plugin, i18n.language)
          : inst.plugin;
        return {
          value: inst.id,
          label: (
            <div className='flex items-center justify-between gap-2 w-full'>
              <span className='truncate'>
                {inst.name}{' '}
                <Text type='tertiary' size='small'>
                  ({pluginLabel})
                </Text>
              </span>
              {inst.enabled === false && (
                <Tag size='small' color='grey'>
                  {t('已禁用')}
                </Tag>
              )}
            </div>
          ),
          searchText: `${inst.name} ${inst.plugin} ${pluginLabel} ${inst.id}`,
        };
      });
  }, [instances, selectedIds, pluginMap, i18n.language, t]);

  const handleAdd = (id) => {
    if (!id || selectedIds.includes(id)) return;
    onChange([...selectedIds, id]);
  };

  const handleMove = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= selectedIds.length) return;
    const next = [...selectedIds];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const handleRemove = (id) => {
    onChange(selectedIds.filter((item) => item !== id));
  };

  let placeholder = t('选择要绑定的请求处理实例');
  if (loading) {
    placeholder = t('加载中...');
  } else if (loadFailed) {
    placeholder = t('暂无权限或无法加载实例列表');
  } else if (candidateOptions.length === 0) {
    placeholder = t('暂无可添加的请求处理实例');
  }

  return (
    <div className='space-y-2 my-3'>
      <div className='text-sm font-medium'>{t('请求处理插件')}</div>
      <Select
        style={{ width: '100%' }}
        value=''
        filter={(input, option) =>
          String(option.searchText || option.value || '')
            .toLowerCase()
            .includes(String(input || '').toLowerCase())
        }
        placeholder={placeholder}
        optionList={candidateOptions}
        disabled={disabled || loading || loadFailed}
        onChange={handleAdd}
      />

      {selectedIds.length > 0 && (
        <div className='space-y-1.5'>
          {selectedIds.map((id, index) => {
            const inst = instanceMap.get(id);
            const missing = !loading && !loadFailed && !inst;
            const plugin = inst ? pluginMap.get(inst.plugin) : null;
            const pluginLabel = inst
              ? plugin
                ? getPluginDisplayName(plugin, i18n.language)
                : inst.plugin
              : '';

            return (
              <div
                key={id}
                className='flex items-center justify-between gap-2 rounded-lg border border-[var(--semi-color-border)] px-3 py-2 bg-[var(--semi-color-fill-0)]'
              >
                <div className='min-w-0 flex-1 flex flex-wrap items-center gap-1.5'>
                  <Text type='tertiary' size='small'>
                    #{index + 1}
                  </Text>
                  <Text strong size='small' className='truncate'>
                    {inst?.name || id}
                  </Text>
                  {inst && (
                    <Text
                      type='tertiary'
                      size='small'
                      style={{ fontFamily: 'monospace' }}
                    >
                      ({pluginLabel})
                    </Text>
                  )}
                  {missing && (
                    <Tag size='small' color='red'>
                      {t('已删除')}
                    </Tag>
                  )}
                  {inst && inst.enabled === false && (
                    <Tag size='small' color='grey'>
                      {t('已禁用')}
                    </Tag>
                  )}
                </div>
                <Space spacing={4}>
                  <Button
                    size='small'
                    theme='borderless'
                    icon={<IconArrowUp />}
                    disabled={disabled || index === 0}
                    onClick={() => handleMove(index, -1)}
                  />
                  <Button
                    size='small'
                    theme='borderless'
                    icon={<IconArrowDown />}
                    disabled={disabled || index === selectedIds.length - 1}
                    onClick={() => handleMove(index, 1)}
                  />
                  <Button
                    size='small'
                    type='danger'
                    theme='borderless'
                    icon={<IconDelete />}
                    disabled={disabled}
                    onClick={() => handleRemove(id)}
                  />
                </Space>
              </div>
            );
          })}
        </div>
      )}

      <Text type='tertiary' size='small' className='block'>
        {t(
          '执行顺序：全局实例 → 分组实例 → 渠道绑定顺序。透传模式下跳过 outbound，但仍执行 egress。',
        )}
      </Text>
    </div>
  );
};

export default ChannelRequestPluginsField;
