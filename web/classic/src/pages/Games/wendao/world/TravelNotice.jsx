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
import { useWendaoShell } from '../shell';
import '../duel/duel.css';

const extractActivity = (val) => {
  if (!val) return null;
  if (typeof val === 'object' && 'active' in val) {
    return val.active || null;
  }
  return val;
};

export default function TravelNotice({
  active,
  travel,
  meditation,
  onGoWorld,
}) {
  const { t } = useTranslation();
  const { go } = useWendaoShell();
  const activeTravel =
    travel !== undefined ? extractActivity(travel) : extractActivity(active);
  const activeMeditation = extractActivity(meditation);
  if (!activeTravel && !activeMeditation) return null;

  const targetView = activeMeditation ? 'meditation' : 'travel';
  const targetRegion =
    typeof activeMeditation === 'object' && activeMeditation?.region != null
      ? activeMeditation.region
      : typeof activeTravel === 'object' && activeTravel?.region != null
        ? activeTravel.region
        : undefined;

  const handleJump = () => {
    if (onGoWorld) {
      onGoWorld(targetView, targetRegion);
      return;
    }
    const target = { part: 'world', view: targetView };
    if (targetRegion !== undefined) target.region = targetRegion;
    go?.(target);
  };

  return (
    <div className='dl-active' role='status'>
      <span>
        {activeMeditation
          ? t('灵脉打坐期间不能进入斗法，请先回到世界离座。')
          : t('游历期间不能进入斗法，请先回到世界结束游历。')}
      </span>
      <Button size='small' onClick={handleJump}>
        {activeMeditation ? t('去离座') : t('去结束游历')}
      </Button>
    </div>
  );
}
