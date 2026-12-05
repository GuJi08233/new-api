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
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@douyinfe/semi-ui';
import { Sun, Moon, Monitor } from 'lucide-react';
import AppearancePanel from '../../common/ui/AppearancePanel';

const MODE_ICON_MAP = {
  light: Sun,
  dark: Moon,
  auto: Monitor,
};

const VIEWPORT_MARGIN = 12;
const DESKTOP_PANEL_WIDTH = 332;
const MOBILE_PANEL_MAX_WIDTH = 348;
const PANEL_OFFSET = 8;

const ThemeToggle = ({ theme, onThemeToggle, isMobile, t }) => {
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const ModeIcon = MODE_ICON_MAP[theme] || Monitor;

  const updatePanelPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const isNarrow = isMobile || viewportWidth < 640;
    const maxAllowedWidth = Math.max(240, viewportWidth - VIEWPORT_MARGIN * 2);
    const width = isNarrow
      ? Math.min(MOBILE_PANEL_MAX_WIDTH, maxAllowedWidth)
      : Math.min(DESKTOP_PANEL_WIDTH, maxAllowedWidth);

    const rawLeft = isNarrow ? (viewportWidth - width) / 2 : rect.right - width;
    const left = Math.round(
      Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, viewportWidth - width - VIEWPORT_MARGIN),
      ),
    );
    const top = Math.round(rect.bottom + PANEL_OFFSET);
    const maxHeight = Math.max(200, viewportHeight - top - VIEWPORT_MARGIN);

    setPanelPos({ top, left, width, maxHeight });
  }, [isMobile]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelPosition();
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event) => {
      const target = event.target;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.querySelector('button')?.focus();
      }
    };

    const handleViewportChange = () => {
      updatePanelPosition();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('scroll', handleViewportChange, { passive: true });

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange);
    };
  }, [open, updatePanelPosition]);

  const handleToggle = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  const popoverPortal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role='dialog'
            aria-label={t('外观与主题')}
            className='semi-popover'
            style={{
              position: 'fixed',
              top: panelPos ? panelPos.top : 64,
              left: panelPos ? panelPos.left : VIEWPORT_MARGIN,
              width: panelPos ? panelPos.width : DESKTOP_PANEL_WIDTH,
              maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
              zIndex: 1060,
              visibility: panelPos ? 'visible' : 'hidden',
            }}
          >
            <div
              className='semi-popover-content na-appearance-popover p-3.5 overflow-y-auto'
              style={{
                maxHeight: panelPos ? panelPos.maxHeight : 'calc(100vh - 80px)',
              }}
            >
              <AppearancePanel variant='compact' onModeChange={onThemeToggle} />
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <span ref={triggerRef} className='inline-flex'>
      <Button
        onClick={handleToggle}
        aria-label={t('外观与主题')}
        aria-expanded={open}
        aria-haspopup='dialog'
        theme='borderless'
        type='tertiary'
        className={
          open
            ? 'inline-flex items-center justify-center !h-8 !px-2.5 !py-0 !rounded-full !border !border-semi-color-primary !bg-semi-color-primary-light-default transition-all duration-150'
            : 'na-icon-btn !h-8 !px-2.5 !py-0'
        }
        style={
          open
            ? {
                color: 'var(--na-accent-text)',
                boxShadow: '0 0 0 2px rgba(var(--na-primary-rgb), 0.16)',
              }
            : undefined
        }
      >
        <span className='inline-flex items-center gap-1.5'>
          <ModeIcon size={16} />
          <span
            aria-hidden='true'
            className='w-2 h-2 rounded-full flex-shrink-0 transition-colors duration-200'
            style={{
              backgroundColor: 'var(--semi-color-primary)',
              boxShadow: '0 0 0 2px var(--semi-color-bg-1)',
            }}
          />
        </span>
      </Button>
      {popoverPortal}
    </span>
  );
};

export default ThemeToggle;
