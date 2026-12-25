import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './spar_bounty.css';

const MOVES = [0, 1, 2];
const validMove = (move) => MOVES.includes(move);
const validDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day || '');

const OMENS = ['ember', 'jade', 'star'];
const PORTRAITS = {
  sword: '⚔',
  thunder: 'ϟ',
  pill: '◉',
  talisman: '◇',
  wind: '≋',
};

function validResult(result, day) {
  if (
    result?.day !== day ||
    !Array.isArray(result.moves) ||
    result.moves.length !== 3 ||
    !Array.isArray(result.friend_moves) ||
    result.friend_moves.length !== 3 ||
    !Array.isArray(result.rounds) ||
    result.rounds.length !== 3 ||
    !Number.isFinite(result.exp) ||
    result.exp < 0 ||
    !result.reward ||
    ![result.reward.stone ?? 0, result.reward.herb ?? 0].every(
      (amount) => Number.isInteger(amount) && amount >= 0,
    )
  ) {
    return false;
  }
  let wins = 0;
  for (const [i, round] of result.rounds.entries()) {
    if (
      !validMove(round?.player_move) ||
      !validMove(round?.friend_move) ||
      round.player_move !== result.moves[i] ||
      round.friend_move !== result.friend_moves[i] ||
      !['win', 'loss', 'draw'].includes(round.result)
    ) {
      return false;
    }
    if (round.result === 'win') wins++;
  }
  const outcome = ['participation', 'participation', 'small', 'grand'][wins];
  return wins === result.wins && result.outcome === outcome;
}

// 换日、过期或收到结算时直接卸载选择器，迟到的旧请求只能释放自己的提交锁。
function SparBountyPicker({ day, omens, act, busy }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([null, null, null]);
  const submitting = useRef(false);
  const ready = !busy && moves.every(validMove);
  const choose = (round, move) => {
    if (busy || submitting.current) return;
    setMoves((current) => {
      const next = current.slice();
      next[round] = move;
      return next;
    });
  };
  const submit = async () => {
    if (!ready || submitting.current) return;
    submitting.current = true;
    try {
      await act('spar_bounty', { moves: moves.slice(), expected_day: day });
    } finally {
      submitting.current = false;
    }
  };

  return (
    <>
      <div
        className='df-spar-rounds'
        role='group'
        aria-label={t('wendao.sparBounty.choose')}
      >
        {omens.map((omen, round) => (
          <div className='df-spar-round' key={`${day}-${round}`}>
            <div className='df-spar-omen'>
              <small>{t('wendao.sparBounty.round', { n: round + 1 })}</small>
              <strong>{t(`wendao.sparBounty.omen.${omen}`)}</strong>
            </div>
            <div
              className='df-spar-options'
              role='group'
              aria-label={t('wendao.sparBounty.round', { n: round + 1 })}
            >
              {MOVES.map((move) => (
                <button
                  key={move}
                  type='button'
                  className={moves[round] === move ? 'is-selected' : ''}
                  aria-pressed={moves[round] === move}
                  disabled={busy}
                  onClick={() => choose(round, move)}
                >
                  {t(`wendao.sparBounty.move.${move}`)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        type='button'
        className='df-spar-submit'
        disabled={!ready}
        onClick={submit}
      >
        {t('wendao.sparBounty.submit')}
      </button>
    </>
  );
}

function SparBountyCard({ view, act, busy = false, onRefresh }) {
  const { t } = useTranslation();
  const day = view?.day;
  const startAt = validDay(day) ? Date.parse(`${day}T00:00:00Z`) / 1000 : NaN;
  const stale = useWendaoNow(
    (now) =>
      Number.isFinite(startAt) && (now < startAt || now >= startAt + 86400),
  );

  useEffect(() => {
    if (stale && !busy) onRefresh?.();
  }, [busy, onRefresh, stale]);

  if (
    !act ||
    stale ||
    !Number.isFinite(startAt) ||
    new Date(startAt * 1000).toISOString().slice(0, 10) !== day ||
    !Object.hasOwn(PORTRAITS, view.style) ||
    !Array.isArray(view.omens) ||
    view.omens.length !== 3 ||
    !view.omens.every((omen) => OMENS.includes(omen)) ||
    typeof view.claimed !== 'boolean' ||
    (view.claimed && !validResult(view.result, day))
  ) {
    return null;
  }

  return (
    <section className='df-spar' aria-label={t('wendao.sparBounty.title')}>
      <header className='df-spar-head'>
        <div className='df-spar-portrait' aria-hidden='true'>
          {PORTRAITS[view.style]}
        </div>
        <div>
          <h4>{t('wendao.sparBounty.title')}</h4>
          <p>
            {t('wendao.sparBounty.friend', {
              style: t(`wendao.sparBounty.style.${view.style}`),
            })}
          </p>
        </div>
        <span className='df-spar-wins'>
          {t('wendao.sparBounty.wins', { n: Number(view.wins) || 0 })}
        </span>
      </header>
      <p className='df-spar-lead'>{t('wendao.sparBounty.intro')}</p>
      <div className='df-spar-legend' role='note'>
        <strong>{t('wendao.sparBounty.legend')}</strong>
        <span>{t('wendao.sparBounty.legend.strong')}</span>
        <span>{t('wendao.sparBounty.legend.guard')}</span>
        <span>{t('wendao.sparBounty.legend.break')}</span>
      </div>
      {!view.claimed ? (
        <SparBountyPicker
          key={day}
          day={day}
          omens={view.omens}
          act={act}
          busy={busy}
        />
      ) : (
        <div className='df-spar-result' role='status' aria-live='polite'>
          <strong>
            {t(`wendao.sparBounty.result.${view.result.outcome}`)}
          </strong>
          <span>
            {t('wendao.sparBounty.roundWins', { wins: view.result.wins })}
          </span>
          <div className='df-spar-replay'>
            {view.result.rounds.map((round, index) => (
              <div
                className='df-spar-replay-row'
                key={`${day}-result-${index}`}
              >
                <span>{t('wendao.sparBounty.round', { n: index + 1 })}</span>
                <span>{t(`wendao.sparBounty.move.${round.player_move}`)}</span>
                <span>{t(`wendao.sparBounty.move.${round.friend_move}`)}</span>
                <b className={`is-${round.result}`}>
                  {t(`wendao.sparBounty.roundResult.${round.result}`)}
                </b>
              </div>
            ))}
          </div>
          <p>
            {t('wendao.sparBounty.reward', {
              exp: view.result.exp.toLocaleString(undefined, {
                maximumSignificantDigits: 4,
              }),
              stone: view.result.reward?.stone || 0,
              herb: view.result.reward?.herb || 0,
            })}
          </p>
        </div>
      )}
    </section>
  );
}

export default React.memo(SparBountyCard);
