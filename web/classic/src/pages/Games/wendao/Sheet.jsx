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
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoState } from './context';
import { useModalFocus } from './useModalFocus';

// 维护已打开的抽屉栈，保证 Escape 总是只关闭最顶层抽屉。
const openSheetEntries = [];

export const PhoneSheet = ({
  open,
  title,
  headerExtra = null,
  onClose,
  fullHeight = false,
  footer = null,
  testId = 'wendao-sheet',
  sheetId = '',
  zIndex = 100,
  className = '',
  children,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const shell = useWendaoState();
  const panel = useContext(WendaoPanelContext);
  const visible = Boolean(open) && (panel?.isActive ?? true);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [, setPortalTick] = useState(0);

  const host = shell?.portalContainer?.();
  const canPortal = typeof Element !== 'undefined' && host instanceof Element;
  const dialogRef = useModalFocus(visible, zIndex, canPortal);

  // 卡片在 Portal 内，舞台的滚动容器无法定位。只由目标抽屉消费这次跳转。
  const focus = visible && sheetId ? shell?.focus : null;
  const clearFocus = shell?.clearFocus;
  useLayoutEffect(() => {
    if (!focus?.sheetAnchor || focus.sheetId !== sheetId) return;
    const card = dialogRef.current?.getElementsByClassName(
      focus.sheetAnchor,
    )[0];
    card?.scrollIntoView({ block: 'start' });
    clearFocus?.();
  }, [focus, sheetId, dialogRef, clearFocus]);

  useLayoutEffect(() => {
    if (!visible || canPortal) return;
    const mounted = shell?.portalContainer?.();
    if (typeof Element !== 'undefined' && mounted instanceof Element) {
      setPortalTick((n) => n + 1);
    }
  }, [visible, canPortal, shell]);

  useEffect(() => {
    if (!visible || canPortal) return;
    const mounted = shell?.portalContainer?.();
    if (typeof Element !== 'undefined' && mounted instanceof Element) {
      setPortalTick((n) => n + 1);
    }
  }, [visible, canPortal, shell]);

  const registerBackHandler = shell?.registerBackHandler;
  const isStackManaged = Boolean(
    shell?.sheetStack?.some((item) => item.id === sheetId),
  );

  useEffect(() => {
    if (!visible) return undefined;
    if (registerBackHandler && !isStackManaged) {
      return registerBackHandler(() => onCloseRef.current?.(), zIndex);
    }
    if (registerBackHandler && isStackManaged) {
      return undefined;
    }
    const entry = {
      close: () => onCloseRef.current?.(),
    };
    openSheetEntries.push(entry);
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (openSheetEntries[openSheetEntries.length - 1] !== entry) return;
      event.preventDefault();
      entry.close();
    };
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('keydown', onKeyDown);
    }
    return () => {
      const idx = openSheetEntries.lastIndexOf(entry);
      if (idx >= 0) openSheetEntries.splice(idx, 1);
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('keydown', onKeyDown);
      }
    };
  }, [visible, registerBackHandler, isStackManaged, zIndex]);

  if (!visible) return null;

  const sheetNode = (
    <div
      className='wd-sheet-layer'
      style={{ zIndex }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`wd-sheet-panel ${fullHeight ? 'is-full' : ''} ${className}`.trim()}
        role='dialog'
        aria-modal={true}
        aria-labelledby={title ? titleId : undefined}
        data-testid={testId}
        data-sheet-id={sheetId || undefined}
      >
        <div className='wd-sheet-handle' aria-hidden />
        <header className='wd-sheet-header'>
          <div id={titleId} className='wd-sheet-title'>
            {title}
          </div>
          {headerExtra && <div className='wd-sheet-extra'>{headerExtra}</div>}
          <button
            type='button'
            className='wd-sheet-close'
            data-testid='wendao-sheet-close'
            aria-label={t('关闭')}
            onClick={onClose}
          >
            <X size={16} aria-hidden />
          </button>
        </header>
        <div className='wd-sheet-body'>{children}</div>
        {footer && <footer className='wd-sheet-footer'>{footer}</footer>}
      </div>
    </div>
  );

  if (canPortal) {
    return createPortal(sheetNode, host);
  }
  return sheetNode;
};

// 全屏沉浸式浮层：用于实时斗法、回合擂台、剧情对白与初入仙途，经 Portal 挂入 .wd-phone-portals 并保留全部 React Context。
export const PhoneOverlay = ({
  open,
  lockCombat = false,
  onBack = null,
  zIndex = 40,
  className = '',
  testId = 'wendao-immersive-overlay',
  ariaLabel,
  children,
}) => {
  const shell = useWendaoState();
  const panel = useContext(WendaoPanelContext);
  const visible = Boolean(open) && (panel?.isActive ?? true);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const [, setPortalTick] = useState(0);

  const host = shell?.portalContainer?.();
  const canPortal = typeof Element !== 'undefined' && host instanceof Element;
  const dialogRef = useModalFocus(visible, zIndex, canPortal);

  useLayoutEffect(() => {
    if (!visible || canPortal) return;
    const mounted = shell?.portalContainer?.();
    if (typeof Element !== 'undefined' && mounted instanceof Element) {
      setPortalTick((n) => n + 1);
    }
  }, [visible, canPortal, shell]);

  useEffect(() => {
    if (!visible || canPortal) return;
    const mounted = shell?.portalContainer?.();
    if (typeof Element !== 'undefined' && mounted instanceof Element) {
      setPortalTick((n) => n + 1);
    }
  }, [visible, canPortal, shell]);

  const setCombatLock = shell?.setCombatLock;
  useEffect(() => {
    if (!visible || !lockCombat || !setCombatLock) return undefined;
    setCombatLock(true);
    return () => setCombatLock(false);
  }, [visible, lockCombat, setCombatLock]);

  const registerBackHandler = shell?.registerBackHandler;
  const hasOnBack = typeof onBack === 'function';
  useEffect(() => {
    if (!visible || !hasOnBack || !registerBackHandler) return undefined;
    return registerBackHandler(() => onBackRef.current?.(), zIndex);
  }, [visible, hasOnBack, registerBackHandler, zIndex]);

  if (!visible) return null;

  const overlayNode = (
    <div
      ref={dialogRef}
      role='dialog'
      aria-modal={true}
      aria-label={ariaLabel}
      tabIndex={-1}
      className={`wd-immersive-overlay ${className}`.trim()}
      style={zIndex !== 40 ? { zIndex } : undefined}
      data-testid={testId}
    >
      {children}
    </div>
  );

  if (canPortal) {
    return createPortal(overlayNode, host);
  }
  return overlayNode;
};

export default PhoneSheet;
