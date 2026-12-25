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

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createReplayStore } from '../common/gameStorage';
import { LEVELS, MAX_ACTIONS } from './engine';
import { submitClear } from './settlement';

function readDraft(host, key) {
  const raw = host.localStorage.getItem(key);
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    // An interrupted or corrupt write must not prevent saving a new deal.
    return null;
  }
  if (
    !Number.isSafeInteger(value?.session_id) ||
    value.session_id <= 0 ||
    !LEVELS.some((item) => item.difficulty === value.difficulty) ||
    !Array.isArray(value.actions) ||
    value.actions.length > MAX_ACTIONS
  )
    return null;
  return value;
}

// The page is keyed by account. An unfinished prefix is resumable, while a
// complete clear has to survive reloads until its receipt is verified.
export function useAcesUpSessions(userId, post, onSettled, host = window) {
  const { t } = useTranslation();
  const key = `acesup:v1:${userId}`;
  const prefix = `game-replay:v1:${userId}:acesup:`;
  const [draft, setDraft] = useState(null);
  const [generation, setGeneration] = useState(0);
  const currentGeneration = useRef(0);
  const [storageWarning, setStorageWarning] = useState(false);
  const [pending, setPending] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const mounted = useRef(false);
  const sending = useRef(false);
  const active = useRef(null);
  const store = useRef(null);

  useEffect(() => {
    mounted.current = true;
    function sync(event) {
      if (event?.key && event.key !== key && !event.key.startsWith(prefix))
        return;
      if (!event?.key || event.key === key) {
        try {
          setDraft(readDraft(host, key));
        } catch {
          setStorageWarning(true);
        }
      }
      // Retire stale input handlers, including an in-flight resume, if
      // another tab changed the draft or submitted the same game.
      if (
        event &&
        (!event.key ||
          event.key === key ||
          (event.newValue && event.key === prefix + active.current?.id))
      ) {
        active.current = null;
        setGeneration(++currentGeneration.current);
      }
      if (event?.key === key) return;
      // A different tab can remove a replay from disk. A fresh store drops
      // the previous snapshot of that record from the in-memory cache too.
      store.current = createReplayStore(
        () => host.localStorage,
        userId,
        'acesup',
      );
      const loaded = store.current.list();
      if (!loaded.ok) setStorageWarning(true);
      setPending(
        loaded.value.filter((r) => r.sessionId !== active.current?.id),
      );
    }
    sync();
    host.addEventListener('storage', sync);
    return () => {
      mounted.current = false;
      host.removeEventListener('storage', sync);
    };
  }, [host, key, prefix, userId]);

  function saveDraft({ session_id, difficulty, actions }, refresh = false) {
    if (generation !== currentGeneration.current) return false;
    const next = { session_id, difficulty, actions };
    try {
      if (readDraft(host, key)?.session_id > session_id) return false;
      host.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setStorageWarning(true);
    }
    if (refresh) setDraft(next);
    return true;
  }

  function clearDraft(id) {
    try {
      if (readDraft(host, key)?.session_id === id)
        host.localStorage.removeItem(key);
    } catch {
      setStorageWarning(true);
    }
    setDraft((current) => (current?.session_id === id ? null : current));
  }

  function release() {
    active.current = null;
    const loaded = store.current.list();
    if (!loaded.ok) setStorageWarning(true);
    setPending(loaded.value);
  }

  const replay = {
    pending,
    busy,
    message,
    release,
    hasPending: () => store.current.list().value.length > 0,
    beginSession(id) {
      active.current = { id, startedAt: Date.now() };
      setMessage('');
    },
    async send(payload) {
      if (!mounted.current || generation !== currentGeneration.current)
        return { network: true };
      if (
        active.current?.id === payload.session_id &&
        !store.current.save(payload, active.current.startedAt).ok
      ) {
        setStorageWarning(true);
      }
      // A malformed success flag or missing body gives no evidence that
      // the server accepted or rejected this clear. Keep it retryable.
      try {
        const { data: body } = await post(payload);
        if (body?.success === true) return { data: body.data };
        if (body?.success === false && typeof body.message === 'string')
          return { error: body.message };
      } catch (error) {
        const status = error?.response?.status;
        if (status === 429)
          return { limited: true, error: t('操作太快了，请稍后再试') };
        if (status === 401)
          return { auth: true, error: t('登录已过期，请重新登录') };
        const message = error?.response?.data?.message;
        if (typeof message === 'string')
          return { error: message, network: !status || status >= 500 };
      }
      return { network: true };
    },
    complete(id, settled) {
      if (!mounted.current || generation !== currentGeneration.current) return;
      if (!store.current.remove(id).ok) setStorageWarning(true);
      if (settled) clearDraft(id);
      if (active.current?.id === id) active.current = null;
      setPending((records) => records.filter((r) => r.sessionId !== id));
    },
    async retry(record) {
      if (sending.current || !pending.includes(record)) return;
      sending.current = true;
      setBusy(true);
      try {
        const response = await submitClear(
          replay,
          record.payload,
          record.payload.difficulty,
        );
        if (!mounted.current || generation !== currentGeneration.current)
          return;
        if (response.data) {
          onSettled(response.data);
          setMessage(t('上次对局已结算，奖励和余额已更新'));
        } else setMessage(response.error || t('games.acesup.retry'));
      } catch {
        if (mounted.current) setMessage(t('games.acesup.retry'));
      } finally {
        sending.current = false;
        if (mounted.current) setBusy(false);
      }
    },
  };
  return { draft, saveDraft, clearDraft, storageWarning, generation, replay };
}
