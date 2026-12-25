import React from 'react';
import { useTranslation } from 'react-i18next';
import './tome_study.css';

const incense = (
  <svg className='sc-tome-art' viewBox='0 0 80 76' aria-hidden='true'>
    <circle cx='41' cy='37' r='31' fill='#d7a34a' opacity='.18' />
    <g strokeLinecap='round' strokeLinejoin='round'>
      <path d='M4 66h72M12 70h48' stroke='#b49057' />
      <path d='M12 48l39-6 15 12-40 7z' fill='#365960' />
      <path d='M26 61l40-7v5l-40 7z' fill='#f5e4bb' stroke='#876233' />
      <path d='M12 48v6l14 12v-5z' fill='#213e43' />
      <path d='M53 56v10l3-3 3 2V55' fill='#ae4430' />
      <g stroke='#856538' strokeWidth='2'>
        <path d='M25 39q-16-11-12 1l12 5m24-6q16-11 12 1l-12 5' fill='none' />
        <path d='M28 49l-3 6m21-6 3 4' />
        <path d='M20 36q-1 16 17 16t17-16z' fill='#39665c' />
        <path d='M19 36q18-12 36 0z' fill='#e7c27f' />
        <path d='M29 32l-3-14m11 13V15m8 17 3-13' />
      </g>
      <path d='M24 40q13 6 26 0M32 47h10' stroke='#ebce93' fill='none' />
      <path
        d='M37 11C43 6 31 7 39 1M49 15q-5-3 1-7'
        stroke='currentColor'
        opacity='.6'
        fill='none'
      />
    </g>
  </svg>
);

const TomeStudyPanel = React.memo(function TomeStudyPanel({
  study,
  expired,
  busy,
  act,
}) {
  const { t } = useTranslation();
  if (
    !study?.day ||
    !Array.isArray(study.milestones) ||
    !study.milestones.length
  ) {
    return null;
  }

  const {
    day,
    days = 0,
    total_level = 0,
    studied_today,
    note,
    stone = 0,
    exp = 0,
    milestones,
  } = study;
  const canStudy = !busy && !expired && total_level > 0 && !studied_today;
  const mastery = t('wendao.tomeStudy.mastery');

  return (
    <section className='sc-tome' aria-label={mastery}>
      {!expired && (
        <div className='sc-tome-daily'>
          {incense}
          <div className='sc-tome-copy'>
            <div className='sc-tome-heading'>
              <h5>{t('wendao.tomeStudy.title')}</h5>
              <span>{t('wendao.tomeStudy.days', { n: days })}</span>
            </div>
            <p>{t('wendao.tomeStudy.reset')}</p>
            <p className='sc-tome-gift'>
              {total_level === 0
                ? t('wendao.tomeStudy.empty')
                : studied_today
                  ? t('wendao.tomeStudy.received', {
                      stone,
                      exp: Number.isFinite(exp)
                        ? Number(exp.toPrecision(4))
                        : 0,
                    })
                  : t('wendao.tomeStudy.preview', { stone, exp })}
            </p>
          </div>
          <button
            type='button'
            disabled={!canStudy}
            onClick={() => {
              // 宗门 act 通过 gamePostOnce 统一签发并在断网重试时复用 request_id。
              if (canStudy) act('tome_study', { expected_day: day });
            }}
          >
            {studied_today
              ? t('wendao.tomeStudy.done')
              : t('wendao.tomeStudy.study')}
          </button>
          {studied_today && Number.isInteger(note) && note > 0 && note <= 7 && (
            <p className='sc-tome-note' role='status'>
              <strong>{t('wendao.tomeStudy.note')}</strong>
              {t(`wendao.tomeStudy.note${note}`)}
            </p>
          )}
        </div>
      )}

      <div className='sc-tome-heading'>
        <h5>{mastery}</h5>
        <span>{t('wendao.tomeStudy.total', { n: total_level })}</span>
      </div>
      <ol className='sc-tome-tiers'>
        {milestones.map(({ tier, required, claimed, claimable, reward }) => {
          const ready = !claimed && claimable && total_level >= required;
          const canClaim = !busy && ready;
          const seal = t(`wendao.tomeStudy.seal${tier}`);
          const action = claimed
            ? t('wendao.tomeStudy.claimed')
            : ready
              ? t('wendao.tomeStudy.claim')
              : t('wendao.tomeStudy.locked');
          const progress = Math.min(total_level, required);

          return (
            <li key={tier} className={claimed ? 'is-stamped' : ''}>
              <div>
                <div className='sc-tome-heading'>
                  <strong>{seal}</strong>
                  <span>
                    {progress} / {required}
                  </span>
                </div>
                <progress aria-label={seal} max={required} value={progress} />
                <p>{t('wendao.tomeStudy.gift', reward)}</p>
              </div>
              <button
                type='button'
                disabled={!canClaim}
                aria-label={`${action} · ${seal}`}
                onClick={() => {
                  if (canClaim) act('tome_milestone_claim', { tier });
                }}
              >
                {action}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
});

export default TomeStudyPanel;
