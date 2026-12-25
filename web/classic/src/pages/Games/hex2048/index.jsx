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

import React, { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getGameMetaMap } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import {
  ReplayRunControls,
  SkillSide,
  playSkillFeedback,
} from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import HexStage from './HexStage';
import './hex2048.css';

export default function Hex2048() {
  const { t } = useTranslation();
  const meta = useMemo(() => getGameMetaMap(t).hex2048, [t]);
  const { loading, unavailable, info, patch, reload } = useGameInfo('hex2048');
  const symbol = info?.symbol || '';
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const run = useRef(null);
  const pending = usePendingReplay('hex2048', {
    snapshot: () => {
      const payload = run.current?.payload;
      return payload?.moves ? payload : null;
    },
    onSettled: () => reload(true),
  });

  function startSession() {
    return gamePost(
      withTurnstile('/api/game/hex2048/start', turnstile.take()),
      {},
      t,
    );
  }

  function onSettled(data, newRecord) {
    patch({
      balance: data.balance,
      progress: data.progress,
      best_score: data.best_score,
    });
    playSkillFeedback(data, newRecord);
  }

  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('games.hex2048.hint'),
              t('games.hex2048.keys'),
              t('games.hex2048.merge'),
              t('games.hex2048.spawn'),
              t('走不动时自动结算，也可以随时结束本局'),
            ]}
          />
        </SideBox>
      }
    />
  );

  return (
    <GameLayout
      title={meta.name}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
      className='hex2048-page'
    >
      <PendingReplay replay={pending} />
      <HexStage
        info={info}
        run={run}
        pending={pending}
        startSession={turnstile.ready ? startSession : null}
        onSettled={onSettled}
      >
        {({ phase, onStart, onResubmit, onAbandon }) => (
          <ReplayRunControls
            phase={phase}
            info={info}
            turnstile={turnstile}
            onStart={onStart}
            onResubmit={onResubmit}
            onAbandon={() => {
              onAbandon();
              reload(true);
            }}
          />
        )}
      </HexStage>
    </GameLayout>
  );
}
