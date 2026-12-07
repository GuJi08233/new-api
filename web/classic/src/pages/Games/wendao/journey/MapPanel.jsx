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
import { Button } from '@douyinfe/semi-ui';
import {
  BookOpen,
  Check,
  ChevronRight,
  Compass,
  Crown,
  FlaskConical,
  KeyRound,
  Leaf,
  Lock,
  Skull,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RelicChip, useDungeonText } from '../../dungeon/parts';
import { getEnemyNames } from '../../dungeon/text';
import {
  CostChips,
  formatAmount,
  formatLeft,
  useSectText,
} from '../../sect/parts';
import PhoneSheet from '../Sheet';
import EnemyArt from '../art/EnemyArt';
import ChapterScene from '../art/Scene';
import TeamPicker, { readyTeam } from './TeamPicker';
import {
  getChapterText,
  getKeyText,
  getNodeKindNames,
  getNodeText,
  getSideText,
  storyLines,
} from './text';

const KIND_ICONS = {
  story: BookOpen,
  combat: Swords,
  elite: Skull,
  boss: Crown,
  gather: Leaf,
};

// 地图画布固定逻辑尺寸(680×480)，在 360–430px 手机壳内平移滚动，确保全部 5 章 64 个节点与支线标签零重叠、零裁切。
const MAP_CANVAS_W = 680;
const MAP_CANVAS_H = 480;
const DRAG_THRESHOLD_PX = 6;

// 节点在地图上的状态：走过、能去、采集冷却中、还没解锁。
function nodeState(node, hero, now) {
  const record = hero.nodes[node.id];
  const open = hero.open.includes(node.id);
  if (hero.ready[node.id] && hero.ready[node.id] > now) return 'cooling';
  if (open) return record?.clears ? 'repeat' : 'open';
  if (record?.clears) return 'done';
  return 'locked';
}

// 历练地图：一章一张可拖拽平移的水墨图，节点之间连着前置关系的线；点选节点弹出底部抽屉查看详情、排阵与开战。
// 支线节点小一号、描双圈，只连本支线里的线，从主线进支线的那一条不画(前置写在详情里)，免得一条线横穿整张图。
const MapPanel = ({
  info,
  hero,
  now,
  busy,
  selected,
  nodeSheetOpen = false,
  focus,
  onSelect,
  onCloseNode,
  onVisit,
  onFight,
  onStory,
}) => {
  const { t } = useTranslation();
  const chapters = getChapterText(t);
  const texts = getNodeText(t);
  const kinds = getNodeKindNames(t);
  const nodes = info.nodes;
  const reached = Math.min(hero.realm, info.chapters - 1);
  const selectedChapter = nodes.find((node) => node.id === selected)?.chapter;
  const focusedChapter =
    typeof focus?.chapter === 'number' && focus.chapter >= 0
      ? Math.min(focus.chapter, reached)
      : undefined;
  const [chapter, setChapter] = useState(
    selectedChapter ?? focusedChapter ?? reached,
  );
  const viewportRef = useRef(null);
  const dragRef = useRef({
    active: false,
    moved: false,
    justDragged: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const prevReached = useRef(reached);
  useEffect(() => {
    if (prevReached.current !== reached) {
      prevReached.current = reached;
      setChapter(reached);
    }
  }, [reached]);

  // 从顶上的目标点过来时选中的节点可能在前面的章节里，翻到那一章。只在选中的节点变了时翻，突破以后照常翻到新的一章。
  useEffect(() => {
    if (selectedChapter !== undefined && selectedChapter <= reached) {
      setChapter(selectedChapter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // 从世界地图点「去历练」时定位到对应地域的章节；同一条跳转只消费一次，避免突破后被旧跳转拉回前章。
  const lastFocusSeq = useRef(null);
  useEffect(() => {
    if (
      focus?.seq &&
      focus.seq !== lastFocusSeq.current &&
      typeof focus.chapter === 'number' &&
      focus.chapter >= 0
    ) {
      lastFocusSeq.current = focus.seq;
      setChapter(Math.min(focus.chapter, reached));
    }
  }, [focus, reached]);

  const shown = nodes.filter((node) => node.chapter === chapter);
  const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
  const fallback =
    shown.find((node) => nodeState(node, hero, now) === 'open') ||
    shown.find((node) => hero.open.includes(node.id)) ||
    shown[0];
  const current =
    selected && byId[selected]?.chapter === chapter ? byId[selected] : fallback;
  const currentId = current?.id || null;

  const centerOnNode = useCallback(
    (nodeId, behavior = 'auto') => {
      const vp = viewportRef.current;
      const pos = nodeId ? texts[nodeId] : null;
      if (!vp || !pos) return;
      const viewW = vp.clientWidth || 360;
      const viewH = vp.clientHeight || 340;
      const canvasW = Math.max(MAP_CANVAS_W, vp.scrollWidth || 0);
      const canvasH = Math.max(MAP_CANVAS_H, vp.scrollHeight || 0);
      const left = Math.max(
        0,
        Math.min(canvasW - viewW, (pos.x / 100) * canvasW - viewW / 2),
      );
      const top = Math.max(
        0,
        Math.min(canvasH - viewH, (pos.y / 100) * canvasH - viewH / 2),
      );
      if (typeof vp.scrollTo === 'function') {
        vp.scrollTo({ left, top, behavior });
      } else {
        vp.scrollLeft = left;
        vp.scrollTop = top;
      }
    },
    [texts],
  );

  // 切章或选中指定节点时自动居中滚到目标节点，免去在画布里手动找路。
  useEffect(() => {
    if (currentId) centerOnNode(currentId, 'auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, currentId]);

  const onPointerDown = (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const vp = viewportRef.current;
    if (!vp) return;
    dragRef.current = {
      active: true,
      moved: false,
      justDragged: false,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
    }
    if (drag.moved) {
      vp.scrollLeft = drag.scrollLeft - dx;
      vp.scrollTop = drag.scrollTop - dy;
    }
  };

  const endDrag = () => {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    if (drag.moved) {
      drag.justDragged = true;
      drag.moved = false;
    }
  };

  const onClickCapture = (event) => {
    if (dragRef.current.justDragged) {
      dragRef.current.justDragged = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const mainNodes = shown.filter((node) => !node.side);
  const clearedMain = mainNodes.filter(
    (node) => (hero.nodes[node.id]?.clears || 0) > 0,
  ).length;
  const currentOwn = current ? texts[current.id] : null;
  const currentState = current ? nodeState(current, hero, now) : 'locked';
  const CurrentIcon = current
    ? currentState === 'locked'
      ? Lock
      : KIND_ICONS[current.kind]
    : Compass;

  return (
    <div className='jn-map-wrap'>
      <div className='jn-chapters' role='tablist' aria-label={t('地图')}>
        {chapters.map((ch, index) => (
          <button
            type='button'
            role='tab'
            aria-selected={chapter === index}
            key={index}
            className={`jn-chapter ${chapter === index ? 'is-active' : ''}`}
            disabled={index > reached}
            onClick={() => setChapter(index)}
          >
            {index > reached && <Lock size={11} aria-hidden />}
            <span>{ch.name}</span>
          </button>
        ))}
      </div>

      <div className={`jn-map-frame is-ch${chapter + 1}`}>
        <div
          ref={viewportRef}
          className='jn-map-viewport'
          data-testid='journey-map-viewport'
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={endDrag}
          onClickCapture={onClickCapture}
        >
          <div className={`jn-map jn-map-canvas is-ch${chapter + 1}`}>
            <ChapterScene chapter={chapter} className='jn-map-scene' />
            <svg
              className='jn-map-lines'
              viewBox='0 0 100 100'
              preserveAspectRatio='none'
              aria-hidden
            >
              {shown.flatMap((node) =>
                node.requires
                  .filter(
                    (id) =>
                      byId[id]?.chapter === chapter &&
                      (byId[id].side || '') === (node.side || ''),
                  )
                  .map((id) => {
                    const from = texts[id];
                    const to = texts[node.id];
                    const lit = (hero.nodes[id]?.clears || 0) > 0;
                    return (
                      <line
                        key={`${id}-${node.id}`}
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        className={`${lit ? 'is-lit' : ''} ${node.side ? 'is-side' : ''}`}
                      />
                    );
                  }),
              )}
            </svg>
            {shown.map((node) => {
              const state = nodeState(node, hero, now);
              const Icon = state === 'locked' ? Lock : KIND_ICONS[node.kind];
              const pos = texts[node.id];
              return (
                <button
                  type='button'
                  key={node.id}
                  className={`jn-node is-${node.kind} is-${state} ${node.side ? 'is-side' : ''} ${current?.id === node.id ? 'is-selected' : ''}`}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  aria-label={pos.name}
                  data-node-id={node.id}
                  onClick={() => onSelect(node.id)}
                >
                  <span className='jn-node-dot'>
                    <Icon size={node.kind === 'boss' ? 19 : 15} aria-hidden />
                    {state === 'done' || state === 'repeat' ? (
                      <Check size={10} className='jn-node-check' aria-hidden />
                    ) : null}
                  </span>
                  <span className='jn-node-name'>{pos.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className='jn-map-overlay-hud'>
          <span className='jn-map-progress na-tabular-nums'>
            {chapters[chapter]?.place} · {clearedMain}/{mainNodes.length}
          </span>
          {currentId && (
            <button
              type='button'
              className='jn-map-locate'
              aria-label={t('定位当前')}
              title={t('定位当前')}
              onClick={() => centerOnNode(currentId, 'smooth')}
            >
              <Compass size={14} aria-hidden />
            </button>
          )}
        </div>
      </div>

      {current && currentOwn && (
        <button
          type='button'
          className={`jn-frontier-bar is-${current.kind} is-${currentState}`}
          data-testid='journey-frontier-btn'
          onClick={() => onSelect(current.id)}
        >
          <span className='jn-frontier-icon'>
            <CurrentIcon size={15} aria-hidden />
          </span>
          <span className='jn-frontier-meta'>
            <strong className='jn-frontier-name'>{currentOwn.name}</strong>
            <span className='jn-frontier-sub'>
              {kinds[current.kind]} · {t('点选节点查看详情')}
            </span>
          </span>
          <ChevronRight size={15} className='jn-frontier-go' aria-hidden />
        </button>
      )}

      {current && (
        <NodeDetailSheet
          key={current.id}
          open={Boolean(nodeSheetOpen)}
          onClose={onCloseNode}
          onStory={onStory}
          info={info}
          node={current}
          hero={hero}
          now={now}
          busy={busy}
          state={currentState}
          onVisit={onVisit}
          onFight={onFight}
        />
      )}
    </div>
  );
};

const NodeDetailSheet = ({
  open,
  onClose,
  onStory,
  info,
  node,
  hero,
  now,
  busy,
  state,
  onVisit,
  onFight,
}) => {
  const { t } = useTranslation();
  const [team, setTeam] = useState([]);
  const text = useDungeonText();
  const sectText = useSectText();
  const texts = getNodeText(t);
  const kinds = getNodeKindNames(t);
  const keys = getKeyText(t);
  const chapters = getChapterText(t);
  const enemyNames = getEnemyNames(t);
  const sides = getSideText(t);
  const own = texts[node.id];
  const clears = hero.nodes[node.id]?.clears || 0;
  const first = clears === 0;
  const picked = own.options?.[hero.nodes[node.id]?.pick];
  const lines = storyLines(node.id, own, hero.nodes);
  const fights = ['combat', 'elite', 'boss'].includes(node.kind);
  const Icon = KIND_ICONS[node.kind];

  let lock = '';
  if (state === 'locked') {
    if (node.chapter > hero.realm) {
      lock = t('要先突破到{{realm}}才能进入{{chapter}}', {
        realm: sectText.realms[node.chapter],
        chapter: chapters[node.chapter]?.place,
      });
    } else {
      const missing = node.requires.filter(
        (id) => !(hero.nodes[id]?.clears > 0),
      );
      lock = t('先走过：{{nodes}}', {
        nodes: missing.map((id) => texts[id]?.name).join('、'),
      });
    }
  }

  const reward = first ? node.first : node.repeat;
  // 什么都不给的剧情节点(比如只做抉择的)不摆空的奖励行。
  const rewarded =
    fights ||
    node.exp > 0 ||
    Object.values(reward).some((n) => n > 0) ||
    (first && (node.relic || node.potions?.length || node.key));
  const repeatsLeft = hero.repeats_left;

  const footer = (
    <div className='jn-detail-actions'>
      {lock && <span className='jn-lock'>{lock}</span>}
      {state === 'cooling' && (
        <span className='jn-lock'>
          {t('{{left}}后可以再来', {
            left: formatLeft(hero.ready[node.id] - now, t),
          })}
        </span>
      )}
      {node.kind === 'story' && state === 'open' && (
        <Button
          theme='solid'
          disabled={busy}
          onClick={() => {
            onClose?.();
            onStory({
              lines,
              chapter: node.chapter,
              title: own.name,
              doneLabel: t('继续'),
              // 有抉择的剧情播到最后一句时换成几个选项，选了才算走过，再接着播所选那一支的后话。
              choices: node.options?.map((option) => ({
                key: option.key,
                label: own.options?.[option.key]?.label,
                hint: [
                  ...Object.entries(option.reward)
                    .filter(([, n]) => n > 0)
                    .map(
                      ([res, n]) =>
                        `${sectText.resources[res]} +${formatAmount(n)}`,
                    ),
                  ...Object.entries(option.pills || {}).map(
                    ([pill, n]) => `${sectText.pills[pill]?.name} ×${n}`,
                  ),
                ].join(' · '),
              })),
              onDone: async (choice) => {
                const data = await onVisit(node.id, choice);
                if (data && choice) {
                  onStory({
                    lines: own.options[choice].after,
                    chapter: node.chapter,
                    title: own.name,
                    doneLabel: t('继续'),
                  });
                }
              },
            });
          }}
        >
          {t('前往')}
        </Button>
      )}
      {node.kind === 'story' && state === 'done' && (
        <Button
          disabled={busy}
          onClick={() => {
            onClose?.();
            onStory({
              lines,
              chapter: node.chapter,
              title: own.name,
              doneLabel: t('合上'),
            });
          }}
        >
          {t('回顾')}
        </Button>
      )}
      {node.kind === 'gather' && (state === 'open' || state === 'repeat') && (
        <Button theme='solid' disabled={busy} onClick={() => onVisit(node.id)}>
          {t('采集')}
        </Button>
      )}
      {fights && (state === 'open' || state === 'repeat') && (
        <Button
          theme='solid'
          type={node.kind === 'boss' ? 'danger' : 'primary'}
          disabled={busy || !!hero.travel || !!hero.meditation}
          onClick={() => {
            const fight = () =>
              onFight(node.id, readyTeam(team, hero.companions));
            onClose?.();
            if (first && own.intro) {
              onStory({
                lines: own.intro,
                chapter: node.chapter,
                title: own.name,
                doneLabel: t('开战'),
                onDone: fight,
              });
              return;
            }
            fight();
          }}
        >
          {first ? t('开战') : t('再战')}
        </Button>
      )}
    </div>
  );

  return (
    <PhoneSheet
      open={open}
      sheetId='journey-node'
      title={
        <span className='jn-node-sheet-title'>
          <Icon size={16} aria-hidden />
          <span>{own.name}</span>
        </span>
      }
      headerExtra={
        <span className={`jn-kind is-kind-${node.kind}`}>
          {kinds[node.kind]}
        </span>
      }
      footer={footer}
      onClose={onClose}
    >
      <div className={`jn-detail jn-detail-in-sheet is-${node.kind}`}>
        {(node.side || clears > 0) && (
          <div className='jn-detail-tags'>
            {node.side && (
              <span className='jn-kind is-side'>
                {t('支线 · {{name}}', { name: sides[node.side]?.name })}
              </span>
            )}
            {clears > 0 && (
              <span className='jn-muted'>
                {t('已通过 {{n}} 次', { n: clears })}
              </span>
            )}
          </div>
        )}
        <p className='jn-desc'>{own.desc || own.lines?.[0]?.text}</p>
        {node.options?.length > 0 && (
          <p className='jn-muted'>
            {picked
              ? t('当时的抉择：{{label}}', { label: picked.label })
              : t('这一段要做一个抉择，选哪一边各有所得')}
          </p>
        )}
        {fights && (
          <div className='jn-enemies'>
            {node.enemies.map((id, index) => (
              <span key={index} className='jn-enemy'>
                <span className='jn-enemy-art'>
                  <EnemyArt id={id} />
                </span>
                {enemyNames[id]}
              </span>
            ))}
            <span className='jn-muted na-tabular-nums'>
              {t('生命 ×{{hp}}% · 伤害 ×{{dmg}}%', {
                hp: node.scale[0],
                dmg: node.scale[1],
              })}
            </span>
          </div>
        )}
        {(first || node.kind !== 'story') && rewarded && (
          <div className='jn-rewards'>
            <span className='jn-reward-label'>
              {first ? t('首次奖励') : t('再次奖励')}
            </span>
            {node.exp > 0 && (
              <span className='jn-reward'>
                <Sparkles size={13} aria-hidden />
                {t('修为 +{{n}}', {
                  n: formatAmount(first ? node.exp : Math.round(node.exp / 2)),
                })}
              </span>
            )}
            <CostChips cost={reward} sign='+' />
            {first && node.relic && <RelicChip id={node.relic} />}
            {first &&
              (node.potions || []).map((id, index) => (
                <span key={index} className='jn-reward'>
                  <FlaskConical size={13} aria-hidden />
                  {text.potions[id]?.name}
                </span>
              ))}
            {first && node.key && (
              <span className='jn-reward is-key'>
                <KeyRound size={13} aria-hidden />
                {keys[node.key]?.name}
              </span>
            )}
          </div>
        )}
        {fights && (state === 'open' || state === 'repeat') && (
          <TeamPicker
            companions={hero.companions}
            max={info.companion_max}
            team={team}
            onChange={setTeam}
          />
        )}
        {!first && node.kind !== 'story' && (
          <p className='jn-muted'>
            {repeatsLeft > 0
              ? t('今天还有 {{n}} 次重复通过有资源', { n: repeatsLeft })
              : t('今天重复通过的资源已经领完，修为照拿')}
          </p>
        )}
      </div>
    </PhoneSheet>
  );
};

export default MapPanel;
