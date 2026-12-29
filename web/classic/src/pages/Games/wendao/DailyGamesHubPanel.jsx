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

import React, {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { Check, ChevronRight, Dices, Filter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PhoneSheet from './Sheet';
import { WendaoClockContext, useWendaoState } from './context';
import { deriveDailyGamesHub, hubUtcDay } from './daily_games_hub';
import './daily_games_hub.css';

const prefix = 'games.wendao.dailyGamesHub.';
const sections = ['all', 'world', 'cave', 'sect', 'journey', 'doufa'];
const noSubscription = () => () => {};

function GamesSheet({ onClose }) {
  const { t } = useTranslation();
  const shell = useWendaoState();
  // 只信任外壳的共享时钟。缺少时钟时，不用快照自己的 now 证明它仍是今日。
  const clock = useContext(WendaoClockContext);
  const getDay = () => hubUtcDay(clock?.getSnapshot());
  const day = useSyncExternalStore(
    clock?.subscribe ?? noSubscription,
    getDay,
    getDay,
  );
  const [openedDay] = useState(day);
  const [section, setSection] = useState('all');
  const [pendingOnly, setPendingOnly] = useState(false);
  const expired = day !== openedDay;
  const report = useMemo(
    () => (expired ? null : deriveDailyGamesHub(shell, day)),
    [expired, shell, day],
  );
  useLayoutEffect(() => {
    if (expired) onClose();
  }, [expired, onClose]);

  if (!report) return null;
  const { games, known, completed, go } = report;
  const visible = games.filter(
    (game) =>
      (section === 'all' || game.section === section) &&
      (!pendingOnly || game.status === 'pending'),
  );

  return (
    <PhoneSheet
      open
      fullHeight
      className='wd-games-hub'
      sheetId='daily-games-hub'
      testId='daily-games-hub'
      title={t(prefix + 'title')}
      onClose={onClose}
    >
      <div className='wd-games-summary'>
        <strong>
          {known
            ? t(prefix + 'progress', { completed, known })
            : t(prefix + 'unavailable')}
        </strong>
        <span>
          {t(prefix + 'coverage', {
            total: games.length,
            unknown: games.length - known,
          })}
        </span>
        <span>{t(prefix + 'rules')}</span>
      </div>
      <div
        role='group'
        aria-label={t(prefix + 'sections')}
        className='wd-games-sections'
      >
        {sections.map((key) => (
          <button
            key={key}
            type='button'
            aria-pressed={section === key}
            onClick={() => setSection(key)}
          >
            {t(prefix + key)}
          </button>
        ))}
      </div>
      <div className='wd-games-controls'>
        <button
          type='button'
          aria-pressed={pendingOnly}
          onClick={() => setPendingOnly((current) => !current)}
        >
          {pendingOnly ? (
            <Check size={16} aria-hidden />
          ) : (
            <Filter size={16} aria-hidden />
          )}
          {t(prefix + 'pendingOnly')}
        </button>
        <span role='status'>
          {t(prefix + 'matches', { n: visible.length })}
        </span>
      </div>
      {visible.length === 0 ? (
        <p className='wd-games-empty'>{t(prefix + 'empty')}</p>
      ) : (
        <ul className='wd-games-list'>
          {visible.map(({ id, title, section, status, target }) => {
            const name = t(title);
            return (
              <li key={id} data-game={id} className='wd-games-item'>
                <div className='wd-games-meta'>
                  <span>{t(prefix + section)}</span>
                  <strong data-status={status}>{t(prefix + status)}</strong>
                </div>
                <h3>{name}</h3>
                <p>{t(prefix + id)}</p>
                <button
                  type='button'
                  aria-label={t(prefix + 'goTo', { name })}
                  disabled={!go}
                  onClick={() => {
                    onClose();
                    go?.(target);
                  }}
                >
                  {t(prefix + 'go')}
                  <ChevronRight size={16} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </PhoneSheet>
  );
}

const DailyGamesHubPanel = React.memo(function DailyGamesHubPanel() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const title = t(prefix + 'title');
  return (
    <>
      <button
        type='button'
        className='wd-hud-icon-btn wd-games-trigger'
        data-testid='wendao-hud-daily-games'
        aria-label={title}
        aria-haspopup='dialog'
        aria-expanded={open}
        title={title}
        onClick={(event) => {
          // 触屏浏览器不一定在点击时聚焦按钮，先为 PhoneSheet 记下返回位置。
          event?.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        <Dices size={18} aria-hidden />
        <span className='wd-hud-btn-label'>{t(prefix + 'entry')}</span>
      </button>
      {open && <GamesSheet onClose={close} />}
    </>
  );
});

export default DailyGamesHubPanel;
