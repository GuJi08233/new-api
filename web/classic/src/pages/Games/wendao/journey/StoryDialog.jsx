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
import { RuneGlyph } from './QinglanArt';
import { getCast, getQinglanLampMeta, getRegionalQuestsMeta } from './text';
import './qinglan.css';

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
  puzzle,
  onDone,
  onClose,
}) => {
  const { t } = useTranslation();
  const cast = getCast(t);
  const qlMeta = getQinglanLampMeta(t);
  const regionalMetas = getRegionalQuestsMeta(t);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(0);
  const [sequence, setSequence] = useState([]);
  const [wrongCount, setWrongCount] = useState(0);
  const [puzzleMsg, setPuzzleMsg] = useState('');
  const [showClue, setShowClue] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const revealAllRef = useRef(false);
  const current = lines[index] || lines[0];
  const full = current ? current.text.length : 0;
  const last = index >= lines.length - 1;
  const typing = shown < full;
  const isCavePuzzle = puzzle?.kind === 'qinglan_cave';
  const isRegionalBranch = puzzle?.kind === 'regional_branch';
  const expectedAnswer = isCavePuzzle ? qlMeta.answers[puzzle.wellPick] : null;
  const regionalMeta = isRegionalBranch ? regionalMetas[puzzle.side] : null;
  const expectedRegional = regionalMeta?.answers?.[puzzle.startPick] || null;
  const runeLabelMap = Object.fromEntries(
    qlMeta.runes.map((r) => [r.key, r.label]),
  );

  const submitRegionalChoice = async (choiceKey) => {
    if (submitting || !expectedRegional) return;
    if (choiceKey !== expectedRegional.option) {
      setWrongCount((n) => n + 1);
      setPuzzleMsg(
        regionalMeta?.wrongMsg || t('感应相冲，请回看前置线索后再试。'),
      );
      return;
    }
    setSubmitting(true);
    setPuzzleMsg('');
    try {
      const ok = await onDone?.(choiceKey);
      if (ok === false) {
        setPuzzleMsg(t('试炼未能响应，请重新核对进度后再试'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const pickRune = (key) => {
    if (submitting || sequence.includes(key) || sequence.length >= 3) return;
    setPuzzleMsg('');
    setSequence((prev) => [...prev, key]);
  };

  const undoRune = () => {
    if (submitting || sequence.length === 0) return;
    setPuzzleMsg('');
    setSequence((prev) => prev.slice(0, -1));
  };

  const resetRunes = () => {
    if (submitting) return;
    setPuzzleMsg('');
    setSequence([]);
  };

  const submitPuzzle = async () => {
    if (submitting || sequence.length !== 3 || !expectedAnswer) return;
    const submitted = sequence.join('_');
    if (submitted !== expectedAnswer.option) {
      setWrongCount((n) => n + 1);
      setPuzzleMsg(t('灯影散了，再看看亭中的碑文'));
      setSequence([]);
      return;
    }
    setSubmitting(true);
    setPuzzleMsg('');
    try {
      const ok = await onDone?.(expectedAnswer.option);
      if (ok === false) {
        setPuzzleMsg(t('石门未能响应，请重新核对进度后再试'));
      }
    } finally {
      setSubmitting(false);
    }
  };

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
        {last &&
          !typing &&
          !isCavePuzzle &&
          !isRegionalBranch &&
          choices?.length > 0 && (
            <div
              className='wd-story-choices'
              role='group'
              aria-label={t('抉择')}
            >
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
        {last && !typing && isRegionalBranch && (
          <div className='ql-puzzle' data-testid='regional-branch-puzzle'>
            {puzzle.review ? (
              (() => {
                const solved = Object.values(regionalMeta?.answers || {}).find(
                  (a) => a.option === puzzle.pick,
                );
                return solved ? (
                  <div className='ql-puzzle-head'>
                    <strong>{t('奇遇试炼 · 已通过路线')}</strong>
                    <span className='jn-muted'>{solved.label}</span>
                  </div>
                ) : (
                  <p className='ql-puzzle-msg' role='status'>
                    {t('缺少前置抉择或试炼记录，无法还原已通过的路线。')}
                  </p>
                );
              })()
            ) : !expectedRegional ? (
              <p className='ql-puzzle-msg' role='alert'>
                {t(
                  '无法读取前置抉择记录，试炼感应暂时无法确认，请关闭后重新核对进度。',
                )}
              </p>
            ) : (
              <>
                <div className='ql-puzzle-head'>
                  <strong>{regionalMeta.puzzleTitle}</strong>
                  <Button
                    size='small'
                    theme='borderless'
                    data-testid='regional-puzzle-clue-btn'
                    onClick={() => setShowClue((v) => !v)}
                  >
                    {showClue ? t('收起线索') : t('回看线索')}
                  </Button>
                </div>
                {showClue && (
                  <div
                    className='ql-puzzle-clue-box'
                    data-testid='regional-puzzle-clue'
                  >
                    {regionalMeta.clues[puzzle.startPick]}
                  </div>
                )}
                <div
                  className='wd-story-choices'
                  role='group'
                  aria-label={t('试炼抉择')}
                >
                  {(choices || []).map((choice) => (
                    <button
                      type='button'
                      key={choice.key}
                      className='wd-story-choice'
                      data-testid={`regional-choice-${choice.key}`}
                      disabled={submitting}
                      onClick={() => submitRegionalChoice(choice.key)}
                    >
                      <strong>{choice.label}</strong>
                      {choice.hint && <span>{choice.hint}</span>}
                    </button>
                  ))}
                </div>
                {puzzleMsg && (
                  <p
                    className='ql-puzzle-msg'
                    role='alert'
                    data-testid='regional-puzzle-error'
                  >
                    {puzzleMsg}
                  </p>
                )}
                {wrongCount >= 1 && (
                  <p
                    className='ql-puzzle-hint'
                    role='status'
                    data-testid='regional-puzzle-hint'
                  >
                    {t('线索提示：{{clue}}', {
                      clue: regionalMeta.clues[puzzle.startPick],
                    })}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {last && !typing && isCavePuzzle && (
          <div className='ql-puzzle' data-testid='ql-cave-puzzle'>
            {puzzle.review ? (
              (() => {
                const solved = Object.values(qlMeta.answers).find(
                  (a) => a.option === puzzle.cavePick,
                );
                return solved ? (
                  <>
                    <div className='ql-puzzle-head'>
                      <strong>{t('三纹石门 · 已解开次序')}</strong>
                      <span className='jn-muted'>{solved.label}</span>
                    </div>
                    <div className='ql-puzzle-runes'>
                      {solved.sequence.map((key, idx) => (
                        <div
                          key={key}
                          className='ql-rune-btn is-selected'
                          data-testid={`ql-solved-${idx + 1}`}
                        >
                          <span className='ql-rune-order na-tabular-nums'>
                            {idx + 1}
                          </span>
                          <RuneGlyph kind={key} active />
                          <span className='ql-rune-label'>
                            {runeLabelMap[key]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className='ql-puzzle-msg' role='status'>
                    {t('缺少旧井或石门的历史记录，无法还原已解开的刻纹次序。')}
                  </p>
                );
              })()
            ) : !expectedAnswer ? (
              <p className='ql-puzzle-msg' role='alert'>
                {t(
                  '无法读取旧井中的抉择记录，石门刻纹次序暂时无法确认，请关闭后重新核对进度。',
                )}
              </p>
            ) : (
              <>
                <div className='ql-puzzle-head'>
                  <strong>{t('依次点亮三枚刻纹')}</strong>
                  <Button
                    size='small'
                    theme='borderless'
                    data-testid='ql-puzzle-clue-btn'
                    onClick={() => setShowClue((v) => !v)}
                  >
                    {showClue ? t('收起线索') : t('回看线索')}
                  </Button>
                </div>
                {showClue && (
                  <div
                    className='ql-puzzle-clue-box'
                    data-testid='ql-puzzle-clue'
                  >
                    {t('黑松亭碑文：「{{clue}}」', {
                      clue: qlMeta.clues[puzzle.wellPick],
                    })}
                  </div>
                )}
                <div
                  className='ql-puzzle-runes'
                  role='group'
                  aria-label={t('三纹石门刻纹')}
                >
                  {qlMeta.runes.map((rune) => {
                    const orderIdx = sequence.indexOf(rune.key);
                    const picked = orderIdx >= 0;
                    return (
                      <button
                        type='button'
                        key={rune.key}
                        className={`ql-rune-btn ${picked ? 'is-selected' : ''}`}
                        aria-pressed={picked}
                        aria-label={
                          picked
                            ? t('{{name}}（第 {{n}} 枚）', {
                                name: rune.label,
                                n: orderIdx + 1,
                              })
                            : rune.label
                        }
                        data-testid={`ql-rune-${rune.key}`}
                        disabled={picked || submitting}
                        onClick={() => pickRune(rune.key)}
                      >
                        {picked && (
                          <span className='ql-rune-order na-tabular-nums'>
                            {orderIdx + 1}
                          </span>
                        )}
                        <RuneGlyph kind={rune.key} active={picked} />
                        <span className='ql-rune-label'>{rune.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className='ql-puzzle-seq' data-testid='ql-puzzle-seq'>
                  <span>{t('当前次序：')}</span>
                  <strong>
                    {sequence.length > 0
                      ? sequence.map((k) => runeLabelMap[k]).join(' → ')
                      : t('尚未点亮')}
                  </strong>
                </div>
                {puzzleMsg && (
                  <p
                    className='ql-puzzle-msg'
                    role='alert'
                    data-testid='ql-puzzle-error'
                  >
                    {puzzleMsg}
                  </p>
                )}
                {wrongCount >= 2 && (
                  <p
                    className='ql-puzzle-hint'
                    role='status'
                    data-testid='ql-puzzle-hint'
                  >
                    {t('提示：第一枚刻纹应先点亮「{{rune}}」。', {
                      rune: runeLabelMap[expectedAnswer.firstRune],
                    })}
                  </p>
                )}
                <div className='ql-puzzle-actions'>
                  <div className='ql-puzzle-tools'>
                    <Button
                      size='small'
                      disabled={sequence.length === 0 || submitting}
                      data-testid='ql-puzzle-undo'
                      onClick={undoRune}
                    >
                      {t('撤销上一步')}
                    </Button>
                    <Button
                      size='small'
                      disabled={sequence.length === 0 || submitting}
                      data-testid='ql-puzzle-reset'
                      onClick={resetRunes}
                    >
                      {t('重置')}
                    </Button>
                  </div>
                  <Button
                    theme='solid'
                    disabled={sequence.length !== 3 || submitting}
                    loading={submitting}
                    data-testid='ql-puzzle-submit'
                    onClick={submitPuzzle}
                  >
                    {doneLabel || t('确认点亮')}
                  </Button>
                </div>
              </>
            )}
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
          {last &&
            !typing &&
            (!choices?.length || isRegionalBranch) &&
            (!isCavePuzzle || puzzle.review || !expectedAnswer) &&
            (!isRegionalBranch || puzzle.review || !expectedRegional) && (
              <Button
                theme='solid'
                onClick={() =>
                  (isCavePuzzle && !puzzle.review && !expectedAnswer) ||
                  (isRegionalBranch && !puzzle.review && !expectedRegional)
                    ? onClose?.()
                    : onDone?.()
                }
              >
                {(isCavePuzzle && !puzzle.review && !expectedAnswer) ||
                (isRegionalBranch && !puzzle.review && !expectedRegional)
                  ? t('关闭')
                  : doneLabel}
              </Button>
            )}
        </div>
      </div>
    </div>
  );
};

export default StoryDialog;
