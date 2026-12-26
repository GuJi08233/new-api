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

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import WishAdvisorPanel, { wishStatusText } from './WishAdvisorPanel';
import { readWishBoard, WISH_REQUIRED, WISH_BOOST_LIMIT } from './wish_advisor';
import './alliance_wish.css';

export default function AllianceWishPanel({
  wish,
  names,
  busy = false,
  onPublish,
  onBoost,
  onClaim,
  onRefresh,
  members,
  contribution,
  utcDay,
  sectRes,
  alliance,
  self,
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('stone');
  const snapshot = useMemo(
    () => ({
      wish,
      res: sectRes,
      alliance,
      self,
      names,
      members,
      contribution,
      utcDay,
    }),
    [wish, sectRes, alliance, self, names, members, contribution, utcDay],
  );
  const board = useMemo(() => readWishBoard(snapshot), [snapshot]);
  if (!wish) return null;

  let content;
  if (board.error) {
    content = <p role='status'>{wishStatusText(board.error, t)}</p>;
  } else {
    const { mine, kinds } = board;
    const selected = kinds.includes(kind) ? kind : kinds[0];
    const progress = mine?.boosts || 0;
    const publish = () =>
      onPublish?.({ expected_day: board.day, kind: selected });
    const label = (value) => t(`wendao.allianceWish.kind.${value}`);

    content = (
      <div className='sc-alliance-wish-body'>
        <div className='sc-alliance-wish-mine'>
          <div className='sc-alliance-wish-section-head'>
            <strong>{t('wendao.allianceWish.mine')}</strong>
            <span className='sc-alliance-wish-badge'>
              {t('wendao.allianceWish.boostsLeft', {
                n: board.remaining,
              })}
            </span>
          </div>
          {!mine && board.published ? (
            <p role='status'>
              {board.claimed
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
                    aria-checked={selected === value}
                    className={selected === value ? 'is-selected' : ''}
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
                disabled={busy || board.full || !selected}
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
                aria-valuemax={WISH_REQUIRED}
                aria-valuenow={progress}
              >
                <span
                  style={{ width: `${(100 * progress) / WISH_REQUIRED}%` }}
                />
              </div>
              <div className='sc-alliance-wish-progress-foot'>
                <span>
                  {t('wendao.allianceWish.progressText', {
                    used: progress,
                    total: WISH_REQUIRED,
                  })}
                </span>
                {board.claimed ? (
                  <span className='sc-alliance-wish-done'>
                    {t('wendao.allianceWish.claimed')}
                  </span>
                ) : (
                  <button
                    type='button'
                    className='sc-alliance-wish-action'
                    data-testid='alliance-wish-claim'
                    disabled={busy || !board.claimable}
                    onClick={() => onClaim?.({ expected_day: board.day })}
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
              {t('wendao.allianceWish.limit', { n: WISH_BOOST_LIMIT })}
            </span>
          </div>
          {board.wishes.length ? (
            <ul>
              {board.wishes.map((entry) => {
                const disabled =
                  busy ||
                  entry.boosted ||
                  board.available === 0 ||
                  entry.boosts >= WISH_REQUIRED;
                return (
                  <li key={entry.user_id}>
                    <div className='sc-alliance-wish-person'>
                      <strong>{entry.name || `#${entry.user_id}`}</strong>
                      <span>{label(entry.kind)}</span>
                    </div>
                    <span className='sc-alliance-wish-count'>
                      {entry.boosts} / {WISH_REQUIRED}
                    </span>
                    <button
                      type='button'
                      className='sc-alliance-wish-boost'
                      data-testid={`alliance-wish-boost-${entry.user_id}`}
                      disabled={disabled}
                      onClick={() =>
                        onBoost?.({
                          target_user_id: entry.user_id,
                          expected_day: board.day,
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
    );
  }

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
            data-testid='alliance-wish-refresh'
            onClick={onRefresh}
          >
            ↻
          </button>
        )}
      </header>

      <WishAdvisorPanel snapshot={snapshot} disabled={busy} />
      {content}
    </section>
  );
}
