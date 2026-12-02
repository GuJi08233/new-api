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

import React, { useCallback, useEffect, useState } from 'react';
import {
  Banner,
  Button,
  Card,
  Descriptions,
  Space,
  Spin,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { IconRefresh } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, showError, timestamp2string } from '../../helpers';

const { Text } = Typography;

const GameAdminDiagnostics = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await API.get('/api/game/admin/diagnostics');
      if (res.data.success) {
        setReport(res.data.data);
      } else {
        showError(res.data.message);
      }
    } catch (error) {
      showError(error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const limitLabels = {
    speed: t('操作速率异常'),
    time: t('累计时长不足'),
    daily: t('单游戏每日次数上限'),
    ip: t('同 IP 每日次数上限'),
    total: t('免费奖励每日总额上限'),
  };

  const accounts = report?.account_checks || {};
  const rooms = report?.room_checks || {};
  const withdrawals = report?.withdrawal_checks || {};
  const wendao = report?.wendao_saves || {};
  const limitHits = Object.entries(report?.limit_hits_24h || {});
  const schemaEntries = Object.entries(wendao.schema_counts || {}).sort(
    ([a], [b]) => Number(a) - Number(b),
  );

  return (
    <Spin spinning={loading}>
      <div className='flex flex-col gap-4'>
        <Space wrap>
          <Button icon={<IconRefresh />} onClick={load}>
            {t('刷新')}
          </Button>
          {report?.generated_at > 0 && (
            <Text type='tertiary' size='small'>
              {t('检查时间 {{time}}', {
                time: timestamp2string(report.generated_at),
              })}
            </Text>
          )}
        </Space>

        {report && (
          <Banner
            type={report.healthy ? 'success' : 'warning'}
            closeIcon={null}
            description={
              report.healthy
                ? t('账本与对局状态正常')
                : t('检测到异常或积压项目，请核查下方明细')
            }
          />
        )}

        <Card title={t('账本不变量检查')}>
          <Descriptions
            row
            data={[
              {
                key: t('负余额账户数'),
                value: accounts.negative_balance ?? 0,
              },
              {
                key: t('可提现越界账户数'),
                value: accounts.invalid_withdrawable ?? 0,
              },
              {
                key: t('负锁定流水账户数'),
                value: accounts.negative_locked_wager ?? 0,
              },
            ]}
          />
        </Card>

        <Card title={t('积压与超时状态')}>
          <Descriptions
            row
            data={[
              {
                key: t('进行中超时对局（>24小时）'),
                value: report?.stale_sessions ?? 0,
              },
              { key: t('等待中房间'), value: rooms.waiting_rooms ?? 0 },
              {
                key: t('等待超时房间（>1小时）'),
                value: rooms.stale_waiting_rooms ?? 0,
              },
              { key: t('对局中房间'), value: rooms.playing_rooms ?? 0 },
              {
                key: t('超时未结算房间'),
                value: rooms.overdue_playing_rooms ?? 0,
              },
              {
                key: t('超时未开奖奖池'),
                value: report?.stale_open_jackpots ?? 0,
              },
              { key: t('待签名提现单'), value: withdrawals.pending ?? 0 },
              { key: t('已签名提现单'), value: withdrawals.signed ?? 0 },
              { key: t('已广播提现单'), value: withdrawals.sent ?? 0 },
              {
                key: t('超时未完成提现单（>1小时）'),
                value: withdrawals.stale_unfinished ?? 0,
              },
            ]}
          />
        </Card>

        <Card title={t('近 24 小时奖励限制触发')}>
          {limitHits.length === 0 ? (
            <Text type='tertiary'>{t('近 24 小时无限制触发记录')}</Text>
          ) : (
            <Space wrap>
              {limitHits.map(([reason, count]) => (
                <Tag key={reason} color='amber'>
                  {limitLabels[reason] || reason}: {count}
                </Tag>
              ))}
            </Space>
          )}
        </Card>

        <Card title={t('问道存档健康度')}>
          <div className='flex flex-col gap-3'>
            {wendao.truncated && (
              <Banner
                type='warning'
                closeIcon={null}
                description={t('存档数量超过单次扫描上限，统计结果已截断')}
              />
            )}
            <Descriptions
              row
              data={[
                { key: t('存档总数'), value: wendao.total_saves ?? 0 },
                { key: t('损坏存档数'), value: wendao.corrupt_saves ?? 0 },
                {
                  key: t('超大存档数（>64KB）'),
                  value: wendao.oversized_saves ?? 0,
                },
                { key: t('平均大小（字节）'), value: wendao.avg_bytes ?? 0 },
                { key: t('最大大小（字节）'), value: wendao.max_bytes ?? 0 },
              ]}
            />
            {schemaEntries.length > 0 && (
              <Space wrap>
                <Text type='tertiary'>{t('存档 Schema 分布')}</Text>
                {schemaEntries.map(([schema, count]) => (
                  <Tag key={schema} color='blue'>
                    v{schema}: {count}
                  </Tag>
                ))}
              </Space>
            )}
          </div>
        </Card>
      </div>
    </Spin>
  );
};

export default GameAdminDiagnostics;
