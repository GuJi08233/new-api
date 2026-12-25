import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  Check,
  Copy,
  CornerDownLeft,
  Delete,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  playSkillFeedback,
  SkillSide,
  skillResultMessage,
} from '../common/skill';
import { useStepPuzzle } from '../common/useStepPuzzle';
import { PlayTurnstile } from '../common/usePlayTurnstile';
import './wordle.css';

const ROWS = 6;
const COLS = 5;
const KEYS = [
  [...'qwertyuiop'],
  [...'asdfghjkl'],
  ['Enter', ...'zxcvbnm', 'Backspace'],
];
const COLORS = ['absent', 'present', 'correct'];
const BLOCKS = ['⬛', '🟨', '🟩'];

export function shareText(round, title) {
  const score = round.status === 'won' ? round.guesses.length : 'X';
  const grid = round.guesses.map(({ feedback }) =>
    feedback.map((mark) => BLOCKS[mark]).join(''),
  );
  return [`${title} ${score}/${ROWS}`, '', ...grid].join('\n');
}

function Board({ round, draft, flipRow, labels }) {
  const { t } = useTranslation();
  return (
    <div
      className='wordle-board'
      role='grid'
      aria-label={t('games.wordle.board')}
    >
      {Array.from({ length: ROWS }, (_, row) => {
        const guess = round.guesses[row];
        const active =
          round.status === 'playing' && row === round.guesses.length;
        const word = guess?.word || (active ? draft : '');
        return (
          <div className='wordle-row' role='row' key={row}>
            {Array.from({ length: COLS }, (_, col) => {
              const mark = guess?.feedback[col];
              const letter = word[col]?.toUpperCase() || '';
              const state = guess ? 'is-revealed' : active ? 'is-active' : '';
              return (
                <div
                  role='gridcell'
                  key={col}
                  aria-label={guess ? `${letter} · ${labels[mark]}` : letter}
                  className={`wordle-cell ${state} ${row === flipRow ? 'is-flipping' : ''}`}
                  style={{ '--delay': `${col * 75}ms` }}
                >
                  <div className='wordle-card' aria-hidden='true'>
                    <span
                      className={`wordle-face ${letter ? 'is-filled' : ''}`}
                    >
                      {letter}
                    </span>
                    <span
                      className={`wordle-face wordle-back is-${COLORS[mark] || 'blank'}`}
                    >
                      {letter}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function Keyboard({ keyboard, press, busy, labels }) {
  const { t } = useTranslation();
  const controls = {
    Enter: [t('games.wordle.enter'), <CornerDownLeft size={19} />],
    Backspace: [t('games.wordle.backspace'), <Delete size={19} />],
  };
  return (
    <div
      className='wordle-keyboard'
      role='group'
      aria-label={t('games.wordle.keyboard')}
    >
      {KEYS.map((row) => (
        <div className='wordle-keys' key={row[0]}>
          {row.map((key) => {
            const mark = keyboard[key];
            const [label, content] = controls[key] || [
              key.toUpperCase(),
              key.toUpperCase(),
            ];
            return (
              <button
                key={key}
                type='button'
                className={`wordle-key ${controls[key] ? 'is-wide' : ''} ${mark === undefined ? '' : 'is-' + COLORS[mark]}`}
                aria-label={
                  mark === undefined ? label : `${label} · ${labels[mark]}`
                }
                disabled={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => press(key)}
              >
                {content}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function Wordle() {
  const { t } = useTranslation();
  const title = t('games.wordle.title');
  const levels = getGameLevelNames(t).wordle;
  const hints = [
    t('games.wordle.classicHint'),
    t('games.wordle.advancedHint'),
    t('games.wordle.hardHint'),
  ];
  const labels = [
    t('games.wordle.absent'),
    t('games.wordle.present'),
    t('games.wordle.correct'),
  ];
  const [draft, setDraft] = useState('');
  const [flipRow, setFlipRow] = useState(-1);
  const [copyState, setCopyState] = useState('');
  const [shortWord, setShortWord] = useState(false);
  const [editing, setEditing] = useState(false);
  const moveErrors = {
    'games.wordle.invalid': t('games.wordle.invalid'),
    'games.wordle.greenRequired': t('games.wordle.greenRequired'),
    'games.wordle.lettersRequired': t('games.wordle.lettersRequired'),
  };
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
    error,
    send,
    restore,
  } = useStepPuzzle('wordle', {
    stepEndpoint: 'guess',
    moveErrors,
    onStep(previous, next) {
      const same = previous && next && previous.session_id === next.session_id;
      if (same && previous.version === next.version) return;
      const reveal =
        same && previous.guesses.length + 1 === next.guesses.length;
      setFlipRow(reveal ? previous.guesses.length : -1);
      setDraft('');
      setCopyState('');
      setShortWord(false);
      setEditing(false);
      if (same && next.result)
        playSkillFeedback(next.result, next.status === 'won');
    },
  });

  const press = (key) => {
    if (!playing || busy) return;
    setShortWord(false);
    if (key === 'Enter') {
      setEditing(false);
      if (draft.length !== COLS) {
        setShortWord(true);
        return;
      }
      send('guess', { word: draft });
      return;
    }
    setEditing(true);
    if (key === 'Backspace') setDraft((word) => word.slice(0, -1));
    else setDraft((word) => (word.length < COLS ? word + key : word));
  };

  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    if (!playing) return;
    const onKey = (event) => {
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        shouldIgnoreGameKey(event)
      )
        return;
      const { key } = event;
      if (key !== 'Enter' && key !== 'Backspace' && !/^[a-zA-Z]$/.test(key))
        return;
      event.preventDefault();
      if (!event.repeat || key === 'Backspace')
        pressRef.current(key.length === 1 ? key.toLowerCase() : key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText(round, title));
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  };
  const result =
    round?.result &&
    skillResultMessage(round.result, t, info?.symbol, { byLevel: true });
  const message = shortWord ? t('games.wordle.short') : !editing && error;
  const legend = (
    <div className='wordle-legend'>
      {[2, 1, 0].map((mark) => (
        <span key={mark}>
          <i className={`is-${COLORS[mark]}`} />
          {labels[mark]}
        </span>
      ))}
    </div>
  );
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
            levelNames={levels}
            extra={
              <SideBox label={t('games.wordle.how')}>
                <RuleList
                  items={[
                    t('games.wordle.description'),
                    t('games.wordle.duplicates'),
                    hints[2],
                    t('games.wordle.controls'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <div className='games-stage wordle-stage'>
        {!round && (
          <div className='wordle-intro'>
            <div className='wordle-fan' aria-hidden='true'>
              {[...'THINK'].map((letter, index) => (
                <span
                  key={letter}
                  className={`is-${COLORS[[0, 1, 0, 2, 2][index]]}`}
                  style={{
                    '--tilt': `${(index - 2) * 6}deg`,
                    '--lift': `${(index - 2) ** 2 * 3}px`,
                  }}
                >
                  {letter}
                </span>
              ))}
            </div>
            <h2>{title}</h2>
            <p>{t('games.wordle.description')}</p>
            {legend}
          </div>
        )}
        {round && (
          <>
            <div className='wordle-status'>
              <strong>{levels[round.difficulty - 1]}</strong>
              <span>
                {t('games.wordle.attempts', {
                  used: round.guesses.length,
                  total: ROWS,
                })}
              </span>
            </div>
            <Board
              key={round.session_id}
              round={round}
              draft={draft}
              flipRow={flipRow}
              labels={labels}
            />
          </>
        )}
        {message && (
          <div className='wordle-error' role='alert'>
            {message}
          </div>
        )}
        {error && !Object.values(moveErrors).includes(error) && !editing && (
          <Button disabled={busy} onClick={() => restore()}>
            {t('games.wordle.sync')}
          </Button>
        )}
        {playing && (
          <>
            {!message && legend}
            <Keyboard
              keyboard={round.keyboard}
              labels={labels}
              busy={busy}
              press={press}
            />
          </>
        )}
        {result && (
          <div className='wordle-finish' aria-live='polite'>
            <h3>
              {round.status === 'won'
                ? t('games.wordle.won')
                : t('games.wordle.lost')}
            </h3>
            <strong>
              {t('games.wordle.answer', { answer: round.answer.toUpperCase() })}
            </strong>
            <StageMessage kind={result.kind} note={result.note}>
              {result.text}
            </StageMessage>
            <Button
              icon={
                copyState === 'copied' ? (
                  <Check size={16} />
                ) : (
                  <Copy size={16} />
                )
              }
              onClick={copy}
            >
              {copyState === 'copied'
                ? t('games.wordle.copied')
                : t('games.wordle.share')}
            </Button>
            {copyState === 'manual' && (
              <textarea
                readOnly
                aria-label={t('games.wordle.share')}
                onFocus={(event) => event.target.select()}
                value={shareText(round, title)}
              />
            )}
          </div>
        )}
        {!playing && (
          <div className='wordle-start'>
            <div className='wordle-levels' role='group' aria-label={t('难度')}>
              {levels.map((level, index) => (
                <button
                  type='button'
                  key={index}
                  aria-pressed={difficulty === index + 1}
                  disabled={busy}
                  onClick={() => setDifficulty(index + 1)}
                >
                  {level}
                </button>
              ))}
            </div>
            <p>{hints[difficulty - 1]}</p>
            <button
              type='button'
              className='wordle-play'
              disabled={busy || !turnstile.ready}
              onClick={() => send('start')}
            >
              {round ? <RotateCcw size={17} /> : <Play size={17} />}
              {round ? t('games.wordle.again') : t('games.wordle.start')}
            </button>
            <PlayTurnstile turnstile={turnstile} />
          </div>
        )}
      </div>
    </GameLayout>
  );
}
