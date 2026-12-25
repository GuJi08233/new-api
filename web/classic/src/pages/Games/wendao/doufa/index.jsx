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

import React, { useEffect, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  ArrowLeft,
  Award,
  ChevronDown,
  ChevronUp,
  Crown,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText, getEnemyNames } from '../../dungeon/text';
import { playSound } from '../../common/sound';
import { PhoneOverlay } from '../Sheet';
import { useWendao } from '../store';
import ClassPicker from './ClassPicker';
import { FPS, content, trialSetup } from './engine';
import Fight from './Fight';
import {
  getBiomeNames,
  getDoufaEnemyNames,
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

const getPracticeEncounters = (t, enemyNames) => [
  {
    id: 'standard',
    name: t('标准四波试剑'),
    tag: t('四波连战'),
    desc: t('三波小怪热身，末波迎战泥沼妖王'),
    room: content.trial.room,
    waves: content.trial.waves,
  },
  {
    id: 'leviathan',
    name: enemyNames.leviathan || t('沧溟古鲲'),
    tag: t('沧溟霸主'),
    featured: true,
    desc: t(
      '阔扇海潮齐射、双环星涡与蓄力突涌；半血入狂潮，节奏加速并唤虚空行者护驾',
    ),
    room: 'frost',
    waves: [[{ foe: 'leviathan', n: 1 }]],
  },
  {
    id: 'array_warden',
    name: enemyNames.array_warden || t('守阵古尊'),
    tag: t('双阶宗师'),
    featured: true,
    desc: t('一阶蓄力冲锋与灵环；半血后唤出双阵眼护体，击破阵眼或抓回气破绽'),
    room: 'altar',
    waves: [[{ foe: 'array_warden', n: 1 }]],
  },
  {
    id: 'slime_king',
    name: enemyNames.slime_king || t('泥沼妖王'),
    tag: t('首领单挑'),
    desc: t('喷射、环弹、召唤与冲锋齐备的入门首领'),
    room: 'glade',
    waves: [[{ foe: 'slime_king', n: 1 }]],
  },
  {
    id: 'flame_lord',
    name: enemyNames.flame_lord || t('赤炎魔君'),
    tag: t('首领单挑'),
    desc: t('高频炽焰扇射与密集火环，考验身法节奏'),
    room: 'cavern',
    waves: [[{ foe: 'flame_lord', n: 1 }]],
  },
  {
    id: 'abyss_drake',
    name: enemyNames.abyss_drake || t('幽冥蛟'),
    tag: t('首领单挑'),
    desc: t('高速俯冲突袭配以幽影合围'),
    room: 'ruins',
    waves: [[{ foe: 'abyss_drake', n: 1 }]],
  },
  {
    id: 'fox_emperor',
    name: enemyNames.fox_emperor || t('玄狐妖皇'),
    tag: t('首领单挑'),
    desc: t('灵动走位与广角妖弹交织'),
    room: 'bamboo',
    waves: [[{ foe: 'fox_emperor', n: 1 }]],
  },
  {
    id: 'taixu',
    name: enemyNames.taixu || t('太虚真人·入魔'),
    tag: t('首领单挑'),
    desc: t('疾速四连灵弹与紧密环阵'),
    room: 'frost',
    waves: [[{ foe: 'taixu', n: 1 }]],
  },
  {
    id: 'patriarch',
    name: enemyNames.patriarch || t('幽冥老祖·本体'),
    tag: t('首领单挑'),
    desc: t('九幽绝顶强敌，多轮大扇弹幕与厚重血量'),
    room: 'altar',
    waves: [[{ foe: 'patriarch', n: 1 }]],
  },
];

const resolveInitialClass = (explicitClass, heroClass) => {
  if (explicitClass && content.classes[explicitClass]) return explicitClass;
  if (heroClass && content.classes[heroClass]) return heroClass;
  return 'warrior';
};

// 试剑台：斗法(即时战斗)的练手处。
// 标准模式可自由搭配全部法宝、法术、场地与宗师首领试炼（含本地会话最佳战绩，不写后端不发币）；
// trialMode 供创角前试剑复用，只开放所选流派的起手配置并在同一全屏层内切换，不叠层、不发奖励、不写存档。
export default function DoufaPractice({
  hero,
  compact = false,
  initialClass,
  trialMode = false,
  notice = '',
  onBackToPick,
  onBackToStage,
  onPhaseChange,
}) {
  const { t } = useTranslation();
  const shell = useWendao();
  const resolvedHero = hero ?? shell?.heroState?.hero;
  const startingClass = resolveInitialClass(initialClass, resolvedHero?.class);
  const [cls, setCls] = useState(startingClass);
  const [weapons, setWeapons] = useState(() =>
    content.classes[startingClass].weapons.slice(),
  );
  const [skill, setSkill] = useState(
    () => content.classes[startingClass].skill.kind,
  );
  const [room, setRoom] = useState(() => content.trial.room);
  const [encounterId, setEncounterId] = useState('standard');
  const [phase, setPhase] = useState(trialMode ? 'brief' : 'pick');
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState(null);
  const [records, setRecords] = useState({});
  const [lastRecordMeta, setLastRecordMeta] = useState(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [touch] = useState(coarsePointer);
  const classText = getClassText(t);
  const enemyNames = { ...getEnemyNames(t), ...getDoufaEnemyNames(t) };
  const weaponNames = getWeaponNames(t);
  const weaponText = getWeaponText(t);
  const skillNames = getSkillNames(t);
  const skillText = getSkillText(t);
  const biomeNames = getBiomeNames(t);
  const encounters = getPracticeEncounters(t, enemyNames);
  const activeEncounter =
    encounters.find((item) => item.id === encounterId) || encounters[0];
  const sessionRecord = records[activeEncounter.id] || null;

  // 创角前切换流派进入试剑时，严格跟随传入的流派与起手配置，不回落默认体修。
  useEffect(() => {
    if (!initialClass || !content.classes[initialClass]) return;
    const spec = content.classes[initialClass];
    setCls(initialClass);
    setWeapons(spec.weapons.slice());
    setSkill(spec.skill.kind);
    if (trialMode) {
      setRoom(content.trial.room);
      setResult(null);
      setPhase('brief');
      setLegendOpen(false);
    }
  }, [initialClass, trialMode]);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  const pickClass = (next) => {
    setCls(next);
    const spec = content.classes[next];
    if (spec) {
      setWeapons(spec.weapons.slice());
      setSkill(spec.skill.kind);
    }
  };

  const pickEncounter = (next) => {
    setEncounterId(next.id);
    if (next.room && content.rooms[next.room]) {
      setRoom(next.room);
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
    setLastRecordMeta(null);
    setLegendOpen(false);
    setPhase('fight');
    playSound('start');
  };

  const handlePracticeFinish = (next) => {
    setResult(next);
    if (next?.won) {
      const prev = records[activeEncounter.id];
      const hitless = next.taken === 0;
      const newBestTime = !prev || next.tick < prev.bestTick;
      const newBestTaken = !prev || next.taken < prev.bestTaken;
      setLastRecordMeta({ newBestTime, newBestTaken, hitless });
      setRecords((current) => {
        const old = current[activeEncounter.id];
        return {
          ...current,
          [activeEncounter.id]: {
            bestTick: old ? Math.min(old.bestTick, next.tick) : next.tick,
            bestTaken: old ? Math.min(old.bestTaken, next.taken) : next.taken,
            hitless: Boolean(old?.hitless || hitless),
            clears: (old?.clears || 0) + 1,
          },
        };
      });
    } else {
      setLastRecordMeta(null);
    }
    setPhase('result');
  };

  const defaultSpec = content.classes[cls];
  const isCustom =
    skill !== defaultSpec.skill.kind ||
    weapons.join() !== defaultSpec.weapons.join() ||
    room !== content.trial.room ||
    encounterId !== 'standard';

  const resultTitle = result
    ? result.won
      ? t('试剑告捷')
      : result.hp <= 0
        ? t('力竭倒下')
        : t('时辰已到')
    : '';

  const controlHint = touch
    ? t(
        '触屏：左边按住拖动移动，右边的键攻击(自动瞄准)、法术、身法与换法宝。横过来打更宽敞。',
      )
    : t(
        '键盘：WASD 或方向键移动，鼠标瞄准、左键攻击(不用鼠标时按 J 攻击，自动瞄准最近的敌人)，右键或 K 放法术，空格或 Shift 身法(冲刺时不受伤)，Q 换法宝，Esc 暂停。',
      );

  const legendSummary = touch
    ? t('左半屏拖动移动 · 右下攻击(自动瞄准)、法术、身法、换法宝')
    : t(
        'WASD/方向键移动 · 鼠标/J攻击 · 右键/K法术 · 空格/Shift身法 · Q换法宝 · Esc暂停',
      );

  if (trialMode) {
    const setup = trialSetup(
      cls,
      defaultSpec.weapons,
      defaultSpec.skill.kind,
      content.trial.room,
    );
    const trialBanner = (
      <div className='df-trial-banner' data-testid='doufa-trial-banner'>
        <span className='df-trial-banner-text'>
          <Shield size={13} aria-hidden />
          <span>{t('试剑中 · 不消耗道具，不发奖励')}</span>
        </span>
        {phase === 'fight' && (
          <button
            type='button'
            className='df-trial-legend-toggle'
            aria-expanded={legendOpen}
            data-testid='doufa-trial-legend-toggle'
            onClick={() => setLegendOpen((open) => !open)}
          >
            <span>{t('操作说明')}</span>
            {legendOpen ? (
              <ChevronUp size={13} aria-hidden />
            ) : (
              <ChevronDown size={13} aria-hidden />
            )}
          </button>
        )}
      </div>
    );

    if (phase === 'fight') {
      return (
        <div
          className='df-trial-stage is-fighting'
          data-testid='doufa-trial-stage'
        >
          {trialBanner}
          {legendOpen && (
            <div className='df-trial-legend' data-testid='doufa-trial-legend'>
              {legendSummary}
            </div>
          )}
          <div className='df-trial-arena'>
            <Fight
              key={seed}
              seed={seed}
              setup={setup}
              title={classText[cls]?.name || cls}
              subtitle={biomeNames[content.trial.room] || content.trial.room}
              exitLabel={t('回去选道途')}
              onFinish={(next) => {
                setResult(next);
                setPhase('result');
              }}
              onExit={() => onBackToPick?.()}
            />
          </div>
        </div>
      );
    }

    if (phase === 'result' && result) {
      return (
        <div
          className='df-trial-stage is-result'
          data-testid='doufa-trial-stage'
        >
          {trialBanner}
          <div className='df-overlay-stage'>
            <div className={`df-card df-result ${result.won ? 'is-won' : ''}`}>
              <div className='df-title'>{resultTitle}</div>
              <ul className='df-stats na-tabular-nums'>
                <li>{t('用时 {{time}}', { time: formatTime(result.tick) })}</li>
                <li>{t('击败 {{n}}', { n: result.kills })}</li>
                <li>{t('受伤 {{n}}', { n: result.taken })}</li>
                <li>{t('拾得灵石 {{n}}', { n: result.stones })}</li>
              </ul>
              <p className='df-muted'>{t('试剑中 · 不消耗道具，不发奖励')}</p>
              <div className='df-actions'>
                <Button
                  theme='solid'
                  data-testid='doufa-trial-back-pick'
                  onClick={() => onBackToPick?.()}
                >
                  {t('回去选道途')}
                </Button>
                <Button onClick={start}>{t('再来一次')}</Button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className='df-trial-stage is-brief' data-testid='doufa-trial-stage'>
        <div className='jn-create-bar'>
          <button
            type='button'
            className='jn-overlay-back'
            data-testid='doufa-trial-back-pick'
            onClick={() => onBackToPick?.()}
          >
            <ArrowLeft size={15} aria-hidden />
            <span>{t('回去选道途')}</span>
          </button>
          <h3 className='jn-create-title'>
            {t('试剑 · {{cls}}', { cls: classText[cls]?.name || cls })}
          </h3>
        </div>
        {trialBanner}
        <div className='df-overlay-stage'>
          <div className='df-card df-trial-brief'>
            <div className='df-title'>
              {t('{{cls}}起手配置', { cls: classText[cls]?.name || cls })}
            </div>
            <p className='df-lead'>
              {t(
                '生命 {{hp}} · 灵力 {{mp}} · 法术：{{skill}} · 法宝：{{weapons}}',
                {
                  hp: defaultSpec.hp,
                  mp: defaultSpec.mp,
                  skill:
                    skillNames[defaultSpec.skill.kind] ||
                    defaultSpec.skill.kind,
                  weapons: defaultSpec.weapons
                    .map((id) => weaponNames[id] || id)
                    .join('、'),
                },
              )}
            </p>
            <div className='df-trial-controls' data-testid='doufa-trial-hint'>
              <strong>{t('操作提示')}</strong>
              <p>{controlHint}</p>
            </div>
            <div className='df-actions'>
              <Button
                theme='solid'
                block
                data-testid='doufa-trial-start'
                onClick={start}
              >
                {t('开始试剑')}
              </Button>
              <Button
                type='tertiary'
                block
                data-testid='doufa-trial-skip'
                onClick={start}
              >
                {t('跳过提示，直接开打')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const overlayOpen =
    phase === 'fight' || (phase === 'result' && Boolean(result));

  return (
    <div className={`df-panel ${compact ? 'is-compact' : ''}`.trim()}>
      <div className={compact ? 'df-sheet-section' : 'df-card'}>
        {!compact && (
          <div className='df-title'>{t('试剑台 · 宗师首领试炼')}</div>
        )}
        {notice && (
          <div className='df-trial-banner' data-testid='doufa-practice-notice'>
            <span className='df-trial-banner-text'>
              <Shield size={13} aria-hidden />
              <span>{notice}</span>
            </span>
            {onBackToStage && (
              <button
                type='button'
                className='df-trial-legend-toggle'
                data-testid='doufa-practice-return-stage'
                onClick={onBackToStage}
              >
                {t('回到本关')}
              </button>
            )}
          </div>
        )}
        <p className='df-lead'>
          {t(
            '自由搭配任意流派、双法宝、法术与场地，既可演练标准四波，也可直面沧溟霸主「沧溟古鲲」、双阶宗师「守阵古尊」或历代经典首领。本场战绩仅作切磋留痕，不消耗道具、不发奖励。',
          )}
        </p>

        <div className='dl-heading'>{t('演武目标')}</div>
        <div
          className='dl-picks df-encounter-picks'
          data-testid='doufa-encounter-picks'
        >
          {encounters.map((enc) => {
            const active = enc.id === activeEncounter.id;
            const rec = records[enc.id];
            return (
              <button
                key={enc.id}
                type='button'
                aria-pressed={active}
                data-testid={`doufa-encounter-${enc.id}`}
                className={`dl-pick df-encounter-card ${active ? 'is-on' : ''} ${enc.featured ? 'is-featured' : ''}`}
                onClick={() => pickEncounter(enc)}
              >
                <strong>
                  <span className='df-encounter-name'>
                    {enc.featured && <Crown size={13} aria-hidden />}
                    {enc.name}
                  </span>
                  <small className='df-encounter-tag'>{enc.tag}</small>
                </strong>
                <span>{enc.desc}</span>
                {rec && (
                  <em className='df-encounter-rec na-tabular-nums'>
                    {t('最佳 {{time}} · 最低受伤 {{dmg}}', {
                      time: formatTime(rec.bestTick),
                      dmg: rec.bestTaken,
                    })}
                    {rec.hitless ? ` · ${t('无伤')}` : ''}
                  </em>
                )}
              </button>
            );
          })}
        </div>

        {sessionRecord && (
          <div className='df-session-best' data-testid='doufa-session-best'>
            <Award size={14} aria-hidden />
            <span className='na-tabular-nums'>
              {t('本次会话最佳（{{name}}）：用时 {{time}} · 受伤 {{dmg}}', {
                name: activeEncounter.name,
                time: formatTime(sessionRecord.bestTick),
                dmg: sessionRecord.bestTaken,
              })}
            </span>
            {sessionRecord.hitless && (
              <span className='df-hitless-badge'>
                <Sparkles size={11} aria-hidden />
                {t('无伤破阵')}
              </span>
            )}
          </div>
        )}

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
        <p className='df-muted'>{controlHint}</p>
        <div className='df-actions df-actions-sticky'>
          <Button theme='solid' block onClick={start}>
            {t('开始试剑 · {{target}}', { target: activeEncounter.name })}
          </Button>
          {onBackToStage && (
            <Button block onClick={onBackToStage}>
              {t('回到本关')}
            </Button>
          )}
          {isCustom && (
            <Button
              type='tertiary'
              block
              onClick={() => {
                pickClass(cls);
                setEncounterId('standard');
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
          <div className='df-trial-stage is-fighting'>
            {notice && (
              <div className='df-trial-banner'>
                <span className='df-trial-banner-text'>
                  <Shield size={13} aria-hidden />
                  <span>{notice}</span>
                </span>
              </div>
            )}
            <div className='df-trial-arena'>
              <Fight
                key={seed}
                seed={seed}
                setup={trialSetup(
                  cls,
                  weapons,
                  skill,
                  room,
                  activeEncounter.waves,
                )}
                title={activeEncounter.name}
                subtitle={biomeNames[room] || room}
                onFinish={handlePracticeFinish}
                onExit={() => setPhase('pick')}
              />
            </div>
          </div>
        ) : (
          result && (
            <div className='df-overlay-stage'>
              <div
                className={`df-card df-result ${result.won ? 'is-won' : ''}`}
              >
                <div className='df-result-head'>
                  <div className='df-title'>{resultTitle}</div>
                  {result.won && lastRecordMeta?.hitless && (
                    <span
                      className='df-hitless-badge'
                      data-testid='doufa-hitless-badge'
                    >
                      <Sparkles size={12} aria-hidden />
                      {t('无伤破阵')}
                    </span>
                  )}
                </div>
                <p className='df-muted'>
                  {t('演武目标：{{name}} · {{biome}}', {
                    name: activeEncounter.name,
                    biome: biomeNames[room] || room,
                  })}
                </p>
                <ul className='df-stats na-tabular-nums'>
                  <li>
                    {t('用时 {{time}}', { time: formatTime(result.tick) })}
                  </li>
                  <li>{t('击败 {{n}}', { n: result.kills })}</li>
                  <li>{t('受伤 {{n}}', { n: result.taken })}</li>
                  <li>{t('拾得灵石 {{n}}', { n: result.stones })}</li>
                </ul>
                {result.won && sessionRecord && (
                  <div
                    className='df-session-best is-result'
                    data-testid='doufa-result-record'
                  >
                    <Award size={14} aria-hidden />
                    <span className='na-tabular-nums'>
                      {t('会话最佳：{{time}} · 最低受伤 {{dmg}}', {
                        time: formatTime(sessionRecord.bestTick),
                        dmg: sessionRecord.bestTaken,
                      })}
                    </span>
                    {lastRecordMeta?.newBestTime && (
                      <span className='df-record-new'>{t('刷新最快')}</span>
                    )}
                    {sessionRecord.hitless && !lastRecordMeta?.hitless && (
                      <span className='df-hitless-badge'>{t('曾无伤')}</span>
                    )}
                  </div>
                )}
                <p className='df-muted'>
                  {notice || t('试剑台只是练手，拾得的灵石不入库。')}
                </p>
                <div className='df-actions'>
                  <Button theme='solid' onClick={start}>
                    {t('再来一次')}
                  </Button>
                  <Button onClick={() => setPhase('pick')}>
                    {t('换个搭配')}
                  </Button>
                  {onBackToStage && (
                    <Button onClick={onBackToStage}>{t('回到本关')}</Button>
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </PhoneOverlay>
    </div>
  );
}
