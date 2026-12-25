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

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  Modal,
  Select,
  Table,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import LazyVChart from '../../components/common/ui/LazyVChart';
import { ArrowDownToLine, ArrowUpFromLine, Gift } from 'lucide-react';
import FuturesPositions from './FuturesPositions';
import LedgerCard from './LedgerCard';
import PnlCalendar from './PnlCalendar';
import TransferModal from './TransferModal';
import SpotMarginCard from './SpotMarginCard';
import SymbolIdentity from './SymbolIdentity';
import TraderRankCard from './TraderRankCard';
import {
  PlayTurnstile,
  usePlayTurnstile,
} from '../Games/common/usePlayTurnstile';
import {
  formatPrice,
  formatQty,
  formatSignedUsdt,
  formatUsdt,
  toUsdt,
  tradeGet,
  tradePost,
  trendClass,
} from './api';
import { showError, showSuccess } from '../../helpers';

const { Text, Title } = Typography;

// 资产页：总资产与盈亏、转入转出、现货持仓、合约仓位、资产分布、30 天总资产曲线、盈亏日历与账单。
const AssetsView = ({
  active = true,
  self,
  perUnit,
  tickers,
  onSelfChanged,
  onAccountChanged,
  onOpenSymbol,
  onOpenFutures,
  noticeKey,
  t,
}) => {
  const navigate = useNavigate();
  const [transfer, setTransfer] = useState(null);
  const [history, setHistory] = useState([]);
  const [futuresPositions, setFuturesPositions] = useState([]);
  const [cross, setCross] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [savingLossOrder, setSavingLossOrder] = useState(false);
  const [claimingBonus, setClaimingBonus] = useState(false);
  const [forfeitingBonus, setForfeitingBonus] = useState(false);
  const prevActiveRef = useRef(active);
  const forfeitModalRef = useRef(null);
  const dirtyRef = useRef(false);
  const valuation = self?.valuation;
  const bonus = self?.bonus;
  const activeBonus =
    self?.account?.bonus_principal ?? bonus?.bonus_principal ?? 0;
  const bonusMode = self?.account?.bonus_mode ?? bonus?.bonus_mode;
  const bonusAmount = { amount: formatUsdt(activeBonus, perUnit) };
  const canClaimFirstBonus = Boolean(
    bonus?.enabled &&
    !bonus?.first_claimed &&
    (bonus?.first_amount_usd || 0) > 0 &&
    activeBonus === 0,
  );
  const bonusTurnstile = usePlayTurnstile({
    required: Boolean(canClaimFirstBonus && bonus?.turnstile_required),
    site_key: bonus?.site_key || '',
  });

  const handleClaimFirstBonus = async () => {
    setClaimingBonus(true);
    const payload = bonusTurnstile.required
      ? { turnstile: bonusTurnstile.take() }
      : {};
    const res = await tradePost('/api/trade/bonus/claim', payload, t);
    setClaimingBonus(false);
    if (res.error) {
      showError(res.error);
      return;
    }
    showSuccess(t('已领取新手模拟盘体验金'));
    onSelfChanged(res.data);
    setRefreshKey((value) => value + 1);
  };

  const handleForfeitBonus = () => {
    if (!active) return;
    forfeitModalRef.current = Modal.confirm({
      title: t('确认放弃当前体验金'),
      content:
        bonusMode === 'first'
          ? t(
              '放弃新手体验金将清空当前体验金余额（含未转出盈利），如有盈利请先点「转出」。确认继续吗？',
            )
          : t('将回收当前剩余体验金本金，自有资金不受影响。确认继续吗？'),
      onOk: async () => {
        setForfeitingBonus(true);
        const res = await tradePost('/api/trade/bonus/forfeit', {}, t);
        setForfeitingBonus(false);
        if (res.error) {
          showError(res.error);
          return;
        }
        showSuccess(t('已放弃体验金'));
        onSelfChanged(res.data);
        setRefreshKey((value) => value + 1);
      },
    });
  };

  // 亏损抵扣顺序：亏损先记到游戏币还是平台额度那部分本金上，决定能转回多少游戏币，也决定穿仓的亏空先从哪个钱包补。
  const changeLossOrder = async (order) => {
    setSavingLossOrder(true);
    const res = await tradePost('/api/trade/loss_order', { order }, t);
    setSavingLossOrder(false);
    if (res.error) {
      showError(res.error);
      return;
    }
    onSelfChanged(res.data);
  };

  const loadFutures = useCallback(async () => {
    const res = await tradeGet('/api/trade/futures/positions', t);
    if (!res.data) return;
    setFuturesPositions(res.data.positions || []);
    setCross(res.data.cross || null);
  }, [t]);

  useEffect(() => {
    loadFutures();
  }, [loadFutures, refreshKey]);

  // 后台发生了成交、止盈止损或强平(见 NoticeBell)时刷新仓位、曲线、日历与账单；隐藏时记录脏标记。
  useEffect(() => {
    if (!noticeKey) return;
    if (active) {
      setRefreshKey((value) => value + 1);
    } else {
      dirtyRef.current = true;
    }
  }, [noticeKey, active]);

  // 切回资产页时静默刷新并触发图表尺寸重算（处理从 display:none 恢复）。
  useEffect(() => {
    if (active && !prevActiveRef.current) {
      dirtyRef.current = false;
      setRefreshKey((value) => value + 1);
      onAccountChanged?.();
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
    prevActiveRef.current = active;
  }, [active, onAccountChanged]);

  useEffect(() => {
    if (!active) {
      setTransfer(null);
      forfeitModalRef.current?.destroy?.();
      forfeitModalRef.current = null;
    }
  }, [active]);

  useEffect(() => {
    let alive = true;
    tradeGet('/api/trade/assets/history', t, { days: 30 }).then((res) => {
      if (alive && res.data) setHistory(res.data);
    });
    return () => {
      alive = false;
    };
  }, [refreshKey, t]);

  const curveSpec = useMemo(() => {
    const values = history.flatMap((point) => [
      {
        day: point.day,
        type: t('总资产'),
        value: toUsdt(point.equity, perUnit),
      },
      {
        day: point.day,
        type: t('累计净转入'),
        value: toUsdt(point.net_in, perUnit),
      },
    ]);
    return {
      type: 'line',
      data: [{ id: 'tradeEquity', values }],
      xField: 'day',
      yField: 'value',
      seriesField: 'type',
      legends: { visible: true, orient: 'top' },
      line: { style: { lineWidth: 2, curveType: 'monotone' } },
      point: { visible: false },
      axes: [
        {
          orient: 'left',
          label: { formatMethod: (value) => `${Number(value).toFixed(0)}` },
        },
      ],
      tooltip: {
        dimension: {
          content: [
            {
              key: (datum) => datum.type,
              value: (datum) => `${datum.value.toFixed(2)} USDT`,
            },
          ],
        },
      },
    };
  }, [history, perUnit, t]);

  const pieSpec = useMemo(() => {
    const values = [
      {
        type: t('资金'),
        value: toUsdt(
          (valuation?.cash || 0) + (valuation?.frozen || 0),
          perUnit,
        ),
      },
      { type: t('加密货币'), value: toUsdt(valuation?.crypto_value, perUnit) },
      { type: t('美股代币'), value: toUsdt(valuation?.stock_value, perUnit) },
      { type: t('合约'), value: toUsdt(valuation?.futures_value, perUnit) },
      {
        type: t('多币预测'),
        value: toUsdt(valuation?.prediction_value, perUnit),
      },
      {
        type: t('短线事件'),
        value: toUsdt(valuation?.short_event_value, perUnit),
      },
    ].filter((item) => item.value > 0);
    return {
      type: 'pie',
      data: [{ id: 'tradeAllocation', values }],
      categoryField: 'type',
      valueField: 'value',
      outerRadius: 0.8,
      innerRadius: 0.55,
      legends: { visible: true, orient: 'bottom' },
      label: { visible: false },
      tooltip: {
        mark: {
          content: [
            {
              key: (datum) => datum.type,
              value: (datum) => `${datum.value.toFixed(2)} USDT`,
            },
          ],
        },
      },
    };
  }, [valuation, perUnit, t]);

  if (!self) return null;

  const positionValue =
    (valuation?.crypto_value || 0) + (valuation?.stock_value || 0);
  const summary = [
    [t('总资产'), `${formatUsdt(valuation?.equity, perUnit)} USDT`, ''],
    [
      t('今日盈亏'),
      `${formatSignedUsdt(self.today_pnl, perUnit)} USDT`,
      trendClass(self.today_pnl),
    ],
    [
      t('累计盈亏'),
      `${formatSignedUsdt(self.total_pnl, perUnit)} USDT`,
      trendClass(self.total_pnl),
    ],
    [t('可用资金'), `${formatUsdt(valuation?.cash, perUnit)} USDT`, ''],
    [t('挂单冻结'), `${formatUsdt(valuation?.frozen, perUnit)} USDT`, ''],
    [t('现货市值'), `${formatUsdt(positionValue, perUnit)} USDT`, ''],
    [
      t('合约价值'),
      `${formatUsdt(valuation?.futures_value, perUnit)} USDT`,
      '',
    ],
  ];
  // 预测持仓、现货借款与借币卖出欠着的币也算进总资产(后两项是减项)，有的时候才列出来，让各项加起来等于总资产。
  if (valuation?.prediction_value > 0) {
    summary.push([
      t('多币预测'),
      `${formatUsdt(valuation.prediction_value, perUnit)} USDT`,
      '',
    ]);
  }
  if (valuation?.short_event_value > 0) {
    summary.push([
      t('短线事件'),
      `${formatUsdt(valuation.short_event_value, perUnit)} USDT`,
      '',
    ]);
  }
  if (valuation?.spot_debt > 0) {
    summary.push([
      t('现货借款'),
      `${formatSignedUsdt(-valuation.spot_debt, perUnit)} USDT`,
      trendClass(-valuation.spot_debt),
    ]);
  }
  // 借币卖出欠着的币按最新价是负债。
  const shortValue =
    (valuation?.crypto_short || 0) + (valuation?.stock_short || 0);
  if (shortValue > 0) {
    summary.push([
      t('借币欠款'),
      `${formatSignedUsdt(-shortValue, perUnit)} USDT`,
      trendClass(-shortValue),
    ]);
  }

  const holdingColumns = [
    {
      title: t('交易品种'),
      dataIndex: 'symbol',
      render: (symbol) => (
        <div
          role='button'
          tabIndex={0}
          className='inline-flex cursor-pointer items-center hover:opacity-80'
          onClick={() => onOpenSymbol(symbol)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenSymbol(symbol);
            }
          }}
        >
          <SymbolIdentity
            item={{ symbol, ticker: tickers[symbol] }}
            compact
            size={24}
            t={t}
          />
        </div>
      ),
    },
    {
      title: t('持有数量'),
      dataIndex: 'qty',
      align: 'right',
      render: (value) => formatQty(value),
    },
    {
      title: t('持仓均价'),
      dataIndex: 'avg_price',
      align: 'right',
      render: (value) => formatPrice(value),
    },
    {
      title: t('最新价'),
      dataIndex: 'price',
      align: 'right',
      render: (value) => (value ? formatPrice(value) : '--'),
    },
    {
      title: t('持仓市值'),
      dataIndex: 'value',
      align: 'right',
      render: (value) => `${formatUsdt(value, perUnit)} USDT`,
    },
    {
      title: t('浮动盈亏'),
      dataIndex: 'pnl',
      align: 'right',
      render: (_, holding) => {
        const pnl = holding.value - holding.cost;
        const percent = holding.cost > 0 ? (pnl / holding.cost) * 100 : 0;
        return (
          <span className={`trade-num ${trendClass(pnl)}`}>
            {formatSignedUsdt(pnl, perUnit)} ({percent > 0 ? '+' : ''}
            {percent.toFixed(2)}%)
          </span>
        );
      },
    },
  ];

  return (
    <div className='flex flex-col gap-4'>
      {bonus?.enabled && (
        <div className='trade-card flex flex-col gap-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex items-center gap-2'>
              <Gift size={18} />
              <Title heading={6} className='!m-0'>
                {t('模拟盘体验金活动')}
              </Title>
              {bonus.pool_daily_usd > 0 && (
                <Tag color='amber'>
                  {t('今日体验金池剩余 {{left}} / {{total}} USDT（先到先得）', {
                    left: formatUsdt(bonus.pool_remaining, perUnit),
                    total: bonus.pool_daily_usd,
                  })}
                </Tag>
              )}
            </div>
          </div>
          {canClaimFirstBonus && (
            <div className='flex flex-col gap-2'>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <Text type='secondary' size='small'>
                  {t(
                    '新手首次空仓可领 {{amount}} USDT 体验金（需近 {{days}} 天有 API 调用且累计消费满 {{minUsd}} 美元）；盈利最多转出 {{cap}} USDT，穿仓归零不欠主余额。',
                    {
                      amount: bonus.first_amount_usd,
                      days: bonus.active_days,
                      minUsd: bonus.min_used_usd,
                      cap: bonus.first_profit_cap_usd,
                    },
                  )}
                </Text>
                <Button
                  theme='solid'
                  loading={claimingBonus}
                  disabled={!bonusTurnstile.ready}
                  onClick={handleClaimFirstBonus}
                >
                  {t('领取 {{amount}} USDT 体验金', {
                    amount: bonus.first_amount_usd,
                  })}
                </Button>
              </div>
              <PlayTurnstile turnstile={bonusTurnstile} />
            </div>
          )}
          {bonus.match_enabled && (
            <div className='flex flex-wrap items-center justify-between gap-2 text-xs'>
              <Text type='tertiary' size='small'>
                {bonus.match_claimed
                  ? t('本周期 1:1 转入加赠已使用。')
                  : bonus.task_completed
                    ? t(
                        '已完成游戏中心有效下注任务！现在点击「转入」可勾选 1:1 体验金加赠（最高 {{max}} USDT）。',
                        { max: bonus.match_max_usd },
                      )
                    : t(
                        '任务进度：本周期在游戏中心刺激玩法/对战/奖池有效下注 {{current}} / {{target}} 币，完成后转入模拟盘即享 1:1 体验金加赠（最高 {{max}} USDT）。',
                        {
                          current: bonus.task_wager_current || 0,
                          target: bonus.task_wager_coins,
                          max: bonus.match_max_usd,
                        },
                      )}
              </Text>
              {!bonus.match_claimed && !bonus.task_completed && (
                <Button
                  size='small'
                  theme='borderless'
                  onClick={() => navigate('/games')}
                >
                  {t('去游戏中心完成任务')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <div className='trade-card flex flex-col gap-4'>
        <div className='grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7'>
          {summary.map(([label, value, className]) => (
            <div key={label}>
              <Text type='tertiary' size='small'>
                {label}
              </Text>
              <div className={`trade-num text-lg font-semibold ${className}`}>
                {value}
              </div>
            </div>
          ))}
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            theme='solid'
            icon={<ArrowDownToLine size={16} />}
            disabled={!self.enabled}
            onClick={() => setTransfer('in')}
          >
            {t('转入')}
          </Button>
          <Button
            icon={<ArrowUpFromLine size={16} />}
            onClick={() => setTransfer('out')}
          >
            {t('转出')}
          </Button>
          {activeBonus > 0 && (
            <div className='flex items-center gap-2'>
              <Tag color='green'>
                {bonusMode === 'first'
                  ? t('当前持有新手体验金 {{amount}} USDT', bonusAmount)
                  : bonusMode === 'ranking'
                    ? t('当前持有榜单体验金 {{amount}} USDT', bonusAmount)
                    : t('当前持有 1:1 加赠体验金 {{amount}} USDT', bonusAmount)}
              </Tag>
              <Button
                size='small'
                type='danger'
                loading={forfeitingBonus}
                onClick={handleForfeitBonus}
              >
                {t('放弃体验金')}
              </Button>
            </div>
          )}
          <Text type='tertiary' size='small'>
            {t('可转出 {{quota}} USDT', {
              quota: formatUsdt(self.withdrawable?.quota, perUnit),
            })}
          </Text>
          <Text type='tertiary' size='small'>
            {t('游戏币余额：{{amount}}', {
              amount: self.wallet?.game_coins || 0,
            })}
          </Text>
          <Select
            size='small'
            prefix={t('亏损先扣')}
            value={
              self.account?.loss_order === 'quota_first'
                ? 'quota_first'
                : 'coin_first'
            }
            loading={savingLossOrder}
            onChange={changeLossOrder}
            optionList={[
              { value: 'coin_first', label: t('游戏币') },
              { value: 'quota_first', label: t('平台额度') },
            ]}
          />
          <Text type='tertiary' size='small'>
            {t(
              '亏损先算在这种本金上：选游戏币时能转回的游戏币先变少。穿仓的亏空也先从这个钱包补，不够再用另一个',
            )}
          </Text>
        </div>
      </div>
      <TraderRankCard
        self={self}
        perUnit={perUnit}
        futuresPositions={futuresPositions}
        t={t}
      />
      <SpotMarginCard
        self={self}
        perUnit={perUnit}
        onChanged={onSelfChanged}
        t={t}
      />
      <div className='trade-card'>
        <Title heading={6} className='!mb-2'>
          {t('现货持仓')}
        </Title>
        <Table
          size='small'
          rowKey='symbol'
          columns={holdingColumns}
          dataSource={valuation?.holdings || []}
          pagination={false}
          scroll={{ x: 'max-content' }}
          empty={<Text type='tertiary'>{t('还没有持仓')}</Text>}
        />
      </div>
      {(futuresPositions.length > 0 || self.futures?.enabled) && (
        <div className='trade-card'>
          <FuturesPositions
            positions={futuresPositions}
            cross={cross}
            cash={valuation?.cash}
            perUnit={perUnit}
            takerFeeBps={self.futures?.taker_fee_bps}
            onChanged={() => {
              loadFutures();
              onAccountChanged?.();
              setRefreshKey((value) => value + 1);
            }}
            onOpenSymbol={onOpenFutures}
            t={t}
          />
        </div>
      )}
      <div className='grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
        <div className='trade-card'>
          <Title heading={6} className='!mb-2'>
            {t('近 30 天总资产')}
          </Title>
          {history.length > 1 ? (
            <div style={{ height: 260 }}>
              <LazyVChart spec={curveSpec} />
            </div>
          ) : (
            <Text type='tertiary' size='small'>
              {t('每天 0 点后记录一次总资产，记录满两天后显示曲线。')}
            </Text>
          )}
        </div>
        <div className='trade-card'>
          <Title heading={6} className='!mb-2'>
            {t('资产分布')}
          </Title>
          {valuation?.equity > 0 ? (
            <div style={{ height: 260 }}>
              <LazyVChart spec={pieSpec} />
            </div>
          ) : (
            <Text type='tertiary' size='small'>
              {t('账户里还没有资产')}
            </Text>
          )}
        </div>
      </div>
      <PnlCalendar perUnit={perUnit} refreshKey={refreshKey} t={t} />
      <LedgerCard perUnit={perUnit} refreshKey={refreshKey} t={t} />
      <TransferModal
        active={active}
        direction={transfer}
        self={self}
        perUnit={perUnit}
        onClose={() => setTransfer(null)}
        onDone={(next) => {
          setTransfer(null);
          onSelfChanged(next);
          setRefreshKey((value) => value + 1);
        }}
        t={t}
      />
    </div>
  );
};

export default React.memo(AssetsView);
