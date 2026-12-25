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
import GameLayout from '../common/GameLayout';
import { gameGet, gamePost, withTurnstile } from '../common/api';
import {
  readGameStorage,
  writeGameStorage,
  removeGameStorage,
} from '../common/gameStorage';
import { GameClock, playSkillFeedback, SkillSide } from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import KenKenGame from './Game';
import './kenken.css';

const services = {
  GameLayout,
  GameClock,
  SkillSide,
  PlayTurnstile,
  gameGet,
  gamePost,
  withTurnstile,
  playSkillFeedback,
  storage: {
    read: readGameStorage,
    write: writeGameStorage,
    remove: removeGameStorage,
  },
};

export default function KenKen() {
  const game = useGameInfo('kenken');
  const turnstile = usePlayTurnstile(game.info?.play_turnstile);
  return <KenKenGame game={game} turnstile={turnstile} services={services} />;
}
