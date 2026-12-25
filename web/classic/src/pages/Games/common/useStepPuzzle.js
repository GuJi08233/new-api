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
import { useTranslation } from 'react-i18next';
import { gameGet, gamePost, withTurnstile } from './api';
import { useGameInfo } from './useGameInfo';
import { usePlayTurnstile } from './usePlayTurnstile';

// 按步保存的解谜游戏(熄灯、汉诺塔、数织、24 点、猜数字)共用的对局状态。每一步都由服务端保存并带着版本号，刷新页面与
// 响应丢失后从同一局恢复；同一局更旧的响应不覆盖新的局面。
//
// onStep(previous, next) 在换上新的局面之前调用：页面据此配音效、在同一局刚结束时评价与庆祝。previous 是上一个局面，
// 换了一局或刚打开页面时与 next 不是同一局。
export function useStepPuzzle(
  gameKey,
  { onStep, actionPath, stepEndpoint = 'action', moveErrors } = {},
) {
  const endpoint = actionPath ?? stepEndpoint;
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo(gameKey);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [round, setRound] = useState(null);
  const [difficulty, setDifficulty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [pendingMoves, setPendingMoves] = useState([]);
  const queueRef = useRef(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  const currentRef = useRef(null);
  const restoreSeq = useRef(0);
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  // 在这个页面上从第 0 步看到的对局才知道开局时刻，用来记本机最短用时；刷新到一半的对局不计时。
  const startRef = useRef({ session: 0, at: 0 });

  const accept = useCallback(
    (next) => {
      if (!aliveRef.current) return;
      const current = currentRef.current;
      if (
        current &&
        next &&
        current.session_id === next.session_id &&
        (current.version > next.version ||
          (current.version === next.version &&
            current.status === 'finished' &&
            next.status === 'playing'))
      )
        return;
      if (
        next?.status === 'playing' &&
        next.moves === 0 &&
        startRef.current.session !== next.session_id
      )
        startRef.current = { session: next.session_id, at: Date.now() };
      onStepRef.current?.(current, next);
      currentRef.current = next;
      setRound(next);
      if (next) setDifficulty(next.difficulty);
      if (next?.result) {
        const result = next.result;
        patch({
          balance: result.balance,
          progress: result.progress,
          best_score: result.best_score,
        });
      }
    },
    [patch],
  );

  const restore = useCallback(
    async (id = 0) => {
      const seq = ++restoreSeq.current;
      const response = await gameGet(
        `/api/game/${gameKey}/state${id ? `?session_id=${id}` : ''}`,
        t,
      );
      if (!aliveRef.current || seq !== restoreSeq.current) return;
      if (response.data) {
        accept(response.data.session);
        setError('');
      } else setError(response.error);
      setChecked(true);
    },
    [gameKey, accept, t],
  );

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      restoreSeq.current += 1;
    };
  }, []);

  const loaded = !!info;
  useEffect(() => {
    if (loaded && !busyRef.current) restore();
  }, [loaded, restore]);

  // 开局(action 为 start)或在当前一局里做一步。失败时重新读出这一局，再显示失败原因；返回这一步是否成功。
  const sendStep = async (action, fields = {}) => {
    if (busyRef.current || (action === 'start' && !turnstile.ready)) {
      return false;
    }
    const current = currentRef.current;
    if (action !== 'start' && current?.status !== 'playing') return false;
    busyRef.current = true;
    // 开始写操作后，之前发出的恢复请求不能再覆盖这一步或新的一局。
    restoreSeq.current += 1;
    setBusy(true);
    setError('');
    try {
      const starting = action === 'start';
      const response = await gamePost(
        starting
          ? withTurnstile(`/api/game/${gameKey}/start`, turnstile.take())
          : `/api/game/${gameKey}/${endpoint}`,
        starting
          ? { difficulty }
          : {
              ...fields,
              ...(actionPath || stepEndpoint === 'action' ? { action } : {}),
              session_id: current.session_id,
              version: current.version,
            },
        t,
      );
      if (!aliveRef.current) return false;
      if (currentRef.current !== current) return false;
      if (response.data) {
        restoreSeq.current += 1;
        setChecked(true);
        // 重交已结束的一局时公共结算接口直接返回 result。
        if (response.data.progress)
          accept({ ...current, status: 'finished', result: response.data });
        else accept(response.data);
        return true;
      }
      // 确定没有改变局面的输入错误，保留当前草稿供玩家修改。
      if (response.code && Object.hasOwn(moveErrors || {}, response.code)) {
        setError(moveErrors[response.code]);
        return false;
      }
      if (queueRef.current) {
        queueRef.current = null;
        setPendingMoves([]);
      }
      await restore(starting ? 0 : current.session_id);
      if (aliveRef.current) setError(response.error);
      return false;
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  };

  // 外部动作(撤销、重置、结束、开局)不得越过正在提交的连续填格队列。
  const send = async (action, fields = {}) => {
    if (queueRef.current) return false;
    return sendStep(action, fields);
  };

  // 仅连续填格使用队列。保留请求中的一步用于预览，每次 sendStep 从已确认的局面取版本。
  const queueMove = async (fields) => {
    const active = currentRef.current;
    if (active?.status !== 'playing' || active.session_id !== round?.session_id)
      return;
    if (queueRef.current) {
      queueRef.current.push(fields);
      setPendingMoves([...queueRef.current]);
      return;
    }
    if (busyRef.current) return;
    const queue = [fields];
    queueRef.current = queue;
    setPendingMoves([...queue]);
    try {
      while (queue.length) {
        const saved = await sendStep('move', queue[0]);
        const next = currentRef.current;
        if (
          !saved ||
          !aliveRef.current ||
          next?.session_id !== active.session_id ||
          next.status !== 'playing'
        )
          break;
        queue.shift();
        setPendingMoves([...queue]);
      }
    } finally {
      if (queueRef.current === queue) {
        queueRef.current = null;
        if (aliveRef.current) setPendingMoves([]);
      }
    }
  };

  // 这一局从开局到现在的秒数；不是从开局看着玩的对局返回 -1。
  const elapsedSeconds = (sessionId) =>
    startRef.current.session === sessionId
      ? Math.max(1, Math.round((Date.now() - startRef.current.at) / 1000))
      : -1;

  return {
    info,
    loading: loading || (loaded && !checked),
    unavailable,
    turnstile,
    round,
    playing: round?.status === 'playing',
    difficulty,
    setDifficulty,
    busy,
    checked,
    error,
    send,
    queueMove,
    pendingMoves,
    restore,
    elapsedSeconds,
  };
}
