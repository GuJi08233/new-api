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
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BookOpen, Check, Lock, Sparkles, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gameGet, gamePost } from '../../common/api';
import { playSound } from '../../common/sound';
import { getRealmNames } from '../../sect/text';
import DoufaButton from '../doufa/DoufaButton';
import {
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from '../doufa/text';
import { useWendaoState } from '../store';
import ArmsAdvisorPanel from './ArmsAdvisorPanel';
import { armsAdvisorView } from './arms_advisor';
import TalismanCodexPanel from './TalismanCodexPanel';
import TalismanSealCard from './TalismanSealCard';
import {
  isComprehendRule,
  isTalismanId,
  meetsComprehendGate,
  talismanView,
} from './talisman_codex';
import '../cave/cave.css';

const API = '/api/game/wendao/duel';
const HERO_ACTION_API = '/api/game/wendao/hero/action';

const SEAL_API = '/api/game/wendao/talisman-seal';
const loadSeal = (t, config) => gameGet(SEAL_API, t, config);

const EMPTY = Object.freeze([]);

function ownedArms(book, hero) {
  const owned = new Set();
  for (const items of [book, hero]) {
    if (!Array.isArray(items)) continue;
    for (const id of items) {
      if (isTalismanId(id)) owned.add(id);
    }
  }
  return [...owned];
}

// ArmsPanel 配置出战：从手上有的法宝里挑一到两件(先挑的先拿在手上)，从手上有的法术里挑一个；
// 直接参悟和规划器共用服务端的参悟门槛与价格。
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
  const shell = useWendaoState();
  const hero = shell?.heroState?.hero || null;
  const res = shell?.heroState?.res || null;
  const baseArms =
    armsProp || book?.arms || shell?.worldState?.duelBook?.arms || hero?.arms;
  // The book may carry a newer saved loadout. Keep newly learned items from
  // HeroView as well, without rebuilding the lists for a new book wrapper.
  const bookWeapons = baseArms?.weapons;
  const bookSkills = baseArms?.skills;
  const heroWeapons = hero?.arms?.weapons;
  const heroSkills = hero?.arms?.skills;
  const ownedWeapons = useMemo(
    () => ownedArms(bookWeapons, heroWeapons),
    [bookWeapons, heroWeapons],
  );
  const ownedSkills = useMemo(
    () => ownedArms(bookSkills, heroSkills),
    [bookSkills, heroSkills],
  );
  const loadout = baseArms?.loadout;
  const saved = loadout?.weapons;
  const valid =
    Array.isArray(saved) &&
    saved.length >= 1 &&
    saved.length <= 2 &&
    ownedWeapons.includes(saved[0]) &&
    (saved.length === 1 ||
      (saved[0] !== saved[1] && ownedWeapons.includes(saved[1]))) &&
    ownedSkills.includes(loadout.skill);
  const initialWeapons = valid ? saved : EMPTY;
  const initialSkill = valid ? loadout.skill : '';

  const [weapons, setWeapons] = useState(initialWeapons);
  const [skill, setSkill] = useState(initialSkill);
  const [saving, setSaving] = useState(false);
  const [sealing, setSealing] = useState(false);
  const [comprehending, setComprehending] = useState('');
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const mountedRef = useRef(false);

  const settleSeal = useCallback(async (body, translate) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSealing(true);
    try {
      return await gamePost(SEAL_API + '/settle', body, translate);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSealing(false);
    }
  }, []);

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
  const realmNames = getRealmNames(t);
  const rules = shell?.info?.journey;
  const comprehendRules = useMemo(() => {
    const published = rules?.arm_comprehend;
    if (!Array.isArray(published)) return EMPTY;
    const unique = new Map();
    for (const rule of published) {
      if (isComprehendRule(rule)) unique.set(rule.id, rule);
    }
    return [...unique.values()];
  }, [rules?.arm_comprehend]);

  const loadoutKey = `${initialWeapons.join(',')}|${initialSkill}`;
  useEffect(() => {
    setWeapons(initialWeapons);
    setSkill(initialSkill);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadoutKey]);

  if (!valid) return null;

  // 点一件法宝：在里面就拿掉(至少留一件)，不在就加上；已经两件了，换掉后一件。
  const toggle = (id) =>
    setWeapons((current) => {
      if (current.includes(id)) {
        return current.length > 1 ? current.filter((w) => w !== id) : current;
      }
      return current.length < 2 ? [...current, id] : [current[0], id];
    });

  const changed =
    skill !== loadout.skill || weapons.join() !== loadout.weapons.join();
  const busy = externalBusy || saving || sealing || Boolean(comprehending);
  const serverTime = new Date((hero?.now ?? shell?.now) * 1000);
  const serverDay = Number.isFinite(serverTime.getTime())
    ? serverTime.toISOString().slice(0, 10)
    : '';
  const codex = talismanView({
    hero,
    arms: baseArms,
    res,
    rare: shell?.heroState?.rare,
    rules,
    sects: shell?.info?.sect?.path?.sects,
  });
  const { essence, stone, inBattle } = codex;

  const handleComprehend = async (rule) => {
    if (busy || inBattle || savingRef.current) return;
    savingRef.current = true;
    setComprehending(rule.id);
    setError('');
    try {
      if (onComprehend) {
        await onComprehend(rule.id);
        return;
      }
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
      if (mountedRef.current) setComprehending('');
    }
  };

  const handleSave = async () => {
    if (busy || !changed || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      if (onEquip) {
        const ok = await onEquip(weapons, skill, setError);
        if (ok && mountedRef.current) onClose?.();
        return;
      }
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
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <div className={compact ? 'dl-sheet-panel wd-arms' : 'df-card wd-arms'}>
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

      {book && (
        <TalismanSealCard
          load={loadSeal}
          settle={settleSeal}
          busy={busy}
          inBattle={inBattle}
          serverDay={serverDay}
          onUpdate={shell?.patchState}
          onRecover={shell?.syncTravelHero}
        />
      )}

      <ArmsAdvisorPanel
        {...armsAdvisorView({
          arms: baseArms,
          hero,
          res,
          info: shell?.info,
          journey: !book,
        })}
      />

      <TalismanCodexPanel
        {...codex}
        weapons={ownedWeapons}
        skills={ownedSkills}
        armRules={comprehendRules}
      />

      <div className='dl-heading'>{t('法宝')}</div>
      <p className='df-muted'>{t('选一到两件，先选的先拿在手上。')}</p>
      <div className='dl-picks'>
        {ownedWeapons.map((id) => {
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
        {ownedSkills.map((id) => (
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

      {comprehendRules.length > 0 && (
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
              '散修、掌门和各宗弟子都可消耗器魂和灵石参悟。解锁后永久拥有，选中并保存配置即可出战。',
            )}
          </p>
          <div className='dl-comprehend-list'>
            {comprehendRules.map((rule) => {
              const isWeapon = rule.kind === 'weapon';
              const owned = isWeapon
                ? ownedWeapons.includes(rule.target)
                : ownedSkills.includes(rule.target);
              const eligible = meetsComprehendGate(codex, rule);
              const affordable = essence >= rule.essence && stone >= rule.stone;
              const name = isWeapon
                ? weaponNames[rule.target] || rule.target
                : skillNames[rule.target] || rule.target;
              const desc = isWeapon
                ? weaponText[rule.target] || ''
                : skillText[rule.target] || '';
              const realm = realmNames[rule.min_realm] ?? rule.min_realm;
              const reqLabel =
                rule.alt_node === 'gx_throne'
                  ? t('需{{realm}}境或通关天外星宫', { realm })
                  : rule.alt_node === 'gx_warden'
                    ? t('需{{realm}}境或击败守阵古尊', { realm })
                    : t('需{{realm}}境', { realm });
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
                      <DoufaButton
                        theme={eligible && !inBattle ? 'solid' : 'light'}
                        aria-busy={comprehending === rule.id}
                        data-testid={`comprehend-${rule.id}`}
                        disabled={busy || inBattle || !eligible || !affordable}
                        onClick={() => handleComprehend(rule)}
                      >
                        {eligible && !inBattle ? (
                          <Sparkles size={14} aria-hidden />
                        ) : (
                          <Lock size={14} aria-hidden />
                        )}
                        {inBattle
                          ? t('历练斗法进行中')
                          : eligible
                            ? t('参悟绝学')
                            : t('境界未至')}
                      </DoufaButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {error && <div className='df-error'>{error}</div>}

      <div className='df-actions'>
        <DoufaButton
          theme='solid'
          block={compact}
          aria-busy={saving}
          disabled={busy || !changed}
          onClick={handleSave}
        >
          {t('保存配置')}
        </DoufaButton>
      </div>
    </div>
  );
}
