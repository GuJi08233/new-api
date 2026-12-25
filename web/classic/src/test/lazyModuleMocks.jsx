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

// Bun shares module mocks across test files. Keep the UI exports consistent
// when rendering routes, the channel drawer and the risk dialog together.
const t = (key) => key;
mock.module('react-i18next', () => ({
  useTranslation: () => ({ t }),
  withTranslation: () => (Component) => (props) => (
    <Component {...props} t={t} />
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
