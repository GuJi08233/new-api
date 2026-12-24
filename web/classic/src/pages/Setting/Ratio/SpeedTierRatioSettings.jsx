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

import React, { useEffect, useMemo, useState } from 'react';
import {
  Banner,
  Button,
  Input,
  InputNumber,
  Radio,
  RadioGroup,
  Space,
  Table,
  TextArea,
  Typography,
} from '@douyinfe/semi-ui';
import { IconCopy, IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, copy, showError, showSuccess } from '../../../helpers';
import {
  MAX_SPEED_TIER_RATIO,
  SPEED_TIER_PRESETS,
  SPEED_TIER_RATIO_OPTION_KEY,
  validateSpeedTierRows,
} from './speedTierRatioUtils';

const { Text } = Typography;

const KEY_INPUT_PLACEHOLDER = 'openai:priority / openai:gpt-5.4:priority';
const RATIO_UNIT_SUFFIX = 'x';

function objectToRows(map) {
  return Object.entries(map || {}).map(([key, ratio], idx) => ({
    id: `${Date.now()}-${idx}`,
    key,
    ratio,
  }));
}

function rowsToObjectLenient(rows) {
  const out = {};
  for (const row of rows) {
    const key = String(row?.key || '').trim();
    if (!key) continue;
    const num = Number(row.ratio);
    out[key] = Number.isFinite(num) ? num : 1;
  }
  return out;
}

export default function SpeedTierRatioSettings({ options, refresh }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [mode, setMode] = useState('visual');
  const [jsonText, setJsonText] = useState('{}');
  const [jsonError, setJsonError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let parsed = {};
    try {
      const raw = options?.[SPEED_TIER_RATIO_OPTION_KEY];
      if (raw) {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsed = obj;
        }
      }
    } catch {
      parsed = {};
    }

    setRows(objectToRows(parsed));
    setJsonText(JSON.stringify(parsed, null, 2));
    setJsonError('');
  }, [options]);

  const syncToJson = (nextRows) => {
    setRows(nextRows);
    setJsonText(JSON.stringify(rowsToObjectLenient(nextRows), null, 2));
    setJsonError('');
  };

  const syncToVisual = (text) => {
    setJsonText(text);
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      setRows([]);
      setJsonError('');
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        parsed === null
      ) {
        setJsonError(t('JSON 必须是对象'));
        return;
      }
      const nextRows = objectToRows(parsed);
      const check = validateSpeedTierRows(nextRows, t);
      if (!check.valid) {
        setJsonError(check.error);
        return;
      }
      setRows(nextRows);
      setJsonError('');
    } catch (e) {
      setJsonError(e.message);
    }
  };

  const existingKeys = useMemo(
    () =>
      new Set(
        rows.map((r) =>
          String(r.key || '')
            .trim()
            .toLowerCase(),
        ),
      ),
    [rows],
  );

  const visualValidation = useMemo(
    () => validateSpeedTierRows(rows, t),
    [rows, t],
  );

  const updateRow = (id, field, value) => {
    syncToJson(rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const addRow = (key = '', ratio = 2) => {
    syncToJson([...rows, { id: `${Date.now()}-${Math.random()}`, key, ratio }]);
  };

  const addPreset = (preset) => {
    if (existingKeys.has(preset.key.toLowerCase())) {
      return;
    }
    addRow(preset.key, preset.defaultRatio);
  };

  const removeRow = (id) => {
    syncToJson(rows.filter((r) => r.id !== id));
  };

  const clearAll = () => {
    syncToJson([]);
  };

  const handleSave = async () => {
    const check = validateSpeedTierRows(rows, t);
    if (!check.valid) {
      showError(check.error);
      return;
    }
    if (mode === 'json' && jsonError) {
      showError(jsonError);
      return;
    }
    setSaving(true);
    try {
      const res = await API.put('/api/option/', {
        key: SPEED_TIER_RATIO_OPTION_KEY,
        value: JSON.stringify(check.data),
      });
      if (res.data.success) {
        showSuccess(t('保存成功'));
        if (typeof refresh === 'function') {
          await refresh();
        }
      } else {
        showError(res.data.message || t('保存失败'));
      }
    } catch (e) {
      showError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      title: t('速度档标识'),
      dataIndex: 'key',
      render: (text, record) => (
        <Input
          value={text}
          placeholder={KEY_INPUT_PLACEHOLDER}
          onChange={(val) => updateRow(record.id, 'key', val)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: t('计费倍率'),
      dataIndex: 'ratio',
      width: 180,
      render: (val, record) => (
        <InputNumber
          value={val}
          min={0.01}
          max={MAX_SPEED_TIER_RATIO}
          step={0.5}
          suffix={RATIO_UNIT_SUFFIX}
          onChange={(v) => updateRow(record.id, 'ratio', v)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: t('操作'),
      width: 60,
      render: (_, record) => (
        <Button
          icon={<IconDelete />}
          type='danger'
          theme='borderless'
          size='small'
          onClick={() => removeRow(record.id)}
        />
      ),
    },
  ];

  return (
    <div style={{ maxWidth: 760 }}>
      <Banner
        type='info'
        description={
          <>
            <div>
              {t(
                '配置各上游速度档/服务档的计费倍率。空配置默认按 1x 计费（对现有计费零影响），实际计费以上游实际生效档位为准。',
              )}
            </div>
            <div style={{ marginTop: 4 }}>
              <Text strong>{t('格式')}：</Text>
              {t(
                'provider:tier 表示提供商通用倍率（例如 openai:priority、claude:fast），provider:model:tier 表示模型级精确覆盖（倍率范围 (0, 1000]）。',
              )}
            </div>
          </>
        }
        style={{ marginBottom: 16 }}
      />

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <Text type='secondary' size='small'>
          {t('快捷预设')}：
        </Text>
        <Space wrap spacing={6}>
          {SPEED_TIER_PRESETS.map((preset) => {
            const added = existingKeys.has(preset.key.toLowerCase());
            return (
              <Button
                key={preset.key}
                size='small'
                theme={added ? 'light' : 'borderless'}
                disabled={added}
                onClick={() => addPreset(preset)}
              >
                {`+ ${preset.key} (${preset.defaultRatio}x)`}
              </Button>
            );
          })}
        </Space>
      </div>

      <RadioGroup
        type='button'
        size='small'
        value={mode}
        onChange={(e) => setMode(e.target.value)}
        style={{ marginBottom: 12 }}
      >
        <Radio value='visual'>{t('可视化')}</Radio>
        <Radio value='json'>{t('JSON')}</Radio>
      </RadioGroup>

      {mode === 'visual' ? (
        <>
          <Table
            dataSource={rows}
            columns={columns}
            pagination={false}
            size='small'
            rowKey='id'
            empty={
              <Text type='tertiary'>
                {t('当前未配置额外倍率（默认全部按 1x 计费）')}
              </Text>
            }
          />
          {!visualValidation.valid && (
            <Text
              type='danger'
              size='small'
              style={{ display: 'block', marginTop: 8 }}
            >
              {visualValidation.error}
            </Text>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Button icon={<IconPlus />} onClick={() => addRow('', 2)}>
              {t('添加自定义规则')}
            </Button>
            {rows.length > 0 && (
              <Button theme='borderless' type='danger' onClick={clearAll}>
                {t('清空配置（恢复 1x）')}
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <TextArea
            value={jsonText}
            onChange={syncToVisual}
            autosize={{ minRows: 8, maxRows: 20 }}
            style={{ fontFamily: 'monospace', fontSize: 13 }}
          />
          {jsonError && (
            <Text
              type='danger'
              size='small'
              style={{ display: 'block', marginTop: 4 }}
            >
              {jsonError}
            </Text>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <Button
              icon={<IconCopy />}
              size='small'
              theme='borderless'
              onClick={() => {
                copy(jsonText, t('JSON'));
              }}
            >
              {t('复制')}
            </Button>
            {rows.length > 0 && (
              <Button
                size='small'
                theme='borderless'
                type='danger'
                onClick={clearAll}
              >
                {t('清空配置（恢复 1x）')}
              </Button>
            )}
          </div>
        </>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginTop: 16,
        }}
      >
        <Button
          theme='solid'
          type='primary'
          loading={saving}
          disabled={
            mode === 'json' ? Boolean(jsonError) : !visualValidation.valid
          }
          onClick={handleSave}
        >
          {t('保存')}
        </Button>
      </div>
    </div>
  );
}
