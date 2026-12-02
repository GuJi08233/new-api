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
import { Button } from '@douyinfe/semi-ui';
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../../constants';
import { useOutcomeFeedback } from '../effects';
import { StageMessage } from '../SideBox';
import { skillResultMessage } from '../skill';
import { PlayTurnstile } from '../usePlayTurnstile';
import { Players } from './PvpRoomStage';
import { buildAiPlayerNames } from './pvpHelpers';

// 人机对战的一局：玩家坐座位 0，其余座位都是 AI。
export const AiView = ({
  ai,
  result,
  symbol,
  seatLabels,
  statusText,
  resultNote,
  renderBoard,
  busy,
  error,
  turnstile,
  hint,
  onHint,
  onMove,
  onResign,
  onUndo,
  onDraw,
  onRestart,
  onBack,
}) => {
  const { t } = useTranslation();
  const levelNames = getGameLevelNames(t).ai;
  const state = ai.state;
  const myTurn = !ai.over && ai.to_move === 0;
  useOutcomeFeedback(ai.session_id, ai.over ? ai.result || 'draw' : null);
  const seats = ai.seats || 2;
  const names = buildAiPlayerNames(t, seats, levelNames, ai.level);
  let message =
    statusText?.({ room: null, state, seat: 0, myTurn }) ||
    (myTurn ? t('轮到你了') : t('AI 思考中…'));
  let kind = '';
  let note = '';
  if (ai.over) {
    const reason = resultNote?.({ state, seat: 0 });
    if (ai.result === 'win') {
      const reward = skillResultMessage(result, t, symbol, { byLevel: true });
      kind = result?.reward > 0 ? 'win' : '';
      message = t('你赢了！');
      note = [reason, reward.text, reward.note].filter(Boolean).join(' · ');
    } else if (ai.result === 'loss') {
      kind = 'loss';
      message = t('AI 获胜，再接再厉');
      note = reason || '';
    } else {
      message = t('和棋');
      note = reason || '';
    }
  }
  return (
    <div className='games-stage pvp-stage'>
      <Players
        names={names}
        labels={seatLabels(state)}
        toMove={ai.over ? null : ai.to_move}
        seat={0}
      />
      {renderBoard({
        state,
        seat: 0,
        sessionId: ai.session_id,
        actions: ai.actions,
        actionVersion: ai.version,
        names,
        canMove: myTurn && !busy,
        busy,
        over: ai.over,
        // 提示只在人机对战里有：押注房间里是真人对手，不向任何一方透露引擎的判断。hint 是最近一次分析，局面一变由
        // 页面自己判作废。
        hint,
        hintStatus: ai.hint,
        onHint,
        onMove,
        onUndo,
        onDraw,
      })}
      <StageMessage kind={kind} note={note}>
        {message}
      </StageMessage>
      {error && <StageMessage kind='error'>{error}</StageMessage>}
      <div className='pvp-actions'>
        {!ai.over ? (
          <>
            <Button
              icon={<Flag size={14} />}
              disabled={busy}
              onClick={onResign}
            >
              {t('认输')}
            </Button>
            {/* 操作失败时(例如这一局已经过期)也能回到大厅重新开始，不会卡在这一局上。 */}
            {error && (
              <Button disabled={busy} onClick={onBack}>
                {t('返回大厅')}
              </Button>
            )}
          </>
        ) : (
          <>
            <button
              type='button'
              className='games-play-button'
              disabled={busy || !turnstile.ready}
              onClick={onRestart}
            >
              {t('再来一局')}
            </button>
            <Button disabled={busy} onClick={onBack}>
              {t('返回大厅')}
            </Button>
          </>
        )}
      </div>
      {ai.over && <PlayTurnstile turnstile={turnstile} />}
    </div>
  );
};

export default AiView;
