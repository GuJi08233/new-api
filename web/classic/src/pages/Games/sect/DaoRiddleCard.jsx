import React from 'react';
import { useTranslation } from 'react-i18next';
import './dao_riddle.css';

// 论道台取 UTC 零时，和按游戏中心时区刷新的每日功课各自换日。
export function expiredRiddleReset(day, now) {
  if (!day) return 0;
  const reset = Date.parse(day) / 1000 + 86400;
  return now >= reset ? reset : 0;
}

export default function DaoRiddleCard({ sect, now, busy, act }) {
  const { t, i18n } = useTranslation();
  const riddle = sect?.dao_riddle;
  if (!riddle?.key || !riddle.day || expiredRiddleReset(riddle.day, now)) {
    return null;
  }

  const {
    day,
    key,
    streak,
    answered,
    choice,
    correct_choice,
    gain,
    explanation,
  } = riddle;
  const correct = answered && choice === correct_choice;
  const disabled = busy || answered;
  const question = t(`wendao.riddle.${key}.question`);

  return (
    <section className='sc-riddle' aria-label={t('wendao.riddle.title')}>
      <div className='sc-riddle-head'>
        <div>
          <h4>{t('wendao.riddle.title')}</h4>
          <p>{t('wendao.riddle.hint')}</p>
        </div>
        <strong className='sc-riddle-seal'>
          {t('wendao.riddle.streak', { n: streak })}
        </strong>
      </div>
      <p className='sc-riddle-scroll'>{question}</p>
      <div className='sc-riddle-choices' role='group' aria-label={question}>
        {[0, 1, 2].map((index) => {
          const right = answered && index === correct_choice;
          const missed = answered && index === choice && !right;
          return (
            <button
              type='button'
              key={index}
              className={right ? 'is-correct' : missed ? 'is-wrong' : ''}
              disabled={disabled}
              onClick={() => {
                // 宗门 act 通过 gamePostOnce 添加 request_id，断网重发复用同一张收据。
                if (!disabled)
                  act('dao_riddle', { choice: index, expected_day: day });
              }}
            >
              <span className='sc-riddle-letter' aria-hidden='true'>
                {right ? '✓' : missed ? '×' : 'ABC'[index]}
              </span>
              <span>
                {t(`wendao.riddle.${key}.choice${index}`)}
                {right && <small>{t('wendao.riddle.rightChoice')}</small>}
                {missed && <small>{t('wendao.riddle.yourChoice')}</small>}
              </span>
            </button>
          );
        })}
      </div>
      {answered && (
        <div className='sc-riddle-result' role='status'>
          <div className='sc-riddle-gift'>
            <strong>
              {correct ? t('wendao.riddle.correct') : t('wendao.riddle.wrong')}
            </strong>
            {gain?.stone > 0 && (
              <span>{t('wendao.riddle.stone', { n: gain.stone })}</span>
            )}
            {correct && (
              <span>
                {gain?.qi
                  ? t('wendao.riddle.qi', { n: gain.qi })
                  : t('wendao.riddle.full')}
              </span>
            )}
            {correct && streak === 3 && <b>{t('wendao.riddle.third')}</b>}
            {correct && streak === 7 && <b>{t('wendao.riddle.seventh')}</b>}
          </div>
          <p>
            <strong>{t('wendao.riddle.note')}</strong>
            {explanation?.[i18n.resolvedLanguage] || explanation?.en}
          </p>
        </div>
      )}
    </section>
  );
}
