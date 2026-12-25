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
import React, { useMemo, useRef, useState } from 'react';
import { Eye, Lightbulb, Shuffle, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import {
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
} from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import {
  applyAction,
  canShuffle,
  canUndo,
  createGame,
  freeTileIds,
  hint,
  MAX_ACTIONS,
  MAX_SHUFFLES,
  isOver,
  isWon,
  remaining,
  getLevels,
} from './engine';
import { MahjongFace, previewTiles, tileName } from './art';
import './mahjong.css';

function Board({
  game,
  selected,
  setSelected,
  showFree,
  suggested,
  onAction,
  busy,
  t,
}) {
  const free = useMemo(() => new Set(freeTileIds(game)), [game]);
  // Include removed slots so the board never shifts as the edges clear.
  const columns = Math.max(...game.tiles.map((tile) => Math.abs(tile.x))) + 2;
  const rows = Math.max(...game.tiles.map((tile) => Math.abs(tile.y))) + 2;
  return (
    <div
      className='mahjong-board'
      aria-label={t('games.mahjong.board')}
      style={{ aspectRatio: columns / (rows * 1.32) }}
    >
      {game.tiles.map((tile) => {
        const available = free.has(tile.id);
        const covered = !tile.removed && !available;
        const picked = selected === tile.id;
        const hinted =
          suggested &&
          (suggested.first === tile.id || suggested.second === tile.id);
        return (
          <button
            type='button'
            key={tile.id}
            className={`mahjong-tile${covered ? ' is-covered' : ''}${available && showFree ? ' is-free' : ''}${picked ? ' is-selected' : ''}${tile.removed ? ' is-removed' : ''}`}
            style={{
              width: `${100 / columns}%`,
              left: `${50 + ((tile.x / 2 + tile.layer * 0.06) / columns) * 100}%`,
              top: `${50 + ((tile.y / 2 - tile.layer * 0.06) / rows) * 100}%`,
              zIndex: tile.layer * 100 + tile.id,
            }}
            disabled={busy || tile.removed || covered}
            aria-label={`${tileName(tile.kind)} ${tile.id}`}
            aria-pressed={picked}
            aria-hidden={tile.removed || undefined}
            data-hint={hinted || undefined}
            onClick={() => {
              if (selected === tile.id) {
                setSelected(null);
              } else if (selected) {
                onAction({ type: 'match', first: selected, second: tile.id });
              } else {
                setSelected(tile.id);
              }
            }}
          >
            <MahjongFace kind={tile.kind} />
          </button>
        );
      })}
    </div>
  );
}

function Table({
  game,
  selected,
  setSelected,
  showFree,
  setShowFree,
  onAction,
  showHint,
  setShowHint,
  onQuit,
  busy,
  t,
}) {
  const pair = useMemo(() => hint(game), [game]);
  return (
    <div className='mahjong-table'>
      <div className='mahjong-stats' aria-live='polite'>
        <span>
          {t('games.mahjong.remaining')} <strong>{remaining(game)}</strong>
        </span>
        <span>
          {t('games.mahjong.points')} <strong>{game.score}</strong>
        </span>
        <span>
          {t('games.mahjong.combo')} <strong>×{game.combo}</strong>
        </span>
      </div>
      <Board
        game={game}
        selected={selected}
        setSelected={(id) => {
          setShowHint(false);
          setSelected(id);
        }}
        suggested={showHint && pair}
        showFree={showFree}
        onAction={onAction}
        busy={busy}
        t={t}
      />
      <div className='mahjong-actions'>
        <button
          type='button'
          onClick={() => onAction({ type: 'undo' })}
          disabled={busy || !canUndo(game)}
        >
          <Undo2 size={17} />
          {t('games.mahjong.undo')}
        </button>
        <button
          type='button'
          onClick={() => onAction({ type: 'shuffle' })}
          disabled={busy || !canShuffle(game)}
        >
          <Shuffle size={17} />
          {t('games.mahjong.shuffle')} (
          {Math.max(0, MAX_SHUFFLES - game.shuffles)})
        </button>
        <button
          type='button'
          onClick={() => {
            setSelected(pair.first);
            setShowHint(true);
          }}
          disabled={busy || !pair}
        >
          <Lightbulb size={17} />
          {t('games.mahjong.hint')}
        </button>
        <button type='button' onClick={() => setShowFree((value) => !value)}>
          <Eye size={17} />
          {showFree ? t('games.mahjong.hideFree') : t('games.mahjong.showFree')}
        </button>
        <button type='button' onClick={onQuit} disabled={busy}>
          {t('games.mahjong.quit')}
        </button>
      </div>
      <div className='mahjong-hint' role='status'>
        {!busy && (pair ? t('games.mahjong.tip') : t('games.mahjong.deadlock'))}
      </div>
    </div>
  );
}

export default function Mahjong() {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } = useGameInfo('mahjong');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = useMemo(() => getGameMetaMap(t).mahjong, [t]);
  const levelNames = useMemo(() => getGameLevelNames(t).mahjong, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [phase, setPhase] = useState('idle');
  const [game, setGame] = useState(null);
  const [selected, setSelected] = useState(null);
  const [showFree, setShowFree] = useState(true);
  const [showHint, setShowHint] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const session = useRef(null);
  const sending = useRef(false);

  async function start() {
    if (sending.current || !turnstile.ready) return;
    sending.current = true;
    setPhase('starting');
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/mahjong/start', turnstile.take()),
      { difficulty },
      t,
    );
    sending.current = false;
    if (response.error) {
      setError(response.error);
      setPhase('idle');
      return;
    }
    session.current = response.data.session_id;
    setGame(createGame(response.data));
    setSelected(null);
    setShowHint(false);
    setResult(null);
    setPhase('playing');
  }

  async function finish(finalGame) {
    if (sending.current || !session.current) return;
    sending.current = true;
    setError('');
    setPhase('submitting');
    const response = await gamePost(
      '/api/game/mahjong/finish',
      { session_id: session.current, actions: finalGame.actions },
      t,
    );
    sending.current = false;
    if (response.network || response.limited) {
      setError(response.error || t('games.mahjong.retry'));
      setPhase('error');
      return;
    }
    if (response.error || !response.data) {
      setError(response.error || t('games.mahjong.retry'));
      setPhase('idle');
      return;
    }
    patch({
      balance: response.data.balance,
      progress: response.data.progress,
      best_score: response.data.best_score,
      rule: response.data.rule,
    });
    setResult(response.data);
    setPhase('result');
    playSkillFeedback(response.data, response.data.detail?.won);
    reload(true);
  }

  function act(action) {
    if (phase !== 'playing' || sending.current) return;
    const next = applyAction(game, action);
    setShowHint(false);
    if (next === game) {
      if (action.type === 'match') setSelected(action.second);
      return;
    }
    setGame(next);
    setSelected(null);
    // A deadlock is recoverable with undo or shuffle. Only submit it when
    // the player ends the round, or when the action budget has run out.
    if (isWon(next) || next.actionCount >= MAX_ACTIONS) finish(next);
  }

  const symbol = info?.symbol || '';
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      levelNames={levelNames}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('games.mahjong.how'),
              t('games.mahjong.freeRule'),
              t('games.mahjong.shuffleRule'),
              t('games.mahjong.undoRule'),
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
      className='mahjong-page'
    >
      <div className='games-stage mahjong-scene'>
        {phase === 'playing' || phase === 'submitting' ? (
          <Table
            game={game}
            selected={selected}
            setSelected={setSelected}
            showFree={showFree}
            setShowFree={setShowFree}
            onAction={act}
            showHint={showHint}
            setShowHint={setShowHint}
            onQuit={() => {
              if (isOver(game)) return finish(game);
              setGame(null);
              setPhase('idle');
            }}
            busy={phase === 'submitting'}
            t={t}
          />
        ) : (
          <div className='mahjong-welcome'>
            <div className='mahjong-preview' aria-hidden='true'>
              {previewTiles.map((kind, index) => (
                <div
                  key={kind}
                  className='mahjong-preview-tile'
                  style={{ '--tilt': `${(index - 2.5) * 4}deg` }}
                >
                  <MahjongFace kind={kind} />
                </div>
              ))}
            </div>
            <h2>
              {result
                ? result.detail?.won
                  ? t('games.mahjong.won')
                  : t('games.mahjong.lost')
                : meta.name}
            </h2>
            <p>
              {result
                ? `${levelNames[(result.detail?.difficulty || difficulty) - 1]} · ${t('games.mahjong.points')} ${result.detail?.points || 0}`
                : t('games.mahjong.how')}
            </p>
            {error && <StageMessage kind='error'>{error}</StageMessage>}
            {message && !error && (
              <StageMessage kind={message.kind} note={message.note}>
                {message.text}
              </StageMessage>
            )}
            {phase !== 'error' && (
              <div
                className='mahjong-levels'
                role='group'
                aria-label={meta.scoreName}
              >
                {getLevels().map((level, index) => (
                  <button
                    type='button'
                    key={level.key}
                    aria-pressed={difficulty === index + 1}
                    disabled={phase === 'starting'}
                    onClick={() => setDifficulty(index + 1)}
                  >
                    <strong>{levelNames[index]}</strong>
                    <span>
                      {t('games.mahjong.layout', { tiles: level.tiles })}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <button
              type='button'
              className='games-play-button is-free'
              disabled={
                phase === 'starting' || (phase !== 'error' && !turnstile.ready)
              }
              onClick={phase === 'error' ? () => finish(game) : start}
            >
              {phase === 'error'
                ? t('重新提交')
                : phase === 'starting'
                  ? t('正在开局…')
                  : result
                    ? t('再来一局')
                    : t('开始游戏')}
            </button>
            {phase !== 'error' && <PlayTurnstile turnstile={turnstile} />}
          </div>
        )}
      </div>
    </GameLayout>
  );
}
