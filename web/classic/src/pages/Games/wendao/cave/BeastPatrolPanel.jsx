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

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLeft } from '../../sect/format';
import { useWendaoNow } from '../context';
import BeastPatrolAdvisorPanel from './BeastPatrolAdvisorPanel';
import {
  beastPatrolReward,
  beastPatrolTime,
  readBeastPatrolControls,
} from './beast_patrol_advisor';
import './beast_patrol.css';

const siteKey = (site) => `wendao.beastPatrol.site.${site}`;

// 仅倒计时订阅时钟。到期后卸载，待领取的槽位也不再逐秒更新。
const PatrolCountdown = ({ patrol, now, snapshotNow, onReady }) => {
  const { t } = useTranslation();
  const remaining = useWendaoNow((time) => {
    return Math.max(
      0,
      patrol.end_at - beastPatrolTime(snapshotNow, now ?? time),
    );
  });
  useEffect(() => {
    if (remaining === 0) onReady(true);
  }, [remaining, onReady]);
  return t('wendao.beastPatrol.remaining', { time: formatLeft(remaining, t) });
};

const PatrolSlot = ({
  patrol,
  slot,
  name,
  preview,
  busy,
  act,
  now,
  snapshotNow,
}) => {
  const { t } = useTranslation();
  const [finished, setFinished] = useState(false);
  const ready = finished || beastPatrolTime(snapshotNow, now) >= patrol.end_at;
  return (
    <div className='beast-patrol-slot is-running'>
      <div className='beast-patrol-slot-head'>
        <strong>{t('wendao.beastPatrol.slot', { n: slot + 1 })}</strong>
        {!ready && (
          <span className='beast-patrol-tag'>
            {t('wendao.beastPatrol.patrolling')}
          </span>
        )}
      </div>
      <p className='cv-room-desc'>
        {name} · {t(siteKey(patrol.site))}
      </p>
      <p
        className='beast-patrol-countdown na-tabular-nums'
        data-testid={`beast-patrol-countdown-${patrol.id}`}
      >
        {ready ? (
          t('wendao.beastPatrol.ready')
        ) : (
          <PatrolCountdown
            patrol={patrol}
            now={now}
            snapshotNow={snapshotNow}
            onReady={setFinished}
          />
        )}
      </p>
      <p className='beast-patrol-frozen'>
        {t('wendao.beastPatrol.frozenBonus', { n: patrol.bonus_pct || 0 })}
        {preview}
      </p>
      <div className='beast-patrol-actions'>
        <button
          type='button'
          className='beast-patrol-button is-primary'
          data-testid={`beast-patrol-claim-${patrol.id}`}
          disabled={busy || !ready}
          onClick={() => act('claim_beast_patrol', { patrol_id: patrol.id })}
        >
          {t('wendao.beastPatrol.claim')}
        </button>
        <button
          type='button'
          className='beast-patrol-button'
          data-testid={`beast-patrol-cancel-${patrol.id}`}
          disabled={busy || ready}
          onClick={() => act('cancel_beast_patrol', { patrol_id: patrol.id })}
        >
          {t('wendao.beastPatrol.cancel')}
        </button>
      </div>
    </div>
  );
};

const BeastPatrolPanel = React.memo(function BeastPatrolPanel({
  info,
  hero,
  busy,
  act,
  now,
}) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState(() => new Map());
  const controls = useMemo(
    () => readBeastPatrolControls(hero, info),
    [hero, info],
  );
  const { patrols, rules, idleBeasts, beasts, max_slots: maxSlots } = controls;
  const siteMap = useMemo(
    () => new Map(rules.map((rule) => [rule.site, rule])),
    [rules],
  );
  const updateDraft = (slot, field, value) =>
    setDrafts((current) =>
      new Map(current).set(slot, { ...current.get(slot), [field]: value }),
    );
  const beastName = (id) => {
    const beast = beasts.find((item) => item.id === id);
    return beast?.name || t('wendao.beastPatrol.unnamedBeast', { id });
  };
  const renderPreview = (rule, bonusPct = 0) => {
    if (!controls.hasRules) return null;
    const reward = beastPatrolReward(rule, bonusPct);
    if (!reward) return null;
    return (
      <span className='beast-patrol-preview'>
        {t('wendao.beastPatrol.preview', reward)}
      </span>
    );
  };

  return (
    <>
      <section className='beast-patrol-panel' data-testid='beast-patrol-panel'>
        <div className='beast-patrol-head'>
          <div>
            <h5 className='cv-title'>{t('wendao.beastPatrol.title')}</h5>
            <p className='cv-room-desc'>{t('wendao.beastPatrol.subtitle')}</p>
          </div>
          <span className='beast-patrol-limit na-tabular-nums'>
            {t('wendao.beastPatrol.slots', {
              used: patrols.length,
              max: maxSlots ?? '—',
            })}
          </span>
        </div>
        <p className='jn-muted'>{t('wendao.beastPatrol.zeroCoins')}</p>
        <div className='beast-patrol-slots'>
          {Array.from(
            { length: Math.max(patrols.length, maxSlots ?? 0) },
            (_, slot) => {
              const patrol = patrols[slot];
              if (patrol) {
                return (
                  <PatrolSlot
                    key={`${patrol.id}-${patrol.end_at}`}
                    patrol={patrol}
                    slot={slot}
                    name={beastName(patrol.beast_id)}
                    preview={renderPreview(
                      siteMap.get(patrol.site),
                      patrol.bonus_pct,
                    )}
                    busy={busy || !controls.hasSnapshot}
                    act={act}
                    snapshotNow={controls.now}
                    now={now}
                  />
                );
              }
              const draft = drafts.get(slot);
              const selected =
                idleBeasts.find((beast) => beast.id === Number(draft?.beast)) ||
                idleBeasts[0];
              const rule = siteMap.get(draft?.site) || rules[0];
              return (
                <div
                  className='beast-patrol-slot is-empty'
                  key={`empty-${slot}`}
                >
                  <div className='beast-patrol-slot-head'>
                    <strong>
                      {t('wendao.beastPatrol.slot', { n: slot + 1 })}
                    </strong>
                    <span className='beast-patrol-tag is-empty'>
                      {t('wendao.beastPatrol.idle')}
                    </span>
                  </div>
                  <label className='beast-patrol-field'>
                    <span>{t('wendao.beastPatrol.chooseBeast')}</span>
                    <select
                      value={selected?.id ?? ''}
                      disabled={busy || idleBeasts.length === 0}
                      onChange={(event) =>
                        updateDraft(slot, 'beast', event.target.value)
                      }
                    >
                      {idleBeasts.length === 0 && (
                        <option value=''>
                          {t('wendao.beastPatrol.noBeast')}
                        </option>
                      )}
                      {idleBeasts.map((beast) => (
                        <option key={beast.id} value={beast.id}>
                          {beast.name ||
                            t('wendao.beastPatrol.unnamedBeast', {
                              id: beast.id,
                            })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className='beast-patrol-field'>
                    <span>{t('wendao.beastPatrol.chooseSite')}</span>
                    <select
                      value={rule?.site ?? ''}
                      disabled={busy}
                      onChange={(event) =>
                        updateDraft(slot, 'site', event.target.value)
                      }
                    >
                      {rules.map((item) => (
                        <option key={item.site} value={item.site}>
                          {t(siteKey(item.site))} · {item.duration / 3600}h
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className='beast-patrol-frozen'>
                    {selected &&
                      t('wendao.beastPatrol.awakenBonus', {
                        n: selected.awaken || 0,
                      })}
                    {selected &&
                      renderPreview(rule, selected.patrol_bonus_pct || 0)}
                  </p>
                  <button
                    type='button'
                    className='beast-patrol-button is-primary'
                    data-testid={`beast-patrol-start-${slot}`}
                    disabled={
                      busy ||
                      !controls.canDispatch ||
                      !controls.hasSnapshot ||
                      !selected ||
                      !rule
                    }
                    onClick={() =>
                      act('start_beast_patrol', {
                        beast: selected.id,
                        site: rule.site,
                      })
                    }
                  >
                    {t('wendao.beastPatrol.start')}
                  </button>
                </div>
              );
            },
          )}
        </div>
      </section>
      <BeastPatrolAdvisorPanel
        hero={hero}
        info={info}
        controls={controls}
        now={now}
      />
    </>
  );
});

export default BeastPatrolPanel;
