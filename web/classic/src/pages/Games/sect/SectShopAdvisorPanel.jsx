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

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSkillNames, getWeaponNames } from '../wendao/doufa/text';
import { getItemText, getPathText, getPillText, getRareText } from './text';
import {
  SHOP_BATCH,
  deriveSectShopAdvisor,
  shopCoinText,
} from './sect_shop_advisor';
import './sect_shop_advisor.css';

function RowStatus({ row, unit, amount, ranks, t }) {
  switch (row.status) {
    case 'ready':
      return t('games.wendao.sectShopAdvisor.ready', { n: row.max });
    case 'short':
      return t('games.wendao.sectShopAdvisor.short', {
        n: amount(row.gap),
        unit,
      });
    case 'sold':
      return t('games.wendao.sectShopAdvisor.sold');
    case 'full':
      return t('games.wendao.sectShopAdvisor.full');
    case 'owned':
      return t('games.wendao.sectShopAdvisor.owned');
    case 'locked':
      return row.rank === undefined
        ? t('games.wendao.sectShopAdvisor.found')
        : t('games.wendao.sectShopAdvisor.rank', {
            rank: ranks[row.rank],
          });
    case 'closed':
      return t('games.wendao.sectShopAdvisor.closed');
    case 'battle':
      return t('games.wendao.sectShopAdvisor.battle');
    default:
      return t('games.wendao.sectShopAdvisor.unknown');
  }
}

function Budget({ group, t }) {
  const { kind, balance, total, gap, spend, planned, rows } = group;
  const unit =
    kind === 'stone' ? t('灵石') : kind === 'merit' ? t('贡献') : t('游戏币');
  const amount = (n) =>
    n === null
      ? '—'
      : kind === 'coin'
        ? shopCoinText(n, group.scale)
        : String(n);
  const items = kind === 'coin' && getItemText(t);
  const ranks = kind === 'merit' && getPathText(t).ranks;
  const pills = kind === 'merit' && getPillText(t);
  const rares = kind === 'merit' && getRareText(t);
  const weapons = kind === 'merit' && getWeaponNames(t);
  const skills = kind === 'merit' && getSkillNames(t);
  const name = (id) => {
    if (kind === 'stone') return t(`wendao.treasureShop.item.${id}`);
    if (kind === 'coin') return items[id].name;
    if (id.startsWith('pill_')) return pills[id.slice(5)].name;
    if (id.startsWith('rare_')) return rares[id.slice(5)];
    if (id.startsWith('arm_')) return weapons[id.slice(4)];
    return skills[id.slice(6)];
  };

  return (
    <div className='sc-shop-plan' data-testid={`sect-shop-advisor-${kind}`}>
      <div className='sc-shop-budget'>
        <div className='sc-shop-line'>
          <strong>
            {t('games.wendao.sectShopAdvisor.balance', {
              n: amount(balance),
              unit,
            })}
          </strong>
          {group.day && <span>{group.day}</span>}
        </div>
        {total > 0 && (
          <div className='sc-shop-line'>
            <span>
              {t('games.wendao.sectShopAdvisor.total', {
                n: amount(total),
                unit,
              })}
            </span>
            {gap > 0 ? (
              <b className='is-short'>
                {t('games.wendao.sectShopAdvisor.short', {
                  n: amount(gap),
                  unit,
                })}
              </b>
            ) : gap === 0 ? (
              <b>{t('games.wendao.sectShopAdvisor.enough')}</b>
            ) : null}
          </div>
        )}
        {planned > 0 && (
          <p>
            {t('games.wendao.sectShopAdvisor.plan', {
              n: planned,
              spend: amount(spend),
              unit,
            })}
          </p>
        )}
      </div>
      {kind === 'stone' && (
        <div>
          <p>{t('games.wendao.sectShopAdvisor.daily')}</p>
          {group.soldOut && (
            <strong>{t('games.wendao.sectShopAdvisor.soldOut')}</strong>
          )}
          {group.left !== null && (
            <p>
              {t('wendao.treasureShop.remaining', {
                left: group.left,
                limit: group.refreshLimit,
              })}
              {group.refresh !== null && (
                <>
                  {' '}
                  ·{' '}
                  {t('games.wendao.sectShopAdvisor.refresh', {
                    n: group.refresh,
                  })}
                </>
              )}
              {group.refreshGap > 0 && (
                <>
                  {' '}
                  ·{' '}
                  {t('games.wendao.sectShopAdvisor.short', {
                    n: group.refreshGap,
                    unit,
                  })}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {kind === 'merit' && (
        <p>{t('games.wendao.sectShopAdvisor.meritRules')}</p>
      )}
      {kind === 'coin' && (
        <p>
          {t('games.wendao.sectShopAdvisor.coinRules', {
            stack: group.stack,
            batch: SHOP_BATCH,
          })}
        </p>
      )}
      {!rows.length && <p>{t('games.wendao.sectShopAdvisor.unknown')}</p>}
      <ol>
        {rows.map((row) => (
          <li
            key={row.id}
            data-testid={`sect-shop-advisor-item-${row.id}`}
            data-planned={row.planned}
          >
            <div className='sc-shop-line'>
              <strong>
                {name(row.id)}
                {row.count && <> ×{row.count}</>}
              </strong>
              <span>
                {amount(row.price)} {unit}
              </span>
            </div>
            <div className='sc-shop-line'>
              <b className={`is-${row.status}`}>
                <RowStatus
                  row={row}
                  unit={unit}
                  amount={amount}
                  ranks={ranks}
                  t={t}
                />
              </b>
              {row.planned && (
                <span className='sc-shop-pick'>
                  {t('games.wendao.sectShopAdvisor.pick')}
                </span>
              )}
            </div>
            {row.id === 'break_chest' && (
              <p>{t('wendao.treasureShop.chestContents')}</p>
            )}
            {row.sharedLimit && (
              <p>{t('games.wendao.sectShopAdvisor.conflict')}</p>
            )}
            {kind === 'coin' &&
              row.owned !== null &&
              row.status !== 'unknown' && (
                <p>
                  {t('games.wendao.sectShopAdvisor.stock', {
                    owned: row.owned,
                    batch: Math.min(SHOP_BATCH, row.max),
                  })}
                </p>
              )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Report({ groups, t }) {
  const [selected, setSelected] = useState(null);
  const active = groups.find((group) => group.kind === selected) ?? groups[0];
  if (!active) return <p>{t('games.wendao.sectShopAdvisor.unknown')}</p>;
  const titles = {
    stone: t('wendao.treasureShop.title'),
    merit: t('宗门宝库'),
    coin: t('道具商店'),
  };
  return (
    <div className='sc-shop-report' data-testid='sect-shop-advisor-report'>
      {groups.length > 1 ? (
        <div role='group' aria-label={t('games.wendao.sectShopAdvisor.source')}>
          {groups.map(({ kind }) => (
            <button
              key={kind}
              type='button'
              aria-pressed={kind === active.kind}
              onClick={() => setSelected(kind)}
            >
              {titles[kind]}
            </button>
          ))}
        </div>
      ) : (
        <strong>{titles[active.kind]}</strong>
      )}
      <Budget group={active} t={t} />
      <p>{t('games.wendao.sectShopAdvisor.readOnly')}</p>
    </div>
  );
}

const SectShopAdvisorPanel = React.memo(function SectShopAdvisorPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const groups = useMemo(
    () => (expanded ? deriveSectShopAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='sc-shop-advisor'
      aria-labelledby={id + '-title'}
      data-testid='sect-shop-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='sect-shop-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Landmark size={16} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectShopAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {groups && <Report groups={groups} t={t} />}
      </div>
    </section>
  );
});

export default SectShopAdvisorPanel;
