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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Play, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { analyze, SIZES, validGrid, validPuzzle } from './engine';

const DIRECTIONS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

export default function TakuzuGame({ ready, verification, onStart, onResume, onProgress, onFinish, onLeave, names }) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const begin = async (resume) => {
    if (busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const puzzle = response.data;
      const resumedDifficulty = SIZES.indexOf(puzzle?.size) + 1;
      if (!validPuzzle({ difficulty: resumedDifficulty, ...puzzle }) || !Number.isSafeInteger(puzzle.session_id) || puzzle.session_id <= 0 || (!resume && resumedDifficulty !== difficulty)) {
        setError(response.error || t('games.takuzu.invalid'));
        return;
      }
      setDifficulty(resumedDifficulty);
      setRound({ puzzle: { ...puzzle, difficulty: resumedDifficulty }, saved: resume ? response.grid : null });
    } finally {
      setBusy(false);
    }
  };
  if (round) return <Round puzzle={round.puzzle} saved={round.saved} onProgress={onProgress} onFinish={onFinish} onLeave={() => { onLeave?.(round.puzzle.session_id); setRound(null); }} names={names} />;
  return (
    <section className='takuzu-stage takuzu-intro'>
      <div className='takuzu-example' role='img' aria-label={t('games.takuzu.board')}><span>☀</span><i /><span>☾</span><i /><span>☀</span><i /><span>☾</span></div>
      <h1>{t('games.takuzu.name')}</h1><p>{t('games.takuzu.description')}</p>
      <div className='takuzu-levels' role='group' aria-label={t('games.takuzu.levelLabel')}>
        {names.map((name, i) => <button type='button' key={name} disabled={busy || confirm} aria-pressed={difficulty === i + 1} onClick={() => setDifficulty(i + 1)}><strong>{SIZES[i]}×{SIZES[i]}</strong>{name}</button>)}
      </div>
      <p aria-live='polite'>{t('games.takuzu.rules', { size: SIZES[difficulty - 1] })}</p>
      <div className='takuzu-actions'>
        {confirm ? <><p role='alert'>{t('games.takuzu.newPrompt')}</p><button type='button' onClick={() => setConfirm(false)}>{t('games.takuzu.cancel')}</button><button type='button' className='takuzu-primary' disabled={!ready} onClick={() => begin(false)}>{t('games.takuzu.confirm')}</button></> : <>{onResume && <button type='button' disabled={busy} onClick={() => begin(true)}>{t('games.takuzu.resume')}</button>}<button type='button' className='takuzu-primary' disabled={busy || !ready} onClick={() => begin(false)}><Play size={17} fill='currentColor' />{busy ? t('games.takuzu.loading') : t('games.takuzu.start')}</button></>}
      </div>
      {verification}{error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({ puzzle, saved, onProgress, onFinish, onLeave }) {
  const { t } = useTranslation();
  const { size: n, givens, session_id: sessionId, difficulty } = puzzle;
  const [grid, setGrid] = useState(() => validGrid(puzzle, saved) ? saved.slice() : givens.slice());
  const [selected, setSelected] = useState(() => {
    const index = (validGrid(puzzle, saved) ? saved : givens).findIndex((value, i) => value < 0 && givens[i] < 0);
    return index < 0 ? 0 : index;
  });
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const selectedCell = useRef(null);
  const analysis = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  useEffect(() => { selectedCell.current?.focus({ preventScroll: true }); }, [selected]);
  useEffect(() => { if (!result) onProgress?.(sessionId, grid); }, [sessionId, grid, onProgress, result]);
  const edit = (index, direction = 1) => {
    if (busy || result || givens[index] >= 0) return;
    const next = grid.slice();
    next[index] = direction > 0
      ? next[index] < 0 ? 0 : next[index] === 0 ? 1 : -1
      : next[index] < 0 ? 1 : next[index] === 0 ? -1 : 0;
    setHistory((past) => [...past.slice(-99), grid]);
    setGrid(next);
    setError('');
  };
  const reset = () => {
    if (busy || result) return;
    const firstEmpty = givens.findIndex((value) => value < 0);
    setGrid(givens.slice());
    setHistory([]);
    setSelected(firstEmpty < 0 ? 0 : firstEmpty);
    setError('');
  };
  const undo = () => {
    if (busy || result || !history.length) return;
    setGrid(history.at(-1));
    setHistory((past) => past.slice(0, -1));
  };
  const submit = async () => {
    if (busy || result || !analysis.solved) return;
    setBusy(true);
    setError('');
    const response = await onFinish({ session_id: sessionId, difficulty, size: n, grid });
    if (response.data) setResult(response.data);
    else setError(response.error || t('games.takuzu.invalid'));
    setBusy(false);
  };
  const onKeyDown = (event) => {
    if (busy || result || event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); submit(); return; }
    if (event.key === 'Backspace' || event.key === 'Delete' || event.key === ' ') {
      event.preventDefault();
      edit(selected);
      return;
    }
    if (Object.hasOwn(DIRECTIONS, event.key)) {
      event.preventDefault();
      const [dy, dx] = DIRECTIONS[event.key];
      const row = Math.floor(selected / n);
      const col = selected % n;
      const nextRow = (row + dy + n) % n;
      const nextCol = (col + dx + n) % n;
      setSelected(nextRow * n + nextCol);
    }
  };
  return (
    <section className='takuzu-stage takuzu-round' onKeyDown={onKeyDown}>
      <div className='takuzu-round-head'><button type='button' onClick={reset}><RotateCcw size={16} />{t('games.takuzu.restart')}</button><span>{t('games.takuzu.filled')}: {analysis.filled}/{analysis.total}</span><button type='button' onClick={undo} disabled={!history.length}><Undo2 size={16} />{t('games.takuzu.undo')}</button></div>
      <div className='takuzu-board-viewport'>
      <div className='takuzu-board' role='grid' aria-label={t('games.takuzu.board')} style={{ '--takuzu-size': n, '--takuzu-min-width': `${n * 44 + 20}px` }}>
        {grid.map((value, index) => {
          const row = Math.floor(index / n); const col = index % n; const locked = givens[index] >= 0; const bad = analysis.triples.has(index) || analysis.over.has(index) || analysis.duplicates.rows.has(index) || analysis.duplicates.cols.has(index);
          return <button key={index} ref={index === selected ? selectedCell : null} type='button' role='gridcell' tabIndex={index === selected ? 0 : -1} aria-label={t('games.takuzu.cell', { row: row + 1, col: col + 1, state: value < 0 ? t('games.takuzu.empty') : value === 0 ? t('games.takuzu.solar') : t('games.takuzu.lunar') })} className={`takuzu-cell ${value < 0 ? 'is-empty' : value === 0 ? 'is-solar' : 'is-lunar'} ${locked ? 'is-given' : ''} ${bad ? 'is-bad' : ''}`} onFocus={() => setSelected(index)} onClick={() => { setSelected(index); edit(index); }} onContextMenu={(event) => { event.preventDefault(); setSelected(index); edit(index, -1); }}>{value < 0 ? '' : value === 0 ? '☀' : '☾'}</button>;
        })}
      </div>
      </div>
      <div className='takuzu-feedback' aria-live='polite' aria-label={t('games.takuzu.feedback')}>
        <span className={analysis.triples.size ? 'bad' : ''}>{t('games.takuzu.triples')}: {analysis.triples.size ? '!' : '✓'}</span>
        <span className={analysis.over.size ? 'bad' : ''}>{t('games.takuzu.overHalf')}: {analysis.over.size ? '!' : '✓'}</span>
        <span className={analysis.duplicates.rows.size || analysis.duplicates.cols.size ? 'bad' : ''}>{t('games.takuzu.unique')}: {analysis.duplicates.rows.size || analysis.duplicates.cols.size ? '!' : '✓'} ({t('games.takuzu.rows')}/{t('games.takuzu.columns')}, {t('games.takuzu.duplicates')})</span>
      </div>
      <div className='takuzu-counts'><span><SunMark />{t('games.takuzu.dayLabel')} · {t('games.takuzu.dayCount')}: {grid.filter((v) => v === 0).length}</span><span><MoonMark />{t('games.takuzu.moonCount')}: {grid.filter((v) => v === 1).length}</span><span>{t('games.takuzu.remaining')}: {analysis.empty.size}</span></div>
      {result ? <div className='takuzu-result'><Check size={19} />{t('games.takuzu.won')} · {t('games.takuzu.complete')} <button type='button' onClick={onLeave}>{t('games.takuzu.again')}</button></div> : <button type='button' className='takuzu-submit' title={!analysis.solved ? t('games.takuzu.notReady') : ''} disabled={!analysis.solved || busy} onClick={submit}>{busy ? t('games.takuzu.checking') : t('games.takuzu.submit')}</button>}
      {error && <p role='alert'>{error || t('games.takuzu.error')}</p>}
      <p className='takuzu-rule-note'>{t('games.takuzu.ruleNoTriple')} · {t('games.takuzu.ruleBalance')} · {t('games.takuzu.ruleUnique')} · {t('games.takuzu.tooFast')}</p>
    </section>
  );
}

function SunMark() { return <span aria-hidden='true'>☀</span>; }
function MoonMark() { return <span aria-hidden='true'>☾</span>; }
