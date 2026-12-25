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

import React from 'react';
import { Compass, Flame, Lock, Mountain, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ink, pinePath, ridge, scatter, stroke } from '../art/ink';
import { REGION_IDS, getRegionText } from '../duel/text';

const W = 680;
const H = 410;

// 沧澜界六域坐标与色系：青岚(东域)、赤霞(南境)、北冥(极北)、万妖(西荒)、九幽(地脉尽头)、归墟海(极东星海)。
// 间距与字号针对 360–430px 手机屏幕缩放后的清晰度与点按热区做了调优，避免标注重叠或出界。
const REGION_NODES = [
  { id: 'qinglan', x: 470, y: 168, tint: 'acc-green', badgeDy: 46 },
  { id: 'chixia', x: 424, y: 306, tint: 'acc-fire', badgeDy: 46 },
  { id: 'beiming', x: 316, y: 82, tint: 'acc-ice', badgeDy: 46 },
  { id: 'wanyao', x: 130, y: 184, tint: 'acc-green', badgeDy: 46 },
  { id: 'jiuyou', x: 208, y: 308, tint: 'acc-violet', badgeDy: 46 },
  { id: 'guixu', x: 602, y: 218, tint: 'acc-ice', badgeDy: 46 },
];

// 六域之间的仙路连线：按境界推进顺序勾勒山海通途，极东通向归墟海。
const ROUTE_PAIRS = [
  [0, 1],
  [1, 2],
  [0, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [2, 5],
];

const SNOW_DOTS = scatter(24, 17, 240, 108);
const RIFT_DOTS = scatter(16, 91, 160, 96);

const WorldMapSvg = React.memo(function WorldMapSvg({
  selected,
  open = [],
  bounties = [],
  travelRegion = null,
  meditationRegion = null,
  regionInfo = [],
  realms = [],
  sects = {},
  onSelect,
  onOpenActivity,
}) {
  const { t } = useTranslation();
  const regionIds = REGION_IDS.includes('guixu')
    ? REGION_IDS
    : [...REGION_IDS, 'guixu'];
  const regions = {
    guixu: {
      name: t('归墟海'),
      desc: t('极东沧澜海尽头，潮落见倒悬灯塔与天外星宫'),
    },
    ...getRegionText(t),
  };

  const handleKeyDown = (event, idx) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(idx);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      onSelect((idx + 1) % regionIds.length);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      onSelect((idx + regionIds.length - 1) % regionIds.length);
    }
  };

  return (
    <div className='wd-world-map-card'>
      <svg
        className='wd-world-map-svg'
        viewBox={`0 0 ${W} ${H}`}
        role='tablist'
        aria-label={t('沧澜界舆图')}
      >
        <defs>
          <linearGradient id='wd-wm-bg' x1='0' y1='0' x2='1' y2='1'>
            <stop offset='0' style={{ stopColor: 'var(--wd-paper)' }} />
            <stop offset='1' style={{ stopColor: 'var(--wd-paper-2)' }} />
          </linearGradient>
          <radialGradient id='wd-wm-north' cx='50%' cy='18%' r='36%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-ice)', stopOpacity: 0.22 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-ice)', stopOpacity: 0 }}
            />
          </radialGradient>
          <radialGradient id='wd-wm-south' cx='66%' cy='80%' r='32%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-fire)', stopOpacity: 0.2 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-fire)', stopOpacity: 0 }}
            />
          </radialGradient>
          <radialGradient id='wd-wm-abyss' cx='28%' cy='82%' r='28%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-violet)', stopOpacity: 0.26 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-violet)', stopOpacity: 0 }}
            />
          </radialGradient>
          <radialGradient id='wd-wm-east' cx='80%' cy='46%' r='28%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-green)', stopOpacity: 0.2 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-green)', stopOpacity: 0 }}
            />
          </radialGradient>
        </defs>

        {/* 宣纸底图与四域淡彩晕染 */}
        <rect width={W} height={H} rx='12' fill='url(#wd-wm-bg)' />
        <rect width={W} height={H} rx='12' fill='url(#wd-wm-north)' />
        <rect width={W} height={H} rx='12' fill='url(#wd-wm-south)' />
        <rect width={W} height={H} rx='12' fill='url(#wd-wm-abyss)' />
        <rect width={W} height={H} rx='12' fill='url(#wd-wm-east)' />

        {/* 外框纹与四方方位字 */}
        <rect
          x='10'
          y='10'
          width={W - 20}
          height={H - 20}
          rx='8'
          style={stroke('ink-3', 1, 0.28)}
        />
        <g
          style={{
            fill: 'var(--wd-ink-3)',
            fillOpacity: 0.58,
            fontFamily: 'var(--wd-serif)',
            fontSize: 14,
          }}
          aria-hidden='true'
        >
          <text x={W / 2} y='28' textAnchor='middle'>
            {t('北')}
          </text>
          <text x={W / 2} y={H - 16} textAnchor='middle'>
            {t('南')}
          </text>
          <text x='26' y={H / 2 + 5} textAnchor='middle'>
            {t('西')}
          </text>
          <text x={W - 26} y={H / 2 + 5} textAnchor='middle'>
            {t('东')}
          </text>
        </g>

        {/* 左上角舆图题印 */}
        <g transform='translate(26 26)' aria-hidden='true'>
          <rect
            x='0'
            y='0'
            width='92'
            height='30'
            rx='5'
            style={ink('red', 0.12)}
          />
          <rect
            x='0'
            y='0'
            width='92'
            height='30'
            rx='5'
            style={stroke('red', 1.2, 0.58)}
          />
          <text
            x='46'
            y='20'
            textAnchor='middle'
            style={{
              fill: 'var(--wd-red)',
              fontFamily: 'var(--wd-serif)',
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: 3,
            }}
          >
            {t('沧澜界')}
          </text>
        </g>

        {/* 水墨山川轮廓与灵脉长河 */}
        <g aria-hidden='true'>
          <path
            d={ridge({
              y: 138,
              amp: 36,
              seed: 150,
              width: W,
              height: H,
              sharp: 1.4,
            })}
            style={ink('mtn-2', 0.15)}
          />
          <path
            d={ridge({
              y: 264,
              amp: 42,
              seed: 42,
              width: W,
              height: H,
              sharp: 0.8,
            })}
            style={ink('mtn-2', 0.13)}
          />
          {/* 贯穿沧澜界的灵脉江河 */}
          <path
            d='M 290 22 C 330 96, 430 136, 486 194 C 520 228, 480 286, 386 306 C 304 324, 240 278, 152 316 C 110 334, 74 362, 34 384'
            style={stroke('acc-ice', 5.5, 0.18)}
          />
          <path
            d='M 290 22 C 330 96, 430 136, 486 194 C 520 228, 480 286, 386 306 C 304 324, 240 278, 152 316 C 110 334, 74 362, 34 384'
            style={stroke('acc-ice', 1.5, 0.36)}
          />
          {/* 东域青岚古松 */}
          {[506, 524, 540].map((x, i) => (
            <path
              key={`ql-pine-${x}`}
              d={pinePath(x, 214 - (i % 2) * 10, 0.66 - i * 0.08)}
              style={ink('ink', 0.28)}
            />
          ))}
          {/* 极东归墟海浪与倒悬灯塔剪影 */}
          <path
            d='M 556 266 Q 582 252 608 266 T 658 264 M 566 280 Q 594 270 622 280 T 662 278'
            style={stroke('acc-ice', 2, 0.42)}
          />
          <path
            d='M 632 146 L 642 146 L 639 178 L 635 178 Z M 628 146 L 646 146 L 637 136 Z'
            style={ink('gold', 0.42)}
          />
          <circle cx='637' cy='158' r='3.2' style={ink('red', 0.68)} />
          {/* 西荒万妖古木 */}
          {[56, 76, 94].map((x, i) => (
            <path
              key={`wy-pine-${x}`}
              d={pinePath(x, 226 + (i % 2) * 12, 0.78 - i * 0.08)}
              style={ink('mtn-3', 0.34)}
            />
          ))}
          {/* 极北飘雪点 */}
          {SNOW_DOTS.map((pt, i) => (
            <circle
              key={`snow-${i}`}
              cx={224 + pt.x}
              cy={24 + pt.y}
              r={1.1 + pt.r * 1.4}
              style={ink('acc-ice', 0.3)}
            />
          ))}
          {/* 南境火山剪影 */}
          <path
            d='M 508 358 L 544 294 L 560 298 L 594 358 Z'
            style={ink('acc-fire', 0.22)}
          />
          {/* 九幽裂隙微尘 */}
          {RIFT_DOTS.map((pt, i) => (
            <circle
              key={`rift-${i}`}
              cx={118 + pt.x}
              cy={266 + pt.y}
              r={1.1 + pt.r * 1.3}
              style={ink('acc-violet', 0.3)}
            />
          ))}
        </g>

        {/* 五域通途连线 */}
        <g aria-hidden='true'>
          {ROUTE_PAIRS.map(([a, b]) => {
            const from = REGION_NODES[a];
            const to = REGION_NODES[b];
            const lit = Boolean(open[a] && open[b]);
            const mx = (from.x + to.x) / 2;
            const my = (from.y + to.y) / 2 - 14;
            return (
              <path
                key={`${a}-${b}`}
                d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                strokeDasharray={lit ? '7 5' : '3 6'}
                style={stroke(
                  lit ? 'red' : 'ink-3',
                  lit ? 2.2 : 1.4,
                  lit ? 0.55 : 0.32,
                )}
              />
            );
          })}
        </g>

        {/* 五域交互印记节点 */}
        {REGION_NODES.map((node, idx) => {
          const isOpen = Boolean(open[idx]);
          const isActive = selected === idx;
          const isTraveling = travelRegion === idx;
          const isMeditating = meditationRegion === idx;
          const openBounties = bounties.filter(
            (c) => c.region === idx && !c.done,
          ).length;
          const sectKey = regionInfo?.[idx]?.sect;
          const sectName = sectKey ? sects?.[sectKey]?.name : '';
          const regionName = regions[node.id]?.name || node.id;

          const statusHint = isTraveling
            ? t('游历中')
            : isMeditating
              ? t('打坐中')
              : isOpen
                ? openBounties > 0
                  ? t('{{n}} 悬赏', { n: openBounties })
                  : sectName || (idx === 5 ? t('归墟星脉') : '')
                : realms[idx] || (idx === 5 ? t('炼虚') : '');

          const nodeClasses = [
            'wd-map-node',
            isActive ? 'is-active' : '',
            isOpen ? '' : 'is-locked',
            isTraveling ? 'is-traveling' : '',
            isMeditating ? 'is-meditating' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <g
              key={node.id}
              role='tab'
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-label={`${regionName}${statusHint ? ` · ${statusHint}` : ''}`}
              className={nodeClasses}
              transform={`translate(${node.x} ${node.y})`}
              onClick={() => onSelect(idx)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
            >
              {/* 扩大触控热区，保证 360px 屏宽下点按容错 >= 40px */}
              <circle cx='0' cy='0' r='42' fill='transparent' />

              {/* 灵气脉冲光环 */}
              {(isActive || isTraveling || isMeditating) && (
                <circle
                  className='wd-map-aura'
                  cx='0'
                  cy='0'
                  r='34'
                  style={stroke(
                    isTraveling ? 'gold' : isMeditating ? 'jade' : 'red',
                    2.4,
                    0.78,
                  )}
                />
              )}

              {/* 外圈墨印 */}
              <circle
                cx='0'
                cy='0'
                r='26'
                style={{
                  fill: 'var(--wd-paper)',
                  stroke: isActive
                    ? 'var(--wd-red)'
                    : isOpen
                      ? `var(--wd-${node.tint})`
                      : 'var(--wd-ink-3)',
                  strokeWidth: isActive ? 3 : 2,
                  strokeDasharray: isOpen ? undefined : '5 3',
                }}
              />

              {/* 内圈朱印 / 域色圆盘 */}
              <circle
                cx='0'
                cy='0'
                r='19'
                style={{
                  fill: isActive
                    ? 'var(--wd-red)'
                    : isOpen
                      ? `var(--wd-${node.tint})`
                      : 'var(--wd-paper-3)',
                  fillOpacity: isActive ? 0.94 : isOpen ? 0.22 : 0.92,
                }}
              />

              {/* 中央域字印 */}
              <text
                x='0'
                y='7'
                textAnchor='middle'
                style={{
                  fill: isActive
                    ? 'var(--wd-on-red, #fdfaf3)'
                    : isOpen
                      ? 'var(--wd-ink)'
                      : 'var(--wd-ink-3)',
                  fontFamily: 'var(--wd-serif)',
                  fontSize: 18,
                  fontWeight: 700,
                }}
              >
                {regionName.slice(0, 1)}
              </text>

              {/* 游历/打坐右上角状态点 */}
              {(isTraveling || isMeditating) && (
                <circle
                  cx='19'
                  cy='-18'
                  r='7'
                  style={{
                    fill: isTraveling
                      ? 'var(--wd-gold, #c48a2c)'
                      : 'var(--wd-jade, #3a8b68)',
                    stroke: 'var(--wd-paper)',
                    strokeWidth: 2.5,
                  }}
                />
              )}

              {/* 地域名 */}
              <text
                x='0'
                y={node.badgeDy}
                textAnchor='middle'
                className='wd-map-label'
              >
                {regionName}
              </text>

              {/* 状态/悬赏/门槛小标 */}
              {statusHint && (
                <text
                  x='0'
                  y={node.badgeDy + 19}
                  textAnchor='middle'
                  className='wd-map-hint'
                  style={{
                    fill: isTraveling
                      ? 'var(--wd-gold, var(--wd-acc-fire))'
                      : isMeditating
                        ? 'var(--wd-jade, var(--wd-acc-green))'
                        : 'var(--wd-ink-2)',
                  }}
                >
                  {statusHint}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* 舆图底部紧凑图例 */}
      <div className='wd-world-legend'>
        {travelRegion !== null ? (
          <button
            type='button'
            className='wd-map-badge is-clickable'
            onClick={() => onOpenActivity?.('travel', travelRegion)}
          >
            <Compass size={12} aria-hidden />
            {t('正在{{region}}游历', {
              region: regions[regionIds[travelRegion]]?.name,
            })}
          </button>
        ) : meditationRegion !== null ? (
          <button
            type='button'
            className='wd-map-badge is-clickable'
            onClick={() => onOpenActivity?.('meditation', meditationRegion)}
          >
            <Sparkles size={12} aria-hidden />
            {t('正在{{region}}灵脉打坐', {
              region: regions[regionIds[meditationRegion]]?.name,
            })}
          </button>
        ) : (
          <span className='wd-map-badge'>
            <Mountain size={12} aria-hidden />
            {t('点击舆图印记切换地域')}
          </span>
        )}
        <span className='wd-world-legend-meta'>
          <Flame size={11} aria-hidden /> {t('悬赏榜')}
        </span>
        <span className='wd-world-legend-meta'>
          <Lock size={11} aria-hidden /> {t('境界解锁')}
        </span>
      </div>
    </div>
  );
});

export default WorldMapSvg;
