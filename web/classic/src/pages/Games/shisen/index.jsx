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

import React from 'react';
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
import ShisenGame from './ShisenGame';
import './shisen.css';

export default function Shisen() {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } = useGameInfo('shisen');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = getGameMetaMap(t).shisen;
  const symbol = info?.symbol || '';

  function onSettled(data) {
    const { balance, progress, best_score, rule } = data;
    patch({ balance, progress, best_score, rule });
    playSkillFeedback(data, true);
    reload(true);
  }

  // Only a cleared board is a valid replay. send persists the complete
  // sequence before the request, including when the page closes in flight.
  const replay = usePendingReplay('shisen', { onSettled });

  return (
    <GameLayout
      title={meta.name}
      className='shisen-page'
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
            levelNames={getGameLevelNames(t).shisen}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList
                  items={[
                    t('games.shisen.how'),
                    t('games.shisen.border'),
                    t('games.shisen.tools'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <PendingReplay replay={replay} />
      <ShisenGame
        symbol={symbol}
        ready={turnstile.ready && !replay.busy && !replay.pending.length}
        verification={<PlayTurnstile turnstile={turnstile} />}
        startRound={(difficulty) =>
          gamePost(
            withTurnstile('/api/game/shisen/start', turnstile.take()),
            { difficulty },
            t,
          )
        }
        replay={replay}
        onSettled={onSettled}
      />
    </GameLayout>
  );
}
