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
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, Modal } from '@douyinfe/semi-ui';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import {
  Castle,
  Footprints,
  Gamepad2,
  Map as MapIcon,
  MountainSnow,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import { renderQuota } from '../../helpers/render';
import { isEthereumUserRejected } from '../../helpers/ethereumWallet';
import { UserContext } from '../../context/User';
import {
  GAME_KINDS,
  GAME_ORDER,
  getGameKindMap,
  getGameMetaMap,
  getGameSectionMap,
} from '../../constants';
import { formatCoins, gameGet } from './common/api';
import { setGameCalendar } from './common/gameAchievements';
import { getHubRewards, randomGameCandidates } from './common/hubRewards';
import { listUserPendingReplays } from './common/gameStorage';
import { useGameLibrary } from './common/useGameLibrary';
import { getClassText } from './dungeon/text';
import { getPathText, getRealmNames } from './sect/text';
import { REGION_IDS, getRegionText } from './wendao/duel/text';
import GameHubWallet, {
  ADDRESS_PATTERN,
  CONVERT_DECIMALS,
  findInjectedWallet,
} from './GameHubWallet';
import GameHubCatalog, { ILLUSTRATION_SIZE } from './GameHubCatalog';
import GameHubAchievements from './GameHubAchievements';
import { AchievementToast } from './common/effects';
import { HUB_ART } from './common/gameArt';
import './games.css';

const Games = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [userState, userDispatch] = useContext(UserContext);
  const userId = userState?.user?.id;
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeRooms, setActiveRooms] = useState([]);
  const [pendingReplays, setPendingReplays] = useState([]);
  const lobbyOffsetRef = useRef(0);
  const [convertAmount, setConvertAmount] = useState(1);
  const [converting, setConverting] = useState(false);
  const [depositAmount, setDepositAmount] = useState(1);
  const [depositing, setDepositing] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState(1);
  const [withdrawing, setWithdrawing] = useState(false);
  // 绑定提现地址的弹窗：bindAddress 是正在填写的地址，为 null 时弹窗关闭。
  const [bindAddress, setBindAddress] = useState(null);
  const [binding, setBinding] = useState(false);
  const [recordsVersion, setRecordsVersion] = useState(0);
  const [kindFilter, setKindFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState('all');
  const { favorites, recent, toggleFavorite } = useGameLibrary();

  const loadInfo = useCallback(async () => {
    try {
      const res = await API.get('/api/game/self');
      if (res.data.success) {
        setGameCalendar(res.data.data);
        setInfo(res.data.data);
        const dailyLimit = res.data.data.convert?.daily_limit || 0;
        const maxConv =
          dailyLimit > 0
            ? Math.min(
                res.data.data.account?.balance || 0,
                res.data.data.convert?.daily_remaining || 0,
              )
            : res.data.data.account?.balance || 0;
        setConvertAmount((amount) => Math.min(Math.max(amount, 1), maxConv));
        setUnavailable('');
      } else {
        // 游戏中心关闭等情况下整页不可用，只显示原因，不再加载钱包和记录。
        setUnavailable(res.data.message);
      }
    } catch (error) {
      // 被风控封禁的 IP 收到 403，同样整页只显示原因；其他错误已由全局提示处理。
      if (error?.response?.status === 403) {
        setUnavailable(error.response.data?.message || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  // 与挑战一起刷新游戏中心的今日奖励、限额，日切由服务器决定。
  useEffect(() => {
    const remaining = info?.day_ends_at - info?.server_time;
    if (!(remaining > 0)) return;
    const timer = setTimeout(loadInfo, remaining * 1000);
    return () => clearTimeout(timer);
  }, [info, loadInfo]);

  const hasPvpGames = Boolean(
    info?.closed || info?.games?.some((game) => game.kind === 'pvp'),
  );
  const loadActiveRooms = useCallback(async () => {
    if (!hasPvpGames) {
      setActiveRooms([]);
      return;
    }
    const res = await gameGet('/api/game/lobby', t);
    if (!res.data) return;
    if (res.data.server_time) {
      lobbyOffsetRef.current = res.data.server_time - Date.now() / 1000;
    }
    setActiveRooms(res.data.active_rooms || []);
  }, [hasPvpGames, t]);

  useEffect(() => {
    loadActiveRooms();
  }, [loadActiveRooms]);

  const loadPendingReplays = useCallback(() => {
    setPendingReplays(listUserPendingReplays(() => localStorage, userId).value);
  }, [userId]);

  useEffect(() => {
    loadPendingReplays();
    const refreshLocal = () => loadPendingReplays();
    const refreshVisible = () => {
      if (!document.hidden) {
        loadPendingReplays();
        loadActiveRooms();
      }
    };
    window.addEventListener('storage', refreshLocal);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.removeEventListener('storage', refreshLocal);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [loadPendingReplays, loadActiveRooms]);

  const getLobbyOffset = useCallback(() => lobbyOffsetRef.current, []);

  const account = info?.account;
  const balance = account?.balance || 0;
  const userQuota = info?.user_quota || 0;
  const token = info?.token;
  const symbol = token?.symbol || '';
  const quotaPerCoin = info?.quota_per_coin || 0;
  const userQuotaCoins =
    quotaPerCoin > 0 ? Math.floor((userQuota / quotaPerCoin) * 1e6) / 1e6 : 0;
  const deposit = info?.deposit;
  const convert = info?.convert;
  const convertEnabled = Boolean(convert?.enabled);
  const subscription = info?.subscription;
  const subscriptionEnabled = Boolean(subscription?.enabled);
  const subscriptionRequiresUnlock =
    subscriptionEnabled && Boolean(subscription?.require_unlocked);
  const lockedWager = convert?.locked_wager ?? account?.locked_wager ?? 0;
  const convertDailyLimit = convert?.daily_limit || 0;
  const convertRemaining = convert?.daily_remaining || 0;
  const maxConvertAmount =
    lockedWager > 0
      ? 0
      : convertDailyLimit > 0
        ? Math.min(balance, convertRemaining)
        : balance;
  const withdraw = info?.withdraw;
  const withdrawEnabled = Boolean(withdraw?.enabled);
  const withdrawableBalance =
    withdraw?.withdrawable_balance ?? account?.withdrawable_balance ?? 0;
  const boundAddress = withdraw?.address || '';
  // 换绑提现地址之后的等待时间还没过时不能提现，unlock_at 是恢复的时间(秒)。
  const withdrawLocked = (withdraw?.unlock_at || 0) > Date.now() / 1000;
  // 游戏中心关闭后，只有还押着游戏币、没结束一局的玩家能打开这里：只列出那几个游戏，兑换、提现与记录都不开放。
  const closed = info?.closed === true;
  const gameMetaMap = getGameMetaMap(t);
  const kindMap = getGameKindMap(t);
  const sectionMap = getGameSectionMap(t);
  // 只列出前端认识的游戏，按 GAME_ORDER 排列。
  const free = info?.free;
  const catalog = (info?.games || [])
    .filter((game) => gameMetaMap[game.key])
    .sort((a, b) => GAME_ORDER.indexOf(a.key) - GAME_ORDER.indexOf(b.key));
  const rewards = getHubRewards(catalog, free);
  const { games, freeEarned, claimableCount, pendingReward, capped } = rewards;
  const kinds = GAME_KINDS.filter((kind) =>
    games.some((game) => game.kind === kind),
  );
  const searchText = query.trim().toLocaleLowerCase();
  const collectionGames =
    collection === 'rewards' ? rewards.availableGames : games;
  const shownGames = collectionGames.filter((game) => {
    if (kindFilter !== 'all' && game.kind !== kindFilter) return false;
    if (collection === 'favorites' && !favorites.includes(game.key))
      return false;
    if (collection === 'recent' && !recent.includes(game.key)) return false;
    const meta = gameMetaMap[game.key];
    return (
      !searchText ||
      `${game.key} ${meta.name} ${meta.description}`
        .toLocaleLowerCase()
        .includes(searchText)
    );
  });
  if (collection === 'recent')
    shownGames.sort((a, b) => recent.indexOf(a.key) - recent.indexOf(b.key));
  const candidates = randomGameCandidates(games, shownGames, collection);
  const playRandomGame = () => {
    if (candidates.length === 0) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    navigate(`/games/${pick.key}`);
  };
  const showConverted = convertEnabled || (account?.total_converted || 0) > 0;
  // 下注、对战与奖池的累计输赢不计入累计获得，单独列出；没开放这些游戏、也没玩过时不显示。
  const wagerNet = account?.total_wager_net || 0;
  const showWagerNet =
    wagerNet !== 0 || games.some((game) => game.kind !== 'skill');
  const depositWagerMultiplier = deposit?.wager_multiplier ?? 0;

  let heroSubtitle = t('玩游戏赚取游戏币，体验各类休闲与竞技玩法。');
  if (info) {
    if (convertEnabled && withdrawEnabled) {
      heroSubtitle = t(
        '玩游戏赚取游戏币。游戏币可以兑换为账户额度，也可以提现到链上钱包。',
      );
    } else if (convertEnabled) {
      heroSubtitle = t(
        '玩游戏赚取游戏币。游戏币可以兑换为账户额度，也可以参与更多玩法。',
      );
    } else if (withdrawEnabled && subscriptionEnabled) {
      heroSubtitle = t(
        '玩游戏赚取游戏币。游戏币可用于购买订阅套餐，也可以提现到链上钱包。',
      );
    } else if (withdrawEnabled) {
      heroSubtitle = t(
        '玩游戏赚取游戏币。游戏币可参与更多玩法，也可以提现到链上钱包。',
      );
    } else if (subscriptionEnabled) {
      heroSubtitle = t(
        '玩游戏赚取游戏币。游戏币可用于购买订阅套餐，也可以参与更多玩法。',
      );
    }
  }

  let depositNotice = t(
    '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘',
  );
  if (convertEnabled) {
    if (depositWagerMultiplier > 0 && subscriptionEnabled) {
      depositNotice = t(
        '充入的游戏币需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可换回余额或买订阅',
        { mult: depositWagerMultiplier },
      );
    } else if (depositWagerMultiplier > 0) {
      depositNotice = t(
        '充入的游戏币需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可换回余额',
        { mult: depositWagerMultiplier },
      );
    } else {
      depositNotice = t(
        '充入的游戏币需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘',
      );
    }
  } else if (depositWagerMultiplier > 0 && subscriptionRequiresUnlock) {
    depositNotice = t(
      '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可用于购买订阅',
      { mult: depositWagerMultiplier },
    );
  } else if (subscriptionEnabled) {
    depositNotice = t(
      '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现，可用于游戏玩法、模拟盘或购买订阅',
    );
  }
  const refreshAfterChange = () => {
    setRecordsVersion((version) => version + 1);
    return loadInfo();
  };

  const submitDeposit = async (amount) => {
    setDepositing(true);
    try {
      const res = await API.post('/api/game/deposit', { amount });
      if (!res.data.success) {
        showError(res.data.message);
        return;
      }
      showSuccess(
        t('已从平台余额转入 {{coins}} {{symbol}}', {
          coins: formatCoins(amount),
          symbol,
        }),
      );
      const self = await API.get('/api/user/self');
      if (self.data.success) {
        userDispatch({ type: 'login', payload: self.data.data });
      }
    } catch (error) {
      // 请求错误已由全局拦截器提示。
    } finally {
      await refreshAfterChange();
      setDepositing(false);
    }
  };

  const handleDeposit = () => {
    if (
      !(depositAmount > 0) ||
      Number(depositAmount.toFixed(CONVERT_DECIMALS)) !== depositAmount
    ) {
      showError(
        t('请输入大于 0、最多 {{decimals}} 位小数的数量', {
          decimals: CONVERT_DECIMALS,
        }),
      );
      return;
    }
    const units = depositAmount * quotaPerCoin;
    if (quotaPerCoin > 0 && Math.abs(units - Math.round(units)) > 1e-6) {
      showError(
        t('数量需是 {{step}} 个游戏币的整数倍', {
          step: formatCoins(1 / quotaPerCoin),
        }),
      );
      return;
    }
    if (depositAmount > userQuotaCoins) {
      showError(t('平台余额不足'));
      return;
    }
    const amount = depositAmount;
    const depositQuotaText = renderQuota(Math.round(amount * quotaPerCoin));
    const depositCoinsText = formatCoins(amount);
    let depositConfirmContent = t(
      '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币不支持换回余额且需通过游戏产出置换后方可链上提现，转入后不可撤回。',
      {
        quota: depositQuotaText,
        coins: depositCoinsText,
        symbol,
      },
    );
    if (convertEnabled) {
      if (depositWagerMultiplier > 0 && subscriptionEnabled) {
        depositConfirmContent = t(
          '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可兑换回余额或购买订阅。',
          {
            quota: depositQuotaText,
            coins: depositCoinsText,
            symbol,
            mult: depositWagerMultiplier,
          },
        );
      } else if (depositWagerMultiplier > 0) {
        depositConfirmContent = t(
          '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可兑换回余额。',
          {
            quota: depositQuotaText,
            coins: depositCoinsText,
            symbol,
            mult: depositWagerMultiplier,
          },
        );
      } else {
        depositConfirmContent = t(
          '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘。',
          {
            quota: depositQuotaText,
            coins: depositCoinsText,
            symbol,
          },
        );
      }
    } else if (depositWagerMultiplier > 0 && subscriptionRequiresUnlock) {
      depositConfirmContent = t(
        '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币不支持换回余额且需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可用于购买订阅。',
        {
          quota: depositQuotaText,
          coins: depositCoinsText,
          symbol,
          mult: depositWagerMultiplier,
        },
      );
    }
    Modal.confirm({
      title: t('确认转入游戏币'),
      content: depositConfirmContent,
      onOk: () => {
        submitDeposit(amount);
      },
    });
  };

  const submitConvert = async (amount) => {
    setConverting(true);
    try {
      const res = await API.post('/api/game/convert', { amount });
      if (!res.data.success) {
        showError(res.data.message);
        return;
      }
      showSuccess(
        t('兑换成功，获得 {{quota}} 额度', {
          quota: renderQuota(res.data.data.quota),
        }),
      );
      const self = await API.get('/api/user/self');
      if (self.data.success) {
        userDispatch({ type: 'login', payload: self.data.data });
      }
    } catch (error) {
      // 请求错误已由全局拦截器提示。
    } finally {
      // 其他标签页可能已兑换，请求失败或结果未知时也重新读取个人今日余量。
      await refreshAfterChange();
      setConverting(false);
    }
  };

  const handleConvert = () => {
    if (!convertEnabled) {
      return;
    }
    if (
      !(convertAmount > 0) ||
      Number(convertAmount.toFixed(CONVERT_DECIMALS)) !== convertAmount
    ) {
      showError(
        t('请输入大于 0、最多 {{decimals}} 位小数的数量', {
          decimals: CONVERT_DECIMALS,
        }),
      );
      return;
    }
    // 游戏币按额度单位记账，数量要正好是整数个单位，例如 1 币 = 500000 单位时最小是 0.000002。
    const units = convertAmount * quotaPerCoin;
    if (quotaPerCoin > 0 && Math.abs(units - Math.round(units)) > 1e-6) {
      showError(
        t('数量需是 {{step}} 个游戏币的整数倍', {
          step: formatCoins(1 / quotaPerCoin),
        }),
      );
      return;
    }
    if (lockedWager > 0) {
      showError(
        t('尚有 {{wager}} 有效流水未解锁，请先参与游戏下注或模拟盘交易', {
          wager: formatCoins(lockedWager),
        }),
      );
      return;
    }
    if (convertAmount > balance) {
      showError(t('游戏币余额不足'));
      return;
    }
    if (convertDailyLimit > 0 && convertAmount > convertRemaining) {
      showError(t('超过个人今日剩余可兑换额度'));
      loadInfo();
      return;
    }
    const amount = convertAmount;
    Modal.confirm({
      title: t('确认兑换'),
      content: t(
        '将 {{coins}} 个游戏币兑换为 {{quota}} 额度，兑换后不可撤回。',
        {
          coins: formatCoins(amount),
          quota: renderQuota(Math.round(amount * quotaPerCoin)),
        },
      ),
      onOk: () => {
        submitConvert(amount);
      },
    });
  };

  const submitWithdraw = async (amount) => {
    setWithdrawing(true);
    try {
      // 首次请求会被要求安全验证，全局拦截器弹出验证后自动带上证明重试。提现只发往绑定的地址。
      const res = await API.post('/api/game/withdraw', { amount });
      if (!res.data.success) {
        showError(res.data.message);
        return;
      }
      showSuccess(t('提现已提交，链上确认后到账'));
      await refreshAfterChange();
    } catch (error) {
      // 取消安全验证不经过全局拦截器，需要在这里提示。
      if (!error?.isAxiosError) {
        showError(error);
      }
    } finally {
      setWithdrawing(false);
    }
  };

  const handleWithdraw = () => {
    if (!boundAddress) {
      showError(t('请先绑定提现地址'));
      return;
    }
    if (
      !Number.isInteger(withdrawAmount) ||
      withdrawAmount < withdraw.min_amount ||
      withdrawAmount > withdraw.max_amount
    ) {
      showError(
        t('单次提现数量需在 {{min}} 到 {{max}} 之间', {
          min: withdraw.min_amount,
          max: withdraw.max_amount,
        }),
      );
      return;
    }
    if (withdrawAmount > balance) {
      showError(t('游戏币余额不足'));
      return;
    }
    if (withdrawAmount > withdrawableBalance) {
      showError(t('超过可提现至链上的游戏币余额'));
      return;
    }
    const amount = withdrawAmount;
    Modal.confirm({
      title: t('确认提现'),
      content: t(
        '将 {{amount}} {{symbol}} 提现到 {{address}}。链上转账无法撤回，请确认地址无误。',
        { amount, symbol, address: boundAddress },
      ),
      onOk: () => {
        submitWithdraw(amount);
      },
    });
  };

  const submitBind = async () => {
    const address = (bindAddress || '').trim();
    if (!ADDRESS_PATTERN.test(address)) {
      showError(t('请输入 0x 开头的 42 位钱包地址'));
      return;
    }
    setBinding(true);
    try {
      // 绑定同样要先通过安全验证，全局拦截器弹出验证后自动带上证明重试。
      const res = await API.put('/api/game/withdraw_address', { address });
      if (!res.data.success) {
        showError(res.data.message);
        return;
      }
      showSuccess(t('提现地址已保存'));
      setBindAddress(null);
      await loadInfo();
    } catch (error) {
      if (!error?.isAxiosError) {
        showError(error);
      }
    } finally {
      setBinding(false);
    }
  };

  const handleUseWalletAddress = async () => {
    const provider = await findInjectedWallet(t);
    if (!provider) return;
    try {
      const accounts = await provider.request({
        method: 'eth_requestAccounts',
      });
      if (accounts?.[0]) {
        setBindAddress(accounts[0]);
      }
    } catch (error) {
      if (!isEthereumUserRejected(error)) {
        showError(error?.message || t('读取钱包地址失败'));
      }
    }
  };

  const handleWatchToken = async () => {
    const provider = await findInjectedWallet(t);
    if (!provider) return;
    try {
      // wallet_watchAsset 把代币加到钱包当前所在的网络，先切到代币所在的链。
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: `0x${Number(token.chain_id).toString(16)}` }],
      });
      await provider.request({
        method: 'wallet_watchAsset',
        params: {
          type: 'ERC20',
          options: {
            address: token.address,
            symbol: token.symbol,
            decimals: token.decimals,
          },
        },
      });
    } catch (error) {
      if (isEthereumUserRejected(error)) return;
      if (error?.code === 4902) {
        showError(
          t('钱包中还没有链 ID 为 {{chainId}} 的网络，请先添加该网络', {
            chainId: token.chain_id,
          }),
        );
        return;
      }
      showError(error?.message || t('添加代币失败'));
    }
  };

  if (unavailable) {
    return (
      <div className='games-page'>
        <div className='games-container'>
          <Empty
            image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
            darkModeImage={
              <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
            }
            title={unavailable}
          />
        </div>
      </div>
    );
  }

  const wendaoGame = games.find((game) => game.key === 'wendao');
  const wendaoSummary = info?.wendao || wendaoGame?.wendao || null;
  const wendaoClasses = getClassText(t);
  const wendaoRealms = getRealmNames(t);
  const wendaoPath = getPathText(t);
  const wendaoRegions = getRegionText(t);

  const resumeItems = useMemo(() => {
    const items = [];
    const sortedRooms = [...activeRooms]
      .filter((room) => gameMetaMap[room.game])
      .sort((a, b) => {
        const rank = (r) =>
          r.status === 'playing' ? 0 : r.ready_pending ? 1 : 2;
        return rank(a) - rank(b);
      });
    for (const room of sortedRooms) {
      const meta = gameMetaMap[room.game];
      const timed =
        room.deadline > 0 && (room.status === 'playing' || room.ready_pending);
      items.push({
        key: `pvp:${room.id}`,
        kind: 'pvp',
        gameKey: room.game,
        title: meta.name,
        badge: t('返回对局'),
        status:
          room.status === 'playing'
            ? t('计时仍在继续')
            : room.ready_pending
              ? t('正在确认准备')
              : t('等待对手加入'),
        deadline: timed ? room.deadline : 0,
        path: `/games/${room.game}`,
      });
    }
    const seenReplayGames = new Set();
    for (const record of pendingReplays) {
      const meta = gameMetaMap[record.game];
      if (!meta || seenReplayGames.has(record.game)) continue;
      seenReplayGames.add(record.game);
      items.push({
        key: `replay:${record.game}:${record.sessionId}`,
        kind: 'replay',
        gameKey: record.game,
        title: meta.name,
        badge: t('上局待提交'),
        status: t('上局成绩待提交 · 本设备'),
        path: `/games/${record.game}`,
      });
    }
    if (
      !closed &&
      wendaoGame &&
      wendaoSummary?.created &&
      wendaoSummary?.activity &&
      wendaoSummary.activity !== 'idle'
    ) {
      const activityMap = {
        rift: {
          title: t('九幽秘境'),
          badge: t('继续探索'),
          status: t('秘境探索进度已保存'),
          path: '/games/wendao?part=abyss',
        },
        battle: {
          title: t('问道历练'),
          badge: t('继续探索'),
          status: t('历练斗法进行中'),
          path: '/games/wendao?part=journey',
        },
        duel: {
          title: t('问道契约'),
          badge: t('继续探索'),
          status: t('悬赏契约进行中'),
          path: '/games/wendao?part=world',
        },
        travel: {
          title: t('问道游历'),
          badge: t('继续探索'),
          status: t('正在游历中'),
          path: '/games/wendao?part=world',
        },
        meditation: {
          title: t('问道打坐'),
          badge: t('继续探索'),
          status: t('正在灵脉打坐'),
          path: '/games/wendao?part=world',
        },
      };
      const entry = activityMap[wendaoSummary.activity];
      if (entry) {
        items.push({
          key: `wendao:${wendaoSummary.activity}`,
          kind: 'explore',
          gameKey: 'wendao',
          ...entry,
        });
      }
    }
    return items;
  }, [activeRooms, pendingReplays, closed, wendaoGame, wendaoSummary, gameMetaMap, t]);

  const renderWendaoSpotlight = () => {
    if (!wendaoGame || closed) return null;
    const created = Boolean(wendaoSummary?.created);
    const className = wendaoSummary?.class
      ? wendaoClasses[wendaoSummary.class]?.name
      : '';
    const realmName = wendaoRealms[wendaoSummary?.realm ?? 0] || '';
    const layerText = wendaoSummary?.layer
      ? t('{{realm}} {{layer}} 层', {
          realm: realmName,
          layer: wendaoSummary.layer,
        })
      : realmName;
    const identityLabel =
      wendaoSummary?.identity === 'master'
        ? t('开宗掌门')
        : wendaoSummary?.identity === 'disciple'
          ? wendaoPath.sects[wendaoSummary.npc_sect]?.name || t('宗门弟子')
          : t('散修');
    const activeRegionName =
      wendaoRegions[REGION_IDS[wendaoSummary?.activity_region ?? 0]]?.name ||
      '';
    let activityLabel = '';
    if (
      created &&
      wendaoSummary?.activity &&
      wendaoSummary.activity !== 'idle'
    ) {
      switch (wendaoSummary.activity) {
        case 'travel':
          activityLabel = t('正在{{region}}游历', { region: activeRegionName });
          break;
        case 'meditation':
          activityLabel = t('正在{{region}}灵脉打坐', {
            region: activeRegionName,
          });
          break;
        case 'rift':
          activityLabel = t('九幽秘境探索中');
          break;
        case 'battle':
          activityLabel = t('历练斗法进行中');
          break;
        case 'duel':
          activityLabel = t('悬赏契约进行中');
          break;
        default:
          break;
      }
    }
    const riftLeft = wendaoSummary?.rift_rewards_left || 0;
    const tourneyLeft = wendaoSummary?.tournament_rewards_left || 0;
    // 问道的待办数里，秘境和大比有奖励时各占一项。
    const rewardTodos = Number(riftLeft > 0) + Number(tourneyLeft > 0);
    const todoCount = Math.max(
      (wendaoSummary?.todos || 0) - (capped ? rewardTodos : 0),
      0,
    );

    return (
      <section
        className='games-wendao-spotlight has-art'
        style={{ '--wendao-art': `url(${HUB_ART.wendaoSpotlight})` }}
        aria-label={t('问道')}
      >
        <div className='games-wendao-spotlight-main'>
          <span className='games-wendao-spotlight-seal' aria-hidden='true'>
            {t('道')}
          </span>
          <div className='min-w-0 flex-1'>
            <div className='games-wendao-spotlight-head'>
              <h2 className='games-wendao-spotlight-title'>{t('问道')}</h2>
              <div className='games-wendao-spotlight-pills'>
                {created ? (
                  <>
                    <span className='games-wendao-pill'>
                      {[className, layerText].filter(Boolean).join(' · ')}
                    </span>
                    <span className='games-wendao-pill'>{identityLabel}</span>
                    {activityLabel && (
                      <span className='games-wendao-pill is-active'>
                        {activityLabel}
                      </span>
                    )}
                    {wendaoSummary?.can_break && (
                      <span className='games-wendao-pill is-todo'>
                        {t('可突破境界')}
                      </span>
                    )}
                    {todoCount > 0 && (
                      <span className='games-wendao-pill is-todo'>
                        {t('{{n}} 件待办', { n: todoCount })}
                      </span>
                    )}
                    {!capped && riftLeft > 0 && (
                      <span className='games-wendao-pill is-reward'>
                        {t('秘境可领 {{n}}', { n: riftLeft })}
                      </span>
                    )}
                    {!capped && tourneyLeft > 0 && (
                      <span className='games-wendao-pill is-reward'>
                        {t('大比可领 {{n}}', { n: tourneyLeft })}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className='games-wendao-pill is-reward'>
                      {t('水墨长线修仙')}
                    </span>
                    <span className='games-wendao-pill'>
                      {t('历练 · 世界 · 宗门 · 秘境')}
                    </span>
                  </>
                )}
              </div>
            </div>
            <p className='games-wendao-spotlight-desc'>
              {created
                ? wendaoSummary?.steps > 0
                  ? t(
                      '问心阶第 {{n}} 级 · 历练、世界、宗门与九幽秘境四界互通',
                      {
                        n: wendaoSummary.steps,
                      },
                    )
                  : t('历练、世界、宗门与九幽秘境四界互通，即刻续写仙途。')
                : t(
                    '从散修起步，历练五域、洞府炼丹御兽、开宗立派，闯九幽秘境与宗门大比赢取游戏币。',
                  )}
            </p>
          </div>
        </div>
        <div className='games-wendao-spotlight-actions'>
          {created ? (
            <>
              <button
                type='button'
                className='games-wendao-link-btn is-primary'
                onClick={() => navigate('/games/wendao?part=journey')}
              >
                <Footprints size={15} aria-hidden />
                <span>{t('历练')}</span>
              </button>
              <button
                type='button'
                className='games-wendao-link-btn'
                onClick={() => navigate('/games/wendao?part=world')}
              >
                <MapIcon size={15} aria-hidden />
                <span>{t('世界')}</span>
              </button>
              <button
                type='button'
                className='games-wendao-link-btn'
                onClick={() => navigate('/games/wendao?part=sect')}
              >
                <MountainSnow size={15} aria-hidden />
                <span>{t('宗门')}</span>
              </button>
              <button
                type='button'
                className='games-wendao-link-btn'
                onClick={() => navigate('/games/wendao?part=abyss')}
              >
                <Castle size={15} aria-hidden />
                <span>{t('秘境')}</span>
              </button>
            </>
          ) : (
            <button
              type='button'
              className='games-wendao-link-btn is-primary'
              onClick={() => navigate('/games/wendao')}
            >
              <Sparkles size={15} aria-hidden />
              <span>{t('踏入仙途')}</span>
            </button>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className='games-page'>
      <div className='games-glow' aria-hidden />
      <div className='games-container'>
        <div
          className='games-hero has-banner'
          style={{ '--hero-art': `url(${HUB_ART.heroBanner})` }}
        >
          <div className='games-hero-content'>
            <div className='games-hero-head'>
              <span className='games-hero-icon'>
                <Gamepad2 size={24} />
              </span>
              <div>
                <h1 className='games-hero-title'>{t('游戏中心')}</h1>
                <p className='games-hero-sub'>{heroSubtitle}</p>
              </div>
            </div>
            {!loading && games.length > 0 && (
              <div className='games-hero-badges'>
                <span className='games-hero-badge'>
                  {t('{{count}} 款开放游戏', { count: games.length })}
                </span>
                {claimableCount > 0 && (
                  <span className='games-hero-badge is-gold'>
                    {t('今日可领 {{count}} 次奖励', { count: claimableCount })}
                  </span>
                )}
                {pendingReward > 0 && (
                  <span className='games-hero-badge is-gold'>
                    {t('待发 {{pending}} {{symbol}}', {
                      pending: formatCoins(pendingReward),
                      symbol,
                    })}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {!loading && !closed && (
          <GameHubAchievements
            games={games}
            gameMetaMap={gameMetaMap}
            onNavigateGame={(key) => navigate(`/games/${key}`)}
          />
        )}

        {renderWendaoSpotlight()}

        <GameHubWallet
          loading={loading}
          info={info}
          closed={closed}
          balance={balance}
          account={account}
          symbol={symbol}
          showConverted={showConverted}
          showWagerNet={showWagerNet}
          wagerNet={wagerNet}
          free={free}
          freeEarned={freeEarned}
          userQuota={userQuota}
          userQuotaCoins={userQuotaCoins}
          quotaPerCoin={quotaPerCoin}
          deposit={deposit}
          depositAmount={depositAmount}
          setDepositAmount={setDepositAmount}
          depositNotice={depositNotice}
          depositing={depositing}
          onDeposit={handleDeposit}
          convertEnabled={convertEnabled}
          convertAmount={convertAmount}
          setConvertAmount={setConvertAmount}
          convertDailyLimit={convertDailyLimit}
          convertRemaining={convertRemaining}
          maxConvertAmount={maxConvertAmount}
          converting={converting}
          lockedWager={lockedWager}
          onConvert={handleConvert}
          subscriptionEnabled={subscriptionEnabled}
          subscriptionRequiresUnlock={subscriptionRequiresUnlock}
          withdraw={withdraw}
          withdrawableBalance={withdrawableBalance}
          boundAddress={boundAddress}
          withdrawLocked={withdrawLocked}
          withdrawAmount={withdrawAmount}
          setWithdrawAmount={setWithdrawAmount}
          withdrawing={withdrawing}
          onWithdraw={handleWithdraw}
          bindAddress={bindAddress}
          setBindAddress={setBindAddress}
          binding={binding}
          onSubmitBind={submitBind}
          onUseWalletAddress={handleUseWalletAddress}
          token={token}
          onWatchToken={handleWatchToken}
          recordsVersion={recordsVersion}
          onFilterWager={() => setKindFilter('wager')}
          onGoTrade={() => navigate('/console/trade')}
        >
          <GameHubCatalog
            closed={closed}
            games={games}
            shownGames={shownGames}
            rewards={rewards}
            canPlayRandom={candidates.length > 0}
            kinds={kinds}
            kindFilter={kindFilter}
            setKindFilter={setKindFilter}
            collection={collection}
            setCollection={setCollection}
            query={query}
            setQuery={setQuery}
            favorites={favorites}
            toggleFavorite={toggleFavorite}
            gameMetaMap={gameMetaMap}
            kindMap={kindMap}
            sectionMap={sectionMap}
            symbol={symbol}
            resumeItems={resumeItems}
            clockOffset={getLobbyOffset}
            onRefreshActiveRooms={loadActiveRooms}
            onPlayRandomGame={playRandomGame}
            onOpenLobby={() => navigate('/games/lobby')}
            onNavigateGame={(key) => navigate(`/games/${key}`)}
            onNavigatePath={(path) => navigate(path)}
          />
        </GameHubWallet>
      </div>
      <AchievementToast />
    </div>
  );
};

export default Games;
