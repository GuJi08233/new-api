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
import { MidLoopIcon } from '../common/GameIcons';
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
import { parseDraft, validReplay } from './draft';
import MidLoopGame from './MidLoopGame';
import { validInfo, validSession, validState, validReceipt } from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './midloop.css';

export default function MidLoopPage() {
  const { t } = useTranslation();
  const userId = contextUserId(useContext(UserContext));
  const { owner, getUserId } = useGameAccount(userId);
  if (!userId) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    requestGame(API, userId, t, '/api/game/midloop', { signal, getUserId })
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.midloop.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.midloop.invalid'));
      });
    return () => request.abort();
  }, [getUserId, info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'midloop', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).midloop;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId) recordGameVisit('midloop', userId);
  }, [available, getUserId, userId]);
  const checkOwner = (event) => {
    if (getUserId() === userId) return;
    event.stopPropagation();
    event.preventDefault();
  };
  return (
    <div
      className='midloop-page'
      onPointerDownCapture={checkOwner}
      onPointerMoveCapture={(event) => {
        if (event.buttons) checkOwner(event);
      }}
      onPointerUpCapture={checkOwner}
      onClickCapture={checkOwner}
      onContextMenuCapture={checkOwner}
      onKeyDownCapture={checkOwner}
    >
      <header className='midloop-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.midloop.center')}
        </Link>
        <div className='midloop-brand'>
          <MidLoopIcon size={28} />
          {t('games.midloop.name')}
        </div>
        {available && (
          <span title={t('games.midloop.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.midloop.soundOff') : t('games.midloop.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.midloop.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='midloop-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            getUserId={getUserId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='midloop-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.midloop.how')}
              </h2>
              <p>{t('games.midloop.loop')}</p>
              <p>{t('games.midloop.midpoint')}</p>
              <div className='midloop-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M8 42V26H72V10' />
                  <circle cx='24' cy='26' r='2' fill='currentColor' />
                  <circle cx='56' cy='26' r='2' fill='currentColor' />
                  <circle
                    cx='40'
                    cy='26'
                    r='8'
                    fill='#060c16'
                    stroke='#efb343'
                  />
                  <circle cx='40' cy='26' r='11' strokeDasharray='4.32 4.32' />
                </svg>
                <p>{t('games.midloop.centerDot')}</p>
              </div>
              <div className='midloop-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M7 42V26H73V10' />
                  <circle cx='29' cy='26' r='2' fill='currentColor' />
                  <circle cx='51' cy='26' r='2' fill='currentColor' />
                  <circle
                    cx='40'
                    cy='26'
                    r='6'
                    fill='#060c16'
                    stroke='#78d2ff'
                  />
                  <path d='M36 18H44M36 34H44' stroke='#4ea9d6' />
                </svg>
                <p>{t('games.midloop.edgeDot')}</p>
              </div>
              <div className='midloop-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.midloop.strategy')}
                </h3>
                <p>{t('games.midloop.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.midloop.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.midloop.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.midloop.score'),
                  names,
                )}
              </p>
              <div className='midloop-best'>
                {t('games.midloop.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.midloop.controls')}
              </h2>
              <p>{t('games.midloop.gestures')}</p>
              <p>{t('games.midloop.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, getUserId, draft, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.midloop.changed') : '',
  );
  const inFlight = useRef(false);
  const action = useRef(null);
  useLayoutEffect(() => () => action.current?.abort(), []);
  const request = (path, body) => {
    action.current = new AbortController();
    return requestGame(API, userId, t, '/api/game/midloop/' + path, {
      body,
      signal: action.current.signal,
      getUserId,
    });
  };
  const current = () =>
    mounted.current && getUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    requestGame(API, userId, t, '/api/game/midloop/state', {
      signal,
      getUserId,
    })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.midloop.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.midloop.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, getUserId, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.midloop.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.midloop.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await request('state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.midloop.changed') };
      if (!validState(latest.data))
        return { error: t('games.midloop.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.midloop.changed') : t('games.midloop.expired'),
        };
      if (draft.refresh()) return { error: t('games.midloop.pending') };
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
      if (!current()) return { error: t('games.midloop.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.midloop.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.midloop.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.midloop.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.midloop.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.midloop.changed') };
      const response = await request(recovering ? 'finish' : 'submit', payload);
      if (!current()) return { error: t('games.midloop.changed') };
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
        if (!current()) return { error: t('games.midloop.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.midloop.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.midloop.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.midloop.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.midloop.changed') };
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
      if (origin === 'pending') setNotice(t('games.midloop.recovered'));
      return response;
    } catch {
      const error = t('games.midloop.retry');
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
      {draft.warning && <p role='alert'>{t('games.midloop.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='midloop-pending'>
          <p>{t('games.midloop.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.midloop.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <MidLoopGame
        ready={!blocked && turnstile.ready}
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
