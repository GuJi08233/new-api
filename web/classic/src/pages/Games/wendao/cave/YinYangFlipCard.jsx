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

import React, { useContext, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, RotateCcw, Sun, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { useDailySeal } from '../journey/useDailySeal';
import { replayYinYangFlip, yinYangFlipPuzzle } from './yin_yang_flip';
import './yin_yang_flip.css';

function YinYangBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([]);
  const board = replayYinYangFlip(view.initial, moves);
  const yang = board.filter(Boolean).length;
  const solved = yang === 16 && moves.length > 0;
  const yinLabel = t('阴格');
  const yangLabel = t('阳格');

  function toggle(row, col) {
    if (locked) return;
    setMoves((current) => {
      const index = current.findIndex(([r, c]) => r === row && c === col);
      return index < 0
        ? [...current, [row, col]]
        : current.filter((_, i) => i !== index);
    });
  }

  return (
    <div className='cv-flip-board'>
      <p>
        {t(
          '点击一格，翻转自身和斜邻格。再次点击可抵消，让所有格子都变成阳格。',
        )}
      </p>
      <div className='cv-flip-grid' role='group' aria-label={t('阴阳棋盘')}>
        {board.map((value, i) => {
          const row = Math.floor(i / 4);
          const col = i % 4;
          const selected = moves.some(([r, c]) => r === row && c === col);
          const Icon = value ? Sun : Moon;
          return (
            <button
              key={i}
              type='button'
              data-yang={value}
              aria-label={t('第 {{row}} 行第 {{col}} 列，{{state}}', {
                row: row + 1,
                col: col + 1,
                state: value ? yangLabel : yinLabel,
              })}
              aria-pressed={selected}
              disabled={locked}
              onClick={() => toggle(row, col)}
            >
              <Icon size={26} aria-hidden='true' />
              {selected && (
                <Check size={14} className='cv-flip-mark' aria-hidden='true' />
              )}
            </button>
          );
        })}
      </div>
      <div className='cv-flip-progress' role='status'>
        <span>
          <Moon size={16} aria-hidden='true' /> {yinLabel} {16 - yang}
        </span>
        <span>
          <Sun size={16} aria-hidden='true' /> {yangLabel} {yang}
        </span>
        <strong>{t('已选 {{n}} 格', { n: moves.length })}</strong>
      </div>
      <div className='cv-flip-actions'>
        <button
          type='button'
          disabled={locked || !moves.length}
          onClick={() => !locked && setMoves((current) => current.slice(0, -1))}
        >
          <Undo2 size={16} aria-hidden='true' /> {t('撤销')}
        </button>
        <button
          type='button'
          disabled={locked || !moves.length}
          onClick={() => !locked && setMoves([])}
        >
          <RotateCcw size={16} aria-hidden='true' /> {t('重置棋盘')}
        </button>
        <button
          type='button'
          className='cv-flip-submit'
          disabled={locked || !solved}
          onClick={() => {
            if (!locked && solved) submit(moves);
          }}
        >
          {t('全阳领奖')}
        </button>
      </div>
    </div>
  );
}

function YinYangSession(props) {
  const { t } = useTranslation();
  const { view, loading, error, expired, session } = useDailySeal(
    props,
    yinYangFlipPuzzle,
    t('未能确认阴阳棋盘，请刷新后重试。'),
  );
  if (expired) return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return (
    <div className='cv-flip-session' aria-busy={loading}>
      {view && !view.done && !view.full && (
        <YinYangBoard
          key={view.day}
          view={view}
          locked={loading || Boolean(props.busy)}
          submit={(moves) => {
            if (props.confirmed.current === view) void session.current?.(moves);
          }}
        />
      )}
      {loading && <p role='status'>{t('正在核对阴阳棋盘…')}</p>}
      {view?.full && (
        <p role='alert'>{t('修为余量不足 10 点，请先突破再刷新。')}</p>
      )}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' onClick={() => session.current?.()}>
          {t('刷新')}
        </button>
      )}
      {view?.done && (
        <div role='status'>
          <time dateTime={view.day}>{view.day} UTC</time>{' '}
          <strong className='cv-flip-won'>
            {t('全盘归阳！{{steps}} 步完成，修为 +{{exp}}', {
              steps: view.steps,
              exp: view.reward.exp,
            })}
          </strong>
        </div>
      )}
      {view?.history && (
        <p>
          {t('昨日 {{steps}} 步归阳，修为 +{{exp}}', {
            steps: view.history.steps,
            exp: view.history.reward.exp,
          })}
        </p>
      )}
      {view && <p>{t('累计归阳 {{n}} 次', { n: view.solves })}</p>}
    </div>
  );
}

function YinYangPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const pending = useRef('');
  const confirmed = useRef(null);
  const firstOpenEpoch = useRef(null);
  return (
    <section className='cv-flip' aria-label={t('阴阳斜翻')}>
      <button
        type='button'
        className='cv-flip-toggle'
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className='cv-flip-symbol' aria-hidden='true'>
          ☯
        </span>
        <strong>{t('阴阳斜翻')}</strong>
        <span>{t('每日一局 · 全阳得 10 点修为')}</span>
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <YinYangSession
            {...props}
            pending={pending}
            confirmed={confirmed}
            firstOpenEpoch={firstOpenEpoch}
          />
        )}
      </div>
    </section>
  );
}

const YinYangFlipCard = React.memo(function YinYangFlipCard(props) {
  const account = useContext(UserContext)?.[0];
  const userId = account?.user?.id;
  if (
    (account && !userId) ||
    typeof props.get !== 'function' ||
    typeof props.post !== 'function'
  )
    return null;
  return <YinYangPanel key={userId} {...props} userId={userId} />;
});

export default YinYangFlipCard;
