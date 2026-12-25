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
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Keyboard,
  Lightbulb,
  Grid2X2,
  Palette,
  MoveDiagonal2,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API } from '../../../helpers/api';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { QueensIcon } from '../common/GameIcons';
import {
  recordGameResult,
  recordGameVisit,
  setGameCalendar,
} from '../common/gameAchievements';
import {
  createReplayStore,
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameSound, playSound } from '../common/sound';
import { submitPendingReplay } from '../common/usePendingReplayRequest';
import {
  parseDraft,
  sameDraft,
  validReplay,
  validSession,
  SIZES,
} from './engine';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import QueensGame from './QueensGame';
import './queens.css';

export default function QueensPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const key = `queens:v1:${userId}`;
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const names = getGameLevelNames(t).queens;
  const [resumeId, setResumeId] = useState(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState([]);
  const [sending, setSending] = useState(false);
  const [version, setVersion] = useState(0);
  const active = useRef(null);
  const mounted = useRef(false);
  const submitting = useRef(false);
  const store = useRef(null);
  const blocked = pending.length > 0 || sending;

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Re-read on removal by another tab. The common store keeps an in-memory
  // fallback, so an old instance can still list an externally settled replay.
  const refreshPending = useCallback(() => {
    const loaded = store.current.list();
    if (!loaded.ok) setStorageWarning(true);
    const records = loaded.value.filter((record) => {
      if (!validReplay(record.payload)) {
        store.current.remove(record.sessionId);
        setStorageWarning(true);
        return false;
      }
      return record.sessionId !== active.current?.id;
    });
    setPending(records);
    return records.length > 0;
  }, []);

  const changedRound = useCallback(() => {
    active.current = null;
    setVersion((v) => v + 1);
    setMessage(t('games.queens.changed'));
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    store.current = createReplayStore(() => localStorage, userId, 'queens');
    refreshPending();
    const load = async () => {
      const [game, state] = await Promise.all([
        gameGet('/api/game/queens', t, { signal }),
        gameGet('/api/game/queens/state', t, { signal }),
      ]);
      if (signal.aborted || !mounted.current) return;
      if (!game.data) {
        setUnavailable(game.error || t('games.queens.invalid'));
        return;
      }
      setUnavailable('');
      setGameCalendar(game.data);
      setInfo(game.data);
      recordGameVisit('queens', userId);
      const session = state.data?.session;
      setResumeId(validSession(session) ? session.session_id : null);
      if (state.error) setMessage(state.error);
    };
    load();
    const sync = (event) => {
      if (event.key === null || event.key === key) {
        const draft = parseDraft(readGameStorage(key).value);
        const round = active.current;
        if (round && !sameDraft(round.draft, draft)) changedRound();
        setResumeId(draft?.session_id ?? null);
      }
      if (
        event.key === null ||
        event.key?.startsWith(`game-replay:v1:${userId}:queens:`)
      ) {
        if (
          event.newValue &&
          event.key ===
            `game-replay:v1:${userId}:queens:${active.current?.id}` &&
          !submitting.current
        )
          changedRound();
        if (event.newValue === null)
          store.current = createReplayStore(
            () => localStorage,
            userId,
            'queens',
          );
        refreshPending();
      }
    };
    window.addEventListener('storage', sync);
    return () => {
      controller.abort();
      window.removeEventListener('storage', sync);
    };
  }, [key, userId, t, changedRound, refreshPending]);

  const saveDraft = useCallback(
    (id, marks) => {
      const round = active.current;
      if (round?.id !== id) return;
      const saved = parseDraft(readGameStorage(key).value);
      if (!sameDraft(round.draft, saved)) {
        changedRound();
        return;
      }
      const next = { session_id: id, marks };
      if (sameDraft(next, saved)) return;
      if (writeGameStorage(key, next).ok) round.draft = next;
      else setStorageWarning(true);
    },
    [key, changedRound],
  );

  const openRound = async (difficulty) => {
    if (submitting.current || refreshPending())
      return { error: t('games.queens.pending') };
    setMessage('');
    // A local draft is only a set of notes. Confirm the current server ID
    // before resuming or allowing a new start to invalidate another board.
    const current = await gameGet('/api/game/queens/state', t, {
      disableDuplicate: true,
    });
    if (!mounted.current || current.error) return current;
    const session = current.data?.session;
    if (session !== null && !validSession(session))
      return { error: t('games.queens.invalid') };
    const id = session?.session_id ?? null;
    setResumeId(id);
    if (id !== resumeId || (difficulty === undefined && !id))
      return {
        error: id ? t('games.queens.changed') : t('games.queens.expired'),
      };
    if (submitting.current || refreshPending())
      return { error: t('games.queens.pending') };
    const draft = parseDraft(readGameStorage(key).value);
    if (difficulty === undefined) {
      active.current = { id, draft, startedAt: Date.now() };
      return {
        data: session,
        marks: draft?.session_id === id ? draft.marks : null,
      };
    }
    const response = await gamePost(
      withTurnstile('/api/game/queens/start', turnstile.take()),
      { difficulty },
      t,
    );
    if (
      !mounted.current ||
      !validSession(response.data) ||
      response.data.size !== SIZES[difficulty - 1]
    )
      return response;
    if (!sameDraft(draft, parseDraft(readGameStorage(key).value))) {
      changedRound();
      return { error: t('games.queens.changed') };
    }
    active.current = {
      id: response.data.session_id,
      draft,
      startedAt: Date.now(),
    };
    setResumeId(response.data.session_id);
    return response;
  };

  // Live submissions and recovered replays use the same latch and store.
  const finish = async (payload, recovering = false) => {
    const id = payload.session_id;
    if (submitting.current)
      return { limited: true, error: t('games.queens.pending') };
    if (
      !recovering &&
      (active.current?.id !== id ||
        !sameDraft(
          active.current.draft,
          parseDraft(readGameStorage(key).value),
        ))
    ) {
      changedRound();
      return { error: t('games.queens.changed') };
    }
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      if (
        !recovering &&
        !store.current.save(payload, active.current.startedAt).ok
      )
        setStorageWarning(true);
      const response = await submitPendingReplay(
        store.current,
        'queens',
        payload,
        API.post.bind(API),
      );
      if (!mounted.current) return response;
      if (response.storageFailure) setStorageWarning(true);
      const { data } = response;
      if (data?.session_id === id) {
        if (
          parseDraft(readGameStorage(key).value)?.session_id === id &&
          !removeGameStorage(key).ok
        )
          setStorageWarning(true);
        if (active.current?.id === id) active.current = null;
        setResumeId((old) => (old === id ? null : old));
        setInfo((old) => ({
          ...old,
          balance: data.balance,
          best_score: data.best_score,
          progress: data.progress,
          rule: data.rule,
          free_daily_limit: data.free_daily_limit,
        }));
        recordGameResult({ session_id: id, won: true }, userId);
        playSound('win');
        if (recovering) setMessage(t('上次对局已结算，奖励和余额已更新'));
      } else if (recovering)
        setMessage(response.error || t('games.queens.retry'));
      return response;
    } finally {
      submitting.current = false;
      if (mounted.current) {
        refreshPending();
        setSending(false);
      }
    }
  };

  return (
    <div className='queens-page'>
      <header className='queens-bar'>
        <Link to='/games' aria-label={t('games.queens.center')}>
          <ArrowLeft size={16} />
          <b>{t('games.queens.center')}</b>
        </Link>
        <div className='queens-brand'>
          <QueensIcon size={28} />
          {t('games.queens.name')}
        </div>
        {info && (
          <span title={t('games.queens.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.queens.soundOff') : t('games.queens.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {!info && !unavailable && (
        <p role='status'>{t('games.queens.loading')}</p>
      )}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {info && (
        <div className='queens-content'>
          <main>
            {storageWarning && <p role='alert'>{t('games.queens.storage')}</p>}
            {pending.length > 0 && (
              <div className='queens-pending'>
                <p>{t('games.queens.pending')}</p>
                {pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={sending}
                    onClick={() => finish(record.payload, true)}
                  >
                    {t('games.queens.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {message && <p role='status'>{message}</p>}
            <QueensGame
              key={version}
              resumeId={resumeId}
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={!blocked && resumeId ? openRound : null}
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={() => {
                active.current = null;
                refreshPending();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='queens-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.queens.how')}
              </h2>
              <ul className='queens-rules'>
                <li>
                  <Grid2X2 size={18} />
                  {t('games.queens.lines')}
                </li>
                <li>
                  <Palette size={18} />
                  {t('games.queens.colors')}
                </li>
                <li>
                  <MoveDiagonal2 size={18} />
                  {t('games.queens.spacing')}
                </li>
              </ul>
              <div className='queens-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.queens.strategy')}
                </h3>
                <p>{t('games.queens.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.queens.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.queens.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.queens.score'),
                  names,
                )}
              </p>
              <div className='queens-best'>
                {t('games.queens.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.queens.controls')}
              </h2>
              <p>{t('games.queens.keyboard')}</p>
              <p>{t('games.queens.cycle')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
