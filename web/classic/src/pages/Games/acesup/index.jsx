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

import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { UserContext } from '../../../context/User';
import { API } from '../../../helpers';
import GameLayout from '../common/GameLayout';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox } from '../common/SideBox';
import { gameGet, gamePost, withTurnstile } from '../common/api';
import { SkillSide, playSkillFeedback } from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { useAcesUpSessions } from './useAcesUpSessions';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import AcesUpGame from './AcesUpGame';
import './acesup.css';

export default function AcesUp() {
  const [userState] = useContext(UserContext);
  // Discard the board, in-flight callbacks and pending queue on account change.
  const id = userState?.user?.id;
  return id ? <AcesUpPage key={id} userId={id} /> : null;
}

function AcesUpPage({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } = useGameInfo('acesup');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = getGameMetaMap(t).acesup;
  const symbol = info?.symbol || '';

  function onSettled(data) {
    const { balance, progress, best_score, rule } = data;
    patch({ balance, progress, best_score, rule });
    playSkillFeedback(data, true);
    reload(true);
  }

  const { draft, saveDraft, clearDraft, storageWarning, generation, replay } =
    useAcesUpSessions(
      userId,
      (payload) =>
        API.post('/api/game/acesup/finish', payload, {
          skipErrorHandler: true,
        }),
      onSettled,
    );
  const available = !!info?.enabled && !replay.busy && !replay.pending.length;
  return (
    <GameLayout
      title={meta.name}
      className='acesup-page'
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
            levelNames={getGameLevelNames(t).acesup}
            extra={
              <SideBox label={t('games.acesup.rules')}>
                <RuleList
                  items={[
                    t('games.acesup.how'),
                    t('games.acesup.stockRule'),
                    t('games.acesup.moveRule'),
                    t('games.acesup.goal'),
                    t('games.acesup.scoring'),
                    t('games.acesup.tools'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <div className='acesup-recovery'>
        <PendingReplay replay={replay} />
      </div>
      {storageWarning && <p role='alert'>{t('games.acesup.storage')}</p>}
      <AcesUpGame
        key={generation}
        symbol={symbol}
        ready={available && turnstile.ready}
        draft={draft}
        canResume={available}
        resumeRound={() => gameGet('/api/game/acesup/state', t)}
        saveDraft={saveDraft}
        clearDraft={clearDraft}
        verification={<PlayTurnstile turnstile={turnstile} />}
        startRound={(difficulty) =>
          gamePost(
            withTurnstile('/api/game/acesup/start', turnstile.take()),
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
