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
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox } from '../common/SideBox';
import { SkillSide, playSkillFeedback } from '../common/skill';
import { gamePost, withTurnstile } from '../common/api';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import Arena from './Arena';
import './survivor.css';

export default function Survivor() {
  const { t } = useTranslation();
  const { info, loading, unavailable, reload, patch } = useGameInfo('survivor');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const record = useRef(null);
  const pendingReplay = usePendingReplay('survivor', {
    snapshot: () => (record.current?.ticks ? record.current : null),
    onSettled: () => reload(true),
  });

  const startSession = () =>
    gamePost(
      withTurnstile('/api/game/survivor/start', turnstile.take()),
      {},
      t,
    );
  const onSettled = (data, won) => {
    const { balance, progress, best_score } = data;
    patch({ balance, progress, best_score });
    playSkillFeedback(data, won);
  };
  const rules = (
    <SideBox label={t('games.survivor.guide')}>
      <RuleList
        items={[
          t('games.survivor.how'),
          t('games.survivor.weapons'),
          t('games.survivor.enemies'),
          t('games.survivor.scoring'),
        ]}
      />
    </SideBox>
  );

  return (
    <GameLayout
      title={t('games.survivor.name')}
      className='survivor-page'
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.survivor.score')}
            extra={rules}
          />
        )
      }
    >
      <PendingReplay replay={pendingReplay} />
      <Arena
        ready={turnstile.ready && !pendingReplay.pending.length}
        symbol={info?.symbol}
        record={record}
        pendingReplay={pendingReplay}
        startSession={startSession}
        onSettled={onSettled}
      />
      <PlayTurnstile turnstile={turnstile} />
    </GameLayout>
  );
}
