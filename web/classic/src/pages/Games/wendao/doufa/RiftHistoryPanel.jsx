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

import React, { memo, useId, useMemo, useState } from 'react';
import { ChevronDown, Gem, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText } from '../../dungeon/text';
import { content } from './engine';
import { getBlessingText, riftEffectText } from './text';
import RiftHistoryAdvisorPanel from './RiftHistoryAdvisorPanel';
import { readRiftHistory } from './rift_history_advisor';
import './rift_history.css';

const schools = content.rift_synergies.map((rule) => ({
  ...rule,
  blessings: content.blessings.filter(({ tag }) => tag === rule.tag),
}));

function RiftHistoryEntries({ history }) {
  const { t, i18n } = useTranslation();
  const classes = useMemo(() => getClassText(t), [t]);
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [i18n.resolvedLanguage],
  );

  return (
    <ol className='df-history-runs'>
      {history.map((record, index) => {
        const active = schools.filter(({ tag }) =>
          record.synergies?.includes(tag),
        );
        const at = new Date(record.at * 1000);
        const outcome = record.abandoned
          ? 'retreat'
          : record.won
            ? 'cleared'
            : 'stopped';
        return (
          <li key={`${record.at}-${index}`} data-outcome={outcome}>
            <div className='df-history-line'>
              <strong>
                {t('wendao.riftHistory.floor', { n: record.floor })}
              </strong>
              <span>{classes[record.class]?.name ?? '—'}</span>
              <span className='df-history-outcome'>
                {outcome === 'retreat'
                  ? t('wendao.riftHistory.retreat')
                  : t(`wendao.riftSynergy.${outcome}`)}
              </span>
              <span className='df-history-gain'>
                <Gem size={13} aria-hidden />
                {t('道韵 +{{n}}', { n: record.crystals })}
              </span>
            </div>
            <div className='df-history-line'>
              {at.getTime() > 0 && (
                <time dateTime={at.toISOString()}>{date.format(at)}</time>
              )}
              <span>
                {t('wendao.riftHistory.rooms', { n: record.cleared })}
              </span>
              {active.length === 0 && (
                <span>{t('wendao.riftHistory.noBond')}</span>
              )}
              {active.map(({ tag }) => (
                <span key={tag} data-school={tag} className='df-school-chip'>
                  {t(`wendao.riftSynergy.${tag}`)}
                </span>
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const RiftGuide = memo(function RiftGuide() {
  const { t } = useTranslation();
  const names = getBlessingText(t);
  return (
    <section className='df-history-guide'>
      <h3>{t('wendao.riftHistory.guide')}</h3>
      <p>{t('wendao.riftHistory.hint')}</p>
      <div className='df-history-grid'>
        {schools.map(({ tag, two, three, blessings }) => (
          <article key={tag} data-school={tag}>
            <h4>
              <span className='df-school-chip'>
                {t(`wendao.riftSynergy.${tag}`)}
              </span>
              {t(`wendao.riftHistory.tip.${tag}`)}
            </h4>
            <p className='df-history-picks'>
              {blessings.map(({ id }) => names[id].name).join(' · ')}
            </p>
            <dl>
              <dt>{t('wendao.riftSynergy.two')}</dt>
              <dd>{riftEffectText(two, t)}</dd>
              <dt>{t('wendao.riftSynergy.three')}</dt>
              <dd>{riftEffectText(three, t)}</dd>
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
});

function RiftHistoryPanel({ history }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  // Keep one read per immutable history, even across StrictMode renders
  // and reopening the log. Replaced snapshots can be garbage-collected.
  const snapshots = useMemo(() => new WeakMap(), []);
  let rows = [];
  if (open && history && typeof history === 'object') {
    if (!snapshots.has(history)) {
      snapshots.set(history, readRiftHistory(history));
    }
    rows = snapshots.get(history);
  }
  return (
    <section className='df-history'>
      <button
        type='button'
        className='df-history-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ScrollText size={18} aria-hidden />
        <strong>{t('wendao.riftHistory.title')}</strong>
        <span>{t('wendao.riftHistory.subtitle')}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <>
            {rows.length ? (
              <RiftHistoryEntries history={rows} />
            ) : (
              <p className='df-history-empty'>
                {t('wendao.riftHistory.empty')}
              </p>
            )}
            <RiftHistoryAdvisorPanel history={rows} />
            <RiftGuide />
          </>
        )}
      </div>
    </section>
  );
}

export default memo(RiftHistoryPanel);
