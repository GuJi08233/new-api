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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { copy, showInfo, showSuccess } from '../../../../helpers';
import GameLayout from '../GameLayout';
import { gameGet, gamePost, withTurnstile } from '../api';
import { usePlayTurnstile } from '../usePlayTurnstile';
import { useGameInfo } from '../useGameInfo';
import { useVisiblePolling } from '../useVisiblePolling';
import { isRoomOpen, usePvpRoom } from './usePvpRoom';
import { LOBBY_POLL_MS, extractInviteCode } from './pvpHelpers';
import { RoomEntryModal } from './RoomEntryModal';
import { Lobby, PvpSide } from './PvpLobbyPanel';
import { RoomView } from './PvpRoomStage';
import { AiView } from './PvpAiStage';
import './pvp.css';

export { RoomEntryModal } from './RoomEntryModal';

// 对战游戏页的外壳：大厅(快速匹配、开房间、邀请好友、加入房间)、押注对局(长轮询、计时、认输或托管)与人机对战，各游戏只提供
// 棋盘。renderBoard({ state, seat, names, canMove, busy, over, onMove, onUndo }) 画出棋盘，state 为空时画空棋盘；names 是各座位的
// 称呼(自己是“我”)；over 表示对局已经结束(含超时、认输，这时引擎的状态不一定是结束的)；玩家落子时调用 onMove(走法)。
// seatLabels(state) 返回各座位的角色(例如执黑、执白)；
// statusText({ room, state, seat, myTurn }) 可以按游戏改写对局中的提示(人机对战里 room 为空)；resultNote({ state, seat })
// 说明正常下完的一局为什么结束(例如将死、困毙)；rules 是信息栏里的规则，randomFirst 为假时(双方同时出招)不写先走的规则。
// 支持提示的游戏(象棋)在人机对战里另外拿到 hint(最近一次分析，走棋或悔棋后由页面清空)、hintStatus(还剩几次免费、下一次
// 多少钱)与 onHint()；押注对局的 renderBoard 没有这几项，房间里不会出现提示。
const PvpGame = ({
  gameKey,
  title,
  renderBoard,
  seatLabels,
  statusText,
  resultNote,
  rules = [],
  randomFirst = true,
  className = '',
}) => {
  const { t } = useTranslation();
  const { loading, unavailable, info, reload, patch } = useGameInfo(gameKey);
  const [ai, setAi] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [lobby, setLobby] = useState(null);
  const [stake, setStake] = useState(0);
  const [aiLevel, setAiLevel] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [entry, setEntry] = useState(null);
  const [params, setParams] = useSearchParams();
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const restoredRef = useRef(false);
  const busyRef = useRef(false);
  const lobbyEpochRef = useRef(0);
  const refreshAfterRoomLost = useCallback(async () => {
    const epoch = ++lobbyEpochRef.current;
    const latest = await reload(true);
    if (latest && epoch === lobbyEpochRef.current) setLobby(latest.lobby);
  }, [reload]);
  const { room, setRoom, clockOffset } = usePvpRoom(t, refreshAfterRoomLost);
  const labels = (state) =>
    seatLabels ? seatLabels(state) : [t('先手'), t('后手')];

  // 第一次拿到信息时恢复进行中的房间或人机对局。
  useEffect(() => {
    if (!info || restoredRef.current) return;
    restoredRef.current = true;
    setLobby(info.lobby);
    if (info.lobby?.active) {
      setRoom(info.lobby.active);
    } else if (info.ai?.session) {
      setAi(info.ai.session);
    }
  }, [info, setRoom]);

  // 房间结束或取消后，获胜奖励与退回的押注已经入账；操作响应和长轮询都只带局面，另外刷新余额与最近对局。
  const roomId = room?.id;
  const roomEnded = !!room && !isRoomOpen(room);
  useEffect(() => {
    if (!roomEnded) return undefined;
    let alive = true;
    gameGet(`/api/game/${gameKey}`, t).then((response) => {
      if (!alive || !response.data) return;
      patch({ balance: response.data.balance, recent: response.data.recent });
    });
    return () => {
      alive = false;
    };
  }, [gameKey, roomId, roomEnded, t, patch]);

  // 对手同意悔棋时是别人替自己付费的那一步：悔棋次数一变就刷新余额，页面上的数字不会停在扣费之前。
  const undoUsed = room?.state?.undo?.used ?? 0;
  const undoUsedRef = useRef(undoUsed);
  useEffect(() => {
    if (undoUsedRef.current === undoUsed) return;
    undoUsedRef.current = undoUsed;
    gameGet(`/api/game/${gameKey}`, t).then((response) => {
      if (response.data) patch({ balance: response.data.balance });
    });
  }, [undoUsed, gameKey, t, patch]);

  const loaded = !!info;
  const inLobby = !room && !ai;
  // 在大厅时定时刷新等待中的房间，页面在后台时不刷新；别人加入了自己开的房间时直接进入对局。
  const pollLobby = useCallback(async () => {
    if (busyRef.current) return;
    const epoch = lobbyEpochRef.current;
    const response = await gameGet(`/api/game/rooms?game=${gameKey}`, t);
    if (!response.data || epoch !== lobbyEpochRef.current) return;
    setLobby(response.data);
    if (response.data.active) setRoom(response.data.active);
  }, [gameKey, t, setRoom]);
  useVisiblePolling(pollLobby, LOBBY_POLL_MS, loaded && inLobby);

  // 邀请保留到成功加入或主动取消，密码错误、网络中断与恢复已有对局都不会丢失邀请码。
  const invite = params.get('invite');
  const roomEntry =
    loaded && inLobby
      ? entry || (invite ? { type: 'join', code: invite } : null)
      : null;
  const closeEntry = () => {
    if (busyRef.current) return;
    setEntry(null);
    setError('');
    if (!invite) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('invite');
        return next;
      },
      { replace: true },
    );
  };

  const act = useCallback(
    async (url, body, onData, recovery = '') => {
      if (busyRef.current) return;
      busyRef.current = true;
      lobbyEpochRef.current += 1;
      setBusy(true);
      setError('');
      try {
        let response = await gamePost(url, body, t);
        if (response.error) {
          setError(response.error);
          if (recovery === 'room') {
            // 离座可能已成功但响应丢失；先确认自己仍在哪个房间，避免一直轮询已失去席位的旧房间。
            const latest = await reload(true);
            if (!latest) return;
            const active = latest.lobby?.active || null;
            setRoom(active);
            setLobby(latest.lobby);
            setAi(active ? null : latest.ai?.session || null);
            setAiResult(null);
            if (!active) setError('');
            return;
          }
          if (recovery !== 'ai') return;
          // 落子可能已经执行，只是响应丢失；版本冲突也要恢复，不能让下一步一直带着旧版本重试。
          // 恢复失败时保留原局，下一次操作失败后仍可重新读取；恢复结束前始终持有 busy 锁。
          const query = body.session_id ? `?session_id=${body.session_id}` : '';
          const current = await gameGet(`/api/game/${gameKey}/ai${query}`, t);
          if (!current.data) return;
          setAiResult(null);
          if (!current.data.session) {
            setAi(null);
            const latest = await reload(true);
            if (latest) setLobby(latest.lobby);
            return;
          }
          // 指定编号时也能读回已经结算的局，和原操作成功一样显示最终局面、胜负与奖励。
          response = current;
          if (current.data.result) setError('');
        }
        const balance =
          response.data?.balance ?? response.data?.result?.balance;
        if (balance !== undefined) patch({ balance });
        await onData(response.data);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [gameKey, t, patch, reload, setRoom],
  );

  const backToLobby = async () => {
    lobbyEpochRef.current += 1;
    setRoom(null);
    setAi(null);
    setAiResult(null);
    setError('');
    const latest = await reload(true);
    if (latest) setLobby(latest.lobby);
  };

  const submitEntry = (password) => {
    if (!roomEntry) return;
    const creating = roomEntry.type === 'create';
    const url = creating
      ? '/api/game/rooms'
      : roomEntry.code
        ? '/api/game/rooms/join'
        : `/api/game/rooms/${roomEntry.id}/join`;
    const body = creating
      ? {
          game: gameKey,
          stake,
          seats: info.rule.seats,
          private: roomEntry.private,
          password,
        }
      : { code: roomEntry.code, password };
    return act(url, body, (data) => {
      setRoom(data);
      setEntry(null);
      if (roomEntry.code) {
        setParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete('invite');
            return next;
          },
          { replace: true },
        );
      }
    });
  };

  // 人机对局结束时结算结果带着新的领奖进度，信息栏里的剩余次数跟着更新。
  const applyAi = (data) => {
    setAi(data.session);
    if (!data.result) return;
    setAiResult(data.result);
    patch({ ai: { ...info.ai, progress: data.result.progress } });
  };
  const startAi = () =>
    act(
      withTurnstile(`/api/game/${gameKey}/ai/start`, turnstile.take()),
      { level: aiLevel },
      (data) => {
        setAi(data.session);
        setAiResult(null);
      },
      'ai',
    );

  let main = null;
  if (info && room) {
    main = (
      <RoomView
        room={room}
        symbol={info.symbol}
        seatLabels={labels}
        statusText={statusText}
        resultNote={resultNote}
        renderBoard={renderBoard}
        clockOffset={clockOffset}
        busy={busy}
        error={error}
        onMove={(value) =>
          act(
            `/api/game/rooms/${room.id}/move`,
            { version: room.version, move: value },
            setRoom,
          )
        }
        onUndo={(accept) =>
          accept === undefined
            ? act(`/api/game/rooms/${room.id}/undo`, {}, setRoom)
            : act(`/api/game/rooms/${room.id}/undo/answer`, { accept }, setRoom)
        }
        onDraw={(accept) =>
          accept === undefined
            ? act(`/api/game/rooms/${room.id}/draw`, {}, setRoom)
            : act(`/api/game/rooms/${room.id}/draw/answer`, { accept }, setRoom)
        }
        onResign={() =>
          Modal.confirm({
            title: t('认输'),
            content:
              room.stake > 0 ? t('认输后押注归对手。') : t('确定认输吗？'),
            onOk: () => act(`/api/game/rooms/${room.id}/resign`, {}, setRoom),
          })
        }
        onAuto={(auto) =>
          act(`/api/game/rooms/${room.id}/auto`, { auto }, setRoom)
        }
        onCancel={() => act(`/api/game/rooms/${room.id}/cancel`, {}, setRoom)}
        onLeave={() =>
          act(`/api/game/rooms/${room.id}/leave`, {}, backToLobby, 'room')
        }
        onCopyInvite={async () => {
          const link = `${window.location.origin}/games/${gameKey}?invite=${room.code}`;
          if (await copy(link)) {
            showSuccess(t('邀请链接已复制，发给朋友即可加入'));
          }
        }}
        onCopyCode={async () => {
          if (room.code && (await copy(room.code))) {
            showSuccess(t('邀请码已复制'));
          }
        }}
        onBack={backToLobby}
      />
    );
  } else if (info && ai) {
    main = (
      <AiView
        ai={ai}
        result={aiResult}
        symbol={info.symbol}
        seatLabels={labels}
        statusText={statusText}
        resultNote={resultNote}
        renderBoard={renderBoard}
        busy={busy}
        error={error}
        turnstile={turnstile}
        hint={ai.hint_result}
        onHint={() =>
          act(
            `/api/game/${gameKey}/ai/hint`,
            { session_id: ai.session_id, version: ai.version },
            (data) => {
              setAi(data.session);
              // 已保存的分析随 session 返回，刷新和响应丢失后的恢复也使用同一份结果。
            },
            'ai',
          )
        }
        onMove={(value) =>
          act(
            `/api/game/${gameKey}/ai/move`,
            { session_id: ai.session_id, version: ai.version, move: value },
            (data) => {
              applyAi(data);
            },
            'ai',
          )
        }
        onUndo={() =>
          act(
            `/api/game/${gameKey}/ai/undo`,
            { session_id: ai.session_id, version: ai.version },
            (data) => {
              applyAi(data);
            },
            'ai',
          )
        }
        onDraw={() =>
          act(
            `/api/game/${gameKey}/ai/draw`,
            { session_id: ai.session_id, version: ai.version },
            (data) => {
              // 电脑拒绝时请求已经撤回，这一局照旧；接受时走正常的结算路径。
              if (data.accepted === false) {
                setAi(data.session);
                showInfo(t('电脑不同意和棋，对局继续'));
                return;
              }
              applyAi(data);
            },
            'ai',
          )
        }
        onResign={() =>
          Modal.confirm({
            title: t('认输'),
            content: t('认输后这一局按输了结算。'),
            onOk: () =>
              act(
                `/api/game/${gameKey}/ai/resign`,
                { session_id: ai.session_id },
                applyAi,
                'ai',
              ),
          })
        }
        onRestart={startAi}
        onBack={backToLobby}
      />
    );
  } else if (info) {
    main = (
      <Lobby
        info={info}
        lobby={lobby}
        stake={stake}
        setStake={setStake}
        aiLevel={aiLevel}
        setAiLevel={setAiLevel}
        busy={busy}
        error={error}
        turnstile={turnstile}
        onQuickMatch={() =>
          act(
            '/api/game/rooms/match',
            { game: gameKey, stake, seats: info.rule.seats },
            setRoom,
          )
        }
        onCreate={(isPrivate) => {
          setError('');
          setEntry({ type: 'create', private: isPrivate });
        }}
        onJoin={(item) => {
          // 不要密码、预扣额就是押注时直接加入；要预扣更多(斗地主按两倍)时先确认。
          if (!item.locked && item.escrow <= item.stake) {
            return act(`/api/game/rooms/${item.id}/join`, {}, setRoom);
          }
          setError('');
          setEntry({ ...item, type: 'join' });
        }}
        onJoinByCode={(rawCode) => {
          const code = extractInviteCode(rawCode);
          if (!code) return;
          setError('');
          setEntry({ type: 'join', code });
        }}
        onRefreshLobby={pollLobby}
        onStartAi={startAi}
      />
    );
  }

  return (
    <GameLayout
      title={title}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && <PvpSide info={info} rules={rules} randomFirst={randomFirst} />
      }
      className={`pvp-page ${className}`}
    >
      {main}
      {roomEntry && (
        <RoomEntryModal
          key={`${roomEntry.type}:${roomEntry.id || roomEntry.code || ''}`}
          entry={roomEntry}
          gameKey={gameKey}
          title={title}
          stake={roomEntry.type === 'create' ? stake : roomEntry.stake}
          maxLoss={info.rule?.max_loss || 1}
          symbol={info.symbol}
          balance={info.balance || 0}
          busy={busy}
          error={error}
          onSubmit={submitEntry}
          onClose={closeEntry}
        />
      )}
    </GameLayout>
  );
};

export default PvpGame;
