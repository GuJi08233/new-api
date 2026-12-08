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

import React, { useState } from 'react';
import {
  Banner,
  Button,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  RadioGroup,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess, timestamp2string } from '../../helpers';
import { RISK_MAX_BAN_MINUTES, riskBanDurations } from './riskLabels';

const { Text } = Typography;

const MAX_GITHUB_AGE_SECONDS = 10 * 365 * 24 * 3600;

const UNIT_MULTIPLIERS = {
  days: 86400,
  hours: 3600,
  seconds: 1,
};

const formatAgeText = (seconds, t) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return `0${t('秒')}`;
  if (seconds >= 86400) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    return hours > 0
      ? t('{{days}} 天 {{hours}} 小时', { days, hours })
      : t('{{days}} 天', { days });
  }
  if (seconds >= 3600) {
    return t('{{hours}} 小时', { hours: Math.floor(seconds / 3600) });
  }
  return t('{{seconds}} 秒', { seconds });
};

export default function RiskGitHubAgeBanModal({ visible, onClose, onApplied }) {
  const { t } = useTranslation();
  const [ageAmount, setAgeAmount] = useState(30);
  const [ageUnit, setAgeUnit] = useState('days');
  const [userIdStart, setUserIdStart] = useState(null);
  const [userIdEnd, setUserIdEnd] = useState(null);
  const [duration, setDuration] = useState(0);
  const [minutes, setMinutes] = useState(1440);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);

  const minAgeSeconds = Math.floor(
    (Number(ageAmount) || 0) * (UNIT_MULTIPLIERS[ageUnit] || 86400),
  );
  const banMinutes = duration === 'custom' ? minutes : duration;
  const customInvalid =
    duration === 'custom' &&
    (!Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > RISK_MAX_BAN_MINUTES);

  const validateCommon = () => {
    if (minAgeSeconds < 1 || minAgeSeconds > MAX_GITHUB_AGE_SECONDS) {
      setError(t('最小注册时长必须大于 0 且不超过 10 年'));
      return false;
    }
    if (customInvalid) {
      setError(t('临时封禁时长必须为 1 到 43200 分钟'));
      return false;
    }
    if (userIdStart && userIdEnd && userIdEnd < userIdStart) {
      setError(t('用户 ID 范围无效'));
      return false;
    }
    return true;
  };

  const runPreview = async () => {
    if (loading || executing) return;
    setError('');
    if (!validateCommon()) return;
    setLoading(true);
    try {
      const payload = {
        minimum_age_seconds: minAgeSeconds,
        expire_minutes: banMinutes,
        reason: reason.trim(),
        dry_run: true,
      };
      if (userIdStart > 0) payload.user_id_start = userIdStart;
      if (userIdEnd > 0) payload.user_id_end = userIdEnd;
      const res = await API.post('/api/risk/github_age_ban', payload, {
        skipErrorHandler: true,
      });
      if (!res.data.success) throw new Error(res.data.message);
      const data = res.data.data || {};
      setResult(data);
      setSelectedIds((data.matched_users || []).map((u) => u.id));
    } catch (e) {
      setError(e.response?.data?.message || e.message);
    } finally {
      setLoading(false);
    }
  };

  const executeBan = async () => {
    if (loading || executing || !selectedIds.length) return;
    setError('');
    if (!validateCommon()) return;
    setExecuting(true);
    try {
      const payload = {
        minimum_age_seconds: minAgeSeconds,
        expire_minutes: banMinutes,
        reason: reason.trim(),
        dry_run: false,
        user_ids: selectedIds,
      };
      const res = await API.post('/api/risk/github_age_ban', payload, {
        skipErrorHandler: true,
      });
      if (!res.data.success) throw new Error(res.data.message);
      const data = res.data.data || {};
      setResult(data);
      if (data.rate_limited) {
        showError(t('触发 GitHub API 速率限制，已安全中止且未执行部分封禁'));
      } else {
        showSuccess(
          t('已成功封禁 {{count}} 个账号', { count: data.banned || 0 }),
        );
        setSelectedIds([]);
        onApplied?.();
      }
    } catch (e) {
      setError(e.response?.data?.message || e.message);
    } finally {
      setExecuting(false);
    }
  };

  const busy = loading || executing;

  return (
    <Modal
      visible={visible}
      title={t('GitHub 幼龄账号批量清扫')}
      width={860}
      onCancel={() => {
        if (!busy) onClose();
      }}
      footer={
        <Space>
          <Button disabled={busy} onClick={onClose}>
            {t('关闭')}
          </Button>
          <Button
            theme='light'
            loading={loading}
            disabled={executing}
            onClick={runPreview}
          >
            {t('预览命中 (Dry-Run)')}
          </Button>
          <Popconfirm
            title={t('确认封禁选中的 {{count}} 个 GitHub 账号？', {
              count: selectedIds.length,
            })}
            content={
              banMinutes > 0
                ? t('将临时禁用 {{minutes}} 分钟，到期自动恢复。', {
                    minutes: banMinutes,
                  })
                : t('将永久禁用所选账号，需管理员手动启用。')
            }
            onConfirm={executeBan}
          >
            <Button
              type='danger'
              theme='solid'
              loading={executing}
              disabled={loading || !selectedIds.length}
            >
              {t('封禁所选账号 ({{count}})', { count: selectedIds.length })}
            </Button>
          </Popconfirm>
        </Space>
      }
      maskClosable={!busy}
      closable={!busy}
    >
      <Space vertical align='start' className='w-full'>
        <Banner
          type='info'
          className='w-full'
          description={t(
            '扫描已启用且绑定了 GitHub 的普通用户，核验其 GitHub 账号注册时长。自动跳过当前操作人、管理员、全局白名单与用户级白名单账号；遇到 GitHub API 速率限制时会安全中止且不会产生半截封禁。',
          )}
        />
        {error && (
          <Banner type='danger' className='w-full' description={error} />
        )}
        <Space wrap align='center'>
          <Text>{t('最小注册时长')}</Text>
          <InputNumber
            value={ageAmount}
            onChange={(v) => setAgeAmount(v > 0 ? v : 1)}
            min={1}
            max={
              ageUnit === 'days'
                ? 3650
                : ageUnit === 'hours'
                  ? 87600
                  : MAX_GITHUB_AGE_SECONDS
            }
            style={{ width: 120 }}
            disabled={busy}
          />
          <Select
            value={ageUnit}
            onChange={setAgeUnit}
            style={{ width: 96 }}
            disabled={busy}
          >
            <Select.Option value='days'>{t('天')}</Select.Option>
            <Select.Option value='hours'>{t('小时')}</Select.Option>
            <Select.Option value='seconds'>{t('秒')}</Select.Option>
          </Select>
          <Text type='tertiary' size='small'>
            {t('等于 {{seconds}} 秒', { seconds: minAgeSeconds })}
          </Text>
        </Space>
        <Space wrap align='center'>
          <Text>{t('用户 ID 范围（可选）')}</Text>
          <InputNumber
            value={userIdStart}
            onChange={setUserIdStart}
            min={1}
            placeholder={t('起始 ID')}
            style={{ width: 130 }}
            disabled={busy}
          />
          <Text>-</Text>
          <InputNumber
            value={userIdEnd}
            onChange={setUserIdEnd}
            min={1}
            placeholder={t('结束 ID')}
            style={{ width: 130 }}
            disabled={busy}
          />
        </Space>
        <Space wrap align='center'>
          <Text>{t('禁用期限')}</Text>
          <RadioGroup
            type='button'
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            disabled={busy}
          >
            {riskBanDurations.map((preset) => (
              <Radio key={preset.minutes} value={preset.minutes}>
                {t(preset.label)}
              </Radio>
            ))}
            <Radio value='custom'>{t('自定义')}</Radio>
          </RadioGroup>
          {duration === 'custom' && (
            <InputNumber
              value={minutes}
              onChange={setMinutes}
              min={1}
              max={RISK_MAX_BAN_MINUTES}
              suffix={t('分钟')}
              disabled={busy}
            />
          )}
        </Space>
        <Input
          value={reason}
          onChange={setReason}
          maxLength={255}
          placeholder={t('封禁原因（可选，留空使用默认说明）')}
          disabled={busy}
        />
        {result && (
          <>
            <Space wrap>
              <Tag color='blue'>
                {t('候选 {{count}}', { count: result.total_candidates || 0 })}
              </Tag>
              <Tag color='cyan'>
                {t('已核验 {{count}}', { count: result.checked || 0 })}
              </Tag>
              <Tag color='orange'>
                {t('命中 {{count}}', { count: result.matched || 0 })}
              </Tag>
              {!result.dry_run && (
                <Tag color='red'>
                  {t('已封禁 {{count}}', { count: result.banned || 0 })}
                </Tag>
              )}
              <Tag color='grey'>
                {t('跳过 {{count}}', { count: result.skipped || 0 })}
              </Tag>
              {(result.failures || 0) > 0 && (
                <Tag color='red'>
                  {t('查询失败 {{count}}', { count: result.failures })}
                </Tag>
              )}
            </Space>
            {result.rate_limited && (
              <Banner
                type='warning'
                className='w-full'
                description={
                  result.rate_limit_reset
                    ? t(
                        'GitHub API 已达速率限制，扫描提前结束且未执行封禁；预计重置时间：{{time}}。建议通过「用户 ID 范围」分批处理。',
                        { time: timestamp2string(result.rate_limit_reset) },
                      )
                    : t(
                        'GitHub API 已达速率限制，扫描提前结束且未执行封禁。建议通过「用户 ID 范围」分批处理。',
                      )
                }
              />
            )}
            <Table
              className='w-full'
              dataSource={result.matched_users || []}
              rowKey='id'
              pagination={{ pageSize: 8 }}
              empty={t('未发现低于注册时长阈值的账号')}
              rowSelection={{
                selectedRowKeys: selectedIds,
                onChange: setSelectedIds,
              }}
              columns={[
                {
                  title: t('用户'),
                  render: (_, row) => (
                    <Text>{`${row.username} (#${row.id})`}</Text>
                  ),
                },
                {
                  title: t('GitHub 账号'),
                  render: (_, row) => (
                    <Text code>
                      {row.github_login
                        ? `${row.github_login} (${row.github_id})`
                        : row.github_id}
                    </Text>
                  ),
                },
                {
                  title: t('GitHub 注册时间'),
                  dataIndex: 'github_account_created_at',
                  width: 190,
                },
                {
                  title: t('账号年龄'),
                  dataIndex: 'github_account_age_seconds',
                  width: 130,
                  render: (v) => (
                    <Tag color='orange'>{formatAgeText(v, t)}</Tag>
                  ),
                },
              ]}
            />
          </>
        )}
      </Space>
    </Modal>
  );
}
