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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Play, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  formatClock,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skillRules';
import { Board, progressKey, Round } from './Board';
import { generate } from './engine';

const base = '/api/game/kenken';

function Preview({ difficulty }) {
  const { t } = useTranslation();
  const puzzle = useMemo(() => generate(difficulty, 42), [difficulty]);
  const grid = puzzle.solution.map((digit, i) => (i % 3 === 0 ? digit : 0));
  return (
    <div className='kenken-preview'>
      <div className='kenken-heading'>
        <span>{t('games.kenken.preview')}</span>
        <span className='kenken-ops' aria-hidden='true'>
          + − × ÷
        </span>
      </div>
      <Board puzzle={puzzle} grid={grid} selected={0} />
    </div>
  );
}

function openSession(view) {
  return { ...view, since: Date.now() - view.elapsed * 1000 };
}

// Keep the browser shell and network adapters outside the game view. The
// same session flow can run with local adapters in a DOM-free renderer.
export default function KenKenGame({ game, turnstile, services }) {
  const { t } = useTranslation();
  const { loading, unavailable, info, patch, reload } = game;
  const {
    GameLayout,
    GameClock,
    SkillSide,
    PlayTurnstile,
    gameGet,
    gamePost,
    withTurnstile,
    playSkillFeedback,
    storage,
  } = services;
  const meta = getGameMetaMap(t).kenken;
  const levels = getGameLevelNames(t).kenken;
  const symbol = info?.symbol || '';
  const [difficulty, setDifficulty] = useState(1);
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [restore, setRestore] = useState('loading');
  const pending = useRef(false);

  // Do not allow a new start to replace a round before checking for a save.
  useEffect(() => {
    if (!info || restore !== 'loading') return;
    let active = true;
    gameGet(base + '/state', t).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setError(error);
        setRestore('failed');
        return;
      }
      if (data.session) {
        setError('');
        setResult(null);
        setSession(openSession(data.session));
        setDifficulty(data.session.difficulty);
      }
      setRestore('ready');
    });
    return () => {
      active = false;
    };
  }, [restore, info, gameGet, t]);

  const start = async () => {
    if (pending.current || restore !== 'ready' || !turnstile.ready) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const response = await gamePost(
      withTurnstile(base + '/start', turnstile.take()),
      { difficulty },
      t,
    );
    if (response.error) {
      setError(response.error);
      if (response.network) setRestore('loading');
    } else {
      setSession(openSession(response.data));
      setResult(null);
    }
    pending.current = false;
    setBusy(false);
  };

  const submit = async (grid) => {
    if (pending.current || !session) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const body = { session_id: session.session_id };
    if (grid) body.grid = grid;
    const response = await gamePost(
      base + (grid ? '/finish' : '/abandon'),
      body,
      t,
    );
    if (response.error) {
      setError(response.error);
      // A lost reply can be retried with the same ID. On a definite refusal,
      // check for expiry or a newer game started in another tab.
      if (!response.network && !response.limited && !response.auth) {
        const { data } = await gameGet(base + '/state', t);
        if (data && data.session?.session_id !== session.session_id) {
          setSession(data.session ? openSession(data.session) : null);
          if (data.session) setDifficulty(data.session.difficulty);
          reload(true);
        }
      }
    } else {
      const settled = response.data;
      setResult({
        ...settled,
        time: formatClock((Date.now() - session.since) / 1000),
      });
      setSession(null);
      storage.remove(progressKey);
      patch({
        balance: settled.balance,
        progress: settled.progress,
        best_score: settled.best_score,
      });
      if (settled.detail.solved) playSkillFeedback(settled, true);
    }
    pending.current = false;
    setBusy(false);
  };

  const size = session?.size || difficulty + 3;
  const reward =
    result?.detail.solved &&
    skillResultMessage(result, t, symbol, { byLevel: true });
  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      levelNames={levels}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('games.kenken.latin', { size }),
              t('games.kenken.cages'),
              t('games.kenken.order'),
              t('games.kenken.keys'),
              t('games.kenken.pencil'),
            ]}
          />
        </SideBox>
      }
    />
  );
  return (
    <GameLayout
      title={meta.name}
      className='kenken-page'
      loading={loading || (!!info && restore === 'loading')}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
    >
      <div className='games-stage kenken-stage'>
        {error && <StageMessage kind='error'>{error}</StageMessage>}
        {restore === 'failed' && (
          <button
            type='button'
            className='kenken-primary'
            onClick={() => {
              setError('');
              setRestore('loading');
            }}
          >
            {t('重试')}
          </button>
        )}
        {session ? (
          <Round
            key={session.session_id}
            puzzle={session}
            storage={storage}
            busy={busy}
            submit={submit}
            retry={!!error}
          >
            <div className='kenken-heading'>
              <span>
                {size}×{size} · {levels[session.difficulty - 1]}
              </span>
              <span>
                <Clock3 size={16} aria-label={t('用时')} />
                <GameClock since={session.since} />
              </span>
            </div>
          </Round>
        ) : (
          restore === 'ready' && (
            <div className='kenken-setup'>
              {result ? (
                <div className='kenken-result' role='status'>
                  {result.detail.solved && (
                    <Trophy size={36} aria-hidden='true' />
                  )}
                  <h2>
                    {result.detail.solved
                      ? t('解出来了，用时 {{time}}', { time: result.time })
                      : t('已放弃这一局')}
                  </h2>
                  {reward && (
                    <StageMessage kind={reward.kind} note={reward.note}>
                      {reward.text}
                    </StageMessage>
                  )}
                </div>
              ) : (
                <Preview difficulty={difficulty} />
              )}
              <div
                className='kenken-levels'
                role='group'
                aria-label={t('难度')}
              >
                {info.levels.map((level) => (
                  <button
                    key={level.difficulty}
                    type='button'
                    disabled={busy}
                    aria-pressed={difficulty === level.difficulty}
                    onClick={() => setDifficulty(level.difficulty)}
                  >
                    <strong>
                      {level.size}×{level.size}
                    </strong>
                    {levels[level.difficulty - 1]}
                  </button>
                ))}
              </div>
              <p>
                {t('games.kenken.latin', { size })} {t('games.kenken.cages')}
              </p>
              <button
                type='button'
                className='kenken-primary'
                onClick={start}
                disabled={busy || !turnstile.ready}
              >
                <Play size={17} fill='currentColor' />
                {busy ? t('正在开局…') : result ? t('再来一局') : t('开始游戏')}
              </button>
              <PlayTurnstile turnstile={turnstile} />
              <small>
                {skillRuleSummary(info, t, symbol, meta.scoreName, levels)}
              </small>
            </div>
          )
        )}
      </div>
    </GameLayout>
  );
}
