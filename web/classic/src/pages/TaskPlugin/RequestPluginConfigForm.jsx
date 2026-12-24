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
import {
  Button,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  TagInput,
  TextArea,
  Typography,
} from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import {
  buildConfigDefaults,
  BYTE_UNIT_SCALES,
  countKeywordLines,
  formatBytes,
  getFieldKind,
  isFieldVisible,
  resolveLocalizedPluginText,
} from './requestPluginUtils';

const { Text } = Typography;

const BytesInput = ({ value, onChange, disabled, min, max }) => {
  const numericVal = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const initialScale = (() => {
    if (numericVal === undefined || numericVal === 0) return 1000;
    const found = [...BYTE_UNIT_SCALES]
      .reverse()
      .find((item) => numericVal % item.scale === 0);
    return found ? found.scale : 1;
  })();
  const [scale, setScale] = useState(initialScale);

  const displayAmount =
    numericVal === undefined ? undefined : numericVal / scale;

  return (
    <div className='flex items-center gap-2'>
      <InputNumber
        style={{ flex: 1 }}
        value={displayAmount}
        disabled={disabled}
        min={min !== undefined ? min / scale : 0}
        max={max !== undefined ? max / scale : undefined}
        onChange={(next) => {
          if (next === '' || next === null || next === undefined) {
            onChange(undefined);
          } else {
            const num = Number(next);
            if (Number.isFinite(num)) {
              onChange(Math.round(num * scale));
            }
          }
        }}
      />
      <Select
        style={{ width: 88 }}
        value={scale}
        disabled={disabled}
        optionList={BYTE_UNIT_SCALES.map((item) => ({
          label: item.label,
          value: item.scale,
        }))}
        onChange={(nextScale) => {
          setScale(nextScale);
          if (displayAmount !== undefined && Number.isFinite(displayAmount)) {
            onChange(Math.round(displayAmount * nextScale));
          }
        }}
      />
    </div>
  );
};

const KeyValueMapEditor = ({ value, field, onChange, disabled }) => {
  const { t, i18n } = useTranslation();
  const obj =
    value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const entries = Object.entries(obj);
  const valField = field.additionalProperties || { type: 'string' };
  const valKind = getFieldKind(valField);
  const [newKey, setNewKey] = useState('');

  const updateKey = (oldKey, nextKey, nextVal) => {
    const next = {};
    for (const [k, v] of entries) {
      if (k === oldKey) {
        if (nextKey !== null) next[nextKey] = nextVal;
      } else {
        next[k] = v;
      }
    }
    onChange(next);
  };

  const addEntry = () => {
    const key = newKey.trim();
    if (!key || Object.prototype.hasOwnProperty.call(obj, key)) return;
    const defaultVal =
      valField.default !== undefined
        ? valField.default
        : valKind === 'boolean'
          ? false
          : valKind === 'number'
            ? 0
            : '';
    onChange({ ...obj, [key]: defaultVal });
    setNewKey('');
  };

  return (
    <div className='space-y-2'>
      {entries.map(([k, v]) => (
        <div key={k} className='flex items-center gap-2'>
          <Input value={k} disabled style={{ width: '42%' }} />
          <div className='flex-1'>
            {valKind === 'boolean' ? (
              <Switch
                checked={Boolean(v)}
                disabled={disabled}
                onChange={(checked) => updateKey(k, k, checked)}
              />
            ) : valKind === 'enum' ? (
              <Select
                style={{ width: '100%' }}
                value={v}
                disabled={disabled}
                optionList={(valField.enum || []).map((opt, idx) => ({
                  value: opt,
                  label:
                    resolveLocalizedPluginText(
                      valField.enumTitles?.[idx],
                      i18n.language,
                    ) || String(opt),
                }))}
                onChange={(nextVal) => updateKey(k, k, nextVal)}
              />
            ) : valKind === 'number' ? (
              <InputNumber
                style={{ width: '100%' }}
                value={v}
                disabled={disabled}
                min={valField.minimum}
                max={valField.maximum}
                precision={valField.type === 'integer' ? 0 : undefined}
                onChange={(nextVal) => updateKey(k, k, nextVal)}
              />
            ) : (
              <Input
                value={v ?? ''}
                disabled={disabled}
                onChange={(nextVal) => updateKey(k, k, nextVal)}
              />
            )}
          </div>
          <Button
            size='small'
            type='danger'
            theme='borderless'
            icon={<IconDelete />}
            disabled={disabled}
            onClick={() => updateKey(k, null, undefined)}
          />
        </div>
      ))}
      <div className='flex items-center gap-2'>
        <Input
          value={newKey}
          disabled={disabled}
          placeholder={t('输入键名（如模型名称）')}
          onChange={setNewKey}
          onEnterPress={addEntry}
          style={{ flex: 1 }}
        />
        <Button
          size='small'
          icon={<IconPlus />}
          disabled={disabled || !newKey.trim()}
          onClick={addEntry}
        >
          {t('添加项')}
        </Button>
      </div>
    </div>
  );
};

const RowsEditor = ({ value, field, onChange, disabled, errors, pathPrefix }) => {
  const { t } = useTranslation();
  const rows = Array.isArray(value) ? value : [];

  const addRow = () => {
    const defaults = buildConfigDefaults(field.items);
    onChange([...rows, defaults]);
  };

  const updateRow = (index, nextRow) => {
    const next = [...rows];
    next[index] = nextRow;
    onChange(next);
  };

  const removeRow = (index) => {
    onChange(rows.filter((_, idx) => idx !== index));
  };

  return (
    <div className='space-y-2'>
      {rows.map((row, index) => (
        <div
          key={index}
          className='rounded-lg border border-[var(--semi-color-border)] p-3 space-y-2 bg-[var(--semi-color-fill-0)]'
        >
          <div className='flex items-center justify-between'>
            <Text size='small' type='tertiary'>
              #{index + 1}
            </Text>
            <Button
              size='small'
              type='danger'
              theme='borderless'
              icon={<IconDelete />}
              disabled={disabled}
              onClick={() => removeRow(index)}
            >
              {t('删除')}
            </Button>
          </div>
          <RequestPluginConfigForm
            schema={field.items}
            value={row && typeof row === 'object' ? row : {}}
            onChange={(nextRow) => updateRow(index, nextRow)}
            disabled={disabled}
            errors={errors}
            pathPrefix={`${pathPrefix}.${index}`}
          />
        </div>
      ))}
      <Button
        size='small'
        icon={<IconPlus />}
        disabled={disabled}
        onClick={addRow}
      >
        {t('新增条目')}
      </Button>
    </div>
  );
};

const RequestPluginConfigForm = ({
  schema,
  value = {},
  onChange,
  errors = {},
  disabled = false,
  pathPrefix = '',
}) => {
  const { t, i18n } = useTranslation();
  const properties = schema?.properties || {};
  const entries = Object.entries(properties);

  if (entries.length === 0) {
    return (
      <Text type='tertiary' size='small'>
        {t('该插件无需配置参数')}
      </Text>
    );
  }

  const requiredSet = new Set(schema?.required || []);

  const updateField = (name, nextVal) => {
    onChange({ ...(value || {}), [name]: nextVal });
  };

  const formatUnitLabel = (unit) => {
    if (unit === 'byte') return t('字节 (B)');
    if (unit === 'pixel') return t('像素 (px)');
    if (unit === 'character') return t('字符');
    if (unit === 'second') return t('秒');
    return '';
  };

  return (
    <div className='space-y-3'>
      {entries.map(([name, field]) => {
        if (!isFieldVisible(field, properties, value)) {
          return null;
        }
        const fieldPath = pathPrefix ? `${pathPrefix}.${name}` : name;
        const kind = getFieldKind(field);
        const title =
          resolveLocalizedPluginText(field.title, i18n.language) || name;
        const description = resolveLocalizedPluginText(
          field.description,
          i18n.language,
        );
        const isRequired = requiredSet.has(name);
        const fieldValue = value?.[name];
        const fieldError = errors?.[fieldPath];
        const unitLabel = formatUnitLabel(field.unit);
        const example = field.examples?.[0];
        const placeholder =
          example !== undefined && typeof example !== 'object'
            ? String(example)
            : field.default !== undefined &&
                typeof field.default !== 'object' &&
                kind !== 'boolean'
              ? String(field.default)
              : undefined;

        const labelNode = (
          <div className='space-y-0.5'>
            <div className='text-sm font-medium flex items-center gap-1'>
              <span>{title}</span>
              {isRequired && <span className='text-red-500'>*</span>}
            </div>
            {description && (
              <div className='text-xs text-[var(--semi-color-text-2)]'>
                {description}
              </div>
            )}
          </div>
        );

        if (kind === 'boolean') {
          return (
            <div
              key={name}
              className='flex items-start justify-between gap-4 py-1.5 border-b border-[var(--semi-color-border)] last:border-b-0'
            >
              <div className='min-w-0 flex-1'>
                {labelNode}
                {fieldError && (
                  <Text type='danger' size='small'>
                    {fieldError}
                  </Text>
                )}
              </div>
              <Switch
                checked={fieldValue === true}
                disabled={disabled}
                onChange={(checked) => updateField(name, checked)}
              />
            </div>
          );
        }

        let control = null;
        if (kind === 'enum') {
          control = (
            <Select
              style={{ width: '100%' }}
              value={fieldValue}
              disabled={disabled}
              showClear={!isRequired}
              placeholder={t('请选择')}
              optionList={(field.enum || []).map((opt, idx) => ({
                value: opt,
                label:
                  resolveLocalizedPluginText(
                    field.enumTitles?.[idx],
                    i18n.language,
                  ) || String(opt),
              }))}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'bytes') {
          control = (
            <BytesInput
              value={fieldValue}
              disabled={disabled}
              min={field.minimum}
              max={field.maximum}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'number') {
          control = (
            <div className='flex items-center gap-2'>
              <InputNumber
                style={{ width: '100%' }}
                value={fieldValue}
                disabled={disabled}
                min={field.minimum}
                max={field.maximum}
                precision={field.type === 'integer' ? 0 : undefined}
                placeholder={placeholder}
                onChange={(nextVal) => {
                  if (nextVal === '' || nextVal === null || nextVal === undefined) {
                    updateField(name, undefined);
                  } else {
                    updateField(name, Number(nextVal));
                  }
                }}
              />
              {unitLabel && (
                <Text type='tertiary' size='small' className='shrink-0'>
                  {unitLabel}
                </Text>
              )}
            </div>
          );
        } else if (kind === 'keywords') {
          const textVal = typeof fieldValue === 'string' ? fieldValue : '';
          const keywordCount = countKeywordLines(textVal);
          control = (
            <div className='space-y-1.5'>
              <TextArea
                autosize={{ minRows: 6, maxRows: 14 }}
                value={textVal}
                disabled={disabled}
                placeholder={
                  placeholder || t('每行输入一个关键词，空行会被忽略')
                }
                style={{ fontFamily: 'monospace' }}
                onChange={(nextVal) => updateField(name, nextVal)}
              />
              <Text type='tertiary' size='small'>
                {t('当前共 {{count}} 个关键词（每行一个）', {
                  count: keywordCount,
                })}
              </Text>
            </div>
          );
        } else if (kind === 'textarea') {
          control = (
            <TextArea
              autosize={{ minRows: 3, maxRows: 8 }}
              value={typeof fieldValue === 'string' ? fieldValue : ''}
              disabled={disabled}
              placeholder={placeholder}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'url') {
          control = (
            <div className='space-y-1'>
              <Input
                value={typeof fieldValue === 'string' ? fieldValue : ''}
                disabled={disabled}
                placeholder={placeholder || 'https://example.com/v1/moderations'}
                onChange={(nextVal) => updateField(name, nextVal)}
              />
              <Text type='tertiary' size='small'>
                {t('请填写完整的 HTTPS 地址（生产环境仅允许 https:// 且禁止访问内网地址）')}
              </Text>
            </div>
          );
        } else if (kind === 'password') {
          control = (
            <Input
              mode='password'
              value={typeof fieldValue === 'string' ? fieldValue : ''}
              disabled={disabled}
              placeholder={placeholder}
              autoComplete='off'
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'text') {
          control = (
            <Input
              value={typeof fieldValue === 'string' ? fieldValue : ''}
              disabled={disabled}
              placeholder={placeholder}
              style={
                field.format === 'regex' ? { fontFamily: 'monospace' } : undefined
              }
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'enumList') {
          control = (
            <Select
              multiple
              style={{ width: '100%' }}
              value={Array.isArray(fieldValue) ? fieldValue : []}
              disabled={disabled}
              placeholder={t('请选择')}
              optionList={(field.items?.enum || []).map((opt, idx) => ({
                value: String(opt),
                label:
                  resolveLocalizedPluginText(
                    field.items?.enumTitles?.[idx],
                    i18n.language,
                  ) || String(opt),
              }))}
              onChange={(nextVal) => updateField(name, nextVal || [])}
            />
          );
        } else if (kind === 'stringArray') {
          control = (
            <TagInput
              value={Array.isArray(fieldValue) ? fieldValue : []}
              disabled={disabled}
              placeholder={t('输入内容后按回车添加')}
              onChange={(nextVal) => updateField(name, nextVal || [])}
            />
          );
        } else if (kind === 'rows') {
          control = (
            <RowsEditor
              value={fieldValue}
              field={field}
              disabled={disabled}
              errors={errors}
              pathPrefix={fieldPath}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else if (kind === 'nestedObject') {
          control = (
            <div className='rounded-lg border border-[var(--semi-color-border)] p-3 bg-[var(--semi-color-fill-0)]'>
              <RequestPluginConfigForm
                schema={field}
                value={
                  fieldValue &&
                  typeof fieldValue === 'object' &&
                  !Array.isArray(fieldValue)
                    ? fieldValue
                    : {}
                }
                disabled={disabled}
                errors={errors}
                pathPrefix={fieldPath}
                onChange={(nextVal) => updateField(name, nextVal)}
              />
            </div>
          );
        } else if (kind === 'keyValueMap') {
          control = (
            <KeyValueMapEditor
              value={fieldValue}
              field={field}
              disabled={disabled}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        } else {
          const jsonText =
            typeof fieldValue === 'string'
              ? fieldValue
              : fieldValue === undefined || fieldValue === null
                ? ''
                : JSON.stringify(fieldValue, null, 2);
          control = (
            <TextArea
              rows={4}
              value={jsonText}
              disabled={disabled}
              placeholder={t('请输入 JSON')}
              style={{ fontFamily: 'monospace' }}
              onChange={(nextVal) => updateField(name, nextVal)}
            />
          );
        }

        const formatBound = (boundVal) =>
          kind === 'bytes' ? formatBytes(boundVal) : boundVal;
        const rangeHint =
          (kind === 'number' || kind === 'bytes') &&
          (field.minimum !== undefined || field.maximum !== undefined)
            ? field.minimum !== undefined && field.maximum !== undefined
              ? t('范围：{{min}} ~ {{max}}', {
                  min: formatBound(field.minimum),
                  max: formatBound(field.maximum),
                })
              : field.minimum !== undefined
                ? t('最小值：{{value}}', { value: formatBound(field.minimum) })
                : t('最大值：{{value}}', { value: formatBound(field.maximum) })
            : '';

        return (
          <div
            key={name}
            className='space-y-1.5 py-1.5 border-b border-[var(--semi-color-border)] last:border-b-0'
          >
            {labelNode}
            {control}
            <Space>
              {rangeHint && (
                <Text type='tertiary' size='small'>
                  {rangeHint}
                </Text>
              )}
              {fieldError && (
                <Text type='danger' size='small'>
                  {fieldError}
                </Text>
              )}
            </Space>
          </div>
        );
      })}
    </div>
  );
};

export default RequestPluginConfigForm;
