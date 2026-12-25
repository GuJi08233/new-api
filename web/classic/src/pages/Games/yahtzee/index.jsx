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
import GameLayout from '../common/GameLayout';
import { gameGet, gamePost, withTurnstile } from '../common/api';
import { RuleList, SideBox } from '../common/SideBox';
import { playSkillFeedback, SkillSide } from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { usePlayTurnstile, PlayTurnstile } from '../common/usePlayTurnstile';
import YahtzeeGame from './YahtzeeGame';
import './yahtzee.css';

const api = { gameGet, gamePost, withTurnstile };

export default function Yahtzee() {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('yahtzee');
  const turnstile = usePlayTurnstile(info?.play_turnstile);

  const onResult = (result) => {
    const { balance, progress, best_score } = result;
    patch({ balance, progress, best_score });
    playSkillFeedback(
      result,
      !result.detail.gave_up && result.limited_by !== 'speed',
    );
  };

  return (
    <GameLayout
      title={t('games.yahtzee.title')}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('games.yahtzee.score')}
            extra={
              <SideBox label={t('games.yahtzee.how')}>
                <RuleList
                  items={[
                    t('games.yahtzee.turnRule'),
                    t('games.yahtzee.upperRule'),
                    t('games.yahtzee.kindRule'),
                    t('games.yahtzee.straightRule'),
                    t('games.yahtzee.yachtRule'),
                    t('games.yahtzee.jokerRule'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      {info && (
        <YahtzeeGame
          api={api}
          turnstile={turnstile}
          symbol={info.symbol}
          onResult={onResult}
        >
          <PlayTurnstile turnstile={turnstile} />
        </YahtzeeGame>
      )}
    </GameLayout>
  );
}
