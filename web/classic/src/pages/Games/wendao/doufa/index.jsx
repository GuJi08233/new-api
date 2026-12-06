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

import React, { useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { playSound } from '../../common/sound';
import { PhoneOverlay } from '../Sheet';
import { useWendao } from '../store';
import ClassPicker from './ClassPicker';
import { FPS, content, trialSetup } from './engine';
import Fight from './Fight';
import {
  getBiomeNames,
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from './text';
import './doufa.css';
import '../duel/duel.css';

const coarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false);

const formatTime = (ticks) => {
  const seconds = Math.floor(ticks / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const newSeed = () =>
  (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0 || 1;

const ALL_SKILLS = [
  ...Object.values(content.classes).map((spec) => spec.skill.kind),
  ...Object.keys(content.skills || {}),
];

const ALL_ROOMS = Object.keys(content.rooms);

// 试剑台：斗法(即时战斗)的练手处。选流派并可自由搭配全部法宝、法术与场地，打一间分四波刷怪、最后一波是首领的房间；只在浏览器里打，不发奖励。
export default function DoufaPractice({ hero, compact = false }) {
  const { t } = useTranslation();
  const shell = useWendao();
  const resolvedHero = hero ?? shell?.heroState?.hero;
  const initialClass =
    resolvedHero?.class && content.classes[resolvedHero.class]
      ? resolvedHero.class
      : 'warrior';
  const [cls, setCls] = useState(initialClass);
  const [weapons, setWeapons] = useState(() =>
    content.classes[initialClass].weapons.slice(),
  );
  const [skill, setSkill] = useState(
    () => content.classes[initialClass].skill.kind,
  );
  const [room, setRoom] = useState(() => content.trial.room);
  const [phase, setPhase] = useState('pick');
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState(null);
  const [touch] = useState(coarsePointer);
  const weaponNames = getWeaponNames(t);
  const weaponText = getWeaponText(t);
  const skillNames = getSkillNames(t);
  const skillText = getSkillText(t);
  const biomeNames = getBiomeNames(t);

  const pickClass = (next) => {
    setCls(next);
    const spec = content.classes[next];
    if (spec) {
      setWeapons(spec.weapons.slice());
      setSkill(spec.skill.kind);
    }
  };

  const toggleWeapon = (id) =>
    setWeapons((current) => {
      if (current.includes(id)) {
        return current.length > 1 ? current.filter((w) => w !== id) : current;
      }
      return current.length < 2 ? [...current, id] : [current[0], id];
    });

  const start = () => {
    setSeed(newSeed());
    setResult(null);
    setPhase('fight');
    playSound('start');
  };

  const defaultSpec = content.classes[cls];
  const isCustom =
    skill !== defaultSpec.skill.kind ||
    weapons.join() !== defaultSpec.weapons.join() ||
    room !== content.trial.room;

  const resultTitle = result
    ? result.won
      ? t('试剑告捷')
      : result.hp <= 0
        ? t('力竭倒下')
        : t('时辰已到')
    : '';

  const overlayOpen =
    phase === 'fight' || (phase === 'result' && Boolean(result));

  return (
    <div className={`df-panel ${compact ? 'is-compact' : ''}`.trim()}>
      <div className={compact ? 'df-sheet-section' : 'df-card'}>
        {!compact && <div className='df-title'>{t('试剑台')}</div>}
        <p className='df-lead'>
          {t(
            '斗法是即时的战斗：走位躲开敌人的攻击，近战、远程、法术与身法配合着用。这里是练手的地方，可自由试用法宝与法术，一间房四波敌人，最后一波是首领，不发奖励。',
          )}
        </p>
        <ClassPicker value={cls} onChange={pickClass} />
        <div className='dl-heading'>{t('试用法宝')}</div>
        <p className='df-muted'>{t('选一到两件，先选的先拿在手上。')}</p>
        <div className='dl-picks'>
          {content.weapon_pool.map((id) => {
            const slot = weapons.indexOf(id);
            return (
              <button
                key={id}
                type='button'
                aria-pressed={slot >= 0}
                className={`dl-pick ${slot >= 0 ? 'is-on' : ''}`}
                onClick={() => toggleWeapon(id)}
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
        <div className='dl-heading'>{t('试用法术')}</div>
        <div className='dl-picks'>
          {ALL_SKILLS.map((id) => (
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
        <div className='dl-heading'>{t('试剑场地')}</div>
        <div className='dl-picks is-compact'>
          {ALL_ROOMS.map((id) => (
            <button
              key={id}
              type='button'
              aria-pressed={room === id}
              className={`dl-pick ${room === id ? 'is-on' : ''}`}
              onClick={() => setRoom(id)}
            >
              <strong>
                <span>{biomeNames[id] || id}</span>
              </strong>
            </button>
          ))}
        </div>
        <p className='df-muted'>
          {touch
            ? t(
                '触屏：左边按住拖动移动，右边的键攻击(自动瞄准)、法术、身法与换法宝。横过来打更宽敞。',
              )
            : t(
                '键盘：WASD 或方向键移动，鼠标瞄准、左键攻击(不用鼠标时按 J 攻击，自动瞄准最近的敌人)，右键或 K 放法术，空格或 Shift 身法(冲刺时不受伤)，Q 换法宝，Esc 暂停。',
              )}
        </p>
        <div className='df-actions df-actions-sticky'>
          <Button theme='solid' block onClick={start}>
            {t('开始试剑')}
          </Button>
          {isCustom && (
            <Button
              type='tertiary'
              block
              onClick={() => {
                pickClass(cls);
                setRoom(content.trial.room);
              }}
            >
              {t('还原流派默认')}
            </Button>
          )}
        </div>
      </div>

      <PhoneOverlay
        open={overlayOpen}
        lockCombat={phase === 'fight'}
        zIndex={120}
        onBack={phase === 'result' ? () => setPhase('pick') : null}
        className='df-combat-overlay'
      >
        {phase === 'fight' ? (
          <Fight
            key={seed}
            seed={seed}
            setup={trialSetup(cls, weapons, skill, room)}
            title={t('试剑台')}
            subtitle={biomeNames[room] || room}
            phoneMode={Boolean(shell?.inPhoneShell)}
            onFinish={(next) => {
              setResult(next);
              setPhase('result');
            }}
            onExit={() => setPhase('pick')}
          />
        ) : (
          result && (
            <div className='df-overlay-stage'>
              <div
                className={`df-card df-result ${result.won ? 'is-won' : ''}`}
              >
                <div className='df-title'>{resultTitle}</div>
                <ul className='df-stats'>
                  <li>
                    {t('用时 {{time}}', { time: formatTime(result.tick) })}
                  </li>
                  <li>{t('击败 {{n}}', { n: result.kills })}</li>
                  <li>{t('受伤 {{n}}', { n: result.taken })}</li>
                  <li>{t('拾得灵石 {{n}}', { n: result.stones })}</li>
                </ul>
                <p className='df-muted'>
                  {t('试剑台只是练手，拾得的灵石不入库。')}
                </p>
                <div className='df-actions'>
                  <Button theme='solid' onClick={start}>
                    {t('再来一次')}
                  </Button>
                  <Button onClick={() => setPhase('pick')}>
                    {t('换个搭配')}
                  </Button>
                </div>
              </div>
            </div>
          )
        )}
      </PhoneOverlay>
    </div>
  );
}
