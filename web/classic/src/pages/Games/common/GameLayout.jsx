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
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, Empty, Input, Spin, Tooltip } from '@douyinfe/semi-ui';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import {
  ArrowLeft,
  ChevronDown,
  Coins,
  Gamepad2,
  History,
  LayoutGrid,
  PanelRightOpen,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API } from '../../../helpers';
import { UserContext } from '../../../context/User';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameKindMap,
  getGameMetaMap,
  getGameSectionMap,
} from '../../../constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { useGameLibrary } from './useGameLibrary';
import {
  AchievementToast,
  AnimatedBalance,
  SoundToggle,
  StageThemeToggle,
  WinBanner,
  useStageTheme,
} from './effects';
import { recordGameVisit, setActiveGameUserId } from './gameAchievements';
import '../games.css';

const ILLUSTRATION_SIZE = { width: 150, height: 150 };
const NARROW_MEDIA_QUERY = '(max-width: 960px)';
const ENABLED_CACHE_TTL_MS = 60_000;

let enabledGamesCache = { keys: null, fetchedAt: 0 };

function useNarrowViewport() {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(NARROW_MEDIA_QUERY).matches
      : false,
  );

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return undefined;
    }
    const media = window.matchMedia(NARROW_MEDIA_QUERY);
    const onChange = (event) => setNarrow(event.matches);
    setNarrow(media.matches);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);

  return narrow;
}

const GameDrawer = ({
  visible,
  placement = 'left',
  title,
  footer,
  className = '',
  onClose,
  children,
}) => {
  const { t } = useTranslation();
  const panelRef = useRef(null);
  useLayoutEffect(() => {
    if (!visible) return;
    const panel = panelRef.current;
    const trigger = document.activeElement;
    const initialFocus =
      panel?.querySelector('.game-switcher-body input') ||
      panel?.querySelector('.game-drawer-header button') ||
      panel;
    initialFocus?.focus();
    return () => trigger?.focus();
  }, [visible]);

  useLayoutEffect(() => {
    if (!visible) return;
    const onKeyDown = (event) => {
      // 在冒泡到 window 的游戏快捷键前拦截，保留抽屉内输入和按钮的默认行为。
      event.stopPropagation();
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing
      ) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = panelRef.current.querySelectorAll(
        'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex="0"]',
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose]);

  if (!visible) return null;

  return (
    <div
      className={`game-drawer-backdrop is-${placement} ${className}`.trim()}
      role='presentation'
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`game-drawer-panel is-${placement}`}
        role='dialog'
        aria-modal='true'
      >
        <div className='game-drawer-header'>
          <div className='game-drawer-title'>{title}</div>
          <Button
            theme='borderless'
            type='tertiary'
            size='small'
            icon={<X size={16} />}
            aria-label={t('关闭')}
            onClick={onClose}
          />
        </div>
        <div className='game-drawer-body'>{children}</div>
        {footer && <div className='game-drawer-footer'>{footer}</div>}
      </div>
    </div>
  );
};

const QuickGameSwitcher = ({ visible, currentGameKey, onClose, onSelect }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { favorites, recent } = useGameLibrary();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [enabledKeys, setEnabledKeys] = useState(() => enabledGamesCache.keys);

  useEffect(() => {
    if (!visible) return undefined;
    const now = Date.now();
    if (
      enabledGamesCache.keys &&
      now - enabledGamesCache.fetchedAt < ENABLED_CACHE_TTL_MS
    ) {
      setEnabledKeys(enabledGamesCache.keys);
      return undefined;
    }
    let alive = true;
    API.get('/api/game/self')
      .then((res) => {
        if (!alive || !res?.data?.success) return;
        const keys = (res.data.data?.games || [])
          .map((item) => item.key)
          .filter(Boolean);
        enabledGamesCache = { keys, fetchedAt: Date.now() };
        setEnabledKeys(keys);
      })
      .catch(() => {
        // 请求失败时回退到本地注册表，保证切换器立即可用。
      });
    return () => {
      alive = false;
    };
  }, [visible]);

  const gameMetaMap = useMemo(() => getGameMetaMap(t), [t]);
  const kindMap = useMemo(() => getGameKindMap(t), [t]);
  const sectionMap = useMemo(() => getGameSectionMap(t), [t]);

  const allKeys = useMemo(() => {
    const base =
      enabledKeys && enabledKeys.length > 0 ? enabledKeys : GAME_ORDER;
    return base
      .filter(
        (key) =>
          Object.prototype.hasOwnProperty.call(GAME_PAGES, key) &&
          Boolean(gameMetaMap[key]),
      )
      .sort((a, b) => GAME_ORDER.indexOf(a) - GAME_ORDER.indexOf(b));
  }, [enabledKeys, gameMetaMap]);

  const searchText = query.trim().toLocaleLowerCase();

  const filteredKeys = useMemo(() => {
    let list = allKeys;
    if (tab === 'favorites') {
      list = list.filter((key) => favorites.includes(key));
    } else if (tab === 'recent') {
      list = recent.filter((key) => allKeys.includes(key));
    }
    if (!searchText) return list;
    return list.filter((key) => {
      const meta = gameMetaMap[key];
      return `${key} ${meta.name} ${meta.description}`
        .toLocaleLowerCase()
        .includes(searchText);
    });
  }, [allKeys, favorites, recent, tab, searchText, gameMetaMap]);

  const groupedSections = useMemo(() => {
    if (tab !== 'all' || searchText) {
      return [{ key: 'flat', name: '', keys: filteredKeys }];
    }
    const groups = GAME_SECTIONS.map((section) => ({
      key: section.key,
      name: sectionMap[section.key]?.name || section.key,
      keys: filteredKeys.filter((key) => section.games.includes(key)),
    })).filter((group) => group.keys.length > 0);
    const assigned = new Set(groups.flatMap((group) => group.keys));
    const extras = filteredKeys.filter((key) => !assigned.has(key));
    if (extras.length > 0) {
      groups.push({ key: 'other', name: t('更多游戏'), keys: extras });
    }
    return groups;
  }, [tab, searchText, filteredKeys, sectionMap, t]);

  const handlePick = (key) => {
    onClose();
    onSelect(key);
  };

  return (
    <GameDrawer
      visible={visible}
      onClose={onClose}
      placement='left'
      className='game-switcher-sheet'
      title={
        <span className='game-switcher-title'>
          <LayoutGrid size={16} aria-hidden />
          <span>{t('快速切换游戏')}</span>
        </span>
      }
      footer={
        <div className='game-switcher-footer'>
          <Button
            icon={<Gamepad2 size={15} />}
            onClick={() => {
              onClose();
              navigate('/games');
            }}
          >
            {t('游戏中心')}
          </Button>
          <Button
            icon={<Users size={15} />}
            onClick={() => {
              onClose();
              navigate('/games/lobby');
            }}
          >
            {t('联机大厅')}
          </Button>
        </div>
      }
    >
      <div className='game-switcher-body'>
        <Input
          prefix={<Search size={15} />}
          value={query}
          onChange={setQuery}
          showClear
          placeholder={t('搜索游戏名称或玩法')}
          aria-label={t('搜索游戏')}
        />
        <div className='game-switcher-tabs'>
          {[
            ['all', t('全部'), Gamepad2],
            ['favorites', t('收藏'), Star],
            ['recent', t('最近'), History],
          ].map(([value, label, Icon]) => (
            <button
              key={value}
              type='button'
              className={`game-chip ${tab === value ? 'is-active' : ''}`}
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
            >
              <Icon size={13} aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {filteredKeys.length === 0 ? (
          <div className='game-switcher-empty'>
            <Search size={22} aria-hidden />
            <span>
              {tab === 'favorites' && !query
                ? t('还没有收藏游戏')
                : tab === 'recent' && !query
                  ? t('还没有最近游玩记录')
                  : t('没有找到匹配的游戏')}
            </span>
          </div>
        ) : (
          <div className='game-switcher-groups'>
            {groupedSections.map((group) => (
              <div className='game-switcher-group' key={group.key}>
                {group.name && (
                  <div className='game-switcher-group-title'>{group.name}</div>
                )}
                <div className='game-switcher-grid'>
                  {group.keys.map((key) => {
                    const meta = gameMetaMap[key];
                    const Icon = GAME_ICONS[key] || Gamepad2;
                    const active = key === currentGameKey;
                    return (
                      <button
                        key={key}
                        type='button'
                        className={`game-switcher-item ${active ? 'is-current' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => handlePick(key)}
                      >
                        <span className={`game-switcher-icon cover-${key}`}>
                          <Icon size={20} />
                        </span>
                        <span className='game-switcher-item-text'>
                          <span className='game-switcher-item-name'>
                            {meta.name}
                          </span>
                          <span className='game-switcher-item-kind'>
                            {kindMap[meta.kind]?.name}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </GameDrawer>
  );
};

// 游戏页的外框：紧凑顶栏(返回游戏中心、当前游戏徽标与标题、快捷切换游戏、动画余额、音效开关、窄屏详情抽屉)，
// 以及在 /games/:game 下锁定单屏视口的左右分栏布局(宽屏并排、窄屏侧栏收进抽屉，消除外层双滚动条)。
const GameLayout = ({
  title,
  loading,
  unavailable,
  balance,
  symbol,
  side,
  staticFeedback = false,
  className = '',
  children,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { game: routeGameKey } = useParams();
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id || 0;
  const [stageTheme] = useStageTheme();
  const isNarrow = useNarrowViewport();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);

  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const isSingleScreen =
    normalizedPath.startsWith('/games/') && normalizedPath !== '/games/lobby';
  const currentGameKey =
    routeGameKey &&
    Object.prototype.hasOwnProperty.call(GAME_PAGES, routeGameKey)
      ? routeGameKey
      : '';
  const CurrentGameIcon = currentGameKey
    ? GAME_ICONS[currentGameKey] || Gamepad2
    : null;

  useEffect(() => {
    setActiveGameUserId(userId);
    if (currentGameKey && !loading && !unavailable) {
      recordGameVisit(currentGameKey, userId);
    }
  }, [currentGameKey, loading, unavailable, userId]);

  useEffect(() => {
    setSwitcherOpen(false);
    setSideOpen(false);
  }, [location.pathname]);

  const useSideDrawer = Boolean(side) && isNarrow && isSingleScreen;

  let body;
  if (loading) {
    body = (
      <div className='game-placeholder'>
        <Spin spinning size='large' />
      </div>
    );
  } else if (unavailable) {
    body = (
      <div className='game-placeholder'>
        <Empty
          image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
          darkModeImage={
            <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
          }
          title={unavailable}
        >
          <Button onClick={() => navigate('/games')}>
            {t('返回游戏中心')}
          </Button>
        </Empty>
      </div>
    );
  } else {
    body = (
      <div
        className={
          side && !useSideDrawer ? 'game-layout' : 'game-layout is-single'
        }
      >
        <div className='game-main'>{children}</div>
        {side && !useSideDrawer && <aside className='game-side'>{side}</aside>}
      </div>
    );
  }

  return (
    <div
      className={`games-page ${isSingleScreen ? 'is-game-shell' : ''} stage-theme-${stageTheme}`}
    >
      <div className='games-glow' aria-hidden />
      <div
        inert={switcherOpen || (useSideDrawer && sideOpen) ? '' : undefined}
        className={`games-container game-page ${isSingleScreen ? 'is-shell' : ''} ${className}`.trim()}
      >
        <header className='game-topbar'>
          <div className='game-topbar-left'>
            <Tooltip content={t('返回游戏中心')}>
              <Button
                className='game-topbar-back'
                theme='borderless'
                icon={<ArrowLeft size={16} />}
                onClick={() => navigate('/games')}
              >
                <span className='game-topbar-back-text'>{t('游戏中心')}</span>
              </Button>
            </Tooltip>
            <div className='game-topbar-identity'>
              {CurrentGameIcon && (
                <span
                  className={`game-topbar-icon cover-${currentGameKey}`}
                  aria-hidden='true'
                >
                  <CurrentGameIcon size={20} />
                </span>
              )}
              <h1 className='game-title'>{title}</h1>
            </div>
            <Button
              className='game-topbar-switcher-btn'
              size='small'
              theme='light'
              icon={<LayoutGrid size={14} />}
              aria-label={t('快速切换游戏')}
              onClick={() => setSwitcherOpen(true)}
            >
              <span className='game-topbar-switcher-label'>
                {t('切换游戏')}
              </span>
              <ChevronDown size={13} aria-hidden />
            </Button>
          </div>
          <div className='game-topbar-right'>
            {!loading && !unavailable && balance !== undefined && (
              <div className='game-topbar-balance' title={t('游戏币余额')}>
                <Coins size={15} aria-hidden />
                <AnimatedBalance value={balance} animated={!staticFeedback} />
                <span>{symbol}</span>
              </div>
            )}
            {useSideDrawer && !loading && !unavailable && (
              <Tooltip content={t('规则与记录')}>
                <Button
                  className='game-topbar-side-btn'
                  size='small'
                  theme='light'
                  icon={<PanelRightOpen size={15} />}
                  aria-label={t('规则与记录')}
                  onClick={() => setSideOpen(true)}
                >
                  <span className='game-topbar-side-label'>{t('详情')}</span>
                </Button>
              </Tooltip>
            )}
            <StageThemeToggle />
            <SoundToggle />
          </div>
        </header>
        {body}
      </div>
      <QuickGameSwitcher
        visible={switcherOpen}
        currentGameKey={currentGameKey}
        onClose={() => setSwitcherOpen(false)}
        onSelect={(key) => navigate(`/games/${key}`)}
      />
      {useSideDrawer && (
        <GameDrawer
          visible={sideOpen}
          onClose={() => setSideOpen(false)}
          placement='right'
          className='game-side-drawer'
          title={t('规则与记录')}
        >
          <div className='game-side'>{side}</div>
        </GameDrawer>
      )}
      <WinBanner symbol={symbol} />
      <AchievementToast animated={!staticFeedback} />
    </div>
  );
};

export default GameLayout;
