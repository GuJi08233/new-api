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
import { Button } from '@douyinfe/semi-ui';
import {
  ArrowLeft,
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
import { getEquipQualityText } from '../cave/text';
import {
  CostChips,
  formatAmount,
  formatLeft,
  useSectText,
} from '../../sect/parts';
import PhoneSheet from '../Sheet';
import { useWendaoNow, useWendaoDeadline } from '../context';
import EnemyArt from '../art/EnemyArt';
import ChapterScene from '../art/Scene';
import MapAdvisorPanel from './MapAdvisorPanel';
import { mapAdvisorView } from './map_advisor';
import TeamPicker, { readyTeam } from './TeamPicker';
import { QinglanMotif } from './QinglanArt';
import {
  ALL_SUBMAP_SIDES,
  GUIXU_SEA_NODES,
  GUIXU_SEA_SIDE,
  QINGLAN_LAMP_NODES,
  QINGLAN_LAMP_SIDE,
  REGIONAL_MYSTERY_SIDES,
  getChapterText,
  getGuixuEnemyNames,
  getGuixuSeaMeta,
  getKeyText,
  getNodeKindNames,
  getNodeText,
  getPostEpilogueHint,
  getQinglanLampMeta,
  getRegionalQuestsMeta,
  getSideText,
  storyLines,
} from './text';
import './qinglan.css';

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
  if (!node) return 'locked';
  const record = hero.nodes[node.id];
  const open = hero.open.includes(node.id);
  if (Number.isSafeInteger(hero.ready?.[node.id]) && hero.ready[node.id] > now)
    return 'cooling';
  if (open) return record?.clears ? 'repeat' : 'open';
  if (record?.clears) return 'done';
  return 'locked';
}

// 历练地图：一章一张可拖拽平移的水墨图，节点之间连着前置关系的线；点选节点弹出底部抽屉查看详情、排阵与开战。
// 支线节点小一号、描双圈，只连本支线里的线，从主线进支线的那一条不画(前置写在详情里)，免得一条线横穿整张图。
const MapPanel = ({
  info,
  hero: snapshot,
  res,
  pills,
  dueling,
  now: nowProp,
  busy,
  selected,
  nodeSheetOpen = false,
  focus,
  returnOrigin = null,
  onReturnOrigin,
  onSelect,
  onCloseNode,
  onVisit,
  onFight,
  onStory,
}) => {
  const { t } = useTranslation();
  // 精简快照可能缺少通关表或开放列表。已有的 open（包括空数组）始终优先。
  const hero = useMemo(() => {
    if (snapshot?.nodes && Array.isArray(snapshot.open)) return snapshot;
    const nodes = snapshot?.nodes ?? {};
    const open = Array.isArray(snapshot?.open)
      ? snapshot.open
      : (Array.isArray(info?.nodes) ? info.nodes : [])
          .filter(
            (node) =>
              node?.chapter <= snapshot?.realm &&
              !(node.kind === 'story' && nodes[node.id]?.clears > 0) &&
              Array.isArray(node.requires) &&
              node.requires.every((id) => nodes[id]?.clears > 0),
          )
          .map((node) => node.id);
    return { ...snapshot, nodes, open };
  }, [snapshot, info?.nodes]);
  // 地图只在采集节点解锁时改变；精确到秒的剩余时间由抽屉里的文字单独订阅。
  const deadlines = useMemo(
    () => Object.values(hero.ready || {}).filter(Number.isSafeInteger),
    [hero.ready],
  );
  // Explicit clocks used by older hosts also advance once a second. Only
  // pass the latest elapsed gather deadline across the memo boundary.
  const readyThrough = useWendaoDeadline(
    deadlines,
    nowProp == null
      ? undefined
      : deadlines.reduce(
          (last, at) => (at <= nowProp && at > last ? at : last),
          0,
        ),
  );
  const now = nowProp ?? readyThrough;
  const { chapters, texts, kinds, qlMeta, gxMeta, regionalMetas } = useMemo(
    () => ({
      chapters: getChapterText(t),
      texts: getNodeText(t),
      kinds: getNodeKindNames(t),
      qlMeta: getQinglanLampMeta(t),
      gxMeta: getGuixuSeaMeta(t),
      regionalMetas: getRegionalQuestsMeta(t),
    }),
    [t],
  );
  const {
    nodes,
    byId,
    qlNodes,
    gxNodes,
    regionalNodesBySide,
    availableRegionalSides,
  } = useMemo(() => {
    const nodes = [];
    for (const node of Array.isArray(info?.nodes) ? info.nodes : []) {
      if (typeof node?.id !== 'string' || !Object.hasOwn(texts, node.id))
        continue;
      nodes.push(
        Array.isArray(node.requires) ? node : { ...node, requires: [] },
      );
    }
    const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
    const qlNodes = nodes.filter((node) => node.side === QINGLAN_LAMP_SIDE);
    const gxNodes = nodes.filter((node) => node.side === GUIXU_SEA_SIDE);
    const regionalNodesBySide = Object.fromEntries(
      REGIONAL_MYSTERY_SIDES.map((side) => [
        side,
        nodes.filter((node) => node.side === side),
      ]),
    );
    const availableRegionalSides = REGIONAL_MYSTERY_SIDES.filter(
      (side) => regionalNodesBySide[side].length > 0,
    );
    return {
      nodes,
      byId,
      qlNodes,
      gxNodes,
      regionalNodesBySide,
      availableRegionalSides,
    };
  }, [info?.nodes, texts]);
  const hasQinglanLamp = qlNodes.length > 0;
  const hasGuixuSea = gxNodes.length > 0;
  const hasSubmapSide = (side) => {
    if (side === QINGLAN_LAMP_SIDE) return hasQinglanLamp;
    if (side === GUIXU_SEA_SIDE) return hasGuixuSea;
    return availableRegionalSides.includes(side);
  };
  const submapChapterFor = (side) => {
    if (side === QINGLAN_LAMP_SIDE) return 0;
    if (side === GUIXU_SEA_SIDE) return 4;
    return regionalMetas[side]?.chapter ?? 0;
  };
  const guixuUnlocked = (hero.nodes?.c5_epilogue?.clears || 0) > 0;
  const reached = Math.min(
    Number.isSafeInteger(hero.realm) && hero.realm >= 0 ? hero.realm : 0,
    Number.isSafeInteger(info?.chapters) && info.chapters > 0
      ? info.chapters - 1
      : chapters.length - 1,
    chapters.length - 1,
  );
  const selectedNode = selected ? byId[selected] : null;
  const selectedChapter = selectedNode?.chapter;
  const focusedChapter =
    typeof focus?.chapter === 'number' && focus.chapter >= 0
      ? Math.min(focus.chapter, reached)
      : undefined;
  const [chapter, setChapter] = useState(
    selectedChapter ?? focusedChapter ?? reached,
  );
  const [layer, setLayer] = useState(() => {
    const candidate =
      (selectedNode?.side && ALL_SUBMAP_SIDES.has(selectedNode.side)
        ? selectedNode.side
        : null) ||
      (focus?.layer && ALL_SUBMAP_SIDES.has(focus.layer)
        ? focus.layer
        : null) ||
      (byId[focus?.node]?.side && ALL_SUBMAP_SIDES.has(byId[focus?.node].side)
        ? byId[focus?.node].side
        : null);
    if (candidate && hasSubmapSide(candidate)) {
      return candidate;
    }
    return 'main';
  });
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
      setLayer('main');
    }
  }, [reached]);

  // 从顶上的目标点或待办过来时，先按节点所属图层切换(主图或子图)，再定位到对应章节。
  useEffect(() => {
    if (!selected) return;
    const target = byId[selected];
    if (!target) return;
    if (
      target.side &&
      ALL_SUBMAP_SIDES.has(target.side) &&
      hasSubmapSide(target.side)
    ) {
      setChapter(submapChapterFor(target.side));
      setLayer(target.side);
      return;
    }
    if (target.chapter <= reached) {
      setChapter(target.chapter);
      setLayer('main');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, hasQinglanLamp, hasGuixuSea, availableRegionalSides.length]);

  // 从世界地图点「去历练」或「追查线索」时消费跳转指令，避免突破后被旧跳转拉回前章。
  const lastFocusSeq = useRef(null);
  useEffect(() => {
    if (!focus?.seq || focus.seq === lastFocusSeq.current) return;
    const focusNode = focus.node ? byId[focus.node] : null;
    const targetSide =
      (focus.layer && ALL_SUBMAP_SIDES.has(focus.layer) ? focus.layer : null) ||
      (focusNode?.side && ALL_SUBMAP_SIDES.has(focusNode.side)
        ? focusNode.side
        : null);
    if (targetSide && hasSubmapSide(targetSide)) {
      lastFocusSeq.current = focus.seq;
      setChapter(submapChapterFor(targetSide));
      setLayer(targetSide);
      return;
    }
    if (typeof focus.chapter === 'number' && focus.chapter >= 0) {
      lastFocusSeq.current = focus.seq;
      setChapter(Math.min(focus.chapter, reached));
      setLayer('main');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    focus,
    reached,
    hasQinglanLamp,
    hasGuixuSea,
    availableRegionalSides.length,
    byId,
  ]);

  const inQinglanLayer = hasQinglanLamp && layer === QINGLAN_LAMP_SIDE;
  const inRegionalLayer = availableRegionalSides.includes(layer);
  const activeRegionalMeta = inRegionalLayer ? regionalMetas[layer] : null;
  const activeRegionalNodes = inRegionalLayer ? regionalNodesBySide[layer] : [];
  const inGuixuLayer = hasGuixuSea && layer === GUIXU_SEA_SIDE;
  // 主图过滤独立子图层(四大山河奇遇与归墟海)，保持 1-5 章节点布局与主线分母不变。
  const shown = inQinglanLayer
    ? qlNodes
    : inRegionalLayer
      ? activeRegionalNodes
      : inGuixuLayer
        ? gxNodes
        : nodes.filter(
            (node) =>
              node.chapter === chapter && !ALL_SUBMAP_SIDES.has(node.side),
          );
  const fallback =
    shown.find((node) => nodeState(node, hero, now) === 'open') ||
    shown.find((node) => hero.open.includes(node.id)) ||
    shown[0];
  const current =
    selected &&
    byId[selected] &&
    (inQinglanLayer
      ? byId[selected].side === QINGLAN_LAMP_SIDE
      : inRegionalLayer
        ? byId[selected].side === layer
        : inGuixuLayer
          ? byId[selected].side === GUIXU_SEA_SIDE
          : byId[selected].chapter === chapter &&
            !ALL_SUBMAP_SIDES.has(byId[selected].side))
      ? byId[selected]
      : fallback;
  const currentId = current?.id || null;

  const gxClearedCount = GUIXU_SEA_NODES.filter(
    (id) => (hero.nodes[id]?.clears || 0) > 0,
  ).length;
  const gxStepStatusText = (node) => {
    const st = nodeState(node, hero, now);
    if (st === 'done' || st === 'repeat') {
      const pick = hero.nodes[node.id]?.pick;
      const pickedLabel = texts[node.id]?.options?.[pick]?.label;
      if (pickedLabel) {
        return t('已完成 · {{label}} · 点此回顾', { label: pickedLabel });
      }
      return node.kind === 'story'
        ? t('已完成 · 点此回顾')
        : t('已击破 · 点此再战');
    }
    if (st === 'open') return t('当前可前往');
    if (node.id === 'gx_letter') return t('需先完成第五章尾声「问道于心」');
    if (node.chapter > hero.realm) {
      return node.chapter >= 6 ? t('需突破合体境') : t('需突破炼虚境');
    }
    const missing = (node.requires || []).filter(
      (id) => !(hero.nodes[id]?.clears > 0),
    );
    if (missing.length > 0) {
      return t('需先完成：{{nodes}}', {
        nodes: missing.map((id) => texts[id]?.name || id).join('、'),
      });
    }
    return t('尚未解锁');
  };

  const qlClearedCount = QINGLAN_LAMP_NODES.filter(
    (id) => (hero.nodes[id]?.clears || 0) > 0,
  ).length;
  const qlPavilionDone = (hero.nodes.ql_pavilion?.clears || 0) > 0;
  const qlWellDone = (hero.nodes.ql_well?.clears || 0) > 0;
  const qlCaveDone = (hero.nodes.ql_cave?.clears || 0) > 0;
  const qlReturnDone = (hero.nodes.ql_return?.clears || 0) > 0;
  const qlWellPick = hero.nodes.ql_well?.pick || '';
  const qlWellLandmarkTarget =
    selected === 'ql_return' ||
    qlCaveDone ||
    qlReturnDone ||
    hero.open.includes('ql_return')
      ? 'ql_return'
      : 'ql_well';
  const qlWellLandmarkState = (() => {
    if (hero.open.includes('ql_return') || hero.open.includes('ql_well')) {
      return 'open';
    }
    if (qlReturnDone || qlWellDone) return 'done';
    return 'locked';
  })();
  const qlStepStatusText = (node) => {
    const st = nodeState(node, hero, now);
    if (st === 'done') {
      const pick = hero.nodes[node.id]?.pick;
      const pickedLabel = texts[node.id]?.options?.[pick]?.label;
      return pickedLabel
        ? t('已完成 · {{label}} · 点此回顾', { label: pickedLabel })
        : t('已完成 · 点此回顾');
    }
    if (st === 'open') return t('当前可前往');
    if (node.id === 'ql_well') return t('需先到落枫镇');
    if (node.id === 'ql_pavilion') {
      return qlWellDone
        ? t('山魈堵住了林道 · 需先过山魈作乱')
        : t('需先探查落枫镇旧井并过山魈作乱');
    }
    if (node.id === 'ql_cave') return t('需先在黑松亭查明石碑线索');
    if (node.id === 'ql_return') {
      return qlCaveDone
        ? t('需先平定雾隐谷的九幽裂隙')
        : t('需先解开三纹石门并过九幽裂隙');
    }
    return t('尚未解锁');
  };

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

  const regionalStepStatusText = (node, meta) => {
    const st = nodeState(node, hero, now);
    if (st === 'done') {
      const pick = hero.nodes[node.id]?.pick;
      const pickedLabel = texts[node.id]?.options?.[pick]?.label;
      return pickedLabel
        ? t('已完成 · {{label}} · 点此回顾', { label: pickedLabel })
        : t('已完成 · 点此回顾');
    }
    if (st === 'open') return t('当前可前往');
    if (node.chapter > hero.realm) {
      return t('需先突破进入{{place}}', { place: meta.regionName });
    }
    if (node.id === meta.startNode) return meta.prereqHint;
    const missing = (node.requires || []).filter(
      (id) => !(hero.nodes[id]?.clears > 0),
    );
    if (missing.length > 0) {
      return t('需先完成：{{nodes}}', {
        nodes: missing.map((id) => texts[id]?.name || id).join('、'),
      });
    }
    return t('尚未解锁');
  };

  // 切章或选中指定节点时自动居中滚到目标节点，免去在画布里手动找路。
  useEffect(() => {
    if (!inQinglanLayer && !inRegionalLayer && !inGuixuLayer && currentId) {
      centerOnNode(currentId, 'auto');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, currentId, inQinglanLayer, inRegionalLayer, inGuixuLayer]);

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
      : (KIND_ICONS[current.kind] ?? Compass)
    : Compass;

  return (
    <div className='jn-map-wrap'>
      <div className='jn-chapters' role='tablist' aria-label={t('地图')}>
        {chapters.map((ch, index) => (
          <button
            type='button'
            role='tab'
            aria-selected={
              !inQinglanLayer &&
              !inRegionalLayer &&
              !inGuixuLayer &&
              chapter === index
            }
            key={index}
            className={`jn-chapter ${!inQinglanLayer && !inRegionalLayer && !inGuixuLayer && chapter === index ? 'is-active' : ''}`}
            disabled={index > reached}
            onClick={() => {
              setLayer('main');
              setChapter(index);
            }}
          >
            {index > reached && <Lock size={11} aria-hidden />}
            <span>{ch.name}</span>
          </button>
        ))}
        {hasQinglanLamp && (
          <button
            type='button'
            role='tab'
            aria-selected={inQinglanLayer}
            data-testid='journey-layer-qinglan'
            className={`jn-chapter ${inQinglanLayer ? 'is-active' : ''}`}
            onClick={() => {
              setChapter(0);
              setLayer(QINGLAN_LAMP_SIDE);
            }}
          >
            <Sparkles size={11} aria-hidden />
            <span>
              {t('奇遇 · {{name}}', { name: qlMeta.title })} {qlClearedCount}/
              {QINGLAN_LAMP_NODES.length}
            </span>
          </button>
        )}
        {availableRegionalSides.map((side) => {
          const meta = regionalMetas[side];
          const isThisLayer = layer === side;
          if (!isThisLayer && reached < meta.chapter) return null;
          const doneCount = meta.nodes.filter(
            (id) => (hero.nodes[id]?.clears || 0) > 0,
          ).length;
          return (
            <button
              key={side}
              type='button'
              role='tab'
              aria-selected={isThisLayer}
              data-testid={`journey-layer-${side}`}
              className={`jn-chapter ${isThisLayer ? 'is-active' : ''}`}
              onClick={() => {
                setChapter(meta.chapter);
                setLayer(side);
              }}
            >
              <Sparkles size={11} aria-hidden />
              <span>
                {t('奇遇 · {{name}}', { name: meta.title })} {doneCount}/
                {meta.nodes.length}
              </span>
            </button>
          );
        })}
        {hasGuixuSea && (guixuUnlocked || reached >= 4) && (
          <button
            type='button'
            role='tab'
            aria-selected={inGuixuLayer}
            data-testid='journey-layer-guixu'
            className={`jn-chapter ${inGuixuLayer ? 'is-active' : ''}`}
            onClick={() => {
              setChapter(4);
              setLayer(GUIXU_SEA_SIDE);
            }}
          >
            {guixuUnlocked ? (
              <Compass size={11} aria-hidden />
            ) : (
              <Lock size={11} aria-hidden />
            )}
            <span>
              {gxMeta.title} {gxClearedCount}/{GUIXU_SEA_NODES.length}
            </span>
          </button>
        )}
      </div>

      {inQinglanLayer ? (
        <>
          <div className='ql-layer-bar' data-testid='qinglan-submap-bar'>
            <span className='ql-layer-crumb'>
              {t('青岚山 › {{name}}', { name: qlMeta.title })}
              <span className='jn-muted na-tabular-nums'>
                {qlClearedCount}/{QINGLAN_LAMP_NODES.length}
              </span>
            </span>
            <div className='ql-layer-actions'>
              {returnOrigin?.part === 'world' && onReturnOrigin && (
                <button
                  type='button'
                  className='ql-layer-btn'
                  data-testid='qinglan-return-world'
                  onClick={() => onReturnOrigin(returnOrigin)}
                >
                  <ArrowLeft size={12} aria-hidden />
                  <span>{t('返回世界')}</span>
                </button>
              )}
              <button
                type='button'
                className='ql-layer-btn'
                data-testid='qinglan-back-ch1'
                onClick={() => {
                  setLayer('main');
                  setChapter(0);
                }}
              >
                <span>{t('第一章主图')}</span>
              </button>
            </div>
          </div>

          <div
            className='ql-submap-frame is-ch1'
            data-testid='qinglan-submap-canvas'
          >
            <ChapterScene chapter={0} className='jn-map-scene' />
            <svg
              className='jn-map-lines'
              viewBox='0 0 100 100'
              preserveAspectRatio='none'
              aria-hidden
            >
              <line
                x1={18}
                y1={72}
                x2={43}
                y2={32}
                className={`is-side ${qlWellDone ? 'is-lit' : ''}`}
              />
              <line
                x1={43}
                y1={32}
                x2={78}
                y2={30}
                className={`is-side ${qlPavilionDone ? 'is-lit' : ''}`}
              />
              <path
                d='M 78 30 Q 62 76 18 72'
                fill='none'
                stroke={qlCaveDone ? 'var(--wd-red)' : 'var(--wd-ink)'}
                strokeOpacity={qlCaveDone ? 0.78 : 0.35}
                strokeWidth='1.6'
                strokeDasharray={qlCaveDone ? undefined : '2 5'}
                vectorEffect='non-scaling-stroke'
              />
            </svg>

            {qlReturnDone &&
              (qlWellPick === 'lamp' || qlWellPick === 'reflection') && (
                <span className='ql-submap-motif'>
                  <QinglanMotif kind={qlWellPick} />
                  <span>{qlMeta.endings[qlWellPick]?.badge}</span>
                </span>
              )}

            {/* 地标 1：落枫镇旧井 (18,72)，合并初访 ql_well 与回访 ql_return，避免重叠点击区 */}
            {byId.ql_well && (
              <button
                type='button'
                className={`jn-node ql-submap-node is-story is-${qlWellLandmarkState} is-side ${current?.id === 'ql_well' || current?.id === 'ql_return' ? 'is-selected' : ''}`}
                style={{ left: '18%', top: '72%' }}
                aria-label={texts.ql_well.place}
                data-node-id={qlWellLandmarkTarget}
                data-testid='ql-landmark-well'
                onClick={() => onSelect(qlWellLandmarkTarget)}
              >
                <span className='jn-node-dot'>
                  {qlWellLandmarkState === 'locked' ? (
                    <Lock size={15} aria-hidden />
                  ) : (
                    <BookOpen size={15} aria-hidden />
                  )}
                  {qlWellLandmarkState === 'done' && (
                    <Check size={10} className='jn-node-check' aria-hidden />
                  )}
                </span>
                <span className='jn-node-name'>{texts.ql_well.place}</span>
                <span className='ql-submap-place'>
                  {qlReturnDone
                    ? t('初访 · 回灯')
                    : qlCaveDone
                      ? t('回到旧井')
                      : texts.ql_well.name}
                </span>
              </button>
            )}

            {/* 地标 2：黑松亭 (43,32) */}
            {byId.ql_pavilion &&
              (() => {
                const st = nodeState(byId.ql_pavilion, hero, now);
                return (
                  <button
                    type='button'
                    className={`jn-node ql-submap-node is-story is-${st} is-side ${current?.id === 'ql_pavilion' ? 'is-selected' : ''}`}
                    style={{ left: '43%', top: '32%' }}
                    aria-label={texts.ql_pavilion.place}
                    data-node-id='ql_pavilion'
                    data-testid='ql-landmark-pavilion'
                    onClick={() => onSelect('ql_pavilion')}
                  >
                    <span className='jn-node-dot'>
                      {st === 'locked' ? (
                        <Lock size={15} aria-hidden />
                      ) : (
                        <BookOpen size={15} aria-hidden />
                      )}
                      {st === 'done' && (
                        <Check
                          size={10}
                          className='jn-node-check'
                          aria-hidden
                        />
                      )}
                    </span>
                    <span className='jn-node-name'>
                      {texts.ql_pavilion.place}
                    </span>
                    <span className='ql-submap-place'>
                      {texts.ql_pavilion.name}
                    </span>
                  </button>
                );
              })()}

            {/* 地标 3：古修洞府 (78,30)，未过黑松亭时只显示「未知地点」 */}
            {byId.ql_cave &&
              (() => {
                const st = nodeState(byId.ql_cave, hero, now);
                const label = qlPavilionDone
                  ? texts.ql_cave.place
                  : qlMeta.unknownPlace;
                return (
                  <button
                    type='button'
                    className={`jn-node ql-submap-node is-story is-${st} is-side ${current?.id === 'ql_cave' ? 'is-selected' : ''}`}
                    style={{ left: '78%', top: '30%' }}
                    aria-label={label}
                    data-node-id='ql_cave'
                    data-testid='ql-landmark-cave'
                    onClick={() => onSelect('ql_cave')}
                  >
                    <span className='jn-node-dot'>
                      {st === 'locked' ? (
                        <Lock size={15} aria-hidden />
                      ) : (
                        <BookOpen size={15} aria-hidden />
                      )}
                      {st === 'done' && (
                        <Check
                          size={10}
                          className='jn-node-check'
                          aria-hidden
                        />
                      )}
                    </span>
                    <span className='jn-node-name'>{label}</span>
                    {qlPavilionDone && (
                      <span className='ql-submap-place'>
                        {texts.ql_cave.name}
                      </span>
                    )}
                  </button>
                );
              })()}
          </div>

          <ol className='ql-step-list' data-testid='qinglan-step-list'>
            {qlNodes.map((node, index) => {
              const st = nodeState(node, hero, now);
              const own = texts[node.id];
              const hideCave = node.id === 'ql_cave' && !qlPavilionDone;
              const placeTitle = hideCave ? qlMeta.unknownPlace : own.place;
              const stepTitle = hideCave ? t('尚待查明') : own.name;
              return (
                <li key={node.id}>
                  <button
                    type='button'
                    className={`ql-step-item is-${st} ${current?.id === node.id ? 'is-selected' : ''}`}
                    data-testid={`ql-step-${node.id}`}
                    onClick={() => onSelect(node.id)}
                  >
                    <span className='ql-step-num na-tabular-nums'>
                      {st === 'done' ? (
                        <Check size={13} aria-hidden />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className='ql-step-body'>
                      <span className='ql-step-head'>
                        <strong>{placeTitle}</strong>
                        <small>{stepTitle}</small>
                      </span>
                      <span className='ql-step-status'>
                        {qlStepStatusText(node)}
                      </span>
                    </span>
                    <ChevronRight
                      size={14}
                      className='jn-frontier-go'
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      ) : inRegionalLayer && activeRegionalMeta ? (
        (() => {
          const meta = activeRegionalMeta;
          const regClearedCount = meta.nodes.filter(
            (id) => (hero.nodes[id]?.clears || 0) > 0,
          ).length;
          const regDone = regClearedCount === meta.nodes.length;
          const startPick = hero.nodes[meta.startNode]?.pick || '';
          const endingBadge = regDone ? meta.endings[startPick]?.badge : '';
          return (
            <>
              <div
                className='ql-layer-bar'
                data-testid={`regional-submap-bar-${meta.side}`}
              >
                <span className='ql-layer-crumb'>
                  {t('{{region}} › {{name}}', {
                    region: meta.regionName,
                    name: meta.title,
                  })}
                  <span className='jn-muted na-tabular-nums'>
                    {regClearedCount}/{meta.nodes.length}
                  </span>
                </span>
                <div className='ql-layer-actions'>
                  {returnOrigin?.part === 'world' && onReturnOrigin && (
                    <button
                      type='button'
                      className='ql-layer-btn'
                      data-testid='regional-return-world'
                      onClick={() => onReturnOrigin(returnOrigin)}
                    >
                      <ArrowLeft size={12} aria-hidden />
                      <span>{t('返回世界')}</span>
                    </button>
                  )}
                  <button
                    type='button'
                    className='ql-layer-btn'
                    data-testid={`regional-back-ch-${meta.side}`}
                    onClick={() => {
                      setLayer('main');
                      setChapter(Math.min(meta.chapter, reached));
                    }}
                  >
                    <span>{meta.chapterLabel}</span>
                  </button>
                </div>
              </div>

              <div
                className={`ql-submap-frame is-ch${meta.chapter + 1}`}
                data-testid={`regional-submap-canvas-${meta.side}`}
              >
                <ChapterScene chapter={meta.chapter} className='jn-map-scene' />
                <svg
                  className='jn-map-lines'
                  viewBox='0 0 100 100'
                  preserveAspectRatio='none'
                  aria-hidden
                >
                  {activeRegionalNodes.flatMap((node) =>
                    (node.requires || [])
                      .filter((id) => byId[id]?.side === meta.side)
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
                            className={`is-side ${lit ? 'is-lit' : ''}`}
                          />
                        );
                      }),
                  )}
                </svg>

                {endingBadge && (
                  <span className='ql-submap-motif'>
                    <Sparkles size={13} aria-hidden />
                    <span>{endingBadge}</span>
                  </span>
                )}

                {activeRegionalNodes.map((node) => {
                  const st = nodeState(node, hero, now);
                  const own = texts[node.id];
                  return (
                    <button
                      type='button'
                      key={node.id}
                      className={`jn-node ql-submap-node is-story is-${st} is-side ${current?.id === node.id ? 'is-selected' : ''}`}
                      style={{ left: `${own.x}%`, top: `${own.y}%` }}
                      aria-label={own.place || own.name}
                      data-node-id={node.id}
                      data-testid={`regional-landmark-${node.id}`}
                      onClick={() => onSelect(node.id)}
                    >
                      <span className='jn-node-dot'>
                        {st === 'locked' ? (
                          <Lock size={15} aria-hidden />
                        ) : (
                          <BookOpen size={15} aria-hidden />
                        )}
                        {st === 'done' && (
                          <Check
                            size={10}
                            className='jn-node-check'
                            aria-hidden
                          />
                        )}
                      </span>
                      <span className='jn-node-name'>
                        {own.place || own.name}
                      </span>
                      <span className='ql-submap-place'>{own.name}</span>
                    </button>
                  );
                })}
              </div>

              <ol
                className='ql-step-list'
                data-testid={`regional-step-list-${meta.side}`}
              >
                {activeRegionalNodes.map((node, index) => {
                  const st = nodeState(node, hero, now);
                  const own = texts[node.id];
                  return (
                    <li key={node.id}>
                      <button
                        type='button'
                        className={`ql-step-item is-${st} ${current?.id === node.id ? 'is-selected' : ''}`}
                        data-testid={`regional-step-${node.id}`}
                        onClick={() => onSelect(node.id)}
                      >
                        <span className='ql-step-num na-tabular-nums'>
                          {st === 'done' ? (
                            <Check size={13} aria-hidden />
                          ) : (
                            index + 1
                          )}
                        </span>
                        <span className='ql-step-body'>
                          <span className='ql-step-head'>
                            <strong>{own.place || own.name}</strong>
                            <small>{own.name}</small>
                          </span>
                          <span className='ql-step-status'>
                            {regionalStepStatusText(node, meta)}
                          </span>
                        </span>
                        <ChevronRight
                          size={14}
                          className='jn-frontier-go'
                          aria-hidden
                        />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </>
          );
        })()
      ) : inGuixuLayer ? (
        <>
          <div className='ql-layer-bar' data-testid='guixu-submap-bar'>
            <span className='ql-layer-crumb'>
              {t('{{sub}} › {{name}}', {
                sub: gxMeta.subtitle,
                name: gxMeta.title,
              })}
              <span className='jn-muted na-tabular-nums'>
                {gxClearedCount}/{GUIXU_SEA_NODES.length}
              </span>
            </span>
            <div className='ql-layer-actions'>
              {hero.steps >= 50 && (
                <span
                  className='wd-guixu-steps-badge'
                  data-testid='guixu-summit-badge'
                >
                  <Sparkles size={11} aria-hidden />
                  <span>{gxMeta.summitBadge}</span>
                </span>
              )}
              <button
                type='button'
                className='ql-layer-btn'
                data-testid='guixu-back-ch5'
                onClick={() => {
                  setLayer('main');
                  setChapter(4);
                }}
              >
                <span>{t('第五章主图')}</span>
              </button>
            </div>
          </div>

          <div
            className='ql-submap-frame is-ch5 is-guixu'
            data-testid='guixu-submap-canvas'
          >
            <ChapterScene chapter={4} className='jn-map-scene' />
            <svg
              className='jn-map-lines'
              viewBox='0 0 100 100'
              preserveAspectRatio='none'
              aria-hidden
            >
              {gxNodes.flatMap((node) =>
                (node.requires || [])
                  .filter((id) => byId[id]?.side === GUIXU_SEA_SIDE)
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
                        className={`is-side ${lit ? 'is-lit' : ''}`}
                      />
                    );
                  }),
              )}
            </svg>

            {gxNodes.map((node) => {
              const st = nodeState(node, hero, now);
              const Icon =
                st === 'locked' ? Lock : (KIND_ICONS[node.kind] ?? Compass);
              const own = texts[node.id];
              return (
                <button
                  type='button'
                  key={node.id}
                  className={`jn-node ql-submap-node is-${node.kind} is-${st} is-side ${current?.id === node.id ? 'is-selected' : ''}`}
                  style={{ left: `${own.x}%`, top: `${own.y}%` }}
                  aria-label={own.name}
                  data-node-id={node.id}
                  data-testid={`gx-landmark-${node.id}`}
                  onClick={() => onSelect(node.id)}
                >
                  <span className='jn-node-dot'>
                    <Icon size={node.kind === 'boss' ? 18 : 15} aria-hidden />
                    {(st === 'done' || st === 'repeat') && (
                      <Check size={10} className='jn-node-check' aria-hidden />
                    )}
                  </span>
                  <span className='jn-node-name'>{own.name}</span>
                  {st === 'locked' && node.chapter > hero.realm ? (
                    <span className='ql-submap-place'>
                      {node.chapter >= 6
                        ? t('需突破合体境')
                        : t('需突破炼虚境')}
                    </span>
                  ) : (
                    own.place &&
                    own.place !== own.name && (
                      <span className='ql-submap-place'>{own.place}</span>
                    )
                  )}
                </button>
              );
            })}
          </div>

          <ol className='ql-step-list' data-testid='guixu-step-list'>
            {gxNodes.map((node, index) => {
              const st = nodeState(node, hero, now);
              const own = texts[node.id];
              return (
                <li key={node.id}>
                  <button
                    type='button'
                    className={`ql-step-item is-${st} ${current?.id === node.id ? 'is-selected' : ''}`}
                    data-testid={`gx-step-${node.id}`}
                    onClick={() => onSelect(node.id)}
                  >
                    <span className='ql-step-num na-tabular-nums'>
                      {st === 'done' || st === 'repeat' ? (
                        <Check size={13} aria-hidden />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className='ql-step-body'>
                      <span className='ql-step-head'>
                        <strong>{own.name}</strong>
                        <small>{kinds[node.kind]}</small>
                      </span>
                      <span className='ql-step-status'>
                        {gxStepStatusText(node)}
                      </span>
                    </span>
                    <ChevronRight
                      size={14}
                      className='jn-frontier-go'
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <>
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
                  const Icon =
                    state === 'locked'
                      ? Lock
                      : (KIND_ICONS[node.kind] ?? Compass);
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
                        <Icon
                          size={node.kind === 'boss' ? 19 : 15}
                          aria-hidden
                        />
                        {state === 'done' || state === 'repeat' ? (
                          <Check
                            size={10}
                            className='jn-node-check'
                            aria-hidden
                          />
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
        </>
      )}

      <MapAdvisorPanel
        {...mapAdvisorView({
          info,
          hero: snapshot,
          res,
          pills,
          dueling,
          readyThrough,
        })}
        texts={texts}
      />
      {current && (
        <NodeDetailSheet
          key={current.id}
          open={Boolean(nodeSheetOpen)}
          onClose={onCloseNode}
          onStory={onStory}
          onJumpNode={(targetId) => {
            const target = byId[targetId];
            if (target && !ALL_SUBMAP_SIDES.has(target.side)) {
              setLayer('main');
              setChapter(Math.min(target.chapter, reached));
            }
            onSelect(targetId);
          }}
          info={info}
          byId={byId}
          texts={texts}
          node={current}
          hero={hero}
          now={nowProp}
          busy={busy}
          state={currentState}
          onVisit={onVisit}
          onFight={onFight}
        />
      )}
    </div>
  );
};

const NodeCooldown = ({ until, now: nowProp }) => {
  const { t } = useTranslation();
  const now = useWendaoNow((time) => nowProp ?? time);
  return (
    <span className='jn-lock'>
      {t('{{left}}后可以再来', {
        left: formatLeft(until - now, t),
      })}
    </span>
  );
};

const NodeDetailSheet = ({
  open,
  onClose,
  onStory,
  onJumpNode,
  info,
  byId,
  texts,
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
  const companions = Array.isArray(hero.companions)
    ? hero.companions.filter(Boolean)
    : [];
  const text = useDungeonText();
  const sectText = useSectText();
  const kinds = getNodeKindNames(t);
  const keys = getKeyText(t);
  const chapters = getChapterText(t);
  const enemyNames = { ...getEnemyNames(t), ...getGuixuEnemyNames(t) };
  const sides = getSideText(t);
  const qlMeta = getQinglanLampMeta(t);
  const regionalMetas = getRegionalQuestsMeta(t);
  const regionalMeta = REGIONAL_MYSTERY_SIDES.includes(node.side)
    ? regionalMetas[node.side]
    : null;
  const isRegionalPuzzle = Boolean(
    regionalMeta && node.id === regionalMeta.puzzleNode,
  );
  const isRegionalEnd = Boolean(
    regionalMeta && node.id === regionalMeta.endNode,
  );
  const regionalStartPick = regionalMeta
    ? hero.nodes[regionalMeta.startNode]?.pick || ''
    : '';
  const regionalEssenceBonus = isRegionalEnd
    ? regionalMeta?.essenceBonus || 0
    : 0;
  const own = texts[node.id];
  const clears = hero.nodes[node.id]?.clears || 0;
  const first = clears === 0;
  const equipQualities = getEquipQualityText(t);
  const firstEssence = first ? Number(node.first_essence || 0) : 0;
  const minQuality = node.first_gear_min_quality;
  const firstGearGuarantee =
    first &&
    Number.isInteger(minQuality) &&
    minQuality >= 0 &&
    minQuality < equipQualities.length;
  const maxBag = info.equip?.max_bag || 0;
  const showBagWarning =
    first &&
    Number.isInteger(minQuality) &&
    state === 'open' &&
    maxBag > 0 &&
    (hero.gear_bag?.length ?? 0) >= maxBag;
  const picked = own.options?.[hero.nodes[node.id]?.pick];
  const lines = storyLines(node.id, own, hero.nodes, hero);
  const fights = ['combat', 'elite', 'boss'].includes(node.kind);
  const Icon = KIND_ICONS[node.kind] ?? Compass;

  const isQlCave = node.id === 'ql_cave';
  const qlPavilionDone = (hero.nodes.ql_pavilion?.clears || 0) > 0;
  const hideCaveDetails = isQlCave && !qlPavilionDone;
  const isQlWellLandmark = node.id === 'ql_well' || node.id === 'ql_return';
  const qlWellCleared = (hero.nodes.ql_well?.clears || 0) > 0;
  const qlReturnCleared = (hero.nodes.ql_return?.clears || 0) > 0;
  const qlWellPick = hero.nodes.ql_well?.pick || '';

  let lock = '';
  let missingMainReq = null;
  if (state === 'locked') {
    if (node.chapter > hero.realm) {
      lock =
        node.side === GUIXU_SEA_SIDE
          ? node.chapter >= 6
            ? t('需突破合体境方可踏入星宫深处')
            : t('需突破炼虚境方可潜入此深海节点')
          : t('要先突破到{{realm}}才能进入{{chapter}}', {
              realm: sectText.realms[node.chapter],
              chapter: chapters[node.chapter]?.place,
            });
    } else {
      const missing = node.requires.filter(
        (id) => !(hero.nodes[id]?.clears > 0),
      );
      missingMainReq = missing.find(
        (id) => byId[id] && !byId[id].side && hero.open.includes(id),
      );
      if (!missingMainReq) {
        missingMainReq = missing.find((id) => byId[id] && !byId[id].side);
      }
      if (node.id === 'ql_well') {
        lock = t('先到落枫镇');
      } else if (
        node.id === 'ql_pavilion' &&
        missing.includes('c1_imps') &&
        qlWellCleared
      ) {
        lock = t('山魈堵住了林道 · 先平定山魈作乱');
      } else {
        lock = t('先走过：{{nodes}}', {
          nodes: missing.map((id) => texts[id]?.name || id).join('、'),
        });
      }
    }
  }

  const repeatsLeft = hero.repeats_left;
  const reward =
    (first ? node.first : repeatsLeft === 0 ? null : node.repeat) ?? {};
  // Hero.clear adds the exact half point even when the event rounds it.
  const cultivation = Number.isSafeInteger(node.exp)
    ? node.exp / (first ? 1 : 2)
    : 0;
  // 什么都不给的剧情节点(比如只做抉择的)不摆空的奖励行。
  const rewarded =
    fights ||
    cultivation > 0 ||
    Object.values(reward).some((n) => n > 0) ||
    (first &&
      (node.relic ||
        node.potions?.length ||
        node.key ||
        regionalEssenceBonus > 0 ||
        firstEssence > 0 ||
        firstGearGuarantee));

  const openWellReview = (targetId) => {
    const targetText = texts[targetId];
    if (!targetText) return;
    onClose?.();
    onStory({
      lines: storyLines(targetId, targetText, hero.nodes),
      chapter: 0,
      title: targetText.name,
      doneLabel: t('合上'),
    });
  };

  const footer = (
    <div className='jn-detail-actions'>
      {lock && <span className='jn-lock'>{lock}</span>}
      {lock &&
        missingMainReq &&
        (node.side === QINGLAN_LAMP_SIDE || Boolean(regionalMeta)) &&
        onJumpNode && (
          <Button
            size='small'
            theme='light'
            data-testid='ql-jump-prereq'
            onClick={() => onJumpNode(missingMainReq)}
          >
            {t('前往{{name}}', {
              name: texts[missingMainReq]?.name || missingMainReq,
            })}
          </Button>
        )}
      {state === 'cooling' && (
        <NodeCooldown until={hero.ready[node.id]} now={now} />
      )}
      {showBagWarning && (
        <span
          className='jn-first-clear-warning'
          data-testid='journey-first-clear-bag-warning'
        >
          {t('行囊已满，首通法器将自动熔炼为器魂。可先整理行囊再开战。')}
        </span>
      )}
      {node.kind === 'story' && state === 'open' && isQlCave && (
        <Button
          theme='solid'
          disabled={busy}
          data-testid='ql-cave-start'
          onClick={() => {
            onClose?.();
            onStory({
              lines,
              chapter: node.chapter,
              title: own.name,
              doneLabel: t('确认点亮'),
              puzzle: {
                kind: 'qinglan_cave',
                wellPick: qlWellPick,
                cavePick: hero.nodes.ql_cave?.pick || '',
                review: false,
              },
              onDone: async (choice) => {
                if (!choice) return false;
                const data = await onVisit(node.id, choice);
                if (!data) return false;
                const resolved = data.hero?.nodes?.[node.id]?.pick || choice;
                const after = own.options?.[resolved]?.after;
                if (after?.length) {
                  onStory({
                    lines: after,
                    chapter: node.chapter,
                    title: own.name,
                    doneLabel: t('继续'),
                  });
                }
                return true;
              },
            });
          }}
        >
          {t('前往')}
        </Button>
      )}
      {node.kind === 'story' && state === 'open' && isRegionalPuzzle && (
        <Button
          theme='solid'
          disabled={busy}
          data-testid={`regional-puzzle-start-${node.id}`}
          onClick={() => {
            onClose?.();
            onStory({
              lines,
              chapter: node.chapter,
              title: own.name,
              doneLabel: t('确认'),
              choices: node.options?.map((option) => ({
                key: option.key,
                label: own.options?.[option.key]?.label,
              })),
              puzzle: {
                kind: 'regional_branch',
                side: node.side,
                startPick: regionalStartPick,
                pick: hero.nodes[node.id]?.pick || '',
                review: false,
              },
              onDone: async (choice) => {
                if (!choice) return false;
                const data = await onVisit(node.id, choice);
                if (!data) return false;
                const resolved = data.hero?.nodes?.[node.id]?.pick || choice;
                const after = own.options?.[resolved]?.after;
                if (after?.length) {
                  onStory({
                    lines: after,
                    chapter: node.chapter,
                    title: own.name,
                    doneLabel: t('继续'),
                  });
                }
                return true;
              },
            });
          }}
        >
          {t('前往')}
        </Button>
      )}
      {node.kind === 'story' &&
        state === 'open' &&
        !isQlCave &&
        !isRegionalPuzzle && (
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
                    ...Object.entries(option.reward || {})
                      .filter(([, n]) => n > 0)
                      .map(
                        ([res, n]) =>
                          `${sectText.resources[res]} +${formatAmount(n)}`,
                      ),
                    ...Object.entries(option.pills || {}).map(
                      ([pill, n]) => `${sectText.pills[pill]?.name} ×${n}`,
                    ),
                    ...Object.entries(option.rare || {}).map(
                      ([rare, n]) => `${sectText.rares[rare]} ×${n}`,
                    ),
                  ].join(' · '),
                })),
                onDone: async (choice) => {
                  const data = await onVisit(node.id, choice);
                  if (data && choice) {
                    const resolved =
                      data.hero?.nodes?.[node.id]?.pick || choice;
                    const after = own.options?.[resolved]?.after;
                    const summitExtra =
                      node.id === 'gx_stele' &&
                      hero?.steps >= 50 &&
                      own.summitBonus?.length
                        ? own.summitBonus
                        : [];
                    const combined = [...(after || []), ...summitExtra];
                    if (combined.length) {
                      onStory({
                        lines: combined,
                        chapter: node.chapter,
                        title: own.name,
                        doneLabel: t('继续'),
                      });
                    }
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
              puzzle: isQlCave
                ? {
                    kind: 'qinglan_cave',
                    wellPick: qlWellPick,
                    cavePick: hero.nodes.ql_cave?.pick || '',
                    review: true,
                  }
                : isRegionalPuzzle
                  ? {
                      kind: 'regional_branch',
                      side: node.side,
                      startPick: regionalStartPick,
                      pick: hero.nodes[node.id]?.pick || '',
                      review: true,
                    }
                  : undefined,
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
            const fight = () => onFight(node.id, readyTeam(team, companions));
            onClose?.();
            if (first && own.intro) {
              onStory({
                lines: own.intro,
                chapter: Math.min(node.chapter, 4),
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
          <span>{hideCaveDetails ? qlMeta.unknownPlace : own.name}</span>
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
        <p className='jn-desc'>
          {hideCaveDetails
            ? t('黑松林深处尚有一处未知地点，先去黑松亭查明石碑上的线索。')
            : own.desc || own.lines?.[0]?.text}
        </p>
        {node.id === 'c5_epilogue' && clears > 0 && (
          <p className='jn-muted' data-testid='epilogue-identity-hint'>
            {getPostEpilogueHint(t, hero.identity)}
          </p>
        )}
        {node.options?.length > 0 && !hideCaveDetails && (
          <p className='jn-muted'>
            {picked
              ? isQlCave
                ? t('已解开的石门次序：{{label}}', { label: picked.label })
                : isRegionalPuzzle
                  ? t('已通过的试炼路线：{{label}}', { label: picked.label })
                  : t('当时的抉择：{{label}}', { label: picked.label })
              : clears > 0 &&
                  (node.side === QINGLAN_LAMP_SIDE || Boolean(regionalMeta))
                ? t('缺少当初的抉择记录，无法还原该分支。')
                : isQlCave
                  ? t('需依黑松亭石碑的线索依次点亮「松、月、泉」三枚刻纹')
                  : isRegionalPuzzle
                    ? regionalMeta.puzzleTitle
                    : t('这一段要做一个抉择，选哪一边各有所得')}
          </p>
        )}
        {isRegionalEnd && clears > 0 && regionalMeta && (
          <div
            className='ql-ending-card'
            data-testid={`regional-ending-motif-${regionalMeta.side}`}
          >
            <div>
              <strong>
                {regionalMeta.endings[regionalStartPick]?.badge ||
                  regionalMeta.title}
              </strong>
              <p>
                {regionalMeta.endings[regionalStartPick]?.summary ||
                  t('缺少前置抉择记录，暂时无法还原结局印记。')}
              </p>
            </div>
          </div>
        )}
        {isQlWellLandmark && qlReturnCleared && (
          <div className='ql-ending-card' data-testid='ql-ending-motif'>
            <div className='ql-world-motif'>
              <QinglanMotif
                kind={
                  qlWellPick === 'lamp' || qlWellPick === 'reflection'
                    ? qlWellPick
                    : 'well'
                }
              />
            </div>
            <div>
              <strong>
                {qlMeta.endings[qlWellPick]?.badge || t('井底回灯')}
              </strong>
              <p>
                {qlMeta.endings[qlWellPick]?.summary ||
                  t('旧井抉择记录缺失，暂时无法还原回访镇景。')}
              </p>
            </div>
          </div>
        )}
        {isQlWellLandmark && qlWellCleared && (
          <div className='ql-dual-review' data-testid='ql-well-dual-review'>
            <div className='ql-dual-review-head'>
              <strong>{t('落枫镇旧井 · 回忆')}</strong>
              <span className='jn-muted'>
                {qlReturnCleared ? t('保留初访与回访两段') : t('已记录初访')}
              </span>
            </div>
            <div className='ql-dual-review-btns'>
              <Button
                size='small'
                disabled={busy}
                data-testid='ql-review-well'
                onClick={() => openWellReview('ql_well')}
              >
                {t('回顾初访 · 井中灯')}
              </Button>
              {qlReturnCleared && (
                <Button
                  size='small'
                  disabled={busy}
                  data-testid='ql-review-return'
                  onClick={() => openWellReview('ql_return')}
                >
                  {t('回顾回访 · 回灯')}
                </Button>
              )}
            </div>
          </div>
        )}
        {fights && (
          <div className='jn-enemies'>
            {Array.isArray(node.enemies) &&
              node.enemies.map((id, index) => (
                <span key={index} className='jn-enemy'>
                  <span className='jn-enemy-art'>
                    <EnemyArt id={id} />
                  </span>
                  {enemyNames[id]}
                </span>
              ))}
            {node.scale?.length >= 2 && (
              <span className='jn-muted na-tabular-nums'>
                {t('生命 ×{{hp}}% · 伤害 ×{{dmg}}%', {
                  hp: node.scale[0],
                  dmg: node.scale[1],
                })}
              </span>
            )}
          </div>
        )}
        {(first || node.kind !== 'story') && rewarded && (
          <div className='jn-rewards'>
            <span className='jn-reward-label'>
              {first ? t('首次奖励') : t('再次奖励')}
            </span>
            {cultivation > 0 && (
              <span className='jn-reward'>
                <Sparkles size={13} aria-hidden />
                {t('修为 +{{n}}', {
                  n: cultivation.toLocaleString(),
                })}
              </span>
            )}
            <CostChips cost={reward} sign='+' />
            {first && regionalEssenceBonus > 0 && (
              <span className='jn-reward na-tabular-nums'>
                <Sparkles size={13} aria-hidden />
                {t('器魂 +{{n}}', { n: regionalEssenceBonus })}
              </span>
            )}
            {firstEssence > 0 && (
              <span className='jn-reward na-tabular-nums'>
                <Sparkles size={13} aria-hidden />
                {t('器魂 +{{n}}', { n: formatAmount(firstEssence) })}
              </span>
            )}
            {firstGearGuarantee && (
              <span className='jn-reward'>
                {t('保底{{quality}}或以上', {
                  quality: equipQualities[minQuality],
                })}
              </span>
            )}
            {first && node.relic && <RelicChip id={node.relic} />}
            {first &&
              Array.isArray(node.potions) &&
              node.potions.map((id, index) => (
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
            companions={companions}
            max={info.companion_max ?? 2}
            team={team}
            onChange={setTeam}
          />
        )}
        {!first &&
          node.kind !== 'story' &&
          Number.isSafeInteger(repeatsLeft) && (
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
