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
import { Empty, Button, Modal } from '@douyinfe/semi-ui';
import {
  IllustrationFailure,
  IllustrationFailureDark,
} from '@douyinfe/semi-illustrations';
import { withTranslation } from 'react-i18next';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  componentDidUpdate(prevProps, prevState) {
    if (
      prevState.hasError &&
      this.props.visible !== false &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.retry();
    }
  }

  retry = () => this.setState({ hasError: false });

  render() {
    if (this.state.hasError) {
      const { t, inline, onCancel, visible } = this.props;
      if (onCancel) {
        return (
          <Modal
            visible={visible}
            title={t('加载失败')}
            onCancel={onCancel}
            cancelText={t('取消')}
            okText={t('重试')}
            onOk={this.retry}
          />
        );
      }
      if (inline) {
        return (
          <div
            role='alert'
            className='flex items-center justify-center gap-2 p-4'
          >
            {t('加载失败')}
            <Button onClick={this.retry}>{t('重试')}</Button>
          </div>
        );
      }
      return (
        <div className='flex flex-col justify-center items-center h-screen p-8'>
          <Empty
            image={<IllustrationFailure style={{ width: 250, height: 250 }} />}
            darkModeImage={
              <IllustrationFailureDark style={{ width: 250, height: 250 }} />
            }
            description={t('页面渲染出错，请刷新页面重试')}
          />
          <Button onClick={this.retry}>{t('重试')}</Button>
          <Button
            theme='solid'
            type='primary'
            style={{ marginTop: 16 }}
            onClick={() => window.location.reload()}
          >
            {t('刷新页面')}
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default withTranslation()(ErrorBoundary);
