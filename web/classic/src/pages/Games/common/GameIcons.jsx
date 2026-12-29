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

import React, { useId } from 'react';

// 创建统一规格的多色渐变游戏徽章组件：viewBox 固定 32×32，使用 React useId 避免同页多实例渐变 ID 冲突。
export function createGameIcon(displayName, renderSvg) {
  const IconComponent = ({ size = 24, className = '', ...rest }) => {
    const rawId = useId();
    const uid = rawId.replace(/:/g, '');
    return (
      <svg
        width={size}
        height={size}
        viewBox='0 0 32 32'
        fill='none'
        xmlns='http://www.w3.org/2000/svg'
        className={`game-emblem-svg ${className}`.trim()}
        aria-hidden='true'
        {...rest}
      >
        {renderSvg(uid)}
      </svg>
    );
  };
  IconComponent.displayName = displayName;
  return IconComponent;
}

// 1. 俄罗斯方块：三组经典方块嵌合，带立体高光边缘
export const TetrisIcon = createGameIcon('TetrisIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='18'
        y2='18'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='1' stopColor='#0284C7' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='14'
        y1='10'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#C084FC' />
        <stop offset='1' stopColor='#6D28D9' />
      </linearGradient>
      <linearGradient
        id={`${id}c`}
        x1='4'
        y1='18'
        x2='16'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE047' />
        <stop offset='1' stopColor='#EA580C' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='4'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}a)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='12.5'
      y='4'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}a)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='12.5'
      y='12.5'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}b)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='21'
      y='12.5'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}b)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='21'
      y='21'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}b)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='4'
      y='21'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}c)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
    <rect
      x='12.5'
      y='21'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}c)`}
      stroke='#fff'
      strokeOpacity='.35'
    />
  </>
));

// 2. 2048：渐进暖金数字滑块矩阵
export const Game2048Icon = createGameIcon('Game2048Icon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='3'
        y1='3'
        x2='29'
        y2='29'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='1' stopColor='#EA580C' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='16'
        y1='16'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FB7185' />
        <stop offset='1' stopColor='#BE123C' />
      </linearGradient>
    </defs>
    <rect
      x='3'
      y='3'
      width='26'
      height='26'
      rx='6'
      fill='#1E1B18'
      fillOpacity='.26'
      stroke='#fff'
      strokeOpacity='.3'
    />
    <rect x='5.5' y='5.5' width='9.5' height='9.5' rx='2.4' fill='#FEF3C7' />
    <rect x='17' y='5.5' width='9.5' height='9.5' rx='2.4' fill='#FDBA74' />
    <rect
      x='5.5'
      y='17'
      width='9.5'
      height='9.5'
      rx='2.4'
      fill={`url(#${id}a)`}
    />
    <rect
      x='17'
      y='17'
      width='9.5'
      height='9.5'
      rx='2.4'
      fill={`url(#${id}b)`}
    />
    <path
      d='M8.5 11.8h3.5M19.5 10.2h4.2M21.6 8.2v4'
      stroke='#78350F'
      strokeWidth='1.7'
      strokeLinecap='round'
    />
    <path
      d='M19.4 22.8l2.2-3.4 2.2 3.4'
      stroke='#FFFBEB'
      strokeWidth='1.7'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <circle cx='10.2' cy='21.8' r='2.1' fill='#FFFBEB' />
  </>
));

// 六边形 2048 · 六枚晶格围住一束闪电
export const Hex2048Icon = createGameIcon('Hex2048Icon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}prism`} x2='0.8' y2='1'>
        <stop stopColor='#8affed' />
        <stop offset='.5' stopColor='#39ccff' />
        <stop offset='1' stopColor='#aa72ff' />
      </linearGradient>
      <linearGradient id={`${id}spark`} x2='.3' y2='1'>
        <stop stopColor='#fffbd1' />
        <stop offset='1' stopColor='#ffb522' />
      </linearGradient>
    </defs>
    <path
      d='M1 16 8.5 3h15L31 16l-7.5 13h-15Z'
      fill='#111337'
      stroke={`url(#${id}prism)`}
      strokeWidth='1.5'
      strokeLinejoin='round'
    />
    {[0, 60, 120, 180, 240, 300].map((angle) => (
      <path
        key={angle}
        transform={`rotate(${angle} 16 16)`}
        d='M26 11.8 29.6 14v4L26 20.2 22.4 18v-4Z'
        fill={angle < 180 ? '#ab86ff' : '#64f4ed'}
      />
    ))}
    <path
      d='m18.5 6-9 11h6l-2 9 9-12h-6Z'
      fill={`url(#${id}spark)`}
      stroke='#fffbc1'
      strokeLinejoin='round'
    />
  </>
));

// 3. 贪吃蛇：翡翠灵蛇绕行追逐红苹果
export const SnakeIcon = createGameIcon('SnakeIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='8'
        x2='24'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#6EE7B7' />
        <stop offset='1' stopColor='#059669' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='21'
        y1='5'
        x2='28'
        y2='13'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDA4AF' />
        <stop offset='1' stopColor='#E11D48' />
      </linearGradient>
    </defs>
    <path
      d='M7 24h10a4 4 0 0 0 0-8h-5a4 4 0 0 1 0-8h6'
      stroke={`url(#${id}a)`}
      strokeWidth='5.2'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <circle cx='18.5' cy='8' r='3.6' fill='#10B981' />
    <circle cx='19.8' cy='7' r='1' fill='#FFF' />
    <circle cx='20' cy='7' r='.45' fill='#064E3B' />
    <circle cx='25.5' cy='10.5' r='3.2' fill={`url(#${id}b)`} />
    <path
      d='M25.5 7.2c.3-1.4 1.4-2.1 2.4-2.1'
      stroke='#BEF264'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </>
));

// 4. 像素鸟：振翅小鸟掠过碧绿管道
export const FlappyIcon = createGameIcon('FlappyIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='6'
        y1='9'
        x2='21'
        y2='22'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='1' stopColor='#F59E0B' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='22'
        y1='4'
        x2='29'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#4ADE80' />
        <stop offset='1' stopColor='#15803D' />
      </linearGradient>
    </defs>
    <rect x='23' y='3' width='5.5' height='8' rx='1.5' fill={`url(#${id}b)`} />
    <rect x='22' y='9.5' width='7.5' height='3' rx='1.2' fill='#86EFAC' />
    <rect x='23' y='21' width='5.5' height='8' rx='1.5' fill={`url(#${id}b)`} />
    <rect x='22' y='19.5' width='7.5' height='3' rx='1.2' fill='#86EFAC' />
    <ellipse cx='12.5' cy='16.5' rx='7.2' ry='5.6' fill={`url(#${id}a)`} />
    <path
      d='M7.5 16.5c1.5-2.2 4.5-2.2 6 0-1.5 1.8-4.5 1.8-6 0Z'
      fill='#FFFBEB'
    />
    <circle cx='15.6' cy='14.6' r='1.7' fill='#FFF' />
    <circle cx='16.1' cy='14.6' r='.8' fill='#0F172A' />
    <path d='M19 16.2l3.8 1.3-3.8 1.5v-2.8Z' fill='#F97316' />
  </>
));

// 5. 扫雷：海雷尖刺与警示红旗
export const MinesweeperIcon = createGameIcon('MinesweeperIcon', (id) => (
  <>
    <defs>
      <radialGradient
        id={`${id}a`}
        cx='13'
        cy='14'
        r='9'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#94A3B8' />
        <stop offset='.55' stopColor='#334155' />
        <stop offset='1' stopColor='#0F172A' />
      </radialGradient>
      <linearGradient
        id={`${id}b`}
        x1='17'
        y1='4'
        x2='27'
        y2='12'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FB7185' />
        <stop offset='1' stopColor='#DC2626' />
      </linearGradient>
    </defs>
    <path
      d='M14 6v20M4 16h20M7 9l14 14M21 9L7 23'
      stroke='#475569'
      strokeWidth='2.4'
      strokeLinecap='round'
    />
    <circle cx='14' cy='16' r='7.2' fill={`url(#${id}a)`} />
    <circle cx='11.6' cy='13.6' r='2' fill='#E2E8F0' fillOpacity='.75' />
    <path d='M22 6v14' stroke='#CBD5E1' strokeWidth='2' strokeLinecap='round' />
    <path d='M22 6l7.5 3.3L22 12.6V6Z' fill={`url(#${id}b)`} />
  </>
));

// 6. 数独：九宫格逻辑矩阵与高亮宫格
export const SudokuIcon = createGameIcon('SudokuIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#93C5FD' />
        <stop offset='1' stopColor='#4F46E5' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='4'
      width='24'
      height='24'
      rx='4.5'
      fill='#1E293B'
      fillOpacity='.35'
      stroke={`url(#${id}a)`}
      strokeWidth='1.8'
    />
    <rect x='5.5' y='5.5' width='6.5' height='6.5' rx='1.2' fill='#60A5FA' />
    <rect x='12.8' y='12.8' width='6.4' height='6.4' rx='1.2' fill='#FBBF24' />
    <rect x='20' y='20' width='6.5' height='6.5' rx='1.2' fill='#34D399' />
    <path
      d='M12.3 4.8v22.4M19.7 4.8v22.4M4.8 12.3h22.4M4.8 19.7h22.4'
      stroke='#E0E7FF'
      strokeOpacity='.65'
      strokeWidth='1.4'
    />
    <circle cx='8.7' cy='8.7' r='1.3' fill='#FFF' />
    <circle cx='16' cy='16' r='1.3' fill='#FFF' />
    <circle cx='23.2' cy='23.2' r='1.3' fill='#FFF' />
  </>
));

// 算独：折角算笼和高亮的乘法格。
export const KenKenIcon = createGameIcon('KenKenIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}cage`} x2='0.8' y2='1'>
        <stop stopColor='#5EEAD4' />
        <stop offset='1' stopColor='#0D9488' />
      </linearGradient>
      <linearGradient id={`${id}cell`} x2='0.4' y2='1'>
        <stop stopColor='#FEF3A1' />
        <stop offset='1' stopColor='#F59E0B' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='6' fill='#10384B' />
    <path
      d='M8 4h16a4 4 0 0 1 4 4v7H17a2 2 0 0 0-2 2v11H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z'
      fill={`url(#${id}cage)`}
      stroke='#CCFBF1'
    />
    <path d='M16 5v9M5 16h9' stroke='#115E59' strokeDasharray='2 1.4' />
    <rect
      x='17'
      y='17'
      width='11'
      height='11'
      rx='2.6'
      fill={`url(#${id}cell)`}
    />
    <path
      d='M7 10h6m-3-3v6m9-3h6M7 22h6'
      stroke='#F0FDFA'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <path
      d='M20 20l5 5m0-5-5 5'
      stroke='#78350F'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <circle cx='10' cy='19.2' r='1' fill='white' />
    <circle cx='10' cy='24.8' r='1' fill='white' />
  </>
));

// 7. 记忆翻牌：双卡翻转与星芒徽章
export const MemoryIcon = createGameIcon('MemoryIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='5'
        x2='19'
        y2='25'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#C084FC' />
        <stop offset='1' stopColor='#6D28D9' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='13'
        y1='7'
        x2='28'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F9A8D4' />
        <stop offset='1' stopColor='#DB2777' />
      </linearGradient>
    </defs>
    <rect
      x='4.5'
      y='5'
      width='13.5'
      height='19'
      rx='3.2'
      transform='rotate(-8 11 14)'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.4'
    />
    <rect
      x='14'
      y='7.5'
      width='13.5'
      height='19'
      rx='3.2'
      transform='rotate(8 20.5 17)'
      fill={`url(#${id}b)`}
      stroke='#FFF'
      strokeOpacity='.55'
    />
    <path
      d='M20.6 12.4l1.1 2.5 2.7.3-2 1.8.6 2.6-2.4-1.3-2.3 1.4.5-2.6-2-1.8 2.7-.3 1.1-2.6Z'
      fill='#FEF08A'
    />
  </>
));

// 8. 数字华容道：九宫滑块与留空滑移箭头
export const Puzzle15Icon = createGameIcon('Puzzle15Icon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#5EEAD4' />
        <stop offset='1' stopColor='#0284C7' />
      </linearGradient>
    </defs>
    <rect x='4' y='4' width='7' height='7' rx='1.8' fill={`url(#${id}a)`} />
    <rect
      x='12.5'
      y='4'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}a)`}
      fillOpacity='.85'
    />
    <rect x='21' y='4' width='7' height='7' rx='1.8' fill={`url(#${id}a)`} />
    <rect
      x='4'
      y='12.5'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}a)`}
      fillOpacity='.8'
    />
    <rect x='12.5' y='12.5' width='7' height='7' rx='1.8' fill='#FDE047' />
    <rect x='21' y='12.5' width='7' height='7' rx='1.8' fill={`url(#${id}a)`} />
    <rect x='4' y='21' width='7' height='7' rx='1.8' fill={`url(#${id}a)`} />
    <rect
      x='12.5'
      y='21'
      width='7'
      height='7'
      rx='1.8'
      fill={`url(#${id}a)`}
      fillOpacity='.9'
    />
    <path
      d='M22 24.5h5m-2-2l2 2-2 2'
      stroke='#FEF08A'
      strokeWidth='1.8'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

// 9. 连连看：双晶石与直角折线连击
export const PairlinkIcon = createGameIcon('PairlinkIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='5'
        x2='15'
        y2='16'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F472B6' />
        <stop offset='1' stopColor='#DB2777' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='17'
        y1='16'
        x2='28'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#38BDF8' />
        <stop offset='1' stopColor='#0284C7' />
      </linearGradient>
    </defs>
    <path
      d='M13 10h9a2 2 0 0 1 2 2v5'
      stroke='#FDE047'
      strokeWidth='2.2'
      strokeLinecap='round'
      strokeDasharray='2.5 2.5'
    />
    <path
      d='M9 15v7a2 2 0 0 0 2 2h6'
      stroke='#67E8F9'
      strokeWidth='2.2'
      strokeLinecap='round'
    />
    <polygon
      points='9,4.5 14,9.5 9,14.5 4,9.5'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.5'
    />
    <polygon
      points='23,17.5 28,22.5 23,27.5 18,22.5'
      fill={`url(#${id}b)`}
      stroke='#FFF'
      strokeOpacity='.5'
    />
  </>
));

// 10. 打砖块：彩虹砖墙、弹射能量球与挡板
export const BreakoutIcon = createGameIcon('BreakoutIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='5'
        x2='28'
        y2='13'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FB7185' />
        <stop offset='.5' stopColor='#FBBF24' />
        <stop offset='1' stopColor='#34D399' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='8'
        y1='24'
        x2='24'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='1' stopColor='#2563EB' />
      </linearGradient>
    </defs>
    <rect x='4' y='5' width='7' height='3.6' rx='1.2' fill='#FB7185' />
    <rect x='12.5' y='5' width='7' height='3.6' rx='1.2' fill='#FBBF24' />
    <rect x='21' y='5' width='7' height='3.6' rx='1.2' fill='#34D399' />
    <rect
      x='6'
      y='10.2'
      width='8'
      height='3.6'
      rx='1.2'
      fill={`url(#${id}a)`}
    />
    <rect x='16' y='10.2' width='10' height='3.6' rx='1.2' fill='#60A5FA' />
    <circle
      cx='18.5'
      cy='18.5'
      r='2.8'
      fill='#FEF08A'
      stroke='#FFF'
      strokeWidth='1'
    />
    <path
      d='M13.5 22.8l3.5-2.8'
      stroke='#FEF08A'
      strokeOpacity='.65'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
    <rect
      x='7'
      y='24.5'
      width='18'
      height='3.8'
      rx='1.9'
      fill={`url(#${id}b)`}
      stroke='#FFF'
      strokeOpacity='.4'
    />
  </>
));

export const BallzIcon = createGameIcon('BallzIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}ice`} x2='0' y2='1'>
        <stop stopColor='#67faff' />
        <stop offset='1' stopColor='#0284c7' />
      </linearGradient>
      <linearGradient id={`${id}heat`} x2='.3' y2='1'>
        <stop stopColor='#ffcf65' />
        <stop offset='1' stopColor='#f43f5e' />
      </linearGradient>
      <radialGradient id={`${id}pearl`} cx='.34' cy='.25' r='.8'>
        <stop stopColor='white' />
        <stop offset='.55' stopColor='#e0f2fe' />
        <stop offset='1' stopColor='#818cf8' />
      </radialGradient>
    </defs>
    <rect x='2' y='3' width='8' height='8' rx='2' fill={`url(#${id}ice)`} />
    <rect x='12' y='3' width='8' height='8' rx='2' fill={`url(#${id}heat)`} />
    <rect x='22' y='3' width='8' height='8' rx='2' fill={`url(#${id}ice)`} />
    <path
      d='M4.5 6h2v3m18-3h3l-3 3h3M14 6l2-1v4'
      stroke='#172554'
      strokeWidth='1.4'
      strokeLinejoin='round'
      strokeLinecap='round'
    />
    <circle cx='25.5' cy='23.5' r='4.6' fill='#10b981' />
    <path
      d='M25.5 21v5M23 23.5h5'
      stroke='white'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
    <path d='m13 14-3 1 2-3zm6 1 2-3 2 3zm-2-2 1-2 1 2z' fill='#fbbf24' />
    <g fill={`url(#${id}pearl)`} stroke='#4338ca' strokeWidth='.55'>
      <circle cx='4' cy='22' r='1.3' />
      <circle cx='8' cy='25' r='1.8' />
      <circle cx='12.7' cy='28' r='2.1' />
      <circle cx='15.2' cy='22.4' r='2.5' />
      <circle cx='17.5' cy='16' r='3.1' />
    </g>
  </>
));

// 灵阵塔防：鎏金重檐、阵石和环绕的星轨
export const TowerDefenseIcon = createGameIcon('TowerDefenseIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}jade`} x2='.35' y2='1'>
        <stop stopColor='#6dffdc' />
        <stop offset='1' stopColor='#078995' />
      </linearGradient>
      <linearGradient id={`${id}gold`} x2='0' y2='1'>
        <stop stopColor='#fff7bd' />
        <stop offset='1' stopColor='#ffa547' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='13' fill='#16345a' />
    <ellipse
      cx='16'
      cy='18'
      rx='15'
      ry='7'
      transform='rotate(-27 16 18)'
      stroke='#53d9fa'
      strokeWidth='1.4'
    />
    <path d='M8 28l3-17h10l3 17z' fill='#0e5066' stroke='#062539' />
    <path d='M10 27l2-16h3v16zm12 0-2-16h-3v16z' fill={`url(#${id}jade)`} />
    <g
      fill={`url(#${id}gold)`}
      stroke='#783912'
      strokeWidth='.7'
      strokeLinejoin='round'
    >
      <path d='m16 1 2 4-2 3-2-3zM4 10q5 2 12-5 7 7 12 5l-4 4H8z' />
      <path d='M3 16q6 2 13-5 7 7 13 5l-4 4H7zM7 26h18l2 3H5z' />
    </g>
    <path d='m16 15 4 5-4 6-4-6z' fill='#0a758a' stroke='#173355' />
    <path d='m16 16 2.8 4L16 24l-2.8-4z' fill='#b5fffd' />
    <path
      d='m5 2 1 3 3 1-3 1-1 3-1-3-3-1 3-1zm22 18 1 3 3 1-3 1-1 3-1-3-3-1 3-1z'
      fill='#ffe48c'
    />
  </>
));

export const BubbleIcon = createGameIcon('BubbleIcon', (id) => (
  <>
    <defs>
      <radialGradient id={`${id}sea`} cx='.38' cy='.28' r='.76'>
        <stop stopColor='#c2fffd' />
        <stop offset='.55' stopColor='#15e3ec' />
        <stop offset='.88' stopColor='#0275ce' />
        <stop offset='1' stopColor='#87faff' />
      </radialGradient>
      <radialGradient id={`${id}rose`} cx='.35' cy='.29' r='.75'>
        <stop stopColor='#ffe4f5' />
        <stop offset='.6' stopColor='#ff689c' />
        <stop offset='.9' stopColor='#c31670' />
        <stop offset='1' stopColor='#ffa4cb' />
      </radialGradient>
      <radialGradient id={`${id}sun`} cx='.32' cy='.26' r='.8'>
        <stop stopColor='#fff9b9' />
        <stop offset='.58' stopColor='#ffcd32' />
        <stop offset='.92' stopColor='#f07512' />
        <stop offset='1' stopColor='#ffe881' />
      </radialGradient>
    </defs>
    <g strokeWidth='.65'>
      <circle
        cx='9'
        cy='11'
        r='7.6'
        fill={`url(#${id}rose)`}
        stroke='#ab215c'
      />
      <circle cx='23' cy='9' r='6.4' fill={`url(#${id}sun)`} stroke='#e78713' />
      <circle
        cx='17.5'
        cy='21.5'
        r='9'
        fill={`url(#${id}sea)`}
        stroke='#0855aa'
      />
    </g>
    <path
      d='M5 9q.8-2.2 3.2-2.6M20 7q.8-1.5 2.5-1.7M12 19q1-2.6 4-3.2'
      stroke='white'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <path d='m17.6 17.6 3.8 4.5-3.8 4.5-3.8-4.5z' fill='#0369a1' opacity='.7' />
    <path
      d='m5 20 1.2 3.3L9 24.5l-2.8 1.2L5 29l-1.2-3.3L1 24.5l2.8-1.2z'
      fill='#fbbf24'
    />
    <circle cx='29' cy='17' r='1.55' fill='#67e8f9' />
  </>
));

// 美术馆照明：暖光展厅里的手绘灯泡
export const AkariIcon = createGameIcon('AkariIcon', (id) => (
  <>
    <defs>
      <radialGradient id={`${id}glow`} cx='50%' cy='42%' r='55%'>
        <stop stopColor='#FFF7B2' />
        <stop offset='1' stopColor='#F5B83D' />
      </radialGradient>
    </defs>
    <circle cx='16' cy='14' r='11' fill='#F7C85B' opacity='.25' />
    <path d='M10 13.4a6.4 6.4 0 1 1 10.8 4.6c-1.1.9-1.7 1.9-1.9 3.1h-5.8c-.2-1.2-.8-2.2-1.9-3.1a6.4 6.4 0 0 1-1.2-4.6Z' fill={`url(#${id}glow)`} stroke='#A85B15' strokeWidth='1.5' />
    <path d='M13.3 23h5.4M14.2 25.5h3.6' stroke='#8E4E1A' strokeWidth='1.8' strokeLinecap='round' />
    <path d='m16 4 .7 2.2M7.2 8.1l1.8 1.2M24.8 8.1 23 9.3M5 15h2M27 15h-2' stroke='#E29A27' strokeWidth='1.5' strokeLinecap='round' />
  </>
));

// 箭林回路：竹简上的墨块、青玉回路与朱红矢羽。
export const YajilinIcon = createGameIcon('YajilinIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}bamboo`} x2='.4' y2='1'>
        <stop stopColor='#fff1bc' />
        <stop offset='1' stopColor='#d8a55c' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='6' fill={`url(#${id}bamboo)`} stroke='#916236' />
    <path d='M9 2v28M16 2v28M23 2v28' stroke='#a6753a' opacity='.32' />
    <path d='M8 8h8v8h8v8H8Z' stroke='#146453' strokeWidth='3' strokeLinejoin='round' />
    <rect x='11.5' y='17' width='5' height='5' rx='1' fill='#192a2d' />
    <path d='M19 13 29 3m-7 1 7-1-1 7M22 10l-3-1m3 1 1 3' stroke='#bd3924' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' />
    <path d='M4 17Q-1 11 4 6Q6 10 4 17M25 29Q29 22 32 21Q32 28 25 29' fill='#619254' />
  </>
));

// 珍珠项链：鎏金细线在黑珠处转弯，沿白珠直穿。
export const MasyuIcon = createGameIcon('MasyuIcon', (id) => (
  <>
    <defs>
      <radialGradient id={`${id}jade`} cx='.25' cy='.15' r='1'>
        <stop stopColor='#427b86' />
        <stop offset='1' stopColor='#211b47' />
      </radialGradient>
      <radialGradient id={`${id}light`} cx='.3' cy='.22' r='.8'>
        <stop stopColor='white' />
        <stop offset='.55' stopColor='#fff7db' />
        <stop offset='1' stopColor='#adbbd6' />
      </radialGradient>
      <radialGradient id={`${id}dark`} cx='.34' cy='.22' r='.8'>
        <stop stopColor='#969bb9' />
        <stop offset='.4' stopColor='#3e395a' />
        <stop offset='1' stopColor='#02051b' />
      </radialGradient>
      <linearGradient id={`${id}gold`} x2='.35' y2='1'>
        <stop stopColor='#fff0a4' />
        <stop offset='1' stopColor='#e6a248' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='15' fill={`url(#${id}jade)`} />
    <path
      d='M8 8h15q1 0 1 1v15H9q-1 0-1-1z'
      stroke={`url(#${id}gold)`}
      strokeWidth='2.25'
    />
    {[[8, 8], [24, 24], [17, 8], [15, 24]].map(([x, y], i) => (
      <g key={x} transform={`translate(${x} ${y})`}>
        <circle
          r={i < 2 ? 4.7 : 3.6}
          fill={`url(#${id}${i < 2 ? 'dark' : 'light'})`}
          stroke='#ffe4a8'
          strokeWidth='.75'
        />
        <ellipse cx='-1.3' cy='-1.7' rx='1.1' ry='.7' fill='#fff' />
      </g>
    ))}
    <path
      d='m16 12 1.1 3.1L20 16l-2.9 1.1L16 20l-1-2.9-3-1.1 3-1z'
      fill='#ffdf8c'
    />
  </>
));

// 11. 推箱子：斜撑木箱与目标光点
export const SokobanIcon = createGameIcon('SokobanIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='5'
        y1='5'
        x2='23'
        y2='23'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FCD34D' />
        <stop offset='1' stopColor='#B45309' />
      </linearGradient>
    </defs>
    <rect
      x='5'
      y='5'
      width='17'
      height='17'
      rx='3'
      fill={`url(#${id}a)`}
      stroke='#78350F'
      strokeWidth='1.5'
    />
    <path
      d='M8.5 8.5l10 10M18.5 8.5l-10 10'
      stroke='#FEF3C7'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <circle
      cx='24.5'
      cy='24.5'
      r='4.2'
      fill='#34D399'
      fillOpacity='.35'
      stroke='#34D399'
      strokeWidth='1.8'
    />
    <circle cx='24.5' cy='24.5' r='1.7' fill='#A7F3D0' />
  </>
));

// 12. 熄灯谜题：琥珀灯阵与中央闪电
export const LightsOutIcon = createGameIcon('LightsOutIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}case`} x2='0.25' y2='1'>
        <stop stopColor='#455068' />
        <stop offset='1' stopColor='#111521' />
      </linearGradient>
      <radialGradient id={`${id}lit`} cy='30%' r='78%'>
        <stop stopColor='#fffde1' />
        <stop offset='.58' stopColor='#ffcf67' />
        <stop offset='1' stopColor='#ff8522' />
      </radialGradient>
    </defs>
    <rect
      x='1.5'
      y='1.5'
      width='29'
      height='29'
      rx='7'
      fill={`url(#${id}case)`}
      stroke='#a3adc5'
    />
    {[0, 1, 2, 3, 5, 6, 7, 8].map((i) => (
      <rect
        key={i}
        x={4.8 + (i % 3) * 8}
        y={4.8 + Math.floor(i / 3) * 8}
        width='6.4'
        height='6.4'
        rx='2.1'
        fill={i % 2 ? `url(#${id}lit)` : '#181d2c'}
        stroke={i % 2 ? '#ffe4a7' : '#596176'}
        strokeWidth='.6'
      />
    ))}
    <path
      d='M17.8 9.4 11.4 17h4.1l-1.3 5.6 6.4-7.7h-4.1z'
      fill='#fff3b4'
      stroke='#fcb039'
      strokeWidth='1.1'
      strokeLinejoin='round'
    />
  </>
));

// 13. 汉诺塔：金顶漆柱上的四层玉盘
export const HanoiIcon = createGameIcon('HanoiIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}ink`} x2='.4' y2='1'>
        <stop stopColor='#206358' />
        <stop offset='1' stopColor='#072725' />
      </linearGradient>
      <linearGradient id={`${id}jade`} x2='0' y2='1'>
        <stop stopColor='#d5fff0' />
        <stop offset='.42' stopColor='#65e0b5' />
        <stop offset='1' stopColor='#119982' />
      </linearGradient>
      <linearGradient id={`${id}gold`} x2='.1' y2='1'>
        <stop stopColor='#fff3b3' />
        <stop offset='.55' stopColor='#ffc666' />
        <stop offset='1' stopColor='#c87528' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}ink)`} />
    <circle cx='16' cy='15.5' r='11.8' stroke='#ffdf92' strokeOpacity='.24' />
    <g fill={`url(#${id}gold)`}>
      <rect x='14.6' y='4' width='2.8' height='21' rx='1.4' />
      <rect x='3.4' y='25' width='25.2' height='2.2' rx='1.1' />
      <path d='M24 4.8 25 7l2.2 1L25 9l-1 2.2L23 9l-2.2-1L23 7z' />
    </g>
    {[0, 1, 2, 3].map((row) => (
      <g key={row} transform={`translate(16 ${9.3 + row * 4.35})`}>
        <rect
          x={-5 - row * 2}
          y='-1.9'
          width={10 + row * 4}
          height='3.9'
          rx='1.9'
          fill={`url(#${id}${row === 0 ? 'gold' : 'jade'})`}
        />
        <path
          d={`M${-3 - row * 2} -1h${3 + row}`}
          stroke='#fff'
          strokeOpacity='.72'
          strokeLinecap='round'
        />
      </g>
    ))}
  </>
));

// 14. 24 点：算术符号围绕的“24”徽章
export const TwentyFourIcon = createGameIcon('TwentyFourIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#38BDF8' />
        <stop offset='1' stopColor='#7C3AED' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='4'
      width='24'
      height='24'
      rx='6'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.35'
    />
    <text
      x='16'
      y='20.5'
      textAnchor='middle'
      fill='#FFF'
      fontSize='13.5'
      fontWeight='800'
      fontFamily='system-ui, -apple-system, sans-serif'
    >
      24
    </text>
    <path
      d='M7.5 8.5h3M9 7v3M21.5 8.5h3'
      stroke='#BAE6FD'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </>
));

// 15. 猜数字：四位密码锁与 AB 命中光点
export const BullsIcon = createGameIcon('BullsIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='7'
        x2='28'
        y2='25'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#34D399' />
        <stop offset='1' stopColor='#4F46E5' />
      </linearGradient>
    </defs>
    <rect
      x='3.5'
      y='7'
      width='25'
      height='18'
      rx='5'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.35'
    />
    <circle cx='9.5' cy='16' r='2.3' fill='#A7F3D0' />
    <circle cx='16' cy='16' r='2.3' fill='#FEF08A' />
    <circle cx='22.5' cy='16' r='2.3' fill='#F9A8D4' />
    <path
      d='M9.5 11.2v1.2M16 11.2v1.2M22.5 11.2v1.2'
      stroke='#FFF'
      strokeOpacity='.7'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </>
));

// 16. 数织：行列线索条与像素爱心图案
export const NonogramIcon = createGameIcon('NonogramIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='10'
        y1='10'
        x2='27'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FB7185' />
        <stop offset='1' stopColor='#E11D48' />
      </linearGradient>
    </defs>
    <rect x='4' y='11' width='4' height='3' rx='1' fill='#94A3B8' />
    <rect x='4' y='16' width='4' height='3' rx='1' fill='#CBD5E1' />
    <rect x='11' y='4' width='3' height='4' rx='1' fill='#94A3B8' />
    <rect x='16' y='4' width='3' height='4' rx='1' fill='#CBD5E1' />
    <rect
      x='10'
      y='10'
      width='18'
      height='18'
      rx='3'
      fill='#1E293B'
      fillOpacity='.35'
      stroke='#CBD5E1'
      strokeOpacity='.5'
    />
    <rect
      x='12.5'
      y='12.5'
      width='4.2'
      height='4.2'
      rx='1'
      fill={`url(#${id}a)`}
    />
    <rect
      x='21.3'
      y='12.5'
      width='4.2'
      height='4.2'
      rx='1'
      fill={`url(#${id}a)`}
    />
    <rect
      x='12.5'
      y='16.9'
      width='13'
      height='4.2'
      rx='1'
      fill={`url(#${id}a)`}
    />
    <rect
      x='16.9'
      y='21.3'
      width='4.2'
      height='4.2'
      rx='1'
      fill={`url(#${id}a)`}
    />
  </>
));

// 数回：一条绕过右下角的环，左上格恰好有两条实边。
export const SlitherlinkIcon = createGameIcon('SlitherlinkIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}loop`} x2='1' y2='1'>
        <stop stopColor='#67E8F9' />
        <stop offset='1' stopColor='#34D399' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill='#122444' />
    <path
      d='M6 6H26V16H16V26H6Z'
      stroke={`url(#${id}loop)`}
      strokeLinejoin='round'
      strokeWidth='2.8'
    />
    {[6, 16, 26].map((y) =>
      [6, 16, 26].map((x) => (
        <circle
          key={`${x}-${y}`}
          cx={x}
          cy={y}
          r='1.9'
          fill={x === 26 && y === 26 ? '#627A98' : '#F0FDFA'}
        />
      )),
    )}
    <path
      d='M9.5 9.6C10 7.6 14 8.5 12 10.8L9.4 13H12.8'
      stroke='#FCD580'
      strokeWidth='1.4'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

// 数和：斜线格把横向与纵向的和交叉标出，白格点缀着待填数字。
export const KakuroIcon = createGameIcon('KakuroIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}grid`} x2='1' y2='1'>
        <stop stopColor='#f0abfc' />
        <stop offset='1' stopColor='#67e8f9' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill='#171738' />
    <g stroke={`url(#${id}grid)`} strokeWidth='1.4' opacity='.9'>
      <path d='M6 6h20v20H6zM6 12h20M6 18h20M6 24h20M12 6v20M18 6v20M24 6v20' />
    </g>
    <path d='M6 6l6 6M12 6l6 6M18 6l6 6' stroke='#fef3c7' strokeWidth='1.2' />
    <g fill='#fef3c7' fontSize='4.8' fontWeight='700' textAnchor='middle'>
      <text x='9' y='10'>
        7
      </text>
      <text x='15' y='10'>
        4
      </text>
      <text x='21' y='10'>
        9
      </text>
    </g>
    <g fill='#67e8f9' fontSize='5.2' fontWeight='700' textAnchor='middle'>
      <text x='9' y='16'>
        2
      </text>
      <text x='15' y='16'>
        5
      </text>
      <text x='21' y='16'>
        3
      </text>
    </g>
  </>
));

// 海岛谜题：一片青蓝海域托住金色岛屿与数字线索。
export const NurikabeIcon = createGameIcon('NurikabeIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sea`} x2='1' y2='1'>
        <stop stopColor='#1D8EA4' />
        <stop offset='1' stopColor='#164875' />
      </linearGradient>
      <linearGradient id={`${id}land`} x2='0.9' y2='1'>
        <stop stopColor='#FFF0B8' />
        <stop offset='1' stopColor='#F2B768' />
      </linearGradient>
    </defs>
    <rect
      x='1.5'
      y='1.5'
      width='29'
      height='29'
      rx='8'
      fill={`url(#${id}sea)`}
    />
    <path
      d='M4 9h8v7h5v6h-5v6H5Z'
      fill={`url(#${id}land)`}
      stroke='#FFE5A1'
      strokeWidth='1.2'
    />
    <path
      d='M19 4h8v7h-4v6h5v9h-9v-7h3v-6h-3Z'
      fill={`url(#${id}land)`}
      stroke='#FFE5A1'
      strokeWidth='1.2'
    />
    <path
      d='M3 19h5M24 13h5M15 5v4'
      stroke='#7BE4E6'
      strokeWidth='1'
      strokeLinecap='round'
      opacity='.75'
    />
    <g fill='#9B5A2A' fontSize='6.5' fontWeight='800' textAnchor='middle'>
      <text x='8' y='14'>
        3
      </text>
      <text x='24' y='10'>
        2
      </text>
      <text x='24' y='25'>
        2
      </text>
    </g>
  </>
));

// 不等号数独：四枚数字方块，金色尖角指向较小的数字。
export const FutoshikiIcon = createGameIcon('FutoshikiIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}ink`} x2='1' y2='1'>
        <stop stopColor='#22465a' />
        <stop offset='1' stopColor='#0a192c' />
      </linearGradient>
      <linearGradient id={`${id}mint`} x2='.35' y2='1'>
        <stop stopColor='#c2fff0' />
        <stop offset='1' stopColor='#41dab4' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}ink)`} />
    <g fill={`url(#${id}mint)`}>
      <rect x='4' y='4' width='9' height='9' rx='2.5' />
      <rect x='19' y='19' width='9' height='9' rx='2.5' />
    </g>
    <rect x='19' y='4' width='9' height='9' rx='2.5' fill='#ffda91' />
    <rect x='4.5' y='19.5' width='8' height='8' rx='2' stroke='#72a2b7' />
    <g strokeLinecap='round' strokeLinejoin='round' strokeWidth='1.6'>
      <path
        d='M17 6.5 15 8.5 17 10.5M6.5 17 8.5 15 10.5 17M21.5 15 23.5 17 25.5 15'
        stroke='#ffda91'
      />
      <path
        d='M7 7.4 8.7 6v5M21.8 6.2h2a1.2 1.2 0 0 1 0 2.4H23h1a1.2 1.2 0 0 1 0 2.4h-2.2M22 22.3c.5-2.3 4.4-1.3 2.8.8L22 26h3.2'
        stroke='#123143'
      />
    </g>
  </>
));

export const MosaicIcon = createGameIcon('MosaicIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}frame`} x2='.4' y2='1'>
        <stop stopColor='#26707b' />
        <stop offset='1' stopColor='#082431' />
      </linearGradient>
      <linearGradient id={`${id}ink`} x2='.6' y2='1'>
        <stop stopColor='#21485b' />
        <stop offset='1' stopColor='#041824' />
      </linearGradient>
      <linearGradient id={`${id}tile`} x2='1' y2='1'>
        <stop stopColor='#f1fff8' />
        <stop offset='1' stopColor='#80e4d3' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}frame)`} />
    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
      <rect
        key={i}
        x={3.5 + (i % 3) * 8.5}
        y={3.5 + Math.floor(i / 3) * 8.5}
        width='8'
        height='8'
        rx='1.6'
        fill={`url(#${id}${i % 2 ? 'tile' : 'ink'})`}
      />
    ))}
    <g
      fill='none'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='1.4'
    >
      <path
        stroke='#87ffce'
        d='M17.7 13.4h-3.1l-.3 2.2c4.6-1.6 4.6 4.4-.2 2.7'
      />
      <path stroke='#1d6462' d='m5.9 14.4 3.2 3.2m0-3.2-3.2 3.2' />
    </g>
    <path
      d='m25.5 1.2 1.6 3.6 3.7 1.7-3.7 1.6-1.6 3.7-1.7-3.7-3.6-1.6 3.6-1.7Z'
      fill='#ffdb87'
    />
  </>
));

// 数一谜题：宣纸上的墨玉方块和朱砂圈。
export const HitoriIcon = createGameIcon('HitoriIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}jade`} x2='.7' y2='1'>
        <stop stopColor='#388375' />
        <stop offset='1' stopColor='#0b2b30' />
      </linearGradient>
      <linearGradient id={`${id}paper`} x2='.35' y2='1'>
        <stop stopColor='#fffcdf' />
        <stop offset='1' stopColor='#eacc91' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}jade)`} />
    <rect
      x='3.5'
      y='3.5'
      width='25'
      height='25'
      rx='4.5'
      fill={`url(#${id}paper)`}
    />
    <path d='M16 4v24M4 16h24' stroke='#9d8050' strokeWidth='.8' />
    <g fill={`url(#${id}jade)`}>
      <rect x='17' y='4.6' width='10.4' height='10.4' rx='2' />
      <rect x='4.6' y='17' width='10.4' height='10.4' rx='2' />
    </g>
    <path
      d='M18.5 9V7q0-1 1-1H24M6 22v-2.6q0-1 1-1h4'
      stroke='#85afa2'
      strokeLinecap='round'
    />
    <path
      d='M8.2 8.4c.5-2.3 4.7-1.8 3.2.8l-3.2 3.4h3.6M20.5 20h1.9c1.9 0 2 2.4 0 2.4h-1 1c2 0 2 2.6 0 2.6h-2'
      stroke='#142f32'
      strokeWidth='1.5'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <path
      d='M13 6.2C9 2.8 3.9 6.7 5 11c1.6 6.1 11 3.8 9.4-2.1-.3-1.2-1.5-2.4-3.1-2.8'
      stroke='#cb462c'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </>
));

// 彩区皇后。棋盘棋子和入口徽章共用镶嵌宝石的金冠。
export const QueensCrown = createGameIcon('QueensCrown', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}gold`} x1='0' y1='0' x2='.32' y2='1'>
        <stop stopColor='#fffbd7' />
        <stop offset='.48' stopColor='#ffdc67' />
        <stop offset='1' stopColor='#f39321' />
      </linearGradient>
    </defs>
    <g
      stroke='#452845'
      strokeWidth='1.7'
      strokeLinejoin='round'
      fill={`url(#${id}gold)`}
    >
      <path d='M6 23 3 9l7.8 5L16 5l5.2 9L29 9l-3 14Z' />
      <rect x='5.5' y='22' width='21' height='5' rx='2' />
      <circle cx='3.4' cy='9.2' r='2.1' />
      <circle cx='28.6' cy='9.2' r='2.1' />
      <circle cx='16' cy='5.5' r='2.4' />
      <path d='m16 12-3 4 3 4 3-4Z' fill='#7954cd' strokeWidth='1.3' />
    </g>
    <path
      d='m6.3 13.4 1.4 6M9 24h7'
      stroke='#fff8c7'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </>
));

export const QueensIcon = createGameIcon('QueensIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}violet`} x2='.6' y2='1'>
        <stop stopColor='#8b72e8' />
        <stop offset='1' stopColor='#50309a' />
      </linearGradient>
    </defs>
    <rect
      x='1'
      y='1'
      width='30'
      height='30'
      rx='7'
      fill={`url(#${id}violet)`}
    />
    <path d='M3 8a5 5 0 0 1 5-5h8v7h-6v7H3Z' fill='#87e4cf' />
    <path d='M29 24a5 5 0 0 1-5 5h-8v-7h6v-7h7Z' fill='#ffadbb' />
    <path d='m24 2 1.2 3L28 6l-2.8 1-1.2 3-1-3-3-1 3-1Z' fill='#fffbe1' />
    <QueensCrown x='3' y='3' size={26} />
  </>
));

// 多米诺骨牌谜题：金边象牙牌和黄铜中钉。
export const DominosaIcon = createGameIcon('DominosaIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}ivory`} x2='.85' y2='1'>
        <stop stopColor='#fffef7' />
        <stop offset='.55' stopColor='#fff3cd' />
        <stop offset='1' stopColor='#ecc38a' />
      </linearGradient>
      <linearGradient id={`${id}brass`} x2='.4' y2='1'>
        <stop stopColor='#ad6017' />
        <stop offset='.4' stopColor='#ffe18c' />
        <stop offset='1' stopColor='#c27b23' />
      </linearGradient>
    </defs>
    <g transform='rotate(-21 15 16)'>
      <rect x='5' y='3' width='14' height='26' rx='3.2' fill='#55331c' />
      <rect x='5' y='2' width='14' height='25' rx='3' fill='#16605a' stroke='#efbc60' />
      <path d='M6.5 14.5H18' stroke='#ffc974' />
      <g fill='#fff1ca'>
        <circle cx='9' cy='6' r='1.5' />
        <circle cx='12' cy='9' r='1.5' />
        <circle cx='15' cy='12' r='1.5' />
        <circle cx='9' cy='18' r='1.5' />
        <circle cx='9' cy='23' r='1.5' />
      </g>
    </g>
    <g transform='rotate(17 20 16)'>
      <rect x='13' y='4' width='15' height='27' rx='3.5' fill='#754320' />
      <rect x='13' y='2' width='15' height='27' rx='3.5' fill={`url(#${id}ivory)`} stroke={`url(#${id}brass)`} strokeWidth='1.6' />
      <path d='M15 15.5H26' stroke='#b77833' />
      <circle cx='20.5' cy='15.5' r='1.25' fill='#e8a43c' stroke='#9b601e' strokeWidth='.45' />
      <g fill='#392819'>
        <circle cx='17.5' cy='6' r='1.5' />
        <circle cx='23.5' cy='6' r='1.5' />
        <circle cx='17.5' cy='12' r='1.5' />
        <circle cx='23.5' cy='12' r='1.5' />
        <circle cx='20.5' cy='9' r='1.5' />
      </g>
      <circle cx='20.5' cy='22' r='2.25' fill='#b4442a' />
    </g>
  </>
));

// 海战舰队谜题：雷达扫过海面上的战列舰。
export const BattleshipIcon = createGameIcon('BattleshipIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sea`} x1='0' y1='0' x2='.45' y2='1'>
        <stop stopColor='#126683' />
        <stop offset='1' stopColor='#081937' />
      </linearGradient>
      <linearGradient id={`${id}steel`} x1='.1' y1='0' x2='.8' y2='1'>
        <stop stopColor='#efffff' />
        <stop offset='1' stopColor='#76b4dc' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='15' fill={`url(#${id}sea)`} stroke='#18cbbc' />
    <g stroke='#49f7cf' strokeWidth='.7' opacity='.7'>
      <circle cx='16' cy='16' r='12' strokeDasharray='1 2' />
      <circle cx='16' cy='16' r='9' />
      <path d='M16 2v25M3 16h26M16 16l10-9' />
    </g>
    <path d='M16 16 20 3q4 1 7 4Z' fill='#4bffb4' opacity='.4' />
    <circle cx='23.5' cy='9' r='1.5' fill='#ffdb67' />
    <path d='M14 13V5m-3 4h6m3 8 6-4' stroke='#d9ffff' strokeWidth='1.4' />
    <path d='M14 4v4l5-2Z' fill='#ff9661' />
    <path d='M7 20v-5h4v-4h6v4h2v1h4l1.5 3Z' fill={`url(#${id}steel)`} />
    <path d='M12 13h4' stroke='#0b5374' strokeWidth='1.4' />
    <path d='m3 18 26-2-5 8H7Z' fill={`url(#${id}steel)`} />
    <path d='M5 21.5 27 20l-3 4H7Z' fill='#3671a8' />
    <path
      d='M4 24q3-2 6 0t6 0 6 0 6-1M9 27q3-1 6 0t7 0'
      stroke='#53fce6'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
  </>
));

// 星战谜题：双色星云、星轨和两颗相隔的金星。
export const StarBattleIcon = createGameIcon('StarBattleIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}night`} x2='.8' y2='1'>
        <stop stopColor='#4770d6' />
        <stop offset='.55' stopColor='#392776' />
        <stop offset='1' stopColor='#131332' />
      </linearGradient>
      <linearGradient id={`${id}sun`} x2='.28' y2='1'>
        <stop stopColor='#fffad3' />
        <stop offset='.52' stopColor='#ffda59' />
        <stop offset='1' stopColor='#ff872d' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}night)`} />
    <path
      d='M2 20h7v-7h7V2m14 11h-7v7h-7v10'
      stroke='#9eb5ff'
      strokeOpacity='.44'
    />
    <path
      d='M6 15C-6 28 17 25 26 13c6-8-1-9-7-7'
      stroke='#79edff'
      strokeWidth='1.4'
      strokeLinecap='round'
    />
    <g fill={`url(#${id}sun)`} stroke='#fff0a7' strokeLinejoin='round'>
      <path d='m12 4 2.35 5.22 5.65.6-4.2 3.9.98 5.57L12 16.4l-5.1 2.9 1.16-5.56L4 9.82l5.64-.6Z' />
      <path d='m23 17 1.64 3.54 3.86.46-2.82 2.67.68 3.83L23 25.6l-3.45 1.9.77-3.83L17.5 21l3.86-.46Z' />
    </g>
    <path d='M12 4v8l-5.1 7.3 1.16-5.56L4 9.82l5.64-.6Z' fill='#fff5b1' />
    <path
      d='m23 7 .9 3 3.1 1-3.1.9-.9 3.1-.9-3.1L19 11l3.1-1Z'
      fill='#d3ffff'
    />
    <circle cx='10' cy='26.5' r='1.2' fill='#a5f8ff' />
    <circle cx='5' cy='6' r='.9' fill='#fff' />
  </>
));

export const GalaxiesIcon = createGameIcon('GalaxiesIcon', (id) => (
  <>
    <defs>
      <radialGradient id={id + 'space'}>
        <stop stopColor='#744fa4' />
        <stop offset='1' stopColor='#141636' />
      </radialGradient>
      <linearGradient id={id + 'arm'} x2='1' y2='.2'>
        <stop stopColor='#67dbff' />
        <stop offset='.54' stopColor='#9b93ff' />
        <stop offset='1' stopColor='#ffb2cf' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='9' fill={`url(#${id}space)`} />
    <g transform='rotate(-32 16 16)'>
      {[0, 180].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 16 16)`}>
          <path
            d='M2 18C-1 8 20 3 26 10c4 5-5 10-11 8 9-1 12-8 1-7C10 11 4 13 2 18Z'
            fill={`url(#${id}arm)`}
          />
          <path
            d='M5 11Q12 4 23 7'
            stroke='#ffe0ed'
            strokeLinecap='round'
            strokeDasharray='.2 2.4'
          />
        </g>
      ))}
    </g>
    <circle cx='16' cy='16' r='4.5' fill='#ffb65b' />
    <path
      d='M16 8l1.8 6.2L24 16l-6.2 1.8L16 24l-1.8-6.2L8 16l6.2-1.8Z'
      fill='#fffbd6'
    />
    <path
      d='M7 4l.8 2.2L10 7l-2.2.8L7 10l-.8-2.2L4 7l2.2-.8ZM25 22l.8 2.2 2.2.8-2.2.8L25 28l-.8-2.2L22 25l2.2-.8Z'
      fill='#98f8ff'
    />
  </>
));

// 连块数字：手绘彩陶拼块与醒目的数字笔触。
export const FillominoIcon = createGameIcon('FillominoIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}bg`} x2='1' y2='1'>
        <stop stopColor='#fff1d6' />
        <stop offset='1' stopColor='#f4bfa7' />
      </linearGradient>
      <filter id={`${id}glow`} x='-30%' y='-30%' width='160%' height='160%'>
        <feGaussianBlur stdDeviation='1.2' result='blur' />
        <feMerge>
          <feMergeNode in='blur' />
          <feMergeNode in='SourceGraphic' />
        </feMerge>
      </filter>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}bg)`} />
    <g stroke='#8d5a62' strokeWidth='1.1' strokeLinejoin='round'>
      <path d='M4 4h8v8H4zM12 4h8v8h-8zM20 4h8v8h-8z' fill='#ffc9b9' />
      <path d='M4 12h8v8H4zM12 12h8v8h-8zM20 12h8v8h-8z' fill='#bce8d1' />
      <path d='M4 20h8v8H4zM12 20h8v8h-8zM20 20h8v8h-8z' fill='#bcd5fa' />
    </g>
    <g
      fill='#694a55'
      fontFamily='ui-rounded, sans-serif'
      fontWeight='800'
      textAnchor='middle'
      dominantBaseline='central'
    >
      <text x='8' y='8' fontSize='6'>
        3
      </text>
      <text x='16' y='8' fontSize='6'>
        2
      </text>
      <text x='24' y='8' fontSize='6'>
        5
      </text>
      <text x='8' y='16' fontSize='6'>
        1
      </text>
      <text x='16' y='16' fontSize='6'>
        4
      </text>
      <text x='24' y='16' fontSize='6'>
        2
      </text>
      <text x='8' y='24' fontSize='6'>
        2
      </text>
      <text x='16' y='24' fontSize='6'>
        3
      </text>
      <text x='24' y='24' fontSize='6'>
        1
      </text>
    </g>
    <path
      d='M4 12h8M12 20h8M20 12h8'
      stroke='#fff5df'
      strokeWidth='1.5'
      opacity='.8'
      filter={`url(#${id}glow)`}
    />
  </>
));

// 斜线网格：蓝图纸上的两条几何斜线与交汇点圆标。
export const SlantIcon = createGameIcon('SlantIcon', (id) => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#10253c' stroke='#7dd3fc' />
    <g stroke='#315572' strokeWidth='.6' opacity='.75'>
      <path d='M6 2v28M11 2v28M16 2v28M21 2v28M26 2v28M2 6h28M2 11h28M2 16h28M2 21h28M2 26h28' />
    </g>
    <path d='M5 27 27 5M5 5l22 22' stroke={`url(#${id}ink)`} strokeWidth='2.4' strokeLinecap='round' />
    <defs>
      <linearGradient id={`${id}ink`} x1='4' y1='28' x2='28' y2='4'>
        <stop stopColor='#22d3ee' />
        <stop offset='1' stopColor='#f0abfc' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='4' fill='#10253c' stroke='#f8fafc' strokeWidth='1.2' />
    <circle cx='16' cy='16' r='1.5' fill='#f8fafc' />
  </>
));

// 矩形分割：四乘四方格中，每一块的数字就是它覆盖的格数。
export const ShikakuIcon = createGameIcon('ShikakuIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}mint`} x2='.45' y2='1'>
        <stop stopColor='#c3fce6' />
        <stop offset='1' stopColor='#40c7af' />
      </linearGradient>
      <linearGradient id={`${id}sun`} x2='.2' y2='1'>
        <stop stopColor='#fff3af' />
        <stop offset='1' stopColor='#ffb45f' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='5' fill='#14374b' />
    <rect
      x='2.5'
      y='2.5'
      width='13'
      height='20'
      rx='2.5'
      fill={`url(#${id}mint)`}
    />
    <rect
      x='16.5'
      y='2.5'
      width='13'
      height='13'
      rx='2.5'
      fill={`url(#${id}sun)`}
    />
    <rect x='16.5' y='16.5' width='13' height='13' rx='2.5' fill='#acbefb' />
    <rect x='2.5' y='23.5' width='13' height='6' rx='2' fill='#ff9c89' />
    <path
      d='M9 3v19M23 3v12M23 17v12M3 9h12M17 9h12M3 16h12M17 23h12M9 24v5'
      stroke='#14374b'
      strokeWidth='.35'
      opacity='.25'
    />
    <g fill='#14374b' fontSize='8' fontWeight='800' textAnchor='middle'>
      <text x='9' y='15.5'>
        6
      </text>
      <text x='23' y='12'>
        4
      </text>
      <text x='23' y='26'>
        4
      </text>
      <text x='9' y='28.5' fontSize='5.5'>
        2
      </text>
    </g>
  </>
));

// 榻榻米分格：蔺草色分区、三种方向线索与醒目的十字接缝警示。
export const TatamibariIcon = createGameIcon('TatamibariIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}rush`} x2='1' y2='1'>
        <stop stopColor='#d8e9b8' />
        <stop offset='1' stopColor='#7aa96b' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='6' fill='#244034' />
    <rect x='3' y='3' width='26' height='26' rx='3' fill={`url(#${id}rush)`} />
    <path d='M3 10h26M3 20h26M10 3v26M20 3v26' stroke='#365d43' strokeWidth='.75' opacity='.6' />
    <path d='M3 3h17v17H3zM20 3h9v10h-9zM20 13h9v16h-9z' fill='none' stroke='#f6edc5' strokeWidth='1.25' />
    <g fill='#19372b' fontSize='6.5' fontWeight='800' textAnchor='middle'>
      <text x='11.5' y='14'>+</text>
      <text x='24.5' y='9'>—</text>
      <text x='24.5' y='23'>|</text>
    </g>
    <circle cx='20' cy='20' r='4' fill='#fff2e5' stroke='#d94b4b' strokeWidth='1.2' />
    <path d='m18.3 18.3 3.4 3.4m0-3.4-3.4 3.4' stroke='#d94b4b' strokeWidth='1.1' strokeLinecap='round' />
  </>
));

// 黑壁线索：石壁方格、白色线索石与一块深色墙砖。
export const TapaIcon = createGameIcon('TapaIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}stone`} x1='0' y1='0' x2='1' y2='1'>
        <stop stopColor='#64748b' />
        <stop offset='1' stopColor='#1e293b' />
      </linearGradient>
    </defs>
    <rect x='1.5' y='1.5' width='29' height='29' rx='7' fill={`url(#${id}stone)`} stroke='#cbd5e1' strokeOpacity='.65' />
    <g fill='none' stroke='#cbd5e1' strokeOpacity='.25' strokeWidth='.7'>
      <path d='M6 3v26M11 3v26M16 3v26M21 3v26M26 3v26M3 6h26M3 11h26M3 16h26M3 21h26M3 26h26' />
    </g>
    <rect x='17' y='17' width='9' height='9' rx='1.5' fill='#0f172a' stroke='#020617' strokeWidth='1.2' />
    <rect x='6' y='6' width='9' height='9' rx='2' fill='#f8fafc' stroke='#facc15' strokeWidth='1' />
    <text x='10.5' y='11.2' fill='#334155' fontSize='5.5' fontWeight='800' textAnchor='middle'>
      1·2
    </text>
    <circle cx='21.5' cy='21.5' r='1.4' fill='#334155' />
  </>
));

export const HidatoIcon = createGameIcon('HidatoIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}jade`} x1='4' y1='4' x2='28' y2='28'>
        <stop stopColor='#b8fff0' />
        <stop offset='1' stopColor='#159b8e' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='8' fill='#07363b' stroke='#91f3df' strokeOpacity='.55' />
    <path d='M7 23c2-8 4-13 8-13 4 0 4 7 8 7 2 0 3-2 3-5' fill='none' stroke={`url(#${id}jade)`} strokeWidth='2.4' strokeLinecap='round' />
    <circle cx='7' cy='23' r='2.4' fill='#f5d875' />
    <circle cx='23' cy='12' r='2.4' fill='#f5d875' />
    <circle cx='12' cy='15' r='1.5' fill='#d8fff4' />
    <circle cx='17' cy='20' r='1.5' fill='#d8fff4' />
  </>
));

export const NorinoriIcon = createGameIcon('NorinoriIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'ink'} x2='.3' y2='1'>
        <stop stopColor='#3d5262' />
        <stop offset='1' stopColor='#111b28' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='6' fill='#fdf1ce' stroke='#75432d' strokeWidth='1.6' />
    <path d='M2 12h19v9H11v9H6a4 4 0 0 1-4-4Z' fill='#a3cfbf' />
    <path d='M11 2v28M21 2v28M2 11h28M2 21h28' stroke='#827765' strokeOpacity='.48' />
    <path d='M2 11h19v10H11v9' stroke='#62382b' strokeWidth='1.9' />
    <g fill={`url(#${id}ink)`}>
      <rect x='3.7' y='3.7' width='15.5' height='6' rx='2.2' />
      <rect x='22.4' y='12.8' width='6' height='15.5' rx='2.2' />
    </g>
    <path d='M11 4v5M23 21h5' stroke='#ede1be' strokeOpacity='.7' />
    <circle cx='6.5' cy='16' r='2.3' fill='#b7422a' />
  </>
));

// A pair of interlocking seal impressions, L and T.
export const LitsIcon = createGameIcon('LitsIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'seal'} x2='.8' y2='1'>
        <stop stopColor='#db5032' />
        <stop offset='1' stopColor='#8d241d' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='6' fill={`url(#${id}seal)`} />
    <rect x='4' y='4' width='24' height='24' rx='2' fill='#fff2ce' />
    <path d='M10 4v24M16 4v24M22 4v24M4 10h24M4 16h24M4 22h24' stroke='#dfc7a3' strokeWidth='.7' />
    <path d='M5 5h5v12h6v5H5z' fill='#253339' />
    <path d='M11 5h16v5h-5v6h-6v-6h-5z' fill='#bb3724' />
    <path d='M11 5v11h12v11' fill='none' stroke='#623322' strokeWidth='1.1' />
    <circle cx='19.5' cy='24.5' r='1.6' fill='#c03824' />
  </>
));

// 缝线配对：三块拼布上的双孔绣线。
export const StitchesIcon = createGameIcon('StitchesIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'silk'} x2='0' y2='1'>
        <stop stopColor='#ffb85a' />
        <stop offset='.45' stopColor='#f66836' />
        <stop offset='1' stopColor='#ae332a' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#ffdfa4' />
    <path d='M8 1h6v18h5v12H8a7 7 0 0 1-7-7V8a7 7 0 0 1 7-7Z' fill='#78beb3' />
    <path d='M19 19h12v5a7 7 0 0 1-7 7h-5Z' fill='#e99793' />
    <path d='M14 1v18h17M19 19v12' stroke='#433751' strokeWidth='1.5' />
    <rect x='3.5' y='3.5' width='25' height='25' rx='5' stroke='#fff8de' strokeWidth='.9' strokeDasharray='1.8 1.4' />
    <g fill='#422c37' stroke='#fff7d8' strokeWidth='.9'>
      <circle cx='8' cy='11' r='2.65' />
      <circle cx='20' cy='11' r='2.65' />
      <circle cx='25' cy='15' r='2.2' />
      <circle cx='25' cy='24' r='2.2' />
    </g>
    <path d='M8 11Q14 9 20 11M25 15q-1 4.5 0 9' stroke='#793929' strokeWidth='3.4' strokeLinecap='round' />
    <path d='M8 10.8Q14 8.8 20 10.8M25 15q-1 4.5 0 9' stroke={`url(#${id}silk)`} strokeWidth='2.4' strokeLinecap='round' />
    <rect x='1' y='1' width='30' height='30' rx='7' stroke='#433751' strokeWidth='1.5' />
  </>
));

// 轨道拼图，弯轨、枕木与信号灯。
export const TracksIcon = createGameIcon('TracksIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'yard'} x2='0.3' y2='1'>
        <stop stopColor='#359090' />
        <stop offset='1' stopColor='#123d46' />
      </linearGradient>
      <clipPath id={id + 'rail'}>
        <rect x='1' y='1' width='30' height='30' rx='7' />
      </clipPath>
    </defs>
    <g clipPath={`url(#${id}rail)`}>
      <path fill={`url(#${id}yard)`} d='M0 0h32v32H0z' />
      <path
        stroke='#d38a50'
        strokeWidth='3'
        d='M3 28h17M4 23l16 2M6 17l15 5M10 11l13 10M17 7l9 14M24 5l4 16M30 5v16'
      />
      <path
        d='M7 32Q7 9 32 9M16 32Q16 17 32 17'
        stroke='#352e2a'
        strokeWidth='4'
      />
      <path
        d='M7 32Q7 9 32 9M16 32Q16 17 32 17'
        stroke='#fff5d9'
        strokeWidth='2'
      />
      <path d='M7 8v6' stroke='#382622' strokeWidth='2.5' />
      <circle cx='7' cy='7' r='4' fill='#f0643c' stroke='#ffe590' strokeWidth='1.5' />
      <circle cx='6' cy='6' r='1.3' fill='#fffbd9' />
    </g>
  </>
));

// 乡间小路，麦田与村舍间的弯道。
export const CountryRoadIcon = createGameIcon('CountryRoadIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'meadow'} x2='0' y2='1'>
        <stop stopColor='#a3daeb' />
        <stop offset='.52' stopColor='#fff1b2' />
        <stop offset='.53' stopColor='#b9cf65' />
        <stop offset='1' stopColor='#468457' />
      </linearGradient>
      <clipPath id={id + 'field'}>
        <rect x='1' y='1' width='30' height='30' rx='7' />
      </clipPath>
    </defs>
    <g clipPath={`url(#${id}field)`}>
      <path d='M0 0h32v32H0z' fill={`url(#${id}meadow)`} />
      <circle cx='22.5' cy='8.5' r='4.1' fill='#ffbd44' stroke='#fffadc' />
      <path d='M-1 13Q9 9 22 18L-1 24Z' fill='#609b73' />
      <path d='M-1 22Q20 11 33 14V28Z' fill='#afca5c' />
      <path d='M6 16V9h8v7' fill='#fff5d7' />
      <path d='M4 10l6-5 6 5z' fill='#d95230' stroke='#a63926' strokeLinejoin='round' />
      <path d='M9 16v-4h2v4' fill='#855236' />
      <path d='M0 28Q16 18 32 18V32H0Z' fill='#edb84f' />
      <path d='M0 21Q16 22 32 31v1H0Z' fill='#4e955c' />
      <path d='M9 16C26 19 10 19 8 22S19 27 20 33h10C25 24 9 25 12 22S29 17 11 16Z' fill='#fff2c7' />
      <path d='M25 19v4' stroke='#733e23' strokeWidth='1.6' />
      <ellipse cx='25' cy='16' rx='2.6' ry='5.2' fill='#23644f' />
    </g>
    <rect x='1' y='1' width='30' height='30' rx='7' stroke='#245447' strokeWidth='1.5' />
  </>
));

export const KakurasuIcon = createGameIcon('KakurasuIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'walnut'} x2='.65' y2='1'>
        <stop stopColor='#995536' />
        <stop offset='1' stopColor='#432014' />
      </linearGradient>
      <linearGradient id={id + 'brass'} x2='0' y2='1'>
        <stop stopColor='#fff0ae' />
        <stop offset='1' stopColor='#d98b38' />
      </linearGradient>
    </defs>
    <rect
      x='1'
      y='1'
      width='30'
      height='30'
      rx='7'
      fill={`url(#${id}walnut)`}
    />
    <rect x='6' y='6' width='18' height='18' rx='2' fill='#ffe6b4' />
    <path d='M12 6v18m6-18v18M6 12h18M6 18h18' stroke='#9e613f' />
    <path
      d='M7 7h4v4H7zM19 7h4v4h-4zM13 13h4v4h-4zM7 19h4v4H7z'
      fill='#271e1b'
    />
    <path
      d='M9 3v2m6-2v2m6-2v2M3 9h2m-2 6h2m-2 6h2'
      stroke='#ffcd6a'
      strokeWidth='2'
    />
    <g fill={`url(#${id}brass)`}>
      {[9, 15, 21].map((v) => (
        <React.Fragment key={v}>
          <ellipse cx='27' cy={v} rx='2' ry='2.6' />
          <ellipse cx={v} cy='27' rx='2.6' ry='2' />
        </React.Fragment>
      ))}
    </g>
  </>
));

export const KropkiIcon = createGameIcon('KropkiIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'jade'} x2='1' y2='1'>
        <stop stopColor='#ccf4d6' />
        <stop offset='1' stopColor='#51b89d' />
      </linearGradient>
      <radialGradient id={id + 'ink'} cx='.3' cy='.23' r='.8'>
        <stop stopColor='#738589' />
        <stop offset='.52' stopColor='#243537' />
        <stop offset='1' stopColor='#081616' />
      </radialGradient>
      <radialGradient id={id + 'pearl'} cx='.3' cy='.25' r='.8'>
        <stop stopColor='white' />
        <stop offset='.6' stopColor='#fffef2' />
        <stop offset='1' stopColor='#bfd0c7' />
      </radialGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='6' fill={`url(#${id}jade)`} stroke='#145147' strokeWidth='1.6' />
    <path d='M16 2v28M2 16h28' stroke='#237e68' strokeWidth='1.3' />
    <path d='M6 8a2 2 0 1 1 3.6 1.2L6 13h4M25 20l-4 5h6m-2-3v5' stroke='#164e42' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round' />
    <circle cx='16' cy='9' r='4' fill={`url(#${id}ink)`} stroke='#102521' />
    <circle cx='16' cy='23' r='4' fill={`url(#${id}pearl)`} stroke='#286656' />
    <circle cx='23' cy='16' r='2.6' fill={`url(#${id}pearl)`} stroke='#286656' />
  </>
));

// 溪流连白：山涧里的石块、曲折水道和交点数字。
export const CreekIcon = createGameIcon('CreekIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'water'} x2='.4' y2='1'>
        <stop stopColor='#bef5df' />
        <stop offset='.6' stopColor='#46c6c7' />
        <stop offset='1' stopColor='#137c99' />
      </linearGradient>
      <linearGradient id={id + 'rock'} x2='.25' y2='1'>
        <stop stopColor='#416575' />
        <stop offset='1' stopColor='#0a2234' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={'url(#' + id + 'water)'} stroke='#85e3d4' />
    <path d='M11 1v30M21 1v30M1 11h30M1 21h30' stroke='#16616d' strokeOpacity='.46' />
    <path d='M6 6c12-4 17 0 8 9S16 29 26 25M4 8c11-3 13-1 9 3M12 21q-1 8 10 7' stroke='#edfffa' strokeWidth='1.2' strokeLinecap='round' />
    <g fill={'url(#' + id + 'rock)'} stroke='#112e42' strokeWidth='.6'>
      <path d='M2.5 17q0-5 4-5t3.5 5q0 3-4 3t-3.5-3M12 25q0-3 3-3t5 4q0 4-4 4t-4-5' />
      <path d='M22 6q0-4 3-4t4.5 5q0 3-4 3T22 6M22 16q0-4 4-4t4 5q0 3-4 3t-4-4' />
    </g>
    <circle cx='21' cy='11' r='5' fill='#fcf9e8' stroke='#105467' />
    <path d='M19.4 9.5c.4-2.3 4.3-1.9 3.2.6-.5 1.2-3.1 2-3.1 3.2H23' stroke='#0d4d50' strokeWidth='1.2' strokeLinecap='round' strokeLinejoin='round' />
  </>
));

export const EasyAsABCIcon = createGameIcon('EasyAsABCIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'ink'} x2='.55' y2='1'>
        <stop stopColor='#637ac0' />
        <stop offset='1' stopColor='#263363' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={'url(#' + id + 'ink)'} />
    <rect x='7' y='7' width='18' height='18' rx='4' fill='#fff8e5' />
    <path d='M11.5 21 16 11l4.5 10M13 18h6' stroke='#35437d' strokeWidth='2.4' strokeLinejoin='round' strokeLinecap='round' />
    <path d='M13 3h6l-3 3ZM13 29h6l-3-3Z' fill='#ffcd78' />
    <path d='M3 13v6l3-3ZM29 13v6l-3-3Z' fill='#88f2d4' />
  </>
));

export const CastleWallIcon = createGameIcon('CastleWallIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'keep'} x2='.25' y2='1'>
        <stop stopColor='#366183' />
        <stop offset='1' stopColor='#111b36' />
      </linearGradient>
      <linearGradient id={id + 'stone'} x2='.35' y2='1'>
        <stop stopColor='#fffdf1' />
        <stop offset='1' stopColor='#dfb873' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}keep)`} stroke='#caa470' />
    <path d='M16 12V4h7l-2 2 2 2h-7' stroke='#ffcd6d' fill='#dc6a45' strokeLinejoin='round' />
    <path d='M7 23v-9l-1-1V9h2.5v2h2V9H13v4h6V9h2.5v2h2V9H26v4l-1 1v9H7Z' fill={`url(#${id}stone)`} stroke='#fff1bc' strokeLinejoin='round' />
    <path d='M13 23v-4a3 3 0 0 1 6 0v4M9 15h1.8v3H9zM21 15h1.8v3H21z' fill='#1d2d48' />
    <path d='M5 21v4q0 2 2 2h18q2 0 2-2v-4' stroke='#ffd06b' strokeWidth='1.8' strokeLinecap='round' fill='none' />
    <circle cx='5' cy='21' r='2.1' fill='#fffef3' stroke='#394860' />
    <circle cx='27' cy='21' r='2.1' fill='#172033' stroke='#fff1bc' />
  </>
));

export const DbchocoIcon = createGameIcon('DbchocoIcon', () => (
  <>
    <rect x='2' y='2' width='28' height='28' rx='7' fill='#8a4f23' />
    <rect x='6' y='6' width='9' height='20' rx='2' fill='#fff9e9' />
    <rect x='17' y='6' width='9' height='20' rx='2' fill='#6e665e' />
    <path d='M15 6v20' stroke='#e6bd83' strokeWidth='1.5' />
  </>
));

export const AquapelagoIcon = createGameIcon('AquapelagoIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'lagoon'} x2='.25' y2='1'>
        <stop stopColor='#91f5dd' />
        <stop offset='1' stopColor='#0990a8' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={'url(#' + id + 'lagoon)'} stroke='#176778' />
    <path d='M4 16q2 2 5 0m14 0q2 2 5 0M13 26q3 1.7 6 0' stroke='#e7fffb' strokeWidth='1.4' strokeLinecap='round' />
    <path d='M7 24l9-9 9 9' stroke='#173549' strokeWidth='3' />
    <g fill='#102f40' stroke='#203f51'>
      <rect x='3.5' y='20.5' width='7' height='7' rx='2' />
      <rect x='21.5' y='20.5' width='7' height='7' rx='2' />
      <rect x='9.5' y='4' width='13' height='14' rx='3.5' />
    </g>
    <path d='M14 8.4c1.4-2.3 5.3-1.5 4.2 1-.4.9-1.3 1.4-2.7 1.4 4.8-.3 3.4 6-1.7 3' stroke='#ffdc78' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' />
    <path d='M5 23v-.7h2m16 .7v-.7h2' stroke='#94ccca' strokeLinecap='round' />
  </>
));

// Four interlocking tetrominoes in a square frame.
export const TetrominousIcon = createGameIcon('TetrominousIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'jade'} x2='1' y2='1'>
        <stop stopColor='#336866' />
        <stop offset='1' stopColor='#112d3d' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}jade)`} />
    <g stroke='#163945' strokeWidth='1.1' strokeLinejoin='round'>
      <rect x='4' y='4' width='24' height='6' rx='1.8' fill='#7de5ed' />
      <path d='M4 10H16V16H10V28H4Z' fill='#ffc07b' />
      <path d='M16 10H22V22H16V28H10V16H16Z' fill='#80edbe' />
      <path d='M22 10H28V28H16V22H22Z' fill='#d3baff' />
    </g>
    <path d='M6 6H26M6 12H14M18 12V18M24 12V24' stroke='#fff' opacity='.72' strokeLinecap='round' />
  </>
));

export const RippleIcon = createGameIcon('RippleIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'pool'} x2='.35' y2='1'>
        <stop stopColor='#116c79' />
        <stop offset='1' stopColor='#063a4a' />
      </linearGradient>
      <linearGradient id={id + 'drop'} x2='0' y2='1'>
        <stop stopColor='#fff7cc' />
        <stop offset='1' stopColor='#64f5dd' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='9' fill={`url(#${id}pool)`} stroke='#67caba' />
    <g stroke='#93f8e5' strokeWidth='1.4'>
      <ellipse cx='16' cy='21' rx='12' ry='5.2' opacity='.65' />
      <ellipse cx='16' cy='21' rx='7.4' ry='3' />
    </g>
    <path d='M16 4c-1 3-5 7-5 10a5 5 0 0 0 10 0c0-3-4-7-5-10Z' fill={`url(#${id}drop)`} stroke='#07576b' strokeWidth='1.5' />
    <path d='M13.6 13.8a2.6 2.6 0 0 0 1.3 2.2' stroke='white' strokeWidth='1.5' strokeLinecap='round' />
  </>
));

// 异区同数：琥珀色的三个数字与留空标记。
export const NanroIcon = createGameIcon('NanroIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'amber'} x2='.3' y2='1'>
        <stop stopColor='#ffe29a' />
        <stop offset='1' stopColor='#eb9d32' />
      </linearGradient>
    </defs>
    <rect x='1.5' y='1.5' width='29' height='29' rx='6' fill='#fff6dc' stroke='#71401d' strokeWidth='2' />
    <path d='M4 16V8Q4 4 8 4H24Q28 4 28 8V15H16V28H8Q4 28 4 24Z' fill={`url(#${id}amber)`} />
    <path d='M16 2V30M2 16H30' stroke='#995119' strokeWidth='1.4' />
    <g fill='#57280b' fontFamily='Georgia,serif' fontSize='12' fontWeight='700' textAnchor='middle'>
      <text x='9' y='13'>3</text><text x='23' y='13'>3</text><text x='9' y='27'>3</text>
    </g>
    <path d='M21 21L25 25M25 21L21 25' stroke='#a36430' strokeWidth='1.7' strokeLinecap='round' />
  </>
));

// 数块邻避：彩陶岩块拼成的区块与数字。
export const SuguruIcon = createGameIcon('SuguruIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'clay'} x2='.2' y2='1'>
        <stop stopColor='#f2c486' />
        <stop offset='1' stopColor='#b66045' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#fff4df' stroke='#8f4e3b' />
    <path d='M3 3h13v13H3zM16 3h13v13H16zM3 16h13v13H3zM16 16h13v13H16z' fill={`url(#${id}clay)`} stroke='#7a4338' strokeWidth='1.3' strokeLinejoin='round' />
    <path d='M3 16h26M16 3v26' stroke='#f7d6a5' strokeWidth='2.2' opacity='.8' />
    <g fill='#fff8e8' stroke='#713a35' strokeWidth='.7' fontFamily='Georgia,serif' fontSize='7' fontWeight='700' textAnchor='middle'>
      <text x='9.5' y='12'>1</text><text x='22.5' y='12'>2</text><text x='9.5' y='25'>3</text><text x='22.5' y='25'>5</text>
    </g>
  </>
));

// 直弯等距：围绕格心的单一折线回路与等距标记。
export const GeradewegIcon = createGameIcon('GeradewegIcon', () => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#102b3b' stroke='#74d7c7' />
    <path
      d='M7 7H25V16H16V25H7Z'
      fill='none'
      stroke='#74d7c7'
      strokeWidth='2.5'
      strokeLinejoin='round'
    />
    <circle cx='25' cy='7' r='3.2' fill='#ffd166' />
    <circle cx='16' cy='16' r='2.6' fill='#ffd166' />
  </>
));

// 信号环路：双轨上的数字圆与翠绿信号灯。
export const ShingokiIcon = createGameIcon('ShingokiIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'signal'} x2='0' y2='1'>
        <stop stopColor='#245c60' />
        <stop offset='1' stopColor='#081a29' />
      </linearGradient>
      <radialGradient id={id + 'lamp'} cx='.35' cy='.27' r='.75'>
        <stop stopColor='#faffed' />
        <stop offset='.4' stopColor='#82ffcb' />
        <stop offset='1' stopColor='#0ab68b' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}signal)`} />
    <path d='M7 7H25V16H16V25H7Z' stroke='#ffc268' strokeWidth='2.8' strokeLinejoin='round' />
    <path d='M7 7H25V16H16V25H7Z' stroke='#74512c' strokeWidth='.7' />
    <circle cx='16' cy='7' r='4.4' fill='#fffbea' stroke='#ffe0a5' strokeWidth='.7' />
    <path d='M15 5.4Q16 4 17.1 5.3Q18 6.5 16 7Q18 7.4 17 8.7Q16 10 14.8 8.6' stroke='#182d3b' strokeWidth='1.2' strokeLinecap='round' />
    <circle cx='7' cy='25' r='4.5' fill='#101d2c' stroke='#8beccc' />
    <path d='M7.7 27.3V22.7L5.3 26H9' stroke='#fffcf2' strokeWidth='1.1' strokeLinejoin='round' strokeLinecap='round' />
    <circle cx='25' cy='16' r='3.6' fill={`url(#${id}lamp)`} stroke='#abffdf' strokeWidth='.6' />
    <path d='M23 23H27M23 26H27' stroke='#ffc268' strokeWidth='1.6' strokeLinecap='round' />
  </>
));

// 平衡环路：金线天秤与一黑一白两颗星珠。
export const BalanceLoopIcon = createGameIcon('BalanceLoopIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='.8' y2='1'>
        <stop stopColor='#3a477c' />
        <stop offset='1' stopColor='#10152d' />
      </linearGradient>
      <radialGradient id={id + 'moon'} cx='.3' cy='.2' r='.8'>
        <stop stopColor='#fff' />
        <stop offset='.6' stopColor='#fffaef' />
        <stop offset='1' stopColor='#b4c4e5' />
      </radialGradient>
      <radialGradient id={id + 'onyx'} cx='.28' cy='.17' r='.7'>
        <stop stopColor='#8695c0' />
        <stop offset='.55' stopColor='#222740' />
        <stop offset='1' stopColor='#040615' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}sky)`} />
    <g stroke='#efbb69' strokeLinejoin='round' strokeLinecap='round'>
      <path d='M8 10H24V21H8ZM16 8V25M11 26H21' strokeWidth='1.7' />
      <path d='M3.5 19Q8 24.5 12.5 19M19.5 19Q24 24.5 28.5 19' fill='#efbb69' />
      <circle cx='8' cy='16' r='4.3' fill={`url(#${id}moon)`} stroke='#ffedb8' />
      <circle cx='24' cy='16' r='4.3' fill={`url(#${id}onyx)`} stroke='#ffedb8' />
    </g>
    <path d='M16 3Q16.7 7.3 21 8Q16.7 8.7 16 13Q15.3 8.7 11 8Q15.3 7.3 16 3' fill='#fff4c4' />
    <path d='M6.7 15H9.3M6.7 16.9H9.3' stroke='#141832' strokeWidth='.85' />
    <path d='M22.6 15H25.4M22.6 16.9H25.4M25 14L23 18' stroke='#fffbe8' strokeWidth='.85' />
  </>
));

// 中点环路。星点落在青玉色轨道的直段中点。
export const MidLoopIcon = createGameIcon('MidLoopIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'orbit'} x2='.7' y2='1'>
        <stop stopColor='#1e5363' />
        <stop offset='1' stopColor='#08152c' />
      </linearGradient>
      <radialGradient id={id + 'star'} cx='.3' cy='.22' r='.65'>
        <stop stopColor='#61748a' />
        <stop offset='.46' stopColor='#112134' />
        <stop offset='1' stopColor='#010515' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}orbit)`} />
    <g strokeLinejoin='round'>
      <path d='M7 7H25V17H17V25H7Z' stroke='#34f6cd' strokeWidth='4' opacity='.22' />
      <path d='M7 7H25V17H17V25H7Z' stroke='#77ffe1' strokeWidth='1.8' />
    </g>
    <g fill={`url(#${id}star)`} strokeWidth='.95'>
      <circle cx='16' cy='7' r='3.6' stroke='#ffe2a2' />
      <circle cx='7' cy='16' r='3.6' stroke='#ffe2a2' />
      <circle cx='21' cy='17' r='2.6' stroke='#9eeeff' />
      <circle cx='12' cy='25' r='2.6' stroke='#9eeeff' />
    </g>
    <path d='M24 20Q24.5 24 28 24Q24.5 24 24 28Q23.5 24 20 24Q23.5 24 24 20' fill='#ffe7ab' />
  </>
));

export const DoubleBackIcon = createGameIcon('DoubleBackIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'glass'} x2='.6' y2='1'>
        <stop stopColor='#9ce1e5' />
        <stop offset='1' stopColor='#4992b8' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#102e50' />
    <g stroke='#102e50' strokeWidth='1.4' strokeLinejoin='round'>
      <path d='M3 8Q3 3 8 3H16V10H10V22H3Z' fill='#b6afd9' />
      <path d='M16 3H24Q29 3 29 8V16H22V10H16Z' fill='#ebc993' />
      <path d='M3 22H10V10H22V16H16V29H8Q3 29 3 24Z' fill={`url(#${id}glass)`} />
      <path d='M16 16H29V24Q29 29 24 29H16Z' fill='#79c2b1' />
    </g>
    <g fill='none' strokeLinejoin='round'>
      <path d='M7 7H25V13H13V19H25V25H7Z' stroke='#075684' strokeWidth='3.6' />
      <path d='M7 7H25V13H13V19H25V25H7Z' stroke='#c1ffff' strokeWidth='1.6' />
    </g>
    <path d='M22 3L23 6L26 7L23 8L22 11L21 8L18 7L21 6Z' fill='#fff9da' />
// 日月同辉
  </>
));

export const MoonsunIcon = createGameIcon('MoonsunIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='1' y2='1'>
        <stop stopColor='#364d96' />
        <stop offset='.55' stopColor='#182b56' />
        <stop offset='1' stopColor='#0a1736' />
      </linearGradient>
      <linearGradient id={id + 'light'} x2='.3' y2='1'>
        <stop stopColor='#fff8ae' />
        <stop offset='1' stopColor='#f69538' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='9' fill={`url(#${id}sky)`} />
    <path d='M5 15V10Q5 5 10 5H16M27 17V22Q27 27 22 27H16' stroke='#89e6ff' strokeWidth='1.3' strokeLinecap='round' />
    <path d='M9 9a6.4 6.4 0 1 0 8.5 8.5A7.1 7.1 0 0 1 9 9Z' fill='#d5f3ff' />
    <circle cx='21' cy='11' r='4.4' fill={`url(#${id}light)`} />
    <path d='M21 4v1m0 12v1m-7-7h1m12 0h1M16 6l.8.8m8.4 8.4.8.8M26 6l-.8.8m-8.4 8.4-.8.8' stroke='#ffdd84' strokeLinecap='round' />
    <path d='m9 27 .7-1.8L11.5 24.5l-1.8-.7L9 22l-.7 1.8-1.8.7 1.8.7Z' fill='#ffdd84' />
  </>
));

export const NurimisakiIcon = createGameIcon('NurimisakiIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'lagoon'} x2='0' y2='1'>
        <stop stopColor='#b9eeee' />
        <stop offset='.55' stopColor='#71d6cb' />
        <stop offset='1' stopColor='#17849d' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}lagoon)`} stroke='#174c62' />
    <circle cx='23.5' cy='8.5' r='4' fill='#ffdc83' />
    <path d='M2 9h6v5h10v5h5l3 5H2Z' fill='#173448' />
    <path d='M2 9h6v5h10v5h5' stroke='#397a7b' strokeWidth='2' />
    <path d='M4 24h12l3 2h9M7 28h7' stroke='#cefaf2' strokeWidth='1.5' strokeLinecap='round' />
    <circle cx='13' cy='9' r='6' fill='#fffef4' stroke='#125469' strokeWidth='1.8' />
    <path d='M11.3 6.4c4-2 4.8 2.6 1.3 2.6 3.6 0 2.7 4.6-1.5 2.8' stroke='#173448' strokeWidth='1.5' strokeLinecap='round' />
  </>
));

export const ShimaguniIcon = createGameIcon('ShimaguniIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'lagoon'} x2='.25' y2='1'>
        <stop stopColor='#61ece2' />
        <stop offset='1' stopColor='#126494' />
      </linearGradient>
      <linearGradient id={id + 'reef'} x2='.7' y2='1'>
        <stop stopColor='#c8eb6c' />
        <stop offset='1' stopColor='#069c67' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}lagoon)`} />
    <path d='M20 2V12H12V21H2M30 12H20V30' stroke='#073c54' strokeWidth='1.8' />
    <path d='M5 7H16V10H10V17H5ZM14 15H18V25H14ZM23 17H28V22H23Z'
      fill={`url(#${id}reef)`} stroke='#fcffd7' strokeWidth='1.4' strokeLinejoin='round' />
    <path d='M5 25Q7 23 9 25T13 25M23 26Q25 24 27 26' stroke='#98faff' strokeWidth='1.4' strokeLinecap='round' />
    <circle cx='24.5' cy='7.5' r='5.5' fill='#ffe8a5' />
    <path d='M22.8 6C23 3.4 28 5 25.2 7.4L23 10H26.6' stroke='#634017' strokeWidth='1.4' strokeLinecap='round' strokeLinejoin='round' />
  </>
));

export const NuribouIcon = createGameIcon('NuribouIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'ink'} x2='0' y2='1'>
        <stop stopColor='#102325' />
        <stop offset='.32' stopColor='#40665a' />
        <stop offset='.54' stopColor='#193330' />
        <stop offset='1' stopColor='#091712' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#23624d' />
    <rect x='3' y='3' width='26' height='26' rx='5' fill='#fff1cd' />
    <path d='M12 3v26m8-26v26M3 12h26M3 20h26' stroke='#bb995a' opacity='.6' />
    <g fill={`url(#${id}ink)`}>
      <rect x='4.5' y='4.5' width='6.5' height='6.5' rx='2' />
      <rect x='12.5' y='13' width='7' height='15' rx='2' />
    </g>
    <path d='M12.5 20h7' stroke='#9ab397' />
    <path d='M6 22.5c0-2.8 5-2.6 4 .2l-4 4h4M24.5 5l-3 4H27m-1.5-2.5V11' stroke='#a55211' strokeWidth='1.6' strokeLinejoin='round' strokeLinecap='round' />
  </>
));

export const KurottoIcon = createGameIcon('KurottoIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'jade'} x2='.6' y2='1'>
        <stop stopColor='#357469' />
        <stop offset='1' stopColor='#08241f' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}jade)`} />
    <rect x='4' y='4' width='24' height='24' rx='4' fill='#fff8df' />
    <path d='M12 4V28M20 4V28M4 12H28M4 20H28' stroke='#b4c6ac' strokeWidth='.75' />
    <path d='M5 12V8Q5 5 8 5H20V12H12V20H5ZM20 20H27V24Q27 27 24 27H20Z' fill='#10211f' />
    <circle cx='16' cy='16' r='6' fill='#fff8dc' stroke='#d99932' strokeWidth='1.6' />
    <path d='M14.4 13.5C18.1 11.7 19.1 15.8 15.8 15.8C19.4 15.7 18.2 20.2 14.3 18.6' stroke='#163631' strokeWidth='1.6' strokeLinecap='round' />
    <circle cx='8' cy='24' r='1.6' fill='#529383' />
  </>
));

export const CompassIcon = createGameIcon('CompassIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'night'} x2='.8' y2='1'>
        <stop stopColor='#254777' />
        <stop offset='1' stopColor='#101631' />
      </linearGradient>
      <clipPath id={id + 'map'}>
        <rect x='1' y='1' width='30' height='30' rx='7' />
      </clipPath>
    </defs>
    <g clipPath={`url(#${id}map)`}>
      <rect width='32' height='32' fill={`url(#${id}night)`} />
      <path d='M0 0H11V6H17V12H7V18H0Z' fill='#29b1b0' />
      <path d='M32 32H16V26H21V20H26V14H32Z' fill='#9270df' />
      <path d='M0 18H7V12H17V6H11V0M16 32V26H21V20H26V14H32' stroke='#0f2544' strokeWidth='1.3' />
      <circle cx='16' cy='16' r='10.6' fill='#152847' stroke='#ffce78' strokeWidth='1.4' />
      <path d='M9 9L16 13L23 9L19 16L23 23L16 19L9 23L13 16Z' fill='#64c8d5' />
      <path d='M16 2L19 13L29 16L19 19L16 29L13 19L3 16L13 13Z' fill='#fff1c0' />
      <path d='M16 2L19 13L16 16L13 13Z' fill='#ff7656' />
      <path d='M16 16L29 16L19 19ZM16 16L16 29L13 19ZM16 16L3 16L13 13Z' fill='#e69d43' />
      <circle cx='16' cy='16' r='2' stroke='#fff8d4' fill='#113258' />
      <path d='M26 3V8M23.5 5.5H28.5M5 24V28M3 26H7' stroke='#fff4c1' strokeWidth='1.1' strokeLinecap='round' />
    </g>
    <rect x='1' y='1' width='30' height='30' rx='7' stroke='#7492b9' />
  </>
));

export const UndeadIcon = createGameIcon('UndeadIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'night'} x2='.35' y2='1'>
        <stop stopColor='#555597' />
        <stop offset='1' stopColor='#101936' />
      </linearGradient>
      <linearGradient id={id + 'glass'} x2='1' y2='.2'>
        <stop stopColor='#8ea9e5' />
        <stop offset='.55' stopColor='#ffffff' />
        <stop offset='1' stopColor='#8bd9ff' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={'url(#' + id + 'night)'} stroke='#a9bef5' />
    <path d='M6 27V13Q6 7 16 3Q26 7 26 13V27Z' stroke='#bacdf8' strokeOpacity='.6' />
    <path d='M4 17H16' stroke='#ffc75e' strokeWidth='2.4' />
    <path d='M16 17V5' stroke='#83e5ff' strokeWidth='2.4' />
    <path d='M8 24 23 9l2 2L10 26H7Z' fill={'url(#' + id + 'glass)'} />
    <path d='m16 12 1.3 3.7L21 17l-3.7 1.3L16 22l-1.3-3.7L11 17l3.7-1.3Z' fill='#fff7cf' />
    <circle cx='4' cy='17' r='2' fill='#ffe598' />
  </>
));

export const StatueParkIcon = createGameIcon('StatueParkIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'garden'} x2='.4' y2='1'>
        <stop stopColor='#528775' />
        <stop offset='1' stopColor='#153e36' />
      </linearGradient>
      <linearGradient id={id + 'marble'}>
        <stop stopColor='#fcf6d7' />
        <stop offset='.5' stopColor='#fffef2' />
        <stop offset='1' stopColor='#bcad91' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={'url(#' + id + 'garden)'} />
    <path d='M3 23q0-9 4-12 3 4 2 12m14 0q-1-8 2-12 4 3 4 12' fill='#99b66e' />
    <path d='M6 9 16 4l10 5v3H6zM11 13h10l1 10H10zm-3 11h16v3H8z' fill={'url(#' + id + 'marble)'} stroke='#e8cd92' strokeLinejoin='round' />
    <path d='M13 14v8m3-8v8m3-8v8' stroke='#978673' strokeWidth='1.4' />
    <circle cx='16' cy='9' r='2' fill='#27333b' />
    <circle cx='26' cy='23' r='2.4' fill='white' stroke='#293d38' strokeWidth='1.4' />
  </>
));

export const SnakegridIcon = createGameIcon('SnakegridIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'serpent'} x2='.8' y2='1'>
        <stop stopColor='#b9ef9a' />
        <stop offset='.45' stopColor='#3ba77b' />
        <stop offset='1' stopColor='#0c4f43' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill='#0b3029' stroke='#8dd5a3' />
    <path d='M5 7h22M5 14h22M5 21h22M5 28h22M7 5v22M14 5v22M21 5v22M28 5v22' stroke='#8ac49c' strokeOpacity='.24' />
    <path d='M7 7C20 5 25 9 19 14S8 18 12 23s10 4 13-1' fill='none' stroke={`url(#${id}serpent)`} strokeWidth='5' strokeLinecap='round' />
    <circle cx='7' cy='7' r='3.5' fill='#f2d878' stroke='#fff3a8' />
    <path d='m24 22 4 3-4 3' fill='#d0f0a3' />
  </>
));

export const CorralIcon = createGameIcon('CorralIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='0' y2='1'>
        <stop stopColor='#61bfc3' />
        <stop offset='1' stopColor='#fff3b0' />
      </linearGradient>
      <linearGradient id={id + 'cedar'} x2='.3' y2='1'>
        <stop stopColor='#fff0ae' />
        <stop offset='1' stopColor='#db833a' />
      </linearGradient>
      <clipPath id={id + 'field'}>
        <rect x='1' y='1' width='30' height='30' rx='8' />
      </clipPath>
    </defs>
    <g clipPath={`url(#${id}field)`}>
      <path d='M1 1H31V21H1Z' fill={`url(#${id}sky)`} />
      <circle cx='22' cy='8' r='4' fill='#fff3ae' />
      <path d='M0 10Q11 8 32 21V32H0Z' fill='#76b75b' />
      <path d='M0 23Q20 9 32 13V32H0Z' fill='#307654' />
      <g stroke='#713d1b' strokeWidth='1.1' strokeLinejoin='round' fill={`url(#${id}cedar)`}>
        <path d='M2 14L30 11V14L2 17ZM2 21L30 18V21L2 24Z' />
        {[6, 16, 26].map((x, i) => (
          <g key={x} transform={`translate(${x} ${i === 1 ? 1 : 0})`}>
            <path d='M-2.3 26V11L0 8.5L2.3 11V26Z' />
            <path d='M0 14h.1M0 21h.1' strokeLinecap='round' />
          </g>
        ))}
      </g>
      <path d='M2 29L1 23L5 27L8 24L9 28L12 26L13 30H21L25 25L24 29L30 24L31 32H1Z' fill='#a5d35f' />
    </g>
    <rect x='1' y='1' width='30' height='30' rx='8' stroke='#cae18d' />
  </>
));

export const MagnetsIcon = createGameIcon('MagnetsIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'north'} x2='1' y2='.5'>
        <stop stopColor='#ffb490' />
        <stop offset='.42' stopColor='#ff5257' />
        <stop offset='1' stopColor='#be163c' />
      </linearGradient>
      <linearGradient id={id + 'south'} x2='1' y2='.5'>
        <stop stopColor='#2356bb' />
        <stop offset='.55' stopColor='#288bff' />
        <stop offset='1' stopColor='#9be7ff' />
      </linearGradient>
    </defs>
    <g transform='rotate(26 16 16)' strokeLinejoin='round'>
      <path
        d='M4 5h7v13a5 5 0 0 0 10 0V5h7v13a12 12 0 0 1-24 0Z'
        stroke='#142644'
        strokeWidth='2'
      />
      <path
        d='M4 5h7v13a5 5 0 0 0 5 5v7A12 12 0 0 1 4 18Z'
        fill={`url(#${id}north)`}
      />
      <path
        d='M28 5h-7v13a5 5 0 0 1-5 5v7a12 12 0 0 0 12-12Z'
        fill={`url(#${id}south)`}
      />
      <path d='M4 4h7v5H4zm17 0h7v5h-7z' fill='#ebf6ff' stroke='#a0badd' />
      <path
        d='M5.8 14h3.4M7.5 12.3v3.4M22.8 14h3.4'
        stroke='white'
        strokeLinecap='round'
        strokeWidth='1.45'
      />
      <path
        d='M6 18a10 10 0 0 0 8 9.8M26 18a10 10 0 0 1-6 9.2'
        stroke='white'
        strokeLinecap='round'
        opacity='.46'
      />
      <path d='m17 1-4 7h3l-1 5 4.5-7H16Z' fill='#ffd269' />
    </g>
  </>
));

// 蓄水池谜题：玻璃隔板两侧的水面各自齐平。
export const AquariumIcon = createGameIcon('AquariumIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}glass`} x2='0.5' y2='1'>
        <stop stopColor='#183e67' />
        <stop offset='1' stopColor='#041937' />
      </linearGradient>
      <linearGradient id={`${id}sea`} x2='0' y2='1'>
        <stop stopColor='#63fff6' />
        <stop offset='.42' stopColor='#14bdef' />
        <stop offset='1' stopColor='#2564ea' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}glass)`} />
    <path
      d='M4 12q3-2 6 0t6 0v5h5v11H8a4 4 0 0 1-4-4Z'
      fill={`url(#${id}sea)`}
    />
    <path d='M22 21q3-1.8 6 0v3a4 4 0 0 1-4 4h-2Z' fill={`url(#${id}sea)`} />
    <g
      stroke='#baf9ff'
      strokeWidth='1.4'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <rect x='4' y='4' width='24' height='24' rx='4' />
      <path d='M16 4v13h6v11M4 12q3-2 6 0t6 0M22 21q3-1.8 6 0' />
    </g>
    <path
      d='M22 6.2c-1.2 2-3.2 3.8-3.2 5.8a3.2 3.2 0 1 0 6.4 0c0-2-2-3.8-3.2-5.8Z'
      fill='#59e8ff'
    />
    <path d='M20.4 12q0 1 .9 1.5M7 8v1' stroke='white' strokeLinecap='round' />
    <g fill='#e5fdff'>
      <circle cx='9' cy='18' r='1.5' />
      <circle cx='13' cy='23' r='1' />
      <circle cx='12' cy='15' r='.65' />
    </g>
  </>
));

// 帐篷与树：松林里的暖灯帐篷。
export const TentsIcon = createGameIcon('TentsIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}forest`} x2='.8' y2='1'>
        <stop stopColor='#5b9a67' />
        <stop offset='1' stopColor='#12382c' />
      </linearGradient>
      <linearGradient id={`${id}tent`} x2='1' y2='1'>
        <stop stopColor='#ffd98f' />
        <stop offset='1' stopColor='#e78a58' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}forest)`} />
    <path d='M4 27 10 10l6 17M10 10l6 17 6-13 6 13' fill='none' stroke='#b7efad' strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' />
    <path d='m7 27 8-11 9 11Z' fill={`url(#${id}tent)`} stroke='#fff0bd' strokeLinejoin='round' strokeWidth='1.3' />
    <path d='m15 27 2-6 2 6' fill='#70452e' />
    <circle cx='23.5' cy='9' r='2' fill='#ffedaa' />
  </>
));

// 摩天楼数独：霓虹天际线与四向视野线索。
export const SkyscrapersIcon = createGameIcon('SkyscrapersIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sky`} x2='0' y2='1'>
        <stop stopColor='#5de8ff' />
        <stop offset='1' stopColor='#1675ad' />
      </linearGradient>
      <linearGradient id={`${id}city`} x2='0' y2='1'>
        <stop stopColor='#153f5b' />
        <stop offset='1' stopColor='#071827' />
      </linearGradient>
    </defs>
    <rect
      x='1'
      y='1'
      width='30'
      height='30'
      rx='8'
      fill={`url(#${id}city)`}
      stroke='#4be0f5'
      strokeWidth='1'
    />
    <path
      d='M4 27h24'
      stroke='#71efff'
      strokeWidth='1.2'
      strokeLinecap='round'
    />
    <path
      d='M5 27V17h5v10M11 27V9h6v18M18 27V13h5v14M24 27V5h4v22'
      fill='none'
      stroke={`url(#${id}sky)`}
      strokeWidth='1.5'
    />
    <g fill='#b8f8ff'>
      <path d='M7 19h1v1H7zM7 22h1v1H7zM13 12h1v1h-1zM15 16h1v1h-1zM20 16h1v1h-1zM26 8h1v1h-1zM26 12h1v1h-1zM26 16h1v1h-1z' />
    </g>
    <path
      d='m3.5 6 2-2 2 2m-2-2v6M28.5 26l-2 2-2-2m2 2v-6'
      stroke='#ffd77f'
      strokeWidth='1.1'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

// 17. 倒水排序：分层彩液双试管
export const WatersortIcon = createGameIcon('WatersortIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='6'
        y1='6'
        x2='15'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#22D3EE' />
        <stop offset='1' stopColor='#2563EB' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='18'
        y1='6'
        x2='27'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F472B6' />
        <stop offset='1' stopColor='#9333EA' />
      </linearGradient>
    </defs>
    <rect
      x='6.5'
      y='5'
      width='7.5'
      height='22'
      rx='3.75'
      fill='#FFF'
      fillOpacity='.18'
      stroke='#E0F2FE'
      strokeWidth='1.5'
    />
    <path d='M7.5 16h5.5v6.5a2.75 2.75 0 0 1-5.5 0V16Z' fill={`url(#${id}a)`} />
    <rect x='7.5' y='12' width='5.5' height='4' fill='#FDE047' />
    <rect
      x='18'
      y='5'
      width='7.5'
      height='22'
      rx='3.75'
      fill='#FFF'
      fillOpacity='.18'
      stroke='#FCE7F3'
      strokeWidth='1.5'
    />
    <path d='M19 14h5.5v8.5a2.75 2.75 0 0 1-5.5 0V14Z' fill={`url(#${id}b)`} />
    <rect x='19' y='10' width='5.5' height='4' fill='#34D399' />
  </>
));

// 18. 一笔画：霓虹连笔轨迹穿行节点
export const OneStrokeIcon = createGameIcon('OneStrokeIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='5'
        y1='6'
        x2='27'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='.5' stopColor='#A78BFA' />
        <stop offset='1' stopColor='#F472B6' />
      </linearGradient>
    </defs>
    <path
      d='M7 24V10l9-4 9 4v14l-9-8-9 8Z'
      stroke={`url(#${id}a)`}
      strokeWidth='2.6'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <circle cx='7' cy='10' r='2.3' fill='#67E8F9' />
    <circle cx='16' cy='6' r='2.3' fill='#C4B5FD' />
    <circle cx='25' cy='10' r='2.3' fill='#F472B6' />
    <circle cx='7' cy='24' r='2.3' fill='#38BDF8' />
    <circle cx='25' cy='24' r='2.3' fill='#EC4899' />
  </>
));

// 19. 宝石消除：璀璨三色切面晶石
export const Match3Icon = createGameIcon('Match3Icon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='10'
        y1='4'
        x2='22'
        y2='18'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F472B6' />
        <stop offset='1' stopColor='#BE185D' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='4'
        y1='16'
        x2='15'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#38BDF8' />
        <stop offset='1' stopColor='#2563EB' />
      </linearGradient>
      <linearGradient
        id={`${id}c`}
        x1='17'
        y1='16'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE047' />
        <stop offset='1' stopColor='#D97706' />
      </linearGradient>
    </defs>
    <polygon
      points='16,4 22.5,10.5 16,17 9.5,10.5'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.55'
    />
    <polygon
      points='9.5,15.5 15,21.5 9.5,27.5 4,21.5'
      fill={`url(#${id}b)`}
      stroke='#FFF'
      strokeOpacity='.5'
    />
    <polygon
      points='22.5,15.5 28,21.5 22.5,27.5 17,21.5'
      fill={`url(#${id}c)`}
      stroke='#FFF'
      strokeOpacity='.5'
    />
    <path
      d='M16 7l1.3 3.5L16 14l-1.3-3.5L16 7Z'
      fill='#FFF'
      fillOpacity='.45'
    />
  </>
));

// 20. 色块漫染：左上角向外扩散的多彩波纹格
export const FloodIcon = createGameIcon('FloodIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FBBF24' />
        <stop offset='.5' stopColor='#F43F5E' />
        <stop offset='1' stopColor='#3B82F6' />
      </linearGradient>
    </defs>
    <rect x='4' y='4' width='24' height='24' rx='5' fill={`url(#${id}a)`} />
    <path d='M4 16a12 12 0 0 0 12-12H9a5 5 0 0 0-5 5v7Z' fill='#FEF08A' />
    <path
      d='M4 23a19 19 0 0 0 19-19h-4.5A14.5 14.5 0 0 1 4 18.5V23Z'
      fill='#FB7185'
      fillOpacity='.85'
    />
    <path
      d='M13 28a15 15 0 0 0 15-15v10a5 5 0 0 1-5 5H13Z'
      fill='#38BDF8'
      fillOpacity='.85'
    />
  </>
));

// 21. 接水管：弯管与三通水流发光管道
export const PipesIcon = createGameIcon('PipesIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='6'
        x2='28'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='1' stopColor='#0D9488' />
      </linearGradient>
    </defs>
    <path
      d='M6 10h8a4 4 0 0 1 4 4v4a4 4 0 0 0 4 4h4'
      stroke={`url(#${id}a)`}
      strokeWidth='5.5'
      strokeLinecap='round'
    />
    <path
      d='M18 14V7'
      stroke='#38BDF8'
      strokeWidth='5.5'
      strokeLinecap='round'
    />
    <rect x='4' y='6.5' width='3.2' height='7' rx='1.2' fill='#E0F2FE' />
    <rect x='24.8' y='18.5' width='3.2' height='7' rx='1.2' fill='#E0F2FE' />
    <rect x='14.5' y='4.5' width='7' height='3.2' rx='1.2' fill='#E0F2FE' />
    <circle cx='18' cy='14' r='2.2' fill='#FEF08A' />
  </>
));

export const BridgesIcon = createGameIcon('BridgesIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}lagoon`} x2='0' y2='1'>
        <stop stopColor='#5EEAD4' />
        <stop offset='1' stopColor='#036BA3' />
      </linearGradient>
    </defs>
    <path
      d='M2 14Q3 8 8 9T18 5Q28 3 30 12T24 26Q20 30 10 27T2 14Z'
      fill={`url(#${id}lagoon)`}
    />
    <path
      d='M5 14q3 2 6 0m9 4q3 2 6 0'
      stroke='#CFFAFE'
      strokeLinecap='round'
    />
    <g transform='rotate(-35 16 16)'>
      <path d='M6 13h20M6 19h20' stroke='#8B4826' strokeWidth='4.5' />
      <path
        d='M6 12.5h20M6 18.5h20'
        stroke='#FEC66D'
        strokeWidth='3'
        strokeDasharray='2.1 .5'
      />
      {[6, 26].map((x) => (
        <g key={x}>
          <circle cx={x} cy='16' r='5.5' fill='#FFF0BC' stroke='#C88B44' />
          <circle cx={x} cy='16' r='4.1' fill='#13A779' />
          <path
            d={`M${x - 1.5} 15q.1-1.8 1.9-1.4c2.7 1-1 3.3-1.9 4.6h3.3`}
            stroke='white'
            strokeLinecap='round'
            strokeWidth='1.3'
          />
        </g>
      ))}
    </g>
  </>
));

// 22. 问道：水墨群山、朱砂红日与云岚
export const WendaoIcon = createGameIcon('WendaoIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='6'
        y1='10'
        x2='26'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F5F0E5' />
        <stop offset='1' stopColor='#A8A29E' />
      </linearGradient>
      <radialGradient
        id={`${id}b`}
        cx='22'
        cy='9'
        r='5'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FCA5A5' />
        <stop offset='1' stopColor='#DC2626' />
      </radialGradient>
    </defs>
    <circle cx='22' cy='9.5' r='4.2' fill={`url(#${id}b)`} />
    <path d='M3 25l8.5-12 5 6.5 3.5-4.5 9 10H3Z' fill={`url(#${id}a)`} />
    <path d='M8 25l7-8.5 6.5 8.5H8Z' fill='#292524' fillOpacity='.65' />
    <path
      d='M6 26.5h20'
      stroke='#FDE68A'
      strokeOpacity='.65'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
  </>
));

// 23. 五子棋：黑白玉子五连星位
export const GomokuIcon = createGameIcon('GomokuIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE68A' />
        <stop offset='1' stopColor='#D97706' />
      </linearGradient>
    </defs>
    <rect x='4' y='4' width='24' height='24' rx='4.5' fill={`url(#${id}a)`} />
    <path
      d='M10 4v24M16 4v24M22 4v24M4 10h24M4 16h24M4 22h24'
      stroke='#78350F'
      strokeOpacity='.4'
      strokeWidth='1'
    />
    <circle cx='10' cy='10' r='3.1' fill='#1E293B' />
    <circle cx='16' cy='16' r='3.1' fill='#1E293B' />
    <circle cx='22' cy='22' r='3.1' fill='#1E293B' />
    <circle
      cx='22'
      cy='10'
      r='3.1'
      fill='#FFFBEB'
      stroke='#CBD5E1'
      strokeWidth='.8'
    />
    <circle
      cx='10'
      cy='22'
      r='3.1'
      fill='#FFFBEB'
      stroke='#CBD5E1'
      strokeWidth='.8'
    />
  </>
));

// 24. 四子棋：蓝框竖排红黄连珠
export const Connect4Icon = createGameIcon('Connect4Icon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='5'
        x2='28'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#3B82F6' />
        <stop offset='1' stopColor='#1D4ED8' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='6'
      width='24'
      height='20'
      rx='4'
      fill={`url(#${id}a)`}
      stroke='#93C5FD'
      strokeOpacity='.5'
    />
    <circle cx='9.5' cy='11.5' r='2.4' fill='#FEF08A' />
    <circle cx='16' cy='11.5' r='2.4' fill='#1E3A8A' />
    <circle cx='22.5' cy='11.5' r='2.4' fill='#FB7185' />
    <circle cx='9.5' cy='19.5' r='2.4' fill='#FB7185' />
    <circle cx='16' cy='19.5' r='2.4' fill='#FEF08A' />
    <circle cx='22.5' cy='19.5' r='2.4' fill='#FB7185' />
  </>
));

// 25. 黑白棋：翻转黑白双色棋子
export const ReversiIcon = createGameIcon('ReversiIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#34D399' />
        <stop offset='1' stopColor='#047857' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='4'
      width='24'
      height='24'
      rx='5'
      fill={`url(#${id}a)`}
      stroke='#A7F3D0'
      strokeOpacity='.4'
    />
    <circle
      cx='11.5'
      cy='11.5'
      r='4.2'
      fill='#0F172A'
      stroke='#64748B'
      strokeWidth='.8'
    />
    <circle
      cx='20.5'
      cy='20.5'
      r='4.2'
      fill='#0F172A'
      stroke='#64748B'
      strokeWidth='.8'
    />
    <circle cx='20.5' cy='11.5' r='4.2' fill='#F8FAFC' />
    <circle cx='11.5' cy='20.5' r='4.2' fill='#F8FAFC' />
  </>
));

// 26. 中国象棋：朱红镶边木质棋子
export const XiangqiIcon = createGameIcon('XiangqiIcon', (id) => (
  <>
    <defs>
      <radialGradient
        id={`${id}a`}
        cx='13'
        cy='12'
        r='13'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF3C7' />
        <stop offset='1' stopColor='#D97706' />
      </radialGradient>
    </defs>
    <circle
      cx='16'
      cy='16'
      r='12'
      fill={`url(#${id}a)`}
      stroke='#92400E'
      strokeWidth='1.4'
    />
    <circle cx='16' cy='16' r='9.4' stroke='#DC2626' strokeWidth='1.3' />
    <text
      x='16'
      y='20.8'
      textAnchor='middle'
      fill='#B91C1C'
      fontSize='13.5'
      fontWeight='800'
      fontFamily='"Noto Serif SC", "Songti SC", serif'
    >
      帥
    </text>
  </>
));

// 27. 石头剪刀布：三态循环猜拳徽记
export const RpsIcon = createGameIcon('RpsIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDA4AF' />
        <stop offset='1' stopColor='#E11D48' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='9.2' r='5' fill={`url(#${id}a)`} />
    <circle cx='9.5' cy='21.5' r='5' fill='#FBBF24' />
    <circle cx='22.5' cy='21.5' r='5' fill='#38BDF8' />
    <circle cx='16' cy='9.2' r='2' fill='#FFF' />
    <path
      d='M7.8 20l3.4 3M11.2 20l-3.4 3'
      stroke='#78350F'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
    <rect x='20.5' y='19.5' width='4' height='4' rx='1' fill='#FFF' />
  </>
));

// 28. 斗地主：三张扇形扑克与地主金冠
export const LandlordIcon = createGameIcon('LandlordIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='9'
        y1='4'
        x2='23'
        y2='13'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='1' stopColor='#F59E0B' />
      </linearGradient>
    </defs>
    <rect
      x='5'
      y='12'
      width='10'
      height='14.5'
      rx='2'
      transform='rotate(-14 10 19)'
      fill='#F8FAFC'
      stroke='#CBD5E1'
    />
    <rect
      x='17'
      y='12'
      width='10'
      height='14.5'
      rx='2'
      transform='rotate(14 22 19)'
      fill='#F8FAFC'
      stroke='#CBD5E1'
    />
    <rect
      x='11'
      y='11.5'
      width='10'
      height='15.5'
      rx='2.2'
      fill='#FFF'
      stroke='#E2E8F0'
    />
    <path d='M16 15.5l2.5 3.5-2.5 3.5-2.5-3.5 2.5-3.5Z' fill='#E11D48' />
    <path
      d='M9.5 11.5l2-5.5 4.5 3.2 4.5-3.2 2 5.5h-13Z'
      fill={`url(#${id}a)`}
      stroke='#B45309'
      strokeWidth='.9'
      strokeLinejoin='round'
    />
  </>
));

// 29. 点格棋：连点成方格领地
export const DotsIcon = createGameIcon('DotsIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='7'
        y1='7'
        x2='17'
        y2='17'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#60A5FA' />
        <stop offset='1' stopColor='#2563EB' />
      </linearGradient>
    </defs>
    <rect
      x='7'
      y='7'
      width='9'
      height='9'
      rx='1.5'
      fill={`url(#${id}a)`}
      fillOpacity='.45'
    />
    <rect
      x='16'
      y='16'
      width='9'
      height='9'
      rx='1.5'
      fill='#FB7185'
      fillOpacity='.45'
    />
    <path
      d='M7 7h9v9H7V7Zm9 9h9v9h-9v-9Z'
      stroke='#E0F2FE'
      strokeWidth='1.8'
      strokeLinejoin='round'
    />
    {[7, 16, 25].map((x) =>
      [7, 16, 25].map((y) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r='2.1' fill='#FFF' />
      )),
    )}
  </>
));

// 30. 播棋：木槽孔位与彩石棋子
export const MancalaIcon = createGameIcon('MancalaIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='3'
        y1='8'
        x2='29'
        y2='24'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F59E0B' />
        <stop offset='1' stopColor='#92400E' />
      </linearGradient>
    </defs>
    <rect
      x='3'
      y='8.5'
      width='26'
      height='15'
      rx='7.5'
      fill={`url(#${id}a)`}
      stroke='#FDE68A'
      strokeOpacity='.45'
    />
    <rect
      x='5.5'
      y='11.2'
      width='3.6'
      height='9.6'
      rx='1.8'
      fill='#451A03'
      fillOpacity='.6'
    />
    <rect
      x='22.9'
      y='11.2'
      width='3.6'
      height='9.6'
      rx='1.8'
      fill='#451A03'
      fillOpacity='.6'
    />
    <circle cx='13' cy='13.2' r='2' fill='#34D399' />
    <circle cx='19' cy='13.2' r='2' fill='#60A5FA' />
    <circle cx='13' cy='18.8' r='2' fill='#F472B6' />
    <circle cx='19' cy='18.8' r='2' fill='#FDE047' />
  </>
));

// 31. 老虎机：三轮 777 转轴与拉杆
export const SlotsIcon = createGameIcon('SlotsIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='6'
        x2='26'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#818CF8' />
        <stop offset='1' stopColor='#7C3AED' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='7'
      width='21'
      height='18'
      rx='4'
      fill={`url(#${id}a)`}
      stroke='#E0E7FF'
      strokeOpacity='.45'
    />
    <rect x='6.3' y='10.2' width='4.8' height='11.6' rx='1.4' fill='#FFFBEB' />
    <rect x='12.1' y='10.2' width='4.8' height='11.6' rx='1.4' fill='#FFFBEB' />
    <rect x='17.9' y='10.2' width='4.8' height='11.6' rx='1.4' fill='#FFFBEB' />
    <path
      d='M7.4 13.5h2.6l-1.5 5M13.2 13.5h2.6l-1.5 5M19 13.5h2.6l-1.5 5'
      stroke='#E11D48'
      strokeWidth='1.5'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <path
      d='M25 14h2.5v-3.5'
      stroke='#CBD5E1'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <circle cx='27.5' cy='9.2' r='2.1' fill='#F43F5E' />
  </>
));

// 32. 大转盘：彩色分区幸运转盘与顶针
export const WheelIcon = createGameIcon('WheelIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='6'
        y1='6'
        x2='26'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#38BDF8' />
        <stop offset='1' stopColor='#6366F1' />
      </linearGradient>
    </defs>
    <circle
      cx='16'
      cy='17'
      r='11'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.5'
      strokeWidth='1.4'
    />
    <path d='M16 17V6a11 11 0 0 1 9.5 5.5L16 17Z' fill='#FBBF24' />
    <path d='M16 17l9.5 5.5A11 11 0 0 1 16 28V17Z' fill='#F43F5E' />
    <path d='M16 17l-9.5-5.5A11 11 0 0 1 16 6v11Z' fill='#34D399' />
    <circle cx='16' cy='17' r='3.1' fill='#FFFBEB' />
    <polygon
      points='16,2.5 19,7.5 13,7.5'
      fill='#FDE047'
      stroke='#B45309'
      strokeWidth='.8'
    />
  </>
));

// 33. Plinko：三角钉阵与下落彩球
export const PlinkoIcon = createGameIcon('PlinkoIcon', (id) => (
  <>
    <defs>
      <radialGradient
        id={`${id}a`}
        cx='16'
        cy='8'
        r='5'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE047' />
        <stop offset='1' stopColor='#F97316' />
      </radialGradient>
    </defs>
    <circle cx='16' cy='7' r='3' fill={`url(#${id}a)`} />
    <circle cx='16' cy='13.5' r='1.6' fill='#E0E7FF' />
    <circle cx='11.5' cy='18.5' r='1.6' fill='#C4B5FD' />
    <circle cx='20.5' cy='18.5' r='1.6' fill='#C4B5FD' />
    <circle cx='7.5' cy='23.5' r='1.6' fill='#F9A8D4' />
    <circle cx='16' cy='23.5' r='1.6' fill='#F9A8D4' />
    <circle cx='24.5' cy='23.5' r='1.6' fill='#F9A8D4' />
    <rect x='5' y='26.5' width='6' height='2.6' rx='1.2' fill='#34D399' />
    <rect x='13' y='26.5' width='6' height='2.6' rx='1.2' fill='#FBBF24' />
    <rect x='21' y='26.5' width='6' height='2.6' rx='1.2' fill='#F43F5E' />
  </>
));

// 34. 骰子：双颗微倾立体骰子
export const DiceIcon = createGameIcon('DiceIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='6'
        x2='18'
        y2='20'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FFFFFF' />
        <stop offset='1' stopColor='#CBD5E1' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='15'
        y1='12'
        x2='28'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F9A8D4' />
        <stop offset='1' stopColor='#DB2777' />
      </linearGradient>
    </defs>
    <rect
      x='4.5'
      y='5.5'
      width='13.5'
      height='13.5'
      rx='3.2'
      fill={`url(#${id}a)`}
    />
    <circle cx='8.4' cy='9.4' r='1.35' fill='#1E293B' />
    <circle cx='14.1' cy='15.1' r='1.35' fill='#1E293B' />
    <circle cx='11.25' cy='12.25' r='1.35' fill='#E11D48' />
    <rect
      x='14'
      y='13'
      width='13.5'
      height='13.5'
      rx='3.2'
      fill={`url(#${id}b)`}
      stroke='#FFF'
      strokeOpacity='.45'
    />
    <circle cx='18.2' cy='17.2' r='1.35' fill='#FFF' />
    <circle cx='23.3' cy='17.2' r='1.35' fill='#FFF' />
    <circle cx='18.2' cy='22.3' r='1.35' fill='#FFF' />
    <circle cx='23.3' cy='22.3' r='1.35' fill='#FFF' />
  </>
));

// 35. 轮盘：红黑绿欧式轮盘与银色滚珠
export const RouletteIcon = createGameIcon('RouletteIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='4'
        x2='28'
        y2='28'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#F59E0B' />
        <stop offset='1' stopColor='#92400E' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='12' fill={`url(#${id}a)`} />
    <circle cx='16' cy='16' r='9.5' fill='#0F172A' />
    <path d='M16 6.5A9.5 9.5 0 0 1 25.5 16H16V6.5Z' fill='#DC2626' />
    <path d='M16 25.5A9.5 9.5 0 0 1 6.5 16H16v9.5Z' fill='#DC2626' />
    <path d='M14 6.7l2 9.3 2-9.3a9.5 9.5 0 0 0-4 0Z' fill='#10B981' />
    <circle cx='16' cy='16' r='3.6' fill='#FDE68A' />
    <circle cx='21.8' cy='11.2' r='1.7' fill='#FFF' />
  </>
));

// 36. 21 点：黑桃 A 与红心扑克叠放
export const BlackjackIcon = createGameIcon('BlackjackIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='13'
        y1='6'
        x2='27'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='1' stopColor='#F59E0B' />
      </linearGradient>
    </defs>
    <rect
      x='5'
      y='6'
      width='13.5'
      height='19.5'
      rx='2.6'
      transform='rotate(-7 11.7 15.7)'
      fill='#F8FAFC'
      stroke='#CBD5E1'
    />
    <path
      d='M11.6 11.2c-2.2 2.4-3.6 4-3.6 5.5a2 2 0 0 0 3.2 1.6l-.6 2.1h2l-.6-2.1a2 2 0 0 0 3.2-1.6c0-1.5-1.4-3.1-3.6-5.5Z'
      fill='#0F172A'
    />
    <rect
      x='13.5'
      y='7.5'
      width='13.5'
      height='19.5'
      rx='2.6'
      transform='rotate(8 20.2 17.2)'
      fill='#FFF'
      stroke={`url(#${id}a)`}
      strokeWidth='1.3'
    />
    <text
      x='20.2'
      y='20.5'
      textAnchor='middle'
      fill='#DC2626'
      fontSize='9.5'
      fontWeight='800'
      fontFamily='system-ui, sans-serif'
    >
      21
    </text>
  </>
));

// 37. 挖宝：璀璨青钻与隐藏地雷格
export const MinesIcon = createGameIcon('MinesIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='6'
        y1='6'
        x2='26'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='.5' stopColor='#38BDF8' />
        <stop offset='1' stopColor='#7C3AED' />
      </linearGradient>
    </defs>
    <polygon
      points='10,6 22,6 27.5,13 16,27 4.5,13'
      fill={`url(#${id}a)`}
      stroke='#E0F2FE'
      strokeOpacity='.6'
      strokeWidth='1.2'
    />
    <path
      d='M4.5 13h23M10 6l2.5 7L16 27l3.5-14L22 6'
      stroke='#FFF'
      strokeOpacity='.55'
      strokeWidth='1.1'
    />
  </>
));

// 38. 高低牌：红绿上下箭头夹持扑克牌
export const HiloIcon = createGameIcon('HiloIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='9'
        y1='5'
        x2='23'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FFFFFF' />
        <stop offset='1' stopColor='#E2E8F0' />
      </linearGradient>
    </defs>
    <rect
      x='9.5'
      y='5.5'
      width='13'
      height='21'
      rx='2.6'
      fill={`url(#${id}a)`}
    />
    <path d='M16 11.5l3 4h-6l3-4Z' fill='#10B981' />
    <path d='M16 20.5l3-4h-6l3 4Z' fill='#F43F5E' />
    <path
      d='M5 13.5l2.5-3 2.5 3M22 18.5l2.5 3 2.5-3'
      stroke='#FDE047'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

// 39. 火箭：冲天烈焰火箭与倍增曲线
export const CrashIcon = createGameIcon('CrashIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='12'
        y1='5'
        x2='26'
        y2='19'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FFF1F2' />
        <stop offset='1' stopColor='#FB7185' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='4'
        y1='26'
        x2='16'
        y2='16'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE047' />
        <stop offset='1' stopColor='#F97316' />
      </linearGradient>
    </defs>
    <path
      d='M5 26c5-1 9-4 13-9'
      stroke='#FDE047'
      strokeWidth='2.2'
      strokeLinecap='round'
      strokeDasharray='2 3'
    />
    <path
      d='M25.5 6.5c-4.5.3-9 2.4-12 6.2l5.8 5.8c3.8-3 5.9-7.5 6.2-12Z'
      fill={`url(#${id}a)`}
    />
    <circle cx='19.5' cy='12.5' r='2.1' fill='#38BDF8' />
    <path
      d='M12.5 14.5l-3.8 1.2 2.6 2.6M17.5 19.5l-1.2 3.8-2.6-2.6'
      fill='#F43F5E'
    />
    <path d='M12 20l-4.5 4.5 1.5-6 3 1.5Z' fill={`url(#${id}b)`} />
  </>
));

// 40. 刮刮乐：金箔揭开露出三星大奖票
export const ScratchIcon = createGameIcon('ScratchIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='7'
        x2='28'
        y2='25'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE047' />
        <stop offset='1' stopColor='#EA580C' />
      </linearGradient>
    </defs>
    <rect
      x='3.5'
      y='7.5'
      width='25'
      height='17'
      rx='3.5'
      fill={`url(#${id}a)`}
      stroke='#FFFBEB'
      strokeOpacity='.5'
    />
    <path
      d='M8 19l5.5-7 3.5 4.5 5-6'
      stroke='#FFFBEB'
      strokeWidth='2.4'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <circle cx='23.5' cy='19' r='2.1' fill='#FFFBEB' />
  </>
));

// 41. 百家乐：翠绿赌桌与金冠双牌
export const BaccaratIcon = createGameIcon('BaccaratIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='6'
        x2='28'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#34D399' />
        <stop offset='1' stopColor='#065F46' />
      </linearGradient>
    </defs>
    <rect
      x='4'
      y='7'
      width='24'
      height='18'
      rx='4.5'
      fill={`url(#${id}a)`}
      stroke='#FDE68A'
      strokeOpacity='.6'
      strokeWidth='1.3'
    />
    <rect x='8' y='10.5' width='7.2' height='11' rx='1.5' fill='#FFF' />
    <rect x='16.8' y='10.5' width='7.2' height='11' rx='1.5' fill='#FFF' />
    <polygon points='11.6,13.3 13.5,16 11.6,18.7 9.7,16' fill='#E11D48' />
    <circle cx='20.4' cy='16' r='2.1' fill='#1E3A8A' />
  </>
));

// 42. 基诺：彩球阵列与中奖高光号
export const KenoIcon = createGameIcon('KenoIcon', (id) => (
  <>
    <defs>
      <radialGradient
        id={`${id}a`}
        cx='10'
        cy='10'
        r='7'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='1' stopColor='#F59E0B' />
      </radialGradient>
      <radialGradient
        id={`${id}b`}
        cx='21'
        cy='11'
        r='7'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#C084FC' />
        <stop offset='1' stopColor='#7C3AED' />
      </radialGradient>
      <radialGradient
        id={`${id}c`}
        cx='15'
        cy='21'
        r='7'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#67E8F9' />
        <stop offset='1' stopColor='#0284C7' />
      </radialGradient>
    </defs>
    <circle cx='11' cy='11.5' r='5.8' fill={`url(#${id}a)`} />
    <circle cx='21.5' cy='12.5' r='5.2' fill={`url(#${id}b)`} />
    <circle cx='15.5' cy='21.2' r='5.6' fill={`url(#${id}c)`} />
    <circle cx='9.3' cy='9.6' r='1.4' fill='#FFF' fillOpacity='.65' />
    <circle cx='20' cy='10.8' r='1.2' fill='#FFF' fillOpacity='.65' />
    <circle cx='14' cy='19.5' r='1.3' fill='#FFF' fillOpacity='.65' />
  </>
));

// 43. 赛马：疾驰骏马剪影与格子终点旗
export const HorseraceIcon = createGameIcon('HorseraceIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='4'
        y1='7'
        x2='24'
        y2='24'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE68A' />
        <stop offset='1' stopColor='#D97706' />
      </linearGradient>
    </defs>
    <path
      d='M7 23l3-6 5-1.5 3-5.5 4.5 1.2-2.2 4.8 3.2 2.5-2.5 4.5h-2.6l1.4-3.4-2.8-1.4-4 1.6-2.5 3.2H7Z'
      fill={`url(#${id}a)`}
    />
    <path
      d='M25 6v19'
      stroke='#E2E8F0'
      strokeWidth='1.8'
      strokeLinecap='round'
    />
    <path d='M25 6.5h4v4.5h-4V6.5Z' fill='#34D399' />
    <path
      d='M5 25.5h22'
      stroke='#86EFAC'
      strokeOpacity='.7'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
  </>
));

// 44. 夺宝奖池：盛满金币的黄金奖杯
export const JackpotIcon = createGameIcon('JackpotIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='8'
        y1='5'
        x2='24'
        y2='26'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FEF08A' />
        <stop offset='.55' stopColor='#F59E0B' />
        <stop offset='1' stopColor='#B45309' />
      </linearGradient>
    </defs>
    <path
      d='M10 6h12v7a6 6 0 0 1-12 0V6Z'
      fill={`url(#${id}a)`}
      stroke='#FFFBEB'
      strokeOpacity='.5'
    />
    <path
      d='M10 8H6.5a3.5 3.5 0 0 0 3.5 5M22 8h3.5a3.5 3.5 0 0 1-3.5 5'
      stroke='#FCD34D'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <rect x='14.2' y='18.5' width='3.6' height='5' fill='#F59E0B' />
    <rect x='10.5' y='23.5' width='11' height='3' rx='1.5' fill='#FDE047' />
    <path
      d='M16 9l.8 2 2 .2-1.5 1.3.4 2-1.7-1-1.7 1 .4-2-1.5-1.3 2-.2.8-2Z'
      fill='#FFFBEB'
    />
  </>
));

// 45. 恐龙快跑（为新游戏 dino 预置）：像素暴龙跃过沙漠仙人掌
export const DinoIcon = createGameIcon('DinoIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='5'
        y1='6'
        x2='20'
        y2='24'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#6EE7B7' />
        <stop offset='1' stopColor='#059669' />
      </linearGradient>
    </defs>
    <path
      d='M12 7h7v5h-3v2h2v3h-3v6h-2.5v-3.5h-2V23H8v-5.5L5 15v-2.5h2.5V15H10v-3h2V7Z'
      fill={`url(#${id}a)`}
    />
    <rect x='14.2' y='8.5' width='1.6' height='1.6' fill='#064E3B' />
    <path
      d='M23.5 23V14m0 4h2.5v-2.5m-2.5 3.5H21v-2'
      stroke='#FBBF24'
      strokeWidth='2.2'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
    <path
      d='M4 25.5h24'
      stroke='#CBD5E1'
      strokeOpacity='.7'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
  </>
));

// 46. 三国华容道（为新游戏 klotski 预置）：赤红曹操主块与木质滑块阵
export const KlotskiIcon = createGameIcon('KlotskiIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}a`}
        x1='10'
        y1='5'
        x2='22'
        y2='17'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FB7185' />
        <stop offset='1' stopColor='#B91C1C' />
      </linearGradient>
      <linearGradient
        id={`${id}b`}
        x1='4'
        y1='5'
        x2='28'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#FDE68A' />
        <stop offset='1' stopColor='#D97706' />
      </linearGradient>
    </defs>
    <rect
      x='10.5'
      y='4.5'
      width='11'
      height='11'
      rx='2.2'
      fill={`url(#${id}a)`}
      stroke='#FFF'
      strokeOpacity='.4'
    />
    <rect
      x='4.5'
      y='4.5'
      width='4.8'
      height='11'
      rx='1.8'
      fill={`url(#${id}b)`}
    />
    <rect
      x='22.7'
      y='4.5'
      width='4.8'
      height='11'
      rx='1.8'
      fill={`url(#${id}b)`}
    />
    <rect x='10.5' y='16.8' width='11' height='4.8' rx='1.8' fill='#38BDF8' />
    <rect
      x='4.5'
      y='16.8'
      width='4.8'
      height='10.7'
      rx='1.8'
      fill={`url(#${id}b)`}
    />
    <rect
      x='22.7'
      y='16.8'
      width='4.8'
      height='10.7'
      rx='1.8'
      fill={`url(#${id}b)`}
    />
    <rect x='10.5' y='22.8' width='4.8' height='4.7' rx='1.5' fill='#34D399' />
    <rect x='16.7' y='22.8' width='4.8' height='4.7' rx='1.5' fill='#34D399' />
  </>
));

// 仙果合成：切开的西瓜、嫩叶和两颗星芒
export const SuikaIcon = createGameIcon('SuikaIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}peel`} x2='0.25' y2='1'>
        <stop stopColor='#9bef5c' />
        <stop offset='1' stopColor='#00866a' />
      </linearGradient>
      <radialGradient id={`${id}pulp`} cx='.36' cy='.24' r='.76'>
        <stop stopColor='#ffad78' />
        <stop offset='.6' stopColor='#ff6271' />
        <stop offset='1' stopColor='#e42355' />
      </radialGradient>
    </defs>
    <g transform='rotate(-15 16 16)'>
      <path
        d='M2 12Q2 10 4 10H28Q30 10 30 12C30 33 2 33 2 12Z'
        fill={`url(#${id}peel)`}
        stroke='#065f55'
        strokeWidth='.8'
      />
      <path d='M3 11H29C29 28 3 28 3 11Z' fill='#edffc2' />
      <path d='M4 11H28C28 25.5 4 25.5 4 11Z' fill={`url(#${id}pulp)`} />
      <path
        d='M6 12H13'
        stroke='white'
        strokeWidth='1.2'
        strokeLinecap='round'
        opacity='.6'
      />
      <g fill='#522342'>
        <ellipse cx='10' cy='15' rx='1' ry='1.6' transform='rotate(32 10 15)' />
        <ellipse cx='16' cy='17.5' rx='1' ry='1.6' />
        <ellipse
          cx='22'
          cy='15'
          rx='1'
          ry='1.6'
          transform='rotate(-32 22 15)'
        />
      </g>
      <path
        d='M18 9Q18 3 26 4Q24 10 18 9M18 9Q12 10 12 5Q17 4 18 9'
        fill={`url(#${id}peel)`}
      />
    </g>
    <path
      d='M6 3L7 6L10 7L7 8L6 11L5 8L2 7L5 6ZM27 21L28 24L31 25L28 26L27 29L26 26L23 25L26 24Z'
      fill='#ffcd45'
      stroke='#fff9ca'
      strokeWidth='.7'
    />
  </>
));

// 47. 纸牌接龙：绿绒牌桌与金边扇形牌组
export const SolitaireIcon = createGameIcon('SolitaireIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}felt`} x2='0.6' y2='1'>
        <stop stopColor='#23ba87' />
        <stop offset='1' stopColor='#035343' />
      </linearGradient>
      <linearGradient id={`${id}rim`} x2='0.45' y2='1'>
        <stop stopColor='#fff6bc' />
        <stop offset='1' stopColor='#df9c32' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}felt)`} />
    <g stroke={`url(#${id}rim)`} strokeWidth='1.15'>
      <g transform='rotate(-20 15 24)'>
        <rect x='6' y='7' width='12.5' height='18' rx='2' fill='#193964' />
        <path d='m12 10-4 6 4 6 4-6z' />
      </g>
      <rect x='10' y='5' width='13' height='20' rx='2' fill='#fffdf2' />
    </g>
    <path d='m14 7-2.3 3.2 2.3 3.2 2.3-3.2Z' fill='#de2545' />
    <g transform='rotate(17 18 21)'>
      <rect
        x='14'
        y='8'
        width='13.5'
        height='19'
        rx='2'
        fill='white'
        stroke={`url(#${id}rim)`}
      />
      <path
        d='M20.8 12.7c-1.6 2.3-4.7 4.1-4.7 6.1 0 2.4 2.6 3.2 4.2 1.4l-1.3 2.7h3.6l-1.3-2.7c1.6 1.8 4.2 1 4.2-1.4 0-2-3.1-3.8-4.7-6.1Z'
        fill='#152a44'
      />
    </g>
    <path
      d='m6 3 .85 2.35L9 6.2l-2.15.8L6 9.3 5.2 7 3 6.2l2.2-.85Z'
      fill='#fff7bc'
    />
  </>
));

// Four ivory aces fanned over a gold-edged felt table.
export const AcesUpIcon = createGameIcon('AcesUpIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'felt'} x2='.7' y2='1'>
        <stop stopColor='#39be90' />
        <stop offset='1' stopColor='#034535' />
      </linearGradient>
      <linearGradient id={id + 'rim'} x2='.4' y2='1'>
        <stop stopColor='#fff5b6' />
        <stop offset='.56' stopColor='#efb548' />
        <stop offset='1' stopColor='#a96a22' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}rim)`} />
    <rect
      x='2.4'
      y='2.4'
      width='27.2'
      height='27.2'
      rx='6.8'
      fill={`url(#${id}felt)`}
    />
    {[-30, -10, 10, 30].map((angle, i) => (
      <g
        key={angle}
        transform={`rotate(${angle} 16 25)`}
        fill={i % 2 ? '#c82943' : '#132e3a'}
      >
        <rect
          x='10'
          y='7'
          width='12'
          height='18'
          rx='1.8'
          fill='#082f27'
          opacity='.55'
        />
        <rect
          x='10'
          y='6'
          width='12'
          height='18'
          rx='1.8'
          fill='#fffbed'
          stroke='#d7bd87'
          strokeWidth='.6'
        />
        <path
          fillRule='evenodd'
          d='M11 12.6 12.8 7.8H14L15.8 12.6H14.6L14.3 11.6H12.5L12.2 12.6ZM12.8 10.7H14L13.4 8.9Z'
        />
        <path
          d={
            [
              'M13.5 13.6 16 16.5Q17 19 14 18L15 19.5H12L13 18Q10 19 11 16.5Z',
              'M13.5 13.5 16 16.5 13.5 19.5 11 16.5Z',
              'M12.4 16a1.6 1.6 0 1 1 2.2 0A1.55 1.55 0 1 1 14 18l1 1.5h-3l1-1.5a1.55 1.55 0 1 1-.6-2Z',
              'M16 15C12 11 9.5 17 16 20.5C22.5 17 20 11 16 15Z',
            ][i]
          }
        />
      </g>
    ))}
    <path
      d='m24.7 2.5.9 2.9 2.9.9-2.9.9-.9 2.9-.9-2.9-2.9-.9 2.9-.9Z'
      fill='#fff5b2'
    />
  </>
));

export const GolfIcon = createGameIcon('GolfIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'turf'} x2='.25' y2='1'>
        <stop stopColor='#80e8cc' />
        <stop offset='.55' stopColor='#15996e' />
        <stop offset='1' stopColor='#07543e' />
      </linearGradient>
      <linearGradient id={id + 'green'} x2='0' y2='1'>
        <stop stopColor='#d7fa76' />
        <stop offset='1' stopColor='#6ed667' />
      </linearGradient>
    </defs>
    <rect x='1' y='2' width='30' height='28' rx='8' fill={`url(#${id}turf)`} />
    <path d='M2 17Q7 8 17 13T30 12V21H2Z' fill='#126846' />
    <ellipse cx='16' cy='21' rx='14' ry='6' fill={`url(#${id}green)`} />
    <ellipse cx='21' cy='20' rx='4' ry='1.6' fill='#094638' />
    <path
      d='M21 19.8V3'
      stroke='#fff8d7'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
    <path
      d='M21 3 31 6.6 21 10Z'
      fill='#f4483b'
      stroke='#ffce80'
      strokeWidth='.9'
      strokeLinejoin='round'
    />
    <g transform='rotate(-14 10 18)'>
      <rect
        x='4'
        y='9'
        width='12.7'
        height='18.5'
        rx='2.4'
        fill='#054333'
        opacity='.45'
      />
      <rect
        x='4'
        y='8'
        width='12.7'
        height='18'
        rx='2.4'
        fill='#fffdf0'
        stroke='#fff'
      />
      <path
        d='m6 14 1.65-4 1.65 4m-2.6-1.3h1.9'
        stroke='#cd2344'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <path d='M10.4 22C1 15.5 8 13 10.4 16c2.4-3 9.4-.5 0 6Z' fill='#df2346' />
    </g>
    <ellipse cx='26.1' cy='26' rx='3.6' ry='1.1' fill='#074938' />
    <circle cx='25.4' cy='23.6' r='2.8' fill='white' />
    <path
      d='M24 24.3h.1m1.5.6h.1m1-1.6h.1'
      stroke='#a6c6cf'
      strokeWidth='.95'
      strokeLinecap='round'
    />
  </>
));

export const TriPeaksIcon = createGameIcon('TriPeaksIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='.25' y2='1'>
        <stop stopColor='#313176' />
        <stop offset='.62' stopColor='#067e95' />
        <stop offset='1' stopColor='#092746' />
      </linearGradient>
      <linearGradient id={id + 'gilt'} x2='.35' y2='1'>
        <stop stopColor='#fffabc' />
        <stop offset='.65' stopColor='#ffcf54' />
        <stop offset='1' stopColor='#e78623' />
      </linearGradient>
    </defs>
    <rect
      x='1'
      y='1'
      width='30'
      height='30'
      rx='8'
      fill={'url(#' + id + 'sky)'}
    />
    <path d='m2 17 6-9 3 4 5-8 5 8 3-4 6 9v4H2Z' fill='#76e8df' />
    <path
      d='m5 12 3-4 2.8 4-3-1.4Zm7-2 4-6 4 6-4-2Zm9 2 3-4 3 4-3-1.4Z'
      fill='#e0ffff'
    />
    <g stroke='#12385c' strokeWidth='.85'>
      <rect
        x='4'
        y='13'
        width='10'
        height='14'
        rx='1.8'
        transform='rotate(-16 9 20)'
        fill='#fff3da'
      />
      <rect
        x='18'
        y='13'
        width='10'
        height='14'
        rx='1.8'
        transform='rotate(16 23 20)'
        fill='#fff3da'
      />
    </g>
    <path
      d='M6 18q-1-3 2-2 2-2 3 1l-1.6 4Z M24 15l3 3-4 4-2-4Z'
      fill='#df3253'
    />
    <rect
      x='10'
      y='10'
      width='12'
      height='18'
      rx='2'
      fill='#fffef6'
      stroke={'url(#' + id + 'gilt)'}
      strokeWidth='1.4'
    />
    <path
      d='M16 14c-1 2-4.4 3.6-4.4 5.8 0 2.3 2.6 2.9 3.9 1.1l-1.3 2.8h3.6l-1.3-2.8c1.3 1.8 3.9 1.2 3.9-1.1C20.4 17.6 17 16 16 14Z'
      fill='#162c52'
    />
    <path
      d='m11 5 3 2 2-4 2 4 3-2-1.4 5h-7.2Z'
      fill={'url(#' + id + 'gilt)'}
      stroke='#fff2ab'
      strokeLinejoin='round'
      strokeWidth='.7'
    />
    <path
      d='m5 4 .7 1.7L7.5 6.5l-1.8.7L5 9l-.7-1.8-1.8-.7 1.8-.8Z'
      fill='#fffcba'
    />
  </>
));

export const SpiderIcon = createGameIcon('SpiderIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'silk'} x2='.4' y2='1'>
        <stop stopColor='#169888' />
        <stop offset='1' stopColor='#073b48' />
      </linearGradient>
      <linearGradient id={id + 'amber'} x2='.7' y2='1'>
        <stop stopColor='#fff2ae' />
        <stop offset='1' stopColor='#e69625' />
      </linearGradient>
    </defs>
    <rect
      x='1'
      y='1'
      width='30'
      height='30'
      rx='8'
      fill={'url(#' + id + 'silk)'}
    />
    <path
      d='M5 5 27 27M16 1v30M27 5 5 27M1 16h30M4 16Q8 13 7 7Q13 8 16 4Q19 8 25 7Q24 13 28 16Q24 19 25 25Q19 24 16 28Q13 24 7 25Q8 19 4 16Z'
      stroke='#86f7dc'
      strokeWidth='.7'
      opacity='.48'
    />
    <g transform='rotate(-17 13 20)'>
      <rect
        x='7'
        y='6'
        width='13'
        height='19'
        rx='2'
        fill='#172b48'
        stroke={'url(#' + id + 'amber)'}
      />
      <path d='M9 11C7 8 10 7 11 9C12 7 15 8 13 11L11 13Z' fill='#ff7376' />
    </g>
    <g transform='rotate(12 18 17)'>
      <rect
        x='11'
        y='6'
        width='15'
        height='21'
        rx='2.3'
        fill='#fffcf2'
        stroke={'url(#' + id + 'amber)'}
      />
      <path
        d='M18.5 9V13M17 15 14.5 12H13M16 16 14 15 12.8 16M16 18 14 19 13.5 21M17 19 16 21V23M20 15 22.5 12H24M21 16 23 15 24.2 16M21 18 23 19 23.5 21M20 19 21 21V23'
        stroke='#18263b'
        strokeWidth='1.2'
        strokeLinecap='round'
      />
      <path
        d='M18.5 11C18 13 14.8 14.4 14.8 17C14.8 19.2 17 20.1 18.1 18.8L17.2 21H19.8L18.9 18.8C20 20.1 22.2 19.2 22.2 17C22.2 14.4 19 13 18.5 11Z'
        fill='#18263b'
      />
      <path d='m18.5 14.5 1.4 2-1.4 1.8-1.4-1.8Z' fill='#f8bd4d' />
    </g>
    <path
      d='M25 1.4 26 4 28.6 5 26 6 25 8.6 24 6 21.4 5 24 4Z'
      fill='#fff4b0'
    />
  </>
));

// 47. 方块大作战：薄荷绿与紫晶积木，金色消行光带
export const BlockBlastIcon = createGameIcon('BlockBlastIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}mint`} x2='0' y2='1'>
        <stop stopColor='#88FFED' />
        <stop offset='1' stopColor='#00AAAB' />
      </linearGradient>
      <linearGradient id={`${id}iris`} x2='0' y2='1'>
        <stop stopColor='#D4ACFF' />
        <stop offset='1' stopColor='#8243F2' />
      </linearGradient>
      <linearGradient id={`${id}sun`} x2='0' y2='1'>
        <stop stopColor='#FFF496' />
        <stop offset='1' stopColor='#FF982B' />
      </linearGradient>
    </defs>
    <rect x='1.5' y='1.5' width='29' height='29' rx='8' fill='#19204C' />
    {['m..', 'mm.', 'sss', '.ii'].map((row, r) =>
      [...row].map((tile, c) =>
        tile === '.' ? null : (
          <g key={c} transform={`translate(${5.5 + c * 7.3} ${3.8 + r * 6.3})`}>
            <rect
              width='6.4'
              height='5.6'
              rx='1.4'
              fill={`url(#${id}${{ m: 'mint', i: 'iris', s: 'sun' }[tile]})`}
            />
            <path
              d='M1.2 2V1.3H5'
              stroke='#fff'
              strokeOpacity='.7'
              strokeLinecap='round'
            />
          </g>
        ),
      ),
    )}
    <path d='M0 19 16 18l16 1-16 1Z' fill='#FFF9BE' />
    <path
      d='m22 3 1.6 4.4L28 9l-4.4 1.6L22 15l-1.6-4.4L16 9l4.4-1.6Z'
      fill='#FFF6AB'
    />
    <circle cx='16' cy='5' r='1' fill='#fff' />
  </>
));

// 三消叠叠乐 · 玉牌与小羊
export const TripleMatchIcon = createGameIcon('TripleMatchIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'jade'} x2='0' y2='1'>
        <stop stopColor='#8cf4d5' />
        <stop offset='1' stopColor='#059987' />
      </linearGradient>
      <linearGradient id={id + 'ivory'} x2='0' y2='1'>
        <stop stopColor='#fffef1' />
        <stop offset='1' stopColor='#ffdc91' />
      </linearGradient>
    </defs>
    <g strokeWidth='1.1'>
      <rect
        x='4'
        y='6'
        width='15'
        height='20'
        rx='3.5'
        transform='rotate(-16 11 16)'
        fill='#fb7763'
        stroke='#b6403a'
      />
      <rect
        x='13'
        y='6'
        width='15'
        height='20'
        rx='3.5'
        transform='rotate(16 21 16)'
        fill='#fbb741'
        stroke='#cf772c'
      />
      <rect
        x='6'
        y='3'
        width='20'
        height='26'
        rx='4.5'
        fill={`url(#${id}jade)`}
        stroke='#066358'
      />
      <rect
        x='6.5'
        y='3'
        width='19'
        height='22'
        rx='4'
        fill={`url(#${id}ivory)`}
        stroke='#fff9d6'
      />
    </g>
    <path
      d='M9 14C6 9 13 8 13 13M23 14c3-5-4-6-4-1'
      stroke='#b4682b'
      strokeWidth='2.4'
      strokeLinecap='round'
    />
    <path
      d='M11 18c-4-1-3-6 0-6-1-3 2-4 3-3 2-4 6-1 5 1 3-1 4 2 3 3 4 3 0 6-2 6-2 4-8 3-9-1Z'
      fill='#fff'
      stroke='#deb078'
    />
    <rect x='11' y='12' width='10' height='8' rx='4' fill='#694231' />
    <path
      d='M14 15v1m4-1v1m-3 1.5q1 1 2 0'
      stroke='#fff8da'
      strokeLinecap='round'
      strokeWidth='1.2'
    />
    <path d='m16 20 2 2-2 2-2-2Z' fill='#e65c32' />
  </>
));

// 猜词达人：微微翘起的 W 字母牌和三枚线索。
export const WordleIcon = createGameIcon('WordleIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}jade`} x2='0.8' y2='1'>
        <stop stopColor='#5EEAD4' />
        <stop offset='.6' stopColor='#059669' />
        <stop offset='1' stopColor='#047857' />
      </linearGradient>
    </defs>
    <g transform='rotate(-9 15 13)'>
      <rect x='4' y='4' width='22' height='19' rx='5' fill='#064E3B' />
      <rect
        x='4'
        y='2'
        width='22'
        height='19'
        rx='5'
        fill={`url(#${id}jade)`}
      />
      <path d='M8 7h14' stroke='#ECFDF5' opacity='.25' strokeLinecap='round' />
      <path
        d='M8.5 7.5 12 16l3-6 3 6 3.5-8.5'
        stroke='white'
        strokeWidth='2.6'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </g>
    <path
      d='M26 1l1.4 3.6L31 6l-3.6 1.4L26 11l-1.4-3.6L21 6l3.6-1.4Z'
      fill='#FBBF24'
      stroke='#FFFBEB'
      strokeWidth='.8'
    />
    {['#64748B', '#FBBF24', '#10B981'].map((fill, i) => (
      <rect
        key={fill}
        x={4 + i * 8.5}
        y='24'
        width='7'
        height='6'
        rx='1.8'
        fill={fill}
        stroke='#FFF'
        strokeOpacity='.45'
      />
    ))}
  </>
));

// 蜂巢组词：金色中心蜂格与六枚花瓣字母格。
export const SpellingBeeIcon = createGameIcon('SpellingBeeIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}gold`} x2='0' y2='1'>
        <stop stopColor='#FFE59A' />
        <stop offset='.55' stopColor='#F5B942' />
        <stop offset='1' stopColor='#C9781E' />
      </linearGradient>
      <linearGradient id={`${id}amber`} x2='0' y2='1'>
        <stop stopColor='#FFF7D6' />
        <stop offset='1' stopColor='#E3A52C' />
      </linearGradient>
    </defs>
    <g stroke='#FFF8D8' strokeWidth='.85' strokeLinejoin='round'>
      {[
        [16, 16],
        [16, 6.1],
        [24.57, 11.05],
        [24.57, 20.95],
        [16, 25.9],
        [7.43, 20.95],
        [7.43, 11.05],
      ].map(([x, y], index) => (
        <path
          key={index}
          transform={`translate(${x} ${y})`}
          d='M-5.65 0-2.825-4.9h5.65L5.65 0 2.825 4.9h-5.65Z'
          fill={`url(#${id}${index ? 'amber' : 'gold'})`}
        />
      ))}
    </g>
    <path
      d='M18 13.5h-4v5h4m-4-2.5h3'
      stroke='#6B3D13'
      strokeWidth='1.4'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

export const SpireIcon = createGameIcon('SpireIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id} x2='0' y2='1'>
        <stop stopColor='#132453' />
        <stop offset='1' stopColor='#129d98' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='8' fill={`url(#${id})`} />
    <circle cx='16' cy='15' r='10' fill='#ffcd76' />
    <path
      d='M4 25 9 17l1 4 2-8-2-2 4-1 2-9 2 9 4 1-2 2 2 8 1-4 5 8-7 4H11Z'
      fill='#172c47'
    />
    <path d='m16 6 2 6-2 6-2-6Z' fill='#affff1' />
    <path
      d='m8 26 8-3-5-2 10-3-5-2'
      stroke='#58f7d2'
      strokeWidth='1.6'
      strokeLinejoin='round'
    />
    <path d='m25 2 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z' fill='#fff7cf' />
  </>
));

export const MahjongIcon = createGameIcon('MahjongIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}jade`} x1='0' y1='0' x2='1' y2='1'>
        <stop stopColor='#fffceb' />
        <stop offset='.6' stopColor='#d9c99d' />
        <stop offset='1' stopColor='#8e7b57' />
      </linearGradient>
      <linearGradient id={`${id}ink`} x1='0' y1='0' x2='1' y2='1'>
        <stop stopColor='#d44d3b' />
        <stop offset='1' stopColor='#8d1f31' />
      </linearGradient>
    </defs>
    <path d='M5 7 27 5l2 4v17l-3 2H7l-3-3V10Z' fill='#806d4c' opacity='.8' />
    <rect
      x='5'
      y='4'
      width='21'
      height='23'
      rx='3'
      fill={`url(#${id}jade)`}
      stroke='#fff8d6'
      strokeWidth='.8'
    />
    <text
      x='15.5'
      y='19'
      textAnchor='middle'
      fontSize='12'
      fontWeight='700'
      fontFamily='serif'
      fill={`url(#${id}ink)`}
    >
      万
    </text>
    <path
      d='M7 7h16'
      stroke='white'
      strokeOpacity='.55'
      strokeLinecap='round'
    />
    <circle
      cx='25.5'
      cy='7'
      r='2.3'
      fill='#b98c36'
      stroke='#ffedaf'
      strokeWidth='.7'
    />
  </>
));

// 孔明棋：黄杨木托盘、青玉棋子与留空的金色天心。
export const PegSolitaireIcon = createGameIcon('PegSolitaireIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}wood`} x2='.45' y2='1'>
        <stop stopColor='#FFE5A3' />
        <stop offset='.48' stopColor='#D68C49' />
        <stop offset='1' stopColor='#944824' />
      </linearGradient>
      <radialGradient id={`${id}jade`} cx='.3' cy='.23' r='.76'>
        <stop stopColor='#F4FFF1' />
        <stop offset='.32' stopColor='#8EF5C9' />
        <stop offset='.75' stopColor='#16977A' />
        <stop offset='1' stopColor='#034440' />
      </radialGradient>
    </defs>
    <rect x='1' y='2.6' width='30' height='29' rx='7.5' fill='#582713' />
    <rect
      x='1'
      y='.6'
      width='30'
      height='29'
      rx='7.5'
      fill={`url(#${id}wood)`}
    />
    <rect
      x='2.6'
      y='2.2'
      width='26.8'
      height='25.8'
      rx='6.2'
      stroke='#FFE3A0'
      strokeWidth='.8'
    />
    <path d='M4 10Q13 7 28 9M4 22Q17 25 28 20' stroke='#823716' opacity='.42' />
    {[
      [16, 5.3],
      [10.9, 10.2],
      [16, 10.2],
      [21.1, 10.2],
      [5.8, 15.1],
      [10.9, 15.1],
      [21.1, 15.1],
      [26.2, 15.1],
      [10.9, 20],
      [16, 20],
      [21.1, 20],
      [16, 24.9],
    ].map(([x, y]) => (
      <g key={`${x}-${y}`}>
        <circle cx={x} cy={y + 0.4} r='2.35' fill='#633417' />
        <circle cx={x} cy={y - 0.15} r='2.12' fill={`url(#${id}jade)`} />
      </g>
    ))}
    <circle
      cx='16'
      cy='15.1'
      r='2.55'
      fill='#532A1D'
      stroke='#FFEC9D'
      strokeWidth='.8'
    />
    <path
      d='m16 13 .6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6Z'
      fill='#FFDC72'
    />
  </>
));

// 骑士周游：青铜棋盘上的银色骑士与跳跃轨迹。
export const KnightsTourIcon = createGameIcon('KnightsTourIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}board`}
        gradientUnits='userSpaceOnUse'
        x1='3'
        y1='3'
        x2='29'
        y2='29'
      >
        <stop stopColor='#D8A35D' />
        <stop offset='.5' stopColor='#8B542F' />
        <stop offset='1' stopColor='#4A271E' />
      </linearGradient>
      <linearGradient
        id={`${id}knight`}
        gradientUnits='userSpaceOnUse'
        x1='10'
        y1='6'
        x2='23'
        y2='27'
      >
        <stop stopColor='#F8FAFC' />
        <stop offset='.45' stopColor='#CBD5E1' />
        <stop offset='1' stopColor='#64748B' />
      </linearGradient>
    </defs>
    <rect x='1.4' y='1.4' width='29.2' height='29.2' rx='6.5' fill='#321C18' />
    <rect
      x='2.5'
      y='2.5'
      width='27'
      height='27'
      rx='5.4'
      fill={`url(#${id}board)`}
    />
    {[0, 1, 2, 3].flatMap((row) =>
      [0, 1, 2, 3].map((col) => (
        <rect
          key={`${row}-${col}`}
          x={5 + col * 5.5}
          y={5 + row * 5.5}
          width='5.5'
          height='5.5'
          fill={(row + col) % 2 ? '#6B3D2A' : '#E8BE78'}
          opacity='.9'
        />
      )),
    )}
    <path
      d='M7 25c4-7 7-8 8-14 1-4 5-5 7-2l-1.7 3.2 3 3.1-2.7 2.1 2.5 5.6Z'
      fill={`url(#${id}knight)`}
      stroke='#334155'
      strokeWidth='1'
      strokeLinejoin='round'
    />
    <circle cx='20.2' cy='10.5' r='1' fill='#0F172A' />
    <path
      d='M7 7.5h4M7 7.5v4M25 25h-4M25 25v-4'
      stroke='#FDE68A'
      strokeWidth='1.2'
      strokeLinecap='round'
    />
  </>
));

export const ShisenIcon = createGameIcon('ShisenIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}felt`} x2='0.7' y2='1'>
        <stop stopColor='#108976' />
        <stop offset='1' stopColor='#063742' />
      </linearGradient>
      <linearGradient id={`${id}ivory`} x2='0.4' y2='1'>
        <stop stopColor='#fffff5' />
        <stop offset='1' stopColor='#dfead4' />
      </linearGradient>
    </defs>
    <rect width='32' height='32' rx='8' fill={`url(#${id}felt)`} />
    <path
      d='M9 10V4h14v18'
      stroke='#ffdc73'
      strokeWidth='2.1'
      strokeLinejoin='round'
    />
    {[
      [3, 8],
      [17, 13],
    ].map(([x, y]) => (
      <g key={x} transform={`translate(${x} ${y})`}>
        <rect y='2' width='12' height='15' rx='2.5' fill='#57b79a' />
        <rect width='12' height='15' rx='2.5' fill={`url(#${id}ivory)`} />
        <path
          d='M2.7 5h6.6v5H2.7zM6 2v11'
          stroke='#bf3030'
          strokeWidth='1.6'
          strokeLinejoin='round'
        />
      </g>
    ))}
    <path
      d='m23 0 1.3 2.8L27 4l-2.7 1.2L23 8l-1.2-2.8L19 4l2.8-1.2Z'
      fill='#fff5bc'
    />
  </>
));

// 空当接龙：四个金色空当与交叠的黑桃、红心牌
export const FreeCellIcon = createGameIcon('FreeCellIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}table`} x2='.8' y2='1'>
        <stop stopColor='#19aa9a' />
        <stop offset='1' stopColor='#07344e' />
      </linearGradient>
      <linearGradient id={`${id}paper`} x2='.5' y2='1'>
        <stop stopColor='#fff' />
        <stop offset='1' stopColor='#ffedc6' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}table)`} />
    {[5, 11, 17, 23].map((x) => (
      <rect
        key={x}
        x={x}
        y='4'
        width='4'
        height='5'
        rx='1.2'
        fill='#053c4b'
        stroke='#ffdb82'
        strokeWidth='1.1'
      />
    ))}
    <g transform='rotate(-13 11 20)'>
      <rect
        x='5'
        y='11'
        width='13'
        height='17'
        rx='2'
        fill='#edf5ff'
        stroke='#9bddfc'
      />
      <path
        d='M11.5 14C10 16 7 17.5 7 20a2.5 2.5 0 0 0 4 2l-1.4 2.5h4L12 22a2.5 2.5 0 0 0 4-2c0-2.5-3-4-4.5-6Z'
        fill='#12294c'
      />
    </g>
    <g transform='rotate(12 21 20)'>
      <rect
        x='13'
        y='10.5'
        width='14'
        height='18.5'
        rx='2.4'
        fill='#052a3c'
        opacity='.45'
      />
      <rect
        x='14'
        y='10.5'
        width='13'
        height='17'
        rx='2'
        fill={`url(#${id}paper)`}
        stroke='#ffcb63'
      />
      <path
        d='M20.5 23C18 21 16 19 16 17.3a2.4 2.4 0 0 1 4.5-1.1A2.4 2.4 0 0 1 25 17.3C25 19 23 21 20.5 23Z'
        fill='#e03656'
      />
      <path d='M16 12.5h2m5 13h2' stroke='#e03656' strokeLinecap='round' />
    </g>
  </>
));

// 金字塔纸牌：金色牌墙与一张露出红心的王牌
export const PyramidIcon = createGameIcon('PyramidIcon', (id) => (
  <>
    <defs>
      <linearGradient
        id={`${id}felt`}
        x1='3'
        y1='3'
        x2='29'
        y2='30'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#1a756d' />
        <stop offset='1' stopColor='#082c3a' />
      </linearGradient>
      <linearGradient
        id={`${id}gold`}
        x1='8'
        y1='7'
        x2='25'
        y2='27'
        gradientUnits='userSpaceOnUse'
      >
        <stop stopColor='#fff2a8' />
        <stop offset='.45' stopColor='#e7b851' />
        <stop offset='1' stopColor='#a66621' />
      </linearGradient>
    </defs>
    <rect
      x='1.5'
      y='1.5'
      width='29'
      height='29'
      rx='8'
      fill={`url(#${id}felt)`}
      stroke='#8ce6d4'
      strokeOpacity='.55'
    />
    <path
      d='M5 25 16 7l11 18Z'
      fill='none'
      stroke={`url(#${id}gold)`}
      strokeWidth='1.5'
      strokeLinejoin='round'
    />
    <path
      d='M8 24h16M10.4 20h11.2M12.8 16h6.4M15 12h2'
      stroke='#ffe99b'
      strokeOpacity='.62'
      strokeWidth='1.1'
      strokeLinecap='round'
    />
    <g transform='rotate(-12 21 19)'>
      <rect
        x='15'
        y='10'
        width='11'
        height='16'
        rx='2.2'
        fill='#fffdf5'
        stroke='#f6d878'
        strokeWidth='1'
      />
      <text
        x='17.3'
        y='15.8'
        fill='#bd3150'
        fontSize='5.2'
        fontWeight='800'
        fontFamily='system-ui'
      >
        A
      </text>
      <path
        d='M20.5 22c-2.6-2-3.6-3.6-3.6-5a1.8 1.8 0 0 1 3.6-.5 1.8 1.8 0 0 1 3.6.5c0 1.4-1 3-3.6 5Z'
        fill='#bd3150'
      />
    </g>
  </>
));

export const SurvivorIcon = createGameIcon('SurvivorIcon', (id) => (
  <>
    <defs>
      <radialGradient id={`${id}a`} cx='50%' cy='42%' r='62%'>
        <stop stopColor='#213a76' />
        <stop offset='1' stopColor='#090d2a' />
      </radialGradient>
      <linearGradient
        gradientUnits='userSpaceOnUse'
        id={`${id}b`}
        x1='4'
        y1='27'
        x2='28'
        y2='5'
      >
        <stop stopColor='#f472b6' />
        <stop offset='.5' stopColor='#a78bfa' />
        <stop offset='1' stopColor='#67e8f9' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='8' fill={`url(#${id}a)`} />
    <circle
      cx='16'
      cy='16'
      r='6.2'
      fill='#f8fafc'
      stroke='#c4b5fd'
      strokeWidth='1.2'
    />
    <path
      d='m16 3 1.7 7.2L24 6l-3.2 6.7L29 14l-7.8 2.8L27 22l-8.3-3.1L20 28l-4-7-4 7 1.3-9.1L5 22l5.8-5.2L3 14l8.2-1.3L8 6l6.3 4.2Z'
      fill={`url(#${id}b)`}
      opacity='.9'
    />
    <circle cx='16' cy='16' r='2.2' fill='#fff7ed' />
    <path d='m7 8 2 1-1 2-2-1Zm18 13 2 1-1 2-2-1Z' fill='#fef08a' />
  </>
));

export const ColorLinesIcon = createGameIcon('ColorLinesIcon', (id) => (
  <>
    <defs>
      <radialGradient id={`${id}orb`} cx='.3' cy='.22' r='.8'>
        <stop stopColor='#fff' />
        <stop offset='.16' stopColor='#67e8f9' />
        <stop offset='1' stopColor='#155e75' />
      </radialGradient>
      <linearGradient id={`${id}frame`} x1='0' y1='0' x2='1' y2='1'>
        <stop stopColor='#1e293b' />
        <stop offset='1' stopColor='#0f172a' />
      </linearGradient>
    </defs>
    <rect
      x='3'
      y='3'
      width='26'
      height='26'
      rx='7'
      fill={`url(#${id}frame)`}
      stroke='#67e8f9'
      strokeOpacity='.6'
    />
    <path
      d='M8 9h16M8 15h16M8 21h16M10 7v18M16 7v18M22 7v18'
      stroke='#7dd3fc'
      strokeOpacity='.16'
    />
    <circle cx='10' cy='9' r='3.1' fill={`url(#${id}orb)`} />
    <circle
      cx='16'
      cy='15'
      r='3.1'
      fill='#f472b6'
      stroke='#fbcfe8'
      strokeWidth='.7'
    />
    <circle
      cx='22'
      cy='21'
      r='3.1'
      fill='#facc15'
      stroke='#fef08a'
      strokeWidth='.7'
    />
    <path
      d='M10 9h6v6h6v6'
      fill='none'
      stroke='#fff'
      strokeWidth='1.2'
      strokeLinecap='round'
      strokeDasharray='1.8 2'
      opacity='.8'
    />
  </>
));

// 星轨弹珠台
export const PegballIcon = createGameIcon('PegballIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sky`} x2='.3' y2='1'>
        <stop stopColor='#34468F' />
        <stop offset='1' stopColor='#0C1336' />
      </linearGradient>
      <radialGradient id={`${id}orb`} cx='.32' cy='.22' r='.8'>
        <stop stopColor='#fff' />
        <stop offset='.5' stopColor='#A5F3FC' />
        <stop offset='1' stopColor='#249CF5' />
      </radialGradient>
    </defs>
    <rect
      x='2'
      y='1'
      width='28'
      height='30'
      rx='8'
      fill={`url(#${id}sky)`}
      stroke='#9AB9FF'
    />
    <path
      d='M16 4 10 12 Q17 10 22 18'
      stroke='#E6FDFF'
      strokeWidth='1.5'
      strokeDasharray='1 3'
      strokeLinecap='round'
    />
    <path d='m15 12 7 2 3 5-5 1Z' fill='#80E9FF' opacity='.55' />
    <circle cx='22' cy='18' r='3.7' fill={`url(#${id}orb)`} stroke='#F0FAFF' />
    <circle cx='9' cy='14' r='3.5' fill='#FF812B' stroke='#FFE39A' />
    <path
      d='m9 11 .8 2.2L12 14l-2.2.8L9 17l-.8-2.2L6 14l2.2-.8Z'
      fill='#FFF8C8'
    />
    <circle cx='23' cy='7' r='2.3' fill='#CF97FF' />
    <circle cx='11' cy='21' r='2' fill='#42F5B4' />
    <circle cx='6.5' cy='6.5' r='1.5' fill='#66CCFF' />
    <path
      d='M9 25h14l-2 3H11Z'
      fill='#328DD7'
      stroke='#86EEFF'
      strokeLinejoin='round'
    />
  </>
));

export const YahtzeeIcon = createGameIcon('YahtzeeIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sea`} x2='.25' y2='1'>
        <stop stopColor='#147994' />
        <stop offset='1' stopColor='#0b2149' />
      </linearGradient>
      <linearGradient id={`${id}ivory`} x2='.4' y2='1'>
        <stop stopColor='#fff' />
        <stop offset='1' stopColor='#ffe8bc' />
      </linearGradient>
      <linearGradient id={`${id}sail`} x2='1' y2='.7'>
        <stop stopColor='#ffd866' />
        <stop offset='1' stopColor='#ff6446' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='9' fill={`url(#${id}sea)`} />
    <path d='M21 3q1 8-1 14l-9-1Z' fill={`url(#${id}sail)`} />
    <path d='M22 5q5 5 6 13l-6-1q2-6 0-12Z' fill='#fff7da' />
    <path d='m13 18 16 2-4 3H14Z' fill='#ffad4c' />
    <g transform='rotate(-14 12 17)'>
      <rect x='4' y='10' width='16' height='16' rx='4' fill='#d18c53' />
      <rect
        x='4'
        y='8.5'
        width='16'
        height='15.5'
        rx='4'
        fill={`url(#${id}ivory)`}
      />
      <g fill='#132f51'>
        <circle cx='8.5' cy='12.5' r='1.4' />
        <circle cx='15.5' cy='12.5' r='1.4' />
        <circle cx='12' cy='16.2' r='1.4' />
        <circle cx='8.5' cy='20' r='1.4' />
        <circle cx='15.5' cy='20' r='1.4' />
      </g>
    </g>
    <path d='M4 26q5-4 12-1t13-2q-4 8-13 5T4 26' fill='#52e3e9' />
    <path d='m7 3 .8 2.1L10 6l-2.2.7L7 9l-.8-2.3L4 6l2.2-.9Z' fill='#ffdb78' />
  </>
));

// 双色数独：琥珀日曜与青银月华组成的二元棋盘
export const TakuzuIcon = createGameIcon('TakuzuIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}sun`} x1='4' y1='4' x2='16' y2='16'>
        <stop stopColor='#fde68a' />
        <stop offset='1' stopColor='#d97706' />
      </linearGradient>
      <linearGradient id={`${id}moon`} x1='17' y1='17' x2='28' y2='28'>
        <stop stopColor='#dbeafe' />
        <stop offset='1' stopColor='#0891b2' />
      </linearGradient>
    </defs>
    <rect x='2' y='2' width='28' height='28' rx='8' fill='#102a3d' stroke='#d7f5f5' strokeOpacity='.45' />
    <g stroke='#d7f5f5' strokeOpacity='.3' strokeWidth='.7'>
      <path d='M9.5 4v24M16 4v24M22.5 4v24M4 9.5h24M4 16h24M4 22.5h24' />
    </g>
    <circle cx='8' cy='8' r='3.2' fill={`url(#${id}sun)`} />
    <path d='M8 3.4v1.2M8 11.4v1.2M3.4 8h1.2M11.4 8h1.2' stroke='#fde68a' strokeWidth='1' strokeLinecap='round' />
    <path d='M23.5 20.8a5 5 0 1 0 0 8 4.1 4.1 0 1 1 0-8Z' fill={`url(#${id}moon)`} />
    <circle cx='15.8' cy='15.8' r='2.2' fill='#e0f2fe' stroke='#0e7490' />
    <circle cx='24' cy='8' r='2.2' fill='#e0f2fe' />
    <circle cx='8' cy='24' r='2.2' fill='#fbbf24' />
  </>
));

// 三角折纸：四片纸角围出一枚折叠的菱形。
export const ShakashakaIcon = createGameIcon('ShakashakaIcon', () => (
  <>
    <rect
      x='2'
      y='2'
      width='28'
      height='28'
      rx='7'
      fill='#f7ead1'
      stroke='#8b5e3c'
    />
    <path d='M4 4h24v24H4z' fill='none' stroke='#c79d6e' strokeWidth='.8' />
    <path
      d='m16 4 12 12-12 12L4 16Z'
      fill='#7aa8b7'
      stroke='#2e5e72'
      strokeWidth='1.4'
    />
    <path d='m16 4 12 12-12 12-12-12Z' fill='#d7eef0' opacity='.8' />
    <path
      d='M16 4v24M4 16h24'
      stroke='#fff8e7'
      strokeWidth='1.1'
      opacity='.9'
    />
    <path
      d='m16 9 7 7-7 7-7-7Z'
      fill='#f4c76a'
      stroke='#9a6429'
      strokeWidth='1.1'
    />
  </>
));

export const HeyawakeIcon = createGameIcon('HeyawakeIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'plan'} x2='0.85' y2='1'>
        <stop stopColor='#2d8f97' />
        <stop offset='1' stopColor='#123652' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}plan)`} />
    <rect x='5' y='5' width='22' height='22' rx='1' fill='#fff6db' />
    <path d='M12.5 5v22M20 5v22M5 12.5h22M5 20h22' stroke='#bdccc4' />
    <path d='M5 20h15V5M12.5 20v7M20 12.5h7' stroke='#15374a' strokeWidth='2' />
    <path d='M13 13h6v6h-6zM6 21h5.5v5H6zM21 6h5v5.5h-5z' fill='#112838' />
    <circle cx='16.3' cy='23.4' r='1.35' fill='#1c8c8e' />
    <path
      d='m7.5 8 1.8-1v4m-1.5 0h3'
      stroke='#db5837'
      strokeWidth='1.4'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

// 阴阳太极：白玉、玄墨与铜环。
export const YinyangIcon = createGameIcon('YinyangIcon', (id) => (
  <>
    <defs>
      <radialGradient id={id + 'jade'} cx='.33' cy='.24' r='.85'>
        <stop stopColor='#fffef7' />
        <stop offset='.7' stopColor='#e3f0e7' />
        <stop offset='1' stopColor='#a8c6b9' />
      </radialGradient>
      <linearGradient id={id + 'ink'} x2='.4' y2='1'>
        <stop stopColor='#395656' />
        <stop offset='1' stopColor='#091c24' />
      </linearGradient>
      <linearGradient id={id + 'rim'} x2='.7' y2='1'>
        <stop stopColor='#965821' />
        <stop offset='.42' stopColor='#ffe09e' />
        <stop offset='1' stopColor='#9a6030' />
      </linearGradient>
    </defs>
    <circle cx='16' cy='16' r='15' fill={`url(#${id}rim)`} />
    <circle cx='16' cy='16' r='13.5' fill={`url(#${id}jade)`} />
    <path
      d='M16 2.5a13.5 13.5 0 0 1 0 27a6.75 6.75 0 0 1 0-13.5a6.75 6.75 0 0 0 0-13.5Z'
      fill={`url(#${id}ink)`}
    />
    <circle cx='16' cy='9.25' r='2.35' fill={`url(#${id}ink)`} />
    <circle cx='16' cy='22.75' r='2.35' fill={`url(#${id}jade)`} />
  </>
));

// 黑点视界：白格「5」的四向视线止于墨点。
export const KurodokoIcon = createGameIcon('KurodokoIcon', (id) => (
  <>
    <defs>
      <radialGradient id={id + 'stone'} cx='.32' cy='.25' r='.72'>
        <stop stopColor='#56635e' />
        <stop offset='1' stopColor='#101c20' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#fff6dd' stroke='#43766d' strokeWidth='1.5' />
    <path d='M11 2v28M21 2v28M2 11h28M2 21h28' stroke='#c3bca7' />
    <path d='M3 16h26M16 3v26' stroke='#76bfa8' strokeWidth='4' />
    <rect x='11' y='11' width='10' height='10' rx='2' fill='#16645b' />
    <path d='M18 13h-4v2.7h2.3c2.5 0 2.2 3.4 0 3.4H14' stroke='#fff8e4' strokeWidth='1.35' strokeLinecap='round' strokeLinejoin='round' />
    <g fill={`url(#${id}stone)`}>
      <circle cx='6.5' cy='6.5' r='4.1' />
      <circle cx='25.5' cy='25.5' r='4.1' />
    </g>
    <circle cx='25.5' cy='6.5' r='2.2' fill='#c75237' />
  </>
));

export const ThermometersIcon = createGameIcon('ThermometersIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'enamel'} x2='0.85' y2='1'>
        <stop stopColor='#398b84' />
        <stop offset='1' stopColor='#10363e' />
      </linearGradient>
      <linearGradient id={id + 'mercury'} x2='0' y2='1'>
        <stop stopColor='#ffad33' />
        <stop offset='1' stopColor='#dc3921' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}enamel)`} />
    <g transform='rotate(28 16 16)'>
      <path
        d='M12 17V7a3.5 3.5 0 0 1 7 0v10a6 6 0 1 1-7 0Z'
        fill='#e5fffa'
        stroke='#f8cd84'
        strokeWidth='1.3'
      />
      <path
        d='M14 18.3V10a1.5 1.5 0 0 1 3 0v8.3a4 4 0 1 1-3 0Z'
        fill={`url(#${id}mercury)`}
      />
      <circle cx='14' cy='21' r='1.1' fill='#fff2c7' />
      <path
        d='M21.5 7H24m-2.5 3H23m-1.5 3H24m-2.5 3H23'
        stroke='#ffda94'
        strokeLinecap='round'
        strokeWidth='1.4'
      />
    </g>
  </>
));

export const NumberlinkIcon = createGameIcon('NumberlinkIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'glass'} x2='0.7' y2='1'>
        <stop stopColor='#344878' />
        <stop offset='1' stopColor='#0c1128' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}glass)`} />
    <g strokeWidth='3.5' strokeLinejoin='round' strokeLinecap='round'>
      <path stroke='#52edd5' d='M7 7h9v9h9' />
      <path stroke='#ff8e9c' d='M7 16v9h9' />
    </g>
    <g strokeWidth='2' fill='#141931'>
      <circle cx='7' cy='7' r='3.1' stroke='#52edd5' />
      <circle cx='25' cy='16' r='3.1' stroke='#52edd5' />
      <circle cx='7' cy='16' r='3.1' stroke='#ff8e9c' />
      <circle cx='16' cy='25' r='3.1' stroke='#ff8e9c' />
    </g>
  </>
));

export const YajikazuIcon = createGameIcon('YajikazuIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'bamboo'} x2='.3' y2='1'>
        <stop stopColor='#fff3b5' />
        <stop offset='1' stopColor='#e7ab53' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#174e45' />
    <rect x='4' y='4' width='24' height='24' rx='4' fill={`url(#${id}bamboo)`} />
    <path d='M16 4v24M4 16h24' stroke='#a8672c' strokeOpacity='.6' />
    <rect x='17' y='5' width='10' height='10' rx='2' fill='#162e30' />
    <circle cx='10' cy='22' r='4' stroke='#126455' strokeWidth='1.6' />
    <path
      d='M6 10h8m-3-3 3 3-3 3M20 20l2-1v6m-2 0h4'
      stroke='#983723'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
    />
  </>
));

export const ChoconaIcon = createGameIcon('ChoconaIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'cocoa'} x2='.25' y2='1'>
        <stop stopColor='#ad633b' />
        <stop offset='.4' stopColor='#713822' />
        <stop offset='1' stopColor='#3a190e' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#46201b' />
    <rect x='3' y='3' width='26' height='26' rx='5' fill='#ffe5ae' />
    <path d='M12 3v26m8-26v26M3 12h26M3 20h26' stroke='#c19060' />
    {[[4, 4], [12, 4], [4, 12], [12, 12], [20, 20]].map(([x, y]) => (
      <g key={x + y * 32} transform={`translate(${x} ${y})`}>
        <rect width='8' height='8' rx='1.2' fill={`url(#${id}cocoa)`} />
        <path d='M1 7V1h6L5.5 2.5h-3z' fill='#e99d69' />
        <path d='M7 1v6H1l1.5-1.5h3z' fill='#341313' />
      </g>
    ))}
    <path d='M3 20h17v-8h9' stroke='#42211a' strokeWidth='1.7' fill='none' />
    <circle cx='24' cy='8' r='2' fill='#287957' />
  </>
));

export const ChocobananaIcon = createGameIcon('ChocobananaIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'cocoa'} x2='.45' y2='1'>
        <stop stopColor='#b8683f' />
        <stop offset='1' stopColor='#452015' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#482116' />
    <g fill={`url(#${id}cocoa)`} stroke='#dc9560' strokeWidth='.7'>
      <rect x='4' y='4' width='8' height='8' rx='1.6' />
      <rect x='13' y='4' width='8' height='8' rx='1.6' />
      <rect x='4' y='13' width='8' height='8' rx='1.6' />
      <rect x='13' y='13' width='8' height='8' rx='1.6' />
    </g>
    <path d='M5 23Q23 24 25 7l2-.5C32 21 19 34 5 25Z' fill='#ffca3a' />
    <path d='M7 24Q23 27 26 10' stroke='#fff6b3' strokeWidth='1.4' />
    <path d='M24 8l-.8-3 3-.6.9 3' fill='#b4ca7a' />
  </>
));

export const MochikoroIcon = createGameIcon('MochikoroIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'bean'} x2='.25' y2='1'>
        <stop stopColor='#994055' />
        <stop offset='1' stopColor='#391629' />
      </linearGradient>
      <radialGradient id={id + 'rice'} cx='.4' cy='.25' r='.8'>
        <stop stopColor='#fffef8' />
        <stop offset='1' stopColor='#f4d5ad' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}bean)`} />
    <rect x='2.5' y='2.5' width='27' height='27' rx='5' fill='none' stroke='#efbc74' />
    <g fill={`url(#${id}rice)`} stroke='#86aa73'>
      <rect x='5' y='5' width='14' height='14' rx='3' />
      <rect x='19' y='19' width='8' height='8' rx='2.5' />
    </g>
    <path d='M12 8.5 9 13h6m-1.8-3v6' stroke='#984e25' strokeWidth='1.9' fill='none' strokeLinecap='round' strokeLinejoin='round' />
    <path d='M21 14Q20 7 27 6q.5 7-6 8' fill='#b5d681' />
    <path d='m20 15 5-6' stroke='#658550' />
    <circle cx='9' cy='23' r='1.6' fill='#efbf77' />
  </>
));

export const AqreIcon = createGameIcon('AqreIcon', () => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#123b46' />
    <rect x='4' y='4' width='24' height='24' rx='3' fill='#b9e6df' />
    <path d='M4 12h24M4 20h24M12 4v24M20 4v24' stroke='#3c8185' strokeWidth='1.3' />
    <path d='M5 5h7v7H5zm0 8h7v7H5zm8 0h7v7h-7zm0 8h7v6h-7zm8 0h6v6h-6z' fill='#123b46' />
    <path d='M4 4h24v24H4z' fill='none' stroke='#74c6bd' strokeWidth='1.5' />
  </>
));

export const NurimazeIcon = createGameIcon('NurimazeIcon', () => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#153d3b' />
    <path d='M9 6h16v19H7V12h12v7h-6' fill='none' stroke='#b5e8be' strokeWidth='3.5' strokeLinejoin='round' strokeLinecap='round' />
    <circle cx='7' cy='6' r='3' fill='#ffc768' stroke='#153d3b' />
    <circle cx='25' cy='16' r='3' fill='#f3fff0' stroke='#25594f' strokeWidth='1.5' />
    <path d='M13 16l3 6h-6z' fill='#ffc768' stroke='#153d3b' />
  </>
));

export const FivecellsIcon = createGameIcon('FivecellsIcon', () => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#143e45' />
    <rect x='4' y='4' width='24' height='24' rx='3' fill='#fff1ce' />
    <path d='M4 12h8V4h8v8h8v8h-8v8h-8v-8H4Z' fill='#78dfbc' />
    <path d='M4 12h24M4 20h24M12 4v24M20 4v24' stroke='#23766e' opacity='.5' />
    <path d='M4 12h8V4m8 0v8h8M4 20h8v8m8 0v-8h8' stroke='#143e45' strokeWidth='2.3' fill='none' />
    <ellipse cx='16' cy='16' rx='1.7' ry='2.45' stroke='#143e45' strokeWidth='1.2' fill='none' />
  </>
));

export const SashiganeIcon = createGameIcon('SashiganeIcon', () => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='7' fill='#103956' />
    <path d='M5 5H27V12H12V27H5Z' fill='#8ce6ca' />
    <path d='M20 14H27V27H14V20H20Z' fill='#ffcd70' />
    <circle cx='8.5' cy='8.5' r='2.2' stroke='#163949' strokeWidth='1.4' />
    <path d='M24 8.5H16m2.5-2.5-2.5 2.5 2.5 2.5M8.5 24v-8M6 18.5 8.5 16l2.5 2.5'
      stroke='#143849' strokeWidth='1.5' strokeLinecap='round' strokeLinejoin='round' />
  </>
));

export const DosunfuwariIcon = createGameIcon('DosunfuwariIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='0' y2='1'>
        <stop stopColor='#78d4ef' />
        <stop offset='1' stopColor='#218488' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}sky)`} />
    <path d='M1 19H16V13H31V24Q31 31 24 31H8Q1 31 1 24Z' fill='#ffc378' />
    <g stroke='#123450' strokeWidth='1.5' strokeLinejoin='round'>
      <path d='M1 19H16V13H31' fill='none' />
      <path d='M9 15Q12 17 9 20T10 26' fill='none' />
      <ellipse cx='9' cy='9.5' rx='5.3' ry='6.2' fill='white' />
      <circle cx='23' cy='22' r='5.5' fill='#132c47' />
    </g>
    <path d='M21 21Q21 19 23 19' stroke='#e2f7fe' strokeWidth='1.5' fill='none' strokeLinecap='round' />
    <path d='M22 3L26 7H23V10H21V7H18Z' fill='#123450' />
  </>
));


export const HotaruIcon = createGameIcon('HotaruIcon', (id) => (
  <>
    <defs>
      <radialGradient id={id + 'glow'}>
        <stop stopColor='#faff82' />
        <stop offset='.34' stopColor='#b4e664' stopOpacity='.72' />
        <stop offset='1' stopColor='#24af8d' stopOpacity='0' />
      </radialGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill='#073b3a' />
    <path d='M7 8V20H16V25H25V14' fill='none' stroke='#bcff8c' strokeWidth='1.55' strokeLinejoin='round' />
    <circle cx='7' cy='8' r='3.6' fill='#fff39d' />
    <path d='M5 10H9L7 14Z' fill='#ffd65b' />
    <circle cx='25' cy='25' r='2.4' fill='#fff39d' />
    <circle cx='18' cy='15' r='12' fill={`url(#${id}glow)`} />
    <g transform='rotate(37 19 12)' stroke='#082f32' strokeWidth='.85'>
      <ellipse cx='19' cy='13' rx='3.4' ry='5.2' fill='#fff681' />
      <path d='M16.4 11H21.6M16 13H22' strokeWidth='1.5' />
      <path d='M19 9C10 3 6 10 11 13Q16 15 19 9M19 9C28 3 32 10 27 13Q22 15 19 9' fill='#a2f6d7' />
      <circle cx='19' cy='8' r='2.4' fill='#164246' />
    </g>
    <path d='M10 22L11 25L14 26L11 27L10 30L9 27L6 26L9 25Z' fill='#f4ffc5' />
  </>
));

export const TilepaintIcon = createGameIcon('TilepaintIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'paint'} x2='1' y2='1'>
        <stop stopColor='#a89bff' />
        <stop offset='1' stopColor='#5442b3' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}paint)`} />
    <rect x='4' y='5' width='22' height='22' rx='2' fill='#fff6de' />
    <path d='M4 7Q4 5 6 5H11V12H19V20H4Z' fill='#192044' />
    <path d='M4 20H19V27H6Q4 27 4 25Z' fill='#69e4cf' />
    <path d='M4 12H26M4 20H26M11 5V27M19 5V27' stroke='#877aa1' strokeWidth='.55' />
    <path d='M11 5V12H19V20H4M19 20V27' stroke='#111837' strokeWidth='1.6' />
    <g stroke='#25214e' strokeWidth='1.1' strokeLinejoin='round'>
      <path d='M19 16L26 4Q29 1 30 5L22 18Z' fill='#ffb454' />
      <path d='M16 19L19 14L24 17L20 22Z' fill='#ffefdb' />
      <path d='M16 19Q13 19 13 23Q13 25 10 25Q19 28 20 22Z' fill='#f6706a' />
    </g>
  </>
));

export const TasquareIcon = createGameIcon('TasquareIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'frame'} x2='1' y2='1'>
        <stop stopColor='#65e6bd' />
        <stop offset='1' stopColor='#126e72' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='6' fill={`url(#${id}frame)`} />
    <rect x='4' y='4' width='24' height='24' rx='2' fill='#fff9e9' />
    <path d='M4 10H28M4 16H28M4 22H28M10 4V28M16 4V28M22 4V28' stroke='#91b7ae' strokeWidth='.6' />
    <path d='M4 6Q4 4 6 4H16V16H4ZM22 10H28V16H22Z' fill='#122434' />
    <path d='M4 10H16M10 4V16' stroke='#364e5d' strokeWidth='.55' />
    <path d='M20.3 11H17.9L17.7 12.8H19.2C21 12.8 20.7 15 19 15Q18.2 15 17.6 14.5' stroke='#973a09' strokeWidth='1.1' strokeLinejoin='round' strokeLinecap='round' />
    <circle cx='13' cy='25' r='1.35' fill='#08736a' />
    <circle cx='25' cy='19' r='1.35' fill='#08736a' />
  </>
));

export const LookairIcon = createGameIcon('LookairIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='0.65' y2='1'>
        <stop stopColor='#176d84' />
        <stop offset='1' stopColor='#112541' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}sky)`} />
    <path d='M5 6H17V18H5Z M17 18H23V24H17Z' fill='#76e1d0' />
    <path d='M5 12H17M11 6V18' stroke='#237687' strokeWidth='.7' />
    <path d='M22 3L23 6L26 7L23 8L22 11L21 8L18 7L21 6Z' fill='#fff7c1' />
    <path d='M12 28L16 20L20 28M16 21V28' stroke='#c9edf1' strokeWidth='1.5' strokeLinecap='round' />
    <g transform='rotate(-25 16 18)' stroke='#112541' strokeLinejoin='round'>
      <path d='M3 16H13V20H3Z' fill='#f6ffff' />
      <path d='M9 15L26 13V23L9 21Z' fill='#ffbd61' />
      <rect x='24' y='12' width='4' height='12' rx='1.4' fill='#fdf5dc' />
      <circle cx='16' cy='20' r='2' fill='#e0f8fc' />
    </g>
  </>
));

export const KuroshiroIcon = createGameIcon('KuroshiroIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'ink'} x2='1' y2='1'>
        <stop stopColor='#215d65' />
        <stop offset='1' stopColor='#0c1930' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}ink)`} />
    <path d='M7 7H25V25H7Z' stroke='#6af0ce' strokeWidth='2.6' fill='none' strokeLinejoin='round' />
    <g stroke='#fff9e8' strokeWidth='1.5'>
      <circle cx='16' cy='7' r='4' fill='#fff9e8' />
      <circle cx='7' cy='16' r='4' fill='#0a1020' />
      <circle cx='16' cy='25' r='4' fill='#fff9e8' />
      <circle cx='25' cy='16' r='4' fill='#0a1020' />
    </g>
  </>
));

export const ReflectlinkIcon = createGameIcon('ReflectlinkIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'glass'} x2='.7' y2='1'>
        <stop stopColor='#4847a8' />
        <stop offset='1' stopColor='#0e1c42' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}glass)`} />
    <g strokeLinejoin='round'>
      <path d='M7 7H16V25H25V16H7Z' stroke='#91fff1' strokeWidth='2.3' fill='none' />
      <path d='M4 10H10V4Z M19 4V10H13Z M13 28V22H19Z M28 22H22V28Z' stroke='#fff2ae' fill='#ffc66d' />
      <path d='M25 4L26 7L29 8L26 9L25 12L24 9L21 8L24 7Z' fill='#fcfaff' />
      <path d='M12 16H20' stroke='#141e49' strokeWidth='4.6' />
      <path d='M11 16H21' stroke='#91fff1' strokeWidth='2.3' />
    </g>
  </>
));

export const KuroshutoIcon = createGameIcon('KuroshutoIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sky'} x2='1' y2='1'>
        <stop stopColor='#535493' />
        <stop offset='1' stopColor='#131b38' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}sky)`} />
    <rect x='4' y='12' width='24' height='10' rx='2' fill='#fff9e8' />
    <path d='M12 12V22M20 12V22' stroke='#aea8cf' strokeWidth='.65' />
    <path d='M6.25 15.6C6.4 13 10.8 13.4 9.6 16.1L6.3 20H10' fill='none' stroke='#292b52' strokeWidth='1.4' strokeLinejoin='round' />
    <circle cx='16' cy='17' r='1' fill='#686592' />
    <rect x='21' y='13.6' width='6.2' height='6.8' rx='1.2' fill='#090e1c' />
    <path d='M8 10Q16 1 24 10L20 9.5M24 10L23.3 6' fill='none' stroke='#ffcc74' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round' />
    <path d='M11 25H21' stroke='#acb4ff' strokeWidth='1.5' strokeLinecap='round' strokeDasharray='1 3.5' />
  </>
));

export const HerugolfIcon = createGameIcon('HerugolfIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'turf'} x2='0.6' y2='1'>
        <stop stopColor='#15816d' />
        <stop offset='1' stopColor='#063e42' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}turf)`} />
    <path d='M2 19Q8 12 15 15T30 13V23Q30 30 23 30H9Q2 30 2 23Z' fill='#6dc98b' />
    <path d='M2 22Q9 15 16 20T30 19V23Q30 30 23 30H9Q2 30 2 23Z' fill='#238362' />
    <ellipse cx='22' cy='18' rx='4.4' ry='1.85' fill='#062f38' />
    <path d='M22 18V5' stroke='#fff5ce' strokeWidth='1.35' strokeLinecap='round' />
    <path d='M22.5 5L29 8.1L22.5 11Z' fill='#ffbd57' />
    <path d='M9 20V10H16V18H20' fill='none' stroke='#fff7c2' strokeDasharray='1.25 2.4' strokeWidth='1.5' strokeLinecap='round' />
    <ellipse cx='9.5' cy='25.2' rx='4.6' ry='1.6' fill='#0c5448' />
    <circle cx='9' cy='22.4' r='4' fill='#fffdf1' />
    <path d='M8 24.6Q11 25.8 11.6 22.2' fill='none' stroke='#a8cbc9' strokeLinecap='round' />
  </>
));

export const FillmatIcon = createGameIcon('FillmatIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'clay'} x2='0.65' y2='1'>
        <stop stopColor='#ac5937' />
        <stop offset='1' stopColor='#512924' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}clay)`} />
    <rect x='4' y='4' width='15.5' height='15.5' rx='2.5' fill='#ffdf98' />
    <rect x='21' y='4' width='7' height='24' rx='2' fill='#95e7d3' />
    <rect x='4' y='21' width='15.5' height='7' rx='2' fill='#ffb6a1' />
    <path d='M10.8 8.3L8 13H14.8M13 8V16' stroke='#542d21' strokeWidth='1.7' strokeLinecap='round' strokeLinejoin='round' fill='none' />
    <path d='M23 14Q26 12 26 14.7Q26 16 24.3 16Q26 16 26 17.4Q26 20 23 18M10 23.8C10 21.4 15 22 12.6 24.6L10.2 26.6H13.6' stroke='#3c2527' strokeWidth='1.15' strokeLinecap='round' strokeLinejoin='round' fill='none' />
  </>
));

export const PentominousIcon = createGameIcon('PentominousIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'tiles'} x2='1' y2='1'>
        <stop stopColor='#155663' />
        <stop offset='1' stopColor='#092737' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}tiles)`} />
    <g transform='translate(4 4) scale(4.8)' stroke='#123644' strokeWidth='.16' strokeLinejoin='round'>
      <path d='M0 0h2v1H1v3H0Z' fill='#ffbb5c' />
      <path d='M2 0h3v1H3v1H1V1h1Z' fill='#7ce3c8' />
      <path d='M3 1h2v3H3V3h1V2H3Z' fill='#fb8877' />
      <path d='M1 2h3v1H3v1H1Z' fill='#fff4d6' />
      <path d='M0 4h5v1H0Z' fill='#8dc8fb' />
      <path d='M1 0v5M2 0v5M3 0v5M4 0v5M0 1h5M0 2h5M0 3h5M0 4h5' opacity='.3' strokeWidth='.07' />
    </g>
  </>
));

export const RegionalyajilinIcon = createGameIcon('RegionalyajilinIcon', (id) => (
  <>
    <defs>
      <linearGradient id={`${id}ground`} x2='1' y2='1'>
        <stop stopColor='#172554' />
        <stop offset='1' stopColor='#312e81' />
      </linearGradient>
      <linearGradient id={`${id}loop`} x2='1' y2='1'>
        <stop stopColor='#67e8f9' />
        <stop offset='1' stopColor='#f9a8d4' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}ground)`} />
    <path d='M6 6H26V26H6Z' fill='#eef2ff' fillOpacity='.12' stroke='#c4b5fd' strokeOpacity='.55' />
    <path d='M16 6V26M6 16H26' stroke='#c4b5fd' strokeOpacity='.3' />
    <path d='M8 12H12V8M20 8H24V12M24 20V24H20M12 24H8V20' stroke={`url(#${id}loop)`} strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' />
    <circle cx='16' cy='16' r='3.2' fill='#0f172a' stroke='#fef3c7' strokeWidth='1.5' />
    <path d='M14.6 16H17.4M16 14.6V17.4' stroke='#fef3c7' strokeWidth='1' strokeLinecap='round' />
  </>
));

export const KillerIcon = createGameIcon('KillerIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'indigo'} x2='0.85' y2='1'>
        <stop stopColor='#5354a0' />
        <stop offset='1' stopColor='#16254b' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}indigo)`} />
    <rect x='4' y='4' width='24' height='24' rx='4' fill='#fffaf0' />
    <path d='M16 4V28M4 16H28' stroke='#9aa4bf' strokeWidth='.7' />
    <rect x='16.5' y='16.5' width='11.5' height='11.5' rx='3.5' fill='#ffcd6c' />
    <path d='M8 6H24Q26 6 26 8V12Q26 14 24 14H14V24Q14 26 12 26H8Q6 26 6 24V8Q6 6 8 6Z' stroke='#3b4187' strokeWidth='1.05' strokeDasharray='1.8 1' />
    <g strokeLinecap='round' strokeLinejoin='round'>
      <path d='M11 8.6C7.7 8.4 7.6 13.5 10 13A1.4 1.4 0 1 0 8.6 11.4' stroke='#763e13' strokeWidth='1.1' />
      <path d='M20 9.5L22 8V12.2M8.2 20C8.2 17.6 12.4 17.7 11.8 20.4L8.3 24H12M20.5 19.4H24L21.7 21.7C25.6 21.2 24.1 26.8 20.3 24.1' stroke='#252c68' strokeWidth='1.55' />
    </g>
  </>
));

export const SandwichIcon = createGameIcon('SandwichIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'plate'} x2='1' y2='1'>
        <stop stopColor='#167b6c' />
        <stop offset='1' stopColor='#073c42' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}plate)`} />
    <path d='M5 21H27V22Q27 26 23 26H9Q5 26 5 22Z' fill='#f7b856' />
    <path d='M5 18H27L24 22H8Z' fill='#ff7b55' />
    <path d='M5 18Q7 16 10 18T16 18T22 18T27 18' stroke='#b8e581' strokeWidth='2.4' strokeLinecap='round' />
    <path d='M5 15V13C5 3 27 3 27 13V15Z' fill='#ffda91' />
    <path d='M12 8L11 11M16 7L15 10M20 8L19 11' stroke='#ae521e' strokeWidth='1.2' strokeLinecap='round' />
    <rect x='5' y='12' width='22' height='6' rx='1.2' fill='#fff9df' />
    <path d='M12.4 12V18M19.6 12V18' stroke='#cdab76' />
    <path d='M8 14L9 13.5V16.5M15 13.5H17L15 16.5H17M23 13.5L22 15.6H24M23.6 14.4V16.5' stroke='#163f3a' strokeWidth='.9' strokeLinecap='round' strokeLinejoin='round' />
  </>
));

export const AntiknightIcon = createGameIcon('AntiknightIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'night'} x2='.8' y2='1'>
        <stop stopColor='#216b80' />
        <stop offset='1' stopColor='#10213e' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='7' fill={`url(#${id}night)`} />
    <path d='M9 2V30M16 2V30M23 2V30M2 9H30M2 16H30M2 23H30' stroke='#a0e1e6' strokeOpacity='.26' strokeWidth='.45' />
    <path d='M20 6H26V19' stroke='#ffce7a' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round' />
    <circle cx='26' cy='20' r='2' fill='#ffce7a' />
    <path d='M8 23C8 18 15 18 14 13L10 15L7 18L4.8 15.5L10 8L10 4L14 6C21 7 23 16 21 23Z' fill='#fff5da' stroke='#112d46' strokeLinejoin='round' />
    <circle cx='11' cy='10' r='1.1' fill='#11314a' />
    <path d='M7 26H22' stroke='#ffce7a' strokeWidth='2.6' strokeLinecap='round' />
  </>
));

export const FourwindsIcon = createGameIcon('FourwindsIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'sea'} x2='0.85' y2='1'>
        <stop stopColor='#107675' />
        <stop offset='1' stopColor='#082b46' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}sea)`} />
    <circle cx='16' cy='16' r='11' fill='none' stroke='#94efe3' strokeDasharray='0.8 2.08' />
    <path d='M16 3L20 12L29 16L20 20L16 29L12 20L3 16L12 12Z' fill='#fff6db' />
    <path d='M16 3V16L12 12ZM29 16H16L20 12ZM16 29V16L20 20ZM3 16H16L12 20Z' fill='#ffbb57' />
    <circle cx='16' cy='16' r='5.5' fill='#063647' />
    <path d='M17.3 19.25V12.75L13 17.2H19' fill='none' stroke='#fff6db' strokeWidth='1.45' strokeLinecap='round' strokeLinejoin='round' />
  </>
));

// 连数数独：彩色连通笼和一条连续数字链。
export const RenbanIcon = createGameIcon('RenbanIcon', (id) => (
  <>
    <rect x='1' y='1' width='30' height='30' rx='8' fill='#10293a' />
    <g stroke='#6ee7c8' strokeWidth='1.2' fill='#1d5960'>
      <rect x='4' y='4' width='11' height='11' rx='3' />
      <rect x='16.5' y='4' width='11.5' height='11' rx='3' fill='#6d4f78' />
      <rect x='4' y='16.5' width='11' height='11.5' rx='3' fill='#81672b' />
      <rect x='16.5' y='16.5' width='11.5' height='11.5' rx='3' fill='#22526f' />
    </g>
    <path d='M7 10h18M7 22h18' stroke='#fef3c7' strokeWidth='1.5' strokeDasharray='2 2' />
    <g fill='#f8fafc' fontSize='6.5' fontWeight='800' textAnchor='middle'>
      <text x='9.5' y='13'>1</text><text x='16' y='13'>2</text><text x='22.5' y='13'>3</text>
    </g>
  </>
));

export const LighthousesIcon = createGameIcon('LighthousesIcon', (id) => (
  <>
    <defs>
      <linearGradient id={id + 'dusk'} x2='0' y2='1'>
        <stop stopColor='#11294e' />
        <stop offset='1' stopColor='#128598' />
      </linearGradient>
      <linearGradient id={id + 'beam'}>
        <stop stopColor='#fff5ab' />
        <stop offset='1' stopColor='#ffe694' stopOpacity='.15' />
      </linearGradient>
    </defs>
    <rect x='1' y='1' width='30' height='30' rx='8' fill={`url(#${id}dusk)`} />
    <path d='M12 9L29 5V15L12 11Z' fill={`url(#${id}beam)`} />
    <path d='M7 23L9 12H14L16 23Z' fill='#fff6da' />
    <path d='M7.5 20L8 17L14.4 14L15 17Z M7.5 8L11.5 4L15.5 8Z' fill='#ff7058' />
    <path d='M9 9H14V12H9Z' fill='#ffe888' />
    <path d='M7.5 12.4H15.5M5 23H17' stroke='#182d4b' strokeWidth='1.6' strokeLinecap='round' />
    <path d='M22 13V20H17Z M23 15V20H27Z' fill='#fff9e9' />
    <path d='M17 21H28L25 24H20Z' fill='#ffc667' />
    <path d='M4 25Q7 23 10 25T16 25T22 25T28 25M9 28Q12 26 15 28T21 28' stroke='#96edec' strokeWidth='1.3' strokeLinecap='round' />
  </>
));

export const BESPOKE_GAME_ICONS = {
  tetris: TetrisIcon,
  2048: Game2048Icon,
  hex2048: Hex2048Icon,
  suika: SuikaIcon,
  blockblast: BlockBlastIcon,
  colorlines: ColorLinesIcon,
  snake: SnakeIcon,
  flappy: FlappyIcon,
  minesweeper: MinesweeperIcon,
  sudoku: SudokuIcon,
  kenken: KenKenIcon,
  memory: MemoryIcon,
  puzzle15: Puzzle15Icon,
  pairlink: PairlinkIcon,
  breakout: BreakoutIcon,
  ballz: BallzIcon,
  pegball: PegballIcon,
  towerdefense: TowerDefenseIcon,
  survivor: SurvivorIcon,
  bubble: BubbleIcon,
  sokoban: SokobanIcon,
  lightsout: LightsOutIcon,
  hanoi: HanoiIcon,
  twentyfour: TwentyFourIcon,
  bulls: BullsIcon,
  nonogram: NonogramIcon,
  slitherlink: SlitherlinkIcon,
  kakuro: KakuroIcon,
  nurikabe: NurikabeIcon,
  futoshiki: FutoshikiIcon,
  mosaic: MosaicIcon,
  hitori: HitoriIcon,
  queens: QueensIcon,
  aquarium: AquariumIcon,
  takuzu: TakuzuIcon,
  tents: TentsIcon,
  starbattle: StarBattleIcon,
  skyscrapers: SkyscrapersIcon,
  akari: AkariIcon,
  battleship: BattleshipIcon,
  dominosa: DominosaIcon,
  magnets: MagnetsIcon,
  masyu: MasyuIcon,
  yajilin: YajilinIcon,
  yajikazu: YajikazuIcon,
  chocona: ChoconaIcon,
  aqre: AqreIcon,
  nurimaze: NurimazeIcon,
  fivecells: FivecellsIcon,
  sashigane: SashiganeIcon,
  mochikoro: MochikoroIcon,
  chocobanana: ChocobananaIcon,
  galaxies: GalaxiesIcon,
  fillomino: FillominoIcon,
  slant: SlantIcon,
  shikaku: ShikakuIcon,
  tatamibari: TatamibariIcon,
  shakashaka: ShakashakaIcon,
  heyawake: HeyawakeIcon,
  kurodoko: KurodokoIcon,
  yinyang: YinyangIcon,
  thermometers: ThermometersIcon,
  numberlink: NumberlinkIcon,
  tapa: TapaIcon,
  hidato: HidatoIcon,
  norinori: NorinoriIcon,
  lits: LitsIcon,
  stitches: StitchesIcon,
  countryroad: CountryRoadIcon,
  tracks: TracksIcon,
  kakurasu: KakurasuIcon,
  kropki: KropkiIcon,
  creek: CreekIcon,
  ripple: RippleIcon,
  suguru: SuguruIcon,
  nanro: NanroIcon,
  shingoki: ShingokiIcon,
  geradeweg: GeradewegIcon,
  balanceloop: BalanceLoopIcon,
  midloop: MidLoopIcon,
  doubleback: DoubleBackIcon,
  dosunfuwari: DosunfuwariIcon,
  hotaru: HotaruIcon,
  tilepaint: TilepaintIcon,
  tasquare: TasquareIcon,
  lookair: LookairIcon,
  kuroshiro: KuroshiroIcon,
  reflectlink: ReflectlinkIcon,
  kuroshuto: KuroshutoIcon,
  fillmat: FillmatIcon,
  pentominous: PentominousIcon,
  regionalyajilin: RegionalyajilinIcon,
  killer: KillerIcon,
  sandwich: SandwichIcon,
  antiknight: AntiknightIcon,
  fourwinds: FourwindsIcon,
  renban: RenbanIcon,
  lighthouses: LighthousesIcon,
  herugolf: HerugolfIcon,
  moonsun: MoonsunIcon,
  nurimisaki: NurimisakiIcon,
  corral: CorralIcon,
  easyasabc: EasyAsABCIcon,
  castlewall: CastleWallIcon,
  dbchoco: DbchocoIcon,
  aquapelago: AquapelagoIcon,
  tetrominous: TetrominousIcon,
  kurotto: KurottoIcon,
  shimaguni: ShimaguniIcon,
  nuribou: NuribouIcon,
  snakegrid: SnakegridIcon,
  compass: CompassIcon,
  undead: UndeadIcon,
  statuepark: StatueParkIcon,
  watersort: WatersortIcon,
  onestroke: OneStrokeIcon,
  triplematch: TripleMatchIcon,
  match3: Match3Icon,
  flood: FloodIcon,
  pipes: PipesIcon,
  bridges: BridgesIcon,
  wordle: WordleIcon,
  spellingbee: SpellingBeeIcon,
  yahtzee: YahtzeeIcon,
  wendao: WendaoIcon,
  gomoku: GomokuIcon,
  connect4: Connect4Icon,
  reversi: ReversiIcon,
  xiangqi: XiangqiIcon,
  rps: RpsIcon,
  landlord: LandlordIcon,
  dots: DotsIcon,
  mancala: MancalaIcon,
  slots: SlotsIcon,
  wheel: WheelIcon,
  plinko: PlinkoIcon,
  dice: DiceIcon,
  roulette: RouletteIcon,
  blackjack: BlackjackIcon,
  mines: MinesIcon,
  hilo: HiloIcon,
  crash: CrashIcon,
  scratch: ScratchIcon,
  baccarat: BaccaratIcon,
  keno: KenoIcon,
  horserace: HorseraceIcon,
  jackpot: JackpotIcon,
  dino: DinoIcon,
  klotski: KlotskiIcon,
  solitaire: SolitaireIcon,
  freecell: FreeCellIcon,
  pyramid: PyramidIcon,
  spider: SpiderIcon,
  tripeaks: TriPeaksIcon,
  golf: GolfIcon,
  acesup: AcesUpIcon,
  spire: SpireIcon,
  mahjong: MahjongIcon,
  shisen: ShisenIcon,
  pegsolitaire: PegSolitaireIcon,
  knightstour: KnightsTourIcon,
};
