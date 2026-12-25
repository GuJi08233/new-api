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

import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

export const WendaoContext = createContext(null);

export const WendaoPanelContext = createContext({
  panelKey: null,
  isActive: true,
});

// 时钟属于当前游戏实例。时间推进只通知订阅者，不触发 StoreProvider render。
export const WendaoClockContext = createContext(null);
const noop = () => {};
const noSubscription = () => noop;
const identity = (value) => value;

export function useWendaoState() {
  return useContext(WendaoContext);
}

// selector 返回秒数或派生的基本类型（如冷却是否结束），值不变就不重绘。
// 保活页停订后仍能在重新激活的首帧读到当前时间。
export function useWendaoNow(select = identity) {
  const clock = useContext(WendaoClockContext);
  const { isActive = true } = useContext(WendaoPanelContext);
  const state = useWendaoState();
  const getSnapshot = () => select(clock ? clock.getSnapshot() : state?.now);
  return useSyncExternalStore(
    clock && isActive ? clock.subscribe : noSubscription,
    getSnapshot,
    getSnapshot,
  );
}

// 仅做时间点比较的视图只需在跨过下一个时间点时刷新。
export function useWendaoDeadline(deadlines, nowProp) {
  return useWendaoNow((time) => {
    if (nowProp != null) return nowProp;
    let latest = 0;
    for (const at of deadlines) {
      if (at <= time && at > latest) latest = at;
    }
    return latest;
  });
}

export function useWendao() {
  const state = useWendaoState();
  const clock = useContext(WendaoClockContext);
  const { isActive = true } = useContext(WendaoPanelContext);

  const getSnapshot = clock?.getSnapshot ?? noop;
  const now = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const snapshot = useMemo(() => {
    if (!clock || !state) return null;
    const tracked = {
      reads: 0,
      value: {
        ...state,
        get now() {
          tracked.reads++;
          // 也支持仅保存整个 store，稍后在事件回调里才读 now 的调用方。
          return clock.getSnapshot();
        },
      },
    };
    return tracked;
  }, [clock, state, now]);
  // React 在提交后订阅。同一秒内即使复用同一个 store 对象，也只依据本次
  // 渲染是否读取 now 决定是否订阅，避免倒计时关闭后还额外刷新一秒。
  const readsBeforeRender = snapshot?.reads;
  function subscribe(listener) {
    if (!isActive || !snapshot || snapshot.reads === readsBeforeRender)
      return noop;
    return clock.subscribe(listener);
  }
  return snapshot?.value ?? state;
}
