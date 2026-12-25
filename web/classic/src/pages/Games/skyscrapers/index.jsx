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

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { SkyscrapersIcon } from '../common/GameIcons';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import {
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { useGameSound, playSound } from '../common/sound';
import { validPuzzle } from './engine';
import { canSaveDraft, draftSession } from './draft';
import SkyscrapersGame from './SkyscrapersGame';
import './skyscrapers.css';

export default function SkyscrapersPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('skyscrapers');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const key = `skyscrapers:v1:${userId}`;
  const [sound, toggleSound] = useGameSound();
  const mountedRef = useRef(true);
  const checkpoint = useRef(null);
  const [initial] = useState(() => readGameStorage(key));
  const [draftId, setDraftId] = useState(() => draftSession(initial.value));
  const [storageWarning, setStorageWarning] = useState(!initial.ok);
  const names = getGameLevelNames(t).skyscrapers;
  const available = !!info && !unavailable;

  useEffect(() => {
    mountedRef.current = true;
    const changed = (event) => {
      if (event.key !== key && event.key !== null) return;
      const saved = readGameStorage(key);
      setDraftId(draftSession(saved.value));
      if (!saved.ok) setStorageWarning(true);
    };
    window.addEventListener('storage', changed);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('storage', changed);
    };
  }, [key]);

  useEffect(() => {
    if (available) recordGameVisit('skyscrapers', userId);
  }, [available, userId]);

  // Serialize the read/compare/write across tabs when Web Locks are available.
  // The snapshot check also works on origins without Web Locks.
  const changeDraft = useCallback(
    (change) => {
      if (navigator.locks?.request) {
        navigator.locks
          .request(key, change)
          .catch(() => setStorageWarning(true));
      } else change();
    },
    [key],
  );

  const saveDraft = useCallback(
    (sessionId, value) => {
      const round = checkpoint.current;
      if (round?.id !== sessionId) return;
      changeDraft(() => {
        if (checkpoint.current !== round) return;
        const current = readGameStorage(key).value;
        if (!canSaveDraft(sessionId, round.snapshot, current)) {
          checkpoint.current = null;
          setStorageWarning(true);
          setDraftId(draftSession(current));
          return;
        }
        const next = { session_id: sessionId, ...value };
        if (JSON.stringify(next) === JSON.stringify(current)) return;
        if (!writeGameStorage(key, next).ok) {
          setStorageWarning(true);
          return;
        }
        round.snapshot = next;
        setDraftId(sessionId);
        setStorageWarning(false);
      });
    },
    [changeDraft, key],
  );

  const clearDraft = (sessionId) => {
    if (checkpoint.current?.id === sessionId) checkpoint.current = null;
    changeDraft(() => {
      const current = readGameStorage(key);
      if (
        draftSession(current.value) === sessionId &&
        !removeGameStorage(key).ok
      )
        setStorageWarning(true);
      setDraftId(draftSession(readGameStorage(key).value));
    });
  };
  const settled = (data) => {
    if (!mountedRef.current) return;
    clearDraft(data.session_id);
    patch({
      balance: data.balance,
      best_score: data.best_score,
      progress: data.progress,
      rule: data.rule,
      free_daily_limit: data.free_daily_limit,
    });
    recordGameResult({ session_id: data.session_id, won: true }, userId);
    playSound('win');
  };
  const replay = usePendingReplay('skyscrapers', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (level) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.skyscrapers.pending') };
    }
    if (level === undefined) {
      const response = await gameGet('/api/game/skyscrapers/state', t);
      if (!mountedRef.current) return { error: t('games.skyscrapers.expired') };
      const session = response.data?.session;
      if (response.error) return response;
      if (
        session === null ||
        (validPuzzle(session) &&
          draftSession(session) &&
          session.session_id !== draftId)
      ) {
        clearDraft(draftId);
        return { error: t('games.skyscrapers.expired') };
      }
      const latest = readGameStorage(key);
      if (!latest.ok) setStorageWarning(true);
      if (
        !validPuzzle(session) ||
        draftSession(session) !== draftId ||
        draftSession(latest.value) !== draftId
      )
        return { error: t('games.skyscrapers.invalid') };
      checkpoint.current = { id: draftId, snapshot: latest.value };
      replay.beginSession(draftId);
      return { data: session, draft: latest.value };
    }
    const response = await gamePost(
      withTurnstile('/api/game/skyscrapers/start', turnstile.take()),
      { level },
      t,
    );
    if (!mountedRef.current) return response;
    const id = draftSession(response.data);
    if (id && validPuzzle(response.data) && response.data.level === level) {
      checkpoint.current = { id, snapshot: null };
      replay.beginSession(id);
    }
    return response;
  };
  const finish = async (payload) => {
    const response = await replay.send(payload);
    if (!mountedRef.current) return response;
    if (response.data) settled(response.data);
    else if (!response.network && !response.limited)
      replay.beginSession(payload.session_id);
    return response;
  };

  return (
    <div className='sky-page'>
      <header className='sky-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.skyscrapers.center')}
        </Link>
        <div className='sky-brand'>
          <SkyscrapersIcon size={30} />
          {t('games.skyscrapers.name')}
        </div>
        {available && (
          <span title={t('games.skyscrapers.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.skyscrapers.soundOff')
              : t('games.skyscrapers.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.skyscrapers.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='sky-content'>
          <main>
            {(storageWarning || replay.storageWarning) && (
              <p role='alert'>{t('games.skyscrapers.storage')}</p>
            )}
            {replay.pending.length > 0 && (
              <div className='sky-pending'>
                <p>{t('games.skyscrapers.pending')}</p>
                {replay.pending.map((record) => (
                  <button
                    type='button'
                    key={record.sessionId}
                    disabled={replay.busy}
                    onClick={() => replay.retry(record)}
                  >
                    {t('games.skyscrapers.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {replay.message && <p role='status'>{replay.message}</p>}
            <SkyscrapersGame
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={!blocked && draftId ? openRound : null}
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={() => {
                setDraftId(draftSession(readGameStorage(key).value));
                replay.release();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='sky-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.skyscrapers.how')}
              </h2>
              <p>{t('games.skyscrapers.hints')}</p>
              <p>{t('games.skyscrapers.givens')}</p>
              <p>{t('games.skyscrapers.pencilHint')}</p>
              <h3>{t('games.skyscrapers.strategy')}</h3>
              <div
                className='sky-example'
                role='group'
                aria-label={t('games.skyscrapers.example')}
              >
                <strong>2 →</strong>
                <span
                  title={t('games.skyscrapers.larger', {
                    cell: t('games.skyscrapers.cell', { row: 1, col: 2 }),
                  })}
                >
                  3
                </span>
                <span
                  title={t('games.skyscrapers.smaller', {
                    cell: t('games.skyscrapers.cell', { row: 1, col: 1 }),
                  })}
                >
                  1
                </span>
                <span>4</span>
                <span>2</span>
                <strong>← 2</strong>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.skyscrapers.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.skyscrapers.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.skyscrapers.score'),
                  names,
                )}
              </p>
              <p>
                {t('games.skyscrapers.best')} ·{' '}
                <b>{names[info.best_score - 1] || '—'}</b>
              </p>
            </section>
            <section>
              <h2>{t('games.skyscrapers.controls')}</h2>
              <p>{t('games.skyscrapers.keyboard')}</p>
              <p>{t('games.skyscrapers.shortcuts')}</p>
              <p>{t('games.skyscrapers.clearKey')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
