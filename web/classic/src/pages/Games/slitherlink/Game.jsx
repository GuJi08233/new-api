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

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronLeft, Play, RotateCcw, Undo2 } from 'lucide-react';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import Board from './Board';
import { analyze, SIZES, validPuzzle } from './engine';

const example = (
  <svg className='slitherlink-example' viewBox='0 0 312 172' aria-hidden='true'>
    <path
      d='M24 64H68V20H156V64H244V20H288V108H200V152H112V108H24Z'
      stroke='#52dafa'
      strokeWidth='5'
      strokeLinejoin='round'
      fill='#123553'
    />
    {Array.from({ length: 28 }, (_, i) => (
      <circle
        key={i}
        cx={24 + (i % 7) * 44}
        cy={20 + Math.floor(i / 7) * 44}
        r='3.5'
        fill='#ceeaff'
      />
    ))}
    <g fill='#57edb4' fontSize='20' textAnchor='middle' fontWeight='700'>
      <text x='90' y='49'>
        2
      </text>
      <text x='178' y='49'>
        1
      </text>
      <text x='266' y='49'>
        3
      </text>
      <text x='46' y='93'>
        3
      </text>
      <text x='134' y='93'>
        0
      </text>
      <text x='222' y='93'>
        2
      </text>
      <text x='178' y='137'>
        2
      </text>
    </g>
    <path
      stroke='#ffc68c'
      strokeWidth='2.5'
      strokeLinecap='round'
      d='M20 38l8 8m0-8l-8 8M86 148l8 8m0-8l-8 8M284 126l8 8m0-8l-8 8'
    />
  </svg>
);

export default function SlitherlinkGame({
  ready,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  symbol,
  verification,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).slitherlink, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);

  const marks = history[history.length - 1];
  useEffect(() => {
    if (round && !result) onProgress?.(round.session_id, marks);
  }, [round, result, marks, onProgress]);

  const start = async (resume) => {
    if (busy || (resume ? !onResume : !ready)) return;
    setBusy(true);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.difficulty !== difficulty)
      ) {
        setError(response.error || t('加载失败，请刷新重试'));
        return;
      }
      const length = 2 * puzzle.size * (puzzle.size + 1);
      const saved = response.marks;
      const canRestore =
        resume &&
        Array.isArray(saved) &&
        saved.length === length &&
        saved.every((mark) => mark === 0 || mark === 1 || mark === 2);
      setHistory([canRestore ? saved : Array(length).fill(0)]);
      setDifficulty(puzzle.difficulty);
      setRound(puzzle);
    } finally {
      setBusy(false);
    }
  };

  if (!round) {
    return (
      <section className='slitherlink-stage slitherlink-intro'>
        {example}
        <h1>{t('games.slitherlink.name')}</h1>
        <p>
          {t('games.slitherlink.description')}
          <br />
          {t('games.slitherlink.rules')}
        </p>
        <div className='slitherlink-levels' role='group' aria-label={t('难度')}>
          {names.map((name, index) => (
            <button
              key={name}
              type='button'
              aria-pressed={difficulty === index + 1}
              disabled={busy}
              onClick={() => setDifficulty(index + 1)}
            >
              <strong>
                {SIZES[index]}×{SIZES[index]}
              </strong>
              {name}
            </button>
          ))}
        </div>
        {onResume && (
          <button
            className='slitherlink-resume'
            type='button'
            disabled={busy}
            onClick={() => start(true)}
          >
            {t('继续游戏')}
          </button>
        )}
        {verification}
        <button
          type='button'
          className='slitherlink-primary'
          onClick={() => start(false)}
          disabled={!ready || busy}
        >
          <Play size={16} fill='currentColor' />
          {busy ? t('加载中') : t('games.slitherlink.start')}
        </button>
        {error && <p role='alert'>{error}</p>}
      </section>
    );
  }

  const half = marks.length / 2;
  const h = marks.slice(0, half).map((mark) => mark === 1);
  const v = marks.slice(half).map((mark) => mark === 1);
  const analysis = analyze(round, h, v);
  const locked = busy || leaving || retry || !!result;
  const changed = marks.some(Boolean);

  const edit = (action) => {
    if (locked) return;
    setError('');
    setHistory((past) => {
      if (action === 'undo') return past.length > 1 ? past.slice(0, -1) : past;
      const next = past[past.length - 1].slice();
      if (action === 'reset') next.fill(0);
      else next[action] = (next[action] + 1) % 3;
      return [...past.slice(-500), next];
    });
  };

  const finish = async () => {
    if (busy || result || leaving || !analysis.solved) return;
    setBusy(true);
    setError('');
    const response = await onFinish({
      session_id: round.session_id,
      difficulty: round.difficulty,
      h_edges: h,
      v_edges: v,
    });
    setBusy(false);
    // Keep an uncertain submission frozen until the same payload is retried.
    setRetry(!!(response.network || response.limited));
    if (!response.data) {
      setError(response.error || t('games.slitherlink.retry'));
      return;
    }
    setResult(response.data);
  };

  const leave = () => {
    onLeave(round.session_id);
    setHistory([]);
    setRound(null);
    setResult(null);
    setLeaving(false);
    setError('');
  };

  let hint = t('games.slitherlink.cycle');
  if (analysis.branch) hint = t('games.slitherlink.branch');
  else if (analysis.excess) hint = t('games.slitherlink.excess');
  else if (analysis.multiple) hint = t('games.slitherlink.multiple');
  else if (analysis.solved) hint = t('games.slitherlink.solved');
  else if (analysis.matched === analysis.total)
    hint = t('games.slitherlink.closeLoop');
  const warning = analysis.branch || analysis.excess || analysis.multiple;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  return (
    <section className='slitherlink-stage'>
      <header className='slitherlink-stats'>
        <button
          type='button'
          disabled={locked}
          onClick={() => (changed ? setLeaving(true) : leave())}
          aria-label={t('games.slitherlink.change')}
        >
          <ChevronLeft size={16} /> {names[round.difficulty - 1]}
        </button>
        <span>
          {t('games.slitherlink.clues')}{' '}
          <b>
            {analysis.matched}/{analysis.total}
          </b>
        </span>
        <span>
          {t('games.slitherlink.edges')} <b>{analysis.edges}</b>
        </span>
      </header>
      <div className='slitherlink-meter'>
        <div
          style={{
            width: analysis.total
              ? `${(100 * analysis.matched) / analysis.total}%`
              : 0,
          }}
        />
      </div>
      {leaving && (
        <>
          <p role='alert'>{t('games.slitherlink.leavePrompt')}</p>
          <div className='slitherlink-actions'>
            <button type='button' onClick={() => setLeaving(false)}>
              {t('取消')}
            </button>
            <button type='button' onClick={leave}>
              {t('games.slitherlink.change')}
            </button>
          </div>
        </>
      )}
      <Board
        puzzle={round}
        marks={marks}
        analysis={analysis}
        disabled={locked}
        onEdge={edit}
      />
      {!leaving &&
        (message ? (
          <div className='slitherlink-result' role='status'>
            <strong>{t('games.slitherlink.solved')}</strong>
            <p>
              {message.text} {message.note}
            </p>
            <button
              type='button'
              className='slitherlink-primary'
              onClick={leave}
            >
              {t('games.slitherlink.again')}
            </button>
          </div>
        ) : (
          <>
            <p
              className={analysis.solved && !error ? 'is-solved' : ''}
              role={error || warning ? 'alert' : 'status'}
            >
              {error || hint}
            </p>
            <div className='slitherlink-actions'>
              <button
                type='button'
                disabled={locked || history.length < 2}
                onClick={() => edit('undo')}
              >
                <Undo2 size={16} />
                {t('games.slitherlink.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !changed}
                onClick={() => edit('reset')}
              >
                <RotateCcw size={16} />
                {t('games.slitherlink.reset')}
              </button>
              <button
                type='button'
                className='slitherlink-primary'
                disabled={busy || !analysis.solved}
                onClick={finish}
              >
                <Check size={17} />
                {busy
                  ? t('结算中')
                  : retry
                    ? t('games.slitherlink.retry')
                    : t('games.slitherlink.finish')}
              </button>
            </div>
          </>
        ))}
    </section>
  );
}
