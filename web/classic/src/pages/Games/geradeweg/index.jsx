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
import { GeradewegIcon } from '../common/GameIcons';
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
import GeradewegGame from './GeradewegGame';
import { validInfo, validSession, validState, validReceipt } from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './geradeweg.css';

export default function GeradewegPage() {
  const { t } = useTranslation();
  const userId = contextUserId(useContext(UserContext));
  const { owner, revision, getUserId } = useGameAccount(userId);
  if (!userId || owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return (
    <Session
      key={`${userId}:${revision}`}
      userId={userId}
      getUserId={getUserId}
    />
  );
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
    requestGame(API, userId, t, '/api/game/geradeweg', { signal, getUserId })
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.geradeweg.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.geradeweg.invalid'));
      });
    return () => request.abort();
  }, [getUserId, info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'geradeweg', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).geradeweg;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId)
      recordGameVisit('geradeweg', userId);
  }, [available, getUserId, userId]);
  const checkOwner = (event) => {
    if (getUserId() === userId) return;
    event.stopPropagation();
    event.preventDefault();
  };
  return (
    <div
      className='geradeweg-page'
      onPointerDownCapture={checkOwner}
      onPointerMoveCapture={(event) => {
        if (event.buttons) checkOwner(event);
      }}
      onPointerUpCapture={checkOwner}
      onClickCapture={checkOwner}
      onContextMenuCapture={checkOwner}
      onKeyDownCapture={checkOwner}
    >
      <header className='geradeweg-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.geradeweg.center')}
        </Link>
        <div className='geradeweg-brand'>
          <GeradewegIcon size={28} />
          {t('games.geradeweg.name')}
        </div>
        {available && (
          <span title={t('games.geradeweg.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.geradeweg.soundOff') : t('games.geradeweg.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.geradeweg.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='geradeweg-content'>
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
          <aside className='geradeweg-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.geradeweg.how')}
              </h2>
              <p>{t('games.geradeweg.loop')}</p>
              <p>{t('games.geradeweg.straight')}</p>
              <div className='geradeweg-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M8 42V26H72V10' />
                  <circle cx='24' cy='26' r='2' fill='currentColor' />
                  <circle cx='56' cy='26' r='2' fill='currentColor' />
                  <circle
                    cx='40'
                    cy='26'
                    r='10'
                    fill='#0b1c2b'
                    stroke='#ffd080'
                  />
                  <text
                    x='40'
                    y='31'
                    fill='#fff4d2'
                    stroke='none'
                    textAnchor='middle'
                  >
                    4
                  </text>
                </svg>
                <p>{t('games.geradeweg.clueRule')}</p>
              </div>
              <div className='geradeweg-rule'>
                <svg viewBox='0 0 80 52' aria-hidden='true'>
                  <path d='M8 8H24V40H56V24' />
                  <circle cx='24' cy='24' r='2' fill='currentColor' />
                  <circle cx='40' cy='40' r='2' fill='currentColor' />
                  <circle
                    cx='24'
                    cy='40'
                    r='10'
                    fill='#0b1c2b'
                    stroke='#ffd080'
                  />
                  <text
                    x='24'
                    y='45'
                    fill='#fff4d2'
                    stroke='none'
                    textAnchor='middle'
                  >
                    2
                  </text>
                </svg>
                <p>{t('games.geradeweg.cornerRule')}</p>
              </div>
              <div className='geradeweg-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.geradeweg.strategy')}
                </h3>
                <p>{t('games.geradeweg.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.geradeweg.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.geradeweg.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.geradeweg.score'),
                  names,
                )}
              </p>
              <div className='geradeweg-best'>
                {t('games.geradeweg.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.geradeweg.controls')}
              </h2>
              <p>{t('games.geradeweg.gestures')}</p>
              <p>{t('games.geradeweg.keyboard')}</p>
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
    draft.revision ? t('games.geradeweg.changed') : '',
  );
  const inFlight = useRef(false);
  const action = useRef(null);
  useLayoutEffect(() => () => action.current?.abort(), []);
  const request = (path, body) => {
    action.current = new AbortController();
    return requestGame(API, userId, t, '/api/game/geradeweg/' + path, {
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
    requestGame(API, userId, t, '/api/game/geradeweg/state', {
      signal,
      getUserId,
    })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.geradeweg.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.geradeweg.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, getUserId, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.geradeweg.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.geradeweg.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await request('state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.geradeweg.changed') };
      if (!validState(latest.data))
        return { error: t('games.geradeweg.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.geradeweg.changed')
            : t('games.geradeweg.expired'),
        };
      if (draft.refresh()) return { error: t('games.geradeweg.pending') };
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
      if (!current()) return { error: t('games.geradeweg.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.geradeweg.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.geradeweg.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.geradeweg.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.geradeweg.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current())
        return { error: t('games.geradeweg.changed') };
      const response = await request(recovering ? 'finish' : 'submit', payload);
      if (!current()) return { error: t('games.geradeweg.changed') };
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
        if (!current()) return { error: t('games.geradeweg.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.geradeweg.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.geradeweg.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.geradeweg.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.geradeweg.changed') };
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
      if (origin === 'pending') setNotice(t('games.geradeweg.recovered'));
      return response;
    } catch {
      const error = t('games.geradeweg.retry');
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
      {draft.warning && <p role='alert'>{t('games.geradeweg.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='geradeweg-pending'>
          <p>{t('games.geradeweg.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.geradeweg.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <GeradewegGame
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
