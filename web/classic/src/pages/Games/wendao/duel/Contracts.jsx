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

import React, { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getResourceNames } from '../../sect/text';
import { useWendaoNow } from '../context';
import ContractsAdvisorPanel from './ContractsAdvisorPanel';
import {
  activeDuelKind,
  contractListView,
  contractPeriod,
  contractStatus,
} from './contracts_advisor';
import {
  REGION_IDS,
  contractRewardLine,
  getDuelKindNames,
  getRegionText,
  getTierNames,
} from './text';
import './duel.css';

// ContractList 是一排契约(悬赏或宗门任务)。顾问与原列表共用一次安全读取，
// 只把跨过换日或最后一小时的变化传给顾问，不传心跳或接取回调。
export function ContractList({
  contracts,
  open,
  active,
  maxTries,
  blocked = false,
  busy = false,
  onStart,
  day,
  daily,
  kind,
  partial,
}) {
  const { t } = useTranslation();
  const listId = useId();
  const view = useMemo(
    () =>
      contractListView({
        contracts,
        open,
        active,
        maxTries,
        day,
        daily,
        kind,
        partial,
      }),
    [contracts, open, active, maxTries, day, daily, kind, partial],
  );
  const period = useWendaoNow((seconds) =>
    contractPeriod(view.calendar, seconds),
  );
  if (contracts == null || (!view.rows.length && !view.partial)) return null;
  const regions = getRegionText(t);
  const tiers = getTierNames(t);
  const resources = getResourceNames(t);
  return (
    <>
      <ContractsAdvisorPanel
        key={view.calendar.day}
        view={view}
        period={period}
        busy={busy}
        blocked={blocked}
      />
      <div className='dl-list'>
        {view.rows.map((c) => {
          const status = contractStatus(c, view, period, blocked, busy);
          const id = listId + '-' + c.id;
          return (
            <div key={c.id} className={`dl-row ${c.done ? 'is-done' : ''}`}>
              <div className='dl-row-top' id={id}>
                <span className={`dl-tier is-t${c.tier}`}>
                  {tiers[c.tier - 1]}
                </span>
                <strong className='dl-region-name'>
                  {regions[REGION_IDS[c.region]].name}
                </strong>
                <span className='dl-tries na-tabular-nums'>
                  {c.done
                    ? t('games.wendao.contractsAdvisor.done')
                    : c.tries === null
                      ? '—'
                      : t('games.wendao.contractsAdvisor.tries', {
                          n: c.tries,
                          max: view.maxTries,
                        })}
                </span>
              </div>
              <div className='dl-row-bottom'>
                <small className='dl-rewards' id={id + '-reward'}>
                  {contractRewardLine(c, resources, t)}
                </small>
                <button
                  type='button'
                  className='dl-accept'
                  aria-describedby={`${id} ${id}-reward`}
                  disabled={status !== 'ready'}
                  onClick={() => {
                    if (status === 'ready') onStart(c);
                  }}
                >
                  {t('接下')}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ActiveDuelNotice 是读到一场没打完的契约时的提示：页面关掉重开以后种子拿不回来了，只能放弃(用掉的挑战不退)。
export function ActiveDuelNotice({ active, busy, onGiveUp, confirm }) {
  const { t } = useTranslation();
  if (!active) return null;
  const kinds = getDuelKindNames(t);
  const kind = activeDuelKind(active);
  return (
    <div className='dl-active' role='status'>
      <span>
        {t('有一场{{kind}}没打完。离开后无法续战，本次挑战次数不退。', {
          kind:
            typeof kind === 'string' && Object.hasOwn(kinds, kind)
              ? kinds[kind]
              : '—',
        })}
      </span>
      <button
        type='button'
        className='dl-give-up'
        disabled={busy}
        onClick={() =>
          confirm({
            title: t('放弃这一场'),
            content: t('离开后无法续战，本次挑战次数不退，确定放弃吗？'),
            okType: 'danger',
            onOk: onGiveUp,
          })
        }
      >
        {t('放弃这一场')}
      </button>
    </div>
  );
}
