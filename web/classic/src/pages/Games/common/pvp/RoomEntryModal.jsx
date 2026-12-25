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
import { Banner, Button, Input, Modal, Typography } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { formatCoins, gameGet } from '../api';
import {
  MAX_ROOM_PASSWORD_BYTES,
  buildRoomTerms,
  formatSeatOccupancy,
  isRoomPasswordTooLong,
} from './pvpHelpers';

const { Text } = Typography;

// 开房、快速匹配、公开加入、邀请加入和押注续局共用的入座与预扣确认框：
// 展示游戏、人数、底注/押注、本人预扣、最大可能损失、抽成规则与余额差额；
// 条件变化(room_terms_changed)时提示重新确认；响应丢失结果未明时先核对座位，避免重复提交。
export const RoomEntryModal = ({
  entry,
  gameKey,
  title,
  stake,
  maxLoss = 1,
  rule,
  symbol,
  balance = 0,
  busy,
  error,
  termsChanged = false,
  pendingVerify = false,
  onVerify,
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
  const matching = entry.type === 'match';
  const rematching = entry.type === 'rematch';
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

  // 服务端在 room_terms_changed 中返回最新条件时，优先覆盖预览中的条件。
  const details = code
    ? preview?.data
      ? { ...preview.data, ...(entry.terms || {}) }
      : entry.terms || null
    : { ...entry, ...(entry.terms || {}) };

  const displayedStake =
    entry.terms?.stake ?? (creating || matching ? stake : details?.stake);
  const seats =
    details?.seats ?? entry.seats ?? rule?.seats ?? 2;
  const escrow =
    entry.terms?.escrow ??
    (creating || matching
      ? Number(displayedStake || 0) * maxLoss
      : (details?.escrow ?? Number(displayedStake || 0)));
  const rakePercent =
    details?.rake_percent ?? entry.rake_percent ?? rule?.rake_percent ?? 0;
  const moveSeconds =
    details?.move_seconds ?? entry.move_seconds ?? rule?.move_seconds ?? 0;
  const resolvedGame = details?.game || entry.game || gameKey;

  const unavailable =
    !creating &&
    !matching &&
    !rematching &&
    ((details?.status && details.status !== 'waiting') ||
      (details?.player_count >= seats && seats > 0));
  const shortfall = Math.max(0, Number(escrow || 0) - Number(balance || 0));
  const insufficient = shortfall > 0;
  const hasDetails = !code || !!details;
  const expected = hasDetails
    ? buildRoomTerms({
        game: resolvedGame,
        stake: displayedStake,
        escrow,
        seats,
        rake_percent: rakePercent,
        move_seconds: moveSeconds,
      })
    : null;

  const canSubmit =
    !busy &&
    !pendingVerify &&
    !tooLong &&
    !insufficient &&
    !unavailable &&
    hasDetails;

  let modalTitle = t('加入房间');
  if (creating) {
    modalTitle = entry.private ? t('创建邀请房') : t('开一个房间');
  } else if (matching) {
    modalTitle = t('快速匹配确认');
  } else if (rematching) {
    modalTitle = t('再玩一局确认');
  }

  let okText = t('加入房间');
  if (escrow > 0) {
    okText = t('确认入座，预扣 {{amount}} {{symbol}}', {
      amount: formatCoins(escrow),
      symbol,
    });
  } else if (creating) {
    okText = t('创建房间');
  } else if (matching) {
    okText = t('开始匹配');
  }

  const handleConfirm = () => {
    if (!canSubmit) return;
    onSubmit({ password, expected });
  };

  return (
    <Modal
      visible
      centered
      width={468}
      height='auto'
      className='pvp-entry-modal'
      style={{ maxWidth: 'calc(100vw - 32px)' }}
      title={modalTitle}
      okText={okText}
      confirmLoading={busy}
      okButtonProps={{ disabled: !canSubmit }}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      maskClosable={!busy}
      closeOnEsc={!busy}
      onCancel={onClose}
      onOk={handleConfirm}
    >
      <div className='pvp-entry'>
        <div className='pvp-entry-head'>
          <Text strong>{title}</Text>
          <Text type='tertiary'>
            {!creating && !matching && !rematching && details?.player_count != null
              ? formatSeatOccupancy(t, details.player_count, seats)
              : t('{{seats}} 人桌', { seats })}
          </Text>
        </div>

        {termsChanged && (
          <Banner
            type='warning'
            closeIcon={null}
            description={t(
              '房间押注或规则已发生变化，请核对以下最新条件后重新确认。',
            )}
          />
        )}

        {pendingVerify && (
          <Banner
            type='warning'
            closeIcon={null}
            description={
              <div className='pvp-entry-verify'>
                <span>
                  {t(
                    '上一次请求未收到答复，可能已入座并预扣游戏币。请先核对入座状态，避免重复提交。',
                  )}
                </span>
                {onVerify && (
                  <Button size='small' disabled={busy} onClick={onVerify}>
                    {t('核对入座状态')}
                  </Button>
                )}
              </div>
            }
          />
        )}

        {code && !preview && !entry.terms && (
          <Text type='tertiary'>{t('加载中...')}</Text>
        )}
        {preview?.error && (
          <div className='pvp-entry-verify'>
            <Text type='danger'>{preview.error}</Text>
            <Button
              size='small'
              onClick={() => {
                setPreview(null);
                setPreviewRequest((current) => current + 1);
              }}
            >
              {t('刷新')}
            </Button>
          </div>
        )}

        {displayedStake !== undefined && (
          <dl className='pvp-entry-terms'>
            <div>
              <dt>{seats > 2 ? t('底注') : t('押注')}</dt>
              <dd>
                {displayedStake > 0
                  ? `${formatCoins(displayedStake)} ${symbol}`
                  : t('友谊赛（不押注）')}
              </dd>
            </div>
            {escrow > 0 && (
              <>
                <div>
                  <dt>{t('本人预扣')}</dt>
                  <dd className='is-strong'>
                    {formatCoins(escrow)} {symbol}
                  </dd>
                </div>
                <div>
                  <dt>{t('最大可能损失')}</dt>
                  <dd>
                    {formatCoins(escrow)} {symbol}
                  </dd>
                </div>
                <div>
                  <dt>{t('抽成规则')}</dt>
                  <dd>
                    {rakePercent > 0
                      ? seats > 2
                        ? t('平台从赢家净赢抽取 {{rake}}%，平局退回预扣', {
                            rake: rakePercent,
                          })
                        : t('平台从赢家奖池抽取 {{rake}}%，平局退回押注', {
                            rake: rakePercent,
                          })
                      : t('本局不抽成，平局全额退回')}
                  </dd>
                </div>
              </>
            )}
            {moveSeconds > 0 && (
              <div>
                <dt>{t('每步限时')}</dt>
                <dd>{t('{{seconds}} 秒', { seconds: moveSeconds })}</dd>
              </div>
            )}
          </dl>
        )}

        {escrow > Number(displayedStake || 0) && (
          <Text type='tertiary'>
            {t('按最多可能输掉的游戏币预扣，结算后退回没输掉的部分')}
          </Text>
        )}
        {matching && (
          <Text type='tertiary'>
            {escrow > 0
              ? t(
                  '找不到合适的公开等待房间时，将自动创建一个公开房间并预扣 {{amount}} {{symbol}}。',
                  { amount: formatCoins(escrow), symbol },
                )
              : t('找不到合适的公开等待房间时，将自动创建一个公开房间等待对手。')}
          </Text>
        )}
        {rematching && (
          <Text type='tertiary'>
            {t('全员已同意再玩一局。确认后仅扣除你本人的预扣，坐满即开局。')}
          </Text>
        )}
        {creating && entry.private && (
          <Text type='tertiary'>{t('仅通过邀请链接加入，不在大厅展示')}</Text>
        )}
        {insufficient && (
          <Text type='danger'>
            {t(
              '游戏币余额不足：当前 {{balance}} {{symbol}}，还差 {{shortfall}} {{symbol}}',
              {
                balance: formatCoins(balance),
                shortfall: formatCoins(shortfall),
                symbol,
              },
            )}
          </Text>
        )}
        {unavailable && (
          <Text type='danger'>{t('房间已满、已开始或已关闭，不能加入')}</Text>
        )}
        {(creating || details?.locked) && !matching && !rematching && (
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
              onEnterPress={handleConfirm}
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
