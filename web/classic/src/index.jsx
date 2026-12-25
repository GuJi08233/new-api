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
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import { UserProvider } from './context/User';
import 'react-toastify/dist/ReactToastify.css';
import { StatusProvider } from './context/Status';
import { ThemeProvider } from './context/Theme';
import PageLayout from './components/layout/PageLayout';
import i18n, { i18nReady, retryInitialLanguage } from './i18n/i18n';
import './styles/themes.css';
import './styles/themes/purcarte.css';
import './styles/themes/halo-academy.css';
import './styles/themes/comet-twilight.css';
import './styles/themes/cyber-hud.css';
import './styles/themes/washi-ink.css';
import './styles/themes/industrial-ops.css';
import './styles/beautify.css';
import { LocaleProvider } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import zh_CN from '@douyinfe/semi-ui/lib/es/locale/source/zh_CN';
import zh_TW from '@douyinfe/semi-ui/lib/es/locale/source/zh_TW';
import en_GB from '@douyinfe/semi-ui/lib/es/locale/source/en_GB';
import fr from '@douyinfe/semi-ui/lib/es/locale/source/fr';
import ru_RU from '@douyinfe/semi-ui/lib/es/locale/source/ru_RU';
import ja_JP from '@douyinfe/semi-ui/lib/es/locale/source/ja_JP';
import vi_VN from '@douyinfe/semi-ui/lib/es/locale/source/vi_VN';

// 欢迎信息（二次开发者未经允许不准将此移除）
// Welcome message (Do not remove this without permission from the original developer)
if (typeof window !== 'undefined') {
  console.log(
    '%cWE ❤ NEWAPI%c Github: https://github.com/QuantumNous/new-api',
    'color: #10b981; font-weight: bold; font-size: 24px;',
    'color: inherit; font-size: 14px;',
  );
}

// Semi 组件内置文案（分页、日期选择、空状态、确认按钮等）的语言包，按 i18n 的语言代码对应
const semiLocales = {
  'zh-CN': zh_CN,
  'zh-TW': zh_TW,
  en: en_GB,
  fr,
  ru: ru_RU,
  ja: ja_JP,
  vi: vi_VN,
};

function SemiLocaleWrapper({ children }) {
  const { i18n } = useTranslation();
  const semiLocale = semiLocales[i18n.resolvedLanguage] || zh_CN;
  return <LocaleProvider locale={semiLocale}>{children}</LocaleProvider>;
}

// initialization

const root = ReactDOM.createRoot(document.getElementById('root'));
const renderApp = () => {
  root.render(
    <React.StrictMode>
      <StatusProvider>
        <UserProvider>
          <BrowserRouter useTransitions={false}>
            <ThemeProvider>
              <SemiLocaleWrapper>
                <PageLayout />
              </SemiLocaleWrapper>
            </ThemeProvider>
          </BrowserRouter>
        </UserProvider>
      </StatusProvider>
    </React.StrictMode>,
  );
};

const renderLanguageRetry = () => {
  root.render(
    <button
      type='button'
      onClick={() =>
        retryInitialLanguage().then(renderApp, renderLanguageRetry)
      }
    >
      {i18n.t('加载失败')} · {i18n.t('重试')}
    </button>,
  );
};

i18nReady.then(renderApp, renderLanguageRetry);
