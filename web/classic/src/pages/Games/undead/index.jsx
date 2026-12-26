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
import { API, showError } from '../../../helpers';
import { formatCoins, withTurnstile } from '../common/api';
import { gameContextUserId } from '../common/gameStorage';
import {
  ownsAccount,
  storedUserId,
  subscribeAccount,
  useUndeadRequest,
} from './account';
import { UndeadIcon } from '../common/GameIcons';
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
import UndeadGame from './UndeadGame';
import {
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './undead.css';

export default function UndeadPage() {
  const { t } = useTranslation();
  const userId = gameContextUserId(useContext(UserContext));
  const owner = useSyncExternalStore(
    subscribeAccount,
    storedUserId,
    () => null,
  );
  if (!userId) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} />;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const request = useUndeadRequest(userId, API, showError);
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const controller = new AbortController();
    const { signal } = controller;
    request('/api/game/undead', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || !ownsAccount(userId)) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.undead.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && ownsAccount(userId))
          setUnavailable(t('games.undead.invalid'));
      });
    return () => controller.abort();
  }, [info, mounted, request, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const getUserId = useCallback(
    () => (ownsAccount(userId) ? userId : null),
    [userId],
  );
  const draft = usePuzzleStorage(userId, 'undead', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).undead;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && ownsAccount(userId)) recordGameVisit('undead', userId);
  }, [available, userId]);
  return (
    <div className='undead-page'>
      <header className='undead-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.undead.center')}
        </Link>
        <div className='undead-brand'>
          <UndeadIcon size={28} />
          {t('games.undead.name')}
        </div>
        {available && (
          <span title={t('games.undead.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.undead.soundOff') : t('games.undead.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.undead.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='undead-content'>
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
          <aside className='undead-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.undead.how')}
              </h2>
              <p>{t('games.undead.rooms')}</p>
              <p>{t('games.undead.visibility')}</p>
              <p>{t('games.undead.reflection')}</p>
              <div className='undead-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.undead.strategy')}
                </h3>
                <p>{t('games.undead.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.undead.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.undead.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.undead.score'),
                  names,
                )}
              </p>
              <div className='undead-best'>
                {t('games.undead.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.undead.controls')}
              </h2>
              <p>{t('games.undead.brush')}</p>
              <p>{t('games.undead.keyboard')}</p>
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
  const request = useUndeadRequest(userId, API, showError);
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.undead.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && ownsAccount(userId) && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const { signal } = controller;
    request('/api/game/undead/state', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || !ownsAccount(userId)) return;
        if (error || !validState(data)) {
          setNotice(error || t('games.undead.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && ownsAccount(userId))
          setNotice(t('games.undead.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && ownsAccount(userId))
          setChecking(false);
      });
    return () => controller.abort();
  }, [checking, mounted, request, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.undead.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.undead.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await request('/api/game/undead/state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.undead.changed') };
      if (!validState(latest.data)) return { error: t('games.undead.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.undead.changed') : t('games.undead.expired'),
        };
      if (draft.refresh()) return { error: t('games.undead.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await request(
        withTurnstile('/api/game/undead/start', turnstile.take()),
        { level },
      );
      if (!current()) return { error: t('games.undead.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.undead.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.undead.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.undead.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.undead.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.undead.changed') };
      const response = await request(
        recovering ? '/api/game/undead/finish' : '/api/game/undead/submit',
        payload,
      );
      if (!current()) return { error: t('games.undead.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await request('/api/game/undead/state');
        if (!current()) return { error: t('games.undead.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.undead.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.undead.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.undead.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.undead.changed') };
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
      if (origin === 'pending') setNotice(t('games.undead.recovered'));
      return response;
    } catch {
      const error = t('games.undead.retry');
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
      {draft.warning && <p role='alert'>{t('games.undead.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='undead-pending'>
          <p>{t('games.undead.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.undead.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <UndeadGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={(payload, retry) =>
          finish(payload, retry ? 'retry' : 'submit')
        }
        onLeave={draft.leave}
        onEdit={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}
