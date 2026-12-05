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

export const DEFAULT_THEME_PRESET = 'classic';

export const THEME_PRESETS = [
  {
    id: 'classic',
    nameKey: '晴空蓝',
    descKey: '清透经典的现代蓝调',
    light: {
      bg0: '#F5F7FB',
      bg1: '#FFFFFF',
      primary: '#2563EB',
      secondary: '#0EA5E9',
      metaColor: '#F5F7FB',
    },
    dark: {
      bg0: '#0B101B',
      bg1: '#121927',
      primary: '#3B82F6',
      secondary: '#38BDF8',
      metaColor: '#0B101B',
    },
  },
  {
    id: 'ocean',
    nameKey: '深海青',
    descKey: '深邃清澈的海洋青蓝',
    light: {
      bg0: '#EFF7FA',
      bg1: '#FFFFFF',
      primary: '#0369A1',
      secondary: '#0891B2',
      metaColor: '#EFF7FA',
    },
    dark: {
      bg0: '#06131C',
      bg1: '#0C1E2B',
      primary: '#0284C7',
      secondary: '#22D3EE',
      metaColor: '#06131C',
    },
  },
  {
    id: 'emerald',
    nameKey: '翡翠林',
    descKey: '沉稳通透的森林翡翠',
    light: {
      bg0: '#F1F8F5',
      bg1: '#FFFFFF',
      primary: '#047857',
      secondary: '#0D9488',
      metaColor: '#F1F8F5',
    },
    dark: {
      bg0: '#06140F',
      bg1: '#0D1F18',
      primary: '#059669',
      secondary: '#2DD4BF',
      metaColor: '#06140F',
    },
  },
  {
    id: 'amber',
    nameKey: '琥珀暖阳',
    descKey: '温润柔和的暖纸琥珀',
    light: {
      bg0: '#FAF6F0',
      bg1: '#FFFDF9',
      primary: '#B45309',
      secondary: '#C2410C',
      metaColor: '#FAF6F0',
    },
    dark: {
      bg0: '#14100C',
      bg1: '#1E1813',
      primary: '#F59E0B',
      secondary: '#FB923C',
      metaColor: '#14100C',
    },
  },
  {
    id: 'violet',
    nameKey: '星云紫',
    descKey: '富有未来感的星云紫罗兰',
    light: {
      bg0: '#F6F3FC',
      bg1: '#FFFFFF',
      primary: '#6D28D9',
      secondary: '#9333EA',
      metaColor: '#F6F3FC',
    },
    dark: {
      bg0: '#0E0B1A',
      bg1: '#171229',
      primary: '#7C3AED',
      secondary: '#C084FC',
      metaColor: '#0E0B1A',
    },
  },
  {
    id: 'rose',
    nameKey: '樱落绯',
    descKey: '细腻优雅的绯红樱粉',
    light: {
      bg0: '#FCF3F6',
      bg1: '#FFFCFD',
      primary: '#BE123C',
      secondary: '#DB2777',
      metaColor: '#FCF3F6',
    },
    dark: {
      bg0: '#160B10',
      bg1: '#221219',
      primary: '#E11D48',
      secondary: '#F472B6',
      metaColor: '#160B10',
    },
  },
  {
    id: 'graphite',
    nameKey: '曜石极简',
    descKey: '克制凌厉的黑白曜石',
    light: {
      bg0: '#F4F4F5',
      bg1: '#FFFFFF',
      primary: '#18181B',
      secondary: '#52525B',
      metaColor: '#F4F4F5',
    },
    dark: {
      bg0: '#09090B',
      bg1: '#121215',
      primary: '#F4F4F5',
      secondary: '#A1A1AA',
      metaColor: '#09090B',
    },
  },
  {
    id: 'nord',
    nameKey: '极光冰蓝',
    descKey: '低眩光护眼的北欧冰蓝',
    light: {
      bg0: '#ECEFF4',
      bg1: '#F8FAFC',
      primary: '#3B6998',
      secondary: '#4C8B9E',
      metaColor: '#ECEFF4',
    },
    dark: {
      bg0: '#1D222C',
      bg1: '#252C38',
      primary: '#88C0D0',
      secondary: '#81A1C1',
      metaColor: '#1D222C',
    },
  },
];

export const THEME_PRESET_MAP = Object.fromEntries(
  THEME_PRESETS.map((preset) => [preset.id, preset]),
);

export const THEME_PRESET_SET = new Set(THEME_PRESETS.map((p) => p.id));

export const getThemeMetaColor = (presetId, actualTheme) => {
  const preset =
    THEME_PRESET_MAP[presetId] || THEME_PRESET_MAP[DEFAULT_THEME_PRESET];
  return actualTheme === 'dark'
    ? preset.dark.metaColor
    : preset.light.metaColor;
};
