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
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { MagnetsIcon } from '../common/GameIcons';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameSound, playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import MagnetsGame from './MagnetsGame';
import { matchesReceipt, validPuzzle } from './engine';
import { useMagnetsDraft, useMounted } from './useMagnetsDraft';
import './magnets.css';

export default function MagnetsPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('magnets');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = useMagnetsDraft(userId);
  const names = getGameLevelNames(t).magnets;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('magnets', userId);
  }, [available, userId]);
  return (
    <div className='magnets-page'>
      <header className='magnets-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.magnets.center')}
        </Link>
        <div className='magnets-brand'>
          <MagnetsIcon size={28} />
          {t('games.magnets.name')}
        </div>
        {available && (
          <span title={t('games.magnets.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.magnets.soundOff') : t('games.magnets.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.magnets.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='magnets-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            patch={patch}
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='magnets-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.magnets.how')}
              </h2>
              <p>{t('games.magnets.hints')}</p>
              <p>{t('games.magnets.repulsion')}</p>
              <p>{t('games.magnets.counters')}</p>
              <div className='magnets-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.magnets.strategy')}
                </h3>
                <p>{t('games.magnets.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.magnets.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.magnets.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.magnets.score'),
                  names,
                )}
              </p>
              <div className='magnets-best'>
                {t('games.magnets.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.magnets.controls')}
              </h2>
              <p>{t('games.magnets.keyboard')}</p>
              <p>{t('games.magnets.shortcuts')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// A cross-tab draft change invalidates this panel, including any in-flight
// resume, confirmation and pending-replay cache. Keep account info mounted.
function GamePanel({ userId, draft, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const replay = usePendingReplay('magnets');
  const [resumeId, setResumeId] = useState(() => draft.read()?.session_id);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.magnets.changed') : '',
  );
  const [checking, setChecking] = useState(() => !draft.read());
  const [recovering, setRecovering] = useState(false);
  const sending = useRef(false);
  const blocked = checking || replay.pending.length > 0 || recovering;

  // A lost start response, a corrupt draft or a different device may leave a
  // resumable server session without usable marks in this browser.
  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    gameGet('/api/game/magnets/state', t, { signal: request.signal })
      .then(({ data, error }) => {
        if (request.signal.aborted || !mounted.current) return;
        if (error) setNotice(error);
        const session = data?.session;
        if (
          validPuzzle(session) &&
          Number.isSafeInteger(session.session_id) &&
          session.session_id > 0
        )
          setResumeId(session.session_id);
      })
      .catch(() => {
        if (!request.signal.aborted && mounted.current)
          setNotice(t('games.magnets.invalid'));
      })
      .finally(() => {
        if (!request.signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.magnets.changed') };
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.magnets.pending') };
    }
    setNotice('');
    const resume = level === undefined;
    const response = resume
      ? await gameGet('/api/game/magnets/state', t, { disableDuplicate: true })
      : await gamePost(
          withTurnstile('/api/game/magnets/start', turnstile.take()),
          { level },
          t,
        );
    if (!mounted.current || !draft.unchanged())
      return { error: t('games.magnets.changed') };
    if (response.error) {
      if (!resume && response.network) setChecking(true);
      return response;
    }
    if (!resume) return response;
    const session = response.data?.session;
    if (!session || session.session_id !== resumeId) {
      draft.clear(resumeId);
      setResumeId(session?.session_id);
      return { error: t('games.magnets.expired') };
    }
    const latest = draft.read();
    return {
      data: session,
      marks: latest?.session_id === resumeId ? latest.marks : null,
    };
  };

  const finish = async (payload) => {
    if (sending.current || !draft.unchanged())
      return { error: t('games.magnets.changed') };
    sending.current = true;
    try {
      const response = await replay.send(payload);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.magnets.changed') };
      const { data } = response;
      if (!Object.hasOwn(response, 'data')) {
        if (!response.network && !response.limited)
          replay.beginSession(payload.session_id);
        return response;
      }
      if (!matchesReceipt(payload, data)) {
        // The shared sender removed the replay on HTTP success. Keep it
        // recoverable until the receipt actually matches this round.
        replay.beginSession(payload.session_id);
        replay.save(payload);
        return { network: true, error: t('games.magnets.retry') };
      }
      draft.clear(data.session_id);
      setResumeId((id) => (id === data.session_id ? null : id));
      patch({
        balance: data.balance,
        best_score: data.best_score,
        progress: data.progress,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
      });
      recordGameResult({ session_id: data.session_id, won: true }, userId);
      playSound('win');
      return response;
    } finally {
      sending.current = false;
    }
  };

  const recover = async (payload) => {
    if (sending.current || recovering) return;
    setRecovering(true);
    try {
      const response = await finish(payload);
      if (!mounted.current) return;
      setNotice(response.error || t('games.magnets.recovered'));
      replay.release();
    } catch {
      if (mounted.current) setNotice(t('games.magnets.retry'));
    } finally {
      if (mounted.current) setRecovering(false);
    }
  };

  return (
    <main>
      {(draft.warning || replay.storageWarning) && (
        <p role='alert'>{t('games.magnets.storage')}</p>
      )}
      {replay.pending.length > 0 && (
        <div className='magnets-pending'>
          <p>{t('games.magnets.pending')}</p>
          {replay.pending.map((record) => (
            <button
              key={record.sessionId}
              type='button'
              disabled={recovering || checking}
              onClick={() => recover(record.payload)}
            >
              {t('games.magnets.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {checking ? (
        <p role='status'>{t('games.magnets.loading')}</p>
      ) : (
        notice && <p role='status'>{notice}</p>
      )}
      <MagnetsGame
        ready={turnstile.ready && !blocked}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onOpen={(id) => {
          draft.open();
          replay.beginSession(id);
        }}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={() => {
          draft.leave();
          setResumeId(draft.read()?.session_id);
          replay.release();
        }}
        onEdit={(tool) => playSound(tool === 'mark' ? 'tick' : 'click')}
        symbol={symbol}
      />
    </main>
  );
}
