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

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  DEFAULT_THEME_PRESET,
  THEME_PRESET_SET,
  getThemeMetaColor,
} from '../../constants/themes';

const STORAGE_KEYS = {
  MODE: 'theme-mode',
  PRESET: 'theme-preset',
  GLASS: 'theme-glass',
};

const VALID_MODES = new Set(['light', 'dark', 'auto']);

const readStorage = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorage = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore private mode / quota errors
  }
};

const normalizeMode = (value) => (VALID_MODES.has(value) ? value : 'auto');

const normalizePreset = (value) =>
  THEME_PRESET_SET.has(value) ? value : DEFAULT_THEME_PRESET;

const normalizeGlass = (value) => value !== 'false';

const getSystemTheme = (query) => {
  try {
    return query?.matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

const ThemeContext = createContext(null);
export const useTheme = () => useContext(ThemeContext);

const ActualThemeContext = createContext(null);
export const useActualTheme = () => useContext(ActualThemeContext);

const SetThemeContext = createContext(null);
export const useSetTheme = () => useContext(SetThemeContext);

const ThemePresetContext = createContext(DEFAULT_THEME_PRESET);
export const useThemePreset = () => useContext(ThemePresetContext);

const SetThemePresetContext = createContext(null);
export const useSetThemePreset = () => useContext(SetThemePresetContext);

const ThemeGlassContext = createContext(true);
export const useThemeGlass = () => useContext(ThemeGlassContext);

const SetThemeGlassContext = createContext(null);
export const useSetThemeGlass = () => useContext(SetThemeGlassContext);

const ResetThemeContext = createContext(null);
export const useResetTheme = () => useContext(ResetThemeContext);

export const ThemeProvider = ({ children }) => {
  const [theme, _setTheme] = useState(() =>
    normalizeMode(readStorage(STORAGE_KEYS.MODE)),
  );
  const [mediaQuery] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.matchMedia?.('(prefers-color-scheme: dark)');
    } catch {
      return null;
    }
  });
  const [systemTheme, setSystemTheme] = useState(() =>
    getSystemTheme(mediaQuery),
  );
  const [themePreset, _setThemePreset] = useState(() =>
    normalizePreset(readStorage(STORAGE_KEYS.PRESET)),
  );
  const [themeGlass, _setThemeGlass] = useState(() =>
    normalizeGlass(readStorage(STORAGE_KEYS.GLASS)),
  );

  const hasMountedRef = useRef(false);
  const transitionTimerRef = useRef(null);

  const actualTheme = theme === 'auto' ? systemTheme : theme;

  const triggerThemeTransition = useCallback(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
    }
    transitionTimerRef.current = window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
      transitionTimerRef.current = null;
    }, 240);
  }, []);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  // 监听系统主题变化
  useEffect(() => {
    if (!mediaQuery) return;
    const handleSystemThemeChange = (e) => {
      setSystemTheme(getSystemTheme(e));
    };
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleSystemThemeChange);
      return () =>
        mediaQuery.removeEventListener('change', handleSystemThemeChange);
    }
    mediaQuery.addListener?.(handleSystemThemeChange);
    return () => mediaQuery.removeListener?.(handleSystemThemeChange);
  }, [mediaQuery]);

  // 跨标签页同步主题设置
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorage = (e) => {
      if (e.key === STORAGE_KEYS.MODE) {
        _setTheme(normalizeMode(e.newValue));
      } else if (e.key === STORAGE_KEYS.PRESET) {
        _setThemePreset(normalizePreset(e.newValue));
      } else if (e.key === STORAGE_KEYS.GLASS) {
        _setThemeGlass(normalizeGlass(e.newValue));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // 应用主题到DOM。用 layout effect：子组件(如 K 线图)在自己的 effect 里读 CSS 变量取颜色，
  // 普通 effect 子先父后，属性还没换就读到旧主题的颜色。
  useLayoutEffect(() => {
    const root = document.documentElement;
    const body = document.body;

    if (hasMountedRef.current) {
      triggerThemeTransition();
    } else {
      hasMountedRef.current = true;
    }

    root.dataset.themePreset = themePreset;
    root.dataset.themeGlass = themeGlass ? 'on' : 'off';
    root.style.colorScheme = actualTheme;

    if (actualTheme === 'dark') {
      body.setAttribute('theme-mode', 'dark');
      root.classList.add('dark');
    } else {
      body.removeAttribute('theme-mode');
      root.classList.remove('dark');
    }

    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute(
        'content',
        getThemeMetaColor(themePreset, actualTheme),
      );
    }
  }, [actualTheme, themePreset, themeGlass, triggerThemeTransition]);

  const setTheme = useCallback((newTheme) => {
    let themeValue;

    if (typeof newTheme === 'boolean') {
      // 向后兼容原有的 boolean 参数
      themeValue = newTheme ? 'dark' : 'light';
    } else if (typeof newTheme === 'string') {
      themeValue = normalizeMode(newTheme);
    } else {
      themeValue = 'auto';
    }

    _setTheme(themeValue);
    writeStorage(STORAGE_KEYS.MODE, themeValue);
  }, []);

  const setThemePreset = useCallback((nextPreset) => {
    const normalized = normalizePreset(nextPreset);
    _setThemePreset(normalized);
    writeStorage(STORAGE_KEYS.PRESET, normalized);
  }, []);

  const setThemeGlass = useCallback((enabled) => {
    const nextValue = Boolean(enabled);
    _setThemeGlass(nextValue);
    writeStorage(STORAGE_KEYS.GLASS, String(nextValue));
  }, []);

  const resetTheme = useCallback(() => {
    _setTheme('auto');
    _setThemePreset(DEFAULT_THEME_PRESET);
    _setThemeGlass(true);
    writeStorage(STORAGE_KEYS.MODE, 'auto');
    writeStorage(STORAGE_KEYS.PRESET, DEFAULT_THEME_PRESET);
    writeStorage(STORAGE_KEYS.GLASS, 'true');
  }, []);

  return (
    <ResetThemeContext.Provider value={resetTheme}>
      <SetThemeGlassContext.Provider value={setThemeGlass}>
        <ThemeGlassContext.Provider value={themeGlass}>
          <SetThemePresetContext.Provider value={setThemePreset}>
            <ThemePresetContext.Provider value={themePreset}>
              <SetThemeContext.Provider value={setTheme}>
                <ActualThemeContext.Provider value={actualTheme}>
                  <ThemeContext.Provider value={theme}>
                    {children}
                  </ThemeContext.Provider>
                </ActualThemeContext.Provider>
              </SetThemeContext.Provider>
            </ThemePresetContext.Provider>
          </SetThemePresetContext.Provider>
        </ThemeGlassContext.Provider>
      </SetThemeGlassContext.Provider>
    </ResetThemeContext.Provider>
  );
};
