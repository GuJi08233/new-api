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

import React, { useMemo, useState } from 'react';
import { Button, Checkbox } from '@douyinfe/semi-ui';
import { BookOpen, Flag, Shield, Swords, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList, StageMessage } from '../common/SideBox';
import { PlayTurnstile } from '../common/usePlayTurnstile';
import { skillResultMessage } from '../common/skill';
import { useWendaoConfirm } from '../wendao/confirm';
import { PhoneOverlay } from '../wendao/Sheet';
import { useWendao } from '../wendao/store';
import TournamentAdvisorPanel from './TournamentAdvisorPanel';
import {
  SPELL_QI,
  TOURNAMENT_ROUNDS,
  tournamentBoardView,
  tournamentAdvisorView,
  tournamentCandidates,
  tournamentName,
} from './tournament_advisor';
import { MOVES, getIntentText } from './text';
import {
  Bar,
  CostChips,
  ElementTag,
  moveName,
  realmLabel,
  useSectText,
} from './parts';

const EdgeTag = ({ edge }) => {
  const { t } = useTranslation();
  if (edge === 1)
    return <span className='sc-edge is-good'>{t('五行相克')}</span>;
  if (edge === -1) return <span className='sc-edge is-bad'>{t('被克制')}</span>;
  return null;
};

const QiPips = ({ qi }) => {
  const { t } = useTranslation();
  return (
    <span className='sc-qi' role='img' aria-label={`${t('灵力')} ${qi ?? '—'}`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < qi ? 'is-on' : ''} />
      ))}
    </span>
  );
};

function fighterName(text, fighter) {
  return (
    text.name(tournamentName(fighter.name)).trim() ||
    (fighter.id ? `#${fighter.id}` : '—')
  );
}

function fighterStats(text, t, fighter) {
  const { realm, layer } = fighter;
  const power = fighter.combat_power ?? fighter.power;
  const stats = [];
  if (
    Number.isSafeInteger(realm) &&
    text.realms[realm] &&
    Number.isSafeInteger(layer) &&
    layer > 0
  )
    stats.push(realmLabel(text, t, realm, layer));
  if (Number.isSafeInteger(power) && power > 0)
    stats.push(t('战力 {{power}}', { power }));
  return stats.join(' · ');
}

// 斗法双方的一侧。hit 是这一回合受到的伤害，heal 是回复的生命：每回合换一个 key，飘字与受击抖动都重新播放。
const FighterPanel = ({ fighter, side, sectName, hit, heal, turnKey }) => {
  const { t } = useTranslation();
  const text = useSectText();
  return (
    <div
      key={`${side}-${turnKey}`}
      className={`sc-fighter is-${side}${hit > 0 ? ' is-hit' : ''}`}
    >
      <div className='sc-fighter-top'>
        <div className='sc-disciple-head'>
          <strong>{fighterName(text, fighter)}</strong>
          {fighter.element != null && <ElementTag element={fighter.element} />}
          {sectName && <span className='sc-muted'>{sectName}</span>}
        </div>
        <QiPips qi={fighter.qi} />
      </div>
      <span className='sc-muted'>{fighterStats(text, t, fighter)}</span>
      <div className='sc-fighter-hp'>
        <Bar value={fighter.hp ?? 0} max={fighter.max_hp} kind='hp' />
        <span className='na-tabular-nums'>
          {fighter.hp ?? '—'} / {fighter.max_hp ?? '—'}
        </span>
      </div>
      {hit > 0 && <span className='sc-pop is-hit'>-{hit}</span>}
      {heal > 0 && <span className='sc-pop is-heal'>+{heal}</span>}
    </div>
  );
};

// 上一回合的经过写成一两句话。
function turnSummary(last, dealt, taken, text, t) {
  const parts = [
    t('你使出{{mine}}，对手使出{{theirs}}', {
      mine: moveName(text, last.mine),
      theirs: moveName(text, last.theirs),
    }),
  ];
  if (dealt > 0) parts.push(t('造成 {{n}} 伤害', { n: dealt }));
  if (taken > 0) parts.push(t('受到 {{n}} 伤害', { n: taken }));
  if (last.healed > 0) parts.push(t('回复 {{n}} 生命', { n: last.healed }));
  if (last.counter > 0) parts.push(t('护体反震 {{n}}', { n: last.counter }));
  return parts.join(t('，'));
}

export const Duel = ({ tour, busy, onMove, opponentLabel }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const intents = getIntentText(t);
  const me = tour.fighters[tour.current];
  const opponent = tour.opponent;
  const last = tour.last;
  const dealt = (last?.dealt ?? 0) + (last?.counter ?? 0);
  const taken = (last?.taken ?? 0) + (last?.struck ?? 0);
  const turnKey = tour.turn;
  const disabled = (move) => {
    if (busy) return true;
    if (move === 'spell') return me.qi < SPELL_QI;
    if (move === 'pill')
      return tour.pills <= 0 || (me.max_hp != null && me.hp >= me.max_hp);
    return false;
  };
  return (
    <div className='sc-duel'>
      <div className='sc-arena'>
        <FighterPanel
          fighter={opponent}
          side='them'
          sectName={opponentLabel ?? text.sects[opponent.sect]}
          hit={dealt}
          turnKey={turnKey}
        />
        <div className='sc-versus'>
          <Swords size={16} aria-hidden />
          <EdgeTag edge={tour.edges[tour.current]} />
          <span className='sc-muted na-tabular-nums'>
            {t('第 {{turn}} / {{turns}} 回合', {
              turn: tour.turn + 1,
              turns: tour.turns,
            })}
          </span>
        </div>
        <div className={`sc-intent is-${tour.intent}`}>
          <Shield size={15} aria-hidden />
          <span>
            {t('对手下一招')}：<strong>{moveName(text, tour.intent)}</strong>
            {intents[tour.intent] && ` · ${intents[tour.intent]}`}
          </span>
        </div>
        {last && (
          <p className='sc-turn-log'>
            {turnSummary(last, dealt, taken, text, t)}
          </p>
        )}
        <FighterPanel
          fighter={me}
          side='me'
          hit={taken}
          heal={last?.healed || 0}
          turnKey={turnKey}
        />
      </div>
      <div className='sc-moves'>
        {MOVES.map((move) => (
          <button
            type='button'
            key={move}
            className={`sc-move is-${move}`}
            disabled={disabled(move)}
            onClick={() => onMove(move)}
          >
            <strong>
              {moveName(text, move)}
              {move === 'pill' && ` × ${tour.pills ?? '—'}`}
            </strong>
            <span>{text.moves[move]?.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export const Pick = ({ tour, busy, onMove, opponentLabel }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const opponent = tour.opponent;
  return (
    <div className='sc-pick'>
      {tour.wins > 0 && (
        <StageMessage kind='win'>
          {t('已连胜 {{n}} 场，休整一下，派人迎战下一位对手', { n: tour.wins })}
        </StageMessage>
      )}
      <div className='sc-fighter is-them is-preview'>
        <span className='sc-muted'>
          {t('第 {{round}} 轮对手', { round: tour.round + 1 })} ·{' '}
          {opponentLabel ?? text.sects[opponent.sect]}
        </span>
        <div className='sc-disciple-head'>
          <strong>{fighterName(text, opponent)}</strong>
          {opponent.element != null && (
            <ElementTag element={opponent.element} />
          )}
        </div>
        <span className='sc-muted'>{fighterStats(text, t, opponent)}</span>
      </div>
      <h4 className='sc-heading'>{t('派谁上场')}</h4>
      <div className='sc-mission-list'>
        {tour.fighters.map(
          (f, index) =>
            f && (
              <button
                type='button'
                key={index}
                className='sc-pick-fighter'
                disabled={busy || f.hp <= 0}
                onClick={() => onMove('pick', index)}
              >
                <span className='sc-disciple-head'>
                  <strong>{fighterName(text, f)}</strong>
                  {f.element != null && <ElementTag element={f.element} />}
                  <EdgeTag edge={tour.edges[index]} />
                  {f.power != null && (
                    <span className='sc-power'>
                      {t('战力 {{power}}', { power: f.power })}
                    </span>
                  )}
                </span>
                <span className='sc-fighter-hp'>
                  <Bar value={f.hp ?? 0} max={f.max_hp} kind='hp' />
                  <span className='na-tabular-nums'>
                    {f.hp <= 0
                      ? t('已无力再战')
                      : `${f.hp ?? '—'} / ${f.max_hp ?? '—'}`}
                  </span>
                </span>
              </button>
            ),
        )}
      </div>
    </div>
  );
};

const EndScreen = ({ round, symbol, onBack }) => {
  const { t } = useTranslation();
  const tour = round.tournament ?? {};
  const result = round.result;
  const detail = result?.detail ?? {};
  const tiers = result?.rule?.tiers;
  const message =
    result &&
    Number.isFinite(result.reward ?? 0) &&
    Number.isFinite(result.score ?? 0) &&
    (tiers == null ||
      (Array.isArray(tiers) &&
        tiers.every(
          (tier) =>
            Number.isFinite(tier?.score) && Number.isFinite(tier?.coins),
        ))) &&
    skillResultMessage(result, t, symbol ?? '');
  const score = tour.wins ?? detail.wins;
  const wins =
    Number.isSafeInteger(score) && score >= 0 && score <= TOURNAMENT_ROUNDS
      ? score
      : null;
  const stone =
    Number.isSafeInteger(detail.stone) && detail.stone > 0 ? detail.stone : 0;
  const rep =
    Number.isSafeInteger(detail.rep) && detail.rep > 0 ? detail.rep : 0;
  let title = t('games.wendao.tournamentAdvisor.over');
  if (wins !== null) {
    if (wins === TOURNAMENT_ROUNDS) title = t('五战全胜，大比夺魁！');
    else if (detail.abandoned) title = t('已认输，连胜 {{n}} 场', { n: wins });
    else if (wins === 0) title = t('首轮落败');
    else title = t('连胜 {{n}} 场', { n: wins });
  }
  return (
    <PhoneOverlay
      open
      onBack={onBack}
      ariaLabel={title}
      className='sc-duel-overlay is-end'
    >
      <div className={`sc-end ${wins >= 3 ? 'is-won' : 'is-lost'}`}>
        {wins >= 3 ? <Trophy size={44} /> : <Flag size={44} />}
        <h3>{title}</h3>
        {message && (
          <StageMessage kind={message.kind} note={message.note}>
            {message.text}
          </StageMessage>
        )}
        <div className='sc-end-gains'>
          {stone || rep ? (
            <>
              <span>{t('宗门所得')}</span>
              <CostChips cost={{ stone, rep }} sign='+' />
            </>
          ) : detail.stone === 0 && detail.rep === 0 ? (
            <span className='sc-muted'>
              {t('今天前三次大比才有声望与灵石，这次只记战绩')}
            </span>
          ) : null}
          {Number.isSafeInteger(detail.pills) && detail.pills > 0 && (
            <span className='sc-muted'>
              {t('{{n}} 颗回春丹已放回丹房', { n: detail.pills })}
            </span>
          )}
        </div>
        <Button theme='solid' onClick={onBack}>
          {t('回到宗门')}
        </Button>
      </div>
    </PhoneOverlay>
  );
};

const combatPower = (d) => d.combat_power ?? d.power;
export const byCombatPower = (a, b) => combatPower(b) - combatPower(a);

// 选出战弟子：candidates 是能选的弟子(按战力从高到低)，最多选 size 名。返回 [选中的编号, 勾选列表]。
export function useTeamPicker(candidates, size, initial) {
  const { t } = useTranslation();
  const text = useSectText();
  const [team, setTeam] = useState(
    () => initial || candidates.slice(0, size).map((d) => d.id),
  );
  // A refreshed roster may remove a selected disciple or shrink the team.
  // Only visible selections occupy slots, including during batched toggles.
  const available = (ids) =>
    ids.filter((id) => candidates.some((d) => d.id === id)).slice(0, size);
  const chosen = available(team);
  const toggle = (id) =>
    setTeam((previous) => {
      const current = available(previous);
      if (current.includes(id)) return current.filter((x) => x !== id);
      return current.length < size ? [...current, id] : current;
    });
  const list = (
    <div className='sc-picker'>
      {candidates.map((d) => (
        <Checkbox
          key={d.id}
          checked={chosen.includes(d.id)}
          onChange={() => toggle(d.id)}
        >
          <span className='sc-pick-name'>
            {fighterName(text, d)}
            {Number.isSafeInteger(d.element) && (
              <ElementTag element={d.element} />
            )}
            <span className='sc-muted'>{fighterStats(text, t, d)}</span>
          </span>
        </Checkbox>
      ))}
    </div>
  );
  return [chosen, list];
}

// 宗门里能出战的弟子(不在外历练、没受伤)，按战力从高到低。
export function useHomeDisciples(sect, now) {
  return useMemo(
    () =>
      sect.disciples
        .filter((d) => !d.mission && !d.outpost && d.injured <= now)
        .sort(byCombatPower),
    // 只在弟子名单变了时重新排序，倒计时每秒刷新不影响勾选。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sect.disciples],
  );
}

// 报名：选出战的弟子(默认战力最高的几名)，带上回春丹。
const Signup = ({ info, sect, now, busy, turnstile, onStart }) => {
  const { t } = useTranslation();
  const shell = useWendao();
  const { rounds, dailyRewardRuns, ...view } = tournamentAdvisorView({
    sect,
    rules: info?.tournament,
    now,
  });
  const { disciples, recoveredAt, teamSize: size } = view;
  const home = useMemo(
    () => tournamentCandidates(disciples, recoveredAt),
    [disciples, recoveredAt],
  );
  const [chosen, picker] = useTeamPicker(home, size);
  const pills = Math.min(view.stock, view.pouch);
  return (
    <div className='sc-signup'>
      <RuleList
        items={[
          t(
            '带最多 {{size}} 名弟子打 {{rounds}} 轮擂台，每轮派其中一名上场，输一场就结束；成绩是连胜场数',
            {
              size,
              rounds,
            },
          ),
          t(
            '对手的下一招会提前亮出来：蓄力之后必是重击，护体能挡；对手护体时用法术或调息',
          ),
          t(
            '五行相克伤害 ×1.3，被克 ×0.8；弟子的伤带到下一轮，每赢一轮全员回复 5% 生命',
          ),
          t('每天前 {{n}} 次大比按连胜场数给宗门声望与灵石', {
            n: dailyRewardRuns,
          }),
        ]}
      />
      <TournamentAdvisorPanel {...view} />
      <h4 className='sc-heading'>
        {t('出战弟子 {{n}} / {{size}}', { n: chosen.length, size })}
        {shell?.inPhoneShell && shell?.openSheet && (
          <>
            <span className='sc-spacer' />
            <Button
              size='small'
              theme='borderless'
              icon={<BookOpen size={14} />}
              onClick={() => shell.openSheet('rules')}
            >
              {t('玩法说明')}
            </Button>
          </>
        )}
      </h4>
      {home.length === 0 && (
        <p className='sc-hint'>
          {t('宗门里没有能出战的弟子：都在外历练、下院驻守或受了伤')}
        </p>
      )}
      {picker}
      <div className='sc-building-foot'>
        <span className='sc-muted'>
          {t('随身带 {{n}} 颗回春丹', { n: pills })}
        </span>
        <span className='sc-spacer' />
        <Button
          theme='solid'
          size='large'
          loading={busy}
          disabled={chosen.length === 0 || !turnstile?.ready}
          onClick={() => onStart(chosen)}
        >
          {t('报名大比')}
        </Button>
      </div>
      {turnstile && <PlayTurnstile turnstile={turnstile} />}
    </div>
  );
};

const Tournament = ({
  info,
  sect,
  now,
  round,
  busy,
  turnstile,
  onStart,
  onMove,
  onBack,
  error,
  onRetry,
}) => {
  const { t } = useTranslation();
  const snapshot = round?.tournament;
  const tour = useMemo(() => tournamentBoardView(snapshot), [snapshot]);
  if (round?.status === 'finished' || snapshot?.phase === 'over') {
    return <EndScreen round={round} symbol={info?.symbol} onBack={onBack} />;
  }
  if (!round) {
    return (
      <Signup
        info={info}
        sect={sect}
        now={now}
        busy={busy}
        turnstile={turnstile}
        onStart={onStart}
      />
    );
  }
  return (
    <DuelBoard
      tour={tour}
      busy={busy}
      onMove={onMove}
      title={
        tour
          ? t('宗门大比 · 第 {{round}} / {{rounds}} 轮', {
              round: Math.min(tour.round + 1, tour.rounds),
              rounds: tour.rounds,
            })
          : t('问道 · 宗门大比')
      }
      abandonContent={t('认输后按已经连胜的场数结算。')}
      error={error}
      onRetry={onRetry}
    >
      {snapshot != null && (
        <TournamentAdvisorPanel
          {...tournamentAdvisorView({ tour: snapshot })}
        />
      )}
    </DuelBoard>
  );
};

// 进行中的一场斗法：竖屏沉浸式擂台（标题与每轮进度、认输、规则抽屉与 503 重试，以及选人上场或出招）。
// opponentLabel 是对手名字上方的一行(大比是门派名)。
export const DuelBoard = ({
  children,
  tour,
  busy,
  onMove,
  title,
  abandonContent,
  opponentLabel,
  error,
  onRetry,
}) => {
  const { t } = useTranslation();
  const confirm = useWendaoConfirm();
  const shell = useWendao();
  const confirmAbandon = () =>
    confirm({
      title: t('认输'),
      content: abandonContent,
      okType: 'danger',
      onOk: () => onMove('abandon'),
    });
  return (
    <PhoneOverlay
      open
      lockCombat
      onBack={confirmAbandon}
      ariaLabel={title}
      className='sc-duel-overlay'
    >
      <div className='sc-tournament'>
        <div className='sc-tour-head'>
          <div className='sc-tour-head-main'>
            <strong>{title}</strong>
            <span className='sc-rounds'>
              {Array.from({ length: tour?.rounds }, (_, i) => (
                <span
                  key={i}
                  className={
                    i < tour.wins ? 'is-won' : i === tour.round ? 'is-now' : ''
                  }
                />
              ))}
            </span>
          </div>
          <div className='sc-tour-head-actions'>
            {shell?.inPhoneShell && shell?.openSheet && (
              <Button
                size='small'
                theme='borderless'
                type='tertiary'
                aria-label={t('玩法说明')}
                icon={<BookOpen size={14} />}
                onClick={() => shell.openSheet('rules')}
              />
            )}
            <Button
              size='small'
              type='danger'
              disabled={busy}
              onClick={confirmAbandon}
            >
              {t('认输')}
            </Button>
          </div>
        </div>
        {error && (
          <div className='sc-duel-error' role='alert'>
            <span>{error}</span>
            {onRetry && (
              <Button
                size='small'
                theme='solid'
                disabled={busy}
                onClick={onRetry}
              >
                {t('重试')}
              </Button>
            )}
          </div>
        )}
        <div className='sc-tour-body'>
          {children}
          {!tour ? (
            <p className='sc-hint'>
              {t('games.wendao.tournamentAdvisor.missing')}
            </p>
          ) : tour.phase === 'pick' ? (
            <Pick
              tour={tour}
              busy={busy}
              onMove={onMove}
              opponentLabel={opponentLabel}
            />
          ) : (
            <Duel
              tour={tour}
              busy={busy}
              onMove={onMove}
              opponentLabel={opponentLabel}
            />
          )}
        </div>
      </div>
    </PhoneOverlay>
  );
};

export default Tournament;
