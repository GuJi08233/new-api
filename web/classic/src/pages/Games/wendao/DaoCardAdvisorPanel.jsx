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
import { ChevronDown, ListChecks } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveDaoCardAdvisor, readDaoCardField } from './dao_card_advisor';
import './dao_card_advisor.css';

function DaoCardReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.daoCardAdvisor.unavailable')}</p>;

  const { dimensions, complete, priority, isSelf } = report;
  const labels = {
    realm: t('games.wendao.daoCardAdvisor.realm'),
    seals: t('games.wendao.daoCardAdvisor.seals'),
    gear: t('games.wendao.daoCardAdvisor.gear'),
    beast: t('games.wendao.daoCardAdvisor.beast'),
    codex: t('games.wendao.daoCardAdvisor.codex'),
    title: t('games.wendao.daoCardAdvisor.titleSlot'),
  };

  return (
    <>
      <p className='wd-dca-summary'>
        {isSelf
          ? t('games.wendao.daoCardAdvisor.self', { n: complete })
          : t('games.wendao.daoCardAdvisor.public', { n: complete })}
      </p>
      <dl className='wd-dca-dimensions'>
        {dimensions.map(({ id, done, total }) => (
          <div key={id} style={{ '--wd-dca-fill': (done / total) * 100 + '%' }}>
            <dt>{labels[id]}</dt>
            <dd>
              {done}/{total}
            </dd>
          </div>
        ))}
      </dl>
      {priority.length > 0 ? (
        <div>
          <strong>
            {isSelf
              ? t('games.wendao.daoCardAdvisor.priority')
              : t('games.wendao.daoCardAdvisor.gaps')}
          </strong>
          <ol>
            {priority.map(({ id, remaining }) => (
              <li key={id}>
                {isSelf ? (
                  <DaoCardTip id={id} remaining={remaining} t={t} />
                ) : (
                  t('games.wendao.daoCardAdvisor.gap', {
                    name: labels[id],
                    n: remaining,
                  })
                )}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <strong>{t('games.wendao.daoCardAdvisor.complete')}</strong>
      )}
    </>
  );
}

function DaoCardTip({ id, remaining, t }) {
  switch (id) {
    case 'title':
      return t('games.wendao.daoCardAdvisor.wearTitle');
    case 'beast':
      return t('games.wendao.daoCardAdvisor.deployBeast');
    case 'gear':
      return remaining === 2
        ? t('games.wendao.daoCardAdvisor.equipGear')
        : t('games.wendao.daoCardAdvisor.activateSet');
    case 'seals':
      return t('games.wendao.daoCardAdvisor.earnSeal', { n: remaining });
    case 'codex':
      return t('games.wendao.daoCardAdvisor.fillCodex', { n: remaining });
    case 'realm':
      return t('games.wendao.daoCardAdvisor.cultivate', { n: remaining });
  }
}

const DaoCardAdvisorPanel = React.memo(function DaoCardAdvisorPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  // Reset the disclosure on a target change without remounting its button.
  const [openFor, setOpenFor] = useState(null);
  // Scope is needed to close a stale disclosure. Only a still-open
  // disclosure may read the projection, even when the new target is ready.
  const { pending, getScope, getReport } = useMemo(() => {
    let scope;
    let report;
    return {
      pending: readDaoCardField(props, 'pending', true) === true,
      getScope() {
        if (!scope) scope = { target: readDaoCardField(props, 'target') };
        return scope;
      },
      getReport(target) {
        if (report === undefined) {
          const mayBeSelf = target === undefined || target === 'self';
          report = deriveDaoCardAdvisor(
            readDaoCardField(props, 'card'),
            mayBeSelf && readDaoCardField(props, 'isSelf'),
          );
        }
        return report;
      },
    };
  }, [props]);
  const expanded =
    openFor !== null &&
    !pending &&
    Object.is(openFor.target, getScope().target);
  if (openFor && !expanded) setOpenFor(null);

  return (
    <section
      className='wd-dao-card-advisor'
      data-testid='dao-card-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='dao-card-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (pending) return;
          setOpenFor(expanded ? null : getScope());
        }}
      >
        <ListChecks size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.daoCardAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className='wd-dca-report' data-testid='dao-card-advisor-report'>
            <DaoCardReport report={getReport(openFor.target)} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default DaoCardAdvisorPanel;
