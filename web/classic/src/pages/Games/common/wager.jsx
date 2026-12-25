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

import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber, signed } from './api';
import { SideBox } from './SideBox';
import {
  NICE_WIN_MULTIPLIER,
  announceWin,
  celebrate,
  spawnBurst,
  triggerScreenShake,
} from './effects';
import { recordGameResult, resultEventId } from './gameAchievements';
import { isGameOverlayOpen } from './gameKeys';
import { playSound } from './sound';

// 下注游戏共用的部分。info 是 GET /api/game/<key> 返回的 wagerInfo 部分：max_bet、net_today、plays_today、best_win。

// 派彩达到下注的这么多倍时按大奖展示，与服务端记审计日志的倍数一致。
export const BIG_WIN_MULTIPLIER = 10;

const SHORTCUT_BLOCKED_SELECTOR =
  'input, textarea, select, [contenteditable], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="slider"], [role="dialog"]';

// 空格键触发当前游戏的主操作(旋转、掷骰、发牌、兑现等)。输入框、下拉框或弹窗打开时不拦截；
// 若焦点落在页面上的普通按钮(如筹码或快捷下注按钮)上，先失焦再触发主操作，避免空格误点刚才选过的筹码。
export function useWagerShortcut(action, enabled = true) {
  const ref = useRef({ action, enabled });
  ref.current = { action, enabled };
  useEffect(() => {
    const onKeyDown = (event) => {
      if (
        event.code !== 'Space' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      const isEnabled =
        typeof ref.current.enabled === 'function'
          ? ref.current.enabled()
          : ref.current.enabled;
      if (!isEnabled) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(SHORTCUT_BLOCKED_SELECTOR)
      ) {
        return;
      }
      if (isGameOverlayOpen() || document.querySelector('.semi-sidesheet'))
        return;
      event.preventDefault();
      if (target instanceof HTMLElement && target !== document.body) {
        target.blur();
      }
      ref.current.action?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

// 一局下注结算之后的提示。result 是结算接口的返回({ bet, win, net })。
export function wagerResultMessage(result, t, symbol) {
  if (!result) return null;
  if (result.win === 0) {
    return { kind: 'loss', text: t('没有中奖，再试一次') };
  }
  if (result.win === result.bet) {
    return {
      kind: '',
      text: t('退回下注 {{win}} {{symbol}}', { win: result.win, symbol }),
    };
  }
  if (result.win < result.bet) {
    return {
      kind: 'loss',
      text: t('收回 {{win}} {{symbol}}', { win: result.win, symbol }),
    };
  }
  return {
    kind: result.win >= BIG_WIN_MULTIPLIER * result.bet ? 'big-win' : 'win',
    text: t('赢得 {{win}} {{symbol}}', { win: result.win, symbol }),
  };
}

// 一局下注揭晓结果时的音效、彩带与结果卡：大奖撒彩带并亮出大奖卡，赢到三倍以上亮出大赢卡，赢了响一声金币(或兑现音)，没中或
// 少收回时一声低音。开奖动画停下之后再调用。
export function playWagerFeedback(result, { cashout = false } = {}) {
  if (!result) return;
  const eventId = resultEventId(result);
  if (result.win >= BIG_WIN_MULTIPLIER * result.bet && result.win > 0) {
    playSound('bigWin');
    celebrate(1.5);
    spawnBurst({ count: 36 });
    triggerScreenShake(null, 'heavy');
    announceWin({ win: result.win, bet: result.bet, big: true });
    recordGameResult({ eventId, won: true, bigWin: true, jackpot: true });
  } else if (result.win >= NICE_WIN_MULTIPLIER * result.bet && result.win > 0) {
    playSound(cashout ? 'cashout' : 'coin');
    spawnBurst({ count: 22 });
    triggerScreenShake(null, 'normal');
    announceWin({ win: result.win, bet: result.bet, big: false });
    recordGameResult({ eventId, won: true, bigWin: true });
  } else if (result.win > result.bet) {
    playSound(cashout ? 'cashout' : 'coin');
    recordGameResult({ eventId, won: true });
  } else if (result.win === result.bet) {
    playSound('chip');
  } else {
    playSound('lose', { pitch: 1.5 });
    recordGameResult({ eventId, lost: true });
  }
}

// 下注游戏信息栏里的今日输赢与单局最高派彩。
export const WagerStats = ({ info, symbol }) => {
  const { t } = useTranslation();
  return (
    <SideBox
      label={t('今日输赢')}
      value={signed(info?.net_today)}
      unit={symbol}
      note={t('今天玩了 {{plays}} 局 · 单局最高派彩 {{best}}', {
        plays: info?.plays_today || 0,
        best: formatNumber(info?.best_win),
      })}
    />
  );
};
