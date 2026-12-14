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
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Banner,
  Button,
  Empty,
  Spin,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import {
  ArrowRightLeft,
  CandlestickChart,
  Crosshair,
  Flame,
  Gift,
  Layers,
  Newspaper,
  Trophy,
  Wallet,
  Zap,
} from 'lucide-react';
import { initVChartSemiTheme } from '@visactor/vchart-semi-theme';
import { useIsMobile } from '../../hooks/common/useIsMobile';
import AssetsView from './AssetsView';
import FuturesView from './FuturesView';
import LeaderboardView from './LeaderboardView';
import InsightsView from './InsightsView';
import MarketList from './MarketList';
import NoticeBell from './NoticeBell';
import TickerStrip from './TickerStrip';
import TradeView from './TradeView';
import TransferModal from './TransferModal';
import {
  formatSignedUsdt,
  formatUsdt,
  tradeGet,
  trendClass,
  useTradeStream,
} from './api';
import { parseTradePath } from './tradeRouting';
import './trade.css';

const StrategiesHub = lazy(() => import('./StrategiesHub'));
const ShortPlayHub = lazy(() => import('./ShortPlayHub'));
const ArenaView = lazy(() => import('./ArenaView'));

const { Text, Title } = Typography;
const EMPTY_QUOTES = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);
const QUOTE_FLUSH_MS = 250;

// 合并接口返回的行情：推送已经带来的字段比接口里的新，保留推送的。
function mergeQuotes(previous, symbols) {
  const next = { ...previous };
  symbols.forEach((item) => {
    if (item.quote)
      next[item.symbol] = { ...item.quote, ...previous[item.symbol] };
  });
  return next;
}

// 批量合并 24 小时行情或标记价推送，减少高频 SSE 带来的整树重渲染。
function mergeBufferedQuotes(previous, buffered) {
  const next = { ...previous };
  for (const [symbol, patch] of Object.entries(buffered)) {
    next[symbol] = { ...previous[symbol], ...patch };
  }
  return next;
}

// 模拟盘单页工作台：所有子视图（现货、合约、短线玩法、策略组合、K线盲测、资产、排行榜、市场资讯）
// 在同一个常驻组件内通过保活面板瞬时切换，同时同步 URL 支持深链与浏览器前进/后退。
const Trade = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const parsed = useMemo(
    () => parseTradePath(location.pathname),
    [location.pathname],
  );
  const { tab: activeNav, symbol, shortSubTab } = parsed;
  const isFutures = activeNav === 'futures';
  const isAssets = activeNav === 'assets';
  const isLeaderboard = activeNav === 'leaderboard';
  const isInsights = activeNav === 'insights';
  const isShortHub = activeNav === 'short';
  const isBaskets = activeNav === 'baskets';
  const isArena = activeNav === 'arena';
  const isSpot = activeNav === 'spot';

  const [self, setSelf] = useState(null);
  const [market, setMarket] = useState(null);
  const [marketError, setMarketError] = useState('');
  const [quotes, setQuotes] = useState({});
  const [futures, setFutures] = useState(null);
  const [futuresError, setFuturesError] = useState('');
  const [futuresQuotes, setFuturesQuotes] = useState({});
  const [loadError, setLoadError] = useState('');
  // 每来一批新通知加一，当前页面据此刷新仓位与委托。
  const [noticeKey, setNoticeKey] = useState(0);
  // 顶部快捷划转弹窗（任意标签页内直接打开，无需跳转离开当前交易界面）。
  const [quickTransfer, setQuickTransfer] = useState(null);
  // 保活已访问过的一级标签，切换标签不销毁组件，保留图表、筛选与表单状态。
  const [mountedTabs, setMountedTabs] = useState(() => ({
    [activeNav]: true,
  }));
  // 记住当前在现货/合约打开的交易对，切到资产/排行榜等标签后再切回可零闪烁恢复。
  const [spotSymbol, setSpotSymbol] = useState(() =>
    activeNav === 'spot' ? symbol : '',
  );
  const [futuresSymbol, setFuturesSymbol] = useState(() =>
    activeNav === 'futures' ? symbol : '',
  );

  // 顶部行情条的数据：页面上已有的行情推送把每条 24 小时行情发到这里，行情条自己保存，推送不会让整个页面重绘。
  const [tickerFeed] = useState(() => new EventTarget());
  const isMobile = useIsMobile();

  // 将高频 SSE 行情推送按 250ms 批量合入 React state，避免每条 tick 触发整页重渲染。
  const spotQuoteBufferRef = useRef({});
  const spotFlushTimerRef = useRef(null);
  const futuresQuoteBufferRef = useRef({});
  const futuresFlushTimerRef = useRef(null);

  const enqueueSpotPatch = useCallback((symbolKey, patch) => {
    spotQuoteBufferRef.current[symbolKey] = {
      ...spotQuoteBufferRef.current[symbolKey],
      ...patch,
    };
    if (spotFlushTimerRef.current === null) {
      spotFlushTimerRef.current = window.setTimeout(() => {
        spotFlushTimerRef.current = null;
        const batch = spotQuoteBufferRef.current;
        spotQuoteBufferRef.current = {};
        setQuotes((previous) => mergeBufferedQuotes(previous, batch));
      }, QUOTE_FLUSH_MS);
    }
  }, []);

  const enqueueFuturesPatch = useCallback((symbolKey, patch) => {
    futuresQuoteBufferRef.current[symbolKey] = {
      ...futuresQuoteBufferRef.current[symbolKey],
      ...patch,
    };
    if (futuresFlushTimerRef.current === null) {
      futuresFlushTimerRef.current = window.setTimeout(() => {
        futuresFlushTimerRef.current = null;
        const batch = futuresQuoteBufferRef.current;
        futuresQuoteBufferRef.current = {};
        setFuturesQuotes((previous) => mergeBufferedQuotes(previous, batch));
      }, QUOTE_FLUSH_MS);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (spotFlushTimerRef.current !== null) {
        window.clearTimeout(spotFlushTimerRef.current);
      }
      if (futuresFlushTimerRef.current !== null) {
        window.clearTimeout(futuresFlushTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    initVChartSemiTheme({ isWatchingThemeSwitch: true });
  }, []);

  useEffect(() => {
    setMountedTabs((prev) =>
      prev[activeNav] ? prev : { ...prev, [activeNav]: true },
    );
    if (activeNav === 'spot') {
      setSpotSymbol(symbol);
    } else if (activeNav === 'futures') {
      setFuturesSymbol(symbol);
    }
  }, [activeNav, symbol]);

  const loadSelf = useCallback(async () => {
    const res = await tradeGet('/api/trade/self', t);
    if (res.error) {
      setLoadError(res.error);
      return;
    }
    setSelf(res.data);
    setLoadError('');
  }, [t]);

  const loadMarket = useCallback(async () => {
    const res = await tradeGet('/api/trade/market', t);
    if (res.error) {
      setMarketError(res.error);
      return;
    }
    setMarket(res.data);
    setMarketError('');
    setQuotes((previous) => mergeQuotes(previous, res.data.symbols));
  }, [t]);

  const loadFutures = useCallback(async () => {
    const res = await tradeGet('/api/trade/futures/market', t);
    if (res.error) {
      setFuturesError(res.error);
      return;
    }
    setFutures(res.data);
    setFuturesError('');
    setFuturesQuotes((previous) => mergeQuotes(previous, res.data.symbols));
  }, [t]);

  // 首次进入模拟盘时并行预热账户、现货行情与合约行情，之后标签切换不再重复拉取。
  useEffect(() => {
    loadSelf();
    loadMarket();
    loadFutures();
  }, [loadSelf, loadMarket, loadFutures]);

  const symbols = useMemo(
    () => market?.symbols.map((item) => item.symbol) || [],
    [market],
  );
  const futuresSymbols = useMemo(
    () => futures?.symbols.map((item) => item.symbol) || [],
    [futures],
  );

  const spotItem = useMemo(
    () =>
      spotSymbol
        ? market?.symbols.find((entry) => entry.symbol === spotSymbol) || null
        : null,
    [market, spotSymbol],
  );
  const futuresItem = useMemo(
    () =>
      futuresSymbol
        ? futures?.symbols.find((entry) => entry.symbol === futuresSymbol) ||
          null
        : null,
    [futures, futuresSymbol],
  );

  const spotTerminalActive = isSpot && Boolean(spotSymbol && spotItem);
  const futuresTerminalActive =
    isFutures && Boolean(futuresSymbol && futuresItem);

  // 行情条只在桌面宽度、模拟盘开放时显示，列的是当前市场(资产页算现货)的全部品种。不显示时交易页只订阅自己的交易对。
  const stripItems = (isFutures ? futures : market)?.symbols || [];
  const showStrip =
    !isMobile &&
    !isInsights &&
    !isShortHub &&
    !isArena &&
    !!self?.enabled &&
    stripItems.length > 0;
  const publishTicker = useCallback(
    (data) =>
      tickerFeed.dispatchEvent(new CustomEvent('ticker', { detail: data })),
    [tickerFeed],
  );

  // 现货列表页、策略中心与短线玩法页推全部现货；资产页与排行榜单为行情条订阅。终端激活时由终端自带 SSE 推送。
  useTradeStream(
    {
      symbols,
      enabled:
        (isSpot && !spotTerminalActive) ||
        isBaskets ||
        isShortHub ||
        ((isAssets || isLeaderboard) && showStrip),
    },
    {
      ticker: (data) => {
        if ((isSpot && !spotTerminalActive) || isBaskets || isShortHub) {
          enqueueSpotPatch(data.s, {
            price: data.c,
            open: data.o,
            high: data.h,
            low: data.l,
            volume: data.v,
            quote_volume: data.q,
          });
        }
        publishTicker(data);
      },
    },
  );
  useTradeStream(
    {
      symbols: futuresSymbols,
      futures: true,
      enabled: (isFutures && !futuresTerminalActive) || isBaskets || isShortHub,
    },
    {
      ticker: (data) => {
        enqueueFuturesPatch(data.s, {
          price: data.c,
          open: data.o,
          high: data.h,
          low: data.l,
          volume: data.v,
          quote_volume: data.q,
        });
        publishTicker(data);
      },
      mark: (data) =>
        enqueueFuturesPatch(data.s, {
          mark: data.p,
          index: data.i,
          funding_rate: data.r,
          next_funding_time: data.T,
        }),
    },
  );

  const perUnit = self?.quota_per_unit;
  const tickers = useMemo(
    () =>
      Object.fromEntries(
        (market?.symbols || []).map((item) => [item.symbol, item.ticker]),
      ),
    [market],
  );
  const openSymbol = useCallback(
    (next) => navigate(`/trade/${next}`),
    [navigate],
  );
  const openFutures = useCallback(
    (next) => navigate(`/trade/futures/${next}`),
    [navigate],
  );
  const backToSpotList = useCallback(() => navigate('/trade'), [navigate]);
  const backToFuturesList = useCallback(
    () => navigate('/trade/futures'),
    [navigate],
  );
  const onNotice = useCallback(() => {
    loadSelf();
    setNoticeKey((value) => value + 1);
  }, [loadSelf]);

  const spotFuturesTarget =
    spotItem?.futures && self?.futures?.enabled ? spotItem.futures : '';
  const switchSpotToFutures = useMemo(
    () => (spotFuturesTarget ? () => openFutures(spotFuturesTarget) : null),
    [spotFuturesTarget, openFutures],
  );

  const futuresSpotTarget = futuresItem?.spot || '';
  const switchFuturesToSpot = useMemo(
    () => (futuresSpotTarget ? () => openSymbol(futuresSpotTarget) : null),
    [futuresSpotTarget, openSymbol],
  );

  const hasShortPlay =
    self?.short_events?.enabled ||
    self?.sprint?.enabled ||
    self?.prediction ||
    isShortHub;

  const navItems = [
    { key: 'spot', path: '/trade', label: t('现货'), Icon: CandlestickChart },
    { key: 'futures', path: '/trade/futures', label: t('合约'), Icon: Flame },
    ...(hasShortPlay
      ? [
          {
            key: 'short',
            path: '/trade/short',
            label: t('短线玩法'),
            Icon: Zap,
          },
        ]
      : []),
    {
      key: 'baskets',
      path: '/trade/baskets',
      label: t('策略组合'),
      Icon: Layers,
    },
    {
      key: 'arena',
      path: '/trade/arena',
      label: t('K线盲测'),
      Icon: Crosshair,
    },
    { key: 'assets', path: '/trade/assets', label: t('资产'), Icon: Wallet },
    ...(self?.leaderboard || isLeaderboard
      ? [
          {
            key: 'leaderboard',
            path: '/trade/leaderboard',
            label: t('排行榜'),
            Icon: Trophy,
          },
        ]
      : []),
    ...(self?.insights || isInsights
      ? [
          {
            key: 'insights',
            path: '/trade/insights',
            label: t('市场资讯'),
            Icon: Newspaper,
          },
        ]
      : []),
  ];

  const handleNavClick = (key, path) => {
    // 切换回现货/合约时，若之前已打开某个交易对且当前不在该标签，直接回到该交易对；
    // 若当前已在交易对详情页再点同一标签，则返回对应行情列表。
    if (key === 'spot' && activeNav !== 'spot' && spotSymbol) {
      navigate(`/trade/${spotSymbol}`);
      return;
    }
    if (key === 'futures' && activeNav !== 'futures' && futuresSymbol) {
      navigate(`/trade/futures/${futuresSymbol}`);
      return;
    }
    navigate(path);
  };

  return (
    <div className='mt-[60px] px-2 pb-6 md:px-4'>
      <div className='mx-auto flex max-w-[1440px] flex-col gap-4'>
        {showStrip && (
          <TickerStrip
            key={isFutures ? 'futures' : 'spot'}
            items={stripItems}
            feed={tickerFeed}
            current={isFutures ? futuresSymbol : spotSymbol}
            onOpen={isFutures ? openFutures : openSymbol}
            t={t}
          />
        )}
        <div className='trade-topbar'>
          <div className='flex flex-wrap items-center gap-3'>
            <button
              type='button'
              className='trade-brand-title'
              onClick={backToSpotList}
            >
              <span className='trade-brand-icon'>
                <CandlestickChart size={16} />
              </span>
              <Title heading={5} className='!mb-0'>
                {t('模拟盘')}
              </Title>
            </button>
            <nav className='trade-nav-pills' aria-label={t('模拟盘导航')}>
              {navItems.map(({ key, path, label, Icon }) => (
                <button
                  key={key}
                  type='button'
                  className={`trade-nav-pill${activeNav === key ? ' is-active' : ''}`}
                  onClick={() => handleNavClick(key, path)}
                >
                  <Icon size={14} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
          {self && (
            <div className='trade-stat-chips'>
              <NoticeBell perUnit={perUnit} onNotice={onNotice} t={t} />
              <div className='trade-stat-chip'>
                <Text type='tertiary' size='small' className='!text-[11px]'>
                  {t('总资产')}
                </Text>
                <div className='flex items-center gap-1.5'>
                  <Text strong className='trade-num text-sm'>
                    {formatUsdt(self.valuation?.equity, perUnit)} USDT
                  </Text>
                  {(self.bonus?.bonus_principal || 0) > 0 && (
                    <Tag size='small' color='amber'>
                      <span className='inline-flex items-center gap-0.5'>
                        <Gift size={11} />
                        {t('体验金')}
                      </span>
                    </Tag>
                  )}
                </div>
              </div>
              <div className='trade-stat-chip'>
                <Text type='tertiary' size='small' className='!text-[11px]'>
                  {t('今日盈亏')}
                </Text>
                <span
                  className={`trade-num text-sm font-semibold ${trendClass(self.today_pnl)}`}
                >
                  {formatSignedUsdt(self.today_pnl, perUnit)} USDT
                </span>
              </div>
              <Button
                size='small'
                theme='light'
                icon={<ArrowRightLeft size={14} />}
                onClick={() => setQuickTransfer('in')}
              >
                {t('划转')}
              </Button>
            </div>
          )}
        </div>
        {self && loadError && (
          <Banner type='warning' closeIcon={null} description={loadError} />
        )}
        {self && !self.enabled && (
          <Banner
            type='warning'
            closeIcon={null}
            description={t(
              '模拟盘暂未开放交易，账户里的资金可以在资产页转出。',
            )}
          />
        )}
        {self?.enabled && isFutures && !self.futures?.enabled && (
          <Banner
            type='warning'
            closeIcon={null}
            description={t('合约暂未开放开仓，已有的仓位可以平仓。')}
          />
        )}

        {!self ? (
          loadError ? (
            <Empty title={loadError}>
              <Button onClick={loadSelf}>{t('刷新')}</Button>
            </Empty>
          ) : (
            <Spin size='large' />
          )
        ) : (
          <>
            {mountedTabs.spot && (
              <div className={isSpot ? '' : 'hidden'}>
                {!market ? (
                  marketError ? (
                    <Empty title={marketError}>
                      <Button onClick={loadMarket}>{t('刷新')}</Button>
                    </Empty>
                  ) : (
                    <Spin size='large' />
                  )
                ) : (
                  <>
                    <div className={spotSymbol ? 'hidden' : ''}>
                      <MarketList
                        symbols={market.symbols}
                        quotes={isSpot && !spotSymbol ? quotes : EMPTY_QUOTES}
                        onOpen={openSymbol}
                        t={t}
                      />
                    </div>
                    {spotSymbol && !spotItem && (
                      <Empty title={t('这个交易对没有开放交易')}>
                        <Button onClick={backToSpotList}>
                          {t('返回行情列表')}
                        </Button>
                      </Empty>
                    )}
                    {spotItem && (
                      <TradeView
                        key={spotItem.symbol}
                        active={spotTerminalActive}
                        item={spotItem}
                        initialQuote={
                          spotTerminalActive
                            ? quotes[spotItem.symbol]
                            : undefined
                        }
                        allSymbols={market.symbols}
                        allQuotes={spotTerminalActive ? quotes : EMPTY_QUOTES}
                        self={self}
                        perUnit={perUnit}
                        feeBps={market.fee_bps}
                        tickerSymbols={showStrip ? symbols : null}
                        onTicker={publishTicker}
                        onBack={backToSpotList}
                        onOpenSymbol={openSymbol}
                        onSwitchFutures={switchSpotToFutures}
                        onAccountChanged={loadSelf}
                        noticeKey={noticeKey}
                        t={t}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {mountedTabs.futures && (
              <div className={isFutures ? '' : 'hidden'}>
                {!futures ? (
                  futuresError ? (
                    <Empty title={futuresError}>
                      <Button onClick={loadFutures}>{t('刷新')}</Button>
                    </Empty>
                  ) : (
                    <Spin size='large' />
                  )
                ) : (
                  <>
                    <div className={futuresSymbol ? 'hidden' : ''}>
                      <MarketList
                        futures
                        symbols={futures.symbols}
                        quotes={
                          isFutures && !futuresSymbol
                            ? futuresQuotes
                            : EMPTY_QUOTES
                        }
                        onOpen={openFutures}
                        t={t}
                      />
                    </div>
                    {futuresSymbol && !futuresItem && (
                      <Empty title={t('这个合约没有开放交易')}>
                        <Button onClick={backToFuturesList}>
                          {t('返回行情列表')}
                        </Button>
                      </Empty>
                    )}
                    {futuresItem && (
                      <FuturesView
                        key={futuresItem.symbol}
                        active={futuresTerminalActive}
                        item={futuresItem}
                        initialQuote={
                          futuresTerminalActive
                            ? futuresQuotes[futuresItem.symbol]
                            : undefined
                        }
                        allSymbols={futures.symbols}
                        allQuotes={
                          futuresTerminalActive ? futuresQuotes : EMPTY_QUOTES
                        }
                        self={self}
                        perUnit={perUnit}
                        market={futures}
                        tickerSymbols={showStrip ? futuresSymbols : null}
                        onTicker={publishTicker}
                        onBack={backToFuturesList}
                        onOpenSymbol={openFutures}
                        onSwitchSpot={switchFuturesToSpot}
                        onAccountChanged={loadSelf}
                        noticeKey={noticeKey}
                        t={t}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {mountedTabs.short && (
              <div className={isShortHub ? '' : 'hidden'}>
                <Suspense fallback={<Spin size='large' />}>
                  <ShortPlayHub
                    active={isShortHub}
                    initialTab={shortSubTab}
                    self={self}
                    perUnit={perUnit}
                    spotSymbols={market?.symbols || EMPTY_LIST}
                    futuresSymbols={futures?.symbols || EMPTY_LIST}
                    spotQuotes={isShortHub ? quotes : EMPTY_QUOTES}
                    futuresQuotes={isShortHub ? futuresQuotes : EMPTY_QUOTES}
                    onAccountChanged={loadSelf}
                    t={t}
                  />
                </Suspense>
              </div>
            )}

            {mountedTabs.baskets && (
              <div className={isBaskets ? '' : 'hidden'}>
                <Suspense fallback={<Spin size='large' />}>
                  <StrategiesHub
                    active={isBaskets}
                    self={self}
                    perUnit={perUnit}
                    spotMarket={market}
                    futuresMarket={futures}
                    spotQuotes={isBaskets ? quotes : EMPTY_QUOTES}
                    futuresQuotes={isBaskets ? futuresQuotes : EMPTY_QUOTES}
                    onOpenSpot={openSymbol}
                    onOpenFutures={openFutures}
                    onAccountChanged={loadSelf}
                    t={t}
                  />
                </Suspense>
              </div>
            )}

            {mountedTabs.arena && (
              <div className={isArena ? '' : 'hidden'}>
                <Suspense fallback={<Spin size='large' />}>
                  <ArenaView
                    active={isArena}
                    spotSymbols={market?.symbols || EMPTY_LIST}
                    futuresSymbols={futures?.symbols || EMPTY_LIST}
                    onOpenSpot={openSymbol}
                    onOpenFutures={openFutures}
                    t={t}
                  />
                </Suspense>
              </div>
            )}

            {mountedTabs.assets && (
              <div className={isAssets ? '' : 'hidden'}>
                <AssetsView
                  active={isAssets}
                  self={self}
                  perUnit={perUnit}
                  tickers={tickers}
                  onSelfChanged={setSelf}
                  onAccountChanged={loadSelf}
                  onOpenSymbol={openSymbol}
                  onOpenFutures={openFutures}
                  noticeKey={noticeKey}
                  t={t}
                />
              </div>
            )}

            {mountedTabs.leaderboard && (
              <div className={isLeaderboard ? '' : 'hidden'}>
                <LeaderboardView
                  active={isLeaderboard}
                  perUnit={perUnit}
                  onAccountChanged={loadSelf}
                  t={t}
                />
              </div>
            )}

            {mountedTabs.insights && (
              <div className={isInsights ? '' : 'hidden'}>
                {self.insights ? (
                  <InsightsView active={isInsights} t={t} />
                ) : (
                  <Empty title={t('市场资讯暂未开放')} />
                )}
              </div>
            )}
          </>
        )}

        {quickTransfer && self && (
          <TransferModal
            direction={quickTransfer}
            self={self}
            perUnit={perUnit}
            onClose={() => setQuickTransfer(null)}
            onDone={(nextSelf) => {
              if (nextSelf) setSelf(nextSelf);
              else loadSelf();
              setQuickTransfer(null);
            }}
            t={t}
          />
        )}

        <Text type='tertiary' size='small' className='text-center'>
          {t('行情来自 Binance，按真实盘口逐档成交，只用于模拟交易。K 线图由')}{' '}
          <a
            href='https://www.tradingview.com/'
            target='_blank'
            rel='noopener noreferrer'
          >
            TradingView Lightweight Charts™
          </a>{' '}
          {t('提供。')}
        </Text>
      </div>
    </div>
  );
};

export default Trade;
