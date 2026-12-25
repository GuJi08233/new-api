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
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = createInstance();
let SectTextProvider;
let Outposts;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: 'span',
    Badge: 'span',
    Banner: 'div',
    Button: ({ children, disabled, ...rest }) =>
      React.createElement(
        'button',
        { disabled, 'aria-disabled': String(Boolean(disabled)), ...rest },
        children,
      ),
    Card: 'div',
    Checkbox: 'input',
    Collapse: 'div',
    ConfigProvider: 'div',
    Divider: 'hr',
    Dropdown: 'div',
    Empty: 'div',
    Input: 'input',
    InputNumber: 'input',
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: 'div',
    Popover: 'div',
    Progress: 'progress',
    Radio: 'input',
    RadioGroup: 'div',
    Select: 'select',
    Spin: 'div',
    Switch: 'input',
    TabPane: 'div',
    Table: 'table',
    Tabs: 'div',
    Tag: 'span',
    Toast: {},
    Tooltip: ({ children }) => children,
    Typography: {},
  }));
  ({ SectTextProvider } = await import('./parts'));
  ({ default: Outposts } = await import('./Outposts'));
});

function renderOutpost(hall, region, hallNeed = 3) {
  const sect = {
    buildings: [{ key: 'hall', level: hall }],
    disciples: [],
    res: { stone: 10000 },
  };
  const outposts = {
    hall_need: hallNeed,
    regions: [{ built: false, cost: { stone: 6000 }, ...region }],
  };
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SectTextProvider>
        <Outposts sect={sect} outposts={outposts} busy={false} />
      </SectTextProvider>
    </I18nextProvider>,
  );
}

describe('归墟海下院', () => {
  test.each([
    [4, false, true],
    [4, true, true],
    [5, false, true],
    [5, true, false],
  ])('主殿 %i 级，退潮礁滩已过 %p，禁用建造 %p', (hall, reached, disabled) => {
    const html = renderOutpost(hall, { region: 5, build_hall: 5, reached });
    expect(html).toContain('主殿 5 级后可建一座下院');
    expect(html).toContain(reached ? '建起下院' : '尚未到达');
    expect(html).toContain(`aria-disabled="${disabled}"`);
    expect(html.includes('退潮礁滩')).toBe(!reached);
    expect(html).not.toContain('任意节点');
  });
});

test('未指定地域门槛时沿用全局主殿等级', () => {
  const region = { region: 1, reached: true };
  const html = renderOutpost(3, region, 4);
  expect(html).toContain('主殿 4 级后可建一座下院');
  expect(html).toContain('aria-disabled="true"');
  expect(renderOutpost(4, region, 4)).toContain('aria-disabled="false"');
});

test('下院视图字段缺失时仍能挂载折叠的顾问，产率不显示非数值', () => {
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SectTextProvider>
        <Outposts
          sect={{ founded: true }}
          outposts={{
            total: { stone: 'bad', herb: Infinity },
            regions: [
              null,
              { region: 1, built: true, members: 'bad', rate: { ore: NaN } },
            ],
          }}
        />
      </SectTextProvider>
    </I18nextProvider>,
  );
  expect(html).toContain('data-testid="outpost-advisor-toggle"');
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toMatch(/Infinity|NaN|调防建议/);
});
