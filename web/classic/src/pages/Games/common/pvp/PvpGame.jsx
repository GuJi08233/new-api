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
import { Button, Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { copy, showInfo, showSuccess } from '../../../../helpers';
import GameLayout from '../GameLayout';
import { gameGet, gamePost, withTurnstile } from '../api';
import { usePlayTurnstile } from '../usePlayTurnstile';
import { useGameInfo } from '../useGameInfo';
import { useVisiblePolling } from '../useVisiblePolling';
import { isRoomOpen, usePvpRoom } from './usePvpRoom';
import {
  LOBBY_POLL_MS,
  buildRoomTerms,
  extractInviteCode,
  needsSeatConfirmation,
} from './pvpHelpers';
import { RoomEntryModal } from './RoomEntryModal';
import { Lobby, PvpSide } from './PvpLobbyPanel';
import { RoomView } from './PvpRoomStage';
import { AiView } from './PvpAiStage';
import './pvp.css';

export { RoomEntryModal } from './RoomEntryModal';

// 对战游戏页的外壳：大厅(快速匹配、开房间、邀请好友、加入房间)、押注对局(长轮询、计时、准备确认、同桌续局、认输或托管)与人机对战。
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
  const [entryTermsChanged, setEntryTermsChanged] = useState(false);
  const [pendingVerify, setPendingVerify] = useState(false);
  const [params, setParams] = useSearchParams();
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const restoredRef = useRef(false);
  const busyRef = useRef(false);
  const lobbyEpochRef = useRef(0);
  const refreshAfterRoomLost = useCallback(async () => {
    setError(t('已离座或房间已关闭'));
    const epoch = ++lobbyEpochRef.current;
    const latest = await reload(true);
    if (latest && epoch === lobbyEpochRef.current) setLobby(latest.lobby);
  }, [reload, t]);
  const { room, setRoom, clockOffset, connection, reconnect, canAct } =
    usePvpRoom(t, refreshAfterRoomLost);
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

  // 房间结束或取消后，获胜奖励与退回的押注已经入账；另外刷新余额与最近对局。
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

  // 零押注同桌续局全员同意后，服务端已自动建房并入座，轮询收到 rematch_room_id 时自动切换到新房间。
  const autoRematchId =
    room?.status === 'finished' &&
    room.stake <= 0 &&
    room.rematch_room_id > 0
      ? room.rematch_room_id
      : 0;
  useEffect(() => {
    if (!autoRematchId) return undefined;
    let alive = true;
    gameGet(`/api/game/rooms/${autoRematchId}`, t).then((response) => {
      if (alive && response.data) {
        setEntry(null);
        setRoom(response.data);
      }
    });
    return () => {
      alive = false;
    };
  }, [autoRematchId, t, setRoom]);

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

  const clearInviteParam = useCallback(() => {
    if (!params.get('invite')) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('invite');
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  // 邀请保留到成功加入或主动取消，密码错误、网络中断与恢复已有对局都不会丢失邀请码。
  const invite = params.get('invite');
  const roomEntry =
    loaded && (inLobby || entry?.type === 'rematch')
      ? entry || (invite ? { type: 'join', code: invite } : null)
      : null;

  const closeEntry = () => {
    if (busyRef.current) return;
    setEntry(null);
    setEntryTermsChanged(false);
    setPendingVerify(false);
    setError('');
    if (invite) clearInviteParam();
  };

  // 确认后的入座/开房/匹配请求丢失答复时，先查询本人未结束房间，已入座直接恢复，查不到结果则阻断盲目重提。
  const verifySeatStatus = useCallback(async () => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      const response = await gameGet(`/api/game/rooms?game=${gameKey}`, t);
      if (response.error) {
        setPendingVerify(true);
        setError(response.error);
        return false;
      }
      setLobby(response.data);
      if (response.data?.active) {
        setRoom(response.data.active);
        setEntry(null);
        setEntryTermsChanged(false);
        setPendingVerify(false);
        setError('');
        clearInviteParam();
        reload(true);
        return true;
      }
      setPendingVerify(false);
      setError(t('已核对：当前尚未入座，可重新确认提交。'));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [gameKey, t, setRoom, clearInviteParam, reload]);

  const act = useCallback(
    async (url, body, onData, recovery = '') => {
      if (busyRef.current || (room && !canAct(room))) return;
      busyRef.current = true;
      lobbyEpochRef.current += 1;
      setBusy(true);
      setError('');
      try {
        let response = await gamePost(url, body, t);
        if (response.error) {
          if (room && isRoomOpen(room) && response.network && recovery !== 'room') {
            reconnect();
            return;
          }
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
    [gameKey, t, patch, reload, setRoom, room, canAct, reconnect],
  );

  // 统一的入座/开房/匹配/押注续局提交：带 expected，处理 room_terms_changed 重新确认与断网核对。
  const submitSeatAction = useCallback(
    async ({ targetEntry, url, body, onSuccess }) => {
      if (busyRef.current || pendingVerify) return;
      busyRef.current = true;
      lobbyEpochRef.current += 1;
      setBusy(true);
      setError('');
      setEntryTermsChanged(false);
      try {
        const response = await gamePost(url, body, t);
        if (!response.error) {
          const balance = response.data?.balance;
          if (balance !== undefined) patch({ balance });
          setEntry(null);
          setEntryTermsChanged(false);
          setPendingVerify(false);
          setRoom(response.data);
          onSuccess?.(response.data);
          return;
        }
        if (response.code === 'room_terms_changed' && response.details) {
          setEntryTermsChanged(true);
          setEntry({ ...targetEntry, terms: response.details });
          setError('');
          return;
        }
        if (response.network) {
          // 响应丢失：先查本人当前未结束房间，已入座则直接进入，查询也失败时保留核对入口。
          const check = await gameGet(`/api/game/rooms?game=${gameKey}`, t);
          if (check.data) {
            setLobby(check.data);
            if (check.data.active) {
              setEntry(null);
              setEntryTermsChanged(false);
              setPendingVerify(false);
              setError('');
              setRoom(check.data.active);
              onSuccess?.(check.data.active);
              reload(true);
              return;
            }
            setError(response.error);
            return;
          }
          setPendingVerify(true);
          if (!entry && targetEntry) setEntry(targetEntry);
          setError(response.error);
          return;
        }
        setError(response.error);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [entry, gameKey, patch, pendingVerify, reload, setRoom, t],
  );

  const backToLobby = async () => {
    if (
      room?.status === 'finished' &&
      room.rematch_enabled &&
      !room.rematch_room_id &&
      !room.rematch_declined
    ) {
      gamePost(`/api/game/rooms/${room.id}/rematch`, { action: 'decline' }, t);
    }
    lobbyEpochRef.current += 1;
    setRoom(null);
    setEntry(null);
    setEntryTermsChanged(false);
    setPendingVerify(false);
    setAi(null);
    setAiResult(null);
    setError('');
    const latest = await reload(true);
    if (latest) setLobby(latest.lobby);
  };

  const rule = info?.rule || {};
  const maxLoss = rule.max_loss || 1;

  const submitEntry = ({ password = '', expected } = {}) => {
    if (!roomEntry) return;
    if (roomEntry.type === 'rematch') {
      return submitSeatAction({
        targetEntry: roomEntry,
        url: `/api/game/rooms/${roomEntry.rematchFromId}/rematch/join`,
        body: { expected },
      });
    }
    if (roomEntry.type === 'match') {
      return submitSeatAction({
        targetEntry: roomEntry,
        url: '/api/game/rooms/match',
        body: {
          game: gameKey,
          stake: expected?.stake ?? stake,
          seats: expected?.seats ?? rule.seats,
          expected,
        },
      });
    }
    const creating = roomEntry.type === 'create';
    const url = creating
      ? '/api/game/rooms'
      : roomEntry.code
        ? '/api/game/rooms/join'
        : `/api/game/rooms/${roomEntry.id}/join`;
    const body = creating
      ? {
          game: gameKey,
          stake: expected?.stake ?? stake,
          seats: expected?.seats ?? rule.seats,
          private: roomEntry.private,
          password,
          expected,
        }
      : { code: roomEntry.code, password, expected };
    return submitSeatAction({
      targetEntry: roomEntry,
      url,
      body,
      onSuccess: () => {
        if (roomEntry.code) clearInviteParam();
      },
    });
  };

  const startQuickMatch = (targetStake = stake) => {
    const matchTerms = buildRoomTerms({
      game: gameKey,
      stake: targetStake,
      escrow: targetStake * maxLoss,
      seats: rule.seats || 2,
      rake_percent: rule.rake_percent || 0,
      move_seconds: rule.move_seconds || 0,
    });
    const matchEntry = { type: 'match', ...matchTerms };
    if (targetStake > 0) {
      setError('');
      setEntryTermsChanged(false);
      setPendingVerify(false);
      setEntry(matchEntry);
      return;
    }
    return submitSeatAction({
      targetEntry: matchEntry,
      url: '/api/game/rooms/match',
      body: {
        game: gameKey,
        stake: 0,
        seats: rule.seats,
        expected: matchTerms,
      },
    });
  };

  const handleRematchQuick = async () => {
    const prevStake = room?.stake || 0;
    setStake(prevStake);
    await backToLobby();
    startQuickMatch(prevStake);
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
        busy={busy || (isRoomOpen(room) && connection !== 'connected')}
        connection={connection}
        onReconnect={reconnect}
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
        onReady={() => act(`/api/game/rooms/${room.id}/ready`, {}, setRoom)}
        onRematch={() =>
          act(
            `/api/game/rooms/${room.id}/rematch`,
            { action: 'accept' },
            setRoom,
          )
        }
        onRematchConfirm={() => {
          const terms =
            room.rematch_terms ||
            buildRoomTerms({
              game: room.game,
              stake: room.stake,
              escrow: room.stake * maxLoss,
              seats: room.seats,
              rake_percent: rule.rake_percent ?? room.rake_percent,
              move_seconds: rule.move_seconds ?? room.move_seconds,
            });
          setError('');
          setEntryTermsChanged(false);
          setPendingVerify(false);
          setEntry({ type: 'rematch', rematchFromId: room.id, ...terms });
        }}
        onRematchQuick={handleRematchQuick}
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
      <>
        {pendingVerify && !roomEntry && (
          <div className='pvp-verify-bar' role='status'>
            <span>
              {t('上次请求未收到答复，请先核对是否已入座，避免重复提交。')}
            </span>
            <Button size='small' disabled={busy} onClick={verifySeatStatus}>
              {t('核对入座状态')}
            </Button>
          </div>
        )}
        <Lobby
          info={info}
          lobby={lobby}
          stake={stake}
          setStake={setStake}
          aiLevel={aiLevel}
          setAiLevel={setAiLevel}
          busy={busy || pendingVerify}
          error={error}
          turnstile={turnstile}
          onQuickMatch={() => startQuickMatch(stake)}
          onCreate={(isPrivate) => {
            setError('');
            setEntryTermsChanged(false);
            setPendingVerify(false);
            setEntry({
              type: 'create',
              private: isPrivate,
              game: gameKey,
              seats: rule.seats,
              rake_percent: rule.rake_percent,
              move_seconds: rule.move_seconds,
            });
          }}
          onJoin={(item) => {
            const joinEntry = { ...item, game: gameKey, type: 'join' };
            // 仅无密码、零押注友谊赛保留一键加入；其余均先统一确认预扣与规则。
            if (!needsSeatConfirmation(item)) {
              const expected = buildRoomTerms({
                game: gameKey,
                stake: item.stake,
                escrow: item.escrow,
                seats: item.seats,
                rake_percent: item.rake_percent,
                move_seconds: item.move_seconds,
              });
              return submitSeatAction({
                targetEntry: joinEntry,
                url: `/api/game/rooms/${item.id}/join`,
                body: { expected },
              });
            }
            setError('');
            setEntryTermsChanged(false);
            setPendingVerify(false);
            setEntry(joinEntry);
          }}
          onJoinByCode={(rawCode) => {
            const code = extractInviteCode(rawCode);
            if (!code) return;
            setError('');
            setEntryTermsChanged(false);
            setPendingVerify(false);
            setEntry({ type: 'join', code });
          }}
          onRefreshLobby={pollLobby}
          onStartAi={startAi}
        />
      </>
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
          key={`${roomEntry.type}:${roomEntry.id || roomEntry.code || roomEntry.rematchFromId || ''}`}
          entry={roomEntry}
          gameKey={gameKey}
          title={title}
          stake={
            roomEntry.type === 'create' || roomEntry.type === 'match'
              ? stake
              : roomEntry.stake
          }
          maxLoss={maxLoss}
          rule={rule}
          symbol={info.symbol}
          balance={info.balance || 0}
          busy={busy}
          error={error}
          termsChanged={entryTermsChanged}
          pendingVerify={pendingVerify}
          onVerify={verifySeatStatus}
          onSubmit={submitEntry}
          onClose={closeEntry}
        />
      )}
    </GameLayout>
  );
};

export default PvpGame;
