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

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dropdown,
  Radio,
  RadioGroup,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { IconChevronDown } from '@douyinfe/semi-icons';
import { CLIENT_HEADER_DISGUISE_PRESETS } from '../../../../constants/client-disguise-presets.constants';

const { Text } = Typography;

const ClientHeaderPresetDropdown = ({ onSelectPreset }) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [applyMode, setApplyMode] = useState('merge_keep');

  return (
    <Dropdown
      trigger='custom'
      visible={visible}
      onClickOutSide={() => setVisible(false)}
      position='bottomLeft'
      render={
        <div
          className='w-80 max-w-[85vw] p-2'
          onClick={(e) => e.stopPropagation()}
        >
          <div className='flex items-center justify-between gap-2 pb-2 mb-2 border-b border-semi-color-border'>
            <Text strong size='small'>
              {t('选择客户端伪装预设')}
            </Text>
            <RadioGroup
              type='button'
              buttonSize='small'
              value={applyMode}
              onChange={(e) => setApplyMode(e.target.value)}
            >
              <Radio value='merge_keep'>{t('合并补齐')}</Radio>
              <Radio value='replace'>{t('替换')}</Radio>
            </RadioGroup>
          </div>
          <div className='max-h-72 overflow-y-auto space-y-1'>
            {CLIENT_HEADER_DISGUISE_PRESETS.map((preset) => (
              <div
                key={preset.key}
                onClick={() => {
                  onSelectPreset?.(preset, applyMode);
                  setVisible(false);
                }}
                className='px-2.5 py-2 rounded-md cursor-pointer hover:bg-semi-color-fill-0 transition-colors'
              >
                <div className='flex items-center justify-between gap-2'>
                  <Text strong size='small'>
                    {preset.name}
                  </Text>
                  <Tag size='small' color='blue'>
                    {Object.keys(preset.headers).length} {t('项')}
                  </Tag>
                </div>
                <Text type='tertiary' size='small' className='block mt-0.5'>
                  {t(preset.description)}
                </Text>
              </div>
            ))}
          </div>
        </div>
      }
    >
      <Text
        className='!text-semi-color-primary cursor-pointer inline-flex items-center gap-0.5'
        onClick={() => setVisible((prev) => !prev)}
      >
        {t('客户端伪装预设')}
        <IconChevronDown size='small' />
      </Text>
    </Dropdown>
  );
};

export default ClientHeaderPresetDropdown;
