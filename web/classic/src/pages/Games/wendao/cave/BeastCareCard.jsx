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
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import BeastArt from '../art/BeastArt';
import { useWendaoNow, useWendaoState } from '../context';
import './beast_care.css';

const BeastCareCard = React.memo(function BeastCareCard({
  rules,
  care,
  beasts,
  patrols,
  kinds,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const { syncTravelHero, heroState } = useWendaoState() ?? {};
  // 心跳只刷新主角摘要。跨 UTC 零点时取一次完整视图，日期和余次仍以服务器为准。
  const resetAt = care?.day
    ? Date.parse(care.day + 'T00:00:00Z') / 1000 + 86400
    : Infinity;
  const expired = useWendaoNow((now) => now >= resetAt);
  useEffect(() => {
    if (expired) syncTravelHero?.();
  }, [expired, syncTravelHero]);

  if (!care?.day || !rules?.palates?.length) return null;
  const hatched = beasts.filter((beast) => !beast.hatch);

  return (
    <section className='beast-care' data-testid='beast-care-card'>
      <div className='beast-care-head'>
        <h5 className='cv-title'>{t('wendao.beastCare.title')}</h5>
        {expired ? (
          <button
            type='button'
            className='beast-care-button'
            data-testid='beast-care-refresh'
            disabled={busy || heroState?.loading || !syncTravelHero}
            onClick={() => syncTravelHero()}
          >
            {t('wendao.beastCare.refresh')}
          </button>
        ) : (
          <span className='beast-care-left na-tabular-nums'>
            {t('wendao.beastCare.remaining', {
              left: care.remaining,
              limit: care.limit,
            })}
          </span>
        )}
      </div>
      <p>{t('wendao.beastCare.daily')}</p>
      <p className='beast-care-gains'>
        {t('wendao.beastCare.rewards', {
          bond: rules.bond,
          growth: rules.beast_exp,
          herb: rules.herb,
          qi: rules.qi,
        })}
      </p>
      {hatched.length === 0 && <p>{t('wendao.beastCare.empty')}</p>}
      {hatched.map((beast) => {
        const palate = rules.palates.find((entry) => entry.kind === beast.kind);
        const baseName = beast.name || kinds[beast.kind]?.name;
        const sameName = hatched.some(
          (other) =>
            other.id !== beast.id &&
            (other.name || kinds[other.kind]?.name) === baseName,
        );
        const name = sameName ? `${baseName} #${beast.id}` : baseName;
        const petted = !expired && care.petted_ids.includes(beast.id);
        const away = patrols?.some((patrol) => patrol.beast_id === beast.id);
        let label = t('wendao.beastCare.pet');
        if (petted) label = t('wendao.beastCare.done');
        else if (away) label = t('wendao.beastCare.away');
        else if (!expired && !care.remaining)
          label = t('wendao.beastCare.exhausted');
        return (
          <div key={beast.id} className='beast-care-row'>
            <BeastArt kind={beast.kind} stage={beast.stage} />
            <div className='beast-care-name'>
              <strong>{name}</strong>
              {palate && (
                <span>
                  {t('wendao.beastCare.favorite', {
                    fruit: t(palate.fruit_key),
                  })}
                </span>
              )}
            </div>
            <button
              type='button'
              className='beast-care-button'
              data-testid={`beast-pet-${beast.id}`}
              aria-label={`${name} · ${label}`}
              disabled={busy || expired || petted || away || !care.remaining}
              onClick={() =>
                act('beast_pet', { beast_id: beast.id, expected_day: care.day })
              }
            >
              {label}
            </button>
            <div role='status' className='beast-care-response'>
              {petted && palate && (
                <p className='beast-care-bubble'>{t(palate.reaction_key)}</p>
              )}
            </div>
          </div>
        );
      })}
      <details className='beast-care-guide'>
        <summary>{t('wendao.beastCare.guide')}</summary>
        <div className='beast-care-palates'>
          {rules.palates.map(({ kind, fruit_key, habit_key }) => (
            <article key={kind} className='beast-care-palate'>
              <BeastArt kind={kind} />
              <div>
                <strong>{kinds[kind]?.name}</strong>
                <span>{t(fruit_key)}</span>
              </div>
              <p>{t(habit_key)}</p>
            </article>
          ))}
        </div>
      </details>
    </section>
  );
});

export default BeastCareCard;
