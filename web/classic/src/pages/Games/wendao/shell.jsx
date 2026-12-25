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

import React, { useCallback, useContext, useEffect, useMemo } from 'react';
import { Spin } from '@douyinfe/semi-ui';
import {
  Castle,
  Flame,
  Footprints,
  Map as MapIcon,
  MountainSnow,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import GameLayout from '../common/GameLayout';
import PhoneSheet from './Sheet';
import {
  WendaoContext,
  WendaoPanelContext,
  normalizeWendaoTarget,
  todoPartOf,
  useWendao,
} from './store';
import './wendao.css';

export {
  WendaoContext,
  WendaoPanelContext,
  normalizeWendaoTarget,
  todoPartOf,
  useWendao,
};

const RULES_SHEET_ID = 'rules';

const PanelLoading = () => {
  const { t } = useTranslation();
  return (
    <div className='wd-boot-state' role='status'>
      {t('加载中...')}
    </div>
  );
};

// 加载时保留导航、滚动容器和已挂载的相邻面板。
export const WendaoSuspense = ({ children }) => (
  <React.Suspense fallback={<PanelLoading />}>{children}</React.Suspense>
);

// useWendaoShell 是外壳给板块页面的兼容接口：返回跳转、待办同步与手机壳弹层原语。
export function useWendaoShell() {
  const shell = useContext(WendaoContext) || {};
  const {
    focus,
    clearFocus,
    go,
    refreshAgenda,
    agenda,
    openSheet,
    closeSheet,
    notify,
    confirm,
    combatLock,
    setCombatLock,
  } = shell;
  return useMemo(
    () => ({
      focus,
      clearFocus,
      go,
      refreshAgenda,
      agenda,
      openSheet,
      closeSheet,
      notify,
      confirm,
      combatLock,
      setCombatLock,
    }),
    [
      focus,
      clearFocus,
      go,
      refreshAgenda,
      agenda,
      openSheet,
      closeSheet,
      notify,
      confirm,
      combatLock,
      setCombatLock,
    ],
  );
}

export const WENDAO_PARTS = [
  { key: 'journey', Icon: Footprints },
  { key: 'cave', Icon: Flame },
  { key: 'world', Icon: MapIcon },
  { key: 'sect', Icon: MountainSnow },
  { key: 'abyss', Icon: Castle },
];

export const getPartNames = (t) => ({
  journey: t('历练'),
  cave: t('洞府'),
  world: t('世界'),
  sect: t('宗门'),
  abyss: t('秘境'),
});

// useWendaoPart 返回一个板块的规则：洞府复用历练规则字段，patch 同时更新公共余额与对应板块。
export function useWendaoPart(part) {
  const shell = useContext(WendaoContext);
  const { info: all, setInfo, reload } = shell || {};
  const ruleKey = part === 'cave' ? 'journey' : part;
  const info = useMemo(
    () => (all ? { ...all, ...all[ruleKey] } : null),
    [all, ruleKey],
  );
  const patch = useCallback(
    (fields) =>
      setInfo?.((previous) =>
        previous
          ? {
              ...previous,
              balance: fields.balance ?? previous.balance,
              [ruleKey]: { ...previous[ruleKey], ...fields },
            }
          : previous,
      ),
    [setInfo, ruleKey],
  );
  return useMemo(() => ({ info, patch, reload }), [info, patch, reload]);
}

// WendaoLayout 在手机壳内作为舞台桥接层：去掉桌面顶栏与侧栏，将当前板块的 side 实时投射到手机壳的玩法说明抽屉中。
export const WendaoLayout = ({ loading, className = '', side, children }) => {
  const { t } = useTranslation();
  const shell = useContext(WendaoContext);
  const { panelKey, isActive } = useContext(WendaoPanelContext);
  const hasSide = Boolean(side);
  const setPartHasSide = shell?.setPartHasSide;

  useEffect(() => {
    if (panelKey && setPartHasSide) {
      setPartHasSide(panelKey, hasSide);
    }
  }, [panelKey, hasSide, setPartHasSide]);

  if (shell?.inPhoneShell) {
    const showRules =
      Boolean(isActive) && shell.activeSheet?.id === RULES_SHEET_ID && hasSide;
    return (
      <div className={`wd-part-stage ${className}`.trim()}>
        {loading ? (
          <div className='wd-part-loading'>
            <Spin spinning size='large' />
          </div>
        ) : (
          children
        )}
        {showRules && (
          <PhoneSheet
            open
            title={t('玩法说明')}
            sheetId={RULES_SHEET_ID}
            fullHeight
            onClose={shell.closeSheet}
          >
            <div className='wd-rules-sheet-body'>{side}</div>
          </PhoneSheet>
        )}
      </div>
    );
  }

  return (
    <GameLayout
      title={t('问道')}
      loading={loading}
      balance={shell?.info?.balance}
      symbol={shell?.info?.symbol}
      className={`wd-page ${className}`}
      side={side}
    >
      {children}
    </GameLayout>
  );
};
