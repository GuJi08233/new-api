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
import { ink, stroke } from '../art/ink';

// 青岚山「井底回灯」水墨图符：全部取自 wendao.css 的 --wd-* 变量，深浅主题自适应；减少动态效果时保留静态印记。

// 三纹石门上的三枚刻纹图符：松(pine)、月(moon)、泉(spring)。
export const RuneGlyph = ({ kind, active = false, className = '' }) => {
  const tone = active ? 'red' : 'ink';
  return (
    <svg
      className={`ql-rune-svg ${active ? 'is-active' : ''} ${className}`}
      viewBox='0 0 48 48'
      aria-hidden
    >
      <circle
        cx='24'
        cy='24'
        r='20'
        fill='none'
        style={stroke(tone, active ? 2.2 : 1.5, active ? 0.9 : 0.45)}
        strokeDasharray={active ? undefined : '3 3'}
      />
      {kind === 'pine' && (
        <g style={stroke(tone, 2.2, 0.92)}>
          <path d='M24 10 L15 22 L33 22 Z' fill='none' />
          <path d='M24 18 L13 31 L35 31 Z' fill='none' />
          <path d='M24 31 L24 39' />
          <path d='M19 39 L29 39' />
        </g>
      )}
      {kind === 'moon' && (
        <g>
          <path
            d='M29 12 C21 13 15 19 15 26 C15 33 21 38 29 36 C23 34 21 29 22 23 C23 18 25 14 29 12 Z'
            style={ink(tone, active ? 0.92 : 0.8)}
          />
          <circle cx='32' cy='18' r='1.6' style={ink(tone, 0.7)} />
          <circle cx='35' cy='24' r='1.2' style={ink(tone, 0.55)} />
        </g>
      )}
      {kind === 'spring' && (
        <g style={stroke(tone, 2.2, 0.92)} fill='none'>
          <path d='M24 10 C20 16 17 20 17 24 C17 28 20 31 24 31 C28 31 31 28 31 24 C31 20 28 16 24 10 Z' />
          <path d='M12 35 Q18 32 24 35 T36 35' />
          <path d='M15 39 Q20 37 24 39 T33 39' strokeWidth='1.6' />
        </g>
      )}
    </svg>
  );
};

// 奇遇图样：井中灯(well)、沿路明灯(lamp)、旧渠新水(reflection)。
export const QinglanMotif = ({ kind = 'well', className = '' }) => (
  <svg
    className={`ql-motif-svg is-${kind} ${className}`}
    viewBox='0 0 64 48'
    aria-hidden
  >
    {kind === 'lamp' && (
      <g>
        <path
          d='M6 12 Q32 20 58 10'
          fill='none'
          style={stroke('ink-2', 1.6, 0.7)}
        />
        {[18, 34, 48].map((x, i) => {
          const y = 16 + (i === 1 ? 2 : i === 2 ? -1 : 0);
          return (
            <g key={x}>
              <path d={`M${x} ${y} L${x} ${y + 5}`} style={stroke('ink', 1.4)} />
              <ellipse
                cx={x}
                cy={y + 12}
                rx='5.5'
                ry='7'
                style={ink('red', 0.84)}
              />
              <ellipse
                cx={x}
                cy={y + 12}
                rx='2.4'
                ry='3.8'
                style={ink('gold', 0.92)}
              />
              <path
                d={`M${x} ${y + 19} L${x} ${y + 23}`}
                style={stroke('red', 1.4, 0.85)}
              />
            </g>
          );
        })}
      </g>
    )}
    {kind === 'reflection' && (
      <g>
        <path
          d='M8 14 L56 14 L52 38 L12 38 Z'
          fill='none'
          style={stroke('ink-2', 1.8, 0.65)}
        />
        <path
          d='M14 22 Q24 18 32 22 T50 22'
          fill='none'
          style={stroke('acc-ice', 2, 0.9)}
        />
        <path
          d='M16 28 Q25 25 34 28 T49 28'
          fill='none'
          style={stroke('acc-ice', 1.8, 0.75)}
        />
        <path
          d='M18 34 Q26 32 35 34 T46 34'
          fill='none'
          style={stroke('jade', 1.8, 0.85)}
        />
        <path
          d='M45 14 C47 8 53 7 54 12 C51 14 48 15 45 14 Z'
          style={ink('jade', 0.85)}
        />
      </g>
    )}
    {kind === 'well' && (
      <g>
        <ellipse
          cx='32'
          cy='34'
          rx='18'
          ry='7'
          fill='none'
          style={stroke('ink-2', 2, 0.8)}
        />
        <path
          d='M14 34 L16 42 C24 46 40 46 48 42 L50 34'
          fill='none'
          style={stroke('ink-2', 1.8, 0.7)}
        />
        <circle cx='32' cy='24' r='9' style={ink('gold', 0.2)} />
        <ellipse cx='32' cy='24' rx='4.5' ry='6' style={ink('red', 0.85)} />
        <ellipse cx='32' cy='24' rx='2' ry='3.2' style={ink('gold', 0.95)} />
        <path d='M32 10 L32 18' style={stroke('ink', 1.4, 0.75)} />
      </g>
    )}
  </svg>
);

export const hasQinglanRune = (kind) =>
  ['pine', 'moon', 'spring'].includes(kind);
