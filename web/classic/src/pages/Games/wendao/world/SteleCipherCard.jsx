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
import { Droplet, Flame, Gem, Leaf, Mountain } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './stele_cipher.css';

const glyphs = [Gem, Leaf, Droplet, Flame, Mountain];
const slots = [0, 1, 2, 3];

function validRunes(runes) {
  return (
    Array.isArray(runes) &&
    runes.length === 4 &&
    new Set(runes).size === 4 &&
    runes.every((e) => Number.isInteger(e) && e >= 0 && e < glyphs.length)
  );
}

function validBoard({
  attempts,
  done,
  solved,
  answer,
  reward,
  solves,
  milestones,
  full,
}) {
  if (
    (full !== undefined && typeof full !== 'boolean') ||
    !Array.isArray(attempts) ||
    attempts.length > 4 ||
    !attempts.every(
      (row, i) =>
        validRunes(row?.guess) &&
        Number.isInteger(row.bulls) &&
        row.bulls >= 0 &&
        Number.isInteger(row.cows) &&
        row.cows >= 0 &&
        [3, 4].includes(row.bulls + row.cows) &&
        !(row.bulls === 3 && row.cows === 1) &&
        (row.bulls !== 4 || i === attempts.length - 1),
    ) ||
    !Number.isInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) => m?.at === [3, 10, 25][i] && m.lit === solves >= m.at,
    ) ||
    solved !== (attempts.at(-1)?.bulls === 4) ||
    done !== (solved || attempts.length === 4)
  )
    return false;
  if (!done) return true;
  return (
    validRunes(answer) &&
    attempts.every(({ guess, bulls, cows }) => {
      const exact = guess.filter((e, i) => answer[i] === e).length;
      const present = guess.filter((e) => answer.includes(e)).length;
      return bulls === exact && cows === present - exact;
    }) &&
    reward?.gain != null &&
    typeof reward.gain === 'object' &&
    !Array.isArray(reward.gain) &&
    reward.bonus_pct === (solved ? [70, 70, 35, 0][attempts.length - 1] : 0) &&
    [
      reward.gain.stone ?? 0,
      reward.gain.herb ?? 0,
      reward.gain.ore ?? 0,
      reward.essence,
    ].every((n) => Number.isInteger(n) && n >= 0)
  );
}

function Runes({ values, label }) {
  const { t } = useTranslation();
  return (
    <div className='wd-stele-runes' role='group' aria-label={label}>
      {slots.map((i) => {
        const element = values[i];
        const Glyph = glyphs[element];
        return (
          <span key={i} data-element={element}>
            {Glyph ? (
              <>
                <Glyph size={20} aria-hidden='true' />
                {t(`wendao.steleCipher.element.${element}`)}
              </>
            ) : (
              <b>{i + 1}</b>
            )}
          </span>
        );
      })}
    </div>
  );
}

// 日期或已确认的步数变化才更换输入盘。断网、满仓和心跳不会丢失当前顺序。
const SteleInput = React.memo(function SteleInput({
  day,
  step,
  full,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const [guess, setGuess] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const locked = busy || submitting || !act;
  const ready = guess.length === 4 && !full;

  const submit = async () => {
    if (locked || !ready || pending.current) return;
    pending.current = true;
    setSubmitting(true);
    try {
      // 同日同一步的相同顺序可原样重试，换序或服务端确认进度后使用新编号。
      await act('stele_cipher', {
        expected_day: day,
        guess,
        request_id: `stele:${day}:${step}:${guess.join('')}`,
      });
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className='wd-stele-input'>
      <Runes values={guess} label={t('wendao.steleCipher.current')} />
      <div
        className='wd-stele-options'
        role='group'
        aria-label={t('wendao.steleCipher.pick')}
      >
        {glyphs.map((Glyph, element) => {
          const used = guess.includes(element);
          return (
            <button
              type='button'
              key={element}
              data-element={element}
              aria-pressed={used}
              disabled={locked || used || guess.length === 4}
              onClick={() => {
                if (locked || pending.current) return;
                setGuess((old) =>
                  old.length < 4 && !old.includes(element)
                    ? [...old, element]
                    : old,
                );
              }}
            >
              <Glyph size={19} aria-hidden='true' />
              {t(`wendao.steleCipher.element.${element}`)}
            </button>
          );
        })}
      </div>
      {full && <small role='status'>{t('wendao.steleCipher.full')}</small>}
      <div className='wd-stele-actions'>
        <button
          type='button'
          disabled={locked || !guess.length}
          onClick={() => {
            if (!locked && !pending.current) setGuess([]);
          }}
        >
          {t('wendao.steleCipher.reset')}
        </button>
        <button type='button' disabled={locked || !ready} onClick={submit}>
          {t('wendao.steleCipher.submit', { n: guess.length })}
        </button>
      </div>
    </div>
  );
});

function SteleReport({ view }) {
  const { t } = useTranslation();
  const { reward, solved, answer } = view;
  const tier = !solved
    ? t('wendao.steleCipher.consolation')
    : reward.bonus_pct === 70
      ? t('wendao.steleCipher.grand')
      : reward.bonus_pct === 35
        ? t('wendao.steleCipher.fine')
        : t('wendao.steleCipher.base');
  return (
    <div className='wd-stele-report' role='status'>
      <Runes values={answer} label={t('wendao.steleCipher.answer')} />
      <strong>
        {tier}
        {reward.bonus_pct > 0 && ` +${reward.bonus_pct}%`}
      </strong>
      <p>
        {t('wendao.steleCipher.reward', {
          stone: reward.gain.stone ?? 0,
          herb: reward.gain.herb ?? 0,
          ore: reward.gain.ore ?? 0,
          essence: reward.essence,
        })}
      </p>
      {reward.capped && <small>{t('wendao.steleCipher.capped')}</small>}
    </div>
  );
}

const SteleCipherCard = React.memo(function SteleCipherCard({
  view,
  act,
  busy = false,
  onRefresh,
}) {
  const { t } = useTranslation();
  const day = view?.day;
  const start = typeof day === 'string' ? Date.parse(day) : NaN;
  const validDay =
    Number.isFinite(start) &&
    new Date(start).toISOString().slice(0, 10) === day;
  const stale = useWendaoNow(
    (now) => validDay && (now < start / 1000 || now >= start / 1000 + 86400),
  );
  const refreshedDay = useRef(null);
  useEffect(() => {
    if (!stale || !onRefresh) {
      refreshedDay.current = null;
      return;
    }
    if (busy || refreshedDay.current === day) return;
    refreshedDay.current = day;
    onRefresh({ summary: true });
  }, [stale, day, busy, onRefresh]);

  if (!validDay || !validBoard(view)) return null;

  const title = t('wendao.steleCipher.title');
  if (stale) {
    return (
      <section className='wd-stele' aria-label={title}>
        <button
          type='button'
          className='wd-stele-refresh'
          disabled={busy || !onRefresh}
          onClick={() => onRefresh?.({ summary: true })}
        >
          {t('wendao.steleCipher.refresh')}
        </button>
      </section>
    );
  }

  const { done, solved, attempts, milestones, solves } = view;
  const step = attempts.length + 1;
  return (
    <section className='wd-stele' aria-label={title}>
      <header>
        <h3>{title}</h3>
        <span>
          {!done
            ? t('wendao.steleCipher.daily')
            : solved
              ? t('wendao.steleCipher.solved', { n: attempts.length })
              : t('wendao.steleCipher.failed')}
        </span>
      </header>
      <div className='wd-stele-body'>
        <div className='wd-stele-tablet'>
          <strong className='wd-stele-caption'>
            {done
              ? t('wendao.steleCipher.answer')
              : t('wendao.steleCipher.try', { n: step })}
          </strong>
          {done ? (
            <SteleReport view={view} />
          ) : (
            <SteleInput
              key={`${day}:${step}`}
              day={day}
              step={step}
              full={view.full}
              busy={busy}
              act={act}
            />
          )}
          {!done && view.full && onRefresh && (
            <button
              type='button'
              className='wd-stele-refresh'
              disabled={busy}
              onClick={() => onRefresh({ summary: true })}
            >
              {t('wendao.steleCipher.refresh')}
            </button>
          )}
        </div>
        <div className='wd-stele-log'>
          {!done && <p>{t('wendao.steleCipher.rule')}</p>}
          <div className='wd-stele-legend'>
            <span className='wd-stele-gold'>
              ◆ {t('wendao.steleCipher.bullsHint')}
            </span>
            <span className='wd-stele-jade'>
              ● {t('wendao.steleCipher.cowsHint')}
            </span>
          </div>
          <ol aria-label={t('wendao.steleCipher.history')} aria-live='polite'>
            {attempts.map(({ guess, bulls, cows }, i) => (
              <li key={i}>
                <b>{i + 1}</b>
                <Runes
                  values={guess}
                  label={t('wendao.steleCipher.try', { n: i + 1 })}
                />
                <div className='wd-stele-marks'>
                  <span className='wd-stele-gold'>
                    ◆ {t('wendao.steleCipher.bulls', { n: bulls })}
                  </span>
                  <span className='wd-stele-jade'>
                    ● {t('wendao.steleCipher.cows', { n: cows })}
                  </span>
                </div>
              </li>
            ))}
          </ol>
          {!attempts.length && (
            <p className='wd-stele-tip'>{t('wendao.steleCipher.tip')}</p>
          )}
          {!done && <p>{t('wendao.steleCipher.bonusRule')}</p>}
        </div>
      </div>
      <div className='wd-stele-seals'>
        <span>{t('wendao.steleCipher.progress', { n: solves })}</span>
        {milestones.map(({ at, lit }) => (
          <b
            key={at}
            role='img'
            className={lit ? 'is-lit' : ''}
            aria-label={
              lit
                ? t('wendao.steleCipher.lit', { n: at })
                : t('wendao.steleCipher.locked', { n: at })
            }
          >
            {lit ? '◆' : '◇'} {at}
          </b>
        ))}
      </div>
    </section>
  );
});

export default SteleCipherCard;
