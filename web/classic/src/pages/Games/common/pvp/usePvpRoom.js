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

import { useCallback, useEffect, useRef, useState } from 'react';
import { gameGet } from '../api';

// 出错之后隔多久再轮询，免得服务端出问题时连续请求。
const RETRY_MS = 3000;

export const isRoomOpen = (room) =>
  room?.status === 'waiting' || room?.status === 'playing';

export const shouldPollRoom = (room) =>
  isRoomOpen(room) ||
  (room?.status === 'finished' &&
    Boolean(room?.rematch_enabled) &&
    !room?.rematch_room_id &&
    !room?.rematch_declined);

// 对战房间的长轮询：房间还在等待或对局中时，一直带着当前版本请求 GET /api/game/rooms/:id?after=version，
// 服务端在房间有变化(对手走了一步、加入、超时)时立即返回，否则最多等 25 秒。自己走的一步由 setRoom 直接换上新状态。
// clockOffset() 是服务器时钟减本地时钟(秒)，倒计时按服务器时间算。
export function usePvpRoom(t, onUnavailable) {
  const [room, setRoomState] = useState(null);
  const roomRef = useRef(null);
  const offsetRef = useRef(0);
  const [connection, setConnection] = useState('connected');
  const reconnectRef = useRef(null);
  const pausedRef = useRef(false);
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;

  const setRoom = useCallback((next) => {
    // 落子与长轮询的响应可能先后错乱：同一个房间只接受不比现在旧的状态，晚到的旧状态不能盖住新的，否则这时挂着的长轮询
    // 带的是新版本，要等到下一次变化或 25 秒后才会把页面纠正过来。
    const current = roomRef.current;
    if (
      next &&
      current &&
      next.id === current.id &&
      next.version < current.version
    ) {
      return;
    }
    roomRef.current = next;
    if (next?.server_time) {
      offsetRef.current = next.server_time - Date.now() / 1000;
    }
    if (next?.id !== current?.id || !isRoomOpen(next)) {
      pausedRef.current = false;
      setConnection('connected');
    }
    setRoomState(next);
  }, []);

  const roomId = room?.id;
  const polling = shouldPollRoom(room);
  useEffect(() => {
    if (!roomId || !polling) return undefined;
    let controller;
    let timer;
    const stop = () => {
      clearTimeout(timer);
      controller?.abort();
    };
    const offline = () => {
      stop();
      if (isRoomOpen(roomRef.current)) {
        pausedRef.current = true;
        setConnection('offline');
      }
    };
    const poll = async (full) => {
      const current = roomRef.current;
      if (current?.id !== roomId || !shouldPollRoom(current)) return;
      controller = new AbortController();
      const { signal } = controller;
      const query = full ? '' : `?after=${current.version}`;
      const response = await gameGet(`/api/game/rooms/${roomId}${query}`, t, {
        signal,
      });
      const latest = roomRef.current;
      if (signal.aborted || latest?.id !== roomId || !shouldPollRoom(latest))
        return;
      if (response.data) {
        // 同版本的完整快照也用于校时。恢复期间若有更新的落子回应，保留它。
        if (full || response.data.version !== latest.version)
          setRoom(response.data);
        pausedRef.current = false;
        setConnection('connected');
        if (shouldPollRoom(roomRef.current)) poll(false);
      } else if (
        response.code === 'room_not_player' ||
        response.code === 'room_not_found'
      ) {
        setRoom(null);
        onUnavailableRef.current?.();
      } else {
        offline();
        if (navigator.onLine !== false) {
          timer = setTimeout(reconnect, RETRY_MS);
        }
      }
    };
    const reconnect = () => {
      if (roomRef.current?.id !== roomId || !shouldPollRoom(roomRef.current))
        return;
      stop();
      if (isRoomOpen(roomRef.current)) {
        pausedRef.current = true;
        setConnection('syncing');
      }
      poll(true);
    };
    const visibility = () => {
      if (!document.hidden && navigator.onLine !== false) reconnect();
    };
    reconnectRef.current = reconnect;
    window.addEventListener('offline', offline);
    window.addEventListener('online', reconnect);
    document.addEventListener?.('visibilitychange', visibility);
    if (navigator.onLine === false) offline();
    else if (pausedRef.current) reconnect();
    else poll(false);
    return () => {
      reconnectRef.current = null;
      stop();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', reconnect);
      document.removeEventListener?.('visibilitychange', visibility);
    };
  }, [roomId, polling, t, setRoom]);

  const clockOffset = useCallback(() => offsetRef.current, []);
  const reconnect = useCallback(() => reconnectRef.current?.(), []);
  // 确认框可能跨越断线或换局，提交前再核对一次。
  const canAct = useCallback(
    (view) =>
      (!isRoomOpen(view) || !pausedRef.current) && roomRef.current === view,
    [],
  );
  return { room, setRoom, clockOffset, connection, reconnect, canAct };
}
