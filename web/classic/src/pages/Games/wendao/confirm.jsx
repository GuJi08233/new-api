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
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';

// 问道手机壳内使用的确认弹窗上下文：壳内挂载在 .wd-phone-portals 中，壳外自动回退到 Semi Modal.confirm。
// 作为无壳内依赖的叶子模块，可安全被 common/GameShop.jsx 与各子模块直接引用。
export const WendaoConfirmContext = createContext(null);

export const WendaoConfirmProvider = ({
  getContainer,
  onOpenChange,
  cancelRef,
  children,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const [pending, setPending] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const pendingRef = useRef(null);
  const submittingRef = useRef(false);
  const dialogRef = useRef(null);
  const lastFocusRef = useRef(null);

  const isOpen = Boolean(pending);
  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  const open = useCallback((options = {}) => {
    return new Promise((resolve) => {
      const stale = pendingRef.current;
      if (stale) {
        pendingRef.current = null;
        submittingRef.current = false;
        try {
          stale.options?.onCancel?.();
        } catch (error) {
          console.error(error);
        }
        stale.resolve(false);
      }
      if (typeof document !== 'undefined') {
        lastFocusRef.current = document.activeElement || null;
      }
      submittingRef.current = false;
      setSubmitting(false);
      const next = { options, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  const handleCancel = useCallback(() => {
    const current = pendingRef.current;
    if (!current || submittingRef.current) return false;
    pendingRef.current = null;
    setPending(null);
    try {
      current.options?.onCancel?.();
    } catch (error) {
      console.error(error);
    }
    current.resolve(false);
    return true;
  }, []);

  const handleOk = useCallback(async () => {
    const current = pendingRef.current;
    if (!current || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await current.options?.onOk?.();
      if (pendingRef.current === current) {
        pendingRef.current = null;
        submittingRef.current = false;
        setPending(null);
        setSubmitting(false);
        current.resolve(true);
      }
    } catch (error) {
      if (pendingRef.current === current) {
        submittingRef.current = false;
        setSubmitting(false);
      }
      console.error(error);
    }
  }, []);

  useEffect(() => {
    if (!cancelRef) return undefined;
    cancelRef.current = handleCancel;
    return () => {
      if (cancelRef.current === handleCancel) {
        cancelRef.current = null;
      }
    };
  }, [cancelRef, handleCancel]);

  useEffect(() => {
    if (!isOpen) return undefined;
    dialogRef.current?.focus?.();
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      handleCancel();
    };
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('keydown', onKeyDown, true);
    }
    return () => {
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('keydown', onKeyDown, true);
      }
      const prev = lastFocusRef.current;
      lastFocusRef.current = null;
      if (prev && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [isOpen, handleCancel]);

  useEffect(
    () => () => {
      submittingRef.current = false;
      const current = pendingRef.current;
      if (current) {
        pendingRef.current = null;
        current.resolve(false);
      }
    },
    [],
  );

  let dialogNode = null;
  if (pending) {
    const { title, content, okText, cancelText, okType } = pending.options;
    const dialog = (
      <div
        className='wd-confirm-backdrop'
        onClick={(event) => {
          if (event.target === event.currentTarget) handleCancel();
        }}
      >
        <div
          ref={dialogRef}
          className='wd-confirm-card'
          role='alertdialog'
          aria-modal={true}
          aria-labelledby={title ? titleId : undefined}
          tabIndex={-1}
          data-testid='wendao-confirm-dialog'
        >
          {title && (
            <h3 id={titleId} className='wd-confirm-title'>
              {title}
            </h3>
          )}
          {content && <div className='wd-confirm-body'>{content}</div>}
          <div className='wd-confirm-actions'>
            <button
              type='button'
              className='wd-confirm-btn is-cancel'
              data-testid='wendao-confirm-cancel'
              disabled={submitting}
              onClick={handleCancel}
            >
              {cancelText || t('取消')}
            </button>
            <button
              type='button'
              className={`wd-confirm-btn is-ok ${okType === 'danger' ? 'is-danger' : ''}`}
              data-testid='wendao-confirm-ok'
              disabled={submitting}
              aria-busy={submitting || undefined}
              onClick={handleOk}
            >
              {okText || t('确定')}
            </button>
          </div>
        </div>
      </div>
    );
    const container =
      typeof getContainer === 'function' ? getContainer() : getContainer;
    dialogNode =
      typeof Element !== 'undefined' && container instanceof Element
        ? createPortal(dialog, container)
        : dialog;
  }

  return (
    <WendaoConfirmContext.Provider value={open}>
      {children}
      {dialogNode}
    </WendaoConfirmContext.Provider>
  );
};

export function useWendaoConfirm() {
  const open = useContext(WendaoConfirmContext);
  return useCallback(
    (options = {}) => {
      if (open) return open(options);
      return new Promise((resolve) => {
        Modal.confirm({
          ...options,
          onOk: () => {
            const result = options?.onOk?.();
            if (result && typeof result.then === 'function') {
              return result.then((value) => {
                resolve(true);
                return value;
              });
            }
            resolve(true);
            return result;
          },
          onCancel: () => {
            options?.onCancel?.();
            resolve(false);
          },
        });
      });
    },
    [open],
  );
}
