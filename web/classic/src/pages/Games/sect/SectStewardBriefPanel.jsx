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
import { BellRing, Check, ChevronDown, ChevronUp, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoDeadline } from '../wendao/context';
import SectStewardAdvisorPanel, {
  sectBriefItemLabel,
} from './SectStewardAdvisorPanel';
import {
  hasFoundedSect,
  sectStewardView,
  stewardAllianceView,
  stewardBoard,
  stewardBriefDeadlines,
} from './sect_steward_advisor';
import './sect_brief.css';

const GROUP_TEXT = {
  immediate: 'wendao.sectBrief.group.immediate',
  today: 'wendao.sectBrief.group.today',
  longTerm: 'wendao.sectBrief.group.longTerm',
};

// These cards share the current tab. A tab change alone would leave the
// player looking at the same list, sometimes several screens from the card.
const OVERVIEW_CARDS = {
  event: '.sc-event',
  pending_story: '.sc-story-card',
  daily: '.sc-daily',
  weekly_exam: '.sc-exam',
  merit_stele: '.sc-merit',
  spirit_spring: '.sc-spirit-spring',
  patrol_bounty: '.sc-patrol-bounty',
  dao_riddle: '.sc-riddle',
  tome_study: '.sc-man-panel',
  tome_milestone: '.sc-man-panel',
  grand_array: '.sc-ga-panel',
  officer: '.sc-officers',
  theme: '.sc-theme-panel',
  building: '.sc-buildings',
};

function countLabel(item, t) {
  return item.count > 1
    ? t('wendao.sectBrief.detail.count', { n: item.count })
    : t('wendao.sectBrief.detail.available');
}

function BriefItem({ item, onOpenTab, t, label, detail }) {
  const jump = (event) => {
    if (item.id === 'expedition') {
      onOpenTab?.('missions', 'expedition');
      return;
    }
    onOpenTab?.(item.tab);
    if (item.tab === 'overview') {
      event?.currentTarget
        ?.closest?.('.sc-body')
        ?.querySelector(OVERVIEW_CARDS[item.id])
        ?.scrollIntoView?.({ block: 'center' });
    }
  };
  return (
    <li className='sc-sect-brief-item'>
      <button
        type='button'
        className='sc-sect-brief-jump'
        data-testid={`sect-brief-item-${item.id}`}
        onClick={jump}
      >
        <span className='sc-sect-brief-item-icon' aria-hidden='true'>
          <Compass size={15} />
        </span>
        <span className='sc-sect-brief-item-copy'>
          <strong>{label ?? sectBriefItemLabel(item, t)}</strong>
          <small>{detail ?? countLabel(item, t)}</small>
        </span>
        <span className='sc-sect-brief-item-arrow' aria-hidden='true'>
          →
        </span>
      </button>
    </li>
  );
}

function BriefGroup({ group, onOpenTab, t }) {
  const items = group?.items || [];
  return (
    <section className='sc-sect-brief-group'>
      <h5>{t(GROUP_TEXT[group.key] || GROUP_TEXT.longTerm)}</h5>
      {items.length ? (
        <ul>
          {items.map((item) => (
            <BriefItem
              key={`${item.id}-${item.tab}`}
              item={item}
              onOpenTab={onOpenTab}
              t={t}
            />
          ))}
        </ul>
      ) : (
        <p className='sc-sect-brief-empty'>
          {t(`wendao.sectBrief.empty.${group.key}`)}
        </p>
      )}
    </section>
  );
}

// This component is mounted only while the disclosure is open. Production
// rates are automatic, and changing a stance has a cooldown, no daily quota.
function BriefContent({ snapshot, loadAlliance, onOpenTab, t }) {
  const { sect, outposts, allianceView } = snapshot;
  const deadlines = useMemo(() => stewardBriefDeadlines(snapshot), [snapshot]);
  const boundary = useWendaoDeadline(deadlines);
  const [alliance, setAlliance] = useState();
  useEffect(() => {
    if (allianceView || !loadAlliance) return;
    let active = true;
    loadAlliance().then((view) => {
      if (active) setAlliance(stewardAllianceView(view) ?? null);
    });
    return () => {
      active = false;
    };
  }, [allianceView, loadAlliance]);

  const view = allianceView ?? alliance;
  const board = useMemo(
    () => stewardBoard({ ...snapshot, allianceView: view }, boundary),
    [snapshot, view, boundary],
  );
  const { brief, now } = board;
  const array = sect.grand_array;
  const switching =
    array?.unlocked === true &&
    Number.isSafeInteger(array.level) &&
    array.level > 0 &&
    now > 0 &&
    (array.switch_at === undefined ||
      (Number.isSafeInteger(array.switch_at) &&
        array.switch_at >= 0 &&
        array.switch_at <= now)) &&
    !brief.longTerm.some((item) => item.id === 'grand_array');
  const rates = {};
  let producing = false;
  for (const resource of ['stone', 'herb', 'ore']) {
    const rate = outposts?.total?.[resource];
    const amount = Number.isFinite(rate) && rate > 0 ? rate : 0;
    if (amount > 0) producing = true;
    rates[resource] = amount.toLocaleString(undefined, {
      maximumFractionDigits: 2,
    });
  }

  return (
    <div className='sc-sect-brief-body'>
      <SectStewardAdvisorPanel snapshot={board} />
      {loadAlliance && !view && (
        <p className='sc-sect-brief-empty' role='status'>
          {t('仙盟')} ·{' '}
          {view === undefined ? t('加载中') : t('加载失败，请刷新重试')}
        </p>
      )}
      {brief.allClear ? (
        (!loadAlliance || view) && (
          <p className='sc-sect-brief-all-clear' role='status'>
            <Check size={16} aria-hidden='true' />
            {t('wendao.sectBrief.allClear')}
          </p>
        )
      ) : (
        <>
          <strong role='status'>
            {t('wendao.sectBrief.count', { n: brief.total })}
          </strong>
          {brief.groups.map((group) => (
            <BriefGroup
              key={group.key}
              group={group}
              onOpenTab={onOpenTab}
              t={t}
            />
          ))}
        </>
      )}
      {(producing || switching) && (
        <div className='sc-sect-brief-group'>
          <h5>{t('wendao.sectBrief.section.facilities')}</h5>
          <ul>
            {producing && (
              <BriefItem
                item={{ id: 'outpost_yield', tab: 'outposts' }}
                label={[t('下院合计'), t('每小时')].join(' · ')}
                detail={t(
                  '灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}}',
                  rates,
                )}
                onOpenTab={onOpenTab}
                t={t}
              />
            )}
            {switching && (
              <BriefItem
                item={{ id: 'grand_array', tab: 'overview' }}
                label={t('护山大阵')}
                detail={t('五行阵势')}
                onOpenTab={onOpenTab}
                t={t}
              />
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function SectStewardBriefPanel(props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { sect, outposts, occupied, agendaTodos, allianceView } = props;
  const founded = useMemo(() => hasFoundedSect(sect), [sect]);
  const snapshot = useMemo(
    () =>
      open && founded
        ? sectStewardView(
            { sect, outposts, occupied, agendaTodos, allianceView },
            founded,
          )
        : null,
    [open, founded, sect, outposts, occupied, agendaTodos, allianceView],
  );
  const day = snapshot?.sect.daily?.day;
  const time = snapshot?.now;
  const utcDay = Number.isSafeInteger(time) ? Math.floor(time / 86400) : 0;
  return (
    <details
      className='sc-sect-brief'
      data-testid='sect-steward-brief'
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className='sc-sect-brief-title'>
          <BellRing size={17} aria-hidden='true' />
          <span>
            <strong>{t('wendao.sectBrief.title')}</strong>
            <small>{t('wendao.sectBrief.subtitle')}</small>
          </span>
        </span>
        <span className='sc-sect-brief-summary'>
          {founded
            ? t('wendao.sectBrief.jumpHint')
            : t('wendao.sectBrief.notFounded')}
        </span>
        {open ? (
          <ChevronUp size={18} aria-hidden />
        ) : (
          <ChevronDown size={18} aria-hidden />
        )}
      </summary>
      {open && founded && (
        <BriefContent
          key={JSON.stringify([typeof day === 'string' ? day : '', utcDay])}
          snapshot={snapshot}
          loadAlliance={props.loadAlliance}
          onOpenTab={props.onOpenTab}
          t={t}
        />
      )}
    </details>
  );
}

export default React.memo(SectStewardBriefPanel);
