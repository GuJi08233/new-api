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
import { formatCoins, withTurnstile } from '../common/api';
import { API } from '../../../helpers/api';
import { requestGame, useGameAccount, contextUserId } from './request';
import { RegionalyajilinIcon } from '../common/GameIcons';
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
import RegionalyajilinGame from './RegionalyajilinGame';
import {
  parseDraft,
  validReplay,
  validInfo,
  validSession,
  validState,
  validReceipt,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import './regionalyajilin.css';

export default function RegionalyajilinPage() {
  const { t } = useTranslation();
  const userId = contextUserId(useContext(UserContext));
  const { owner, epoch, getUserId } = useGameAccount(userId);
  if (!userId) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={epoch} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  const [reconnect, setReconnect] = useState(0);
  const loading = !info && !unavailable && !offline;
  useEffect(() => {
    const disconnect = () => setOffline(true);
    const connect = () => {
      // Keep a locally reopened board mounted until info has been validated.
      if (info) setOffline(false);
      else setReconnect((attempt) => attempt + 1);
    };
    window.addEventListener('offline', disconnect);
    window.addEventListener('online', connect);
    return () => {
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('online', connect);
    };
  }, [info]);
  useEffect(() => {
    if (info || navigator.onLine === false) return;
    const request = new AbortController();
    const { signal } = request;
    requestGame(API, userId, t, '/api/game/regionalyajilin', {
      signal,
      getUserId,
    })
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (navigator.onLine === false) return;
        setOffline(false);
        if (!validInfo(data)) {
          setUnavailable(error || t('games.regionalyajilin.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.regionalyajilin.invalid'));
      });
    return () => request.abort();
  }, [getUserId, info, reconnect, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(
    userId,
    'regionalyajilin',
    parseDraft,
    validReplay,
    {
      getUserId,
    },
  );
  const names = getGameLevelNames(t).regionalyajilin;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId)
      recordGameVisit('regionalyajilin', userId);
  }, [available, getUserId, userId]);
  const checkOwner = (event) => {
    if (getUserId() === userId) return;
    event.stopPropagation();
    event.preventDefault();
  };
  return (
    <div
      className='regionalyajilin-page'
      onPointerDownCapture={checkOwner}
      onPointerMoveCapture={(event) => {
        if (event.buttons) checkOwner(event);
      }}
      onPointerUpCapture={checkOwner}
      onClickCapture={checkOwner}
      onContextMenuCapture={checkOwner}
      onKeyDownCapture={checkOwner}
    >
      <header className='regionalyajilin-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.regionalyajilin.center')}
        </Link>
        <div className='regionalyajilin-brand'>
          <RegionalyajilinIcon size={28} />
          {t('games.regionalyajilin.name')}
        </div>
        {available && (
          <span title={t('games.regionalyajilin.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.regionalyajilin.soundOff') : t('games.regionalyajilin.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.regionalyajilin.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {offline && !unavailable && (
        <p role='status'>{t('games.regionalyajilin.offline')}</p>
      )}
      {(available || (offline && !unavailable)) && (
        <div className='regionalyajilin-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            getUserId={getUserId}
            symbol={info?.symbol}
            offline={offline}
            turnstile={turnstile}
          />
          <aside className='regionalyajilin-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.regionalyajilin.how')}
              </h2>
              <p>{t('games.regionalyajilin.loop')}</p>
              <div className='regionalyajilin-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M12 42V24H68V6' strokeWidth='4' />
                  <circle cx='12' cy='24' r='10' fill='#fff' />
                  <circle cx='68' cy='24' r='10' fill='#fff' />
                </svg>
                <p>{t('games.regionalyajilin.same')}</p>
              </div>
              <div className='regionalyajilin-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M12 12H68V40' strokeWidth='4' />
                  <circle cx='12' cy='12' r='10' fill='#fff' />
                  <circle cx='68' cy='40' r='10' fill='#0b1220' />
                  <circle cx='68' cy='12' r='3' fill='currentColor' />
                </svg>
                <p>{t('games.regionalyajilin.different')}</p>
              </div>
              <p>{t('games.regionalyajilin.endpoints')}</p>
              <div className='regionalyajilin-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.regionalyajilin.strategy')}
                </h3>
                <p>{t('games.regionalyajilin.tip')}</p>
              </div>
            </section>
            {available && <section>
              <h2>
                <Trophy size={18} />
                {t('games.regionalyajilin.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.regionalyajilin.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.regionalyajilin.score'),
                  names,
                )}
              </p>
              <div className='regionalyajilin-best'>
                {t('games.regionalyajilin.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>}
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.regionalyajilin.controls')}
              </h2>
              <p>{t('games.regionalyajilin.gestures')}</p>
              <p>{t('games.regionalyajilin.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, getUserId, draft, patch, symbol, turnstile, offline }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.regionalyajilin.changed') : '',
  );
  const inFlight = useRef(false);
  const action = useRef(null);
  useLayoutEffect(() => () => action.current?.abort(), []);
  const request = (path, body) => {
    action.current = new AbortController();
    return requestGame(API, userId, t, '/api/game/regionalyajilin/' + path, {
      body,
      signal: action.current.signal,
      getUserId,
    });
  };
  const current = () =>
    mounted.current && getUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    setChecking(true);
  }, [offline]);

  useEffect(() => {
    if (!checking) return;
    if (offline) {
      // Only an account-bound, strictly parsed draft can be edited offline.
      const saved = readGameStorage(`regionalyajilin:v1:${userId}`);
      setResumeId(parseDraft(saved.value)?.session_id ?? null);
      setChecking(false);
      return;
    }
    const request = new AbortController();
    const { signal } = request;
    requestGame(API, userId, t, '/api/game/regionalyajilin/state', {
      signal,
      getUserId,
    })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.regionalyajilin.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.regionalyajilin.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, getUserId, mounted, offline, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.regionalyajilin.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.regionalyajilin.pending') };
    if (offline) {
      if (level !== undefined)
        return { error: t('games.regionalyajilin.offline') };
      const marks = draft.open(resumeId);
      if (!marks) return { error: t('games.regionalyajilin.changed') };
      return { data: { session_id: resumeId, ...marks.board }, marks };
    }
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await request('state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.regionalyajilin.changed') };
      if (!validState(latest.data))
        return { error: t('games.regionalyajilin.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.regionalyajilin.changed')
            : t('games.regionalyajilin.expired'),
        };
      if (draft.refresh()) return { error: t('games.regionalyajilin.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await request(withTurnstile('start', turnstile.take()), {
        level,
      });
      if (!current()) return { error: t('games.regionalyajilin.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.regionalyajilin.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.regionalyajilin.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.regionalyajilin.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.regionalyajilin.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current())
        return { error: t('games.regionalyajilin.changed') };
      const response = await request(recovering ? 'finish' : 'submit', payload);
      if (!current()) return { error: t('games.regionalyajilin.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await request('state');
        if (!current()) return { error: t('games.regionalyajilin.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.regionalyajilin.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.regionalyajilin.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.regionalyajilin.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.regionalyajilin.changed') };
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
      if (origin === 'pending') setNotice(t('games.regionalyajilin.recovered'));
      return response;
    } catch {
      const error = t('games.regionalyajilin.retry');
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
      {draft.warning && <p role='alert'>{t('games.regionalyajilin.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='regionalyajilin-pending'>
          <p>{t('games.regionalyajilin.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking || offline}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.regionalyajilin.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <RegionalyajilinGame
        ready={!offline && !blocked && turnstile.ready}
        offline={offline}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={(payload, { retry }) =>
          finish(payload, retry ? 'retry' : 'submit')
        }
        onLeave={draft.leave}
        onMove={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}
