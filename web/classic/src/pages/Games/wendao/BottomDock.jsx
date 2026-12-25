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
import {
  Castle,
  Flame,
  Footprints,
  Map as MapIcon,
  MountainSnow,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { URGENT_KEYS, todoDockPart } from './Agenda';
import { useWendaoState } from './store';

const DOCK_TABS = [
  { key: 'journey', Icon: Footprints },
  { key: 'cave', Icon: Flame },
  { key: 'world', Icon: MapIcon },
  { key: 'sect', Icon: MountainSnow },
  { key: 'abyss', Icon: Castle },
];

const BottomDock = () => {
  const { part, setPart, agenda, combatLock } = useWendaoState();
  return (
    <DockTabs
      part={part}
      setPart={setPart}
      todos={agenda?.todos}
      combatLock={combatLock}
    />
  );
};

const DockTabs = React.memo(function DockTabs({
  part,
  setPart,
  todos,
  combatLock,
}) {
  const { t } = useTranslation();

  const labels = useMemo(
    () => ({
      journey: t('历练'),
      cave: t('洞府'),
      world: t('世界'),
      sect: t('宗门'),
      abyss: t('秘境'),
    }),
    [t],
  );

  const badgeByPart = useMemo(() => {
    const counts = {};
    const urgent = {};
    for (const todo of todos || []) {
      const targetPart = todoDockPart(todo);
      counts[targetPart] = (counts[targetPart] || 0) + 1;
      if (URGENT_KEYS.has(todo.key)) urgent[targetPart] = true;
    }
    return { counts, urgent };
  }, [todos]);

  return (
    <nav
      className={`wd-bottom-dock${combatLock ? ' is-combat-locked' : ''}`}
      data-testid='wendao-bottom-dock'
      aria-label={t('问道')}
    >
      {DOCK_TABS.map(({ key, Icon }) => {
        const isActive = part === key;
        const count = badgeByPart.counts[key] || 0;
        const isUrgent = Boolean(badgeByPart.urgent[key]);
        return (
          <button
            key={key}
            type='button'
            className={`wd-dock-tab${isActive ? ' is-active' : ''}${combatLock && !isActive ? ' is-locked' : ''}`}
            data-testid={`wendao-tab-${key}`}
            aria-current={isActive ? 'page' : undefined}
            aria-disabled={combatLock && !isActive ? 'true' : undefined}
            onClick={() => setPart(key)}
          >
            <span className='wd-dock-icon'>
              <Icon size={18} aria-hidden />
              {count > 0 && (
                <span
                  className={`wd-dock-badge na-tabular-nums${isUrgent ? ' is-urgent' : ''}`}
                  aria-label={t('{{n}} 件待办', { n: count })}
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </span>
            <span className='wd-dock-label'>{labels[key]}</span>
          </button>
        );
      })}
    </nav>
  );
});

export default BottomDock;
