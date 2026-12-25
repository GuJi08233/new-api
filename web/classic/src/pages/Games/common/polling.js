/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { useEffect } from 'react';

// 页面可见时轮询。每一次回调都完整 await 后才会安排下一次 timer，弱网时不会堆叠请求。
export function useVisiblePolling(poll, intervalMs, enabled) {
  useEffect(() => {
    if (!enabled) return undefined;

    const baseInterval = Math.max(0, Number(intervalMs) || 0);
    let timer = null;
    let inFlight = false;
    let stopped = false;
    let currentInterval = baseInterval;

    const isHidden = () =>
      typeof document !== 'undefined' && Boolean(document.hidden);

    const stop = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
    };

    const schedule = () => {
      if (stopped || isHidden() || inFlight || timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        return runPoll();
      }, currentInterval);
    };

    const runPoll = async () => {
      if (stopped || isHidden() || inFlight) return;
      inFlight = true;
      try {
        await poll();
        currentInterval = baseInterval;
      } catch {
        currentInterval = Math.min(
          Math.max(baseInterval, currentInterval * 2),
          baseInterval * 4,
        );
      } finally {
        inFlight = false;
        schedule();
      }
    };

    const onVisibilityChange = () => {
      if (isHidden()) {
        stop();
        return;
      }
      currentInterval = baseInterval;
      stop();
      runPoll();
    };

    if (!isHidden()) schedule();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stopped = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [poll, intervalMs, enabled]);
}
