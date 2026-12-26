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
  useLayoutEffect,
  useEffect,
  useMemo,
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
import { API } from '../../../helpers/api';
import { createPuzzleAccount, requestPuzzle } from './request';
import { formatCoins, withTurnstile } from '../common/api';
import { TetrominousIcon } from '../common/GameIcons';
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
import TetrominousGame from './TetrominousGame';
import {
  accountId,
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './tetrominous.css';

export default function TetrominousPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = accountId(state?.user);
  const account = useMemo(() => createPuzzleAccount(userId), [userId]);
  const owner = useSyncExternalStore(
    account.subscribe,
    account.snapshot,
    () => null,
  );
  if (userId === null) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} account={account} />;
}

function usePuzzleRequest({ userId, storedUserId }) {
  const { t } = useTranslation();
  const actions = useRef(null);
  useLayoutEffect(() => {
    const scope = new AbortController();
    actions.current = scope;
    return () => scope.abort();
  }, []);
  return useCallback(
    (path, body, signal = actions.current.signal) =>
      requestPuzzle(API, userId, storedUserId, signal, t, path, body),
    [t, userId, storedUserId],
  );
}

function Session({ account }) {
  const { userId, storedUserId } = account;
  const send = usePuzzleRequest(account);
  const { t } = useTranslation();
  const page = useRef(null);
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    send('', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || storedUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.tetrominous.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && storedUserId() === userId)
          setUnavailable(t('games.tetrominous.invalid'));
      });
    return () => request.abort();
  }, [info, send, t, userId, storedUserId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(
    userId,
    'tetrominous',
    parseDraft,
    validReplay,
    {
      getUserId: storedUserId,
    },
  );
  const names = getGameLevelNames(t).tetrominous;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && storedUserId() === userId)
      recordGameVisit('tetrominous', userId);
  }, [available, userId, storedUserId]);
  return (
    <div className='tetrominous-page' ref={page}>
      <header className='tetrominous-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.tetrominous.center')}
        </Link>
        <div className='tetrominous-brand'>
          <TetrominousIcon size={28} />
          {t('games.tetrominous.name')}
        </div>
        {available && (
          <span title={t('games.tetrominous.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.tetrominous.soundOff')
              : t('games.tetrominous.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.tetrominous.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='tetrominous-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            onLeave={() => {
              draft.leave();
              if (page.current) page.current.scrollTop = 0;
            }}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            account={account}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='tetrominous-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.tetrominous.how')}
              </h2>
              <p>{t('games.tetrominous.rule')}</p>
              <p>{t('games.tetrominous.shape')}</p>
              <p>{t('games.tetrominous.adjacency')}</p>
              <div className='tetrominous-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.tetrominous.strategy')}
                </h3>
                <p>{t('games.tetrominous.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.tetrominous.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.tetrominous.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.tetrominous.score'),
                  names,
                )}
              </p>
              <div className='tetrominous-best'>
                {t('games.tetrominous.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.tetrominous.controls')}
              </h2>
              <p>{t('games.tetrominous.input')}</p>
              <p>{t('games.tetrominous.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ account, draft, onLeave, patch, symbol, turnstile }) {
  const { userId, storedUserId } = account;
  const { t } = useTranslation();
  const mounted = useMounted();
  const send = usePuzzleRequest(account);
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.tetrominous.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && storedUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    send('/state', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.tetrominous.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setNotice(t('games.tetrominous.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, send, t, userId, storedUserId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.tetrominous.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.tetrominous.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await send('/state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.tetrominous.changed') };
      if (!validState(latest.data))
        return { error: t('games.tetrominous.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.tetrominous.changed')
            : t('games.tetrominous.expired'),
        };
      if (draft.refresh()) return { error: t('games.tetrominous.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await send(withTurnstile('/start', turnstile.take()), {
        level,
      });
      if (!current()) return { error: t('games.tetrominous.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.tetrominous.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.tetrominous.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.tetrominous.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.tetrominous.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current())
        return { error: t('games.tetrominous.changed') };
      const response = await send(recovering ? '/finish' : '/submit', payload);
      if (!current()) return { error: t('games.tetrominous.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await send('/state');
        if (!current()) return { error: t('games.tetrominous.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.tetrominous.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.tetrominous.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.tetrominous.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.tetrominous.changed') };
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
      if (origin === 'pending') setNotice(t('games.tetrominous.recovered'));
      return response;
    } catch {
      const error = t('games.tetrominous.retry');
      if (current() && origin === 'pending') setNotice(error);
      return { network: true, error };
    } finally {
      inFlight.current = false;
      if (current()) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.tetrominous.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='tetrominous-pending'>
          <p>{t('games.tetrominous.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.tetrominous.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <TetrominousGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={(payload, retry) =>
          finish(payload, retry ? 'retry' : 'submit')
        }
        onLeave={onLeave}
        onEdit={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}
