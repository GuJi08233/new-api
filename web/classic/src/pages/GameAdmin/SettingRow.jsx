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
import { Typography } from '@douyinfe/semi-ui';

const { Text } = Typography;

// 一行配置：左侧标题与说明，右侧控件。
const SettingRow = ({ label, extra, children }) => (
  <div className='flex flex-col md:flex-row md:items-center gap-2 md:gap-6 py-3 border-b border-[var(--semi-color-border)] last:border-b-0'>
    <div className='md:w-64 shrink-0'>
      <div className='font-medium'>{label}</div>
      {extra && (
        <Text type='tertiary' size='small'>
          {extra}
        </Text>
      )}
    </div>
    <div className='flex-1 min-w-0'>{children}</div>
  </div>
);

export default SettingRow;
