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
import { SkillSide } from '../common/skill';
import { gamePost, withTurnstile } from '../common/api';
import { recordGameResult, resultEventId } from '../common/gameAchievements';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { CLEAR_BONUS, LEVELS, MAX_SHOTS } from './engine';
import PegballStage from './PegballStage';
import './pegball.css';

export default function Pegball() {
  const { t } = useTranslation();
  const { info, loading, unavailable, reload, patch } = useGameInfo('pegball');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const record = useRef(null);
  const pending = usePendingReplay('pegball', {
    snapshot: () => record.current,
    onSettled: () => reload(true),
  });

  const startSession = () =>
    gamePost(withTurnstile('/api/game/pegball/start', turnstile.take()), {}, t);

  const onSettled = (result) => {
    const { balance, progress, best_score, score, reward, detail } = result;
    patch({ balance, progress, best_score });
    const won =
      detail?.cleared === LEVELS ||
      score > (info?.best_score || 0) ||
      reward > 0;
    recordGameResult({ eventId: resultEventId(result), won, lost: !won });
    playSound(won ? 'win' : 'lose');
  };

  const rules = (
    <SideBox label={t('操作说明')}>
      <RuleList
        items={[
          t('games.pegball.aim'),
          t('games.pegball.goal', { bonus: CLEAR_BONUS }),
          t('games.pegball.scoring'),
          t('games.pegball.special'),
          t('games.pegball.catch', { limit: MAX_SHOTS }),
        ]}
      />
    </SideBox>
  );

  return (
    <GameLayout
      title={t('games.pegball.name')}
      className='pegball-page'
      staticFeedback
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.pegball.score')}
            extra={rules}
          />
        )
      }
    >
      <PendingReplay replay={pending} />
      <PegballStage
        ready={turnstile.ready}
        startSession={startSession}
        pending={pending}
        record={record}
        onSettled={onSettled}
        symbol={info?.symbol}
      >
        <PlayTurnstile turnstile={turnstile} />
      </PegballStage>
    </GameLayout>
  );
}
