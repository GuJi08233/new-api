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
const H = 370;

// 沧澜界五域坐标与色系：青岚(东域)、赤霞(南境)、北冥(极北)、万妖(西荒)、九幽(地脉尽头)。
const REGION_NODES = [
  { id: 'qinglan', x: 536, y: 174, tint: 'acc-green', badgeDy: 34 },
  { id: 'chixia', x: 406, y: 292, tint: 'acc-fire', badgeDy: 34 },
  { id: 'beiming', x: 342, y: 84, tint: 'acc-ice', badgeDy: 34 },
  { id: 'wanyao', x: 146, y: 186, tint: 'acc-green', badgeDy: 34 },
  { id: 'jiuyou', x: 186, y: 306, tint: 'acc-violet', badgeDy: 34 },
];

// 五域之间的仙路连线：按境界推进顺序勾勒山海通途。
const ROUTE_PAIRS = [
  [0, 1],
  [1, 2],
  [0, 2],
  [2, 3],
  [3, 4],
];

const SNOW_DOTS = scatter(26, 17, 240, 110);
const RIFT_DOTS = scatter(18, 91, 150, 90);

const WorldMapSvg = ({
  selected,
  open = [],
  bounties = [],
  travelRegion = null,
  meditationRegion = null,
  regionInfo = [],
  realms = [],
  sects = {},
  onSelect,
}) => {
  const { t } = useTranslation();
  const regions = getRegionText(t);

  const handleKeyDown = (event, idx) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(idx);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      onSelect((idx + 1) % REGION_IDS.length);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      onSelect((idx + REGION_IDS.length - 1) % REGION_IDS.length);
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
          <radialGradient id='wd-wm-south' cx='60%' cy='82%' r='32%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-fire)', stopOpacity: 0.2 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-fire)', stopOpacity: 0 }}
            />
          </radialGradient>
          <radialGradient id='wd-wm-abyss' cx='26%' cy='86%' r='26%'>
            <stop
              offset='0'
              style={{ stopColor: 'var(--wd-acc-violet)', stopOpacity: 0.26 }}
            />
            <stop
              offset='1'
              style={{ stopColor: 'var(--wd-acc-violet)', stopOpacity: 0 }}
            />
          </radialGradient>
          <radialGradient id='wd-wm-east' cx='80%' cy='48%' r='28%'>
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
            fillOpacity: 0.55,
            fontFamily: 'var(--wd-serif)',
            fontSize: 11,
          }}
          aria-hidden='true'
        >
          <text x={W / 2} y='26' textAnchor='middle'>
            {t('北')}
          </text>
          <text x={W / 2} y={H - 16} textAnchor='middle'>
            {t('南')}
          </text>
          <text x='24' y={H / 2 + 4} textAnchor='middle'>
            {t('西')}
          </text>
          <text x={W - 24} y={H / 2 + 4} textAnchor='middle'>
            {t('东')}
          </text>
        </g>

        {/* 左上角舆图题印 */}
        <g transform='translate(28 30)' aria-hidden='true'>
          <rect
            x='0'
            y='0'
            width='74'
            height='24'
            rx='4'
            style={ink('red', 0.12)}
          />
          <rect
            x='0'
            y='0'
            width='74'
            height='24'
            rx='4'
            style={stroke('red', 1, 0.55)}
          />
          <text
            x='37'
            y='16'
            textAnchor='middle'
            style={{
              fill: 'var(--wd-red)',
              fontFamily: 'var(--wd-serif)',
              fontSize: 13,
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
              y: 128,
              amp: 34,
              seed: 150,
              width: W,
              height: H,
              sharp: 1.4,
            })}
            style={ink('mtn-2', 0.16)}
          />
          <path
            d={ridge({
              y: 238,
              amp: 42,
              seed: 42,
              width: W,
              height: H,
              sharp: 0.8,
            })}
            style={ink('mtn-2', 0.14)}
          />
          {/* 贯穿沧澜界的灵脉江河 */}
          <path
            d='M 290 22 C 330 92, 430 132, 486 184 C 520 216, 466 268, 376 286 C 296 302, 232 256, 152 292 C 110 310, 74 334, 34 352'
            style={stroke('acc-ice', 5, 0.18)}
          />
          <path
            d='M 290 22 C 330 92, 430 132, 486 184 C 520 216, 466 268, 376 286 C 296 302, 232 256, 152 292 C 110 310, 74 334, 34 352'
            style={stroke('acc-ice', 1.4, 0.36)}
          />
          {/* 东域青岚古松 */}
          {[586, 608, 626].map((x, i) => (
            <path
              key={`ql-pine-${x}`}
              d={pinePath(x, 214 - (i % 2) * 10, 0.72 - i * 0.08)}
              style={ink('ink', 0.32)}
            />
          ))}
          {/* 西荒万妖古木 */}
          {[68, 88, 108].map((x, i) => (
            <path
              key={`wy-pine-${x}`}
              d={pinePath(x, 218 + (i % 2) * 12, 0.8 - i * 0.08)}
              style={ink('mtn-3', 0.36)}
            />
          ))}
          {/* 极北飘雪点 */}
          {SNOW_DOTS.map((pt, i) => (
            <circle
              key={`snow-${i}`}
              cx={224 + pt.x}
              cy={24 + pt.y}
              r={1 + pt.r * 1.4}
              style={ink('acc-ice', 0.32)}
            />
          ))}
          {/* 南境火山剪影 */}
          <path
            d='M 442 332 L 478 272 L 494 276 L 528 332 Z'
            style={ink('acc-fire', 0.24)}
          />
          {/* 九幽裂隙微尘 */}
          {RIFT_DOTS.map((pt, i) => (
            <circle
              key={`rift-${i}`}
              cx={112 + pt.x}
              cy={260 + pt.y}
              r={1 + pt.r * 1.3}
              style={ink('acc-violet', 0.32)}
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
                strokeDasharray={lit ? '6 5' : '3 6'}
                style={stroke(
                  lit ? 'red' : 'ink-3',
                  lit ? 2 : 1.3,
                  lit ? 0.55 : 0.3,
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
                  : sectName || ''
                : realms[idx] || '';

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
              {/* 灵气脉冲光环 */}
              {(isActive || isTraveling || isMeditating) && (
                <circle
                  className='wd-map-aura'
                  cx='0'
                  cy='0'
                  r='28'
                  style={stroke(
                    isTraveling ? 'gold' : isMeditating ? 'jade' : 'red',
                    2,
                    0.75,
                  )}
                />
              )}

              {/* 外圈墨印 */}
              <circle
                cx='0'
                cy='0'
                r='21'
                style={{
                  fill: 'var(--wd-paper)',
                  stroke: isActive
                    ? 'var(--wd-red)'
                    : isOpen
                      ? `var(--wd-${node.tint})`
                      : 'var(--wd-ink-3)',
                  strokeWidth: isActive ? 2.5 : 1.6,
                  strokeDasharray: isOpen ? undefined : '4 3',
                }}
              />

              {/* 内圈朱印 / 域色圆盘 */}
              <circle
                cx='0'
                cy='0'
                r='15'
                style={{
                  fill: isActive
                    ? 'var(--wd-red)'
                    : isOpen
                      ? `var(--wd-${node.tint})`
                      : 'var(--wd-paper-3)',
                  fillOpacity: isActive ? 0.92 : isOpen ? 0.2 : 0.9,
                }}
              />

              {/* 中央域字印 */}
              <text
                x='0'
                y='5'
                textAnchor='middle'
                style={{
                  fill: isActive
                    ? 'var(--wd-on-red, #fdfaf3)'
                    : isOpen
                      ? 'var(--wd-ink)'
                      : 'var(--wd-ink-3)',
                  fontFamily: 'var(--wd-serif)',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {regionName.slice(0, 1)}
              </text>

              {/* 游历/打坐右上角状态点 */}
              {(isTraveling || isMeditating) && (
                <circle
                  cx='16'
                  cy='-14'
                  r='5.5'
                  style={{
                    fill: isTraveling
                      ? 'var(--wd-gold, #c48a2c)'
                      : 'var(--wd-jade, #3a8b68)',
                    stroke: 'var(--wd-paper)',
                    strokeWidth: 2,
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
                  y={node.badgeDy + 15}
                  textAnchor='middle'
                  style={{
                    fill: isTraveling
                      ? 'var(--wd-jade, var(--wd-acc-green))'
                      : isMeditating
                        ? 'var(--wd-acc-ice)'
                        : 'var(--wd-ink-2)',
                    fontSize: 11,
                    fontWeight: 600,
                    paintOrder: 'stroke',
                    stroke: 'var(--wd-paper)',
                    strokeWidth: 3.5,
                    strokeLinejoin: 'round',
                  }}
                >
                  {statusHint}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* 舆图图例与快捷切换栏 */}
      <div className='wd-world-legend'>
        <span className='wd-map-badge'>
          <Mountain size={12} aria-hidden />
          {t('点击舆图印记切换地域')}
        </span>
        {travelRegion !== null && (
          <span className='wd-map-badge'>
            <Compass size={12} aria-hidden />
            {t('正在{{region}}游历', {
              region: regions[REGION_IDS[travelRegion]]?.name,
            })}
          </span>
        )}
        {meditationRegion !== null && (
          <span className='wd-map-badge'>
            <Sparkles size={12} aria-hidden />
            {t('正在{{region}}灵脉打坐', {
              region: regions[REGION_IDS[meditationRegion]]?.name,
            })}
          </span>
        )}
        <span>
          <Flame size={12} aria-hidden /> {t('悬赏榜')}
        </span>
        <span>
          <Lock size={12} aria-hidden /> {t('境界解锁')}
        </span>
      </div>
    </div>
  );
};

export default WorldMapSvg;
