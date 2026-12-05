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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
    category: 'classic',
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
  {
    id: 'purcarte',
    category: 'featured',
    nameKey: '琉璃雾境',
    descKey: '清透琉璃磨砂与月影流光',
    tagKey: '磨砂',
    light: {
      bg0: '#DCE7FA',
      bg1: '#F6F8FE',
      primary: '#5B52F0',
      secondary: '#0EA5E9',
      metaColor: '#DCE7FA',
      previewBg:
        'radial-gradient(circle at 18% 24%, rgba(129, 140, 248, 0.34), transparent 52%), radial-gradient(circle at 84% 22%, rgba(56, 189, 248, 0.3), transparent 50%), linear-gradient(155deg, #DCE7FA 0%, #EAE5FA 52%, #D7EFF6 100%)',
      glass: true,
    },
    dark: {
      bg0: '#090F22',
      bg1: '#121B33',
      primary: '#6354EE',
      secondary: '#38BDF8',
      metaColor: '#090F22',
      previewBg:
        'radial-gradient(ellipse 65% 45% at 50% 0%, rgba(196, 181, 253, 0.28), transparent 62%), radial-gradient(circle at 84% 78%, rgba(56, 189, 248, 0.24), transparent 50%), linear-gradient(165deg, #090F22 0%, #101833 52%, #0B1528 100%)',
      glass: true,
    },
  },
  {
    id: 'halo-academy',
    category: 'featured',
    nameKey: '蔚蓝学园',
    descKey: '清透赛璐璐学园与光环战术界面',
    tagKey: '二次元',
    light: {
      bg0: '#EAF5FE',
      bg1: '#FFFFFF',
      primary: '#0072DC',
      secondary: '#00A8C6',
      metaColor: '#EAF5FE',
      previewBg:
        'radial-gradient(circle at 85% 16%, rgba(0, 184, 212, 0.24), transparent 50%), linear-gradient(155deg, #E3F3FF 0%, #F4FAFF 52%, #E7F6FC 100%)',
      glass: false,
    },
    dark: {
      bg0: '#071120',
      bg1: '#0F1E36',
      primary: '#29B6F6',
      secondary: '#22D3EE',
      metaColor: '#071120',
      previewBg:
        'radial-gradient(ellipse 70% 50% at 84% 6%, rgba(41, 182, 246, 0.28), transparent 58%), linear-gradient(165deg, #071120 0%, #0B182E 52%, #0C1A32 100%)',
      glass: true,
    },
  },
  {
    id: 'comet-twilight',
    category: 'featured',
    nameKey: '星海黄昏',
    descKey: '逢魔时刻的星轨暮光与紫霞天际',
    tagKey: '二次元',
    light: {
      bg0: '#F7F1FA',
      bg1: '#FFFDFE',
      primary: '#D6336C',
      secondary: '#5C6BF2',
      metaColor: '#F7F1FA',
      previewBg:
        'radial-gradient(circle at 18% 15%, rgba(124, 92, 255, 0.34), transparent 58%), radial-gradient(circle at 86% 84%, rgba(244, 114, 168, 0.38), transparent 58%), linear-gradient(155deg, #F5F0FC 0%, #FBF3F8 52%, #EBF2FE 100%)',
      glass: true,
    },
    dark: {
      bg0: '#0C0A1E',
      bg1: '#161330',
      primary: '#F45B93',
      secondary: '#60A5FA',
      metaColor: '#0C0A1E',
      previewBg:
        'radial-gradient(circle at 84% 12%, rgba(244, 114, 182, 0.36), transparent 56%), radial-gradient(circle at 16% 86%, rgba(56, 189, 248, 0.32), transparent 58%), linear-gradient(165deg, #0C0A1E 0%, #19133B 55%, #0F142B 100%)',
      glass: true,
    },
  },
  {
    id: 'cyber-hud',
    category: 'featured',
    nameKey: '霓虹矩阵',
    descKey: '精密光栅网格与赛博遥测终端',
    tagKey: '光栅',
    light: {
      bg0: '#EDF3F5',
      bg1: '#F8FBFC',
      primary: '#008299',
      secondary: '#059669',
      metaColor: '#EDF3F5',
      previewBg:
        'radial-gradient(circle at 85% 15%, rgba(0, 130, 153, 0.22), transparent 55%), radial-gradient(circle at 15% 88%, rgba(5, 150, 105, 0.16), transparent 55%), linear-gradient(155deg, #E8F1F4 0%, #EDF3F5 55%, #E3EEF1 100%)',
      glass: false,
    },
    dark: {
      bg0: '#060A10',
      bg1: '#0C131E',
      primary: '#00E5FF',
      secondary: '#34D399',
      metaColor: '#060A10',
      previewBg:
        'radial-gradient(circle at 50% 0%, rgba(0, 229, 255, 0.28), transparent 62%), radial-gradient(circle at 88% 92%, rgba(52, 211, 153, 0.22), transparent 55%), linear-gradient(180deg, #060A10 0%, #09131F 60%, #05090F 100%)',
      glass: true,
    },
  },
  {
    id: 'washi-ink',
    category: 'featured',
    nameKey: '宣纸素墨',
    descKey: '温润和纸肌理与朱砂松烟墨韵',
    tagKey: '和纸',
    light: {
      bg0: '#F5F1E8',
      bg1: '#FCFBF7',
      primary: '#B83B28',
      secondary: '#3A6B58',
      metaColor: '#F5F1E8',
      previewBg:
        'linear-gradient(155deg, #FAF6EE 0%, #F5F1E8 55%, #ECE6D8 100%)',
      glass: false,
    },
    dark: {
      bg0: '#141311',
      bg1: '#1D1B18',
      primary: '#DF624B',
      secondary: '#6EAA91',
      metaColor: '#141311',
      previewBg:
        'radial-gradient(circle at 50% 0%, rgba(223, 98, 75, 0.16), transparent 65%), linear-gradient(165deg, #191714 0%, #141311 60%, #100F0D 100%)',
      glass: false,
    },
  },
  {
    id: 'industrial-ops',
    category: 'featured',
    nameKey: '精密仪器',
    descKey: '阳极金属质感与国际信号橙控制台',
    tagKey: '工业',
    light: {
      bg0: '#EAEAE4',
      bg1: '#F7F7F4',
      primary: '#D63E0B',
      secondary: '#2F5D73',
      metaColor: '#EAEAE4',
      previewBg:
        'radial-gradient(ellipse 75% 45% at 50% 0%, rgba(255, 255, 255, 0.55), transparent 65%), linear-gradient(160deg, #F0F0EB 0%, #EAEAE4 58%, #DFDFD7 100%)',
      glass: false,
    },
    dark: {
      bg0: '#111215',
      bg1: '#1A1C20',
      primary: '#FF5E24',
      secondary: '#7CA9BE',
      metaColor: '#111215',
      previewBg:
        'radial-gradient(ellipse 70% 45% at 50% 0%, rgba(255, 94, 36, 0.16), transparent 64%), linear-gradient(165deg, #17191E 0%, #111215 60%, #0C0D10 100%)',
      glass: false,
    },
  },
];

export const THEME_PRESET_MAP = Object.fromEntries(
  THEME_PRESETS.map((preset) => [preset.id, preset]),
);

export const THEME_PRESET_SET = new Set(THEME_PRESETS.map((p) => p.id));

export const groupThemePresets = (presets = THEME_PRESETS) => {
  const featured = [];
  const classic = [];

  for (const preset of presets) {
    if (preset.category === 'featured') {
      featured.push(preset);
    } else {
      classic.push(preset);
    }
  }

  const groups = [];
  if (featured.length > 0) {
    groups.push({ id: 'featured', labelKey: '特色主题', presets: featured });
  }
  if (classic.length > 0) {
    groups.push({ id: 'classic', labelKey: '经典配色', presets: classic });
  }
  return groups;
};

export const getThemeMetaColor = (presetId, actualTheme) => {
  const preset =
    THEME_PRESET_MAP[presetId] || THEME_PRESET_MAP[DEFAULT_THEME_PRESET];
  return actualTheme === 'dark'
    ? preset.dark.metaColor
    : preset.light.metaColor;
};
