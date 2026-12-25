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

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { BookOpen, Check, Lock, Sparkles, Swords } from 'lucide-react';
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
import '../cave/cave.css';

const API = '/api/game/wendao/duel';
const HERO_ACTION_API = '/api/game/wendao/hero/action';

const DEFAULT_COMPREHEND_RULES = [
  {
    id: 'arm_whip',
    kind: 'weapon',
    target: 'whip',
    min_realm: 2,
    essence: 80,
    stone: 600,
  },
  {
    id: 'arm_chakram',
    kind: 'weapon',
    target: 'chakram',
    min_realm: 3,
    essence: 70,
    stone: 500,
  },
  {
    id: 'arm_staff',
    kind: 'weapon',
    target: 'staff',
    min_realm: 3,
    essence: 70,
    stone: 500,
  },
  {
    id: 'skill_shadow_step',
    kind: 'skill',
    target: 'shadow_step',
    min_realm: 3,
    alt_node: 'gx_warden',
    essence: 140,
    stone: 1200,
  },
  {
    id: 'skill_meteor_fall',
    kind: 'skill',
    target: 'meteor_fall',
    min_realm: 3,
    alt_node: 'gx_warden',
    essence: 140,
    stone: 1200,
  },
  {
    id: 'skill_sword_rain',
    kind: 'skill',
    target: 'sword_rain',
    min_realm: 4,
    alt_node: 'gx_warden',
    essence: 100,
    stone: 800,
  },
  {
    id: 'skill_void_nova',
    kind: 'skill',
    target: 'void_nova',
    min_realm: 5,
    alt_node: 'gx_throne',
    essence: 120,
    stone: 1000,
  },
];

const REALM_GATE_LABELS = (t) => [
  t('炼气'),
  t('筑基'),
  t('金丹'),
  t('元婴'),
  t('化神'),
  t('炼虚'),
];

// ArmsPanel 配置出战：从手上有的法宝里挑一到两件(先挑的先拿在手上)，从手上有的法术里挑一个；
// 另附「参悟绝学」条带，让散修、掌门及跨宗修士消耗器魂与灵石直接参悟捆仙索、踏影连斩、陨星坠。
// 兼容传入 { arms, busy, onEquip } 与 { book, onUpdated, compact, onClose } 两种调用方式，历练与世界共用。
export default function ArmsPanel({
  arms: armsProp,
  book,
  busy: externalBusy = false,
  onEquip,
  onComprehend,
  onUpdated,
  compact = false,
  onClose,
}) {
  const { t } = useTranslation();
  const shell = useWendao();
  const hero = shell?.heroState?.hero || null;
  const res = shell?.heroState?.res || null;
  const baseArms =
    armsProp ||
    book?.arms ||
    shell?.worldState?.duelBook?.arms ||
    hero?.arms;
  const arms = baseArms
    ? {
        ...baseArms,
        weapons: Array.from(
          new Set([
            ...(baseArms.weapons || []),
            ...(hero?.arms?.weapons || []),
          ]),
        ),
        skills: Array.from(
          new Set([...(baseArms.skills || []), ...(hero?.arms?.skills || [])]),
        ),
      }
    : null;
  const initialWeapons = arms?.loadout?.weapons || [];
  const initialSkill = arms?.loadout?.skill || '';

  const [weapons, setWeapons] = useState(initialWeapons);
  const [skill, setSkill] = useState(initialSkill);
  const [saving, setSaving] = useState(false);
  const [comprehending, setComprehending] = useState('');
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const mountedRef = useRef(false);

  // 保存结果仍需写回 Store，但卸载后不能再关闭后来打开的抽屉。
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const weaponNames = getWeaponNames(t);
  const weaponText = getWeaponText(t);
  const skillNames = getSkillNames(t);
  const skillText = getSkillText(t);
  const realmNames = REALM_GATE_LABELS(t);
  const comprehendRules =
    shell?.info?.journey?.arm_comprehend || DEFAULT_COMPREHEND_RULES;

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
  const busy = externalBusy || saving || Boolean(comprehending);
  const essence = hero?.essence || 0;
  const stone = res?.stone || 0;
  const heroRealm = hero?.realm || 0;
  const heroNodes = hero?.nodes || {};

  const handleComprehend = async (rule) => {
    if (busy) return;
    if (onComprehend) {
      await onComprehend(rule.id);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setComprehending(rule.id);
    setError('');
    try {
      const response = await gamePost(
        HERO_ACTION_API,
        { action: 'comprehend_arm', item: rule.id },
        t,
      );
      if (response.error) {
        setError(response.error);
        return;
      }
      playSound('sparkle');
      shell?.patchState?.(response.data);
      await shell?.syncDuelState?.();
      shell?.refreshAgenda?.();
      onUpdated?.(response.data);
    } finally {
      savingRef.current = false;
      setComprehending('');
    }
  };

  const handleSave = async () => {
    if (busy || !changed) return;
    if (onEquip) {
      setError('');
      const ok = await onEquip(weapons, skill, setError);
      if (ok && mountedRef.current) onClose?.();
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
      if (mountedRef.current) onClose?.();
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
          '带哪两件法宝、用哪个法术出战。法宝与法术可在宗门藏经阁换取或直接参悟绝学，永久属于你；历练与世界契约沿用这套配置，九幽秘境里不带。',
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

      <div className='dl-comprehend' data-testid='arms-comprehend-strip'>
        <div className='dl-comprehend-head'>
          <strong>
            <BookOpen size={14} aria-hidden />
            {t('参悟绝学')}
          </strong>
          <span className='df-muted na-tabular-nums'>
            {t('器魂 {{ess}} · 灵石 {{stone}}', { ess: essence, stone })}
          </span>
        </div>
        <p className='df-muted'>
          {t(
            '散修、掌门与各宗修士皆可消耗器魂与灵石直接参悟绝学，参悟后永久可用并立即装配。',
          )}
        </p>
        <div className='dl-comprehend-list'>
          {comprehendRules.map((rule) => {
            const isWeapon = rule.kind === 'weapon';
            const owned = isWeapon
              ? arms.weapons.includes(rule.target)
              : arms.skills.includes(rule.target);
            const eligible =
              heroRealm >= rule.min_realm ||
              Boolean(rule.alt_node && (heroNodes[rule.alt_node]?.clears || 0) > 0);
            const affordable =
              essence >= rule.essence && stone >= rule.stone;
            const name = isWeapon
              ? weaponNames[rule.target] || rule.target
              : skillNames[rule.target] || rule.target;
            const desc = isWeapon
              ? weaponText[rule.target] || ''
              : skillText[rule.target] || '';
            const reqLabel =
              rule.alt_node === 'gx_throne'
                ? t('需{{realm}}境或通关天外星宫', {
                    realm: realmNames[rule.min_realm] || realmNames[5],
                  })
                : rule.alt_node
                  ? t('需{{realm}}境或击败守阵古尊', {
                      realm: realmNames[rule.min_realm] || realmNames[3],
                    })
                  : t('需{{realm}}境', {
                      realm: realmNames[rule.min_realm] || realmNames[2],
                    });
            return (
              <div
                key={rule.id}
                className={`dl-comprehend-item${owned ? ' is-owned' : ''}`}
                data-testid={`comprehend-card-${rule.id}`}
              >
                <div className='dl-comprehend-top'>
                  <strong>{name}</strong>
                  <span className='dl-comprehend-kind'>
                    {isWeapon ? t('法宝') : t('法术')}
                  </span>
                  {owned && (
                    <span className='dl-comprehend-owned'>
                      <Check size={11} aria-hidden />
                      {t('已参悟')}
                    </span>
                  )}
                </div>
                <p className='dl-comprehend-desc'>{desc}</p>
                {!owned && (
                  <div className='dl-comprehend-foot'>
                    <span className='df-muted na-tabular-nums'>
                      {eligible
                        ? t('器魂 {{ess}} · 灵石 {{stone}}', {
                            ess: rule.essence,
                            stone: rule.stone,
                          })
                        : reqLabel}
                    </span>
                    <Button
                      size='small'
                      theme={eligible ? 'solid' : 'light'}
                      loading={comprehending === rule.id}
                      icon={eligible ? <Sparkles size={12} /> : <Lock size={12} />}
                      data-testid={`comprehend-${rule.id}`}
                      disabled={busy || !eligible || !affordable}
                      onClick={() => handleComprehend(rule)}
                    >
                      {eligible ? t('参悟绝学') : t('境界未至')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {error && <div className='df-error'>{error}</div>}

      <div className='df-actions'>
        <Button
          theme='solid'
          block={compact}
          loading={saving}
          disabled={busy || !changed}
          onClick={handleSave}
        >
          {t('保存配置')}
        </Button>
      </div>
    </div>
  );
}
