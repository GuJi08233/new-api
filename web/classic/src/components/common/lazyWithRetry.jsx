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
import React, { lazy, Suspense, useState } from 'react';
import ErrorBoundary from './ErrorBoundary';

// React.lazy caches rejections. Keep the current attempt through Suspense,
// but give the next mount (retry or return visit) a fresh type on failure.
export function lazyWithRetry(loader, defaultFallback = null) {
  let Component = lazy(load);

  function load() {
    return loader().catch((error) => {
      Component = lazy(load);
      throw error;
    });
  }

  return function LazyContent({ fallback = defaultFallback, ...props }) {
    const [Current] = useState(() => Component);
    return (
      <Suspense fallback={fallback}>
        <Current {...props} />
      </Suspense>
    );
  };
}

export function lazyModal(loader) {
  const Content = lazyWithRetry(loader);
  return function LazyModal(props) {
    const { visible, onCancel, handleClose } = props;
    return (
      <ErrorBoundary
        visible={visible}
        resetKey={visible}
        onCancel={onCancel ?? handleClose}
      >
        <Content {...props} />
      </ErrorBoundary>
    );
  };
}
