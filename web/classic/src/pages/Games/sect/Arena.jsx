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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  Award,
  Crown,
  Flag,
  Shield,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList } from '../common/SideBox';
import { gameGet, gamePostOnce } from '../common/api';
import { playSound } from '../common/sound';
import { PhoneOverlay } from '../wendao/Sheet';
import { useWendaoState } from '../wendao/store';
import {
  Bar,
  CostChips,
  ElementTag,
  pillName,
  realmLabel,
  useSectText,
} from './parts';
import ArenaDrillCard from './ArenaDrillCard';
import SectArenaAdvisorPanel from './SectArenaAdvisorPanel';
import {
  arenaCandidates,
  arenaLobbyView,
  arenaPlayerName,
  arenaRoster,
  arenaSeasonView,
  sectArenaAdvisorView,
} from './sect_arena_advisor';
import { ARENA_RANKS, getArenaRank, getArenaRankText } from './text';
import { DuelBoard, byCombatPower, useTeamPicker } from './Tournament';

// 论剑六档段位徽章：按积分映射青铜剑徒至问道绝巅，支持完整卡与紧凑徽标两种模式。
export const ArenaRankBadge = ({ rating, rank, compact = false }) => {
  const { t } = useTranslation();
  const names = getArenaRankText(t);
  const score = Number.isSafeInteger(rating) && rating >= 0 ? rating : null;
  const resolved =
    score === null
      ? ARENA_RANKS.find((r) => r.key === rank?.key)
      : getArenaRank(score);
  if (!resolved) return null;
  const { key, next } = resolved;
  const label = names[key];
  const Icon = key === 'apex' ? Crown : key === 'purple' ? Sparkles : Award;
  if (compact) {
    return (
      <span
        className={`sc-rank-badge is-${key} is-compact`}
        data-testid={`arena-rank-badge-${key}`}
      >
        <Icon size={11} aria-hidden />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <div className={`sc-rank-hero is-${key}`} data-testid='arena-rank-hero'>
      <span className={`sc-rank-badge is-${key}`}>
        <Icon size={15} aria-hidden />
        <strong>{label}</strong>
      </span>
      {score !== null && (
        <div className='sc-rank-hero-meta'>
          <span className='na-tabular-nums'>
            {t('当前积分 {{rating}}', { rating: score })}
          </span>
          <span className='sc-muted na-tabular-nums'>
            {next > 0
              ? t('距下一段位还差 {{n}} 分', { n: next - score })
              : t('已登论剑最高段位')}
          </span>
        </div>
      )}
    </div>
  );
};

// 月度论剑赛季四档里程碑：参战 5 场、胜场 5 场、参战 12 场、赛季峰值 1150+，一键幂等领取。
export const ArenaSeasonTrack = ({ season: summary, busy, onClaim }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const season = useMemo(() => arenaSeasonView(summary), [summary]);
  if (!season) return null;
  const goalTitle = (goal) => {
    if (goal.kind === 'wins') {
      return t('本月胜场 {{target}} 场', { target: goal.target });
    }
    if (goal.kind === 'peak') {
      return t('赛季峰值 {{target}}+', { target: goal.target });
    }
    return t('本月参战 {{target}} 场', { target: goal.target });
  };
  return (
    <section className='sc-season-card' data-testid='arena-season-track'>
      <div className='sc-season-head'>
        <div className='sc-season-title'>
          <Trophy size={15} aria-hidden />
          <strong>
            {t('月度赛季 · {{season}}', { season: season.season })}
          </strong>
        </div>
        <span className='sc-muted sc-season-meta na-tabular-nums'>
          {t('参战 {{battles}} · 胜 {{wins}} · 峰值 {{peak}}', {
            battles: season.battles,
            wins: season.wins,
            peak: season.peak,
          })}
        </span>
      </div>
      <div className='sc-season-list'>
        {season.goals.map((goal) => {
          const ready = goal.reached && goal.claimed === false;
          const { progress } = goal;
          return (
            <div
              key={goal.id}
              data-testid={`arena-season-goal-${goal.id}`}
              className={`sc-season-goal${goal.claimed ? ' is-claimed' : ready ? ' is-ready' : ''}`}
            >
              <div className='sc-season-goal-top'>
                <strong>{goalTitle(goal)}</strong>
                <span className='sc-muted na-tabular-nums'>
                  {progress} / {goal.target}
                </span>
              </div>
              <Bar
                value={progress}
                max={goal.target}
                kind={goal.reached ? 'peak' : ''}
              />
              <div className='sc-season-goal-foot'>
                <div className='sc-season-rewards'>
                  <CostChips cost={goal.reward} sign='+' />
                  {goal.pill && goal.pill_count > 0 && (
                    <span className='sc-chip is-pill'>
                      {pillName(text, goal.pill)} ×{goal.pill_count}
                    </span>
                  )}
                  {goal.rare && goal.rare_count > 0 && (
                    <span className='sc-chip is-pill'>
                      {text.rares?.[goal.rare] || goal.rare} ×{goal.rare_count}
                    </span>
                  )}
                </div>
                <Button
                  size='small'
                  theme={ready ? 'solid' : 'light'}
                  disabled={busy || !ready}
                  onClick={() => onClaim?.(goal.id)}
                >
                  {goal.claimed ? t('已领取') : ready ? t('领取') : t('未达标')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

// 守擂弟子的一行：名字、五行、境界与战力。
const DefenderChip = ({ fighter }) => {
  const { t } = useTranslation();
  const text = useSectText();
  return (
    <span className='sc-defender'>
      <strong>
        {text.name(fighter.name).trim() ||
          (fighter.id ? '#' + fighter.id : '—')}
      </strong>
      {fighter.element !== null && <ElementTag element={fighter.element} />}
      <span className='sc-muted'>
        {fighter.realm !== null && fighter.layer !== null && (
          <>{realmLabel(text, t, fighter.realm, fighter.layer)} · </>
        )}
        {t('战力 {{power}}', { power: fighter.power ?? '—' })}
      </span>
    </span>
  );
};

const ArenaEnd = ({ round, names, dailyRuns, onBack }) => {
  const { t } = useTranslation();
  const tour = round.tournament;
  const detail = round.result?.detail || {};
  const won = tour.wins === tour.rounds;
  let title = t('论剑落败，击败 {{n}} 名守擂弟子', { n: tour.wins });
  if (won) title = t('论剑获胜！');
  else if (detail.abandoned)
    title = t('已认输，击败 {{n}} 名守擂弟子', { n: tour.wins });
  const delta = round.battle?.attacker_delta;
  return (
    <PhoneOverlay open onBack={onBack} className='sc-duel-overlay is-end'>
      <div className={`sc-end ${won ? 'is-won' : 'is-lost'}`}>
        {won ? <Trophy size={44} /> : <Flag size={44} />}
        <h3>{title}</h3>
        <span className='sc-muted'>
          {t('对手：{{name}}', {
            name: arenaPlayerName(names, round.defender),
          })}
          {delta !== undefined &&
            ` · ${t('积分 {{delta}}', { delta: delta > 0 ? `+${delta}` : delta })}`}
        </span>
        <div className='sc-end-gains'>
          {detail.stone > 0 || detail.rep > 0 ? (
            <>
              <span>{t('宗门所得')}</span>
              <CostChips
                cost={{ stone: detail.stone, rep: detail.rep }}
                sign='+'
              />
            </>
          ) : (
            <span className='sc-muted'>
              {t('今天前 {{n}} 次论剑才有声望与灵石，这次只记积分', {
                n: dailyRuns,
              })}
            </span>
          )}
          {detail.pills > 0 && (
            <span className='sc-muted'>
              {t('{{n}} 颗回春丹已放回丹房', { n: detail.pills })}
            </span>
          )}
        </div>
        <Button theme='solid' onClick={onBack}>
          {t('回到论剑')}
        </Button>
      </div>
    </PhoneOverlay>
  );
};

// 论剑大厅：自己的积分与守擂阵容、月度赛季进度、出战弟子、积分相近的对手、论剑榜与最近战报。
const ArenaLobby = ({
  overview,
  sect,
  now,
  busy,
  onDefend,
  onChallenge,
  onClaimSeason,
  loadDrill,
  submitDrill,
  onDrillReconciled,
}) => {
  const { t } = useTranslation();
  const view = sectArenaAdvisorView({ sect, overview, now });
  const { disciples, recoveredAt } = view;
  const all = useMemo(
    () => arenaRoster(disciples).sort(byCombatPower),
    [disciples],
  );
  const home = useMemo(
    () => arenaCandidates(disciples, recoveredAt),
    [disciples, recoveredAt],
  );
  const lineup = overview.me?.lineup;
  const [defense, defensePicker] = useTeamPicker(all, 3, lineup);
  const [team, teamPicker] = useTeamPicker(home, 3);
  const row = overview.me?.row;
  const userName = (id) => arenaPlayerName(overview.names, id);
  const heal = sect?.pills?.heal;
  const pills = Number.isSafeInteger(heal) && heal > 0 ? Math.min(heal, 3) : 0;
  return (
    <div className='sc-arena-lobby'>
      <RuleList
        items={[
          t(
            '设好守擂阵容就会登上论剑榜，别的掌门来挑战时由电脑按你宗门现在的实力代打',
          ),
          t(
            '挑战规则与大比相同：依次打败对方全部守擂弟子才算赢，输一场就结束；赢输按积分高低增减积分',
          ),
          t('每天前 {{n}} 次论剑给宗门声望与灵石；论剑不发游戏币', {
            n: overview.daily_runs ?? '—',
          }),
        ]}
      />
      <ArenaRankBadge
        rating={view.rating}
        rank={overview.me?.rank || overview.rank}
      />
      <div className='sc-arena-me'>
        <span>
          {t('积分')}
          <strong>{row?.rating ?? '-'}</strong>
        </span>
        <span>
          {t('挑战')}
          <strong>
            {row
              ? t('{{wins}} 胜 {{losses}} 负', {
                  wins: row.wins,
                  losses: row.losses,
                })
              : '-'}
          </strong>
        </span>
        <span>
          {t('守擂')}
          <strong>
            {row
              ? t('{{wins}} 胜 {{losses}} 负', {
                  wins: row.defend_wins,
                  losses: row.defend_losses,
                })
              : '-'}
          </strong>
        </span>
        <span>
          {t('守擂战力')}
          <strong>{row?.power || '-'}</strong>
        </span>
      </div>

      <ArenaDrillCard
        key={Number.isFinite(now) ? Math.floor(now / 86400) : 0}
        busy={busy}
        load={loadDrill}
        submit={submitDrill}
        onReconciled={onDrillReconciled}
      />
      <ArenaSeasonTrack
        season={overview.season}
        busy={busy}
        onClaim={onClaimSeason}
      />

      <h4 className='sc-heading'>
        <Shield size={15} />
        {t('守擂阵容 {{n}} / 3', { n: defense.length })}
        <span className='sc-muted'>
          {t(
            '按选择的顺序由虚影守擂，不占用实际弟子；外出、驻守或受伤也可设防',
          )}
        </span>
      </h4>
      {defensePicker}
      <div className='sc-building-foot'>
        <span className='sc-spacer' />
        <Button
          size='small'
          theme='solid'
          disabled={busy || defense.length === 0}
          onClick={() => onDefend(defense)}
        >
          {lineup?.length ? t('更新守擂阵容') : t('设为守擂阵容')}
        </Button>
      </div>

      <h4 className='sc-heading'>
        <Swords size={15} />
        {t('出战弟子 {{n}} / {{size}}', { n: team.length, size: 3 })}
        <span className='sc-muted'>
          {t('随身带 {{n}} 颗回春丹', { n: pills })}
        </span>
      </h4>
      {home.length === 0 ? (
        <p className='sc-hint'>
          {t('宗门里没有能出战的弟子：都在外历练或受了伤')}
        </p>
      ) : (
        teamPicker
      )}

      <SectArenaAdvisorPanel {...view} />
      <h4 className='sc-heading'>{t('对手')}</h4>
      {overview.opponents.length === 0 && (
        <p className='sc-muted'>{t('还没有别的宗门设好守擂阵容')}</p>
      )}
      <div className='sc-mission-list'>
        {overview.opponents.map(({ row: opponent, defenders }) => (
          <div key={opponent.user_id} className='sc-mission sc-opponent'>
            <div className='sc-mission-head'>
              <strong>{userName(opponent.user_id)}</strong>
              <ArenaRankBadge rating={opponent.rating} compact />
              <span className='sc-muted na-tabular-nums'>
                {t('积分 {{rating}}', { rating: opponent.rating ?? '—' })} ·{' '}
                {t('守擂战力 {{power}}', {
                  power: defenders.every((f) => f.power !== null)
                    ? defenders.reduce((sum, f) => sum + f.power, 0)
                    : '—',
                })}
              </span>
              <span className='sc-spacer' />
              <Button
                size='small'
                theme='solid'
                disabled={busy || team.length === 0}
                onClick={() => onChallenge(opponent.user_id, team)}
              >
                {t('挑战')}
              </Button>
            </div>
            <div className='sc-defenders'>
              {defenders.map((f, index) => (
                <DefenderChip key={index} fighter={f} />
              ))}
            </div>
          </div>
        ))}
      </div>

      <h4 className='sc-heading'>{t('论剑榜')}</h4>
      <ol className='sc-ladder'>
        {overview.top.map((entry, index) => (
          <li
            key={entry.user_id}
            className={entry.user_id === overview.self ? 'is-me' : ''}
          >
            <span className='sc-ladder-who'>
              <span className='sc-ladder-rank'>{index + 1}</span>
              <strong>{userName(entry.user_id)}</strong>
              <ArenaRankBadge rating={entry.rating} compact />
            </span>
            <span className='sc-spacer' />
            <span className='sc-muted sc-ladder-meta na-tabular-nums'>
              {t('挑战 {{wins}} 胜', { wins: entry.wins })} ·{' '}
              {t('守擂 {{wins}} 胜', { wins: entry.defend_wins })}
            </span>
            <strong className='na-tabular-nums'>{entry.rating}</strong>
          </li>
        ))}
      </ol>

      {overview.battles.length > 0 && (
        <>
          <h4 className='sc-heading'>{t('最近战报')}</h4>
          <ul className='sc-log'>
            {overview.battles.map((battle) => {
              const attacking = battle.attacker === overview.self;
              const won = attacking ? battle.win : !battle.win;
              const delta = attacking
                ? battle.attacker_delta
                : battle.defender_delta;
              return (
                <li key={battle.id}>
                  {attacking
                    ? t('挑战 {{name}}：{{result}}', {
                        name: userName(battle.defender),
                        result: won ? t('胜') : t('负'),
                      })
                    : t('{{name}} 来挑战：{{result}}', {
                        name: userName(battle.attacker),
                        result: won ? t('守住了') : t('失守'),
                      })}
                  <span className='sc-muted na-tabular-nums'>
                    {' '}
                    {t('积分 {{delta}}', {
                      delta: delta > 0 ? `+${delta}` : delta,
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};

// 论剑页。round 是进行中或刚结束的一场挑战，由宗门页保管(打开页面时读出进行中的一场)。
const Arena = ({
  sect,
  now,
  busy,
  post,
  round,
  setRound,
  onSettled,
  error,
  onClearError,
}) => {
  const { t } = useTranslation();
  const shell = useWendaoState();
  const [overview, setOverview] = useState(null);
  const [retryAction, setRetryAction] = useState(null);

  const load = useCallback(async () => {
    const response = await gameGet('/api/game/wendao/sect/arena', t);
    if (response.data) setOverview(arenaLobbyView(response.data));
  }, [t]);
  useEffect(() => {
    load();
  }, [load]);

  const syncTravelHero = shell?.syncTravelHero;
  const loadDrill = useCallback(
    async (signal) => {
      const response = await gameGet('/api/game/wendao/arena-drill', t, {
        signal,
      });
      return response.data;
    },
    [t],
  );
  const submitDrill = useCallback(
    (action, body) =>
      post(`/api/game/wendao/arena-drill/${action}`, body, gamePostOnce),
    [post],
  );
  const onDrillReconciled = useCallback(
    (settled) => {
      onClearError?.();
      if (settled) {
        onSettled?.();
        syncTravelHero?.();
      }
    },
    [onClearError, onSettled, syncTravelHero],
  );

  const defend = async (team) => {
    const data = await post('/api/game/wendao/sect/arena/defense', { team });
    if (data) load();
  };

  const claimSeason = async (goal) => {
    const data = await post(
      '/api/game/wendao/sect/arena/season/claim',
      { goal },
      gamePostOnce,
    );
    if (!data) return;
    if (data.season) {
      setOverview((prev) => (prev ? { ...prev, season: data.season } : prev));
    }
    if (data.sect) {
      shell?.patchState?.({ sect: data.sect });
    }
    playSound('win');
    onSettled?.();
  };

  const challenge = async (opponent, team) => {
    setRetryAction(null);
    const data = await post('/api/game/wendao/sect/arena/start', {
      opponent,
      team,
    });
    if (!data) return;
    setRound(data);
    onSettled();
  };

  const move = async (action, index = 0) => {
    if (!round || round.status !== 'playing') return;
    setRetryAction(null);
    const data = await post('/api/game/wendao/sect/arena/action', {
      session_id: round.session_id,
      version: round.version,
      action,
      index,
    });
    if (!data) {
      const response = await gameGet(
        `/api/game/wendao/sect/arena/battle?session_id=${round.session_id}`,
        t,
      );
      const latest = response.data?.session;
      if (latest) {
        setRound(latest);
        if (latest.status === 'finished') {
          onSettled(latest);
          load();
          return;
        }
      }
      setRetryAction({ action, index });
      return;
    }
    setRound(data);
    if (data.result) {
      onSettled(data);
      load();
    }
  };

  if (!overview) return null;
  const names = overview.names || {};
  if (round?.status === 'finished') {
    return (
      <ArenaEnd
        round={round}
        names={names}
        dailyRuns={overview.daily_runs ?? '—'}
        onBack={() => {
          setRound(null);
          setRetryAction(null);
          onClearError?.();
        }}
      />
    );
  }
  if (round) {
    const tour = round.tournament;
    return (
      <DuelBoard
        tour={tour}
        busy={busy}
        onMove={move}
        title={t('论剑 · 第 {{round}} / {{rounds}} 名守擂弟子', {
          round: Math.min(tour.round + 1, tour.rounds),
          rounds: tour.rounds,
        })}
        abandonContent={t('认输后这场论剑按落败计算积分。')}
        opponentLabel={arenaPlayerName(names, round.defender)}
        error={error}
        onRetry={
          retryAction ? () => move(retryAction.action, retryAction.index) : null
        }
      />
    );
  }
  return (
    <ArenaLobby
      key={overview.me?.lineup?.join(',') || 'none'}
      overview={overview}
      sect={sect}
      now={now}
      busy={busy}
      onDefend={defend}
      onChallenge={challenge}
      onClaimSeason={claimSeason}
      loadDrill={loadDrill}
      submitDrill={submitDrill}
      onDrillReconciled={onDrillReconciled}
    />
  );
};

export default Arena;
