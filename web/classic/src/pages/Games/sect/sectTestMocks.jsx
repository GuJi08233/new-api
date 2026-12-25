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

export const SEMI_KEYS = [
  'Avatar',
  'Badge',
  'Banner',
  'Button',
  'Card',
  'Checkbox',
  'Collapse',
  'ConfigProvider',
  'Divider',
  'Dropdown',
  'Empty',
  'Input',
  'InputNumber',
  'Modal',
  'Pagination',
  'Popover',
  'Progress',
  'Radio',
  'RadioGroup',
  'Select',
  'Spin',
  'Switch',
  'TabPane',
  'Table',
  'Tabs',
  'Tag',
  'Toast',
  'Tooltip',
  'Typography',
];

export function createSemiMock() {
  const Select = ({ children, value, onChange, optionList }) => (
    <select
      value={value ?? ''}
      onChange={(e) => onChange?.(e.target.value)}
      data-options={optionList?.length ?? 0}
    >
      {children}
    </select>
  );
  Select.Option = ({ children, value }) => (
    <option value={value}>{children}</option>
  );
  const Dropdown = ({ children }) => <>{children}</>;
  Dropdown.Menu = ({ children }) => <div>{children}</div>;
  Dropdown.Item = ({ children, onClick }) => (
    <button type='button' onClick={onClick}>
      {children}
    </button>
  );
  const Collapse = ({ children }) => <div>{children}</div>;
  Collapse.Panel = ({ children }) => <div>{children}</div>;
  const TabPane = ({ children }) => <div>{children}</div>;
  const Tabs = ({ children }) => <div>{children}</div>;
  Tabs.TabPane = TabPane;
  const Radio = ({ children, value }) => (
    <label>
      <input type='radio' value={value} readOnly />
      {children}
    </label>
  );
  const RadioGroup = ({ children }) => <div>{children}</div>;
  Radio.Group = RadioGroup;

  return {
    Avatar: () => null,
    Badge: ({ children }) => <span>{children}</span>,
    Banner: ({ description, children }) => (
      <div>
        {description}
        {children}
      </div>
    ),
    Button: ({ children, onClick, disabled, ...props }) => (
      <button
        type='button'
        aria-label={props['aria-label']}
        aria-disabled={Boolean(disabled)}
        aria-pressed={props['aria-pressed']}
        data-testid={props['data-testid']}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </button>
    ),
    Card: ({ children }) => <div>{children}</div>,
    Checkbox: ({ children, checked, disabled, onChange }) => (
      <label>
        <input
          type='checkbox'
          checked={checked}
          disabled={disabled}
          onChange={(e) =>
            onChange?.({ target: { checked: e.target.checked } })
          }
        />
        {children}
      </label>
    ),
    Collapse,
    ConfigProvider: ({ children }) => <>{children}</>,
    Divider: () => null,
    Dropdown,
    Empty: ({ title, children }) => (
      <div>
        <div>{title}</div>
        {children}
      </div>
    ),
    Input: ({ value, onChange, ...props }) => (
      <input
        value={value}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        onChange={(e) => onChange?.(e.target.value)}
      />
    ),
    InputNumber: ({ value, onChange }) => (
      <input
        type='number'
        value={value}
        onChange={(e) => onChange?.(Number(e.target.value))}
      />
    ),
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: () => null,
    Popover: ({ children }) => <>{children}</>,
    Progress: () => null,
    Radio,
    RadioGroup,
    Select,
    Spin: ({ children }) => <div data-testid='semi-spin'>{children}</div>,
    Switch: ({ checked, onChange }) => (
      <input
        type='checkbox'
        checked={Boolean(checked)}
        onChange={(e) => onChange?.(e.target.checked)}
      />
    ),
    TabPane,
    Table: () => null,
    Tabs,
    Tag: ({ children }) => <span>{children}</span>,
    Toast: {
      info: () => {},
      error: () => {},
      warning: () => {},
      success: () => {},
    },
    Tooltip: ({ children }) => <>{children}</>,
    Typography: {
      Text: ({ children }) => <span>{children}</span>,
      Title: ({ children }) => <h3>{children}</h3>,
      Paragraph: ({ children }) => <p>{children}</p>,
    },
  };
}

export function mockSectDependencies() {
  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  mock.module('../common/sound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));
}
