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
import { Button, Modal, Select } from '@douyinfe/semi-ui';
import { RotateCcw, Star, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { shouldIgnoreGameKey } from './gameKeys';
import GameLayout from './GameLayout';
import { RuleList, SideBox, StageMessage } from './SideBox';
import { playSkillFeedback, SkillSide, skillResultMessage } from './skill';
import { LocalBestBox, localBestNote } from './LocalBest';
import { useLocalBest } from './useLocalBest';
import { playSound } from './sound';
import { useStepPuzzle } from './useStepPuzzle';
import { PlayTurnstile } from './usePlayTurnstile';
import './logic-puzzles.css';

// 过关的评价：用了理论最少步数得三星，不超过一倍半得两星，其余一星。不知道最少步数时不评。
export function starsFor(moves, minimum) {
  if (!(minimum > 0) || !(moves > 0)) return 0;
  if (moves <= minimum) return 3;
  if (moves <= Math.ceil(minimum * 1.5)) return 2;
  return 1;
}

// 汉诺塔每步由服务端保存，刷新与请求响应丢失后均从同一对局恢复。
export default function LogicPuzzle({ gameKey }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const { bests, record } = useLocalBest(gameKey);
  const [finish, setFinish] = useState(null);
  const names = [t('简单'), t('普通'), t('困难')];
  const title = t('汉诺塔');
  const {
    info,
    loading,
    unavailable,
    turnstile,
    round,
    playing,
    difficulty,
    setDifficulty,
    busy,
    checked,
    error,
    send,
    restore,
  } = useStepPuzzle(gameKey, {
    // 和上一个局面比较，给这一步配上音效；同一局刚结束时评星、记本机最佳、放彩带。
    onStep: (current, next) => {
      setSelected(null);
      const sameRound =
        current && next && current.session_id === next.session_id;
      if (sameRound && next.moves !== current.moves) {
        if (next.moves < current.moves) playSound('click');
        else playSound('place');
      } else if (next && !sameRound && next.status === 'playing') {
        playSound('start');
      }
      if (!sameRound || current.status !== 'playing' || !next.result) return;
      const won = !!next.result.detail?.won || !!next.won;
      setFinish(
        won
          ? {
              session: next.session_id,
              stars: starsFor(next.moves, next.minimum_moves),
              improved: record(next.difficulty, { moves: next.moves }),
            }
          : null,
      );
      playSkillFeedback(next.result, won);
    },
  });

  const confirm = (action) =>
    Modal.confirm({
      title: action === 'reset' ? t('重置当前棋盘') : t('结束本局'),
      content:
        action === 'reset'
          ? t('回到本局初始盘面，已走步骤会清空。')
          : t('结束后按当前成绩结算，不能继续。'),
      onOk: () => send(action),
    });
  const towers = round?.towers || [[3, 2, 1], [], []];
  const keyRef = useRef(null);

  const chooseTower = (index) => {
    if (!playing || busy) return;
    if (selected === null) {
      if (!towers[index]?.length) {
        playSound('error');
        return;
      }
      playSound('tick');
      setSelected(index);
      return;
    }
    if (selected === index) {
      playSound('click');
      setSelected(null);
      return;
    }
    const source = towers[selected];
    const target = towers[index];
    if (
      target.length > 0 &&
      source[source.length - 1] > target[target.length - 1]
    ) {
      playSound('error');
      return;
    }
    send('move', { from: selected, to: index });
  };

  keyRef.current = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (shouldIgnoreGameKey(event)) return;
    if (event.code === 'Space') {
      event.preventDefault();
      return;
    }
    if (event.code === 'Escape' && selected !== null) {
      event.preventDefault();
      setSelected(null);
      return;
    }
    if (
      (event.code === 'KeyZ' || event.code === 'Backspace') &&
      round?.moves > 0 &&
      !busy
    ) {
      event.preventDefault();
      send('undo');
      return;
    }
    const peg = {
      Digit1: 0,
      Numpad1: 0,
      Digit2: 1,
      Numpad2: 1,
      Digit3: 2,
      Numpad3: 2,
    }[event.code];
    if (peg !== undefined) {
      event.preventDefault();
      chooseTower(peg);
    }
  };

  useEffect(() => {
    if (!playing) return undefined;
    const onKeyDown = (event) => keyRef.current?.(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playing]);
  const shownFinish =
    finish && finish.session === round?.session_id ? finish : null;
  const result =
    round?.result &&
    skillResultMessage(round.result, t, info?.symbol, { byLevel: true });

  return (
    <GameLayout
      title={title}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('难度')}
            levelNames={names}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList
                  items={[
                    t(
                      '先选择有圆盘的塔，再选择目标塔，一次移动最上面的一个圆盘',
                    ),
                    t('大圆盘不能放在小圆盘上，把所有圆盘移到最右侧即可过关'),
                    t('可以撤销或重置；每一步都会保存，刷新后可继续'),
                    t('用理论最少步数过关得三星'),
                  ]}
                />
              </SideBox>
            }
            after={
              <LocalBestBox
                bests={bests}
                levels={names.map((name, index) => ({ key: index + 1, name }))}
                columns={['moves']}
              />
            }
          />
        )
      }
    >
      <div className='games-stage logic-stage is-hanoi'>
        <div className='logic-heading'>
          <span className='logic-eyebrow'>{t('逻辑挑战')}</span>
          <h2>{title}</h2>
          <p>{t('在三座塔之间，找到有序的解法')}</p>
        </div>
        <div className='logic-stats'>
          <span>
            {t('步数')}
            <strong>{round?.moves || 0}</strong>
          </span>
          <span>
            {t('理论最少步数')}
            <strong>{round?.minimum_moves || 7}</strong>
          </span>
          <span>
            {t('难度')}
            <strong>{names[difficulty - 1]}</strong>
          </span>
        </div>
        <div className='hanoi-board' aria-label={t('汉诺塔棋盘')}>
          {towers.map((tower, index) => {
            const source = selected === null ? null : towers[selected];
            const invalidTarget =
              selected !== null &&
              selected !== index &&
              tower.length > 0 &&
              source[source.length - 1] > tower[tower.length - 1];
            return (
              <button
                key={index}
                type='button'
                className={`hanoi-tower ${selected === index ? 'is-selected' : ''}`}
                disabled={
                  !playing ||
                  busy ||
                  invalidTarget ||
                  (selected === null && tower.length === 0)
                }
                aria-pressed={selected === index}
                aria-label={t('第 {{index}} 座塔，{{count}} 个圆盘', {
                  index: index + 1,
                  count: tower.length,
                })}
                onClick={() => chooseTower(index)}
              >
                <span className='hanoi-pole' />
                <span className='hanoi-disks'>
                  {[...tower].reverse().map((disk) => (
                    <span
                      key={disk}
                      className='hanoi-disk'
                      style={{
                        width: `${30 + disk * 12}%`,
                        '--disk-hue': 180 + disk * 24,
                      }}
                    >
                      {disk}
                    </span>
                  ))}
                </span>
                <span className='hanoi-label'>
                  {index === 2 ? `${t('目标')} (3)` : String(index + 1)}
                </span>
              </button>
            );
          })}
        </div>
        {playing && (
          <p className='logic-help' aria-live='polite'>
            {busy
              ? t('正在保存…')
              : selected === null
                ? t('选择要移动圆盘的塔')
                : t('选择目标塔，再点原塔可取消')}
          </p>
        )}
        <div className='logic-controls'>
          {playing ? (
            <>
              <Button
                icon={<Undo2 size={16} />}
                disabled={busy || !round.moves}
                onClick={() => send('undo')}
              >
                {t('撤销')}
              </Button>
              <Button
                icon={<RotateCcw size={16} />}
                disabled={busy || !round.moves}
                onClick={() => confirm('reset')}
              >
                {t('重置')}
              </Button>
              <Button disabled={busy} onClick={() => confirm('finish')}>
                {t('结束本局')}
              </Button>
            </>
          ) : (
            <>
              <Select
                value={difficulty}
                disabled={busy}
                onChange={setDifficulty}
                aria-label={t('难度')}
                optionList={names.map((name, index) => ({
                  label: `${name} · ${t('{{count}} 个圆盘', { count: index + 3 })}`,
                  value: index + 1,
                }))}
              />
              <Button
                theme='solid'
                loading={busy}
                disabled={!turnstile.ready || !checked}
                onClick={() => send('start')}
              >
                {round ? t('再来一局') : t('开始游戏')}
              </Button>
            </>
          )}
        </div>
        {!playing && <PlayTurnstile turnstile={turnstile} />}
        {shownFinish && (
          <div className='logic-finish' role='status'>
            {shownFinish.stars > 0 && (
              <span
                className='logic-stars'
                aria-label={t('{{count}} 星', { count: shownFinish.stars })}
              >
                {[1, 2, 3].map((index) => (
                  <Star
                    key={index}
                    size={26}
                    className={index <= shownFinish.stars ? 'is-lit' : ''}
                  />
                ))}
              </span>
            )}
            <span>
              {t('过关，用了 {{moves}} 步', { moves: round.moves })}{' '}
              {localBestNote(shownFinish.improved, t)}
            </span>
          </div>
        )}
        {result && (
          <StageMessage kind={result.kind} note={result.note}>
            {result.text}
          </StageMessage>
        )}
        {error && (
          <>
            <StageMessage kind='error'>{error}</StageMessage>
            <Button disabled={busy} onClick={() => restore(round?.session_id)}>
              {t('重新读取对局')}
            </Button>
          </>
        )}
      </div>
    </GameLayout>
  );
}
