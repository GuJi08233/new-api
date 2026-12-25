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
import { mock } from 'bun:test';
import * as realReactI18next from 'react-i18next';

// Bun shares module mocks across test files. Keep the UI exports consistent
// when rendering routes, the channel drawer and the risk dialog together.
const t = (key, vars) =>
  typeof key === 'string' && vars && typeof vars === 'object'
    ? key.replace(/\{\{(\w+)\}\}/g, (_, name) =>
        String(vars[name] ?? `{{${name}}}`),
      )
    : key;
const fallbackI18n = {
  language: 'zh-CN',
  resolvedLanguage: 'zh-CN',
  changeLanguage: async () => {},
};
mock.module('react-i18next', () => ({
  ...realReactI18next,
  useTranslation: (...args) => {
    const ctx = React.useContext(realReactI18next.I18nContext);
    if (ctx?.i18n) {
      return realReactI18next.useTranslation(...args);
    }
    return { t, i18n: fallbackI18n, ready: true };
  },
  withTranslation: () => (Component) => (props) => (
    <Component {...props} t={t} i18n={fallbackI18n} />
  ),
}));
let values;
export const formApi = {
  getValues: () => values,
  getValue: (key) => values[key],
  setValues: (data) => {
    values = { ...data };
  },
  setValue: (key, value) => {
    values[key] = value;
  },
  reset: () => {
    values = {};
  },
};
function Form({ getFormApi, children, onSubmit }) {
  getFormApi(formApi);
  return <form onSubmit={onSubmit}>{children()}</form>;
}
const Field = ({ extraText }) => <div>{extraText}</div>;
Object.assign(Form, {
  Input: Field,
  Switch: Field,
  InputNumber: Field,
  Upload: Field,
  Select: Field,
  TextArea: Field,
});
const Collapse = ({ children }) => children;
Collapse.Panel = 'div';
globalThis[
  Symbol.for(`wendao.test.mockSuperset:${require.resolve('@douyinfe/semi-ui')}`)
] = false;
mock.module('@douyinfe/semi-ui', () => ({
  SideSheet: 'sheet',
  Space: 'div',
  Spin: 'progress',
  Button: 'button',
  Typography: { Title: 'h3', Text: 'span' },
  Checkbox: 'checkbox',
  Banner: 'div',
  Modal: ({ children, footer, ...props }) => (
    <modal {...props}>
      {children}
      {footer}
    </modal>
  ),
  ImagePreview: 'div',
  Card: 'div',
  Tag: 'span',
  Avatar: 'div',
  Form,
  Row: 'div',
  Col: 'div',
  Highlight: 'span',
  Input: 'input',
  Tooltip: 'div',
  Collapse,
  Dropdown: 'div',
  Empty: 'empty',
}));
