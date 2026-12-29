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
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import {
  sealSnapshot,
  sealRecord,
  sealField,
  isSealUnauthorized,
} from './seal_view';
import { USER_DATA_EVENT } from '../../../../helpers/data';
import { readGameStorage, writeGameStorage } from '../../common/gameStorage';

const dayMs = 86400000;

function ownerId(user) {
  if (user == null) return undefined;
  const id = sealField(user, 'id');
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  try {
    return Array.isArray(user) ? null : id;
  } catch {
    return null;
  }
}

// 没有账号上下文时允许独立挂载。已提供但不可读的账号不显示入口。
export function useSealUserId() {
  const account = sealField(useContext(UserContext), '0', null);
  if (account === undefined) return undefined;
  return ownerId(sealField(account, 'user')) ?? null;
}

// 四阶棋盘保留最近 128 次编辑。初盘独立保留，撤销记录滚动后仍能重置。
export function useSealBoard(initial, locked) {
  const [start] = useState(initial);
  const [boards, setBoards] = useState(() => [start]);
  const board = boards.at(-1);
  const canUndo = !locked && boards.length > 1;
  const canReset = canUndo || (!locked && board !== start);
  const editBoard = (edit) => {
    if (locked) return;
    setBoards((prev) => {
      const current = prev.at(-1);
      const next = edit(current);
      if (next === current) return prev;
      const history = prev.slice(-128);
      history.push(next);
      return history;
    });
  };
  const rewindBoard = (reset) => {
    if (locked) return;
    setBoards((prev) => {
      if (reset) return [start];
      return prev.length > 1 ? prev.slice(0, -1) : prev;
    });
  };
  return { board, canUndo, canReset, editBoard, rewindBoard };
}

// 折叠只释放网络会话。账号切换由面板的 key 一并重建读盘基准和待同步日期。
export function useSealPanel() {
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  const panel = useRef(null);
  const toggle = useRef(null);
  const collapse = useCallback(() => {
    const root = panel.current;
    if (root?.contains(root.ownerDocument.activeElement))
      toggle.current?.focus();
    setOpen(false);
  }, []);
  return {
    open,
    panel,
    toggle,
    collapse,
    onToggle: open ? collapse : () => setOpen(true),
    sessionProps: { pending, confirmed, firstOpenEpoch },
  };
}

// 点击空白与临时禁用控件都会产生 relatedTarget 为 null 的失焦事件。
// 只在控件被移除或禁用时保留接续意图。
export function sealFocusProps(focused) {
  return {
    onFocusCapture: ({ target }) => {
      focused.current = target;
    },
    onBlurCapture: ({ target, relatedTarget }) => {
      if (relatedTarget || (target.isConnected && !target.disabled))
        focused.current = null;
    },
  };
}

export function useDailySeal(
  { userId, get, post, onRefresh, pending, confirmed, firstOpenEpoch, busy },
  puzzle,
  retry,
  onRollover,
) {
  const { t } = useTranslation();
  const [view, setView] = useState(() =>
    confirmed.current?.done
      ? confirmed.current
      : (confirmed.current?.history ?? null),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / dayMs));
  const session = useRef(null);
  const mountEpoch = useRef(epoch);
  const root = useRef(null);
  const lastFocus = useRef(null);
  useLayoutEffect(() => {
    const target = lastFocus.current;
    const panel = root.current;
    if (!target || !panel) return;
    const { body, activeElement } = target.ownerDocument;
    if (activeElement !== body && activeElement !== target) {
      lastFocus.current = null;
      return;
    }
    if (!expired && panel.contains(target) && !target.disabled) {
      if (activeElement === body && !busy && !loading && target.isConnected)
        target.focus();
      return;
    }
    // 等待新盘时只承接到加载提示，历史战报永远不是本次提交的结果。
    let next = panel.querySelector('[data-recover]');
    if (!next && expired) next = panel;
    if (!next && !busy && !loading) {
      next = panel.querySelector(
        '[data-cell][tabindex="0"]:not(:disabled),button:enabled:not([tabindex="-1"])',
      );
    }
    if (!next) return;
    lastFocus.current = next;
    next.focus();
  }, [loading, error, expired, view, busy]);

  // 翻译函数可以随渲染或语言切换而改变，不能因此中断提交、重建锁或循环读盘。
  const callbacks = useRef({ t, onRefresh });
  useLayoutEffect(() => {
    callbacks.current = { t, onRefresh };
  }, [t, onRefresh]);

  useLayoutEffect(() => {
    if (expired) return;
    const abort = new AbortController();
    const { signal } = abort;
    const config = { signal, timeout: 15000 };
    const expires = (epoch + 1) * dayMs;
    // 初次读盘以服务器日期为准。观察到 UTC 换日后，即使首读未完成或卡片曾折叠，
    // 也要等服务器切日才能重新开盘。
    if (firstOpenEpoch) firstOpenEpoch.current ??= epoch;
    const minimumDay =
      epoch > (firstOpenEpoch?.current ?? mountEpoch.current)
        ? new Date(epoch * dayMs).toISOString().slice(0, 10)
        : '';
    const path = '/api/game/wendao/' + puzzle.slug;
    const channel = 'wendao:' + puzzle.slug + ':' + userId;
    const submitPath = Object.hasOwn(puzzle, 'submitPath')
      ? puzzle.submitPath
      : '/settle';
    let locked = false;
    let reread = false;
    const expire = () => {
      abort.abort();
      pending.current = '';
      confirmed.current = null;
      setView(null);
      setExpired(true);
    };
    // storage 通知可能晚于点击或回包，读写及刷新主角前均核对账号和 UTC 日。
    const active = (response) => {
      if (signal.aborted) return false;
      if (ownerId(readGameStorage('user').value) !== userId) {
        expire();
        return false;
      }
      const now = Date.now();
      if (now >= expires) {
        abort.abort();
        // 换日收起的卡片等再次展开后读新盘，仍由 firstOpenEpoch 拦截旧日期。
        if (onRollover) {
          onRollover();
          return false;
        }
        setLoading(true);
        setView((prev) => (prev?.done ? prev : (prev?.history ?? null)));
        setEpoch(Math.floor(now / dayMs));
        return false;
      }
      // 休眠时旧请求的 401 可能先于换日定时器到达，只让当日请求判定登录失效。
      if (sealField(response, 'auth') === true) {
        expire();
        return false;
      }
      return true;
    };

    const readView = (response, submitting, probing) => {
      const auth = sealField(response, 'auth', null);
      if (auth === true) {
        expire();
        return null;
      }
      if (auth !== undefined && auth !== false) return null;
      const data = sealField(response, 'data');
      if (!submitting) return sealSnapshot(data);
      const replayed = sealField(data, 'replayed', null);
      // 探测重放只包含当步记录，需重读后续进度。异常标记同样按未知结果校准。
      if (
        replayed !== undefined &&
        (typeof replayed !== 'boolean' || (probing && replayed))
      )
        return null;
      return sealSnapshot(sealField(data, puzzle.result));
    };

    const run = async (moves) => {
      if (!active()) return;
      if (locked) {
        if (!moves) reread = true;
        return;
      }
      const start = confirmed.current;
      if (moves && (!start || start.done || start.full)) return;
      if (moves) {
        moves = sealSnapshot(moves);
        if (!moves) {
          setError('retry');
          return;
        }
      }
      const probing =
        moves && Object.hasOwn(puzzle, 'isProbe') && puzzle.isProbe(moves);
      locked = true;
      let failure = 'retry';
      setLoading(true);
      setError('');
      try {
        let next;
        if (moves) {
          // 编号、实际提交和回执重放共用同一份冻结手顺。
          const body = puzzle.request(start.day, moves);
          if (!body) {
            setError('retry');
            return;
          }
          if (!probing) pending.current = start.day;
          try {
            const response = await post(
              path + (probing ? '/probe' : submitPath),
              body,
              config,
              active,
            );
            if (!active()) return;
            const result = readView(response, true, probing);
            const accepted =
              sealRecord(result) &&
              (Object.hasOwn(puzzle, 'validateSubmission')
                ? puzzle.validateSubmission(result, start, moves)
                : puzzle.validate(result, start) &&
                  result.done &&
                  result.day === start.day &&
                  result.steps === moves.length &&
                  result.final.join() ===
                    puzzle.replay(start.initial, moves).join());
            if (accepted) {
              next = result;
              // 明确未过关时没有待同步的实收，保留逐轮反馈，允许原盘再试。
              if (next.retryable) pending.current = '';
            }
          } catch (error) {
            if (!active()) return;
            if (isSealUnauthorized(error)) return expire();
            // 读回服务端已签收的战报。
          }
        }
        if (!next) {
          // 首次 GET 已在 run 入口核对过账号。仅在异步提交后读回时重新核对。
          if (moves && !active()) return;
          const response = await get(path, callbacks.current.t, config, active);
          if (!active()) return;
          next = readView(response, false);
          if (signal.aborted) return;
          if (
            !sealRecord(next) ||
            !puzzle.validate(next, start) ||
            next.day < minimumDay
          ) {
            setError('retry');
            return;
          }
          if (
            moves &&
            next.day === start.day &&
            !next.done &&
            !next.full &&
            !(probing && puzzle.hasProbe(next, start, moves))
          ) {
            setError('retry');
          }
        }
        if (!active()) return;
        confirmed.current = next;
        setView(next);
        // 回包和首次读回都丢失时，重连后首次确认本页待结算的提交也要通知其他页。
        const receipt = next.done ? next : next.history;
        const recovered =
          start &&
          !start.done &&
          start.day === pending.current &&
          receipt?.done &&
          receipt.day === pending.current;
        if (userId && (moves || recovered)) {
          if (recovered || next.done) writeGameStorage(channel, receipt.day);
          else if (
            probing &&
            next.day === start.day &&
            next.probes.length > start.probes.length
          ) {
            // 同日每次称量都要触发 storage，其他标签页只从服务端读回盘面。
            writeGameStorage(channel, next.day + ':' + next.probes.length);
          }
        }
        // 另一标签页可能在本页休眠跨日时结算，按道印增量判断是否需要同步主角。
        if (start && next.solves > start.solves) pending.current = start.day;
        if (pending.current && (next.done || next.day > pending.current)) {
          failure = 'sync';
          const ok = await callbacks.current.onRefresh?.({
            signal,
            isCurrent: active,
          });
          if (!active(ok)) return;
          if (ok === false) setError('sync');
          else pending.current = '';
        }
      } catch (error) {
        if (!active()) return;
        if (isSealUnauthorized(error)) return expire();
        setError(failure);
      } finally {
        if (!signal.aborted) {
          locked = false;
          setLoading(false);
          if (reread) {
            reread = false;
            void run();
          }
        }
      }
    };
    const refresh = () => void run();
    const onStorage = (event) => {
      if (signal.aborted) return;
      if (event.storageArea && event.storageArea !== globalThis.localStorage)
        return;
      if (event.key === channel) return refresh();
      if (event.key === null) return expire();
      if (event.key !== 'user') return;
      // 跨标签页 A→B→A 时，通知送达前存储可能已恢复为 A。中途切号也要作废旧请求。
      for (const raw of [event.oldValue, event.newValue]) {
        if (raw === undefined) continue;
        const { value } = readGameStorage('user', () => ({
          getItem: () => raw,
        }));
        if (ownerId(value) !== userId) return expire();
      }
      active();
    };
    let timer;
    const rollover = () => {
      const remaining = expires - Date.now();
      if (remaining > 0) timer = setTimeout(rollover, remaining);
      else active();
    };
    rollover();
    session.current = run;
    refresh();
    globalThis.window?.addEventListener?.('storage', onStorage);
    globalThis.window?.addEventListener?.(USER_DATA_EVENT, active);
    globalThis.window?.addEventListener?.('online', refresh);
    globalThis.document?.addEventListener?.('visibilitychange', active);
    return () => {
      abort.abort();
      clearTimeout(timer);
      session.current = null;
      globalThis.window?.removeEventListener?.('storage', onStorage);
      globalThis.window?.removeEventListener?.(USER_DATA_EVENT, active);
      globalThis.window?.removeEventListener?.('online', refresh);
      globalThis.document?.removeEventListener?.('visibilitychange', active);
    };
  }, [
    epoch,
    expired,
    get,
    post,
    pending,
    confirmed,
    firstOpenEpoch,
    onRollover,
    userId,
    puzzle,
  ]);

  return {
    lastFocus,
    focusProps: { ref: root, ...sealFocusProps(lastFocus) },
    view,
    loading,
    error: error === 'sync' ? t('同步失败，请重试') : error ? retry : '',
    expired,
    session,
  };
}
