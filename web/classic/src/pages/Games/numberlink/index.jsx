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
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Keyboard,
  Lightbulb,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { readGameStorage } from '../common/gameStorage';
import { NumberlinkIcon } from '../common/GameIcons';
import {
  recordGameResult,
  recordGameVisit,
  setGameCalendar,
} from '../common/gameAchievements';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameSound, playSound } from '../common/sound';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import NumberlinkGame from './NumberlinkGame';
import {
  validSession,
  SIZES,
  parseDraft,
  validReplay,
  replayLevel,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './numberlink.css';

// The HTTP interceptor obtains the account from storage on every request.
// A login in another tab can precede the corresponding context update.
function storedUserId() {
  const id = readGameStorage('user').value?.id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function subscribeAccount(notify) {
  const changed = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export default function NumberlinkPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = state?.user?.id;
  const owner = useSyncExternalStore(
    subscribeAccount,
    storedUserId,
    () => null,
  );
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} />;
}

function Session({ userId }) {
  const { t } = useTranslation();
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  const mounted = useMounted();
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/numberlink', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (!data?.rule || !data.progress) {
          setUnavailable(error || t('games.numberlink.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setUnavailable(t('games.numberlink.invalid'));
      });
    return () => request.abort();
  }, [t, mounted, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(
    userId,
    'numberlink',
    parseDraft,
    validReplay,
    {
      getUserId: storedUserId,
    },
  );
  const names = getGameLevelNames(t).numberlink;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('numberlink', userId);
  }, [available, userId]);
  return (
    <div className='nl-page'>
      <header className='nl-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.numberlink.center')}
        </Link>
        <div className='nl-brand'>
          <NumberlinkIcon size={28} />
          {t('games.numberlink.name')}
        </div>
        {available && (
          <span title={t('games.numberlink.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.numberlink.soundOff')
              : t('games.numberlink.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.numberlink.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='nl-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='nl-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.numberlink.how')}
              </h2>
              <p>{t('games.numberlink.pairs')}</p>
              <p>{t('games.numberlink.orthogonal')}</p>
              <p>{t('games.numberlink.cover')}</p>
              <div className='nl-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.numberlink.strategy')}
                </h3>
                <p>{t('games.numberlink.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.numberlink.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.numberlink.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.numberlink.score'),
                  names,
                )}
              </p>
              <div className='nl-best'>
                {t('games.numberlink.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.numberlink.controls')}
              </h2>
              <p>{t('games.numberlink.gestures')}</p>
              <p>{t('games.numberlink.edit')}</p>
              <p>{t('games.numberlink.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, draft, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.numberlink.changed') : '',
  );
  const inFlight = useRef(false);
  const stateRequest = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  // Action-triggered reads can outlive the menu. Abort them before the
  // shared API handler can act on a late 401 for the previous account.
  useLayoutEffect(() => () => stateRequest.current?.abort(), []);
  const readCurrentSession = () => {
    stateRequest.current = new AbortController();
    return gameGet('/api/game/numberlink/state', t, {
      signal: stateRequest.current.signal,
      disableDuplicate: true,
    });
  };

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/numberlink/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.numberlink.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.numberlink.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.numberlink.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.numberlink.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await readCurrentSession();
      if (!mounted.current || current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.numberlink.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || !draft.unchanged() || (level === undefined && !id))
        return {
          error: id
            ? t('games.numberlink.changed')
            : t('games.numberlink.expired'),
        };
      if (draft.refresh()) return { error: t('games.numberlink.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await gamePost(
        withTurnstile('/api/game/numberlink/start', turnstile.take()),
        { level },
        t,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.numberlink.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.numberlink.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (
    payload,
    { retry = false, recovering = false } = {},
  ) => {
    if (inFlight.current || !draft.unchanged())
      return { error: t('games.numberlink.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.numberlink.changed') };
      const response = await gamePost(
        '/api/game/numberlink/finish',
        payload,
        t,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.numberlink.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current)
          return { error: t('games.numberlink.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await readCurrentSession();
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.numberlink.changed') };
        const session = current.data?.session;
        if (
          session === null ||
          (validSession(session) && session.session_id !== id)
        ) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.numberlink.expired'));
          return { expired: true };
        }
        return response;
      }
      if (
        data?.session_id !== id ||
        data.score !== replayLevel(payload) ||
        !Number.isFinite(data.balance) ||
        !Number.isFinite(data.reward) ||
        data.reward < 0 ||
        !Number.isInteger(data.best_score) ||
        data.best_score < data.score ||
        data.best_score > SIZES.length ||
        !Number.isFinite(data.progress?.earned_today) ||
        !Number.isInteger(data.rule?.daily_rewards) ||
        !Number.isFinite(data.progress?.seconds_today) ||
        !Number.isSafeInteger(data.free_daily_limit) ||
        (data.rule.tiers != null &&
          (!Array.isArray(data.rule.tiers) ||
            !data.rule.tiers.every(
              (tier) =>
                Number.isInteger(tier?.score) && Number.isFinite(tier.coins),
            )))
      ) {
        const error = response.error || t('games.numberlink.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !mounted.current)
        return { error: t('games.numberlink.changed') };
      setResumeId((old) => (old === id ? null : old));
      patch({
        balance: data.balance,
        best_score: data.best_score,
        progress: data.progress,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
      });
      recordGameResult({ session_id: id, won: true }, userId);
      playSound('win');
      if (recovering) setNotice(t('games.numberlink.recovered'));
      return response;
    } catch {
      const error = t('games.numberlink.retry');
      if (mounted.current && recovering) setNotice(error);
      return { network: true, error };
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.numberlink.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='nl-pending'>
          <p>{t('games.numberlink.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.numberlink.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <NumberlinkGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={draft.leave}
        onEdit={(mark) => playSound(mark ? 'tick' : 'drop')}
        symbol={symbol}
      />
    </main>
  );
}
