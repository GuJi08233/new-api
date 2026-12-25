import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import './alliance_wish.css';

const KINDS = ['stone', 'herb', 'aura'];

export default function AllianceWishPanel({
  wish,
  names,
  busy = false,
  onPublish,
  onBoost,
  onClaim,
  onRefresh,
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('stone');
  if (!wish) return null;

  const mine = wish.mine;
  const boostUsed = wish.boost_used ?? 0;
  const boostLimit = wish.boost_limit ?? 3;
  const required = wish.required || 2;
  const progress = Math.min(mine?.boosts || 0, required);
  const kinds = wish.kinds ?? KINDS;
  const publish = () => onPublish?.({ expected_day: wish.day, kind });
  const label = (value) => t(`wendao.allianceWish.kind.${value}`);

  return (
    <section
      className='sc-alliance-wish'
      aria-label={t('wendao.allianceWish.title')}
      data-testid='alliance-wish-panel'
    >
      <header className='sc-alliance-wish-head'>
        <div className='sc-alliance-wish-mark' aria-hidden='true'>
          <span>✦</span>
          <span>♡</span>
          <span>✦</span>
        </div>
        <div>
          <h4>{t('wendao.allianceWish.title')}</h4>
          <p>{t('wendao.allianceWish.subtitle')}</p>
        </div>
        {onRefresh && (
          <button
            type='button'
            className='sc-alliance-wish-refresh'
            disabled={busy}
            aria-label={t('wendao.allianceWish.refresh')}
            onClick={onRefresh}
          >
            ↻
          </button>
        )}
      </header>

      <div className='sc-alliance-wish-body'>
        <div className='sc-alliance-wish-mine'>
          <div className='sc-alliance-wish-section-head'>
            <strong>{t('wendao.allianceWish.mine')}</strong>
            <span className='sc-alliance-wish-badge'>
              {t('wendao.allianceWish.boostsLeft', {
                n: Math.max(boostLimit - boostUsed, 0),
              })}
            </span>
          </div>
          {!mine && wish.published ? (
            <p role='status'>
              {wish.claimed
                ? t('wendao.allianceWish.claimed')
                : t('wendao.allianceWish.published')}
            </p>
          ) : !mine ? (
            <div className='sc-alliance-wish-compose'>
              <p>{t('wendao.allianceWish.choose')}</p>
              <div
                className='sc-alliance-wish-kinds'
                role='radiogroup'
                aria-label={t('wendao.allianceWish.choose')}
              >
                {kinds.map((value) => (
                  <button
                    type='button'
                    role='radio'
                    aria-checked={kind === value}
                    className={kind === value ? 'is-selected' : ''}
                    data-testid={`alliance-wish-kind-${value}`}
                    key={value}
                    disabled={busy}
                    onClick={() => setKind(value)}
                  >
                    <span aria-hidden='true'>
                      {value === 'stone' ? '◆' : value === 'herb' ? '❖' : '☼'}
                    </span>
                    {label(value)}
                  </button>
                ))}
              </div>
              <button
                type='button'
                className='sc-alliance-wish-action'
                data-testid='alliance-wish-publish'
                disabled={busy}
                onClick={publish}
              >
                {t('wendao.allianceWish.publish')}
              </button>
            </div>
          ) : (
            <div className='sc-alliance-wish-progress'>
              <div className='sc-alliance-wish-kind'>
                <span aria-hidden='true'>
                  {mine.kind === 'stone'
                    ? '◆'
                    : mine.kind === 'herb'
                      ? '❖'
                      : '☼'}
                </span>
                <strong>{label(mine.kind)}</strong>
              </div>
              <div
                className='sc-alliance-wish-track'
                role='progressbar'
                aria-label={t('wendao.allianceWish.progress')}
                aria-valuemin={0}
                aria-valuemax={required}
                aria-valuenow={progress}
              >
                <span style={{ width: `${(100 * progress) / required}%` }} />
              </div>
              <div className='sc-alliance-wish-progress-foot'>
                <span>
                  {t('wendao.allianceWish.progressText', {
                    used: progress,
                    total: required,
                  })}
                </span>
                {wish.claimed ? (
                  <span className='sc-alliance-wish-done'>
                    {t('wendao.allianceWish.claimed')}
                  </span>
                ) : (
                  <button
                    type='button'
                    className='sc-alliance-wish-action'
                    data-testid='alliance-wish-claim'
                    disabled={busy || !wish.claimable}
                    onClick={() => onClaim?.({ expected_day: wish.day })}
                  >
                    {t('wendao.allianceWish.claim')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className='sc-alliance-wish-list'>
          <div className='sc-alliance-wish-section-head'>
            <strong>{t('wendao.allianceWish.list')}</strong>
            <span className='sc-muted'>
              {t('wendao.allianceWish.limit', { n: boostLimit })}
            </span>
          </div>
          {wish.wishes?.length ? (
            <ul>
              {wish.wishes.map((entry) => {
                const disabled =
                  busy ||
                  Boolean(entry.boosted) ||
                  boostUsed >= boostLimit ||
                  entry.boosts >= required;
                return (
                  <li key={entry.user_id}>
                    <div className='sc-alliance-wish-person'>
                      <strong>
                        {entry.name ||
                          names?.[entry.user_id] ||
                          `#${entry.user_id}`}
                      </strong>
                      <span>{label(entry.kind)}</span>
                    </div>
                    <span className='sc-alliance-wish-count'>
                      {entry.boosts || 0} / {required}
                    </span>
                    <button
                      type='button'
                      className='sc-alliance-wish-boost'
                      data-testid={`alliance-wish-boost-${entry.user_id}`}
                      disabled={disabled}
                      onClick={() =>
                        onBoost?.({
                          target_user_id: entry.user_id,
                          expected_day: wish.day,
                        })
                      }
                    >
                      {entry.boosted
                        ? t('wendao.allianceWish.boosted')
                        : t('wendao.allianceWish.boost')}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className='sc-muted'>{t('wendao.allianceWish.empty')}</p>
          )}
        </div>
      </div>
    </section>
  );
}
