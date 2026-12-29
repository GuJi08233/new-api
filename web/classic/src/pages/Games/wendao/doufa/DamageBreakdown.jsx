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

import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import DamageBreakdownAdvisorPanel from './DamageBreakdownAdvisorPanel';
import { practiceDamageShares } from './practice_history';

const damageAmount = (value) =>
  Number.isSafeInteger(value) && value > 0 ? value : 0;

// HUD 计时、冷却和移动均不改变来源。只有伤害变化时才重新换算百分比。
export default memo(function DamageBreakdown(props) {
  const {
    weaponDmg: weapon,
    skillDmg: skill,
    beastDmg: beast,
    compact,
  } = props;
  const { t } = useTranslation();
  const weaponDmg = damageAmount(weapon);
  const skillDmg = damageAmount(skill);
  const beastDmg = damageAmount(beast);
  const { weaponPct, skillPct, beastPct } = practiceDamageShares(
    weaponDmg,
    skillDmg,
    beastDmg,
  );
  return (
    <span
      className={compact ? 'df-dmg-breakdown is-compact' : 'df-dmg-breakdown'}
    >
      <span
        className='df-dmg-bar'
        role='img'
        aria-label={t('伤害占比：法宝 {{w}}%，法术 {{s}}%，灵兽 {{b}}%', {
          w: weaponPct,
          s: skillPct,
          b: beastPct,
        })}
      >
        <span
          className='df-dmg-seg is-weapon'
          style={{ flexGrow: weaponDmg }}
        />
        <span className='df-dmg-seg is-skill' style={{ flexGrow: skillDmg }} />
        <span className='df-dmg-seg is-beast' style={{ flexGrow: beastDmg }} />
      </span>
      <span className='df-dmg-legend na-tabular-nums'>
        <span className='df-dmg-legend-item'>
          <span className='df-dmg-dot is-weapon' aria-hidden />
          <span className='df-dmg-legend-label'>{t('法宝')}</span>
          {!compact && <strong>{weaponDmg}</strong>}
          <small>{weaponPct}%</small>
        </span>
        <span className='df-dmg-legend-item'>
          <span className='df-dmg-dot is-skill' aria-hidden />
          <span className='df-dmg-legend-label'>{t('法术')}</span>
          {!compact && <strong>{skillDmg}</strong>}
          <small>{skillPct}%</small>
        </span>
        <span className='df-dmg-legend-item'>
          <span className='df-dmg-dot is-beast' aria-hidden />
          <span className='df-dmg-legend-label'>{t('灵兽')}</span>
          {!compact && <strong>{beastDmg}</strong>}
          <small>{beastPct}%</small>
        </span>
      </span>
      {!compact && <DamageBreakdownAdvisorPanel snapshot={props} />}
    </span>
  );
});
