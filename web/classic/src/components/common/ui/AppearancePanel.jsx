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

import React, { useCallback, useRef } from 'react';
import { Switch } from '@douyinfe/semi-ui';
import {
  Sun,
  Moon,
  Monitor,
  Check,
  RotateCcw,
  Palette,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_THEME_PRESET,
  THEME_PRESETS,
  groupThemePresets,
} from '../../../constants/themes';
import {
  useTheme,
  useActualTheme,
  useSetTheme,
  useThemePreset,
  useSetThemePreset,
  useThemeGlass,
  useSetThemeGlass,
  useResetTheme,
} from '../../../context/Theme';

const MODE_OPTIONS = [
  { key: 'light', labelKey: '浅色', Icon: Sun },
  { key: 'dark', labelKey: '深色', Icon: Moon },
  { key: 'auto', labelKey: '自动', Icon: Monitor },
];

const PRESET_GROUPS = groupThemePresets(THEME_PRESETS);
const ORDERED_PRESETS = PRESET_GROUPS.flatMap((group) => group.presets);
const PRESET_FLAT_INDEX = new Map(
  ORDERED_PRESETS.map((preset, idx) => [preset.id, idx]),
);

const AppearancePanel = ({
  variant = 'compact',
  showHeader = true,
  onModeChange,
}) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const actualTheme = useActualTheme();
  const setTheme = useSetTheme();
  const themePreset = useThemePreset() || DEFAULT_THEME_PRESET;
  const setThemePreset = useSetThemePreset();
  const themeGlass = useThemeGlass();
  const setThemeGlass = useSetThemeGlass();
  const resetTheme = useResetTheme();
  const presetButtonRefs = useRef({});

  const isExpanded = variant === 'expanded';
  const isDarkPreview = actualTheme === 'dark';
  const hasMultipleGroups = PRESET_GROUPS.length > 1;
  const isDefault =
    theme === 'auto' &&
    themePreset === DEFAULT_THEME_PRESET &&
    themeGlass !== false;

  const handleModeSelect = useCallback(
    (modeKey) => {
      if (onModeChange) {
        onModeChange(modeKey);
      } else if (setTheme) {
        setTheme(modeKey);
      }
    },
    [onModeChange, setTheme],
  );

  const handleModeKeyDown = useCallback(
    (event, currentIndex) => {
      let nextIndex = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (currentIndex + 1) % MODE_OPTIONS.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex =
          (currentIndex - 1 + MODE_OPTIONS.length) % MODE_OPTIONS.length;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        handleModeSelect(MODE_OPTIONS[nextIndex].key);
      }
    },
    [handleModeSelect],
  );

  const handlePresetKeyDown = useCallback(
    (event, groupIndex, itemIndex) => {
      const cols = isExpanded ? 4 : 2;
      const total = ORDERED_PRESETS.length;
      if (total === 0) return;

      const currentGroup = PRESET_GROUPS[groupIndex];
      const currentPreset = currentGroup?.presets[itemIndex];
      if (!currentPreset) return;

      const flatIndex = PRESET_FLAT_INDEX.get(currentPreset.id) ?? 0;
      let nextPreset = null;

      if (event.key === 'ArrowRight') {
        nextPreset = ORDERED_PRESETS[(flatIndex + 1) % total];
      } else if (event.key === 'ArrowLeft') {
        nextPreset = ORDERED_PRESETS[(flatIndex - 1 + total) % total];
      } else if (event.key === 'ArrowDown') {
        const row = Math.floor(itemIndex / cols);
        const col = itemIndex % cols;
        const groupLen = currentGroup.presets.length;
        const lastRow = Math.floor((groupLen - 1) / cols);
        if (row < lastRow) {
          nextPreset =
            currentGroup.presets[
              Math.min((row + 1) * cols + col, groupLen - 1)
            ];
        } else {
          const nextGroup =
            PRESET_GROUPS[(groupIndex + 1) % PRESET_GROUPS.length];
          nextPreset =
            nextGroup.presets[Math.min(col, nextGroup.presets.length - 1)];
        }
      } else if (event.key === 'ArrowUp') {
        const row = Math.floor(itemIndex / cols);
        const col = itemIndex % cols;
        if (row > 0) {
          nextPreset = currentGroup.presets[(row - 1) * cols + col];
        } else {
          const prevGroup =
            PRESET_GROUPS[
              (groupIndex - 1 + PRESET_GROUPS.length) % PRESET_GROUPS.length
            ];
          const prevLen = prevGroup.presets.length;
          const prevLastRow = Math.floor((prevLen - 1) / cols);
          nextPreset =
            prevGroup.presets[Math.min(prevLastRow * cols + col, prevLen - 1)];
        }
      }

      if (nextPreset && setThemePreset) {
        event.preventDefault();
        setThemePreset(nextPreset.id);
        presetButtonRefs.current[nextPreset.id]?.focus();
      }
    },
    [isExpanded, setThemePreset],
  );

  const resetButton = !isDefault ? (
    <button
      type='button'
      onClick={() => resetTheme && resetTheme()}
      className='inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-semi-color-text-2 hover:text-semi-color-text-0 hover:bg-semi-color-fill-1 transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-semi-color-primary'
      style={{
        boxShadow: 'none',
      }}
    >
      <RotateCcw size={12} />
      <span>{t('恢复默认')}</span>
    </button>
  ) : null;

  return (
    <div
      className={isExpanded ? 'flex flex-col gap-5' : 'flex flex-col gap-3.5'}
    >
      {showHeader && (
        <div className='flex items-center justify-between gap-2 pb-2.5 border-b border-semi-color-border'>
          <div className='flex items-center gap-2 min-w-0'>
            <span
              className='w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0 bg-semi-color-primary-light-default'
              style={{ color: 'var(--na-accent-text)' }}
            >
              <Palette size={14} />
            </span>
            <span className='text-sm font-semibold text-semi-color-text-0 truncate'>
              {t('外观与主题')}
            </span>
          </div>
          {resetButton}
        </div>
      )}

      {/* Color Mode Segmented Control */}
      <div className='flex flex-col gap-1.5'>
        <div className='flex items-center justify-between gap-2'>
          <span className='text-xs font-medium text-semi-color-text-2'>
            {t('颜色模式')}
          </span>
          {!showHeader && resetButton}
        </div>

        <div
          role='radiogroup'
          aria-label={t('颜色模式')}
          className='grid grid-cols-3 gap-1 p-1 rounded-xl bg-semi-color-fill-0 border border-semi-color-border'
        >
          {MODE_OPTIONS.map(({ key, labelKey, Icon }, index) => {
            const isSelected = theme === key;
            return (
              <button
                key={key}
                type='button'
                role='radio'
                aria-checked={isSelected}
                onClick={() => handleModeSelect(key)}
                onKeyDown={(e) => handleModeKeyDown(e, index)}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs transition-all duration-150 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-semi-color-primary ${
                  isSelected
                    ? 'bg-semi-color-bg-1 font-semibold shadow-sm'
                    : 'text-semi-color-text-2 hover:text-semi-color-text-0 hover:bg-semi-color-fill-1 font-medium'
                }`}
                style={
                  isSelected
                    ? {
                        color: 'var(--na-accent-text)',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.08)',
                      }
                    : undefined
                }
              >
                <Icon size={14} strokeWidth={isSelected ? 2.2 : 1.9} />
                <span className='truncate'>{t(labelKey)}</span>
              </button>
            );
          })}
        </div>

        {theme === 'auto' && (
          <div className='text-[11px] text-semi-color-text-2 px-0.5'>
            {t('当前跟随系统')}：
            {actualTheme === 'dark' ? t('深色') : t('浅色')}
          </div>
        )}
      </div>

      {/* Theme Presets Grid */}
      <div className='flex flex-col gap-2'>
        <span className='text-xs font-medium text-semi-color-text-2'>
          {t('主题配色')}
        </span>

        <div
          role='radiogroup'
          aria-label={t('主题配色')}
          className={isExpanded ? 'flex flex-col gap-4' : 'flex flex-col gap-3'}
        >
          {PRESET_GROUPS.map((group, groupIndex) => {
            const groupLabel =
              group.id === 'featured' ? t('特色主题') : t('经典配色');

            return (
              <div key={group.id} className='flex flex-col gap-2'>
                {hasMultipleGroups && (
                  <div className='flex items-center justify-between gap-2 px-0.5'>
                    <div className='flex items-center gap-1.5 min-w-0'>
                      {group.id === 'featured' && (
                        <Sparkles
                          size={12}
                          className='flex-shrink-0'
                          style={{ color: 'var(--na-accent-text)' }}
                        />
                      )}
                      <span className='text-[11px] font-semibold tracking-wide text-semi-color-text-2 truncate'>
                        {groupLabel}
                      </span>
                    </div>
                    <span className='na-tabular-nums text-[10px] font-medium text-semi-color-text-3'>
                      {group.presets.length}
                    </span>
                  </div>
                )}

                <div
                  className={
                    isExpanded
                      ? 'grid grid-cols-2 sm:grid-cols-4 gap-3'
                      : 'grid grid-cols-2 gap-2'
                  }
                >
                  {group.presets.map((preset, itemIndex) => {
                    const isSelected = themePreset === preset.id;
                    const palette = isDarkPreview ? preset.dark : preset.light;
                    const hasGlassSwatch =
                      Boolean(palette.glass) && themeGlass !== false;
                    const neutralBar = isDarkPreview
                      ? 'rgba(255, 255, 255, 0.22)'
                      : 'rgba(15, 23, 42, 0.16)';
                    const hairline = isDarkPreview
                      ? 'rgba(255, 255, 255, 0.10)'
                      : 'rgba(15, 23, 42, 0.08)';
                    const surfaceBg = hasGlassSwatch
                      ? isDarkPreview
                        ? 'rgba(15, 23, 42, 0.54)'
                        : 'rgba(255, 255, 255, 0.64)'
                      : palette.bg1;
                    const surfaceBorder = hasGlassSwatch
                      ? isDarkPreview
                        ? 'rgba(255, 255, 255, 0.22)'
                        : 'rgba(255, 255, 255, 0.70)'
                      : hairline;
                    const glassBlur = hasGlassSwatch ? 'blur(4px)' : undefined;
                    const glassRim = hasGlassSwatch
                      ? isDarkPreview
                        ? 'inset 0 1px 0 rgba(255, 255, 255, 0.18)'
                        : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)'
                      : undefined;

                    return (
                      <button
                        key={preset.id}
                        ref={(el) => {
                          if (el) {
                            presetButtonRefs.current[preset.id] = el;
                          } else {
                            delete presetButtonRefs.current[preset.id];
                          }
                        }}
                        type='button'
                        role='radio'
                        aria-checked={isSelected}
                        onClick={() =>
                          setThemePreset && setThemePreset(preset.id)
                        }
                        onKeyDown={(e) =>
                          handlePresetKeyDown(e, groupIndex, itemIndex)
                        }
                        className={`group relative flex flex-col text-left rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-semi-color-primary ${
                          isExpanded ? 'p-2.5 gap-2' : 'p-2 gap-1.5'
                        } ${
                          isSelected
                            ? 'border-semi-color-primary bg-semi-color-primary-light-default'
                            : 'border-semi-color-border bg-semi-color-bg-1 hover:border-semi-color-primary'
                        }`}
                        style={
                          isSelected
                            ? {
                                boxShadow:
                                  '0 0 0 2px rgba(var(--na-primary-rgb), 0.22)',
                              }
                            : undefined
                        }
                      >
                        {/* Mini-App Preview Swatch */}
                        <div
                          aria-hidden='true'
                          className={`relative w-full overflow-hidden rounded-lg flex flex-col ${
                            isExpanded ? 'h-14' : 'h-11'
                          }`}
                          style={{
                            background: palette.previewBg || palette.bg0,
                            border: `1px solid ${hairline}`,
                          }}
                        >
                          {/* Mini Header Strip */}
                          <div
                            className='flex items-center justify-between px-1.5 flex-shrink-0'
                            style={{
                              height: isExpanded ? 13 : 11,
                              backgroundColor: surfaceBg,
                              borderBottom: `1px solid ${surfaceBorder}`,
                              backdropFilter: glassBlur,
                              WebkitBackdropFilter: glassBlur,
                            }}
                          >
                            <div className='flex items-center gap-1'>
                              <span
                                className='rounded-full'
                                style={{
                                  width: 5,
                                  height: 5,
                                  backgroundColor: palette.primary,
                                }}
                              />
                              <span
                                className='rounded-full'
                                style={{
                                  width: 5,
                                  height: 5,
                                  backgroundColor: palette.secondary,
                                }}
                              />
                            </div>
                            <span
                              className='rounded-full'
                              style={{
                                width: isExpanded ? 16 : 12,
                                height: 3,
                                backgroundColor: neutralBar,
                              }}
                            />
                          </div>

                          {/* Mini Sidebar + Content Card */}
                          <div className='flex-1 flex gap-1 p-1 min-h-0'>
                            {/* Mini Sidebar Rail */}
                            <div
                              className='flex flex-col gap-0.5 p-0.5 rounded'
                              style={{
                                width: '26%',
                                backgroundColor: surfaceBg,
                                border: `1px solid ${surfaceBorder}`,
                                backdropFilter: glassBlur,
                                WebkitBackdropFilter: glassBlur,
                                boxShadow: glassRim,
                              }}
                            >
                              <span
                                className='rounded-full'
                                style={{
                                  width: '85%',
                                  height: 3,
                                  backgroundColor: palette.primary,
                                }}
                              />
                              <span
                                className='rounded-full'
                                style={{
                                  width: '65%',
                                  height: 2,
                                  backgroundColor: neutralBar,
                                }}
                              />
                            </div>

                            {/* Mini Content Card */}
                            <div
                              className='flex-1 flex flex-col justify-between p-1 rounded'
                              style={{
                                backgroundColor: surfaceBg,
                                border: `1px solid ${surfaceBorder}`,
                                backdropFilter: glassBlur,
                                WebkitBackdropFilter: glassBlur,
                                boxShadow: glassRim,
                              }}
                            >
                              <div className='flex flex-col gap-0.5'>
                                <span
                                  className='rounded-full'
                                  style={{
                                    width: '58%',
                                    height: 3,
                                    backgroundColor: palette.primary,
                                    opacity: 0.9,
                                  }}
                                />
                                <span
                                  className='rounded-full'
                                  style={{
                                    width: '84%',
                                    height: 2,
                                    backgroundColor: neutralBar,
                                  }}
                                />
                              </div>
                              <div className='flex items-center gap-1'>
                                <span
                                  className='rounded-full'
                                  style={{
                                    width: isExpanded ? 16 : 12,
                                    height: 4,
                                    backgroundColor: palette.primary,
                                  }}
                                />
                                <span
                                  className='rounded-full'
                                  style={{
                                    width: isExpanded ? 8 : 6,
                                    height: 4,
                                    backgroundColor: palette.secondary,
                                  }}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Optional Theme Material/Style Badge */}
                          {preset.tagKey && (
                            <span
                              className='absolute right-1 bottom-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold leading-none tracking-tight'
                              style={{
                                backgroundColor: isDarkPreview
                                  ? 'rgba(9, 13, 24, 0.74)'
                                  : 'rgba(255, 255, 255, 0.88)',
                                color: isDarkPreview ? '#F8FAFC' : '#0F172A',
                                border: `1px solid ${
                                  isDarkPreview
                                    ? 'rgba(255, 255, 255, 0.16)'
                                    : 'rgba(15, 23, 42, 0.10)'
                                }`,
                                backdropFilter: hasGlassSwatch
                                  ? 'blur(6px)'
                                  : undefined,
                                WebkitBackdropFilter: hasGlassSwatch
                                  ? 'blur(6px)'
                                  : undefined,
                              }}
                            >
                              <span
                                className='w-1.5 h-1.5 rounded-full flex-shrink-0'
                                style={{ backgroundColor: palette.primary }}
                              />
                              <span>{t(preset.tagKey)}</span>
                            </span>
                          )}
                        </div>

                        {/* Theme Label Row */}
                        <div className='flex items-center justify-between gap-1.5 w-full min-w-0'>
                          <span
                            className={`text-xs truncate ${
                              isSelected
                                ? 'font-semibold'
                                : 'font-medium text-semi-color-text-0'
                            }`}
                            style={
                              isSelected
                                ? { color: 'var(--na-accent-text)' }
                                : undefined
                            }
                          >
                            {t(preset.nameKey)}
                          </span>

                          {isSelected ? (
                            <span
                              className='w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0'
                              style={{
                                backgroundColor: 'var(--semi-color-primary)',
                                color: 'var(--na-on-primary, #FFFFFF)',
                              }}
                            >
                              <Check size={10} strokeWidth={3} />
                            </span>
                          ) : (
                            <span className='flex items-center gap-0.5 flex-shrink-0'>
                              <span
                                className='w-2 h-2 rounded-full'
                                style={{ backgroundColor: palette.primary }}
                              />
                              <span
                                className='w-2 h-2 rounded-full'
                                style={{ backgroundColor: palette.secondary }}
                              />
                            </span>
                          )}
                        </div>

                        {isExpanded && preset.descKey && (
                          <span className='text-[11px] leading-snug text-semi-color-text-2 line-clamp-2'>
                            {t(preset.descKey)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Glassmorphism Effect Toggle */}
      <div className='flex items-center justify-between gap-3 pt-2.5 border-t border-semi-color-border'>
        <div className='flex items-center gap-2 min-w-0'>
          <Sparkles
            size={14}
            className='flex-shrink-0'
            style={{ color: 'var(--na-accent-text)' }}
          />
          <span className='text-xs font-medium text-semi-color-text-0 truncate'>
            {t('磨砂玻璃效果')}
          </span>
        </div>
        <Switch
          size='small'
          checked={themeGlass !== false}
          onChange={(checked) => setThemeGlass && setThemeGlass(checked)}
          aria-label={t('磨砂玻璃效果')}
        />
      </div>
    </div>
  );
};

export default AppearancePanel;
