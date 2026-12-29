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

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { USER_DATA_EVENT } from '../../../../helpers/data';
import { readGameStorage, writeGameStorage } from '../../common/gameStorage';
import {
  isPuzzleUnauthorized,
  puzzleResponseField,
} from '../dailyPuzzleResponse';

const dayMs = 86400000;

// 四象、九宫、八卦、晨钟、剑意辨势与四宫道阵共用请求锁、账号隔离、次日读回及跨标签页同步。只在展开时挂载。
export function useDailySeal(
  { userId, get, post, onRefresh, pending, confirmed, firstOpenEpoch },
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
      if (readGameStorage('user').value?.id !== userId) {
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
        setView((prev) => (prev?.done ? prev : (prev?.history ?? null)));
        setEpoch(Math.floor(now / dayMs));
        return false;
      }
      // 休眠时旧请求的 401 可能先于换日定时器到达，只让当日请求判定登录失效。
      if (puzzleResponseField(response, 'auth') === true) {
        expire();
        return false;
      }
      return true;
    };

    const run = async (moves) => {
      if (!active()) return;
      if (locked) {
        if (!moves) reread = true;
        return;
      }
      const start = confirmed.current;
      if (moves && (!start || start.done || start.full)) return;
      const probing = moves && puzzle.isProbe?.(moves);
      locked = true;
      let failure = 'retry';
      setLoading(true);
      setError('');
      try {
        let next;
        if (moves) {
          if (!probing) pending.current = start.day;
          // 相同手顺的重试保留原编号。未知结果只做 GET 校准，不自动重发。
          const body = puzzle.request(start.day, moves);
          try {
            const response = await post(
              path + (probing ? '/probe' : (puzzle.submitPath ?? '/settle')),
              body,
              config,
              active,
            );
            if (!active(response)) return;
            const result = response?.data?.[puzzle.result];
            const accepted = puzzle.validateSubmission
              ? puzzle.validateSubmission(result, start, moves)
              : puzzle.validate(result, start) &&
                result.done &&
                result.day === start.day &&
                result.steps === moves.length &&
                result.final.join() ===
                  puzzle.replay(start.initial, moves).join();
            // 探测回执只包含当步记录，重放时需要读回后续进度。
            if (accepted && !(probing && response?.data?.replayed)) {
              next = result;
              // 明确未过关时没有待同步的实收，保留逐轮反馈，允许原盘再试。
              if (next.retryable) pending.current = '';
            }
          } catch (error) {
            if (!active()) return;
            if (isPuzzleUnauthorized(error)) return expire();
            // 读回服务端已签收的战报。
          }
        }
        if (!active()) return;
        if (!next) {
          const response = await get(path, callbacks.current.t, config, active);
          if (!active(response)) return;
          next = response?.data;
          if (!puzzle.validate(next, start) || next.day < minimumDay) {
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
        confirmed.current = next;
        setView(next);
        // 跨日重连时实收在昨日战报中。只在待结算的原盘首次确认时通知，重试主角同步不再通知。
        const receipt = next.done ? next : next.history;
        const recovered =
          !start?.done &&
          start?.day === pending.current &&
          receipt?.done &&
          receipt.day === pending.current;
        if (userId && (moves || recovered)) {
          if (next.done || recovered) writeGameStorage(channel, receipt.day);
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
        if (isPuzzleUnauthorized(error)) return expire();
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
        if (value?.id !== userId) return expire();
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
    view,
    loading,
    error: error === 'sync' ? t('同步失败，请重试') : error ? retry : '',
    expired,
    session,
  };
}
