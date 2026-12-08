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

import React, { useEffect, useState } from 'react';
import {
  Banner,
  Button,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Radio,
  RadioGroup,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  TextArea,
  Typography,
} from '@douyinfe/semi-ui';
import { IconPlus, IconRefresh, IconSearch } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess, timestamp2string } from '../../helpers';
import IpTag from '../../components/common/ui/IpTag';
import RiskUserState from './RiskUserState';
import {
  RISK_MAX_BAN_MINUTES,
  riskBanDurations,
  riskRelativeTime,
  riskRemainingTime,
  riskSourceLabel,
} from './riskLabels';
import useRiskFilters, { riskInteger } from './useRiskFilters';
import useRiskAssignees from './useRiskAssignees';
import { RiskBatchToolbar } from './RiskBatchModal';

// IP 封禁列表:状态与来源筛选、近 24 小时拦截次数、解除与批量解除。
const IpBans = ({ onInspect, onDisposition, onBatch, refreshKey }) => {
  const { t } = useTranslation();
  const { nameOf } = useRiskAssignees();
  const [filters, setFilters] = useRiskFilters('b', {
    keyword: '',
    status: 'active',
    source: '',
    p: 1,
  });
  const status = ['active', 'expired', 'permanent', ''].includes(filters.status)
    ? filters.status
    : 'active';
  const source = filters.source;
  const page = riskInteger(filters.p, 1, 1, 1000000);
  const [keyword, setKeyword] = useState(filters.keyword);
  const [selected, setSelected] = useState([]);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [relatedBan, setRelatedBan] = useState(null);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedItems, setRelatedItems] = useState([]);
  const [relatedStates, setRelatedStates] = useState({});

  // 批量导入弹窗状态
  const [importOpen, setImportOpen] = useState(false);
  const [importLines, setImportLines] = useState('');
  const [importDefaultReason, setImportDefaultReason] = useState('');
  const [importDuration, setImportDuration] = useState(0);
  const [importMinutes, setImportMinutes] = useState(60);
  const [importAutoBanUser, setImportAutoBanUser] = useState(false);
  const [importSaving, setImportSaving] = useState(false);
  const [importResult, setImportResult] = useState(null);

  // 批量编辑弹窗状态
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [editUpdateReason, setEditUpdateReason] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [editUpdateDuration, setEditUpdateDuration] = useState(false);
  const [editDuration, setEditDuration] = useState(0);
  const [editMinutes, setEditMinutes] = useState(60);
  const [editUpdateAutoBan, setEditUpdateAutoBan] = useState(false);
  const [editAutoBanUser, setEditAutoBanUser] = useState(false);
  const [batchEditSaving, setBatchEditSaving] = useState(false);

  const submitBatchImport = async () => {
    if (importSaving) return;
    if (!importLines.trim()) {
      showError(t('请至少输入一条 IP 或 CIDR'));
      return;
    }
    const expireMinutes =
      importDuration === 'custom' ? importMinutes : importDuration;
    if (
      importDuration === 'custom' &&
      (!Number.isInteger(importMinutes) ||
        importMinutes < 1 ||
        importMinutes > RISK_MAX_BAN_MINUTES)
    ) {
      showError(t('临时封禁时长必须为 1 到 43200 分钟'));
      return;
    }
    setImportSaving(true);
    try {
      const res = await API.post(
        '/api/risk/ip_bans/batch_import',
        {
          lines: importLines,
          default_reason: importDefaultReason.trim(),
          expire_minutes: expireMinutes,
          auto_ban_user: importAutoBanUser,
        },
        { skipErrorHandler: true },
      );
      if (!res.data.success) throw new Error(res.data.message);
      const data = res.data.data || {};
      setImportResult(data);
      if ((data.created || 0) > 0) {
        showSuccess(
          t('批量导入完成：生效 {{created}} 条，跳过 {{skipped}} 条', {
            created: data.created || 0,
            skipped: data.skipped || 0,
          }),
        );
        setReload((n) => n + 1);
      }
    } catch (e) {
      showError(e.response?.data?.message || e.message);
    } finally {
      setImportSaving(false);
    }
  };

  const submitBatchEdit = async () => {
    if (batchEditSaving || !selected.length) return;
    if (!editUpdateReason && !editUpdateDuration && !editUpdateAutoBan) {
      showError(t('请至少勾选一个要修改的字段'));
      return;
    }
    const payload = { ids: selected };
    if (editUpdateReason) {
      payload.reason = editReason.trim();
    }
    if (editUpdateDuration) {
      const expireMinutes =
        editDuration === 'custom' ? editMinutes : editDuration;
      if (
        editDuration === 'custom' &&
        (!Number.isInteger(editMinutes) ||
          editMinutes < 1 ||
          editMinutes > RISK_MAX_BAN_MINUTES)
      ) {
        showError(t('临时封禁时长必须为 1 到 43200 分钟'));
        return;
      }
      payload.expire_minutes = expireMinutes;
    }
    if (editUpdateAutoBan) {
      payload.auto_ban_user = editAutoBanUser;
    }
    setBatchEditSaving(true);
    try {
      const res = await API.put('/api/risk/ip_bans/batch', payload, {
        skipErrorHandler: true,
      });
      if (!res.data.success) throw new Error(res.data.message);
      showSuccess(
        t('已批量更新 {{count}} 条封禁记录', {
          count: res.data.data?.updated ?? selected.length,
        }),
      );
      setBatchEditOpen(false);
      setReload((n) => n + 1);
    } catch (e) {
      showError(e.response?.data?.message || e.message);
    } finally {
      setBatchEditSaving(false);
    }
  };

  const openRelatedUsers = async (ban) => {
    setRelatedBan(ban);
    setRelatedItems([]);
    setRelatedStates({});
    setRelatedLoading(true);
    try {
      const res = await API.get(`/api/risk/ip_bans/${ban.id}/users`, {
        skipErrorHandler: true,
      });
      if (!res.data.success) throw new Error(res.data.message);
      setRelatedItems(res.data.data?.items || []);
      setRelatedStates(res.data.data?.user_states || {});
    } catch (e) {
      showError(e.response?.data?.message || e.message);
    } finally {
      setRelatedLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      p: String(page),
      page_size: '20',
      keyword: filters.keyword,
    });
    if (status) params.set('status', status);
    if (source) params.set('source', source);
    setLoading(true);
    setSelected([]);
    setError('');
    API.get(`/api/risk/ip_bans?${params}`, {
      signal: controller.signal,
      skipErrorHandler: true,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (!res.data.success) throw new Error(res.data.message);
        setItems(res.data.data?.items || []);
        setTotal(res.data.data?.total || 0);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setItems([]);
          setTotal(0);
          setError(e.response?.data?.message || e.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, filters.keyword, status, source, reload, refreshKey]);
  useEffect(() => setKeyword(filters.keyword), [filters.keyword]);

  const search = () => setFilters({ keyword: keyword.trim(), p: 1 });
  const isExpired = (ban) =>
    ban.expires_at > 0 && ban.expires_at * 1000 <= Date.now();
  const columns = [
    {
      title: t('封禁目标'),
      dataIndex: 'target',
      width: 240,
      render: (value) => (
        <Space spacing={4}>
          {value.includes('/') ? (
            <Typography.Text code>{value}</Typography.Text>
          ) : (
            <IpTag ip={value} />
          )}
          <Button
            size='small'
            theme='borderless'
            onClick={() => onInspect({ type: 'ip', value })}
          >
            {t('调查')}
          </Button>
        </Space>
      ),
    },
    {
      title: t('期限'),
      dataIndex: 'expires_at',
      width: 220,
      render: (value) => {
        if (!value) return <Tag color='red'>{t('永久')}</Tag>;
        if (value * 1000 <= Date.now())
          return (
            <Space spacing={4}>
              <Tag color='grey'>{t('已过期')}</Tag>
              <Typography.Text type='tertiary' size='small'>
                {timestamp2string(value)}
              </Typography.Text>
            </Space>
          );
        return (
          <Space spacing={4}>
            <Tag color='orange'>
              {t('剩余 {{time}}', { time: riskRemainingTime(value) })}
            </Tag>
            <Typography.Text type='tertiary' size='small'>
              {timestamp2string(value)}
            </Typography.Text>
          </Space>
        );
      },
    },
    {
      title: t('近 24 小时拦截'),
      dataIndex: 'recent_hits',
      width: 130,
      render: (value) =>
        value ? (
          <Tag color='red'>{value}</Tag>
        ) : (
          <Typography.Text type='tertiary'>0</Typography.Text>
        ),
    },
    {
      title: t('连带封号'),
      dataIndex: 'auto_ban_user',
      width: 150,
      render: (value, ban) => (
        <Space spacing={4}>
          {value ? (
            <Tag color='red'>{t('已开启')}</Tag>
          ) : (
            <Typography.Text type='tertiary'>{t('未开启')}</Typography.Text>
          )}
          {ban.related_users > 0 && (
            <Button
              size='small'
              theme='borderless'
              onClick={() => openRelatedUsers(ban)}
            >
              {t('{{count}} 个账号', { count: ban.related_users })}
            </Button>
          )}
        </Space>
      ),
    },
    {
      title: t('来源'),
      dataIndex: 'source',
      width: 120,
      render: (value) => riskSourceLabel(value, t),
    },
    {
      title: t('原因'),
      dataIndex: 'reason',
      ellipsis: { showTitle: true },
      render: (value) => value || '-',
    },
    {
      title: t('添加时间'),
      dataIndex: 'created_at',
      width: 130,
      render: (value) => (
        <Typography.Text size='small' type='tertiary'>
          {t('{{time}} 前', { time: riskRelativeTime(value) })}
        </Typography.Text>
      ),
    },
    {
      title: t('操作人'),
      dataIndex: 'created_by',
      width: 90,
      render: (value) => (value > 0 ? nameOf(value) : t('自动')),
    },
    {
      title: t('操作'),
      width: 170,
      fixed: 'right',
      render: (_, ban) => (
        <Space spacing={4}>
          <Button
            size='small'
            disabled={isExpired(ban)}
            onClick={() => {
              const remainMinutes =
                ban.expires_at > 0
                  ? Math.max(
                      1,
                      Math.min(
                        43200,
                        Math.ceil((ban.expires_at - Date.now() / 1000) / 60),
                      ),
                    )
                  : 0;
              onDisposition({
                type: 'ip',
                value: ban.target,
                action: 'edit_ip_ban',
                banId: ban.id,
                initialReason: ban.reason || '',
                initialDuration: remainMinutes > 0 ? 'custom' : 0,
                initialMinutes: remainMinutes > 0 ? remainMinutes : 120,
                initialAutoBanUser: !!ban.auto_ban_user,
              });
            }}
          >
            {t('编辑')}
          </Button>
          <Button
            size='small'
            disabled={isExpired(ban)}
            onClick={() =>
              onDisposition({
                type: 'ip',
                value: ban.target,
                action: 'unban_ip',
                banId: ban.id,
              })
            }
          >
            {t('解除封禁')}
          </Button>
        </Space>
      ),
    },
  ];
  return (
    <>
      <Space wrap className='mb-3'>
        <Input
          value={keyword}
          onChange={setKeyword}
          onEnterPress={search}
          placeholder={t('搜索目标或原因')}
          style={{ width: 220 }}
          showClear
          onClear={() => setFilters({ keyword: '', p: 1 })}
          aria-label={t('搜索封禁')}
        />
        <Select
          value={status}
          onChange={(value) => setFilters({ status: value, p: 1 })}
          style={{ width: 150 }}
          aria-label={t('封禁状态')}
        >
          <Select.Option value='active'>{t('生效中')}</Select.Option>
          <Select.Option value='permanent'>{t('仅永久')}</Select.Option>
          <Select.Option value='expired'>{t('已过期')}</Select.Option>
          <Select.Option value=''>{t('全部状态')}</Select.Option>
        </Select>
        <Select
          value={source}
          onChange={(value) => setFilters({ source: value, p: 1 })}
          style={{ width: 150 }}
          aria-label={t('封禁来源')}
        >
          <Select.Option value=''>{t('全部来源')}</Select.Option>
          {[
            'manual',
            'auto_rule',
            'probe_guard',
            'probe_payload',
            'error_guard',
          ].map((value) => (
            <Select.Option key={value} value={value}>
              {riskSourceLabel(value, t)}
            </Select.Option>
          ))}
        </Select>
        <Button icon={<IconSearch />} onClick={search} aria-label={t('查询')}>
          {t('查询')}
        </Button>
        <Button
          icon={<IconRefresh />}
          onClick={() => setReload((n) => n + 1)}
          aria-label={t('刷新')}
        >
          {t('刷新')}
        </Button>
        <Button
          theme='solid'
          icon={<IconPlus />}
          aria-label={t('封禁 IP')}
          onClick={() =>
            onDisposition({
              type: 'ip',
              value: '',
              action: 'ban_ip',
              editable: true,
            })
          }
        >
          {t('封禁 IP')}
        </Button>
        <Button
          onClick={() => {
            setImportResult(null);
            setImportOpen(true);
          }}
        >
          {t('批量导入')}
        </Button>
      </Space>
      {error && <Banner type='danger' className='mb-3' description={error} />}
      <Typography.Text type='tertiary' size='small' className='block mb-2'>
        {t(
          '动态 IP 封禁不受风控总开关控制,添加后立即生效。临时封禁到期自动失效,过期记录保留 3 天后清理;封禁与解封历史可在「风控事件」中追溯。',
        )}
      </Typography.Text>
      <Table
        columns={columns}
        dataSource={items}
        loading={loading}
        rowKey='id'
        scroll={{ x: 1200 }}
        pagination={{
          currentPage: page,
          pageSize: 20,
          total,
          onPageChange: (value) => setFilters({ p: value }),
        }}
        rowSelection={{
          selectedRowKeys: selected,
          onChange: setSelected,
          getCheckboxProps: (ban) => ({ disabled: isExpired(ban) }),
        }}
        empty={t('没有符合条件的封禁记录')}
      />
      <Space wrap align='center'>
        <RiskBatchToolbar
          mode='ip_ban'
          targets={selected.map((value) => ({
            type: 'ip_ban',
            value: String(value),
          }))}
          onBatch={onBatch}
        />
        {selected.length > 0 && (
          <Button
            disabled={selected.length > 100}
            onClick={() => {
              setEditUpdateReason(false);
              setEditReason('');
              setEditUpdateDuration(false);
              setEditDuration(0);
              setEditMinutes(60);
              setEditUpdateAutoBan(false);
              setEditAutoBanUser(false);
              setBatchEditOpen(true);
            }}
          >
            {t('批量编辑')}
          </Button>
        )}
      </Space>
      <Modal
        title={t('批量导入 IP 封禁')}
        visible={importOpen}
        width={680}
        onOk={submitBatchImport}
        onCancel={() => {
          if (!importSaving) setImportOpen(false);
        }}
        okText={t('开始导入')}
        confirmLoading={importSaving}
        maskClosable={!importSaving}
        closable={!importSaving}
      >
        <Space vertical align='start' className='w-full'>
          <Typography.Text type='tertiary' size='small'>
            {t(
              '每行一条，格式为「IP 或 CIDR [可选原因]」（空格分隔），单次最多 500 行；命中管理员当前来源 IP 的行会自动跳过。',
            )}
          </Typography.Text>
          <TextArea
            value={importLines}
            onChange={setImportLines}
            rows={7}
            placeholder={
              '1.2.3.4 批量测活\n10.0.0.0/24\n2001:db8::/64 恶意扫描'
            }
            disabled={importSaving}
          />
          <Input
            value={importDefaultReason}
            onChange={setImportDefaultReason}
            maxLength={512}
            placeholder={t('默认封禁原因（可选，行内未填原因时生效）')}
            disabled={importSaving}
          />
          <Typography.Text>{t('封禁期限')}</Typography.Text>
          <RadioGroup
            type='button'
            value={importDuration}
            onChange={(event) => setImportDuration(event.target.value)}
            disabled={importSaving}
          >
            {riskBanDurations.map((preset) => (
              <Radio key={preset.minutes} value={preset.minutes}>
                {t(preset.label)}
              </Radio>
            ))}
            <Radio value='custom'>{t('自定义')}</Radio>
          </RadioGroup>
          {importDuration === 'custom' && (
            <InputNumber
              value={importMinutes}
              onChange={setImportMinutes}
              min={1}
              max={RISK_MAX_BAN_MINUTES}
              suffix={t('分钟')}
              disabled={importSaving}
            />
          )}
          <Space>
            <Switch
              checked={importAutoBanUser}
              onChange={setImportAutoBanUser}
              disabled={importSaving}
            />
            <Typography.Text>
              {t(
                '连带自动禁用命中该封禁的普通账号（豁免白名单、公开密钥账号与管理员）',
              )}
            </Typography.Text>
          </Space>
          {importResult && (
            <Space vertical align='start' className='w-full mt-2'>
              <Space wrap>
                <Tag color='green'>
                  {t('生效 {{count}} 条', { count: importResult.created || 0 })}
                </Tag>
                <Tag color='grey'>
                  {t('跳过 {{count}} 条', { count: importResult.skipped || 0 })}
                </Tag>
                <Tag
                  color={(importResult.invalid || []).length ? 'red' : 'grey'}
                >
                  {t('无效 {{count}} 行', {
                    count: (importResult.invalid || []).length,
                  })}
                </Tag>
              </Space>
              {(importResult.invalid || []).length > 0 && (
                <Table
                  className='w-full'
                  size='small'
                  pagination={{ pageSize: 5 }}
                  rowKey={(row) => `${row.line_number}:${row.content}`}
                  dataSource={importResult.invalid}
                  columns={[
                    {
                      title: t('行号'),
                      dataIndex: 'line_number',
                      width: 70,
                    },
                    {
                      title: t('内容'),
                      dataIndex: 'content',
                      ellipsis: true,
                    },
                    {
                      title: t('说明'),
                      dataIndex: 'message',
                    },
                  ]}
                />
              )}
            </Space>
          )}
        </Space>
      </Modal>
      <Modal
        title={t('批量编辑 IP 封禁（{{count}} 条）', {
          count: selected.length,
        })}
        visible={batchEditOpen}
        width={560}
        onOk={submitBatchEdit}
        onCancel={() => {
          if (!batchEditSaving) setBatchEditOpen(false);
        }}
        okText={t('保存修改')}
        confirmLoading={batchEditSaving}
        maskClosable={!batchEditSaving}
        closable={!batchEditSaving}
      >
        <Space vertical align='start' className='w-full'>
          <Typography.Text type='tertiary' size='small'>
            {t('仅勾选的字段会被批量覆盖，未勾选字段保持各条记录原值不变。')}
          </Typography.Text>
          <Checkbox
            checked={editUpdateReason}
            onChange={(e) => setEditUpdateReason(e.target.checked)}
            disabled={batchEditSaving}
          >
            {t('统一修改封禁原因')}
          </Checkbox>
          {editUpdateReason && (
            <TextArea
              value={editReason}
              onChange={setEditReason}
              rows={2}
              maxCount={512}
              placeholder={t('填写新的封禁原因（留空则清空原原因）')}
              disabled={batchEditSaving}
            />
          )}
          <Checkbox
            checked={editUpdateDuration}
            onChange={(e) => setEditUpdateDuration(e.target.checked)}
            disabled={batchEditSaving}
          >
            {t('统一修改封禁期限')}
          </Checkbox>
          {editUpdateDuration && (
            <Space vertical align='start' className='w-full'>
              <RadioGroup
                type='button'
                value={editDuration}
                onChange={(event) => setEditDuration(event.target.value)}
                disabled={batchEditSaving}
              >
                {riskBanDurations.map((preset) => (
                  <Radio key={preset.minutes} value={preset.minutes}>
                    {t(preset.label)}
                  </Radio>
                ))}
                <Radio value='custom'>{t('自定义')}</Radio>
              </RadioGroup>
              {editDuration === 'custom' && (
                <InputNumber
                  value={editMinutes}
                  onChange={setEditMinutes}
                  min={1}
                  max={RISK_MAX_BAN_MINUTES}
                  suffix={t('分钟')}
                  disabled={batchEditSaving}
                />
              )}
            </Space>
          )}
          <Checkbox
            checked={editUpdateAutoBan}
            onChange={(e) => setEditUpdateAutoBan(e.target.checked)}
            disabled={batchEditSaving}
          >
            {t('统一修改连带封号开关')}
          </Checkbox>
          {editUpdateAutoBan && (
            <Space>
              <Switch
                checked={editAutoBanUser}
                onChange={setEditAutoBanUser}
                disabled={batchEditSaving}
              />
              <Typography.Text>
                {editAutoBanUser
                  ? t('开启连带自动禁用')
                  : t('关闭连带自动禁用')}
              </Typography.Text>
            </Space>
          )}
        </Space>
      </Modal>
      <Modal
        title={
          relatedBan
            ? t('IP 封禁连带禁用的账号 — {{target}}', {
                target: relatedBan.target,
              })
            : ''
        }
        visible={!!relatedBan}
        onCancel={() => setRelatedBan(null)}
        footer={null}
        width={760}
      >
        <Table
          loading={relatedLoading}
          dataSource={relatedItems}
          rowKey='user_id'
          pagination={false}
          empty={t('暂无关联禁用账号')}
          columns={[
            {
              title: t('用户'),
              dataIndex: 'username',
              render: (v, row) => (
                <Space>
                  <Typography.Text>
                    {v || '-'} (#{row.user_id})
                  </Typography.Text>
                  <RiskUserState state={relatedStates[row.user_id]} />
                </Space>
              ),
            },
            {
              title: t('命中 IP'),
              dataIndex: 'banned_ip',
              width: 150,
              render: (v) => (v ? <IpTag ip={v} /> : '-'),
            },
            {
              title: t('关联时间'),
              dataIndex: 'banned_at',
              width: 170,
              render: (v) => (v ? timestamp2string(v) : '-'),
            },
            {
              title: t('操作'),
              width: 150,
              render: (_, row) => (
                <Space>
                  <Button
                    size='small'
                    onClick={() => {
                      setRelatedBan(null);
                      onInspect({ type: 'user', value: String(row.user_id) });
                    }}
                  >
                    {t('调查')}
                  </Button>
                  {relatedStates[row.user_id]?.can_enable && (
                    <Button
                      size='small'
                      onClick={() => {
                        setRelatedBan(null);
                        onDisposition({
                          type: 'user',
                          value: String(row.user_id),
                          label: row.username,
                          action: 'enable',
                        });
                      }}
                    >
                      {t('启用用户')}
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Modal>
    </>
  );
};

export default IpBans;
