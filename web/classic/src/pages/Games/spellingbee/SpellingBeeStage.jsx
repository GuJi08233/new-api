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

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StageMessage } from '../common/SideBox';
import { skillResultMessage } from '../common/skillRules';
import HiveBoard from './HiveBoard';

const path = '/api/game/spellingbee';

export function HiveProgress({ round, t }) {
  return (
    <div
      className='spellingbee-progress'
      role='group'
      aria-label={t('games.spellingbee.progress')}
    >
      {round.tiers.map(({ percent }, index) => {
        const reached = round.progress >= percent;
        return (
          <div className='spellingbee-progress-step' key={percent}>
            <div className='spellingbee-progress-bar'>
              <span style={{ width: reached ? '100%' : '0%' }} />
            </div>
            <span className={reached ? 'is-reached' : ''}>
              {t(`games.spellingbee.rank.${index}`)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function SpellingBeeStage({
  api,
  turnstile,
  symbol,
  onResult,
  children,
}) {
  const { t } = useTranslation();
  const [round, setRound] = useState(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const alive = useRef(true);
  const submitting = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (checked) return;
    let cancelled = false;
    api.gameGet(`${path}/state`, t).then(({ data, error }) => {
      if (cancelled) return;
      setRound(data?.session ?? null);
      setError(error || '');
      setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [api, checked, t]);

  const playing = round?.status === 'playing';
  const send = async (action) => {
    const start = action === 'start';
    if (submitting.current || (start ? !turnstile.ready : !playing)) return;
    if (action === 'guess' && draft.length < 4) {
      setError(t('games.spellingbee.tooShort'));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await api.gamePost(
        start
          ? api.withTurnstile(`${path}/start`, turnstile.take())
          : `${path}/${action}`,
        start
          ? {}
          : {
              session_id: round.session_id,
              version: round.version,
              ...(action === 'guess' ? { word: draft } : {}),
            },
        t,
      );
      if (!alive.current) return;
      let next = response.data;
      if (!next) {
        if (response.code?.startsWith('games.spellingbee.')) {
          setError(t(response.code, { defaultValue: response.error }));
          return;
        }
        setError(response.error);
        if (response.limited || response.auth || (start && !response.network))
          return;

        // The write may have succeeded, or another tab may hold a newer version.
        const query = start ? '' : `?session_id=${round.session_id}`;
        const restored = await api.gameGet(`${path}/state${query}`, t);
        if (!alive.current || !restored.data) return;
        next = restored.data.session;
        if (!next || (!start && next.version === round.version)) {
          if (!next && !start) setRound(null);
          return;
        }
        if (response.network) setError('');
      }
      setRound(next);
      setDraft('');
      if (next.result) {
        onResult(next.result, next.progress >= next.tiers.at(-1).percent);
      }
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const result = round?.result && skillResultMessage(round.result, t, symbol);
  const rank = round?.tiers.findIndex(
    ({ percent }) => percent === round.rank.percent,
  );
  const found = round?.found_words ?? [];

  return (
    <div className='games-stage spellingbee-stage' aria-busy={!checked || busy}>
      {checked && !round && (
        <div className='spellingbee-intro'>
          <div className='spellingbee-intro-hive' aria-hidden='true'>
            🐝
          </div>
          <h2>{t('games.spellingbee.title')}</h2>
          <p>{t('games.spellingbee.description')}</p>
        </div>
      )}
      {round && (
        <>
          <div className='spellingbee-scoreline'>
            <strong>{round.score}</strong>
            <span>{t('games.spellingbee.points')}</span>
            <em>{t(`games.spellingbee.rank.${rank}`)}</em>
          </div>
          <HiveProgress round={round} t={t} />
          {playing ? (
            <HiveBoard
              key={round.session_id}
              center={round.center_letter}
              outer={round.outer_letters}
              draft={draft}
              onLetter={(letter) => {
                setError('');
                setDraft((word) => (word.length < 24 ? word + letter : word));
              }}
              onDelete={() => {
                setError('');
                setDraft((word) => word.slice(0, -1));
              }}
              onSubmit={() => send('guess')}
              disabled={busy}
            />
          ) : (
            <div className='spellingbee-settled' aria-live='polite'>
              <h3>{t('games.spellingbee.settled')}</h3>
              {round.missing_pangrams?.length > 0 && (
                <p>
                  {t('games.spellingbee.missedPangrams', {
                    words: round.missing_pangrams.join(', ').toUpperCase(),
                  })}
                </p>
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <div className='spellingbee-error' role='alert'>
          {error}
        </div>
      )}
      {round && (
        <div className='spellingbee-found'>
          <h3>{t('games.spellingbee.found', { count: found.length })}</h3>
          <div className='spellingbee-found-list'>
            {found.map((word) => (
              <span
                key={word.word}
                className={word.pangram ? 'is-pangram' : ''}
              >
                {word.word.toUpperCase()}
                {word.pangram && <b>{t('games.spellingbee.pangramBadge')}</b>}
              </span>
            ))}
          </div>
        </div>
      )}
      {result && (
        <StageMessage kind={result.kind} note={result.note}>
          {result.text}
        </StageMessage>
      )}
      {playing ? (
        <button
          type='button'
          className='spellingbee-finish'
          onClick={() => send('finish')}
          disabled={busy}
        >
          {t('games.spellingbee.finish')}
        </button>
      ) : (
        checked && (
          <>
            <button
              type='button'
              className='spellingbee-play'
              disabled={busy || !turnstile.ready}
              onClick={() => send('start')}
            >
              {round
                ? t('games.spellingbee.again')
                : t('games.spellingbee.start')}
            </button>
            {children}
          </>
        )
      )}
    </div>
  );
}
