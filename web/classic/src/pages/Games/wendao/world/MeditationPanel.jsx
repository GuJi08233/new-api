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
import Button from '../doufa/DoufaButton';
import { useTranslation } from 'react-i18next';
import { formatAmount } from '../../sect/parts';
import { useWendaoShell } from '../shell';
import { REGION_IDS, getRegionText } from '../duel/text';
import MeditationAdvisorPanel from './MeditationAdvisorPanel';
import { isTravelActive } from './meditation_advisor';

// 灵脉只是自然闭关的一个倍率，修为随主角同步结清，离座不另发一份奖励。
export default function MeditationPanel({
  meditation,
  hero,
  sect,
  region,
  travel = hero?.travel,
  blocked,
  riftActive,
  busy,
  compact = false,
  onStart,
  onLeave,
}) {
  const { t } = useTranslation();
  const { go } = useWendaoShell();
  if (!meditation) return null;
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
  const active = meditation.active;
  const traveling = isTravelActive(travel);
  // DailyView.reset_at is the server's local midnight. Only pair it with
  // a snapshot for that same day, never with a ticking client clock.
  const daily = sect?.daily;
  const snapshotTime = meditation.now ?? hero?.now;
  const secondsToReset =
    daily?.day &&
    daily.day === hero?.tide?.day &&
    Number.isSafeInteger(daily.reset_at) &&
    Number.isSafeInteger(snapshotTime) &&
    snapshotTime > 0
      ? daily.reset_at - snapshotTime
      : null;
  const selected = active ? active.region : region;
  const regionName = Number.isInteger(selected)
    ? regions[regionIds[selected]]?.name
    : null;
  const veinName =
    selected === 5
      ? t('归墟星脉')
      : t('{{region}}灵脉', { region: regionName || t('未知') });
  const bonus = active?.bonus_pct ?? meditation.bonuses?.[selected];
  const rate = active?.rate ?? meditation.rates?.[selected];
  const available = meditation.available?.[region];
  const hasRate =
    Number.isFinite(bonus) && bonus >= 0 && Number.isFinite(rate) && rate >= 0;

  return (
    <section className={compact ? 'dl-sheet-panel' : 'df-card'}>
      {!compact && <div className='df-title'>{t('灵脉打坐')}</div>}
      <p className='df-lead'>
        {t(
          '在已到达地域的灵脉打坐，持续提高自然闭关速度；每次离线补算最多 12 小时。',
        )}
      </p>
      <p className='df-muted'>
        {t(
          '加成只用于自然闭关，不提高丹药或游历收益。打坐期间不能游历或进入斗法；离座后可切换地域。',
        )}
      </p>
      {active ? (
        <>
          <div className='dl-heading'>
            {t('正在{{vein}}打坐', { vein: veinName })}
          </div>
          {hasRate &&
            Number.isFinite(active.base_rate) &&
            active.base_rate >= 0 && (
              <div className='dl-rate-box is-jade na-tabular-nums'>
                {t('基础闭关 {{base}}/时 × (1 + 灵脉 {{pct}}%) = {{rate}}/时', {
                  base: formatAmount(active.base_rate),
                  pct: bonus,
                  rate: formatAmount(rate),
                })}
              </div>
            )}
          <p className='df-muted'>
            {t('修为已随闭关自动结算，离座不会重复领取。')}
          </p>
          <div className='df-actions'>
            <Button
              theme='solid'
              block={compact}
              aria-busy={busy}
              disabled={busy || !active.token}
              onClick={() => onLeave(active.token)}
            >
              {t('离开灵脉')}
            </Button>
          </div>
        </>
      ) : (
        <>
          {hasRate && (
            <div className='dl-rate-box is-jade na-tabular-nums'>
              {t('灵脉加成 +{{pct}}% · 自然闭关 {{rate}}/时', {
                pct: bonus,
                rate: formatAmount(rate),
              })}
            </div>
          )}
          {available === false && (
            <p className='df-muted'>
              {region === 5
                ? t(
                    '通过归墟海「退潮礁滩」或突破炼虚境后，方可在归墟星脉打坐。',
                  )
                : t('先在历练中通过这个地域的任意节点，才能使用这里的灵脉。')}
            </p>
          )}
          {traveling && (
            <p className='df-muted'>{t('先结束游历，再到灵脉打坐。')}</p>
          )}
          {blocked && (
            <p className='df-muted'>
              {t('先完成或退出进行中的斗法，再开始打坐。')}
            </p>
          )}
          {riftActive && (
            <div className='dl-active'>
              <span>
                {t('九幽秘境还有一轮未结束，先打完或放弃这一轮再来打坐。')}
              </span>
              <Button onClick={() => go({ part: 'abyss' })}>
                {t('去秘境')}
              </Button>
            </div>
          )}
          <div className='df-actions'>
            <Button
              theme='solid'
              block={compact}
              aria-busy={busy}
              disabled={
                busy || !available || traveling || blocked || riftActive
              }
              onClick={() => onStart(region)}
            >
              {t('在{{vein}}打坐', { vein: veinName })}
            </Button>
          </div>
        </>
      )}
      <MeditationAdvisorPanel
        meditation={meditation}
        hero={hero}
        sect={sect}
        secondsToReset={secondsToReset}
        region={region}
        travel={traveling}
      />
    </section>
  );
}
