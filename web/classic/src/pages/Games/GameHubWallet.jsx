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
  Spin,
  Tooltip,
  Typography,
} from '@douyinfe/semi-ui';
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Coins,
  ExternalLink,
  Send,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { showError, timestamp2string } from '../../helpers';
import { renderQuota } from '../../helpers/render';
import { discoverInjectedWallets } from '../../helpers/ethereumWallet';
import GameCoinRecords from './GameCoinRecords';
import { formatCoins, signed } from './common/api';

const { Text } = Typography;

export const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
// 兑换数量最多这么多位小数：游戏币按额度单位记账，1 个币是 500000 个单位时最小的数量是 0.000002。
export const CONVERT_DECIMALS = 6;

// 取浏览器里排名最靠前的 EVM 钱包(Rabby / MetaMask 等)，没有时提示安装。
export async function findInjectedWallet(t) {
  const wallets = await discoverInjectedWallets();
  if (!wallets.length) {
    showError(t('未检测到浏览器钱包，请安装 MetaMask 等 EVM 钱包'));
    return null;
  }
  return wallets[0].provider;
}

const GameHubWallet = ({
  loading,
  info,
  closed,
  balance,
  account,
  symbol,
  showConverted,
  showWagerNet,
  wagerNet,
  free,
  freeEarned,
  userQuota,
  userQuotaCoins,
  quotaPerCoin,
  deposit,
  depositAmount,
  setDepositAmount,
  depositNotice,
  depositing,
  onDeposit,
  convertEnabled,
  convertAmount,
  setConvertAmount,
  convertDailyLimit,
  convertRemaining,
  maxConvertAmount,
  converting,
  lockedWager,
  onConvert,
  subscriptionEnabled,
  subscriptionRequiresUnlock,
  withdraw,
  withdrawableBalance,
  boundAddress,
  withdrawLocked,
  withdrawAmount,
  setWithdrawAmount,
  withdrawing,
  onWithdraw,
  bindAddress,
  setBindAddress,
  binding,
  onSubmitBind,
  onUseWalletAddress,
  token,
  onWatchToken,
  recordsVersion,
  onFilterWager,
  onGoTrade,
  children,
}) => {
  const { t } = useTranslation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      <Spin spinning={loading}>
        <div className='games-wallet-bar'>
          <div className='games-wallet-bar-main'>
            <div className='games-card-head'>
              <span className='games-card-icon tone-amber'>
                <Coins size={18} />
              </span>
              <div>
                <span className='games-card-title'>{t('游戏币余额')}</span>
                <div className='games-balance-value na-tabular-nums'>
                  {formatCoins(balance)}
                  <span className='games-balance-symbol'>{symbol}</span>
                </div>
              </div>
            </div>
            <div className='games-balance-stats'>
              <div>
                <span>{t('累计获得')}</span>
                <strong className='na-tabular-nums'>
                  {formatCoins(account?.total_earned)}
                </strong>
              </div>
              {showConverted && (
                <div>
                  <span>{t('已兑换')}</span>
                  <strong className='na-tabular-nums'>
                    {formatCoins(account?.total_converted)}
                  </strong>
                </div>
              )}
              <div>
                <span>{t('已提现')}</span>
                <strong className='na-tabular-nums'>
                  {formatCoins(account?.total_withdrawn)}
                </strong>
              </div>
              {showWagerNet && (
                <div>
                  <span>{t('游戏输赢')}</span>
                  <strong className='na-tabular-nums'>
                    {signed(wagerNet)}
                  </strong>
                </div>
              )}
            </div>
            {free?.daily_limit > 0 && (
              <div className='games-free-limit'>
                {t(
                  '今日技巧与人机奖励 {{earned}} / {{limit}} {{symbol}}，同一 IP 下的账号共用，不含大转盘',
                  {
                    earned: formatCoins(freeEarned),
                    limit: free.daily_limit,
                    symbol,
                  },
                )}
              </div>
            )}
            {!closed &&
              !convertEnabled &&
              subscriptionRequiresUnlock &&
              lockedWager > 0 && (
                <Banner
                  type='warning'
                  closeIcon={null}
                  description={
                    <div className='flex flex-col gap-2 text-xs'>
                      <span>
                        {t(
                          '还需完成 {{wager}} {{symbol}} 有效下注（刺激玩法/对战/奖池）或模拟盘交易流水即可解锁游戏币购买订阅。',
                          {
                            wager: formatCoins(lockedWager),
                            symbol,
                          },
                        )}
                      </span>
                      <div className='flex flex-wrap gap-2'>
                        <Button
                          size='small'
                          theme='solid'
                          onClick={onFilterWager}
                        >
                          {t('去玩刺激玩法')}
                        </Button>
                        <Button size='small' onClick={onGoTrade}>
                          {t('去模拟盘交易')}
                        </Button>
                      </div>
                    </div>
                  }
                />
              )}
          </div>
          {!closed && (
            <div className='games-wallet-bar-actions'>
              {deposit?.enabled && (
                <Button
                  size='small'
                  icon={<Wallet size={14} />}
                  onClick={() => setDrawerOpen(true)}
                >
                  {t('转入游戏币')}
                </Button>
              )}
              {convertEnabled && (
                <Button
                  size='small'
                  icon={<ArrowRightLeft size={14} />}
                  onClick={() => setDrawerOpen(true)}
                >
                  {t('兑换为额度')}
                </Button>
              )}
              <Button
                size='small'
                icon={<Send size={14} />}
                onClick={() => setDrawerOpen(true)}
              >
                {t('提现到链上')}
              </Button>
              <Button
                size='small'
                theme={drawerOpen ? 'light' : 'solid'}
                icon={
                  drawerOpen ? (
                    <ChevronUp size={14} />
                  ) : (
                    <ChevronDown size={14} />
                  )
                }
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((open) => !open)}
              >
                {drawerOpen ? t('收起钱包') : t('资金操作')}
              </Button>
            </div>
          )}
        </div>

        {!closed && drawerOpen && (
          <div className='games-wallet-drawer'>
            <div className='games-wallet'>
              {deposit?.enabled && (
                <div className='games-card'>
                  <div className='games-card-head'>
                    <span className='games-card-icon tone-amber'>
                      <Wallet size={18} />
                    </span>
                    <span className='games-card-title'>
                      {t('余额转入游戏币')}
                    </span>
                  </div>
                  <Text type='tertiary' size='small'>
                    {t('1 美元余额 = 1 {{symbol}}，当前平台余额 {{quota}}', {
                      symbol,
                      quota: renderQuota(userQuota),
                    })}
                  </Text>
                  <Text type='tertiary' size='small'>
                    {depositNotice}
                  </Text>
                  <div className='games-field-row'>
                    <InputNumber
                      className='games-field'
                      value={depositAmount}
                      min={0}
                      max={userQuotaCoins}
                      disabled={userQuotaCoins <= 0}
                      onChange={(value) =>
                        setDepositAmount(typeof value === 'number' ? value : 0)
                      }
                    />
                    <Button
                      disabled={userQuotaCoins <= 0}
                      onClick={() => setDepositAmount(userQuotaCoins)}
                    >
                      {t('全部')}
                    </Button>
                  </div>
                  <Button
                    theme='solid'
                    block
                    loading={depositing}
                    disabled={userQuotaCoins <= 0 || !(depositAmount > 0)}
                    onClick={onDeposit}
                  >
                    {t('转入游戏币')}
                  </Button>
                </div>
              )}

              {convertEnabled && (
                <div className='games-card'>
                  <div className='games-card-head'>
                    <span className='games-card-icon tone-primary'>
                      <ArrowRightLeft size={18} />
                    </span>
                    <span className='games-card-title'>{t('兑换为额度')}</span>
                  </div>
                  <Text type='tertiary' size='small'>
                    {subscriptionEnabled
                      ? t(
                          '1 个游戏币 = {{quota}} 额度，支持小数，打满有效流水后可兑换或用于购买订阅套餐',
                          {
                            quota: renderQuota(quotaPerCoin),
                          },
                        )
                      : t(
                          '1 个游戏币 = {{quota}} 额度，支持小数，打满有效流水后可兑换',
                          {
                            quota: renderQuota(quotaPerCoin),
                          },
                        )}
                  </Text>
                  {lockedWager > 0 ? (
                    <Banner
                      type='warning'
                      closeIcon={null}
                      description={
                        <div className='flex flex-col gap-2 text-xs'>
                          <span>
                            {t(
                              '还需完成 {{wager}} {{symbol}} 有效下注（刺激玩法/对战/奖池）或模拟盘交易流水即可解锁兑换。',
                              {
                                wager: formatCoins(lockedWager),
                                symbol,
                              },
                            )}
                          </span>
                          <div className='flex flex-wrap gap-2'>
                            <Button
                              size='small'
                              theme='solid'
                              onClick={onFilterWager}
                            >
                              {t('去玩刺激玩法')}
                            </Button>
                            <Button size='small' onClick={onGoTrade}>
                              {t('去模拟盘交易')}
                            </Button>
                          </div>
                        </div>
                      }
                    />
                  ) : (
                    <Text type='tertiary' size='small'>
                      {convertDailyLimit > 0
                        ? t(
                            '个人今日剩余可兑换 {{remaining}} / {{limit}} 美元额度',
                            {
                              remaining: formatCoins(convertRemaining),
                              limit: convertDailyLimit,
                            },
                          )
                        : t('当前不限制个人每日兑换上限')}
                    </Text>
                  )}
                  <div className='games-field-row'>
                    <InputNumber
                      className='games-field'
                      value={convertAmount}
                      min={0}
                      max={maxConvertAmount}
                      disabled={maxConvertAmount <= 0}
                      onChange={(value) =>
                        setConvertAmount(typeof value === 'number' ? value : 0)
                      }
                    />
                    <Button
                      disabled={maxConvertAmount <= 0}
                      onClick={() => setConvertAmount(maxConvertAmount)}
                    >
                      {t('全部')}
                    </Button>
                  </div>
                  <div className='games-preview'>
                    {t('可获得额度')}
                    <strong className='na-tabular-nums'>
                      {renderQuota(
                        Math.round((convertAmount || 0) * quotaPerCoin),
                      )}
                    </strong>
                  </div>
                  <Button
                    theme='solid'
                    block
                    loading={converting}
                    disabled={maxConvertAmount <= 0}
                    onClick={onConvert}
                  >
                    {t('开始兑换')}
                  </Button>
                </div>
              )}

              <div className='games-card'>
                <div className='games-card-head'>
                  <span className='games-card-icon tone-green'>
                    <Send size={18} />
                  </span>
                  <span className='games-card-title'>{t('提现到链上')}</span>
                </div>
                {withdraw?.enabled ? (
                  <>
                    <Text type='tertiary' size='small'>
                      {t(
                        '可提现至链上余额：{{amount}} {{symbol}}（游戏产出可提现，直充需游玩置换）',
                        {
                          amount: formatCoins(withdrawableBalance),
                          symbol,
                        },
                      )}
                    </Text>
                    <div className='games-withdraw-address'>
                      <span>{t('提现地址')}</span>
                      {boundAddress ? (
                        <Text
                          copyable={{ content: boundAddress }}
                          ellipsis={{ showTooltip: true }}
                          style={{ maxWidth: 170 }}
                        >
                          {boundAddress}
                        </Text>
                      ) : (
                        <Text type='warning'>{t('还没有绑定')}</Text>
                      )}
                      <Button
                        size='small'
                        onClick={() => setBindAddress(boundAddress)}
                      >
                        {boundAddress ? t('更换') : t('绑定')}
                      </Button>
                    </div>
                    {withdrawLocked && (
                      <Banner
                        type='warning'
                        closeIcon={null}
                        description={t(
                          '刚更换了提现地址，{{time}} 之前不能提现',
                          { time: timestamp2string(withdraw.unlock_at) },
                        )}
                      />
                    )}
                    <div className='games-field-row'>
                      <InputNumber
                        className='games-field'
                        value={withdrawAmount}
                        min={withdraw.min_amount}
                        max={withdraw.max_amount}
                        precision={0}
                        suffix={symbol}
                        onChange={(value) =>
                          setWithdrawAmount(
                            typeof value === 'number' ? value : 0,
                          )
                        }
                      />
                      <Button
                        theme='solid'
                        type='primary'
                        loading={withdrawing}
                        disabled={
                          !boundAddress ||
                          withdrawLocked ||
                          withdrawableBalance < 1 ||
                          withdraw.daily_remaining < 1
                        }
                        onClick={onWithdraw}
                      >
                        {t('提现')}
                      </Button>
                    </div>
                    <Text type='tertiary' size='small'>
                      {t('单次提现 {{min}} – {{max}} {{symbol}}，不收手续费', {
                        min: withdraw.min_amount,
                        max: withdraw.max_amount,
                        symbol,
                      })}
                    </Text>
                    <Text type='tertiary' size='small'>
                      {t(
                        '今日全站剩余提现额度 {{remaining}} / {{limit}} {{symbol}}',
                        {
                          remaining: withdraw.daily_remaining,
                          limit: withdraw.daily_limit,
                          symbol,
                        },
                      )}
                    </Text>
                  </>
                ) : (
                  <Banner
                    type='warning'
                    closeIcon={null}
                    description={t('链上提现暂未开放')}
                  />
                )}
                {token?.address && (
                  <div className='games-token'>
                    <span>{t('代币合约')}</span>
                    <Text
                      copyable={{ content: token.address }}
                      ellipsis={{ showTooltip: true }}
                      className='games-token-address'
                    >
                      {token.address}
                    </Text>
                    <Tooltip content={t('添加到钱包')}>
                      <Button
                        size='small'
                        theme='borderless'
                        icon={<Wallet size={14} />}
                        aria-label={t('添加到钱包')}
                        onClick={onWatchToken}
                      />
                    </Tooltip>
                    {token.explorer_url && (
                      <Tooltip content={t('在区块浏览器查看')}>
                        <Button
                          size='small'
                          theme='borderless'
                          icon={<ExternalLink size={14} />}
                          aria-label={t('在区块浏览器查看')}
                          onClick={() =>
                            window.open(
                              `${token.explorer_url}/token/${token.address}`,
                              '_blank',
                              'noopener,noreferrer',
                            )
                          }
                        />
                      </Tooltip>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Spin>

      {children}

      <Modal
        title={boundAddress ? t('更换提现地址') : t('绑定提现地址')}
        visible={bindAddress !== null}
        confirmLoading={binding}
        onOk={onSubmitBind}
        onCancel={() => setBindAddress(null)}
      >
        <Input
          value={bindAddress || ''}
          placeholder={t('收款钱包地址，0x 开头')}
          onChange={setBindAddress}
          suffix={
            <Button
              theme='borderless'
              size='small'
              icon={<Wallet size={14} />}
              onClick={onUseWalletAddress}
            >
              {t('使用钱包地址')}
            </Button>
          }
        />
        <ul className='games-rules games-bind-rules'>
          <li>{t('保存地址需要先通过安全验证')}</li>
          <li>{t('第一次绑定马上可以提现')}</li>
          <li>
            {t(
              '更换地址后 24 小时内不能提现，账号被盗时你有时间发现，对方也不能马上把游戏币提走',
            )}
          </li>
        </ul>
      </Modal>

      {/* 等账户信息加载成功再拉记录：游戏中心关闭时记录接口同样会失败，避免重复报错。 */}
      {info && !closed && (
        <GameCoinRecords
          version={recordsVersion}
          symbol={symbol}
          explorerUrl={token?.explorer_url}
          chainId={token?.chain_id}
        />
      )}
    </>
  );
};

export default GameHubWallet;
