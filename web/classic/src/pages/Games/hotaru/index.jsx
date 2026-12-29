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
import { HotaruIcon } from '../common/GameIcons';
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
import HotaruGame from './HotaruGame';
import {
  parseDraft,
  validReplay,
  validInfo,
  validSession,
  validState,
  validReceipt,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './hotaru.css';

export default function HotaruPage() {
  const { t } = useTranslation();
  const userId = contextUserId(useContext(UserContext));
  const { owner, getUserId, version } = useGameAccount(userId);
  if (!userId) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return (
    <Session
      key={userId + '/' + version}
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
    requestGame(API, userId, t, '/api/game/hotaru', { signal, getUserId })
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.hotaru.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.hotaru.invalid'));
      });
    return () => request.abort();
  }, [getUserId, info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'hotaru', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).hotaru;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId) recordGameVisit('hotaru', userId);
  }, [available, getUserId, userId]);
  const checkOwner = (event) => {
    if (getUserId() === userId) return;
    event.stopPropagation();
    event.preventDefault();
  };
  return (
    <div
      className='hotaru-page'
      onPointerDownCapture={checkOwner}
      onPointerMoveCapture={(event) => {
        if (event.buttons) checkOwner(event);
      }}
      onPointerUpCapture={checkOwner}
      onClickCapture={checkOwner}
      onContextMenuCapture={checkOwner}
      onKeyDownCapture={checkOwner}
    >
      <header className='hotaru-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.hotaru.center')}
        </Link>
        <div className='hotaru-brand'>
          <HotaruIcon size={28} />
          {t('games.hotaru.name')}
        </div>
        {available && (
          <span title={t('games.hotaru.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.hotaru.soundOff') : t('games.hotaru.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.hotaru.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='hotaru-content'>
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
          <aside className='hotaru-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.hotaru.how')}
              </h2>
              <p>{t('games.hotaru.emission')}</p>
              <div className='hotaru-rule'>
                <svg viewBox='0 0 80 54' aria-hidden='true'>
                  <path d='M13 13H65V41' strokeWidth='3' />
                  <circle
                    cx='13'
                    cy='13'
                    r='11'
                    fill='#104343'
                    stroke='#c8e968'
                  />
                  <path
                    d='M21 7L31 13L21 19Z'
                    fill='#ffd55a'
                    stroke='#294336'
                    strokeWidth='1'
                  />
                  <text
                    x='13'
                    y='18'
                    textAnchor='middle'
                    fill='#fff'
                    stroke='none'
                    fontSize='15'
                    fontWeight='700'
                  >
                    1
                  </text>
                  <circle
                    cx='65'
                    cy='41'
                    r='11'
                    fill='#104343'
                    stroke='#c8e968'
                  />
                  <path
                    d='M57 35L47 41L57 47Z'
                    fill='#ffd55a'
                    stroke='#294336'
                    strokeWidth='1'
                  />
                  <text
                    x='65'
                    y='46'
                    textAnchor='middle'
                    fill='#fff'
                    stroke='none'
                    fontSize='15'
                    fontWeight='700'
                  >
                    0
                  </text>
                </svg>
                <p>{t('games.hotaru.bends')}</p>
              </div>
              <p>{t('games.hotaru.network')}</p>
              <p>{t('games.hotaru.shared')}</p>
              <p>{t('games.hotaru.colors')}</p>
              <div className='hotaru-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.hotaru.strategy')}
                </h3>
                <p>{t('games.hotaru.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.hotaru.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.hotaru.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.hotaru.score'),
                  names,
                )}
              </p>
              <div className='hotaru-best'>
                {t('games.hotaru.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.hotaru.controls')}
              </h2>
              <p>{t('games.hotaru.gestures')}</p>
              <p>{t('games.hotaru.keyboard')}</p>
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
    draft.revision ? t('games.hotaru.changed') : '',
  );
  const inFlight = useRef(false);
  const action = useRef(null);
  useLayoutEffect(() => () => action.current?.abort(), []);
  const request = (path, body) => {
    action.current = new AbortController();
    return requestGame(API, userId, t, '/api/game/hotaru/' + path, {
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
    requestGame(API, userId, t, '/api/game/hotaru/state', {
      signal,
      getUserId,
    })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.hotaru.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.hotaru.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, getUserId, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.hotaru.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.hotaru.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await request('state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.hotaru.changed') };
      if (!validState(latest.data)) return { error: t('games.hotaru.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.hotaru.changed') : t('games.hotaru.expired'),
        };
      if (draft.refresh()) return { error: t('games.hotaru.pending') };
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
      if (!current()) return { error: t('games.hotaru.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.hotaru.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.hotaru.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.hotaru.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.hotaru.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.hotaru.changed') };
      const response = await request(recovering ? 'finish' : 'submit', payload);
      if (!current()) return { error: t('games.hotaru.changed') };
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
        if (!current()) return { error: t('games.hotaru.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.hotaru.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.hotaru.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.hotaru.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.hotaru.changed') };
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
      if (origin === 'pending') setNotice(t('games.hotaru.recovered'));
      return response;
    } catch {
      const error = t('games.hotaru.retry');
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
      {draft.warning && <p role='alert'>{t('games.hotaru.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='hotaru-pending'>
          <p>{t('games.hotaru.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.hotaru.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <HotaruGame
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
