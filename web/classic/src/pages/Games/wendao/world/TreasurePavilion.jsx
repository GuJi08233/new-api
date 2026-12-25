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

import React from 'react';
import { useTranslation } from 'react-i18next';
import './treasure_pavilion.css';

const TreasurePavilion = React.memo(function TreasurePavilion({
  shop,
  stone = 0,
  busy = false,
  error,
  onAction,
}) {
  const { t } = useTranslation();
  if (!shop?.offers?.length) return null;

  const left = shop.refresh_limit - shop.refreshes;
  const quote = {
    expected_day: shop.day,
    expected_version: shop.version,
  };

  return (
    <details className='wd-treasure'>
      <summary>
        <svg
          width='32'
          height='32'
          viewBox='0 0 32 32'
          fill='none'
          stroke='currentColor'
          strokeWidth='1.6'
          strokeLinejoin='round'
          aria-hidden='true'
        >
          <path d='M16 2v3M4 15q8-3 12-10 4 7 12 10M2 13l2 4h24l2-4M8 17v10m16-10v10M5 27h22M3 30h26' />
          <path d='m16 18 4 4-4 4-4-4z' fill='currentColor' />
        </svg>
        <strong>{t('wendao.treasureShop.title')}</strong>
        <span>
          {t('wendao.treasureShop.remaining', {
            left,
            limit: shop.refresh_limit,
          })}
        </span>
      </summary>
      <div className='wd-treasure-tools'>
        <span>{t('wendao.treasureShop.balance', { n: stone })}</span>
        <button
          type='button'
          disabled={busy || left <= 0 || stone < shop.refresh_stone}
          onClick={() => onAction({ action: 'treasure_refresh', ...quote })}
        >
          {left > 0
            ? t('wendao.treasureShop.refresh', { n: shop.refresh_stone })
            : t('wendao.treasureShop.exhausted')}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
      <div className='wd-treasure-grid'>
        {shop.offers.map((offer, index) => {
          const name = t(`wendao.treasureShop.item.${offer.item}`);
          const full = shop.full?.[index];
          const insufficient = stone < offer.price_stone;
          let label;
          if (offer.bought) label = t('wendao.treasureShop.sold');
          else if (full) label = t('wendao.treasureShop.full');
          else if (insufficient) label = t('wendao.treasureShop.insufficient');
          else label = t('wendao.treasureShop.buy');
          return (
            <article key={offer.item} className={offer.bought ? 'is-sold' : ''}>
              <div className='wd-treasure-lot'>
                <span className='wd-treasure-seal'>
                  {t(`wendao.treasureShop.discount.${offer.discount_pct}`)}
                </span>
                <span>×{offer.count}</span>
              </div>
              <strong>{name}</strong>
              {offer.item === 'break_chest' && (
                <small>{t('wendao.treasureShop.chestContents')}</small>
              )}
              <div className='wd-treasure-price'>
                <del>{offer.base_stone}</del>
                <span aria-hidden='true'>→</span>
                <b>
                  {t('wendao.treasureShop.price', { n: offer.price_stone })}
                </b>
              </div>
              <button
                type='button'
                aria-label={`${label} · ${name}`}
                disabled={busy || offer.bought || full || insufficient}
                onClick={() =>
                  onAction({ action: 'treasure_buy', index, ...quote })
                }
              >
                {label}
              </button>
            </article>
          );
        })}
      </div>
    </details>
  );
});

export default TreasurePavilion;
