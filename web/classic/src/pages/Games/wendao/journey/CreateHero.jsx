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
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StageMessage } from '../../common/SideBox';
import { getClassText } from '../../dungeon/text';
import DoufaPractice from '../doufa';
import ClassPicker from '../doufa/ClassPicker';
import { content } from '../doufa/engine';
import { getSkillNames, getWeaponNames } from '../doufa/text';
import '../doufa/doufa.css';
import StoryDialog from './StoryDialog';
import { getPrologue } from './text';

// 第一次进历练：全屏序章、选流派、创角前本地试剑与确认创建。都在同一创角全屏层内切换，不叠层。
const CreateHero = ({
  busy,
  error = '',
  onCreate,
  onExit,
  onTrialLockChange,
  backRef,
}) => {
  const { t } = useTranslation();
  const [picked, setPicked] = useState('warrior');
  const [heard, setHeard] = useState(false);
  const [stage, setStage] = useState('pick');
  const [trialPhase, setTrialPhase] = useState('brief');
  const classText = getClassText(t);
  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);

  useEffect(() => {
    onTrialLockChange?.(stage === 'trial' && trialPhase === 'fight');
    return () => onTrialLockChange?.(false);
  }, [stage, trialPhase, onTrialLockChange]);

  useEffect(() => {
    if (!backRef) return undefined;
    backRef.current = () => {
      if (stage === 'trial') {
        setStage('pick');
        setTrialPhase('brief');
        return;
      }
      if (stage === 'confirm') {
        if (!busy) setStage('pick');
        return;
      }
      onExit?.();
    };
    return () => {
      backRef.current = null;
    };
  }, [backRef, stage, busy, onExit]);

  if (!heard) {
    return (
      <StoryDialog
        lines={getPrologue(t)}
        chapter={0}
        title={t('序章 · 宗主令')}
        doneLabel={t('选择道途')}
        onClose={onExit}
        onDone={() => setHeard(true)}
      />
    );
  }

  if (stage === 'trial') {
    return (
      <div className='jn-create is-trial'>
        <DoufaPractice
          trialMode
          initialClass={picked}
          onPhaseChange={setTrialPhase}
          onBackToPick={() => {
            setStage('pick');
            setTrialPhase('brief');
          }}
        />
      </div>
    );
  }

  const pickedSpec = content.classes[picked];
  const pickedName = classText[picked]?.name || picked;

  if (stage === 'confirm') {
    return (
      <div className='jn-create is-confirm' data-testid='create-hero-confirm-step'>
        <div className='jn-create-bar'>
          <button
            type='button'
            className='jn-overlay-back'
            disabled={busy}
            onClick={() => setStage('pick')}
          >
            <ArrowLeft size={15} aria-hidden />
            <span>{t('返回')}</span>
          </button>
          <h3 className='jn-create-title'>{t('确认道途')}</h3>
        </div>
        <div className='jn-create-scroll'>
          <div className='df-card jn-create-confirm-card'>
            <div className='df-title'>
              {t('将以「{{cls}}」踏上修仙路', { cls: pickedName })}
            </div>
            {pickedSpec && (
              <p className='df-lead'>
                {t('生命 {{hp}} · 灵力 {{mp}} · 法术：{{skill}} · 起手法宝：{{weapons}}', {
                  hp: pickedSpec.hp,
                  mp: pickedSpec.mp,
                  skill:
                    skillNames[pickedSpec.skill.kind] || pickedSpec.skill.kind,
                  weapons: pickedSpec.weapons
                    .map((id) => weaponNames[id] || id)
                    .join('、'),
                })}
              </p>
            )}
            <p className='jn-muted'>
              {t('主角流派选定后无法更换，九幽秘境每轮可以另选')}
            </p>
            {error && <StageMessage kind='error'>{error}</StageMessage>}
          </div>
        </div>
        <div className='jn-create-footer jn-create-footer-pair'>
          <Button
            size='large'
            block
            disabled={busy}
            data-testid='create-hero-cancel-confirm'
            onClick={() => setStage('pick')}
          >
            {t('回去重选')}
          </Button>
          <Button
            theme='solid'
            size='large'
            block
            disabled={busy}
            data-testid='create-hero-confirm'
            onClick={() => onCreate(picked)}
          >
            {t('确认踏上修仙路')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className='jn-create'>
      <div className='jn-create-bar'>
        {onExit && (
          <button
            type='button'
            className='jn-overlay-back'
            aria-label={t('返回游戏中心')}
            onClick={onExit}
          >
            <ArrowLeft size={15} aria-hidden />
            <span>{t('返回')}</span>
          </button>
        )}
        <h3 className='jn-create-title'>{t('选择道途')}</h3>
      </div>
      <div className='jn-create-scroll'>
        <ClassPicker value={picked} onChange={setPicked} disabled={busy} />
        <p className='jn-muted jn-create-note'>
          {t('主角流派选定后无法更换，九幽秘境每轮可以另选')}
        </p>
        {error && <StageMessage kind='error'>{error}</StageMessage>}
      </div>
      <div className='jn-create-footer jn-create-footer-pair'>
        <Button
          size='large'
          block
          disabled={busy}
          data-testid='create-hero-try'
          onClick={() => setStage('trial')}
        >
          {t('试一试')}
        </Button>
        <Button
          theme='solid'
          size='large'
          block
          disabled={busy}
          data-testid='create-hero-start'
          onClick={() => setStage('confirm')}
        >
          {t('踏上修仙路')}
        </Button>
      </div>
    </div>
  );
};

export default CreateHero;
