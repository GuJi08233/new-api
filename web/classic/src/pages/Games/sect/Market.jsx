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
import { Button, InputNumber, Select, Tag } from '@douyinfe/semi-ui';
import { ArrowUpDown, Gift, History, Package, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList } from '../common/SideBox';
import {
  gameGet,
  gamePostOnce,
  requestReceiptFor,
  settleRequestReceipt,
} from '../common/api';
import { playSound } from '../common/sound';
import { useWendao } from '../wendao/store';
import HaggleBoothPanel from './HaggleBoothPanel';
import { haggleDayStart, haggleItems } from './haggle_advisor';
import MarketAppraiseCard from './MarketAppraiseCard';
import SectMarketAdvisorPanel from './SectMarketAdvisorPanel';
import { marketAdvisorView } from './sect_market_advisor';
import { formatAmount, formatLeft, goodsName, useSectText } from './parts';

// 货物分类：资源(herb/ore/essence)、丹药(pill_*)、灵药(rare_*)。
export function goodsCategory(goods) {
  if (!goods) return 'all';
  if (goods.startsWith('pill_')) return 'pill';
  if (goods.startsWith('rare_')) return 'rare';
  return 'resource';
}

// 缺省参考单价(灵石/份)，在当前市场无同种挂单时供快捷定价按钮参考。
const BASE_UNIT_PRICE = {
  herb: 1,
  ore: 2,
  essence: 15,
  pill_heal: 60,
  pill_qi: 120,
  pill_peiyuan: 200,
  pill_break: 400,
  pill_marrow: 1500,
  rare_zhuguo: 160,
  rare_lingzhi: 320,
  rare_lotus: 900,
};

// 宗门或主角(器魂)里这种货物现在有多少。
function stockOf(sect, goods, heroEssence = 0) {
  if (goods === 'essence') return heroEssence || 0;
  if (goods === 'herb' || goods === 'ore') return sect.res?.[goods] || 0;
  if (goods.startsWith('pill_')) return sect.pills?.[goods.slice(5)] || 0;
  if (goods.startsWith('rare_')) return sect.rare?.[goods.slice(5)] || 0;
  return 0;
}

// 计算一种货物在当前挂单里的参考单价（优先取在售均价，否则回退缺省基价）。
function referenceUnitPrice(goods, listings = []) {
  const units = listings
    .filter((row) => row.goods === goods && row.price > 0 && row.count > 0)
    .map((row) => row.price / row.count);
  if (units.length > 0) {
    return units.reduce((sum, n) => sum + n, 0) / units.length;
  }
  return BASE_UNIT_PRICE[goods] || 10;
}

// 交易金额保留每一颗灵石，库存和货物数量仍可简写。
function formatPrice(value) {
  return Number(value).toLocaleString();
}

// 一单：货物与数量、单价与总价、谁挂的、还剩多久；action 是右边的按钮。
const ListingRow = ({ row, view, children, note }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const unit = row.price / row.count;
  return (
    <div className='sc-listing sc-market-row'>
      <div className='sc-listing-top'>
        <strong>
          {goodsName(text, row.goods)} ×{formatAmount(row.count)}
        </strong>
        <span className='sc-chip is-stone'>
          {row.price > 0
            ? t('{{price}} 灵石', { price: formatPrice(row.price) })
            : t('赠送')}
        </span>
        {row.price > 0 && row.count > 1 && (
          <span className='sc-muted na-tabular-nums'>
            {t('单价 {{n}}', {
              n: unit >= 10 ? Math.round(unit) : unit.toFixed(2),
            })}
          </span>
        )}
      </div>
      <div className='sc-listing-foot'>
        <div className='sc-listing-meta'>
          {note ?? (
            <span className='sc-muted'>
              {view.names[row.seller_id] || `#${row.seller_id}`}
            </span>
          )}
        </div>
        <div className='sc-listing-actions'>{children}</div>
      </div>
    </div>
  );
};

// 挂单表单：选货物、数量、总价，提供快捷定价按钮，可以指名卖给一位道友(指名时可以 0 灵石赠送)。
const ListingForm = ({ view, sect, busy, act, friends }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const rules = view.rules;
  const [goods, setGoods] = useState(rules.goods[0].key);
  const [count, setCount] = useState(rules.goods[0].min);
  const [price, setPrice] = useState(100);
  const [target, setTarget] = useState(0);
  const good = rules.goods.find((g) => g.key === goods) || rules.goods[0];
  const heroEssence = view.hero_essence || 0;
  const needsHero = goods === 'essence' && view.has_hero === false;
  const have = stockOf(sect, goods, heroEssence);
  const tax = Math.floor((price * rules.tax_pct) / 100);
  const refUnit = referenceUnitPrice(goods, view.listings);
  const refTotal = Math.max(1, Math.round(refUnit * Math.max(count, 1)));
  const clampPrice = (v) =>
    Math.min(rules.max_price, Math.max(1, Math.round(v)));
  const quickPrices = [
    { key: 'low', label: t('低价 -10%'), value: clampPrice(refTotal * 0.9) },
    { key: 'mid', label: t('参考价'), value: clampPrice(refTotal) },
    { key: 'high', label: t('偏高 +15%'), value: clampPrice(refTotal * 1.15) },
  ];
  const valid =
    view.mine.length < rules.max_listings &&
    !needsHero &&
    count >= good.min &&
    count <= Math.min(good.max, have) &&
    price >= 0 &&
    price <= rules.max_price &&
    (price > 0 || target > 0);
  return (
    <div className='sc-recipe sc-market-form'>
      <div className='sc-market-fields'>
        <div className='sc-market-field is-full'>
          <Select
            size='small'
            className='sc-market-select'
            value={goods}
            onChange={(value) => {
              const next = rules.goods.find((g) => g.key === value);
              setGoods(value);
              setCount(next.min);
            }}
            optionList={rules.goods.map((g) => ({
              value: g.key,
              label: `${goodsName(text, g.key)}（${formatAmount(stockOf(sect, g.key, heroEssence))}）`,
            }))}
          />
        </div>
        <label className='sc-market-field'>
          <span className='sc-muted'>{t('数量')}</span>
          <InputNumber
            size='small'
            className='sc-market-num'
            min={good.min}
            max={good.max}
            value={count}
            onChange={(value) => setCount(Math.floor(Number(value) || 0))}
          />
        </label>
        <label className='sc-market-field'>
          <span className='sc-muted'>{t('总价')}</span>
          <InputNumber
            size='small'
            className='sc-market-num'
            min={0}
            max={rules.max_price}
            value={price}
            onChange={(value) => setPrice(Math.floor(Number(value) || 0))}
          />
        </label>
        <div className='sc-market-field is-full'>
          <span className='sc-muted'>{t('卖给')}</span>
          <Select
            size='small'
            className='sc-market-select'
            value={target}
            onChange={setTarget}
            optionList={[
              { value: 0, label: t('所有掌门') },
              ...friends.map((f) => ({ value: f.user_id, label: f.name })),
            ]}
          />
        </div>
      </div>
      <div className='sc-market-quick-prices' data-testid='market-quick-prices'>
        <span className='sc-muted'>{t('快捷定价')}</span>
        {quickPrices.map((preset) => (
          <Button
            key={preset.key}
            size='small'
            theme='light'
            disabled={busy}
            onClick={() => setPrice(preset.value)}
          >
            {preset.label}（{formatPrice(preset.value)}）
          </Button>
        ))}
        {target > 0 && (
          <Button
            size='small'
            theme='light'
            disabled={busy}
            onClick={() => setPrice(0)}
          >
            {t('0 灵石赠送')}
          </Button>
        )}
      </div>
      <div className='sc-building-foot'>
        <span className='sc-muted'>
          {price > 0
            ? t('成交后得灵石 {{n}}（抽成 {{tax}}）', {
                n: formatPrice(price - tax),
                tax: formatPrice(tax),
              })
            : target > 0
              ? t('0 灵石就是赠送')
              : t('卖给所有掌门时要标价')}
        </span>
        <span className='sc-spacer' />
        <Button
          size='small'
          theme='solid'
          disabled={busy || !valid}
          onClick={() => act('list', { goods, count, price, target })}
        >
          {target > 0 && price === 0 ? t('赠送') : t('挂出')}
        </Button>
      </div>
      {needsHero ? (
        <span className='sc-hint'>
          {t('需先在历练中创建主角，方可买卖器魂')}
        </span>
      ) : (
        count > have && (
          <span className='sc-hint'>
            {t('库存只有 {{n}}', { n: formatAmount(have) })}
          </span>
        )
      )}
    </div>
  );
};

// 万宝阁页。post 是宗门页的请求(共用忙碌状态与错误提示)，onSect 收下操作之后的最新宗门。
const Market = ({ sect, now: sharedNow, busy, post, onSect }) => {
  const { t } = useTranslation();
  const shell = useWendao();
  const text = useSectText();
  const [view, setView] = useState(null);
  const [category, setCategory] = useState('all');
  const [goods, setGoods] = useState('');
  const [sortBy, setSortBy] = useState('unit_asc');
  const [friends, setFriends] = useState([]);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const writeDisabled = busy || refreshRequired;
  const hall = sect.buildings.find((b) => b.key === 'hall')?.level || 0;
  const now = sharedNow ?? view?.now;
  const lastExpiryRefresh = useRef(0);
  const loadSeqRef = useRef(0);
  const queryRef = useRef({ goods: '', page: 0 });
  const pendingReceipts = useRef(new Map());
  const nowRef = useRef(sharedNow ?? view?.now);
  const mountedRef = useRef(true);
  nowRef.current = sharedNow ?? view?.now;
  const booth = sect.haggle_booth;
  const boothStart = useMemo(() => haggleDayStart(booth?.day), [booth?.day]);
  const appraisal = sect.founded && sect.market_appraise;
  const dayStart = appraisal && Date.parse(appraisal.day) / 1000;
  const appraisalExpired = Boolean(
    appraisal && (now < dayStart || now >= dayStart + 86400),
  );
  const boothExpired =
    sect.founded &&
    (boothStart == null || now < boothStart || now >= boothStart + 86400);
  const syncSectState = shell?.syncSectState;
  const advisorView = useMemo(
    () => marketAdvisorView({ sect, market: view }),
    [sect, view],
  );
  useEffect(() => {
    if ((boothExpired || appraisalExpired) && !busy) syncSectState?.();
  }, [boothExpired, appraisalExpired, busy, syncSectState]);

  const load = useCallback(
    async (query = queryRef.current) => {
      // 切换条件时立即作废旧查询。写后即使地址相同也不能复用提交前的 GET。
      const seq = ++loadSeqRef.current;
      queryRef.current = query;
      setGoods(query.goods);
      setLoadFailed(false);
      const params = new URLSearchParams({ page: String(query.page) });
      if (query.goods) params.set('goods', query.goods);
      const response = await gameGet(
        `/api/game/wendao/sect/market?${params}`,
        t,
        {
          disableDuplicate: true,
        },
      );
      if (seq !== loadSeqRef.current) return;
      if (!response.data) {
        setLoadFailed(true);
        return;
      }
      setView(response.data);
      setRefreshRequired(false);
    },
    [t],
  );
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    load();
    return () => {
      loadSeqRef.current++;
    };
  }, [load]);
  // 同一秒到期的单合并刷新。过期未取回的单会留在快照里，旧响应也不能触发重复请求。
  useEffect(() => {
    if (!view || writeDisabled) return;
    const since = Math.max(view.now, lastExpiryRefresh.current);
    const expired = [view.listings, view.offers, view.mine].some((rows) =>
      rows.some((row) => row.expires_at > since && row.expires_at <= now),
    );
    if (!expired) return;
    lastExpiryRefresh.current = now;
    load();
  }, [writeDisabled, load, now, view]);
  useEffect(() => {
    let active = true;
    gameGet('/api/game/wendao/sect/garden/neighbors', t).then((response) => {
      if (active) setFriends(response.data?.neighbors || []);
    });
    return () => {
      active = false;
    };
  }, [t]);

  // 父页的 post 只返回 data，在它处理错误前按玩家、操作和原参数保存未决收据。
  const self = view?.self;
  const sendMarketRequest = useCallback(
    async (url, body, translate) => {
      // 丢包后若只读同步已确认上一轮降价，同一摊的下一轮试探须换新收据。
      const patience =
        body.action === 'haggle_bid'
          ? haggleItems(booth).find((item) => item.slot === body.slot)?.patience
          : undefined;
      const key = JSON.stringify([self, url, body, patience]);
      const pending = pendingReceipts.current;
      const receipt = pending.get(key) || { current: null };
      pending.set(key, receipt);
      const requestId = requestReceiptFor(receipt, key);
      const response = await gamePostOnce(
        url,
        { ...body, request_id: requestId },
        translate,
      );
      // 空响应既没有确认状态，也没有明确拒绝，手动重试仍须使用同一张收据。
      if (!response.data && !response.error) {
        return { error: translate('网络异常，请稍后重试'), network: true };
      }
      if (!response.auth && !response.limited) {
        settleRequestReceipt(receipt, response);
        if (!receipt.current) pending.delete(key);
      }
      return response;
    },
    [booth, self],
  );

  const appraise = useCallback(
    async (body) => {
      const data = await post(
        '/api/game/wendao/sect/market/appraise',
        body,
        sendMarketRequest,
      );
      if (!mountedRef.current) return;
      if (!data?.sect) {
        syncSectState?.();
        return;
      }
      const responseDay = data.sect.market_appraise?.day;
      const liveNow = nowRef.current;
      const liveDay =
        Number.isFinite(liveNow) && liveNow > 0
          ? new Date(liveNow * 1000).toISOString().slice(0, 10)
          : null;
      if (responseDay && liveDay && responseDay !== liveDay) {
        syncSectState?.();
        return;
      }
      onSect(data.sect);
    },
    [post, sendMarketRequest, syncSectState, onSect],
  );

  const haggle = async (action, fields) => {
    if (writeDisabled || boothExpired) return;
    const data = await post(
      '/api/game/wendao/sect/action',
      { action, ...fields },
      sendMarketRequest,
    );
    if (!data?.sect) {
      syncSectState?.();
      return;
    }
    onSect(data.sect);
    playSound(action === 'haggle_buy' ? 'coin' : 'click');
  };

  const act = async (action, body) => {
    if (writeDisabled) return;
    const data = await post(
      `/api/game/wendao/sect/market/${action}`,
      body,
      sendMarketRequest,
    );
    if (!data) {
      load();
      return;
    }
    playSound(action === 'buy' ? 'coin' : 'click');
    loadSeqRef.current++;
    if (data.sect) onSect(data.sect);
    if (data.refresh_required) {
      shell?.notify?.(t('已提交'), 'success');
      shell?.syncSectState?.();
    }
    // POST 的完整视图只对应未筛选的第一页。等待写入时玩家可能已切换条件。
    const query = queryRef.current;
    if (data.refresh_required || query.goods || query.page > 0) {
      setRefreshRequired(true);
      load();
      return;
    }
    setLoadFailed(false);
    setView(data);
  };

  const categoryTabs = useMemo(
    () => [
      { key: 'all', label: t('全部') },
      { key: 'resource', label: t('资源') },
      { key: 'pill', label: t('丹药') },
      { key: 'rare', label: t('灵药') },
    ],
    [t],
  );

  const visibleListings = useMemo(() => {
    const rows = (view?.listings || []).filter(
      (row) =>
        (!goods || row.goods === goods) &&
        (category === 'all' || goodsCategory(row.goods) === category),
    );
    return [...rows].sort((a, b) => {
      if (sortBy === 'newest') {
        return (b.expires_at || 0) - (a.expires_at || 0) || b.id - a.id;
      }
      const ua = a.count > 0 ? a.price / a.count : Infinity;
      const ub = b.count > 0 ? b.price / b.count : Infinity;
      return ua - ub || a.id - b.id;
    });
  }, [category, goods, sortBy, view?.listings]);

  const notice = (refreshRequired || loadFailed) && (
    <div className='sc-hint' role='status'>
      {refreshRequired && t('已提交')}
      {loadFailed && (
        <Button size='small' onClick={() => load()}>
          {t('加载失败，请刷新重试')}
        </Button>
      )}
    </div>
  );
  if (!view) return notice;
  const rules = view.rules;
  const canTrade = hall >= rules.min_hall;
  const stone = sect.res?.stone || 0;
  const filteredGoodsOptions = rules.goods.filter(
    (g) => category === 'all' || goodsCategory(g.key) === category,
  );
  const renderBuyRow = (row) => {
    const expired = row.expires_at <= now;
    const lockedEssence = row.goods === 'essence' && view.has_hero === false;
    return (
      <ListingRow key={row.id} row={row} view={view}>
        <span className='sc-muted'>
          {expired ? t('已过期') : formatLeft(row.expires_at - now, t)}
        </span>
        <Button
          size='small'
          theme='solid'
          disabled={
            writeDisabled ||
            !canTrade ||
            expired ||
            stone < row.price ||
            lockedEssence
          }
          onClick={() => act('buy', { id: row.id })}
        >
          {lockedEssence
            ? t('需创主角')
            : row.price > 0
              ? t('买下')
              : t('收下')}
        </Button>
      </ListingRow>
    );
  };
  return (
    <div className='sc-market'>
      {notice}
      <SectMarketAdvisorPanel {...advisorView} />
      {appraisal && !appraisalExpired && (
        <MarketAppraiseCard
          key={appraisal.day}
          view={appraisal}
          busy={writeDisabled}
          onAction={appraise}
        />
      )}
      {!boothExpired && (
        <HaggleBoothPanel sect={sect} busy={writeDisabled} act={haggle} />
      )}
      <RuleList
        items={[
          t(
            '掌门之间用灵石买卖灵草、玄铁、器魂、丹药与灵药；挂单时货物押在阁里，挂 {{days}} 天没卖出就过期，可以取回',
            { days: Math.round(rules.ttl / 86400) },
          ),
          t(
            '成交时万宝阁抽走 {{pct}}% 灵石；可以指名卖给一位道友，指名时标 0 灵石就是赠送',
            { pct: rules.tax_pct },
          ),
          t('主殿 {{n}} 级起才能买卖；万宝阁只流通宗门的东西，不涉及游戏币', {
            n: rules.min_hall,
          }),
        ]}
      />
      {view.offers.length > 0 && (
        <>
          <h4 className='sc-heading'>
            <Gift size={16} />
            {t('道友指名给你')}
          </h4>
          <div className='sc-listings'>{view.offers.map(renderBuyRow)}</div>
        </>
      )}
      <h4 className='sc-heading'>
        <Store size={16} />
        {t('在售')}
        <span className='sc-spacer' />
        <Select
          size='small'
          className='sc-market-filter'
          value={goods}
          onChange={(value) => load({ goods: value, page: 0 })}
          optionList={[
            { value: '', label: t('全部货物') },
            ...filteredGoodsOptions.map((g) => ({
              value: g.key,
              label: goodsName(text, g.key),
            })),
          ]}
        />
      </h4>
      <div className='sc-market-toolbar' data-testid='market-toolbar'>
        <div className='sc-market-cats' role='group' aria-label={t('货物分类')}>
          {categoryTabs.map((item) => (
            <button
              key={item.key}
              type='button'
              className={`sc-market-cat${category === item.key ? ' is-active' : ''}`}
              aria-pressed={category === item.key}
              onClick={() => {
                setCategory(item.key);
                const clearGoods =
                  goods &&
                  item.key !== 'all' &&
                  goodsCategory(goods) !== item.key;
                if (clearGoods || queryRef.current.page > 0) {
                  load({ goods: clearGoods ? '' : goods, page: 0 });
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Button
          size='small'
          theme='light'
          icon={<ArrowUpDown size={13} />}
          data-testid='market-sort-toggle'
          onClick={() =>
            setSortBy((prev) => (prev === 'unit_asc' ? 'newest' : 'unit_asc'))
          }
        >
          {sortBy === 'unit_asc' ? t('单价从低到高') : t('最新挂单')}
        </Button>
      </div>
      {visibleListings.length === 0 ? (
        <p className='sc-muted'>{t('现在没有人在卖')}</p>
      ) : (
        <div className='sc-listings' data-testid='market-listings'>
          {visibleListings.map(renderBuyRow)}
        </div>
      )}
      {(view.page > 0 || view.more) && (
        <div className='sc-building-foot sc-market-pager'>
          <Button
            size='small'
            disabled={view.page === 0}
            onClick={() => load({ goods, page: view.page - 1 })}
          >
            {t('上一页')}
          </Button>
          <span className='sc-muted'>
            {t('第 {{n}} 页', { n: view.page + 1 })}
          </span>
          <Button
            size='small'
            disabled={!view.more}
            onClick={() => load({ goods, page: view.page + 1 })}
          >
            {t('下一页')}
          </Button>
        </div>
      )}
      <h4 className='sc-heading'>
        <Package size={16} />
        {t('我的挂单 {{n}} / {{max}}', {
          n: view.mine.length,
          max: rules.max_listings,
        })}
      </h4>
      {canTrade ? (
        <ListingForm
          view={view}
          sect={sect}
          busy={writeDisabled}
          act={act}
          friends={friends}
        />
      ) : (
        <p className='sc-hint'>
          {t('主殿升到 {{n}} 级才能在万宝阁买卖', { n: rules.min_hall })}
        </p>
      )}
      {view.mine.length > 0 && (
        <div className='sc-listings'>
          {view.mine.map((row) => {
            const expired = row.expires_at <= now;
            return (
              <ListingRow
                key={row.id}
                row={row}
                view={view}
                note={
                  <>
                    {row.target_id > 0 && (
                      <Tag size='small' color='green'>
                        {t('指名：{{name}}', {
                          name: view.names[row.target_id] || row.target_id,
                        })}
                      </Tag>
                    )}
                    <span className={expired ? 'sc-hint' : 'sc-muted'}>
                      {expired
                        ? t('已过期')
                        : t('{{time}}后过期', {
                            time: formatLeft(row.expires_at - now, t),
                          })}
                    </span>
                  </>
                }
              >
                <Button
                  size='small'
                  disabled={writeDisabled}
                  onClick={() => act('cancel', { id: row.id })}
                >
                  {expired ? t('取回') : t('撤下')}
                </Button>
              </ListingRow>
            );
          })}
        </div>
      )}
      {view.trades.length > 0 && (
        <>
          <h4 className='sc-heading'>
            <History size={16} />
            {t('成交记录')}
          </h4>
          <ul className='sc-log'>
            {view.trades.map((row) => {
              const sold = row.seller_id === view.self;
              const name = goodsName(text, row.goods);
              const gift = row.price === 0;
              return (
                <li key={row.id}>
                  {gift
                    ? sold
                      ? t('赠给{{who}}：{{goods}} ×{{n}}', {
                          who: view.names[row.buyer_id] || row.buyer_id,
                          goods: name,
                          n: formatAmount(row.count),
                        })
                      : t('收下{{who}}赠送的{{goods}} ×{{n}}', {
                          who: view.names[row.seller_id] || row.seller_id,
                          goods: name,
                          n: formatAmount(row.count),
                        })
                    : sold
                      ? t('卖给{{who}}：{{goods}} ×{{n}}，得灵石 {{stone}}', {
                          who: view.names[row.buyer_id] || row.buyer_id,
                          goods: name,
                          n: formatAmount(row.count),
                          stone: formatPrice(row.price - row.tax),
                        })
                      : t('从{{who}}买到：{{goods}} ×{{n}}，花灵石 {{stone}}', {
                          who: view.names[row.seller_id] || row.seller_id,
                          goods: name,
                          n: formatAmount(row.count),
                          stone: formatPrice(row.price),
                        })}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};

export default Market;
