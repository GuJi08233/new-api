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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Empty,
  Modal,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from '@douyinfe/semi-ui';
import {
  IconArrowDown,
  IconArrowUp,
  IconDelete,
  IconEdit,
  IconPlus,
  IconRefresh,
} from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import TaskPluginIcon from './TaskPluginIcon';
import RequestPluginInstanceModal from './RequestPluginInstanceModal';
import {
  getPluginDisplayName,
  isPluginTransform,
} from './requestPluginUtils';

const { Text } = Typography;

const RequestPluginInstances = ({ refreshKey }) => {
  const { t, i18n } = useTranslation();
  const [instances, setInstances] = useState([]);
  const [plugins, setPlugins] = useState([]);
  const [groupOptions, setGroupOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingInstance, setEditingInstance] = useState(null);
  const [modalError, setModalError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [instRes, optRes, groupRes] = await Promise.all([
        API.get('/api/request_plugin/instances', { skipErrorHandler: true }),
        API.get('/api/task_plugin_options', { skipErrorHandler: true }),
        API.get('/api/group/', { skipErrorHandler: true }).catch(() => null),
      ]);

      if (instRes?.data?.success) {
        const list = instRes.data.data?.instances || [];
        setInstances(Array.isArray(list) ? list : []);
      } else if (instRes?.data?.message) {
        showError(instRes.data.message);
      }

      if (optRes?.data?.success) {
        const allPlugins = Array.isArray(optRes.data.data)
          ? optRes.data.data
          : [];
        setPlugins(allPlugins.filter(isPluginTransform));
      }

      if (groupRes?.data?.success && Array.isArray(groupRes.data.data)) {
        setGroupOptions(
          groupRes.data.data.map((group) => ({
            label: group,
            value: group,
          })),
        );
      }
    } catch (error) {
      showError(error?.response?.data?.message || error?.message || t('加载失败'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const pluginMap = useMemo(() => {
    const map = new Map();
    plugins.forEach((p) => {
      if (p?.key) map.set(p.key, p);
    });
    return map;
  }, [plugins]);

  const persistInstances = async (nextInstances, options = {}) => {
    const { fromModal = false, successText = t('保存成功') } = options;
    setSaving(true);
    if (fromModal) setModalError('');
    try {
      const res = await API.put(
        '/api/request_plugin/instances',
        { instances: nextInstances },
        { skipErrorHandler: true },
      );
      if (res.data?.success) {
        const saved = res.data.data?.instances;
        setInstances(Array.isArray(saved) ? saved : nextInstances);
        showSuccess(successText);
        if (fromModal) {
          setModalVisible(false);
          setEditingInstance(null);
          setModalError('');
        }
        return true;
      }
      const msg = res.data?.message || t('保存失败');
      if (fromModal) {
        setModalError(msg);
      } else {
        showError(msg);
      }
      return false;
    } catch (error) {
      const msg =
        error?.response?.data?.message || error?.message || t('保存失败');
      if (fromModal) {
        setModalError(msg);
      } else {
        showError(msg);
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (record, checked) => {
    const next = instances.map((item) =>
      item.id === record.id ? { ...item, enabled: checked } : item,
    );
    await persistInstances(next, {
      successText: checked ? t('已启用') : t('已停用'),
    });
  };

  const handleMove = async (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= instances.length) return;
    const next = [...instances];
    [next[index], next[target]] = [next[target], next[index]];
    await persistInstances(next, { successText: t('顺序已更新') });
  };

  const handleDelete = (record) => {
    Modal.confirm({
      title: t('确定删除实例「{{name}}」？', {
        name: record.name || record.id,
      }),
      content: t('删除后已绑定该实例的渠道将自动跳过它。'),
      okText: t('删除'),
      okButtonProps: { type: 'danger' },
      onOk: async () => {
        const next = instances.filter((item) => item.id !== record.id);
        await persistInstances(next, { successText: t('删除成功') });
      },
    });
  };

  const openCreateModal = () => {
    setEditingInstance(null);
    setModalError('');
    setModalVisible(true);
  };

  const openEditModal = (record) => {
    setEditingInstance(record);
    setModalError('');
    setModalVisible(true);
  };

  const handleModalSave = async (draft) => {
    let next;
    if (editingInstance?.id) {
      next = instances.map((item) =>
        item.id === editingInstance.id ? draft : item,
      );
    } else {
      next = [...instances, draft];
    }
    await persistInstances(next, { fromModal: true });
  };

  const renderScope = (record) => {
    const tags = [];
    if (record.plugin_scope) {
      tags.push(
        <Tag key='plugin_scope' color='purple'>
          {t('插件推荐范围')}
        </Tag>,
      );
    } else if (record.global) {
      tags.push(
        <Tag key='global' color='blue'>
          {t('全局生效')}
        </Tag>,
      );
    } else if (Array.isArray(record.groups) && record.groups.length > 0) {
      tags.push(
        <Tag key='groups' color='cyan'>
          {t('分组：{{groups}}', { groups: record.groups.join(', ') })}
        </Tag>,
      );
    } else {
      tags.push(
        <Tag key='channel' color='grey'>
          {t('仅渠道绑定')}
        </Tag>,
      );
    }

    if (!record.plugin_scope) {
      if (Array.isArray(record.models) && record.models.length > 0) {
        const preview =
          record.models.length <= 2
            ? record.models.join(', ')
            : `${record.models.slice(0, 2).join(', ')} +${record.models.length - 2}`;
        tags.push(
          <Tooltip key='models' content={record.models.join(', ')}>
            <Tag color='indigo'>{t('模型：{{models}}', { models: preview })}</Tag>
          </Tooltip>,
        );
      } else {
        tags.push(
          <Tag key='all_models' color='white'>
            {t('所有模型')}
          </Tag>,
        );
      }
    }

    return <Space wrap>{tags}</Space>;
  };

  const columns = [
    {
      title: t('顺序'),
      key: 'order',
      width: 100,
      render: (_, __, index) => (
        <Space spacing={4}>
          <Text type='tertiary' size='small' className='w-5 inline-block'>
            #{index + 1}
          </Text>
          <Button
            size='small'
            theme='borderless'
            icon={<IconArrowUp />}
            disabled={saving || index === 0}
            onClick={() => handleMove(index, -1)}
          />
          <Button
            size='small'
            theme='borderless'
            icon={<IconArrowDown />}
            disabled={saving || index === instances.length - 1}
            onClick={() => handleMove(index, 1)}
          />
        </Space>
      ),
    },
    {
      title: t('实例名称'),
      key: 'name',
      render: (_, record) => (
        <div className='min-w-0'>
          <div className='flex flex-wrap items-center gap-1.5'>
            <span className='font-medium'>{record.name}</span>
            {record.disable_fetch && (
              <Tooltip content={t('已禁用 utils.fetch 网络请求')}>
                <Tag size='small' color='amber'>
                  {t('已禁用网络')}
                </Tag>
              </Tooltip>
            )}
          </div>
          <Text
            type='tertiary'
            size='small'
            style={{ fontFamily: 'monospace' }}
          >
            {record.id}
          </Text>
        </div>
      ),
    },
    {
      title: t('所属插件'),
      key: 'plugin',
      render: (_, record) => {
        const plugin = pluginMap.get(record.plugin);
        const displayName = plugin
          ? getPluginDisplayName(plugin, i18n.language)
          : record.plugin;
        return (
          <div className='flex items-center gap-2 min-w-0'>
            <TaskPluginIcon
              pluginKey={record.plugin}
              name={displayName}
              icon={plugin?.icon}
              hasIcon={plugin?.has_icon}
              size={24}
            />
            <div className='min-w-0'>
              <div className='flex flex-wrap items-center gap-1'>
                <span className='font-medium text-sm'>{displayName}</span>
                {!plugin && (
                  <Tag size='small' color='amber'>
                    {t('插件未启用或未安装')}
                  </Tag>
                )}
              </div>
              <Text
                type='tertiary'
                size='small'
                style={{ fontFamily: 'monospace' }}
              >
                {record.plugin}
              </Text>
            </div>
          </div>
        );
      },
    },
    {
      title: t('生效范围'),
      key: 'scope',
      render: (_, record) => renderScope(record),
    },
    {
      title: t('启用'),
      key: 'enabled',
      width: 90,
      render: (_, record) => (
        <Switch
          checked={record.enabled !== false}
          disabled={saving}
          onChange={(checked) => handleToggleEnabled(record, checked)}
        />
      ),
    },
    {
      title: t('操作'),
      key: 'actions',
      width: 150,
      render: (_, record) => (
        <Space>
          <Button
            size='small'
            icon={<IconEdit />}
            disabled={saving}
            onClick={() => openEditModal(record)}
          >
            {t('编辑')}
          </Button>
          <Button
            size='small'
            type='danger'
            icon={<IconDelete />}
            disabled={saving}
            onClick={() => handleDelete(record)}
          >
            {t('删除')}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className='space-y-4'>
      <Card bodyStyle={{ padding: 16 }}>
        <div className='flex flex-col md:flex-row md:items-center gap-3 justify-between'>
          <div>
            <div className='font-medium'>{t('请求处理实例')}</div>
            <Text type='tertiary' size='small'>
              {t(
                '按列表顺序执行：全局实例 → 分组实例 → 渠道绑定顺序。新实例默认不全局生效，可在渠道高级设置中按需绑定。',
              )}
            </Text>
          </div>
          <Space>
            <Button icon={<IconRefresh />} onClick={loadData} loading={loading}>
              {t('刷新')}
            </Button>
            <Button
              theme='solid'
              icon={<IconPlus />}
              onClick={openCreateModal}
              disabled={plugins.length === 0 && !loading}
            >
              {t('新增实例')}
            </Button>
          </Space>
        </div>
      </Card>

      <Table
        rowKey='id'
        columns={columns}
        dataSource={instances}
        loading={loading}
        pagination={false}
        empty={
          <Empty
            description={
              plugins.length === 0
                ? t('暂无已启用的请求处理插件，请先在「已安装插件」中上传并启用')
                : t('暂无请求处理实例，点击「新增实例」开始配置')
            }
          />
        }
      />

      <RequestPluginInstanceModal
        visible={modalVisible}
        instance={editingInstance}
        plugins={plugins}
        groupOptions={groupOptions}
        saving={saving}
        serverError={modalError}
        onCancel={() => {
          if (saving) return;
          setModalVisible(false);
          setEditingInstance(null);
          setModalError('');
        }}
        onSave={handleModalSave}
      />
    </div>
  );
};

export default RequestPluginInstances;
