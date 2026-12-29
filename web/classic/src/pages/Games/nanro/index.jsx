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

import React, { useContext, useEffect, useRef, useState } from 'react';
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
import {
  accountId,
  usePuzzleOwner,
  usePuzzleRequest,
} from '../common/usePuzzleRequest';
import { NanroIcon } from '../common/GameIcons';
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
import NanroGame, { NanroControls } from './NanroGame';
import {
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './nanro.css';

export default function NanroPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = accountId(state?.user);
  const getUserId = usePuzzleOwner(userId);
  if (!getUserId) return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  const page = useRef(null);
  const send = usePuzzleRequest(userId, API, showError, getUserId);
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    send('/api/game/nanro', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.nanro.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.nanro.invalid'));
      });
    return () => request.abort();
  }, [info, send, t, userId, getUserId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'nanro', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).nanro;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId) recordGameVisit('nanro', userId);
  }, [available, userId, getUserId]);
  const guard = (event) => {
    if (getUserId() === userId) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      className='nanro-page'
      ref={page}
      onPointerDownCapture={guard}
      onClickCapture={guard}
      onContextMenuCapture={guard}
      onKeyDownCapture={guard}
      onFocusCapture={guard}
    >
      <header className='nanro-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.nanro.center')}
        </Link>
        <div className='nanro-brand'>
          <NanroIcon size={28} />
          {t('games.nanro.name')}
        </div>
        {available && (
          <span title={t('games.nanro.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.nanro.soundOff') : t('games.nanro.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.nanro.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='nanro-content'>
          <GamePanel
            key={draft.revision}
            getUserId={getUserId}
            draft={draft}
            onLeave={() => {
              draft.leave();
              page.current.scrollTop = 0;
            }}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='nanro-side'>
            <section aria-label={t('games.nanro.rules')}>
              <h2>
                <BookOpen size={18} />
                {t('games.nanro.how')}
              </h2>
              <p>{t('games.nanro.regions')}</p>
              <p>{t('games.nanro.distance')}</p>
              <p>{t('games.nanro.network')}</p>
              <p>{t('games.nanro.square')}</p>
              <div className='nanro-legend'>
                <span>
                  <b aria-hidden='true'>3</b>
                  {t('games.nanro.givens')}
                </span>
                <span>
                  <b aria-hidden='true'>2</b>
                  {t('games.nanro.filled')}
                </span>
                <span>
                  <b aria-hidden='true'>×</b>
                  {t('games.nanro.cross')}
                </span>
              </div>
              <div className='nanro-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.nanro.strategy')}
                </h3>
                <p>{t('games.nanro.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.nanro.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.nanro.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.nanro.score'),
                  names,
                )}
              </p>
              <div className='nanro-best'>
                {t('games.nanro.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.nanro.controls')}
              </h2>
              <p>{t('games.nanro.input')}</p>
              <p>{t('games.nanro.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({
  userId,
  getUserId,
  draft,
  onLeave,
  patch,
  symbol,
  turnstile,
}) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const send = usePuzzleRequest(userId, API, showError, getUserId);
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.nanro.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && getUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    send('/api/game/nanro/state', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.nanro.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.nanro.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, send, t, userId, getUserId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.nanro.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.nanro.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await send('/api/game/nanro/state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.nanro.changed') };
      if (!validState(latest.data)) return { error: t('games.nanro.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.nanro.changed') : t('games.nanro.expired'),
        };
      if (draft.refresh()) return { error: t('games.nanro.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await send(
        withTurnstile('/api/game/nanro/start', turnstile.take()),
        { level },
      );
      if (!current()) return { error: t('games.nanro.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.nanro.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.nanro.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.nanro.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.nanro.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.nanro.changed') };
      const response = await send(
        recovering ? '/api/game/nanro/finish' : '/api/game/nanro/submit',
        payload,
      );
      if (!current()) return { error: t('games.nanro.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await send('/api/game/nanro/state');
        if (!current()) return { error: t('games.nanro.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.nanro.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.nanro.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.nanro.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.nanro.changed') };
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
      if (origin === 'pending') setNotice(t('games.nanro.recovered'));
      return response;
    } catch {
      const error = t('games.nanro.retry');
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
    <NanroControls>
      {draft.warning && <p role='alert'>{t('games.nanro.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='nanro-pending'>
          <p>{t('games.nanro.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.nanro.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <NanroGame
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
    </NanroControls>
  );
}
