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
import { Button, Dropdown } from '@douyinfe/semi-ui';
import { Languages, Check } from 'lucide-react';

// Language sorting: Order by English name (Chinese, English, French, Japanese, Russian, Vietnamese)
const LANGUAGE_OPTIONS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
  { code: 'ja', label: '日本語' },
  { code: 'ru', label: 'Русский' },
  { code: 'vi', label: 'Tiếng Việt' },
];

const LanguageSelector = ({ currentLang, onLanguageChange, t }) => {
  return (
    <Dropdown
      position='bottomRight'
      render={
        <Dropdown.Menu className='!min-w-[140px]'>
          {LANGUAGE_OPTIONS.map(({ code, label }) => {
            const isSelected = currentLang === code;
            return (
              <Dropdown.Item
                key={code}
                onClick={() => onLanguageChange(code)}
                className={`!px-3 !py-1.5 !text-sm flex items-center justify-between gap-3 ${
                  isSelected
                    ? '!bg-semi-color-primary-light-default !font-semibold'
                    : '!text-semi-color-text-0 hover:!bg-semi-color-fill-1'
                }`}
                style={
                  isSelected ? { color: 'var(--na-accent-text)' } : undefined
                }
              >
                <span>{label}</span>
                {isSelected && <Check size={14} className='flex-shrink-0' />}
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      }
    >
      <Button
        icon={<Languages size={17} />}
        aria-label={t('common.changeLanguage')}
        theme='borderless'
        type='tertiary'
        className='na-icon-btn !w-8 !h-8 !p-0'
      />
    </Dropdown>
  );
};

export default LanguageSelector;
