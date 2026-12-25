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

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  Castle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Compass,
  Flag,
  Flame,
  Gift,
  Landmark,
  Pickaxe,
  Pill,
  PawPrint,
  Sparkles,
  Sprout,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getUserIdFromLocalStorage } from '../../../helpers/utils';
import { readGameStorage, writeGameStorage } from '../common/gameStorage';
import { gamePost } from '../common/api';
import { REGION_IDS, getRegionText } from './duel/text';
import { getRealmNames, getResourceNames } from '../sect/text';
import {
  ReturnReport,
  agendaTarget,
  selectSummitRecommendation,
  splitGuideSteps,
} from './AgendaReport';
import { getChapterText, getKeyText, getNodeText } from './journey/text';
import { CAVE_TODO_KEYS, todoPartOf, useWendao } from './store';

// 问道页顶上的一条：主角眼下的主目标，和三个板块里现在就能处理的几件事(GET /api/game/wendao/agenda，按急迫程度排好)。
// 点一下跳到对应的板块与页签；能不能做仍以那边的按钮与服务端为准。

// 顶上先摆三件，其余的点「还有几件」展开。
const SHOWN = 3;

// 立即可领或限时到期的急迫待办，突出朱砂角标提示。
export const URGENT_KEYS = new Set([
  'travel_ready',
  'hero_break',
  'furnace_done',
  'furnace_stoke',
  'missions',
  'garden',
  'can_found',
  'daily',
  'stipend',
  'alliance_reward',
  'abyss_reward',
  'tournament_reward',
  'event',
]);

// 复用 store.jsx 的单一事实源，避免重复定义洞府待办与漏掉非法 part 回退。
export { CAVE_TODO_KEYS };
export const todoDockPart = todoPartOf;

export const TODO_ICONS = {
  travel_ready: Compass,
  bounties: Flag,
  sect_tasks: ClipboardCheck,
  event: Sparkles,
  furnace_done: Flame,
  missions: Flag,
  garden: Sprout,
  hero_break: Zap,
  daily: ClipboardCheck,
  stipend: Landmark,
  can_found: Landmark,
  furnace_stoke: Flame,
  qi: Pill,
  disciple_break: Users,
  beast_play: PawPrint,
  lure: PawPrint,
  furnace_idle: Flame,
  garden_empty: Sprout,
  gather: Pickaxe,
  trial: CalendarDays,
  side: BookOpen,
  alliance_reward: Gift,
  alliance_boss: Flame,
  abyss_reward: Castle,
  tournament_reward: Trophy,
};

export const todoText = (todo, t) => {
  const n = todo.n;
  switch (todo.key) {
    case 'travel_ready':
      return t('游历收益已满 12 小时，可以结束领取了');
    case 'bounties':
      return t('悬赏榜还有 {{n}} 张契约可接', { n });
    case 'sect_tasks':
      return t('宗门还有 {{n}} 张斗法任务可接', { n });
    case 'event':
      return t('有一件奇遇等你拿主意');
    case 'furnace_done':
      return t('{{n}} 炉丹出炉了', { n });
    case 'missions':
      return t('{{n}} 支派遣回山了', { n });
    case 'garden':
      return t('{{n}} 块灵田熟了', { n });
    case 'hero_break':
      return t('机缘在手，可以突破了');
    case 'daily':
      return t('功课有 {{n}} 份奖励可领', { n });
    case 'stipend':
      return t('今天的宗门俸禄还没领');
    case 'can_found':
      return t('境界与灵石已齐，可以开宗立派了');
    case 'furnace_stoke':
      return t('{{n}} 炉丹可以调火', { n });
    case 'qi':
      return t('可以服丹增长修为');
    case 'disciple_break':
      return t('{{n}} 名弟子可以突破', { n });
    case 'beast_play':
      return t('{{n}} 只灵兽今天还没嬉戏', { n });
    case 'lure':
      return t('兽苑可以引兽了');
    case 'furnace_idle':
      return t('{{n}} 座丹炉空着', { n });
    case 'garden_empty':
      return t('{{n}} 块灵田空着', { n });
    case 'gather':
      return t('{{n}} 处采集点可以去', { n });
    case 'trial':
      return t('周天试炼还有 {{n}} 关没过', { n });
    case 'side':
      return t('{{n}} 段支线可以接着走', { n });
    case 'alliance_reward':
      return t('仙盟有待领讨伐奖励');
    case 'alliance_boss':
      return t('今天可以讨伐仙盟妖王');
    case 'abyss_reward':
      return t('今天的秘境奖励还能领 {{n}} 次', { n });
    case 'tournament_reward':
      return t('今天的大比奖励还能领 {{n}} 次', { n });
    default:
      return '';
  }
};

export const goalText = (goal, t, text) => {
  switch (goal.key) {
    case 'travel':
      return t('正在{{region}}游历，结束后领取收获', {
        region: text.regions[REGION_IDS[goal.region ?? 0]]?.name,
      });
    case 'meditation':
      return t('正在{{region}}灵脉打坐，离座后继续历练', {
        region: text.regions[REGION_IDS[goal.region ?? 0]]?.name,
      });
    case 'duel':
      return t('有一场斗法契约尚未结束');
    case 'create':
      return t('选一条道途，开始历练');
    case 'battle':
      return t('有一场仗还没打完');
    case 'node':
      return t('{{chapter}}：{{name}}', {
        chapter: text.chapters[goal.n]?.name,
        name: text.nodes[goal.s]?.name,
      });
    case 'cultivate':
      return t('闭关修到{{realm}}九层圆满（现在第 {{layer}} 层）', {
        realm: text.realms[goal.n],
        layer: goal.m,
      });
    case 'break':
      return t('带上{{key}}，突破{{realm}}', {
        key: text.keys[goal.s]?.name,
        realm: text.realms[goal.n],
      });
    case 'steps':
      return t('登问心阶第 {{n}} 级', { n: goal.n });
    case 'summit':
      return t('问心无愧');
    default:
      return '';
  }
};

// 入门指引的每一步：short 是步骤条上的短名，title 与 desc 是轮到这一步时的说明。说明里分几次讲清灵石、灵珠、道韵与
// 游戏币各是什么。标识与 pkg/wendao 的 GuideStep 一致。
export const getGuideText = (t) => ({
  hero: {
    short: t('选道途'),
    title: t('选一条道途'),
    desc: t(
      '体修、法修、剑修任选其一。你从散修做起：可以拜入正道宗门，也可以修到金丹以后开宗立派。',
    ),
  },
  win: {
    short: t('首胜'),
    title: t('在历练里打赢一场'),
    desc: t(
      '历练用即时斗法，每场满血开打。移动走位、攻击、施法与身法配合，第一次通过一个节点给全部奖励。',
    ),
  },
  path: {
    short: t('择路'),
    title: t('拜入一个正道宗门'),
    desc: t(
      '到宗门页的身份里挑一家拜入：每天领俸禄，攒贡献换丹药，还有门派加成。也可以一直做散修，修到金丹以后开宗立派。',
    ),
  },
  build: {
    short: t('升建筑'),
    title: t('升级一座宗门建筑'),
    desc: t(
      '建筑每小时产出灵石、灵草、玄铁，离线最多补算 12 小时；升级花这些资源，主殿还要声望。',
    ),
  },
  dispatch: {
    short: t('派遣'),
    title: t('派弟子出去历练'),
    desc: t(
      '派遣回山带回资源与丹药，失败时会有弟子受伤；队伍回来以后到派遣页结算收获。',
    ),
  },
  garden: {
    short: t('种灵田'),
    title: t('在灵田种下一茬'),
    desc: t(
      '灵草、玄铁收了直接进库房；朱果、九叶灵芝、七彩莲是炼丹与祭炼要用的灵药。',
    ),
  },
  break: {
    short: t('筑基'),
    title: t('突破到筑基'),
    desc: t(
      '修到炼气九层圆满，带上第一章首领掉的筑基灵液突破。每个大境界开放一章新地图。',
    ),
  },
  abyss: {
    short: t('秘境'),
    title: t('走完一轮九幽秘境'),
    desc: t(
      '灵珠只在这一局里花，道韵是秘境自己的成长，都带不进历练。秘境无尽与宗门大比按规则发游戏币，其他玩法都不发。',
    ),
  },
});

// 入门指引收起、回来的说明看过，都按账号记在浏览器里。
const guideHiddenKey = (uid) => `wendao-guide-hidden:${uid}`;
const backSeenKey = (uid) => `wendao-back-seen:${uid}`;

const Agenda = ({
  agenda,
  onGo,
  hideReturnReport = false,
  defaultExpanded = false,
  hero: heroProp,
  worldState: worldStateProp,
  res: resProp,
}) => {
  const { t } = useTranslation();
  const shell = useWendao();
  const hero = heroProp !== undefined ? heroProp : shell?.heroState?.hero || null;
  const worldState =
    worldStateProp !== undefined ? worldStateProp : shell?.worldState || null;
  const res =
    resProp !== undefined
      ? resProp
      : shell?.heroState?.res ?? shell?.sectState?.sect?.res ?? null;
  const text = useMemo(
    () => ({
      chapters: getChapterText(t),
      nodes: getNodeText(t),
      keys: getKeyText(t),
      realms: getRealmNames(t),
      guide: getGuideText(t),
      resources: getResourceNames(t),
      regions: getRegionText(t),
    }),
    [t],
  );
  const uid = getUserIdFromLocalStorage();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [pathExpanded, setPathExpanded] = useState(true);
  // 收起或展开过就照那次的来；没动过时，主角已经筑基的老玩家默认收着，只留一枚「入门 n/4」。
  const [guideHidden, setGuideHidden] = useState(
    () => readGameStorage(guideHiddenKey(uid)).value,
  );
  const [backSeen, setBackSeen] = useState(
    () => readGameStorage(backSeenKey(uid)).value,
  );
  const ackInFlight = useRef(new Set());
  const acked = useRef(new Set());
  const acknowledge = useCallback(
    async (id) => {
      if (!id || ackInFlight.current.has(id) || acked.current.has(id)) return;
      ackInFlight.current.add(id);
      const response = await gamePost('/api/game/wendao/agenda/ack', { id }, t);
      ackInFlight.current.delete(id);
      if (response.data) acked.current.add(id);
    },
    [t],
  );
  // 浏览器已经收起、上一次确认却断网时，下一次同步或重新进入仍补交同一个报告 id。
  useEffect(() => {
    if (
      !hideReturnReport &&
      agenda?.back?.id &&
      agenda.back.id === backSeen &&
      !agenda.back.seen
    )
      acknowledge(backSeen);
  }, [hideReturnReport, agenda?.back, backSeen, acknowledge]);
  if (!agenda) return null;
  const { goal, todos } = agenda;
  const shown = expanded ? todos : todos.slice(0, SHOWN);
  const more = todos.length - shown.length;
  // 服务端只给半小时内未确认的报告，本地按报告 id 去重，不让断网重试重新弹出。
  const back =
    !hideReturnReport &&
    agenda.back?.id &&
    !agenda.back.seen &&
    agenda.back.id !== backSeen
      ? agenda.back
      : null;
  const { steps: guide, legacyPath } = splitGuideSteps(agenda.guide);
  const next = guide.find((step) => !step.done);
  const doneSteps = guide.filter((step) => step.done).length;
  const guideCollapsed =
    guideHidden ?? guide.some((step) => step.key === 'break' && step.done);
  const toggleGuide = (hidden) => {
    writeGameStorage(guideHiddenKey(uid), hidden);
    setGuideHidden(hidden);
  };

  const hasFirstWin = Boolean(
    (hero?.stats?.wins || 0) > 0 ||
      guide.some((step) => step.key === 'win' && step.done),
  );
  const showPathOption = Boolean(
    hasFirstWin &&
      (hero
        ? hero.identity === 'loose'
        : Boolean(legacyPath && !legacyPath.done)),
  );
  const atJindan = (hero?.realm ?? 0) >= 2;
  const currentStone = res?.stone;
  const continueTarget =
    goal?.part === 'journey' && goal.key !== 'create'
      ? agendaTarget(goal)
      : { part: 'journey', tab: 'map' };

  const summitRec = selectSummitRecommendation({
    agenda,
    hero,
    worldState,
    t,
    text,
  });
  const goalDisplay = summitRec
    ? t('{{title}} · {{next}}', {
        title: summitRec.title,
        next: summitRec.primary.label,
      })
    : goalText(goal, t, text);
  const goalJumpTarget = summitRec
    ? summitRec.primary.target
    : agendaTarget(goal);

  return (
    <div className='wd-agenda'>
      {back && (
        <ReturnReport
          report={back}
          text={text}
          t={t}
          onClose={() => {
            writeGameStorage(backSeenKey(uid), back.id);
            setBackSeen(back.id);
            acknowledge(back.id);
          }}
        />
      )}
      <div className='wd-agenda-bar'>
        <button
          type='button'
          className='wd-goal'
          data-testid='agenda-goal-btn'
          onClick={() => onGo(goalJumpTarget)}
        >
          <Compass size={16} aria-hidden />
          <span className='wd-goal-label'>{t('当前目标')}</span>
          <strong className='wd-goal-text'>{goalDisplay}</strong>
          <ChevronRight size={16} aria-hidden className='wd-goal-go' />
        </button>
        {summitRec?.isFallback && (
          <div
            className='wd-summit-actions'
            data-testid='agenda-summit-fallback'
          >
            <button
              type='button'
              className='wd-guide-go'
              data-testid='agenda-summit-steps'
              onClick={() => onGo(summitRec.primary.target)}
            >
              {summitRec.primary.label}
              <ChevronRight size={14} aria-hidden />
            </button>
            <button
              type='button'
              className='wd-path-secondary'
              data-testid='agenda-summit-world'
              onClick={() => onGo(summitRec.secondary.target)}
            >
              {summitRec.secondary.label}
              <ChevronRight size={14} aria-hidden />
            </button>
          </div>
        )}
        {todos.length > 0 ? (
          <ul className='wd-todos' aria-label={t('待办')}>
            {shown.map((todo) => {
              const Icon = TODO_ICONS[todo.key] || Sparkles;
              const urgent = URGENT_KEYS.has(todo.key);
              const dockPart = todoDockPart(todo);
              return (
                <li key={todo.key}>
                  <button
                    type='button'
                    className={`wd-todo is-${dockPart}${urgent ? ' is-urgent' : ''}`}
                    onClick={() => onGo(agendaTarget(todo))}
                  >
                    <Icon size={14} aria-hidden />
                    <span>{todoText(todo, t)}</span>
                  </button>
                </li>
              );
            })}
            {more > 0 && (
              <li>
                <button
                  type='button'
                  className='wd-todo-more'
                  onClick={() => setExpanded(true)}
                >
                  {t('还有 {{n}} 件', { n: more })}
                </button>
              </li>
            )}
            {expanded && todos.length > SHOWN && (
              <li>
                <button
                  type='button'
                  className='wd-todo-collapse'
                  onClick={() => setExpanded(false)}
                >
                  <ChevronUp size={13} aria-hidden />
                  <span>{t('收起')}</span>
                </button>
              </li>
            )}
          </ul>
        ) : (
          hideReturnReport && <p className='wd-agenda-empty'>{t('暂无')}</p>
        )}
        {next && guideCollapsed && (
          <button
            type='button'
            className='wd-todo-more'
            onClick={() => toggleGuide(false)}
          >
            {t('入门 {{done}}/{{total}}', {
              done: doneSteps,
              total: guide.length,
            })}
          </button>
        )}
      </div>
      {next && !guideCollapsed && (
        <section className='wd-guide' aria-label={t('入门指引')}>
          <header className='wd-guide-head'>
            <strong>{t('入门指引')}</strong>
            <span className='wd-guide-count'>
              {doneSteps}/{guide.length}
            </span>
            <ol className='wd-guide-steps'>
              {guide.map((step) => (
                <li
                  key={step.key}
                  className={`wd-guide-step${step.done ? ' is-done' : ''}${step === next ? ' is-current' : ''}`}
                >
                  {step.done && <Check size={12} aria-hidden />}
                  {text.guide[step.key]?.short}
                </li>
              ))}
            </ol>
            <button
              type='button'
              className='wd-guide-hide'
              onClick={() => toggleGuide(true)}
            >
              {t('收起')}
            </button>
          </header>
          <div className='wd-guide-next'>
            <div>
              <strong>{text.guide[next.key]?.title}</strong>
              <p>{text.guide[next.key]?.desc}</p>
            </div>
            <button
              type='button'
              className='wd-guide-go'
              onClick={() => onGo({ part: next.part, tab: next.tab })}
            >
              {t('去做')}
              <ChevronRight size={14} aria-hidden />
            </button>
          </div>
        </section>
      )}
      {showPathOption && (
        <section
          className='wd-guide wd-path-option'
          aria-label={t('选择修行方式')}
          data-testid='agenda-path-optional'
        >
          <header className='wd-guide-head'>
            <strong>{t('选择修行方式')}</strong>
            <span className='wd-guide-count'>{t('可选')}</span>
            <button
              type='button'
              className='wd-guide-hide'
              aria-expanded={pathExpanded}
              data-testid='agenda-path-toggle'
              onClick={() => setPathExpanded((open) => !open)}
            >
              {pathExpanded ? (
                <>
                  {t('收起')}
                  <ChevronUp size={12} aria-hidden />
                </>
              ) : (
                <>
                  {t('展开')}
                  <ChevronDown size={12} aria-hidden />
                </>
              )}
            </button>
          </header>
          {pathExpanded && (
            <div className='wd-path-option-body'>
              <p>
                {t(
                  '你可以一直做散修独自历练，也可以随时拜入四大正道宗门领俸禄、换藏经阁法宝与法术。',
                )}
              </p>
              <p className='wd-path-found-note'>
                {atJindan
                  ? typeof currentStone === 'number'
                    ? currentStone >= 1000
                      ? t(
                          '已达金丹境且灵石充足（需 1,000 灵石，无在籍门派），可直接前往宗门页开宗立派。',
                        )
                      : t(
                          '已达金丹境，再攒够 1,000 灵石（当前 {{have}} 灵石，且需散修身份）即可开宗立派。',
                          { have: currentStone },
                        )
                    : t(
                        '已达金丹境，备齐 1,000 灵石且保持散修身份即可前往宗门页开宗立派。',
                      )
                  : t(
                      '修至金丹境、备齐 1,000 灵石且未在籍他宗时，可自行开宗立派。',
                    )}
              </p>
              <div className='wd-path-actions'>
                <button
                  type='button'
                  className='wd-guide-go'
                  data-testid='agenda-path-continue'
                  onClick={() => onGo(continueTarget)}
                >
                  {t('继续历练')}
                  <ChevronRight size={14} aria-hidden />
                </button>
                <button
                  type='button'
                  className='wd-path-secondary'
                  data-testid='agenda-path-sects'
                  onClick={() => onGo({ part: 'sect' })}
                >
                  {t('看看四宗')}
                  <ChevronRight size={14} aria-hidden />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default Agenda;
