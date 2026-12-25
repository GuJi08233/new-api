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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { timestamp2string } from '../../../helpers';
import BetInput from '../common/BetInput';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  formatCoins,
  gameGet,
  gamePost,
  percent,
  signed,
  toCoinCents,
} from '../common/api';
import { useGameInfo } from '../common/useGameInfo';
import { useVisiblePolling } from '../common/useVisiblePolling';
import { useWagerShortcut } from '../common/wager';
import {
  announceWin,
  celebrate,
  spawnBurst,
  triggerScreenShake,
} from '../common/effects';
import { recordGameResult } from '../common/gameAchievements';
import { FLAGSHIP_ART } from '../common/gameArt';
import { playSound } from '../common/sound';
import './jackpot.css';

// 页面每隔这么久刷新一次奖池；开奖由服务端在刷新时完成。
const POLL_MS = 2000;
const MIN_BET = 0.01;
// 开奖时指针转这么久(与 jackpot.css 里 .jackpot-pointer 的过渡时长一致)、至少转这么多圈，停在抽中的奖券上才公布赢家。
const SPIN_MS = 3600;
const SPIN_TURNS = 4;
// 指针停下后展示开奖结果，时间到就切回当前奖池（包括空池）。
const DRAW_SHOW_MS = 8000;
const RING_RADIUS = 80;
const RING_WIDTH = 22;
// 玩家的颜色依次取用，自己永远是主色；这几种颜色都和主色(蓝)分得清。
const PLAYER_COLORS = [
  '#f59e0b',
  '#10b981',
  '#ec4899',
  '#8b5cf6',
  '#ef4444',
  '#14b8a6',
  '#f97316',
  '#84cc16',
];

// 从正上方起顺时针转过 degrees 度、离圆心 radius 处的坐标。
function polar(radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [radius * Math.sin(radians), -radius * Math.cos(radians)];
}

// 圆环上从 from 度到 to 度的一段。
function arcPath(from, to) {
  const outer = RING_RADIUS + RING_WIDTH / 2;
  const inner = RING_RADIUS - RING_WIDTH / 2;
  const large = to - from > 180 ? 1 : 0;
  const [x1, y1] = polar(outer, from);
  const [x2, y2] = polar(outer, to);
  const [x3, y3] = polar(inner, to);
  const [x4, y4] = polar(inner, from);
  return `M${x1} ${y1}A${outer} ${outer} 0 ${large} 1 ${x2} ${y2}L${x3} ${y3}A${inner} ${inner} 0 ${large} 0 ${x4} ${y4}Z`;
}

// 奖池里每位玩家占的一段，按投入先后从正上方顺时针排开，占的角度就是中奖概率。
function playerArcs(players, pot) {
  let start = 0;
  let colorIndex = 0;
  return players.map((player) => {
    const sweep = pot > 0 ? (player.amount / pot) * 360 : 0;
    const arc = {
      ...player,
      from: start,
      to: start + sweep,
      color: player.own
        ? 'var(--semi-color-primary)'
        : PLAYER_COLORS[colorIndex++ % PLAYER_COLORS.length],
    };
    start += sweep;
    return arc;
  });
}

const Jackpot = () => {
  const { t } = useTranslation();
  const { loading, unavailable, info, setInfo } = useGameInfo('jackpot');
  const [amount, setAmount] = useState(1);
  const [entering, setEntering] = useState(false);
  const enteringRef = useRef(false);
  const aliveRef = useRef(true);
  const pollingRef = useRef(false);
  const epochRef = useRef(0);
  const [message, setMessage] = useState(null);
  // 上一次看到的一轮：它开奖之后在最近开奖里找到它，公布赢家。
  const lastRoundRef = useRef(null);
  const [drawn, setDrawn] = useState(null);
  // 指针转完、已经公布赢家的那一轮；指针转动时赢家、余额和最近开奖都先不更新，免得剧透。
  const [revealedId, setRevealedId] = useState(null);
  const [pointerAngle, setPointerAngle] = useState(0);
  // 指针转动期间页面上显示的还是开奖前的信息(余额、今日输赢、最近开奖)。
  const shownInfoRef = useRef(null);
  // 本地时钟与服务器时钟之差，倒计时按服务器时间算。
  const offsetRef = useRef(0);
  const [now, setNow] = useState(() => Date.now() / 1000);

  const apply = useCallback(
    (data) => {
      offsetRef.current = data.server_time - Date.now() / 1000;
      const last = lastRoundRef.current;
      // 空池的轮号为 0。换轮时丢弃旧金额，避免剩余额度放宽后恢复大额投入。
      if ((last?.id ?? 0) !== (data.round?.id ?? 0)) {
        setAmount(MIN_BET);
      }
      if (last && data.round?.id !== last.id) {
        const result = (data.recent || []).find((item) => item.id === last.id);
        if (result) {
          // 开奖之后"已投入"的提示过时了，换成开奖结果。按开奖时每位玩家的投入画奖池(exact)，指针停在抽中的奖券上；
          // 错过了好几轮、拿不到那一轮的投入时，只能按上一次看到的奖池画，不画指针。
          setDrawn({
            ...result,
            players: result.stakes || last.players,
            exact: !!result.stakes,
          });
          setMessage(null);
        }
      }
      lastRoundRef.current = data.round?.pot > 0 ? data.round : null;
      setInfo(data);
    },
    [setInfo],
  );

  // 拿到信息之后定时刷新，开奖、别人的投入都靠它看到；页面在后台时不刷新。
  const poll = useCallback(async () => {
    if (pollingRef.current || enteringRef.current) return;
    pollingRef.current = true;
    const epoch = epochRef.current;
    try {
      const response = await gameGet('/api/game/jackpot', t);
      if (response.data && epoch === epochRef.current) apply(response.data);
    } finally {
      pollingRef.current = false;
    }
  }, [apply, t]);
  useVisiblePolling(poll, POLL_MS, !!info);

  useEffect(() => {
    if (info && !lastRoundRef.current && info.round?.pot > 0) {
      lastRoundRef.current = info.round;
      offsetRef.current = info.server_time - Date.now() / 1000;
    }
  }, [info]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const hasDeadline = !!info?.round?.deadline;
  useEffect(() => {
    if (!hasDeadline) return undefined;
    setNow(Date.now() / 1000);
    const timer = setInterval(() => setNow(Date.now() / 1000), 250);
    return () => clearInterval(timer);
  }, [hasDeadline]);

  const symbol = info?.symbol || '';
  const rule = info?.rule || {};
  const round = info?.round;
  const roundId = round?.id ?? 0;
  const shownRoundId = drawn?.id ?? roundId;
  const revealed = !!drawn && revealedId === drawn.id;
  const pot = round?.pot || 0;
  const players = round?.players || [];
  const mine = round?.mine || 0;
  // 投入最多两位小数，按分相减免得浮点误差。
  const room = Math.max(toCoinCents(rule.max_bet) - toCoinCents(mine), 0) / 100;
  const maxStake = Math.max(room, MIN_BET);
  const stake = Math.min(Math.max(amount, MIN_BET), maxStake);
  const serverNow = now + offsetRef.current;
  const secondsLeft = round?.deadline
    ? Math.max(Math.ceil(round.deadline - serverNow), 0)
    : null;
  const closing = secondsLeft === 0;
  const entryDisabled =
    !info ||
    info.enabled === false ||
    entering ||
    closing ||
    (drawn && !revealed) ||
    shownRoundId !== roundId ||
    room < MIN_BET;
  const canEnter = !entryDisabled && stake <= room && stake <= info.balance;

  const enter = async () => {
    if (enteringRef.current || !canEnter) return;
    const entry = { amount: stake, round_id: roundId };
    enteringRef.current = true;
    epochRef.current += 1;
    setEntering(true);
    setMessage(null);
    playSound('chip');
    const response = await gamePost('/api/game/jackpot/enter', entry, t);
    if (response.error) {
      const refreshed = await gameGet('/api/game/jackpot', t);
      if (aliveRef.current && refreshed.data) apply(refreshed.data);
    }
    enteringRef.current = false;
    if (!aliveRef.current) return;
    setEntering(false);
    if (response.error) {
      setMessage({ kind: 'error', text: response.error });
      return;
    }
    setMessage({
      kind: 'win',
      text: t('已投入 {{amount}} {{symbol}}', {
        amount: formatCoins(entry.amount),
        symbol,
      }),
    });
    apply(response.data);
  };

  useWagerShortcut(enter, canEnter);

  const arcs = playerArcs(players, pot);
  const drawnArcs = drawn ? playerArcs(drawn.players || [], drawn.pot) : [];
  // 开奖后指针停在抽中的那张奖券上：奖券按玩家第一次投入的先后编号(每个最小单位一张，ticket 写成币数)，和奖池里每位玩家的
  // 一段一一对应。
  const pointer =
    drawn?.exact && drawn.pot > 0 ? (drawn.ticket / drawn.pot) * 360 : null;
  const shownArcs = drawn ? drawnArcs : arcs;
  if (!drawn || revealed) shownInfoRef.current = info;
  const shownInfo = shownInfoRef.current || info;

  // 开奖后指针从正上方转 SPIN_TURNS 圈多，减速停在服务端抽中的奖券上，停稳后再公布。拿不到那一轮的投入(没有指针)时直接公布。
  useEffect(() => {
    if (!drawn) return undefined;
    if (pointer === null) {
      setRevealedId(drawn.id);
      return undefined;
    }
    setPointerAngle(0);
    // 先在 0 度画出来，下一帧再改到终点，过渡才会生效。
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        setPointerAngle(SPIN_TURNS * 360 + pointer),
      );
    });
    const timer = setTimeout(() => setRevealedId(drawn.id), SPIN_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [drawn, pointer]);

  // 指针停稳揭晓时：自己中奖撒彩带并弹出大奖卡，别人中奖一声落定。倒计时最后 5 秒每秒响一下。
  const revealedShown = revealed ? drawn.id : null;
  useEffect(() => {
    if (revealedShown === null) return;
    const timer = setTimeout(() => setDrawn(null), DRAW_SHOW_MS);
    return () => clearTimeout(timer);
  }, [revealedShown]);

  const drawnOwn = !!drawn?.own;
  const drawnPayout = drawn?.payout || 0;
  const drawnWinnerStake = drawn?.winner_stake || 0;
  useEffect(() => {
    if (revealedShown === null) return;
    if (drawnOwn) {
      playSound('jackpot');
      celebrate(1.5);
      spawnBurst({ count: 36 });
      triggerScreenShake(null, 'heavy');
      announceWin({ win: drawnPayout, bet: drawnWinnerStake, big: true });
      recordGameResult({
        eventId: `jackpot:${revealedShown}`,
        won: true,
        bigWin: true,
        jackpot: true,
      });
    } else {
      playSound('drop');
    }
  }, [revealedShown, drawnOwn, drawnPayout, drawnWinnerStake]);
  useEffect(() => {
    if (secondsLeft !== null && secondsLeft > 0 && secondsLeft <= 5) {
      playSound('countdown', { pitch: 1 + (5 - secondsLeft) * 0.06 });
    }
  }, [secondsLeft]);
  useEffect(() => {
    if (drawn && pointer !== null) playSound('start');
  }, [drawn, pointer]);

  let status = t('等待第一位玩家投入');
  if (drawn && !revealed) {
    status = t('开奖中…');
  } else if (drawn) {
    status = drawn.own
      ? t('你赢得了 {{payout}} {{symbol}}！', {
          payout: formatCoins(drawn.payout),
          symbol,
        })
      : t('{{winner}} 赢得了 {{payout}} {{symbol}}', {
          winner: drawn.winner,
          payout: formatCoins(drawn.payout),
          symbol,
        });
  } else if (closing) {
    status = t('开奖中…');
  } else if (secondsLeft !== null) {
    status = t('{{seconds}} 秒后开奖', { seconds: secondsLeft });
  } else if (players.length === 1) {
    status = t('等待第二位玩家投入，之后开始 {{seconds}} 秒倒计时', {
      seconds: rule.round_seconds,
    });
  }

  const side = info && (
    <>
      <SideBox
        label={t('今日输赢')}
        value={signed(shownInfo.net_today)}
        unit={symbol}
        note={t('今天参与了 {{plays}} 轮', {
          plays: shownInfo.plays_today || 0,
        })}
      />
      <SideBox label={t('本轮玩家')}>
        {players.length === 0 ? (
          <div className='game-box-note'>{t('还没有人投入')}</div>
        ) : (
          <table className='game-table'>
            <thead>
              <tr>
                <th>{t('玩家')}</th>
                <th>{t('投入')}</th>
                <th>{t('概率')}</th>
              </tr>
            </thead>
            <tbody>
              {arcs.map((player, index) => (
                <tr key={index} className={player.own ? 'is-active' : ''}>
                  <td>
                    <span
                      className='jackpot-swatch'
                      style={{ background: player.color }}
                    />
                    {player.own ? t('我') : player.name}
                  </td>
                  <td>{formatCoins(player.amount)}</td>
                  <td>{percent(player.amount / pot)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SideBox>
      <SideBox label={t('最近开奖')}>
        {(shownInfo.recent || []).length === 0 ? (
          <div className='game-box-note'>{t('还没有开过奖')}</div>
        ) : (
          <ul className='jackpot-recent'>
            {shownInfo.recent.map((item) => (
              <li key={item.id} className={item.own ? 'is-own' : ''}>
                <span className='jackpot-recent-winner'>
                  <Trophy size={12} />
                  {item.own ? t('我') : item.winner}
                </span>
                <span>
                  {t('奖池 {{pot}}，概率 {{chance}}', {
                    pot: formatCoins(item.pot),
                    chance: percent(item.winner_stake / item.pot, 1),
                  })}
                </span>
                <span className='jackpot-recent-time'>
                  {timestamp2string(item.drawn_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SideBox>
      <SideBox label={t('规则')}>
        <RuleList
          items={[
            t(
              '每投 1 个游戏币就是一张奖券，开奖时从所有奖券里随机抽一张，投得越多中奖概率越高',
            ),
            t(
              '第二位玩家投入后开始 {{seconds}} 秒倒计时，倒计时期间还能继续投',
              {
                seconds: rule.round_seconds,
              },
            ),
            t('赢家拿走奖池，平台抽取 {{rake}}%', {
              rake: round?.rake_percent ?? rule.rake_percent,
            }),
            t('每人每轮最多投入 {{max}} {{symbol}}', {
              max: rule.max_bet,
              symbol,
            }),
            t('一直只有一位玩家的一轮，{{minutes}} 分钟后原样退回', {
              minutes: Math.round((rule.stale_seconds || 600) / 60),
            }),
          ]}
        />
      </SideBox>
    </>
  );

  return (
    <GameLayout
      title={t('夺宝奖池')}
      loading={loading}
      unavailable={unavailable}
      balance={shownInfo?.balance}
      symbol={symbol}
      side={side}
      className='jackpot-page'
    >
      <div
        className={
          revealed && drawn.own ? 'games-stage is-big-win' : 'games-stage'
        }
      >
        <div
          className={`jackpot-ring ${secondsLeft !== null && secondsLeft > 0 && secondsLeft <= 5 ? 'is-urgent' : ''}`}
        >
          <img
            src={FLAGSHIP_ART.jackpot.vault}
            alt=''
            aria-hidden='true'
            className='jackpot-vault-art'
            draggable={false}
          />
          <svg viewBox='-120 -120 240 240' aria-hidden>
            <circle r={RING_RADIUS} className='jackpot-ring-track' />
            {shownArcs.length === 1 ? (
              <circle
                r={RING_RADIUS}
                className='jackpot-ring-full'
                style={{ stroke: shownArcs[0].color }}
              />
            ) : (
              shownArcs.map((arc, index) => (
                <path
                  key={index}
                  d={arcPath(arc.from, arc.to)}
                  style={{ fill: arc.color }}
                  className={
                    revealed &&
                    (drawn.exact ? arc.winner : arc.name === drawn.winner)
                      ? 'jackpot-arc is-winner'
                      : 'jackpot-arc'
                  }
                />
              ))
            )}
            {pointer !== null && (
              <g
                key={drawn.id}
                className='jackpot-pointer'
                style={{ transform: `rotate(${pointerAngle}deg)` }}
              >
                <path
                  d={`M0 ${-RING_RADIUS + 16}L-7 ${-RING_RADIUS + 34}L7 ${-RING_RADIUS + 34}Z`}
                />
              </g>
            )}
          </svg>
          <div className='jackpot-ring-center'>
            <span className='jackpot-pot'>
              {formatCoins(drawn ? drawn.pot : pot)}
            </span>
            <span className='jackpot-pot-unit'>{symbol}</span>
            <span className='jackpot-pot-label'>
              {drawn ? t('上一轮奖池') : t('当前奖池')}
              {shownRoundId > 0 && ` #${shownRoundId}`}
            </span>
          </div>
        </div>

        <StageMessage kind={revealed && drawn.own ? 'big-win' : ''}>
          {status}
        </StageMessage>
        {message && (
          <StageMessage kind={message.kind}>{message.text}</StageMessage>
        )}

        <div className='game-controls'>
          <BetInput
            key={roundId}
            value={stake}
            min={MIN_BET}
            max={maxStake}
            balance={info?.balance}
            symbol={symbol}
            disabled={entryDisabled}
            onChange={setAmount}
            label={t('投入')}
          />
          <button
            type='button'
            className='games-play-button'
            disabled={!canEnter}
            onClick={enter}
          >
            {entering ? t('投入中…') : t('投入奖池')}
          </button>
          <div className='games-stage-counter'>
            {t('本轮已投入 {{mine}} / {{max}} {{symbol}}', {
              mine: formatCoins(mine),
              max: rule.max_bet,
              symbol,
            })}
            {mine > 0 &&
              pot > 0 &&
              ` · ${t('中奖概率 {{chance}}', { chance: percent(mine / pot) })}`}
          </div>
        </div>
      </div>
    </GameLayout>
  );
};

export default Jackpot;
