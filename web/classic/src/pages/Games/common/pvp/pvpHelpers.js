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

// 大厅每隔这么久刷新一次等待中的房间。
export const LOBBY_POLL_MS = 5000;

// 押注的快捷档位，超过押注上限的不显示；0 是友谊赛。
export const STAKE_CHIPS = [0, 1, 5, 10, 50, 100, 500];

export const MAX_ROOM_PASSWORD_BYTES = 72;

export function isRoomPasswordTooLong(password) {
  return new TextEncoder().encode(password).length > MAX_ROOM_PASSWORD_BYTES;
}

// 从用户输入中提取邀请码：支持直接输入 8 位邀请码，或粘贴完整的 ?invite=xxxx 邀请链接。
export function extractInviteCode(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get('invite');
    if (param) return param.trim();
  } catch {
    // 非完整 URL 时按裸邀请码或含 invite= 的片段处理。
  }
  const match = trimmed.match(/[?&]invite=([^&#\s]+)/i);
  if (match) return decodeURIComponent(match[1]).trim();
  return trimmed;
}

export function formatSeatOccupancy(t, occupied, seats) {
  return t('{{occupied}}/{{seats}} 人', { occupied, seats });
}

// 与后端 gameRoomTerms 一致，供创建、快速匹配、公开加入、邀请加入和押注续局统一核对条件。
export function buildRoomTerms({
  game,
  stake = 0,
  escrow = 0,
  seats = 2,
  rake_percent = 0,
  move_seconds = 0,
} = {}) {
  return {
    game,
    stake: Number(stake || 0),
    escrow: Number(escrow || 0),
    seats: Number(seats || 2),
    rake_percent: Number(rake_percent || 0),
    move_seconds: Number(move_seconds || 0),
  };
}

// 无密码、零押注友谊赛保留一键加入；密码房或涉及游戏币预扣时统一走确认弹窗。
export function needsSeatConfirmation(room) {
  return Boolean(
    room?.locked || Number(room?.stake || 0) > 0 || Number(room?.escrow || 0) > 0,
  );
}

export function buildRoomPlayers(members, seats) {
  return Array.from({ length: seats }, (_, index) =>
    members.find((member) => member.seat === index),
  );
}

// 几个 AI 时编上号，出牌记录里分得清是哪一个。
export function buildAiPlayerNames(t, seats, levelNames, aiLevel) {
  return Array.from({ length: seats }, (_, index) => {
    const level = levelNames[aiLevel - 1];
    if (index === 0) return t('我');
    return seats > 2
      ? t('AI {{index}}（{{level}}）', { index, level })
      : t('AI（{{level}}）', { level });
  });
}
