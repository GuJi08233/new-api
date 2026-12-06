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

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { Sparkles, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gamePost } from '../../common/api';
import { playSound } from '../../common/sound';
import {
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from '../doufa/text';
import { useWendao } from '../store';

const API = '/api/game/wendao/duel';

// ArmsPanel 配置出战：从手上有的法宝里挑一到两件(先挑的先拿在手上)，从手上有的法术里挑一个。
// 兼容传入 { arms, busy, onEquip } 与 { book, onUpdated, compact, onClose } 两种调用方式，历练与世界共用。
export default function ArmsPanel({
  arms: armsProp,
  book,
  busy: externalBusy = false,
  onEquip,
  onUpdated,
  compact = false,
  onClose,
}) {
  const { t } = useTranslation();
  const shell = useWendao();
  const arms = armsProp || book?.arms || shell?.worldState?.duelBook?.arms;
  const initialWeapons = arms?.loadout?.weapons || [];
  const initialSkill = arms?.loadout?.skill || '';

  const [weapons, setWeapons] = useState(initialWeapons);
  const [skill, setSkill] = useState(initialSkill);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);

  const weaponNames = getWeaponNames(t);
  const weaponText = getWeaponText(t);
  const skillNames = getSkillNames(t);
  const skillText = getSkillText(t);

  const loadoutKey = `${initialWeapons.join(',')}|${initialSkill}`;
  useEffect(() => {
    setWeapons(arms?.loadout?.weapons || []);
    setSkill(arms?.loadout?.skill || '');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadoutKey]);

  if (!arms?.loadout) return null;

  // 点一件法宝：在里面就拿掉(至少留一件)，不在就加上；已经两件了，换掉后一件。
  const toggle = (id) =>
    setWeapons((current) => {
      if (current.includes(id)) {
        return current.length > 1 ? current.filter((w) => w !== id) : current;
      }
      return current.length < 2 ? [...current, id] : [current[0], id];
    });

  const changed =
    skill !== arms.loadout.skill ||
    weapons.join() !== arms.loadout.weapons.join();
  const busy = externalBusy || saving;

  const handleSave = async () => {
    if (busy || !changed) return;
    if (onEquip) {
      const ok = await onEquip(weapons, skill);
      if (ok !== false) onClose?.();
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const res = await gamePost(`${API}/arms`, { weapons, skill }, t);
      if (res.error) {
        setError(res.error);
        await shell?.syncDuelState?.();
        return;
      }
      playSound('sparkle');
      shell?.patchState?.(res.data);
      shell?.refreshAgenda?.();
      onUpdated?.(res.data);
      onClose?.();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className={compact ? 'dl-sheet-panel' : 'df-card'}>
      {!compact && <div className='df-title'>{t('斗法配置')}</div>}
      <p className='df-lead'>
        {t(
          '带哪两件法宝、用哪个法术出战。法宝与法术在宗门藏经阁用贡献换，永久属于你；历练与世界契约沿用这套配置，九幽秘境里不带。',
        )}
      </p>

      <div className='dl-loadout-preview'>
        {weapons.map((id, idx) => (
          <span key={id} className='dl-loadout-tag'>
            <Swords size={12} aria-hidden />
            <b>{idx + 1}</b>
            <span>{weaponNames[id] || id}</span>
          </span>
        ))}
        {skill && (
          <span className='dl-loadout-tag is-skill'>
            <Sparkles size={12} aria-hidden />
            <span>{skillNames[skill] || skill}</span>
          </span>
        )}
      </div>

      <div className='dl-heading'>{t('法宝')}</div>
      <p className='df-muted'>{t('选一到两件，先选的先拿在手上。')}</p>
      <div className='dl-picks'>
        {arms.weapons.map((id) => {
          const slot = weapons.indexOf(id);
          return (
            <button
              key={id}
              type='button'
              aria-pressed={slot >= 0}
              className={`dl-pick ${slot >= 0 ? 'is-on' : ''}`}
              onClick={() => toggle(id)}
            >
              <strong>
                <span>{weaponNames[id] || id}</span>
                {slot >= 0 && <small>{slot + 1}</small>}
              </strong>
              <span>{weaponText[id]}</span>
            </button>
          );
        })}
      </div>

      <div className='dl-heading'>{t('法术')}</div>
      <div className='dl-picks'>
        {arms.skills.map((id) => (
          <button
            key={id}
            type='button'
            aria-pressed={skill === id}
            className={`dl-pick ${skill === id ? 'is-on' : ''}`}
            onClick={() => setSkill(id)}
          >
            <strong>
              <span>{skillNames[id] || id}</span>
            </strong>
            <span>{skillText[id]}</span>
          </button>
        ))}
      </div>

      {error && <div className='df-error'>{error}</div>}

      <div className='df-actions'>
        <Button
          theme='solid'
          block={compact}
          loading={busy}
          disabled={busy || !changed}
          onClick={handleSave}
        >
          {t('保存配置')}
        </Button>
      </div>
    </div>
  );
}
