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

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Typography } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { formatCoins, gameGet } from '../api';
import {
  MAX_ROOM_PASSWORD_BYTES,
  formatSeatOccupancy,
  isRoomPasswordTooLong,
} from './pvpHelpers';

const { Text } = Typography;

// 开房或加入房间的确认框：押注、入座时实际预扣的游戏币与密码。maxLoss 是一个座位最多输掉几倍押注(斗地主的地主输两倍)，
// 开房时按它预扣；加入时用房间给出的预扣额。
export const RoomEntryModal = ({
  entry,
  gameKey,
  title,
  stake,
  maxLoss = 1,
  symbol,
  balance,
  busy,
  error,
  onSubmit,
  onClose,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewRequest, setPreviewRequest] = useState(0);
  const code = entry.code;
  const creating = entry.type === 'create';
  const tooLong = isRoomPasswordTooLong(password);

  // 邀请链接先读房间概要，看到实扣额后再由玩家确认加入；查询本身不会入座或扣币。
  useEffect(() => {
    if (!code) return undefined;
    let alive = true;
    const controller = new AbortController();
    gameGet(`/api/game/rooms/invite?code=${encodeURIComponent(code)}`, t, {
      signal: controller.signal,
    }).then((response) => {
      if (!alive) return;
      if (response.data && response.data.game !== gameKey) {
        navigate(
          `/games/${encodeURIComponent(response.data.game)}?invite=${encodeURIComponent(code)}`,
          { replace: true },
        );
        return;
      }
      setPreview(response);
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [code, gameKey, t, navigate, previewRequest]);

  const details = code ? preview?.data : entry;
  const displayedStake = creating ? stake : details?.stake;
  const escrow = creating
    ? stake * maxLoss
    : (details?.escrow ?? displayedStake);
  const unavailable =
    !creating && details?.status && details.status !== 'waiting';
  const insufficient = escrow > balance;
  const canSubmit =
    !busy && !tooLong && !insufficient && !unavailable && (!code || !!details);
  return (
    <Modal
      visible
      centered
      width={448}
      height='auto'
      className='pvp-entry-modal'
      style={{ maxWidth: 'calc(100vw - 32px)' }}
      title={creating ? t('开一个房间') : t('加入房间')}
      okText={creating ? t('创建') : t('加入')}
      confirmLoading={busy}
      okButtonProps={{ disabled: !canSubmit }}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      maskClosable={!busy}
      closeOnEsc={!busy}
      onCancel={onClose}
      onOk={() => canSubmit && onSubmit(password)}
    >
      <div className='pvp-entry'>
        <Text strong>{title}</Text>
        {code && !preview && <Text type='tertiary'>{t('加载中...')}</Text>}
        {preview?.error && (
          <>
            <Text type='danger'>{preview.error}</Text>
            <Button
              onClick={() => {
                setPreview(null);
                setPreviewRequest((current) => current + 1);
              }}
            >
              {t('刷新')}
            </Button>
          </>
        )}
        {displayedStake !== undefined && (
          <Text>
            {displayedStake > 0
              ? t('押注 {{stake}} {{symbol}}', {
                  stake: displayedStake,
                  symbol,
                })
              : t('友谊赛')}
          </Text>
        )}
        {!creating && details && (
          <Text type='tertiary'>
            {formatSeatOccupancy(t, details.player_count, details.seats)}
          </Text>
        )}
        {escrow > 0 && (!creating || escrow > stake) && (
          <Text>
            {creating
              ? t('开房时将预扣 {{amount}} {{symbol}}', {
                  amount: formatCoins(escrow),
                  symbol,
                })
              : t('加入时将扣除 {{amount}} {{symbol}}', {
                  amount: formatCoins(escrow),
                  symbol,
                })}
          </Text>
        )}
        {escrow > displayedStake && (
          <Text type='tertiary'>
            {t('按最多可能输掉的游戏币预扣，结算后退回没输掉的部分')}
          </Text>
        )}
        {insufficient && <Text type='danger'>{t('游戏币余额不足')}</Text>}
        {unavailable && (
          <Text type='danger'>{t('房间已开始或关闭，不能加入')}</Text>
        )}
        {creating && entry.private && (
          <Text type='tertiary'>{t('仅通过邀请链接加入，不在大厅展示')}</Text>
        )}
        {(creating || details?.locked) && (
          <>
            <label htmlFor='pvp-room-password'>{t('房间密码')}</label>
            <Input
              id='pvp-room-password'
              mode='password'
              autoComplete='off'
              value={password}
              maxLength={MAX_ROOM_PASSWORD_BYTES}
              disabled={busy}
              placeholder={
                creating ? t('可选，留空则无需密码') : t('如有房间密码，请输入')
              }
              onChange={setPassword}
              onEnterPress={() => canSubmit && onSubmit(password)}
            />
          </>
        )}
        {tooLong && (
          <Text type='danger'>{t('房间密码过长，请缩短后重试')}</Text>
        )}
        {error && <Text type='danger'>{error}</Text>}
      </div>
    </Modal>
  );
};

export default RoomEntryModal;
