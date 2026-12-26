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
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveHaggleAdvisor, HAGGLE_SLOTS } from './haggle_advisor';
import './haggle_advisor.css';

function Advice({ row, t }) {
  const { action, need, extra, option } = row.advice;
  switch (action) {
    case 'buy':
      return t('games.wendao.haggleAdvisor.buyLast');
    case 'fund':
      return t('games.wendao.haggleAdvisor.fundLast', { need });
    case 'gamble':
      return t('games.wendao.haggleAdvisor.gamble', { need });
    case 'budget':
      return t('games.wendao.haggleAdvisor.budget', {
        need,
        option:
          option === 'firm'
            ? t('wendao.haggle.firm')
            : t('wendao.haggle.gentle'),
      });
    case 'firm':
      return t('games.wendao.haggleAdvisor.safeFirm', { extra });
    case 'gentle':
      return t('games.wendao.haggleAdvisor.safeGentle', { extra });
  }
}

function Bid({ title, bid, price, t, span }) {
  return (
    <div>
      <dt>
        <strong>{title}</strong>
        {bid.prices && (
          <span>
            {t('games.wendao.haggleAdvisor.ifAccepted', {
              price: span(bid.prices),
            })}
          </span>
        )}
      </dt>
      <dd>
        {t('games.wendao.haggleAdvisor.risk', {
          accept: span(bid.acceptPct),
          refuse: span(bid.refusePct),
          walk: span(bid.walkPct),
        })}
      </dd>
      <dd>
        <b>
          {t('games.wendao.haggleAdvisor.deal', {
            chance: span(bid.dealPct),
            saved: span(bid.expectedSaved),
          })}
        </b>
        {bid.mean && (
          <span>
            {t('games.wendao.haggleAdvisor.mean', {
              cost: span(bid.mean),
              extra: span([price - bid.mean[1], price - bid.mean[0]]),
            })}
          </span>
        )}
      </dd>
    </div>
  );
}

function Stall({ row, t, format, span }) {
  const { price, patience, gapPct, floor } = row;
  return (
    <section className='sc-haggle-ledger'>
      <h5>
        <span>
          {t('wendao.haggle.goods.' + row.goods.replace('rare_', ''))} ×
          {row.count}
        </span>
        {row.status === 'open' ? (
          <span>
            {t('wendao.haggle.patience')} {patience}/3
          </span>
        ) : row.status === 'bought' ? (
          t('wendao.haggle.bought')
        ) : (
          t('wendao.haggle.walked')
        )}
      </h5>
      {row.status === 'bought' && (
        <div className='sc-haggle-figures'>
          <span>
            {t('games.wendao.haggleAdvisor.receipt', {
              price,
              saved: row.saved,
            })}
          </span>
          {floor && <span>{t('wendao.haggle.floor', { n: floor[0] })}</span>}
        </div>
      )}
      {row.status === 'open' && (
        <>
          <div className='sc-haggle-figures'>
            <span>
              {t('games.wendao.haggleAdvisor.reference', {
                base: row.base,
                max: row.maxList,
              })}
            </span>
            <span>
              {t('games.wendao.haggleAdvisor.quote', {
                price,
                gap: (gapPct > 0 ? '+' : '') + format(gapPct),
              })}
            </span>
            <span>{t('wendao.haggle.list', { n: row.list })}</span>
            <span>
              {t('games.wendao.haggleAdvisor.floor', { range: span(floor) })}
            </span>
          </div>
          <p className='sc-haggle-tip'>
            <Advice row={row} t={t} />
          </p>
          <dl>
            <div>
              <dt>
                <strong>{t('wendao.haggle.buy')}</strong>
                <span>
                  {row.short > 0
                    ? t('games.wendao.haggleAdvisor.short', { need: row.short })
                    : t('games.wendao.haggleAdvisor.receipt', {
                        price,
                        saved: row.directSaved,
                      })}
                </span>
              </dt>
              <dd>
                {t('games.wendao.haggleAdvisor.deal', {
                  chance: row.short > 0 ? 0 : 100,
                  saved: row.directSaved,
                })}
              </dd>
            </div>
            <Bid
              title={t('wendao.haggle.gentle') + ' · 8–14%'}
              bid={row.gentle}
              price={price}
              t={t}
              span={span}
            />
            <Bid
              title={t('wendao.haggle.firm') + ' · 15–25%'}
              bid={row.firm}
              price={price}
              t={t}
              span={span}
            />
          </dl>
          <details>
            <summary>{t('games.wendao.haggleAdvisor.tiers')}</summary>
            {row.firm.tiers.map((tier) => (
              <div key={tier.cut} className='sc-haggle-figures'>
                <strong>
                  −{tier.cut}% → {tier.bid} ·{' '}
                  {t('games.wendao.haggleAdvisor.draw', {
                    chance: span(tier.drawPct),
                  })}
                </strong>
                <span>
                  {t('games.wendao.haggleAdvisor.tierOdds', {
                    accept: span(tier.acceptPct),
                    deal: span(tier.dealPct),
                    refuse: span(tier.refusePct),
                  })}
                </span>
                {tier.accept && (
                  <span>
                    {t('games.wendao.haggleAdvisor.accept', {
                      range: span(tier.accept),
                    })}
                  </span>
                )}
                {tier.skip && (
                  <span>
                    {t('games.wendao.haggleAdvisor.skip', {
                      range: span(tier.skip),
                    })}
                  </span>
                )}
                {tier.refuse && (
                  <span>
                    {t('games.wendao.haggleAdvisor.refuse', {
                      range: span(tier.refuse),
                    })}
                  </span>
                )}
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

function Report({ report, t, language }) {
  if (report.state === 'unfounded')
    return <p>{t('games.wendao.haggleAdvisor.unfounded')}</p>;
  if (report.state === 'missing')
    return <p>{t('games.wendao.haggleAdvisor.missing')}</p>;
  const { format } = new Intl.NumberFormat(language, {
    maximumFractionDigits: 1,
  });
  const span = ([lo, hi]) =>
    lo === hi ? format(lo) : format(lo) + '–' + format(hi);
  return (
    <>
      <strong>
        {t('games.wendao.haggleAdvisor.daily', {
          remaining: report.remaining,
          total: HAGGLE_SLOTS,
          paid: report.paid,
          saved: report.saved,
        })}
      </strong>
      {report.state === 'exhausted' && (
        <p>{t('games.wendao.haggleAdvisor.tomorrow')}</p>
      )}
      {report.remaining > 0 && <p>{t('games.wendao.haggleAdvisor.method')}</p>}
      <div className='sc-haggle-ledgers'>
        {report.stalls.map((row) => (
          <Stall key={row.slot} row={row} t={t} format={format} span={span} />
        ))}
      </div>
    </>
  );
}

// The shell may rebuild the sect, resource and booth objects on a tick.
// Compare at most the three public item views, never the live sect.
function sameBooth(a, b) {
  if (
    a.day !== b.day ||
    a.founded !== b.founded ||
    a.stone !== b.stone ||
    a.busy !== b.busy
  )
    return false;
  if (a.items === b.items) return true;
  if (!Array.isArray(a.items) || !Array.isArray(b.items)) return false;
  for (let index = 0; index < HAGGLE_SLOTS; index++) {
    const x = a.items[index];
    const y = b.items[index];
    if (x === y) continue;
    if (
      !x ||
      !y ||
      x.slot !== y.slot ||
      x.goods !== y.goods ||
      x.count !== y.count ||
      x.list_price !== y.list_price ||
      x.current_price !== y.current_price ||
      x.hint !== y.hint ||
      x.patience !== y.patience ||
      x.status !== y.status ||
      (x.status === 'bought' && x.floor_price !== y.floor_price)
    )
      return false;
  }
  return true;
}

const HaggleAdvisorPanel = React.memo(function HaggleAdvisorPanel({
  founded,
  day,
  items,
  stone,
  busy,
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () =>
      expanded
        ? deriveHaggleAdvisor({
            founded,
            res: { stone },
            haggle_booth: { day, items },
          })
        : null,
    [expanded, founded, day, items, stone],
  );
  return (
    <section
      className='sc-haggle-advisor'
      data-testid='haggle-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='haggle-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        disabled={busy}
        onClick={() => setExpanded((open) => !open)}
      >
        <span aria-hidden='true'>🏮</span>
        <strong id={id + '-title'}>
          {t('games.wendao.haggleAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='sc-haggle-report' data-testid='haggle-advisor-report'>
            <Report
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          </div>
        )}
      </div>
    </section>
  );
}, sameBooth);

export default HaggleAdvisorPanel;
