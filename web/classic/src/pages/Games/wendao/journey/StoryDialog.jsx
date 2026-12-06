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
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ChapterScene from '../art/Scene';
import EnemyArt from '../art/EnemyArt';
import Portrait from '../art/Portrait';
import { getCast } from './text';

// 逐字显示的速度(毫秒一个字)；系统要求减少动态效果时直接整句显示。
const TYPE_MS = 32;

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// 一段剧情：全屏水墨底图配底部对话框，左边是说话人的画像，台词逐字出现；点对话框(或按回车、空格)先补全这一句，再翻到
// 下一句。最后一句显示完后出现 doneLabel 按钮；有抉择(choices：key、label 与一句奖励说明 hint)时换成几个选项，
// 选了以后 onDone 收到所选的 key。可以随时跳到最后一句并直接展开全文。
const StoryDialog = ({
  lines,
  chapter,
  title,
  doneLabel,
  choices,
  onDone,
  onClose,
}) => {
  const { t } = useTranslation();
  const cast = getCast(t);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(0);
  const revealAllRef = useRef(false);
  const current = lines[index] || lines[0];
  const full = current ? current.text.length : 0;
  const last = index >= lines.length - 1;
  const typing = shown < full;

  useEffect(() => {
    if (reducedMotion() || revealAllRef.current) {
      revealAllRef.current = false;
      setShown(full);
      return undefined;
    }
    setShown(0);
    const timer = setInterval(() => {
      setShown((n) => {
        if (n + 1 >= full) clearInterval(timer);
        return Math.min(n + 1, full);
      });
    }, TYPE_MS);
    return () => clearInterval(timer);
  }, [index, full]);

  const advance = () => {
    if (typing) {
      setShown(full);
      return;
    }
    if (!last) setIndex(index + 1);
  };
  const onKey = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      advance();
    }
  };

  if (!current) return null;

  const speaker = cast[current.who] || cast.narrator;
  const narrator = !speaker.name;
  return (
    <div className='wd-story'>
      <ChapterScene chapter={chapter} className='wd-story-scene' />
      <div className='wd-story-scrim' aria-hidden />
      <div className='wd-story-top'>
        {title && <h3 className='wd-story-title'>{title}</h3>}
        {onClose && (
          <button
            type='button'
            className='wd-story-close'
            aria-label={t('关闭')}
            onClick={onClose}
          >
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      <div className='wd-story-dock'>
        <div
          className={`wd-story-box ${narrator ? 'is-narrator' : ''}`}
          role='button'
          tabIndex={0}
          aria-label={t('下一句')}
          onClick={advance}
          onKeyDown={onKey}
        >
          {!narrator && (
            <span className='wd-story-face' key={current.who}>
              {speaker.enemy ? (
                <EnemyArt id={speaker.enemy} />
              ) : (
                <Portrait who={speaker.portrait} />
              )}
            </span>
          )}
          <div className='wd-story-body'>
            {!narrator && <div className='wd-story-name'>{speaker.name}</div>}
            <p aria-live='polite'>
              {current.text.slice(0, shown)}
              {typing && <span className='wd-story-caret' aria-hidden />}
            </p>
          </div>
          {!typing && !last && (
            <span className='wd-story-more' aria-hidden>
              ▾
            </span>
          )}
        </div>
        {last && !typing && choices?.length > 0 && (
          <div className='wd-story-choices' role='group' aria-label={t('抉择')}>
            {choices.map((choice) => (
              <button
                type='button'
                key={choice.key}
                className='wd-story-choice'
                onClick={() => onDone(choice.key)}
              >
                <strong>{choice.label}</strong>
                {choice.hint && <span>{choice.hint}</span>}
              </button>
            ))}
          </div>
        )}
        <div className='wd-story-actions'>
          <span className='wd-story-count na-tabular-nums'>
            {index + 1} / {lines.length}
          </span>
          {!last && (
            <Button
              size='small'
              theme='borderless'
              onClick={() => {
                revealAllRef.current = true;
                setIndex(lines.length - 1);
              }}
            >
              {t('跳过')}
            </Button>
          )}
          {last && !typing && !choices?.length && (
            <Button theme='solid' onClick={() => onDone()}>
              {doneLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default StoryDialog;
