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
import { ChevronDown, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  deriveDivinationAdvisor,
  readDivinationView,
} from './divination_advisor';
import './divination_advisor.css';

export function DivinationNotice({ state, t }) {
  if (state === 'expired') return t('games.wendao.divinationAdvisor.expired');
  if (state === 'future') return t('games.wendao.divinationAdvisor.future');
  return t('games.wendao.divinationAdvisor.missing');
}

function Incense({ report, t }) {
  const { reroll, blessing, cost, minimumBonus, gap } = report;
  if (reroll === 'max') return t('games.wendao.divinationAdvisor.max');
  if (reroll === 'used') return t('wendao.divination.rerolled');
  if (reroll === 'unavailable')
    return t('games.wendao.divinationAdvisor.unavailable');
  return (
    <>
      {blessing === 'alchemy'
        ? t('games.wendao.divinationAdvisor.points', { cost, n: minimumBonus })
        : t('games.wendao.divinationAdvisor.percent', {
            cost,
            n: minimumBonus,
          })}
      <p className={reroll === 'ready' ? '' : 'wd-da-risk'}>
        {reroll === 'ready'
          ? t('games.wendao.divinationAdvisor.ready')
          : reroll === 'short'
            ? t('wendao.divination.short', { n: gap })
            : t('games.wendao.divinationAdvisor.unknown')}
      </p>
    </>
  );
}

function dailyAdvice(blessing, t) {
  switch (blessing) {
    case 'cultivate':
      return [
        t('games.wendao.divinationAdvisor.cultivate'),
        t('games.wendao.divinationAdvisor.avoidCultivate'),
      ];
    case 'travel':
      return [
        t('games.wendao.divinationAdvisor.travel'),
        t('games.wendao.divinationAdvisor.avoidTravel'),
      ];
    case 'forge':
      return [
        t('games.wendao.divinationAdvisor.forge'),
        t('games.wendao.divinationAdvisor.avoidForge'),
      ];
    case 'alchemy':
      return [
        t('games.wendao.divinationAdvisor.alchemy'),
        t('games.wendao.divinationAdvisor.avoidAlchemy'),
      ];
    case 'draw':
      return [
        t('games.wendao.divinationAdvisor.draw'),
        t('games.wendao.divinationAdvisor.avoidDraw'),
      ];
  }
}

function Report({ report, t }) {
  const { state, blessing, bonus, reset } = report;
  if (!reset) return <DivinationNotice state={state} t={t} />;
  const [favor, avoid] = dailyAdvice(blessing ?? 'draw', t);
  return (
    <>
      <div className='wd-da-summary'>
        <strong>
          {state === 'draw'
            ? t('wendao.divination.draw')
            : t(`wendao.divination.blessing.${blessing}`, { n: bonus })}
        </strong>
        <span>
          {t('games.wendao.divinationAdvisor.reset', {
            day: reset,
            time: report.resetTime ?? '00:00',
          })}
        </span>
      </div>
      <dl>
        <div>
          <dt>{t('games.wendao.divinationAdvisor.favor')}</dt>
          <dd>{favor}</dd>
        </div>
        <div className='wd-da-risk'>
          <dt>{t('games.wendao.divinationAdvisor.avoid')}</dt>
          <dd>{avoid}</dd>
        </div>
      </dl>
      <div className='wd-da-note'>
        {state === 'draw' ? (
          report.gift ? (
            t('wendao.divination.gift', report.gift)
          ) : (
            t('games.wendao.divinationAdvisor.noGift')
          )
        ) : (
          <Incense report={report} t={t} />
        )}
      </div>
    </>
  );
}

const DivinationAdvisorPanel = React.memo(function DivinationAdvisorPanel({
  divination,
  realm,
  utcDay,
  calendar,
  stone,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // A balance update or a second expansion must not consume the same
  // accessor-backed lot again. Prepare it only on the first disclosure.
  const getView = useMemo(() => {
    let view;
    return () => {
      if (view === undefined) view = readDivinationView(divination);
      return view;
    };
  }, [divination]);
  const report = useMemo(
    () =>
      expanded
        ? deriveDivinationAdvisor({
            divination: getView(),
            realm,
            utcDay,
            calendar,
            stone,
          })
        : null,
    [expanded, getView, realm, utcDay, calendar, stone],
  );
  return (
    <section
      className='wd-divination-advisor'
      data-testid='divination-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='divination-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <ScrollText size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.divinationAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div hidden={!expanded} id={id}>
        {report && (
          <div className='wd-da-report' data-testid='divination-advisor-report'>
            <Report report={report} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default DivinationAdvisorPanel;
