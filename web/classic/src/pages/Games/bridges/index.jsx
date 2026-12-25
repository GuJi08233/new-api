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
import { getGameLevelNames } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import { GameClock, playSkillFeedback, SkillSide } from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import BridgesRound from './Round';
import './bridges.css';

export default function Bridges() {
  const { t } = useTranslation();
  const levels = getGameLevelNames(t).bridges;
  const { loading, unavailable, info, patch } = useGameInfo('bridges');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const pending = usePendingReplay('bridges', { onSettled: patch });

  return (
    <GameLayout
      className='hashi-page'
      title={t('games.bridges.name')}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('难度')}
            levelNames={levels}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList
                  items={[
                    t('games.bridges.rules'),
                    t('games.bridges.controls'),
                    t('games.bridges.colors'),
                    t('games.bridges.keys'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <BridgesRound
        levels={levels}
        symbol={info?.symbol}
        pending={pending}
        ready={turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        GameClock={GameClock}
        requestStart={(body) =>
          gamePost(
            withTurnstile('/api/game/bridges/start', turnstile.take()),
            body,
            t,
          )
        }
        onSettled={(result) => {
          patch(result);
          playSkillFeedback(result, true);
        }}
      />
    </GameLayout>
  );
}
