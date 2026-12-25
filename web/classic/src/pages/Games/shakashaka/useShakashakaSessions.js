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

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { REPLAY_TTL_MS } from '../common/gameStorage';
import { verify, validPuzzle } from './engine';
import { draftSession, validMarks, readShakashakaRecord } from './draft';

import { useMounted } from '../common/usePuzzleStorage';
export { useMounted };

// The parent is keyed by account. A revision retires the old board, its
// input handlers and outstanding requests when another tab takes over.
export function useShakashakaSessions(
  userId,
  { readState, start, finish, onSettled },
  host = window,
) {
  const { t } = useTranslation();
  const key = `shakashaka:v1:${userId}`;
  const prefix = `game-replay:v1:${userId}:shakashaka:`;
  const mounted = useMounted();
  const active = useRef(null);
  const volatile = useRef(null);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const [revision, setRevision] = useState(0);
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState([]);

  const owner = useRef(userId);
  useLayoutEffect(() => {
    if (owner.current === userId) return;
    owner.current = userId;
    active.current = null;
    volatile.current = null;
    inFlight.current = false;
    setWarning(false);
    setMessage('');
    setPending([]);
    setResumeId(null);
    setBusy(false);
    setChecking(true);
    setRevision(++generation.current);
  }, [userId]);

  const invalidate = useCallback(() => {
    active.current = null;
    setWarning(true);
    setChecking(true);
    setRevision(++generation.current);
  }, []);

  const read = useCallback(
    (name) => {
      const record = readShakashakaRecord(host, name, userId);
      if (record.invalid) setWarning(true);
      return record;
    },
    [host, userId],
  );

  const refresh = useCallback(() => {
    // Rebuild from disk so a removal in another tab also removes the pending
    // button here. Only a failed local write needs an in-memory fallback.
    const records = [];
    try {
      const storage = host.localStorage;
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i);
        if (!name?.startsWith(prefix)) continue;
        const record = read(name);
        if (record.value) records.push(record);
      }
    } catch {
      setWarning(true);
    }
    const memory = volatile.current;
    if (memory) {
      if (
        memory.value.expiresAt <= Date.now() ||
        records.some((r) => r.value.sessionId === memory.value.sessionId)
      )
        volatile.current = null;
      else records.push(memory);
    }
    // A different round's receipt must never close the active board.
    const waiting = active.current ? [] : records;
    setPending(waiting.sort((a, b) => a.value.savedAt - b.value.savedAt));
    return waiting.length > 0;
  }, [host, prefix, read]);

  useEffect(() => {
    const sync = (event) => {
      const name = event.key;
      if (name !== null && name !== key && !name.startsWith(prefix)) return;
      if (name === null || name === prefix + volatile.current?.value.sessionId)
        volatile.current = null;
      const round = active.current;
      if (round) {
        if ((name === key || name === null) && read(key).raw !== round.snapshot)
          invalidate();
        else if (
          (name === prefix + round.id || name === null) &&
          read(prefix + round.id).raw !== (round.replay?.raw ?? null)
        )
          invalidate();
      } else if (name === key || name === null) {
        const saved = read(key);
        if (saved.invalid || draftSession(saved.value) !== resumeId) {
          setChecking(true);
          setRevision(++generation.current);
        }
      }
      if (!active.current && (round || name !== key)) refresh();
    };
    host.addEventListener('storage', sync);
    read(key);
    refresh();
    return () => host.removeEventListener('storage', sync);
  }, [host, key, prefix, read, refresh, invalidate, resumeId]);

  // Server state is authoritative, including after a reload without storage.
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    readState(signal)
      .then(({ data, error }) => {
        if (
          signal.aborted ||
          !mounted.current ||
          active.current ||
          generation.current !== revision
        )
          return;
        const current = data?.session;
        if (current === null || (draftSession(current) && validPuzzle(current)))
          setResumeId(draftSession(current));
        else setMessage(error || t('games.shakashaka.invalid'));
      })
      .catch(() => {
        if (
          mounted.current &&
          !signal.aborted &&
          generation.current === revision
        )
          setMessage(t('games.shakashaka.invalid'));
      })
      .finally(() => {
        if (
          mounted.current &&
          !signal.aborted &&
          generation.current === revision
        )
          setChecking(false);
      });
    return () => request.abort();
  }, [revision, readState, t, mounted]);

  const current = useCallback(
    () =>
      mounted.current &&
      userId === owner.current &&
      Number.isSafeInteger(userId) &&
      userId > 0 &&
      generation.current === revision,
    [mounted, revision, userId],
  );
  // Keep locks short. Never hold a browser lock during a network request.
  const persist = useCallback(
    async (change) => {
      const run = () => {
        if (!current()) return false;
        try {
          return change();
        } catch {
          setWarning(true);
          return false;
        }
      };
      try {
        const locks = host.navigator?.locks;
        return locks?.request ? await locks.request(key, run) : run();
      } catch {
        if (current()) setWarning(true);
        return run();
      }
    },
    [key, host, current],
  );

  const saveDraft = useCallback(
    (id, { marks }) => {
      const round = active.current;
      if (
        !current() ||
        round?.id !== id ||
        round.replay ||
        !validMarks(round.puzzle, marks)
      )
        return;
      const { size, walls } = round.puzzle;
      const board = walls.join(',');
      const next = { session_id: id, size, board, marks };
      round.latest = next;
      persist(() => {
        if (active.current !== round || round.latest !== next || round.replay)
          return;
        const saved = read(key);
        if (saved.raw === undefined) return;
        if (saved.raw !== round.snapshot || read(prefix + id).value) {
          invalidate();
          refresh();
          return;
        }
        if (draftSession(saved.value) > id) return setWarning(true);
        if (
          saved.value?.session_id === id &&
          saved.value.board === board &&
          JSON.stringify(saved.value.marks) === JSON.stringify(marks)
        )
          return;
        const raw = JSON.stringify({ ...next, savedAt: Date.now() });
        host.localStorage.setItem(key, raw);
        round.snapshot = raw;
      });
    },
    [current, persist, read, key, host, invalidate, prefix, refresh],
  );

  const open = async (level) => {
    const changed = { error: t('games.shakashaka.storage') };
    if (
      !current() ||
      active.current ||
      inFlight.current ||
      checking ||
      refresh()
    )
      return { error: t('games.shakashaka.pending') };
    const saved = read(key);
    inFlight.current = true;
    try {
      setMessage('');
      const response = await readState();
      if (!current()) return changed;
      if (response.error) return response;
      const session = response.data?.session;
      if (session !== null && (!draftSession(session) || !validPuzzle(session)))
        return { error: t('games.shakashaka.invalid') };
      const id = draftSession(session);
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return { error: t('games.shakashaka.expired') };
      if (read(key).raw !== saved.raw || refresh()) return changed;
      const result =
        level === undefined
          ? { data: session, draft: saved.value }
          : await start(level);
      if (!current()) return changed;
      if (result.error) return result;
      const puzzle = result.data;
      if (
        !draftSession(puzzle) ||
        !validPuzzle(puzzle) ||
        (level !== undefined && puzzle.level !== level)
      )
        return { error: t('games.shakashaka.invalid') };
      if (read(key).raw !== saved.raw || refresh()) {
        invalidate();
        return changed;
      }
      active.current = {
        id: puzzle.session_id,
        puzzle,
        snapshot: saved.raw,
        startedAt: Date.now(),
      };
      setResumeId(puzzle.session_id);
      return result;
    } finally {
      if (owner.current === userId) inFlight.current = false;
    }
  };

  const submit = async (payload, recovering) => {
    const id = draftSession(payload);
    const name = prefix + id;
    const round = active.current;
    const uncertain = { network: true, error: t('games.shakashaka.pending') };
    if (
      !current() ||
      inFlight.current ||
      (recovering ? !!round : round?.id !== id)
    )
      return uncertain;
    if (
      round &&
      (payload.level !== round.puzzle.level ||
        payload.size !== round.puzzle.size ||
        !validMarks(round.puzzle, payload.marks) ||
        !verify(round.puzzle, payload.marks))
    )
      return uncertain;
    inFlight.current = true;
    setBusy(true);
    let replay = recovering || round.replay;
    let snapshot;
    try {
      const prepared = await persist(() => {
        const draft = read(key);
        snapshot = draft.raw;
        const before = read(name);
        // Access may have recovered after a memory-only submission. An
        // empty key is safe to retry, an unseen replacement is not.
        if (
          replay &&
          replay === volatile.current &&
          replay.raw === undefined &&
          before.raw === null
        )
          replay.raw = null;
        if (round && round.snapshot === undefined && snapshot === null)
          round.snapshot = null;
        if (recovering && recovering.value.expiresAt <= Date.now()) {
          refresh();
          return false;
        }
        if (
          (round && snapshot !== round.snapshot) ||
          (replay ? before.raw !== replay.raw : before.value)
        ) {
          invalidate();
          refresh();
          return false;
        }
        if (replay) return true;
        const now = Date.now();
        const value = {
          version: 1,
          userId,
          game: 'shakashaka',
          sessionId: id,
          startedAt: round.startedAt,
          savedAt: now,
          expiresAt: round.startedAt + REPLAY_TTL_MS,
          payload: {
            session_id: id,
            level: round.puzzle.level,
            size: round.puzzle.size,
            walls: round.puzzle.walls,
            marks: payload.marks,
          },
        };
        const raw = JSON.stringify(value);
        try {
          if (before.raw !== undefined) host.localStorage.setItem(name, raw);
          replay = { raw: before.raw === undefined ? undefined : raw, value };
        } catch {
          setWarning(true);
          replay = { raw: before.raw, value };
        }
        if (replay.raw !== raw) volatile.current = replay;
        round.replay = replay;
        return true;
      });
      if (!prepared || !current()) return uncertain;
      const { session_id, level, size, marks } = replay.value.payload;
      const response = await finish({ session_id, level, size, marks });
      if (!current()) return uncertain;
      if (response.network || response.auth || response.limited)
        return { ...response, network: true };
      const data = response.data;
      if (
        data
          ? !validReceipt(data, payload)
          : typeof response.error !== 'string' || !response.error
      )
        return uncertain;

      const completed = await persist(() => {
        const draft = read(key);
        if (read(name).raw !== replay.raw || draft.raw !== snapshot) {
          invalidate();
          refresh();
          return false;
        }
        try {
          if (volatile.current === replay) volatile.current = null;
          else host.localStorage.removeItem(name);
          if (
            data &&
            draftSession(draft.value) === id &&
            (!draft.value.savedAt ||
              draft.value.savedAt <= replay.value.savedAt) &&
            read(key).raw === snapshot
          )
            host.localStorage.removeItem(key);
        } catch {
          setWarning(true);
        }
        if (round) round.replay = null;
        if (data) {
          active.current = null;
          setResumeId((previous) => (previous === id ? null : previous));
        }
        refresh();
        return true;
      });
      if (!completed || !current()) return uncertain;
      if (data) onSettled?.(data);
      return response;
    } catch {
      return uncertain;
    } finally {
      if (owner.current === userId) {
        inFlight.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  };

  return {
    revision,
    warning,
    pending,
    message,
    resumeId,
    blocked: checking || busy || pending.length > 0,
    busy,
    open,
    saveDraft,
    submit,
    async retry(record) {
      if (!current() || inFlight.current || !pending.includes(record)) return;
      const response = await submit(record.value.payload, record);
      if (current())
        setMessage(
          response.data
            ? t('上次对局已结算，奖励和余额已更新')
            : response.error || t('games.shakashaka.pending'),
        );
    },
    async leave() {
      if (!current() || inFlight.current) return;
      // Finish an already queued edit before exposing Resume.
      const round = active.current;
      if (round) {
        setBusy(true);
        await persist(() => {
          if (active.current === round) active.current = null;
        });
        if (mounted.current && owner.current === userId) setBusy(false);
      }
      if (!current()) return;
      refresh();
    },
  };
}

function validReceipt(data, payload) {
  return (
    data.session_id === payload.session_id &&
    Number.isInteger(data.score) &&
    data.score === payload.level &&
    Number.isFinite(data.reward) &&
    data.reward >= 0 &&
    Number.isFinite(data.balance) &&
    Number.isSafeInteger(data.best_score) &&
    Number.isSafeInteger(data.free_daily_limit) &&
    Number.isFinite(data.progress?.seconds_today) &&
    Array.isArray(data.rule?.tiers) &&
    data.rule.tiers.every(
      (tier) => Number.isInteger(tier?.score) && Number.isFinite(tier.coins),
    )
  );
}
