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

import React, { useMemo } from 'react';
import { formatAmount, formatLeft } from '../sect/format';
import { getResourceNames } from '../sect/text';
import { getRegionText, REGION_IDS } from './duel/text';
import { travelNumberOptions } from './world/travel_snapshot';
import AgendaReportAdvisorPanel, {
  agendaReportLabel,
} from './AgendaReportAdvisorPanel';
import {
  REPORT_MATERIALS,
  returnReportSnapshot,
} from './agenda_report_advisor';

// 目标与待办共用跳转协议；地域零是青岚山，不能因为 falsy 被丢掉。
export function agendaTarget(item) {
  const target = { part: item.part };
  if (item.tab) target.tab = item.tab;
  if (item.view) target.view = item.view;
  if (item.part === 'journey' && item.s) target.node = item.s;
  if (item.part === 'world') {
    target.region = item.region ?? 0;
    if (item.key === 'travel' || item.key === 'meditation')
      target.view = item.key;
    else if (item.key === 'duel') target.view = 'bounties';
  }
  return target;
}

// 兼容旧服务端返回的强制 path 步骤：把旧 path 移出完成分母与下一步，另作散修可选入口。
export function splitGuideSteps(guide) {
  const steps = [];
  let legacyPath = null;
  for (const step of guide || []) {
    if (!step) continue;
    if (step.key === 'path') {
      legacyPath = step;
    } else {
      steps.push(step);
    }
  }
  return { steps, legacyPath };
}

const hasActiveSession = (val) =>
  Boolean(
    val &&
      typeof val === 'object' &&
      (val.token != null ||
        val.started != null ||
        val.started_at != null ||
        val.at != null ||
        val.elapsed != null ||
        val.bonus_pct != null ||
        val.region != null),
  );

const activeFromEnvelope = (raw, fallback) => {
  if (
    raw &&
    typeof raw === 'object' &&
    ('active' in raw ||
      Array.isArray(raw.available) ||
      Array.isArray(raw.bonuses) ||
      Array.isArray(raw.rates))
  ) {
    return hasActiveSession(raw.active) ? raw.active : null;
  }
  if (hasActiveSession(fallback)) return fallback;
  return hasActiveSession(raw) ? raw : null;
};

// A5 登顶（goal.key === 'summit'）共用推荐选择器：PhoneShell 顶栏动态条与 Agenda 目标面板共享同一优先级结果。
// 顺序：未完进行中活动 -> 可挑战的周天试炼 -> 可继续的支线 -> 已开放的悬赏 -> 回退「回顾问心阶」与「查看世界」，绝不编造第 51 阶。
export function selectSummitRecommendation({
  agenda,
  hero,
  worldState,
  t,
  text,
}) {
  if (agenda?.goal?.key !== 'summit') return null;
  const todos = agenda.todos || [];
  const activeDuel = worldState?.duelBook?.active || null;
  const travel = activeFromEnvelope(worldState?.travel, hero?.travel);
  const meditation = activeFromEnvelope(
    worldState?.meditation,
    hero?.meditation,
  );
  const title = t('问心无愧');

  if (hero?.battle) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'battle',
        urgent: true,
        label: t('有一场仗还没打完'),
        target: { part: 'journey' },
      },
      secondary: null,
    };
  }
  if (activeDuel) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'duel',
        urgent: true,
        label: t('有一场斗法契约尚未结束'),
        target:
          activeDuel.kind === 'bounty'
            ? { part: 'world', view: 'bounties' }
            : { part: 'sect', tab: 'overview' },
      },
      secondary: null,
    };
  }
  if (worldState?.riftActive) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'rift',
        urgent: true,
        label: t('九幽秘境探索中'),
        target: { part: 'abyss' },
      },
      secondary: null,
    };
  }
  if (travel) {
    const region =
      text?.regions?.[REGION_IDS[travel.region ?? 0]]?.name || '';
    return {
      title,
      isFallback: false,
      primary: {
        key: 'travel',
        urgent: false,
        label: t('正在{{region}}游历，结束后领取收获', { region }),
        target: { part: 'world', region: travel.region ?? 0, view: 'travel' },
      },
      secondary: null,
    };
  }
  if (meditation) {
    const regionIdx = meditation.region ?? 0;
    const region = text?.regions?.[REGION_IDS[regionIdx]]?.name || '';
    return {
      title,
      isFallback: false,
      primary: {
        key: 'meditation',
        urgent: false,
        label: t('正在{{region}}灵脉打坐，离座后继续历练', { region }),
        target: { part: 'world', region: regionIdx, view: 'meditation' },
      },
      secondary: null,
    };
  }
  const travelReady = todos.find((item) => item.key === 'travel_ready');
  if (travelReady) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'travel_ready',
        urgent: true,
        label: t('游历收益已满 12 小时，可以结束领取了'),
        target: agendaTarget(travelReady),
      },
      secondary: null,
    };
  }
  const trial = todos.find((item) => item.key === 'trial' && item.n > 0);
  if (trial) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'trial',
        urgent: false,
        label: t('周天试炼还有 {{n}} 关没过', { n: trial.n }),
        target: agendaTarget(trial),
      },
      secondary: null,
    };
  }
  const side = todos.find((item) => item.key === 'side' && item.n > 0);
  if (side) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'side',
        urgent: false,
        label: t('{{n}} 段支线可以接着走', { n: side.n }),
        target: agendaTarget(side),
      },
      secondary: null,
    };
  }
  const bounties = todos.find((item) => item.key === 'bounties' && item.n > 0);
  if (bounties) {
    return {
      title,
      isFallback: false,
      primary: {
        key: 'bounties',
        urgent: false,
        label: t('悬赏榜还有 {{n}} 张契约可接', { n: bounties.n }),
        target: agendaTarget(bounties),
      },
      secondary: null,
    };
  }
  return {
    title,
    isFallback: true,
    primary: {
      key: 'review_steps',
      urgent: false,
      label: t('回顾问心阶'),
      target: { part: 'journey', tab: 'steps' },
    },
    secondary: {
      key: 'view_world',
      urgent: false,
      label: t('查看世界'),
      target: { part: 'world', region: 0 },
    },
  };
}

function reportGains({ kind, seconds, gains }, resources, t) {
  const time = seconds === null ? '—' : formatLeft(seconds, t);
  const n = gains.exp?.toLocaleString(undefined, travelNumberOptions) ?? '—';
  if (kind === 'cave' || kind === 'vein')
    return t('补算 {{time}} · 修为 +{{n}}', { time, n });

  const keys =
    kind === 'travel' ? [...REPORT_MATERIALS, 'essence'] : REPORT_MATERIALS;
  const materials = keys
    .filter((key) => gains[key] > 0)
    .map((key) => `${resources[key]} +${formatAmount(gains[key])}`)
    .join(' · ');
  const amounts =
    materials || (keys.every((key) => gains[key] === 0) ? t('没有') : '—');
  return kind === 'travel'
    ? t('累计 {{time}} · 修为 +{{n}} · {{gains}}', { time, n, gains: amounts })
    : t('补算 {{time}} · {{gains}}', { time, gains: amounts });
}

// Share the validated snapshot with the advisor. Whole-trip gains remain pending.
export function ReturnReport({ report, text, t, onClose }) {
  const snapshot = useMemo(() => returnReportSnapshot(report), [report]);
  const { away, rows, partial } = snapshot;
  const resources = text?.resources ?? getResourceNames(t);
  const regions = text?.regions ?? getRegionText(t);
  return (
    <div className='wd-back'>
      <div className='wd-back-text' role='status'>
        <strong>
          {away === null
            ? t('收益')
            : t('离开了 {{time}}，这次回流结算如下：', {
                time: formatLeft(away, t),
              })}
        </strong>
        <ul className='wd-back-items'>
          {rows.map((row) => {
            const { kind, capped, cap } = row;
            return (
              <li key={kind}>
                <span className='wd-back-label'>
                  {agendaReportLabel(row, regions, t)}
                </span>
                <span>{reportGains(row, resources, t)}</span>
                {kind === 'travel' ? (
                  <em>
                    {capped
                      ? t('已达本次行程上限，结束游历后入账')
                      : t('结束游历后入账')}
                  </em>
                ) : (
                  capped && (
                    <em>
                      {t('已达 {{time}}补算上限', { time: formatLeft(cap, t) })}
                    </em>
                  )
                )}
              </li>
            );
          })}
          {partial && <li>{t('games.wendao.agendaReportAdvisor.partial')}</li>}
          {!rows.length && !partial && (
            <li>{t('这次没有可入账或待领取的收益。')}</li>
          )}
        </ul>
      </div>
      <button type='button' className='wd-back-close' onClick={onClose}>
        {t('知道了')}
      </button>
      <AgendaReportAdvisorPanel snapshot={snapshot} />
    </div>
  );
}
