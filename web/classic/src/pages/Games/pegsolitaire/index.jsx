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

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import { SkillSide, playSkillFeedback } from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import PegSolitaireGame from './PegSolitaireGame';
import './pegsolitaire.css';

export default function PegSolitaire() {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } =
    useGameInfo('pegsolitaire');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = getGameMetaMap(t).pegsolitaire;
  const [result, setResult] = useState(null);
  const symbol = info?.symbol || '';

  function onSettled(data) {
    const { balance, progress, best_score, rule } = data;
    setResult(data);
    patch({ balance, progress, best_score, rule });
    playSkillFeedback(data, true);
    reload(true);
  }

  // Only a cleared board is a valid replay. send persists the complete
  // sequence before the request, including when the page closes in flight.
  const replay = usePendingReplay('pegsolitaire', { onSettled });

  return (
    <GameLayout
      title={meta.name}
      className='pegsolitaire-page'
      balance={info?.balance}
      symbol={symbol}
      loading={loading}
      unavailable={unavailable}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={symbol}
            scoreName={meta.scoreName}
            levelNames={getGameLevelNames(t).pegsolitaire}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList
                  items={[
                    t('games.pegsolitaire.how'),
                    t('games.pegsolitaire.master'),
                    t('games.pegsolitaire.keyboard'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <PendingReplay replay={replay} />
      <PegSolitaireGame
        symbol={symbol}
        ready={turnstile.ready && !replay.busy && !replay.pending.length}
        verification={<PlayTurnstile turnstile={turnstile} />}
        startRound={(difficulty) => {
          setResult(null);
          return gamePost(
            withTurnstile('/api/game/pegsolitaire/start', turnstile.take()),
            { difficulty },
            t,
          );
        }}
        replay={replay}
        result={result}
        onSettled={onSettled}
      />
    </GameLayout>
  );
}
