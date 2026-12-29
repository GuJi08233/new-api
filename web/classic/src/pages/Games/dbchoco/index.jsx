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
import { ArrowLeft, Coins, Info, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { API } from '../../../helpers/api';
import { formatCoins, withTurnstile } from '../common/api';
import { gameContextUserId } from '../common/gameStorage';
import { useMounted, usePuzzleStorage } from '../common/usePuzzleStorage';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { recordGameVisit, recordGameResult } from '../common/gameAchievements';
import { createDbchocoClient, useGameAccount } from './request';
import {
  parseDraft,
  validReplay,
  validInfo,
  validSession,
  validState,
  validReceipt,
  restoreWalls,
} from './engine';
import DbchocoGame from './DbchocoGame';
import { DbchocoIcon } from '../common/GameIcons';
import './dbchoco.css';

export default function DbchocoPage() {
  const { t } = useTranslation();
  const userId = gameContextUserId(useContext(UserContext));
  const { owner, epoch, getUserId } = useGameAccount(userId);
  if (!userId || owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <DbchocoSession key={epoch} userId={userId} getUserId={getUserId} />;
}

function DbchocoSession({ userId, getUserId }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const draft = usePuzzleStorage(userId, 'dbchoco', parseDraft, validReplay, {
    getUserId,
  });
  useEffect(() => {
    const controller = new AbortController();
    const client = createDbchocoClient(API, userId, t, getUserId);
    client('', { signal: controller.signal }).then((response) => {
      if (controller.signal.aborted || getUserId() !== userId) return;
      if (!validInfo(response.data)) {
        setUnavailable(response.error || t('games.dbchoco.invalid'));
        return;
      }
      setUnavailable('');
      setInfo(response.data);
      recordGameVisit('dbchoco', userId);
    });
    return () => controller.abort();
  }, [getUserId, t, userId]);
  if (unavailable) return <p role='alert'>{unavailable}</p>;
  if (!info) return <p role='status'>{t('games.dbchoco.loading')}</p>;
  const checkOwner = (event) => {
    if (getUserId() === userId) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      className='dbchoco-page'
      onPointerDownCapture={checkOwner}
      onPointerMoveCapture={(event) => {
        if (event.buttons) checkOwner(event);
      }}
      onPointerUpCapture={checkOwner}
      onClickCapture={checkOwner}
      onKeyDownCapture={checkOwner}
      onContextMenuCapture={checkOwner}
    >
      <header className='dbchoco-bar'>
        <Link to='/games'>
          <ArrowLeft size={17} />
          {t('games.dbchoco.center')}
        </Link>
        <div className='dbchoco-title'>
          <DbchocoIcon size={28} />
          {t('games.dbchoco.name')}
        </div>
        <span>
          <Coins size={16} /> {formatCoins(info.balance)} {info.symbol}
        </span>
      </header>
      <div className='dbchoco-content'>
        <GamePanel
          key={draft.revision}
          userId={userId}
          getUserId={getUserId}
          info={info}
          setInfo={setInfo}
          draft={draft}
        />
        <aside className='dbchoco-side'>
          <h2>
            <Info size={17} />
            {t('games.dbchoco.how')}
          </h2>
          <p>{t('games.dbchoco.rule')}</p>
          <p>{t('games.dbchoco.colors')}</p>
          <p>{t('games.dbchoco.clues')}</p>
          <p>{t('games.dbchoco.keyboard')}</p>
          <button
            type='button'
            onClick={() => {
              if (draft.unchanged()) draft.refresh();
            }}
          >
            <RotateCcw size={16} />
            {t('games.dbchoco.sync')}
          </button>
        </aside>
      </div>
    </div>
  );
}

function GamePanel({ userId, getUserId, info, setInfo, draft }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const client = createDbchocoClient(API, userId, t, getUserId);
  const turnstile = usePlayTurnstile(info.play_turnstile);
  const active = useRef(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.dbchoco.storage') : '',
  );
  const current = () =>
    mounted.current && getUserId() === userId && draft.unchanged();
  useLayoutEffect(() => () => active.current?.abort(), []);
  const changed = { error: t('games.dbchoco.changed') };
  const open = async (level) => {
    if (active.current || !current() || draft.refresh()) return changed;
    const action = new AbortController();
    active.current = action;
    setNotice('');
    try {
      const resume = level === undefined;
      const response = resume
        ? await client('/state', { signal: action.signal })
        : await client(withTurnstile('/start', turnstile.take()), {
            body: { level },
            signal: action.signal,
          });
      if (!current() || draft.refresh()) return changed;
      if (response.error) return response;
      if (resume && !validState(response.data))
        return { error: t('games.dbchoco.invalid') };
      const puzzle = resume ? response.data.session : response.data;
      if (resume && !puzzle) return { error: t('games.dbchoco.expired') };
      if (!validSession(puzzle) || (!resume && puzzle.level !== level))
        return { error: t('games.dbchoco.invalid') };
      const saved = draft.open(puzzle.session_id);
      return {
        data: puzzle,
        walls: restoreWalls(puzzle, resume ? saved : null),
      };
    } finally {
      active.current = null;
    }
  };

  const finish = async (payload, recovering = false) => {
    if (active.current || !current()) return changed;
    const action = new AbortController();
    active.current = action;
    setSending(true);
    setNotice('');
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return changed;
      const response = await client(recovering ? '/finish' : '/submit', {
        body: payload,
        signal: action.signal,
      });
      if (!current()) return changed;
      if (validReceipt(response.data, payload)) {
        if (!(await resolve({ clearDraft: true })) || !current())
          return changed;
        const { balance, best_score, progress, rule, free_daily_limit } =
          response.data;
        setInfo((old) => ({
          ...old,
          balance,
          best_score,
          progress,
          rule,
          free_daily_limit,
        }));
        recordGameResult({ session_id: payload.session_id, won: true }, userId);
        if (recovering) setNotice(t('games.dbchoco.won'));
        return response;
      }
      if (
        response.error &&
        !response.auth &&
        !response.limited &&
        !response.network
      ) {
        const latest = await client('/state', { signal: action.signal });
        if (!current()) return changed;
        const expired =
          validState(latest.data) &&
          latest.data.session?.session_id !== payload.session_id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return changed;
        if (recovering) setNotice(response.error);
        return { ...response, expired };
      }
      // A timeout, untrusted receipt or rate limit leaves the exact replay
      // recoverable, including an in-memory record after a quota failure.
      const error = response.error || t('games.dbchoco.invalid');
      setNotice(error);
      draft.leave();
      return { error, pending: true };
    } finally {
      active.current = null;
      if (current()) {
        setSending(false);
        draft.refresh();
      }
    }
  };
  const blocked = sending || draft.pending.length > 0;
  return (
    <div className='dbchoco-panel'>
      {draft.warning && <p role='alert'>{t('games.dbchoco.storage')}</p>}
      {notice && <p role='status'>{notice}</p>}
      {draft.pending.length > 0 && (
        <div className='dbchoco-controls'>
          <p>{t('games.dbchoco.pending')}</p>
          {draft.pending.map((record) => (
            <button
              key={record.sessionId}
              type='button'
              disabled={sending}
              onClick={() => finish(record.payload, true)}
            >
              {t('games.dbchoco.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      <DbchocoGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={open}
        onResume={!blocked ? open : null}
        onFinish={finish}
        onSaveDraft={draft.save}
        onLeave={draft.leave}
      />
    </div>
  );
}
