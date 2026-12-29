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
import { Button } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { CostChips, formatLeft } from '../../sect/parts';
import { useWendaoShell } from '../shell';
import { useWendaoNow } from '../store';
import { REGION_IDS, getRegionText } from '../duel/text';
import TravelAdvisorPanel from './TravelAdvisorPanel';
import { travelAdvisorView } from './travel_advisor';
import {
  TRAVEL_CAP_SECONDS,
  cultivation,
  quantity,
  travelCap,
  travelMaterials,
  travelNumberOptions,
  validRegion,
} from './travel_snapshot';

export function travelElapsed(travel, time, receivedAt = 0) {
  const active = travel?.active;
  if (!active) return 0;
  let elapsed = quantity(active.elapsed) ?? 0;
  if (quantity(active.started) && quantity(time)) {
    elapsed = Math.max(elapsed, time - active.started);
  } else if (quantity(travel.now) && quantity(time)) {
    elapsed += Math.max(0, time - travel.now);
  } else if (quantity(receivedAt)) {
    elapsed += Math.max(0, Math.floor((Date.now() - receivedAt) / 1000));
  }
  return Math.min(travelCap(active), elapsed);
}

// 收益始终展示服务端核算值；进度条共用统一 Store 的 1 秒时钟 now，每分钟由统一心跳同步收益。
export default function TravelPanel({
  travel,
  atlas,
  region,
  now: nowProp,
  receivedAt = 0,
  blocked,
  riftActive,
  meditation,
  busy,
  loot,
  compact = false,
  onStart,
  onFinish,
}) {
  const { t, i18n } = useTranslation();
  const format = React.useMemo(
    () => new Intl.NumberFormat(i18n.language, travelNumberOptions).format,
    [i18n.language],
  );
  const { go } = useWendaoShell();
  const advisorView = React.useMemo(
    () => travelAdvisorView({ travel, atlas, region }),
    [travel, atlas, region],
  );
  const now = useWendaoNow(
    (time) => nowProp ?? (travel?.active ? time : 0) ?? 0,
  );
  if (!travel) return null;

  const regionIds = REGION_IDS.includes('guixu')
    ? REGION_IDS
    : [...REGION_IDS, 'guixu'];
  const regions = {
    guixu: {
      name: t('归墟海'),
      desc: t('极东沧澜海尽头，潮落见倒悬灯塔与天外星宫'),
    },
    ...getRegionText(t),
  };
  const active = travel.active;

  const cap = travelCap(active);
  const elapsed = travelElapsed(travel, now, receivedAt);
  const capped = active && elapsed >= cap;
  const pct = (100 * elapsed) / cap;
  const selected = validRegion(region);
  const available =
    selected &&
    Array.isArray(travel.available) &&
    travel.available[region] === true;
  // Active trips only have a frozen rate. The current selection may be elsewhere.
  const rate = active
    ? active.rate
    : selected && Array.isArray(travel.rates) && travel.rates[region];
  const sea = regionIds[active ? active.region : region] === 'guixu';
  const rateExp = cultivation(rate?.exp);
  const essence = sea ? quantity(rate?.essence) : null;
  const rateValues = rate && {
    exp: rateExp === null ? '—' : format(rateExp),
    stone: quantity(rate.res?.stone) ?? '—',
    herb: quantity(rate.res?.herb) ?? '—',
    ore: quantity(rate.res?.ore) ?? '—',
    essence,
  };

  return (
    <section className={compact ? 'dl-sheet-panel' : 'df-card'}>
      {!compact && <div className='df-title'>{t('游历')}</div>}
      <p className='df-lead'>
        {t(
          '选择已到达的地域游历，结束时领取修为与材料；每次最多积累 12 小时，刷新不会重置上限。',
        )}
      </p>
      <p className='df-muted'>
        {t(
          '收益按出发时的实力固定，途中养成下次生效。游历时暂停闭关，不能进入历练、契约或九幽秘境斗法。',
        )}
      </p>
      {active ? (
        <>
          <div className='dl-heading'>
            {t('正在{{region}}游历', {
              region: regions[regionIds[active.region]]?.name ?? t('未知'),
            })}
          </div>
          <p className='df-muted na-tabular-nums'>
            {capped && cap === TRAVEL_CAP_SECONDS
              ? t('收益已达 12 小时上限，请结束游历领取。')
              : t('已积累 {{time}}，距收益上限还有 {{left}}', {
                  time: formatLeft(elapsed, t),
                  left: formatLeft(cap - elapsed, t),
                })}
          </p>
          <div
            className='df-bar dl-progress-bar'
            role='progressbar'
            aria-label={t('游历')}
            aria-valuemin={0}
            aria-valuemax={cap}
            aria-valuenow={Math.floor(elapsed)}
          >
            <span className='df-bar-fill is-hp' style={{ width: `${pct}%` }} />
            <span className='df-bar-text'>{t('待领取收益（每分钟同步）')}</span>
          </div>
          <div className='df-tags'>
            <span className='df-chip na-tabular-nums'>
              {t('修为 +{{n}}', {
                n: cultivation(active.exp) === null ? '—' : format(active.exp),
              })}
            </span>
            <CostChips cost={travelMaterials(active.res)} sign='+' />
            {sea && quantity(active.essence) > 0 && (
              <span className='df-chip na-tabular-nums'>
                {t('器魂 +{{n}}', { n: active.essence })}
              </span>
            )}
          </div>
          <p className='df-muted'>
            {t('修为在本境界圆满处停止，材料照常积累。')}
          </p>
          <div className='df-actions'>
            <Button
              theme='solid'
              block={compact}
              loading={busy}
              disabled={busy || !active.token || !onFinish}
              onClick={() => onFinish(active.token)}
            >
              {t('结束游历并领取')}
            </Button>
          </div>
        </>
      ) : (
        <>
          {!available && (
            <p className='df-muted'>
              {region === 5
                ? t('通过归墟海「退潮礁滩」或突破炼虚境后，方可在归墟海游历。')
                : t('先在历练中通过这个地域的任意节点，才能到这里游历。')}
            </p>
          )}
          {meditation && (
            <p className='df-muted'>{t('先离开灵脉，再开始游历。')}</p>
          )}
          {blocked && (
            <p className='df-muted'>
              {t('先完成或退出进行中的斗法，再开始游历。')}
            </p>
          )}
          {riftActive && (
            <div className='dl-active'>
              <span>
                {t('九幽秘境还有一轮未结束，先打完或放弃这一轮再来游历。')}
              </span>
              <Button size='small' onClick={() => go({ part: 'abyss' })}>
                {t('去秘境')}
              </Button>
            </div>
          )}
          <div className='df-actions'>
            <Button
              theme='solid'
              block={compact}
              loading={busy}
              disabled={
                busy ||
                !available ||
                blocked ||
                riftActive ||
                !!meditation ||
                !onStart
              }
              onClick={() => onStart(region)}
            >
              {t('在{{region}}开始游历', {
                region: regions[regionIds[region]]?.name ?? t('未知'),
              })}
            </Button>
          </div>
        </>
      )}
      {rate && typeof rate === 'object' && (
        <div className='dl-rate-box na-tabular-nums'>
          {essence > 0
            ? t(
                '每小时：修为 {{exp}} · 灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}} · 器魂 {{essence}}',
                rateValues,
              )
            : t(
                '每小时：修为 {{exp}} · 灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}}',
                rateValues,
              )}
        </div>
      )}
      {loot && <TravelLootNotice loot={loot} />}
      <TravelAdvisorPanel {...advisorView} />
    </section>
  );
}

export function TravelLootNotice({ loot }) {
  const { t, i18n } = useTranslation();
  return (
    <div className='dl-active is-loot' role='status'>
      <span>
        {t('游历已结束，修为 +{{n}}，材料已放入储物处。', {
          n:
            cultivation(loot.exp)?.toLocaleString(
              i18n.language,
              travelNumberOptions,
            ) ?? '—',
        })}
      </span>
      <CostChips cost={travelMaterials(loot.res)} sign='+' />
      {loot.curio && (
        <span className='df-chip'>
          {t('wendao.atlas.discovery', { name: t(loot.curio) })}
        </span>
      )}
      {REGION_IDS[loot.region] === 'guixu' && quantity(loot.essence) > 0 && (
        <span className='df-chip na-tabular-nums'>
          {t('器魂 +{{n}}', { n: loot.essence })}
        </span>
      )}
    </div>
  );
}
