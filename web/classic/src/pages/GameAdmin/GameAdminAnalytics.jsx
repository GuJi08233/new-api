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
  Button,
  Card,
  Descriptions,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { IconRefresh } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, showError, timestamp2string } from '../../helpers';
import { renderQuota } from '../../helpers/render';
import { getGameCoinLogTypeMap, getGameMetaMap } from '../../constants';
import { formatCoins, signed } from '../Games/common/api';

const { Text } = Typography;

const GameAdminAnalytics = () => {
  const { t } = useTranslation();
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);

  const load = useCallback(async (targetDays) => {
    setLoading(true);
    try {
      const res = await API.get(`/api/game/admin/analytics?days=${targetDays}`);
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
    load(days);
  }, [days, load]);

  const logTypeMap = getGameCoinLogTypeMap(t);
  const gameMetaMap = getGameMetaMap(t);
  const economy = report?.economy || {};

  const flowColumns = [
    {
      title: t('类型'),
      dataIndex: 'type',
      render: (value) => {
        const meta = logTypeMap[value];
        return meta ? <Tag color={meta.color}>{meta.text}</Tag> : value;
      },
    },
    {
      title: t('笔数'),
      dataIndex: 'count',
    },
    {
      title: t('入账'),
      dataIndex: 'inflow',
      render: (value) => formatCoins(value),
    },
    {
      title: t('出账'),
      dataIndex: 'outflow',
      render: (value) => formatCoins(value),
    },
    {
      title: t('净变动'),
      dataIndex: 'net',
      render: (value) => signed(value),
    },
    {
      title: t('关联额度'),
      dataIndex: 'quota',
      render: (value) => (value ? renderQuota(value) : '-'),
    },
  ];

  const gameColumns = [
    {
      title: t('游戏'),
      dataIndex: 'game',
      render: (value) => gameMetaMap[value]?.name || value,
    },
    {
      title: t('完结局数'),
      dataIndex: 'sessions',
    },
    {
      title: t('参与人数'),
      dataIndex: 'players',
    },
    {
      title: t('总下注'),
      dataIndex: 'total_bet',
      render: (value) => formatCoins(value),
    },
    {
      title: t('总发放'),
      dataIndex: 'total_reward',
      render: (value) => formatCoins(value),
    },
    {
      title: t('平台净盈亏'),
      dataIndex: 'house_net',
      render: (value) => signed(value),
    },
    {
      title: t('实测 RTP'),
      dataIndex: 'observed_rtp',
      render: (value) =>
        value === null || value === undefined ? '-' : `${value.toFixed(2)}%`,
    },
    {
      title: t('触发限制局数'),
      dataIndex: 'limited_sessions',
    },
  ];

  const pvpColumns = [
    {
      title: t('游戏'),
      dataIndex: 'game',
      render: (value) => gameMetaMap[value]?.name || value,
    },
    {
      title: t('完结局数'),
      dataIndex: 'rooms',
    },
    {
      title: t('底注合计'),
      dataIndex: 'total_stake',
      render: (value) => formatCoins(value),
    },
    {
      title: t('平台抽成'),
      dataIndex: 'total_rake',
      render: (value) => formatCoins(value),
    },
  ];

  return (
    <Spin spinning={loading}>
      <div className='flex flex-col gap-4'>
        <Space wrap>
          <Select
            value={days}
            onChange={(value) => setDays(value)}
            optionList={[
              { value: 7, label: t('最近 7 天') },
              { value: 14, label: t('最近 14 天') },
              { value: 30, label: t('最近 30 天') },
              { value: 90, label: t('最近 90 天') },
            ]}
          />
          <Button icon={<IconRefresh />} onClick={() => load(days)}>
            {t('刷新')}
          </Button>
          {report?.generated_at > 0 && (
            <Text type='tertiary' size='small'>
              {t('统计时间 {{time}}', {
                time: timestamp2string(report.generated_at),
              })}
            </Text>
          )}
        </Space>

        <Card title={t('游戏币总览')}>
          <Descriptions
            row
            data={[
              { key: t('开户数'), value: economy.accounts ?? 0 },
              {
                key: t('游戏币总余额'),
                value: formatCoins(economy.total_balance),
              },
              {
                key: t('可提现总余额'),
                value: formatCoins(economy.total_withdrawable),
              },
              {
                key: t('待解锁流水'),
                value: formatCoins(economy.total_locked_wager),
              },
              {
                key: t('累计发放'),
                value: formatCoins(economy.total_earned),
              },
              {
                key: t('累计兑换'),
                value: formatCoins(economy.total_converted),
              },
              {
                key: t('已提现'),
                value: formatCoins(economy.total_withdrawn),
              },
              {
                key: t('累计下注'),
                value: formatCoins(economy.total_wagered),
              },
              {
                key: t('下注净输赢'),
                value: signed(economy.total_wager_net),
              },
            ]}
          />
        </Card>

        <Card title={t('统计期内流水汇总')}>
          <Table
            rowKey='type'
            size='small'
            pagination={false}
            columns={flowColumns}
            dataSource={economy.window_flows || []}
          />
        </Card>

        <Card title={t('各游戏表现')}>
          <Table
            rowKey='game'
            size='small'
            pagination={false}
            columns={gameColumns}
            dataSource={report?.games || []}
          />
        </Card>

        <Card title={t('对战房间抽成')}>
          <Table
            rowKey='game'
            size='small'
            pagination={false}
            columns={pvpColumns}
            dataSource={report?.pvp || []}
          />
        </Card>

        <Card title={t('夺宝奖池统计')}>
          <Descriptions
            row
            data={[
              { key: t('已开奖轮次'), value: report?.jackpot?.rounds ?? 0 },
              {
                key: t('奖池总额'),
                value: formatCoins(report?.jackpot?.total_pot),
              },
              {
                key: t('派彩总额'),
                value: formatCoins(report?.jackpot?.total_payout),
              },
              {
                key: t('平台抽成'),
                value: formatCoins(report?.jackpot?.total_rake),
              },
            ]}
          />
        </Card>
      </div>
    </Spin>
  );
};

export default GameAdminAnalytics;
