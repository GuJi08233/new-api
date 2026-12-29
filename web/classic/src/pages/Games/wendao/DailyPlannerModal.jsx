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

import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleHelp,
  Compass,
  Flame,
  Lock,
  Map,
  MoonStar,
  MountainSnow,
  Sun,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PhoneOverlay } from './Sheet';
import { useWendaoState } from './context';
import {
  dailyPlannerInputs,
  dailyPlannerSnapshot,
} from './daily_planner_advisor';
import './daily_planner.css';
import DailyPlannerAdvisorPanel from './DailyPlannerAdvisorPanel';

const groupIcons = {
  cave: Flame,
  world: Map,
  sect: MountainSnow,
  alliance: Users,
  doufa: Swords,
};
const statusIcons = {
  done: CheckCircle2,
  available: Circle,
  locked: Lock,
  unknown: CircleHelp,
};

function useDailyPlanner(shell) {
  const { hero, sect, world, todos } = dailyPlannerInputs(shell);
  return useMemo(
    () => dailyPlannerSnapshot({ hero, sect, world, todos }),
    [hero, sect, world, todos],
  );
}

const PlannerProgress = React.memo(function PlannerProgress({
  planner,
  compact,
}) {
  const { t } = useTranslation();
  const { daily, weekly } = planner;
  return (
    <span className='wd-planner-progress na-tabular-nums'>
      {[daily, weekly].map(({ done, total, percent }, index) => {
        const Icon = index ? MoonStar : Sun;
        return (
          <span className='wd-planner-period' key={index}>
            <Icon size={15} aria-hidden />
            <span>
              {t(
                index
                  ? 'wendao.dailyPlanner.week'
                  : 'wendao.dailyPlanner.today',
              )}
            </span>
            <b>{total ? `${done}/${total}` : '—'}</b>
            {!compact && (
              <>
                <strong>{total ? `${percent}%` : '—'}</strong>
                <span className='wd-planner-track' aria-hidden>
                  <span style={{ width: `${percent}%` }} />
                </span>
              </>
            )}
          </span>
        );
      })}
    </span>
  );
});

const CardProgress = React.memo(function CardProgress() {
  const planner = useDailyPlanner(useWendaoState());
  return <PlannerProgress planner={planner} compact />;
});

const PlannerRow = React.memo(function PlannerRow({
  item,
  showPeriod,
  onClose,
  go,
}) {
  const { t } = useTranslation();
  const { key, status, progress, claimable } = item;
  const StatusIcon = statusIcons[status];
  const done = status === 'done';
  const Row = done ? 'div' : 'button';
  const navigate = () => {
    onClose?.();
    go?.(item.target);
  };
  return (
    <Row
      className={`wd-planner-row is-${status}`}
      data-testid={`daily-planner-item-${key}`}
      type={done ? undefined : 'button'}
      onClick={done ? undefined : navigate}
    >
      <StatusIcon size={16} aria-hidden />
      <span className='wd-planner-name'>
        {t(`wendao.dailyPlanner.item.${key}`)}
        {item.period === 'weekly' && showPeriod && (
          <small>{t('wendao.dailyPlanner.filter.weekly')}</small>
        )}
        {progress && (
          <small className='na-tabular-nums'>
            {progress.done}/{progress.total}
          </small>
        )}
      </span>
      <span className='wd-planner-state'>
        {claimable
          ? t('wendao.dailyPlanner.claimable')
          : t(`wendao.dailyPlanner.status.${status}`)}
      </span>
      {!done && <ChevronRight size={16} aria-hidden />}
    </Row>
  );
});

const PlannerList = React.memo(function PlannerList({ onClose }) {
  const { t } = useTranslation();
  const shell = useWendaoState();
  const planner = useDailyPlanner(shell);
  const { groups } = planner;
  const [period, setPeriod] = useState('all');
  const [group, setGroup] = useState('all');
  const visible = groups
    .filter(({ key }) => group === 'all' || group === key)
    .map(({ key, items }) => ({
      key,
      items: items.filter((item) => period === 'all' || item.period === period),
    }))
    .filter(({ items }) => items.length);

  return (
    <>
      <PlannerProgress planner={planner} />
      <p className='wd-planner-caption'>{t('wendao.dailyPlanner.scope')}</p>
      <DailyPlannerAdvisorPanel
        dayKey={planner.utcDay + '/' + planner.localDay}
        planner={planner}
      />
      <div className='wd-planner-filters'>
        <div role='group' aria-label={t('wendao.dailyPlanner.period')}>
          {['all', 'daily', 'weekly'].map((key) => (
            <button
              key={key}
              type='button'
              data-testid={`daily-planner-filter-${key}`}
              aria-pressed={period === key}
              onClick={() => setPeriod(key)}
            >
              {t(`wendao.dailyPlanner.filter.${key}`)}
            </button>
          ))}
        </div>
        <select
          aria-label={t('wendao.dailyPlanner.group')}
          value={group}
          onChange={(event) => setGroup(event.target.value)}
        >
          <option value='all'>{t('wendao.dailyPlanner.group.all')}</option>
          {groups.map(({ key }) => (
            <option key={key} value={key}>
              {t(`wendao.dailyPlanner.group.${key}`)}
            </option>
          ))}
        </select>
      </div>
      <div className='wd-planner-list' key={period + group}>
        {visible.map(({ key, items }) => {
          const Icon = groupIcons[key];
          return (
            <section
              key={key}
              className='wd-planner-group'
              data-testid={`daily-planner-group-${key}`}
            >
              <h3>
                <Icon size={16} aria-hidden />
                {t(`wendao.dailyPlanner.group.${key}`)}
              </h3>
              {items.map((item) => (
                <PlannerRow
                  key={item.key}
                  item={item}
                  showPeriod={period === 'all'}
                  onClose={onClose}
                  go={shell?.go}
                />
              ))}
            </section>
          );
        })}
        {!visible.length && (
          <p role='status'>{t('wendao.dailyPlanner.empty')}</p>
        )}
      </div>
    </>
  );
});

export const DailyPlannerModal = React.memo(function DailyPlannerModal({
  open,
  onClose,
}) {
  const { t } = useTranslation();
  if (!open) return null;
  const title = t('wendao.dailyPlanner.heading');
  return (
    <PhoneOverlay
      open
      onBack={onClose}
      ariaLabel={title}
      zIndex={183}
      className='wd-planner-overlay'
      testId='daily-planner-modal'
    >
      <div
        className='wd-planner-layer'
        onClick={(e) => e.target === e.currentTarget && onClose?.()}
      >
        <section className='wd-planner-modal'>
          <header>
            <Compass size={26} aria-hidden />
            <h2>{title}</h2>
            <button type='button' aria-label={t('关闭')} onClick={onClose}>
              <X size={19} aria-hidden />
            </button>
          </header>
          <PlannerList onClose={onClose} />
        </section>
      </div>
    </PhoneOverlay>
  );
});

export const DailyPlannerCard = React.memo(function DailyPlannerCard({
  compact = false,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const title = t('wendao.dailyPlanner.heading');
  return (
    <>
      <button
        type='button'
        aria-haspopup='dialog'
        aria-expanded={open}
        title={title}
        aria-label={compact ? title : undefined}
        className={
          compact ? 'wd-hud-icon-btn wd-hud-planner' : 'wd-planner-card'
        }
        data-testid={
          compact ? 'wendao-hud-daily-planner' : 'daily-planner-card'
        }
        onClick={() => setOpen(true)}
      >
        <Compass size={compact ? 18 : 22} aria-hidden />
        {compact ? (
          <span className='wd-hud-btn-label'>
            {t('wendao.dailyPlanner.entry')}
          </span>
        ) : (
          <>
            <strong>{title}</strong>
            <CardProgress />
            <ChevronRight size={17} aria-hidden />
          </>
        )}
      </button>
      {open && <DailyPlannerModal open onClose={close} />}
    </>
  );
});

export default DailyPlannerModal;
