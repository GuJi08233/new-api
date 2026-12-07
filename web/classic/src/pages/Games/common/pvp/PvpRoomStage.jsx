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

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { Bot, Copy, Flag, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOutcomeFeedback } from '../effects';
import { playSound } from '../sound';
import { StageMessage } from '../SideBox';
import { formatCoins } from '../api';
import { isRoomOpen } from './usePvpRoom';
import { buildRoomPlayers, formatSeatOccupancy } from './pvpHelpers';

// 对局成员：座位称呼(执黑、执白……)、名字，轮到的一方高亮，extra 是每个座位后面的附加内容(例如计时)。
export const Players = ({ names, labels, toMove, seat, extra }) => (
  <div className='pvp-players'>
    {names.map((name, index) => (
      <div
        key={index}
        className={`pvp-player ${toMove === index || toMove === -1 ? 'is-turn' : ''} ${index === seat ? 'is-me' : ''}`}
      >
        <span className='pvp-player-seat'>{labels[index]}</span>
        <span className='pvp-player-name' title={name}>
          {name}
        </span>
        {extra?.[index]}
      </div>
    ))}
  </div>
);

// 时钟自己更新，半秒一次的刻度不触发棋盘、棋谱和手牌重新渲染。带进度条与最后 5 秒轻声提示。
export const RoomClock = ({
  deadline,
  moveSeconds,
  clockOffset,
  warnAudio = false,
}) => {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const lastTickRef = useRef(-1);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 250);
    return () => clearInterval(timer);
  }, []);
  const remaining = deadline
    ? Math.min(
        Math.max(deadline - (now + clockOffset()), 0),
        moveSeconds || Infinity,
      )
    : 0;
  const seconds = Math.ceil(remaining);
  const ratio =
    moveSeconds > 0 ? Math.max(0, Math.min(1, remaining / moveSeconds)) : 0;

  useEffect(() => {
    if (!warnAudio || seconds <= 0 || seconds > 5) return;
    if (lastTickRef.current === seconds) return;
    lastTickRef.current = seconds;
    playSound('tick');
  }, [warnAudio, seconds]);

  const tone = seconds <= 10 ? 'is-low' : seconds <= 15 ? 'is-warn' : '';
  return (
    <span className={`pvp-clock ${tone}`}>
      <span className='pvp-clock-num'>{seconds}s</span>
      {moveSeconds > 0 && (
        <span className='pvp-clock-track' aria-hidden>
          <span
            className='pvp-clock-fill'
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </span>
      )}
    </span>
  );
};

// 押注对局：各座位、计时、棋盘、结果与操作。多人对局(超过两个座位)不能认输，可以托管：轮到托管的座位时由 AI 代打。
export const RoomView = ({
  room,
  symbol,
  seatLabels,
  statusText,
  resultNote,
  renderBoard,
  clockOffset,
  busy,
  error,
  onMove,
  onResign,
  onUndo,
  onDraw,
  onAuto,
  onCancel,
  onLeave,
  onCopyInvite,
  onCopyCode,
  onBack,
}) => {
  const { t } = useTranslation();
  const [expiredDeadline, setExpiredDeadline] = useState(0);
  const playing = room.status === 'playing';
  const table = room.seats > 2;
  // 只在截止时更新棋盘可操作状态；每秒数字变化留给 RoomClock。
  useEffect(() => {
    if (!playing || !room.deadline) return undefined;
    const delay = Math.max(
      (room.deadline - clockOffset()) * 1000 - Date.now(),
      0,
    );
    const timer = setTimeout(() => setExpiredDeadline(room.deadline), delay);
    return () => clearTimeout(timer);
  }, [playing, room.deadline, clockOffset]);

  const seat = room.seat;
  const state = room.state;
  const expired =
    room.deadline > 0 &&
    (expiredDeadline === room.deadline ||
      Date.now() / 1000 + clockOffset() >= room.deadline);
  const myTurn =
    playing && !expired && (room.to_move === seat || room.to_move === -1);
  const players = buildRoomPlayers(room.members, room.seats);
  const me = players[seat];
  const auto = !!me?.auto;
  useOutcomeFeedback(
    room.id,
    room.status === 'finished' ? me?.result || null : null,
    { big: room.stake > 0 },
  );
  const pot = room.escrow * room.player_count;
  const labels = seatLabels(state);

  let message;
  let kind = '';
  let note = '';
  if (room.status === 'waiting') {
    message = room.private
      ? room.seats > 2
        ? t('把邀请链接发给朋友，等所有座位坐满')
        : t('把邀请链接发给朋友，等对方加入')
      : t('等待其他玩家加入…');
  } else if (room.status === 'cancelled') {
    message =
      room.end_reason === 'expired'
        ? t('等了太久没人加入，房间已关闭，押注已退回')
        : t('房间已关闭，押注已退回');
  } else if (room.status === 'finished') {
    const won = me?.result === 'win';
    if (me?.result === 'draw') {
      message = room.stake > 0 ? t('平局，押注已退回') : t('平局');
    } else if (won) {
      kind = room.stake > 0 ? 'big-win' : 'win';
      if (room.stake <= 0) {
        message = t('你赢了！');
      } else if (table) {
        message = t('你赢了！净赢 {{net}} {{symbol}}', {
          net: formatCoins(me.net),
          symbol,
        });
      } else {
        message = t('你赢了！获得 {{win}} {{symbol}}', {
          win: formatCoins(room.escrow + me.net),
          symbol,
        });
      }
    } else {
      kind = 'loss';
      message =
        table && room.stake > 0
          ? t('你输了，输掉 {{loss}} {{symbol}}', {
              loss: formatCoins(-me.net),
              symbol,
            })
          : t('你输了');
    }
    if (room.end_reason === 'timeout') {
      note =
        me?.result === 'draw'
          ? t('双方均未出拳，超时判和')
          : won
            ? t('对手超时')
            : t('你超时了');
    } else if (room.end_reason === 'resign') {
      note = won ? t('对手认输') : t('你认输了');
    } else {
      note = resultNote?.({ state, seat }) || '';
    }
  } else {
    message =
      statusText?.({ room, state, seat, myTurn }) ||
      (myTurn ? t('轮到你了') : t('等待对手走棋'));
    if (playing && auto) {
      note = myTurn
        ? t('托管中，AI 马上替你出牌；自己出牌即可收回托管')
        : t('托管中，轮到你时由 AI 代打');
    }
  }

  const names = players.map((player, index) => {
    if (!player) return t('等待加入…');
    return index === seat ? t('我') : player.name;
  });
  const extras = players.map((player, index) => (
    <React.Fragment key='extra'>
      {playing && player?.auto && (
        <span className='pvp-auto' title={t('托管中，轮到时由 AI 代打')}>
          <Bot size={13} aria-hidden />
          {t('托管')}
        </span>
      )}
      {playing && (room.to_move === index || room.to_move === -1) && (
        <RoomClock
          deadline={room.deadline}
          moveSeconds={room.move_seconds}
          clockOffset={clockOffset}
          warnAudio={index === seat && !auto}
        />
      )}
    </React.Fragment>
  ));

  return (
    <div className='games-stage pvp-stage'>
      <div className='pvp-stage-head'>
        {room.stake <= 0
          ? t('友谊赛')
          : table
            ? t('底注 {{stake}} {{symbol}}', { stake: room.stake, symbol })
            : t('押注 {{stake}} {{symbol}} · 奖池 {{pot}}', {
                stake: room.stake,
                pot: formatCoins(pot),
                symbol,
              })}
        {' · '}
        {formatSeatOccupancy(t, room.player_count, room.seats)}
      </div>
      <Players
        names={names}
        labels={players.map(
          (_, index) =>
            labels[index] || t('座位 {{seat}}', { seat: index + 1 }),
        )}
        toMove={playing ? room.to_move : null}
        seat={seat}
        extra={extras}
      />
      {renderBoard({
        roomId: room.id,
        state,
        seat,
        names,
        canMove: myTurn && !busy,
        busy,
        over: !isRoomOpen(room),
        onMove,
        onUndo,
        onDraw,
      })}
      <StageMessage kind={kind} note={note}>
        {message}
      </StageMessage>
      {error && <StageMessage kind='error'>{error}</StageMessage>}
      <div className='pvp-actions'>
        {room.status === 'waiting' && (
          <>
            {room.code && (
              <>
                <button
                  type='button'
                  className='pvp-code-pill'
                  title={t('点击复制邀请码')}
                  onClick={onCopyCode}
                >
                  <KeyRound size={13} aria-hidden />
                  <span>{room.code}</span>
                  <Copy size={12} aria-hidden />
                </button>
                <Button icon={<Copy size={14} />} onClick={onCopyInvite}>
                  {t('复制邀请链接')}
                </Button>
              </>
            )}
            <Button
              type='danger'
              disabled={busy}
              onClick={seat === 0 ? onCancel : onLeave}
            >
              {seat === 0 ? t('取消房间') : t('离开房间')}
            </Button>
          </>
        )}
        {playing && !table && (
          <Button icon={<Flag size={14} />} disabled={busy} onClick={onResign}>
            {t('认输')}
          </Button>
        )}
        {playing && table && (
          <Button
            icon={<Bot size={14} />}
            disabled={busy}
            onClick={() => onAuto(!auto)}
          >
            {auto ? t('取消托管') : t('托管')}
          </Button>
        )}
        {!isRoomOpen(room) && (
          <button
            type='button'
            className='games-play-button'
            disabled={busy}
            onClick={onBack}
          >
            {t('返回大厅')}
          </button>
        )}
      </div>
    </div>
  );
};

export default RoomView;
