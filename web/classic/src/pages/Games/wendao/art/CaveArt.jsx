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
import { WENDAO_ART } from '../../common/gameArt';
import { ink, scatter, stroke } from './ink';

// 洞府图：山崖上开出的一座洞府，支持 5 套仙府洞天画境主题(qinglan / chixia / beiming / wanyao / guixu)。
// 里面从左到右是静室(蒲团与香炉)、灵泉(山石与泉池)、丹室(丹炉)与器室(剑架)。还没开辟的屋子只画一层淡影，开辟了的
// 点亮；等级越高，洞口飘出的灵雾越多。

const THEME_PALETTES = {
  qinglan: {
    skyTop: '#d7ece5',
    skyMid: '#eef6f1',
    skyBot: '#f5f2e8',
    tint: '#2d7a64',
    tintOpacity: 0.12,
    ridgeFar: '#7fa89b',
    ridgeNear: '#4d776a',
    accent: '#3d8f72',
    wisp: '#dff5ec',
    celestial: '#f7f2dc',
  },
  chixia: {
    skyTop: '#f3c1a2',
    skyMid: '#f8dbc0',
    skyBot: '#f5ead8',
    tint: '#c94c2c',
    tintOpacity: 0.18,
    ridgeFar: '#b56752',
    ridgeNear: '#7d3a2c',
    accent: '#e06733',
    wisp: '#ffd7b3',
    celestial: '#e35b36',
  },
  beiming: {
    skyTop: '#bfd4e8',
    skyMid: '#deebf5',
    skyBot: '#eef4f8',
    tint: '#3c6e9c',
    tintOpacity: 0.16,
    ridgeFar: '#7596b8',
    ridgeNear: '#456382',
    accent: '#5ea1d4',
    wisp: '#eef7ff',
    celestial: '#f4f9ff',
  },
  wanyao: {
    skyTop: '#b7dec7',
    skyMid: '#d5edd9',
    skyBot: '#edf4e5',
    tint: '#246b4c',
    tintOpacity: 0.18,
    ridgeFar: '#4c8266',
    ridgeNear: '#2b5541',
    accent: '#59c28a',
    wisp: '#c7f7d8',
    celestial: '#c9f5c1',
  },
  guixu: {
    skyTop: '#24203b',
    skyMid: '#3a325c',
    skyBot: '#564c7a',
    tint: '#5d47a8',
    tintOpacity: 0.28,
    ridgeFar: '#483f70',
    ridgeNear: '#2a2445',
    accent: '#e3bd68',
    wisp: '#d6cbff',
    celestial: '#f3d88b',
  },
};

const SNOW_FLAKES = scatter(14, 17, 380, 96);
const FIREFLIES = scatter(10, 41, 380, 118);
const STARS = scatter(18, 73, 390, 74);
const EMBERS = scatter(9, 29, 380, 108);

const Faint = ({ lit, children }) => (
  <g style={{ opacity: lit ? 1 : 0.22, transition: 'opacity .6s' }}>
    {children}
  </g>
);

const Quiet = ({ lit }) => (
  <Faint lit={lit}>
    <ellipse cx='92' cy='142' rx='17' ry='5' style={ink('robe-brown', 0.85)} />
    <ellipse cx='92' cy='140' rx='13' ry='3.4' style={ink('robe-red', 0.7)} />
    <path d='M118 142 L118 132 L130 132 L130 142 Z' style={ink('ink-2')} />
    <path d='M116 132 L132 132' style={stroke('ink', 2)} />
    {lit && (
      <g className='wd-cave-smoke'>
        <path
          d='M124 130 Q119 120 125 112 Q131 104 125 94'
          style={stroke('ink-3', 1.4, 0.6)}
        />
        <path d='M126 128 Q132 118 127 108' style={stroke('ink-3', 1, 0.45)} />
      </g>
    )}
  </Faint>
);

const Spring = ({ lit }) => (
  <Faint lit={lit}>
    <path
      d='M136 146 Q134 130 144 122 Q148 108 160 110 Q172 110 174 124 Q180 134 175 146 Z'
      style={ink('mtn-3', 0.9)}
    />
    <path d='M150 112 Q156 108 162 112' style={stroke('ink-3', 1.2, 0.7)} />
    <path
      d='M170 112 Q182 114 184 126 L186 140'
      style={stroke('acc-ice', 2.6, 0.85)}
    />
    <ellipse cx='188' cy='144' rx='24' ry='6' style={ink('acc-ice', 0.55)} />
    {lit && (
      <g className='wd-cave-ripple'>
        <ellipse
          cx='188'
          cy='144'
          rx='11'
          ry='2.8'
          style={stroke('paper', 1.2, 0.8)}
        />
        <ellipse
          cx='188'
          cy='144'
          rx='18'
          ry='4.4'
          style={stroke('paper', 1, 0.5)}
        />
      </g>
    )}
  </Faint>
);

const Furnace = ({ lit }) => (
  <Faint lit={lit}>
    {lit && (
      <g className='wd-cave-fire'>
        <path
          d='M232 146 Q236 134 240 142 Q244 130 248 142 Q252 134 256 146 Z'
          style={ink('acc-fire', 0.85)}
        />
      </g>
    )}
    <path d='M228 146 L232 132 M256 146 L252 132' style={stroke('ink', 2.2)} />
    <path
      d='M226 112 Q244 104 262 112 L258 132 Q244 138 230 132 Z'
      style={ink('mtn-3')}
    />
    <path d='M228 112 L260 112' style={stroke('ink', 2.4)} />
    <path d='M238 104 Q244 98 250 104' style={stroke('ink', 2)} />
    <circle
      cx='244'
      cy='122'
      r='3.4'
      style={ink('acc-fire', lit ? 0.9 : 0.3)}
    />
  </Faint>
);

const Forge = ({ lit }) => (
  <Faint lit={lit}>
    <path
      d='M296 146 L296 104 M334 146 L334 104'
      style={stroke('robe-brown', 3)}
    />
    <path
      d='M292 110 L338 110 M292 126 L338 126'
      style={stroke('robe-brown', 2.4)}
    />
    {[304, 315, 326].map((x, i) => (
      <g key={x}>
        <path
          d={`M${x} 100 L${x} 136`}
          style={stroke(lit ? 'acc-ice' : 'ink-3', 2.2, lit ? 0.95 : 0.6)}
        />
        <path d={`M${x - 4} 128 L${x + 4} 128`} style={stroke('ink', 2)} />
        {lit && i === 1 && (
          <circle
            className='wd-cave-glint'
            cx={x}
            cy={104}
            r='2.4'
            style={ink('paper')}
          />
        )}
      </g>
    ))}
  </Faint>
);

const ThemeBackdrop = ({ theme, palette }) => {
  const skyId = `wd-cave-sky-${theme}`;
  const washId = `wd-cave-wash-${theme}`;
  return (
    <>
      <defs>
        <linearGradient id={skyId} x1='0' y1='0' x2='0' y2='1'>
          <stop offset='0%' stopColor={palette.skyTop} />
          <stop offset='56%' stopColor={palette.skyMid} />
          <stop offset='100%' stopColor={palette.skyBot} />
        </linearGradient>
        <linearGradient id={washId} x1='0' y1='0' x2='0' y2='1'>
          <stop
            offset='0%'
            stopColor={palette.tint}
            stopOpacity={palette.tintOpacity * 1.35}
          />
          <stop
            offset='58%'
            stopColor={palette.tint}
            stopOpacity={palette.tintOpacity * 0.65}
          />
          <stop offset='100%' stopColor={palette.tint} stopOpacity='0.04' />
        </linearGradient>
      </defs>
      <rect width='400' height='170' fill={`url(#${skyId})`} />
      {/* 远山剪影 */}
      <path
        d='M0 170 L0 74 Q58 34 114 48 Q168 18 228 38 Q286 14 342 40 Q374 50 400 62 L400 170 Z'
        fill={palette.ridgeFar}
        fillOpacity='0.34'
      />
      <path
        d='M0 170 L0 64 Q44 32 86 38 Q128 12 178 22 Q226 6 266 24 Q316 12 356 34 Q384 44 400 60 L400 170 Z'
        fill={palette.ridgeNear}
        fillOpacity='0.52'
      />
    </>
  );
};

const ThemeAtmosphere = ({ theme, palette }) => {
  const washId = `wd-cave-wash-${theme}`;
  return (
    <g className='wd-cave-theme-overlay' data-testid={`cave-art-fx-${theme}`}>
      <rect width='400' height='170' fill={`url(#${washId})`} />
      {theme === 'qinglan' && (
        <>
          <circle
            cx='332'
            cy='34'
            r='16'
            fill={palette.celestial}
            fillOpacity='0.52'
          />
          <path
            d='M20 44 Q95 30 175 40 Q255 50 340 36'
            fill='none'
            stroke={palette.wisp}
            strokeWidth='6'
            strokeLinecap='round'
            strokeOpacity='0.38'
          />
        </>
      )}
      {theme === 'chixia' && (
        <>
          <circle
            cx='316'
            cy='36'
            r='20'
            fill={palette.celestial}
            fillOpacity='0.48'
          />
          <circle cx='316' cy='36' r='12' fill='#ffd29d' fillOpacity='0.65' />
          <path
            d='M0 54 Q110 26 218 42 Q310 54 400 32'
            fill='none'
            stroke='#ffbe8a'
            strokeWidth='5'
            strokeLinecap='round'
            strokeOpacity='0.36'
          />
          {EMBERS.map((p, i) => (
            <circle
              key={i}
              className='wd-cave-wisp'
              cx={12 + p.x}
              cy={18 + p.y}
              r={1.3 + p.r * 1.4}
              fill='#ffb469'
              fillOpacity='0.78'
              style={{ animationDelay: `${(i % 5) * 0.8}s` }}
            />
          ))}
        </>
      )}
      {theme === 'beiming' && (
        <>
          <path
            d='M330 22 A13 13 0 1 0 344 38 A10 10 0 1 1 330 22 Z'
            fill={palette.celestial}
            fillOpacity='0.82'
          />
          <path
            d='M42 40 Q88 26 132 38 M232 28 Q272 18 314 34'
            fill='none'
            stroke='#f5fbff'
            strokeWidth='2.2'
            strokeLinecap='round'
            strokeOpacity='0.6'
          />
          {SNOW_FLAKES.map((p, i) => (
            <circle
              key={i}
              className='wd-cave-snow'
              cx={10 + p.x}
              cy={8 + p.y}
              r={1.1 + p.r * 1.5}
              fill='#f4fbff'
              fillOpacity='0.82'
              style={{ animationDelay: `${(i % 6) * 0.7}s` }}
            />
          ))}
        </>
      )}
      {theme === 'wanyao' && (
        <>
          <circle
            cx='74'
            cy='32'
            r='15'
            fill={palette.celestial}
            fillOpacity='0.44'
          />
          <path
            d='M18 156 L22 104 M28 156 L26 112 M372 156 L368 106 M382 156 L380 116'
            fill='none'
            stroke={palette.ridgeNear}
            strokeWidth='2.6'
            strokeLinecap='round'
            strokeOpacity='0.58'
          />
          {FIREFLIES.map((p, i) => (
            <circle
              key={i}
              className='wd-cave-glint'
              cx={12 + p.x}
              cy={20 + p.y}
              r={1.4 + p.r * 1.6}
              fill='#98f5be'
              fillOpacity='0.85'
              style={{ animationDelay: `${(i % 5) * 0.55}s` }}
            />
          ))}
        </>
      )}
      {theme === 'guixu' && (
        <>
          <circle
            cx='200'
            cy='34'
            r='22'
            fill='none'
            stroke={palette.celestial}
            strokeWidth='1.3'
            strokeOpacity='0.65'
            strokeDasharray='4 3'
          />
          <circle
            cx='200'
            cy='34'
            r='11'
            fill='#261f42'
            stroke={palette.celestial}
            strokeWidth='1.6'
            strokeOpacity='0.82'
          />
          <path
            d='M62 28 L108 42 L152 24 M250 22 L298 38 L348 20'
            fill='none'
            stroke={palette.celestial}
            strokeWidth='0.8'
            strokeOpacity='0.42'
          />
          {STARS.map((p, i) => (
            <circle
              key={i}
              className='wd-cave-glint'
              cx={6 + p.x}
              cy={6 + p.y}
              r={0.9 + p.r * 1.3}
              fill={i % 3 === 0 ? '#f7dfa0' : '#e6e0ff'}
              fillOpacity='0.88'
              style={{ animationDelay: `${(i % 7) * 0.4}s` }}
            />
          ))}
        </>
      )}
    </g>
  );
};

const CaveArt = React.memo(function CaveArt({
  levels = {},
  theme = 'qinglan',
}) {
  const activeTheme = THEME_PALETTES[theme] ? theme : 'qinglan';
  const palette = THEME_PALETTES[activeTheme];
  const total = Object.values(levels).reduce((sum, n) => sum + (n || 0), 0);
  const wisps = Math.min(Math.ceil(total / 5), 6);
  const rooms = [
    { key: 'quiet', x: 18, w: 94, lit: levels.quiet > 0 },
    { key: 'spring', x: 118, w: 106, lit: levels.spring > 0 },
    { key: 'furnace', x: 230, w: 86, lit: levels.furnace > 0 },
    { key: 'forge', x: 320, w: 66, lit: levels.forge > 0 },
  ];
  return (
    <svg
      className={`wd-cave-art has-art is-theme-${activeTheme}`}
      data-testid='cave-art-svg'
      data-theme={activeTheme}
      viewBox='0 0 400 170'
      role='img'
      aria-hidden='true'
      preserveAspectRatio='xMidYMid slice'
    >
      <ThemeBackdrop theme={activeTheme} palette={palette} />
      <Quiet lit={levels.quiet > 0} />
      <Spring lit={levels.spring > 0} />
      <Furnace lit={levels.furnace > 0} />
      <Forge lit={levels.forge > 0} />
      <image
        className='wd-art-img wd-cave-art-img'
        href={WENDAO_ART.cave}
        x='0'
        y='0'
        width='400'
        height='170'
        preserveAspectRatio='xMidYMid slice'
      />
      <ThemeAtmosphere theme={activeTheme} palette={palette} />
      {rooms.map((room) =>
        room.lit ? (
          <ellipse
            key={room.key}
            className='wd-cave-glint'
            cx={room.x + room.w / 2}
            cy='148'
            rx={room.w * 0.34}
            ry='8'
            fill={palette.accent}
            fillOpacity='0.26'
          />
        ) : (
          <rect
            key={room.key}
            x={room.x}
            y='54'
            width={room.w}
            height='116'
            rx='12'
            style={ink('paper', 0.42)}
          />
        ),
      )}
      {Array.from({ length: wisps }, (_, i) => (
        <path
          key={i}
          className='wd-cave-wisp'
          style={{
            fill: 'none',
            stroke: palette.wisp,
            strokeWidth: 3,
            strokeLinecap: 'round',
            strokeOpacity: 0.72,
            animationDelay: `${i * 0.9}s`,
          }}
          d={`M${90 + i * 44} 52 Q${100 + i * 44} 40 ${92 + i * 44} 28 Q${86 + i * 44} 18 ${98 + i * 44} 8`}
        />
      ))}
    </svg>
  );
});

export default CaveArt;
