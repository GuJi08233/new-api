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

export const STAGE_LABEL_KEYS = {
  ingress: '请求读取前',
  request: '格式转换前',
  outbound: '发送前',
  egress: '最终检查',
  reply: '回复检查',
  report: '请求完成后',
};

export const STAGE_TAG_COLORS = {
  ingress: 'blue',
  request: 'indigo',
  outbound: 'cyan',
  egress: 'purple',
  reply: 'teal',
  report: 'grey',
};

export const EFFORT_LABEL_KEYS = {
  none: '关闭',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最大',
};

export const BYTE_UNIT_SCALES = [
  { label: 'B', scale: 1 },
  { label: 'KB', scale: 1000 },
  { label: 'MB', scale: 1000 * 1000 },
];

export function formatBytes(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return '-';
  if (num >= 1000 * 1000) {
    return `${(num / (1000 * 1000)).toFixed(num >= 10 * 1000 * 1000 ? 1 : 2)} MB`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(num >= 100 * 1000 ? 0 : 1)} KB`;
  }
  return `${Math.round(num)} B`;
}

export function countKeywordLines(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

export const DRY_RUN_FORMATS = [
  {
    value: 'openai',
    label: 'OpenAI Chat Completions',
    model: 'gpt-4.1-mini',
  },
  {
    value: 'openai_responses',
    label: 'OpenAI Responses',
    model: 'gpt-4.1-mini',
  },
  {
    value: 'claude',
    label: 'Claude Messages',
    model: 'claude-sonnet-4-5',
  },
  {
    value: 'gemini',
    label: 'Gemini',
    model: 'gemini-2.5-flash',
  },
];

export function resolveLocalizedPluginText(value, language) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || Array.isArray(value)) return '';
  const lang = String(language || '').toLowerCase();
  const primary = lang.split('-')[0];
  const loweredEntries = Object.entries(value).filter(
    ([, text]) => typeof text === 'string' && text.length > 0,
  );
  const findLang = (target) => {
    if (!target) return '';
    const match = loweredEntries.find(([k]) => k.toLowerCase() === target);
    return match ? match[1] : '';
  };
  for (const candidate of [lang, primary, 'en', 'zh', 'zh-cn']) {
    const found = findLang(candidate);
    if (found) return found;
  }
  return loweredEntries[0]?.[1] || '';
}

export function getPluginDisplayName(plugin, language) {
  if (!plugin) return '';
  const i18nName =
    resolveLocalizedPluginText(plugin.name_i18n, language) ||
    resolveLocalizedPluginText(plugin.meta?.name_i18n, language);
  if (i18nName) return i18nName;
  return plugin.name || plugin.meta?.name || plugin.key || plugin.meta?.key || '';
}

export function getPluginConfigSchema(plugin) {
  return (
    plugin?.config_schema ||
    plugin?.configSchema ||
    plugin?.meta?.configSchema ||
    plugin?.meta?.config_schema ||
    null
  );
}

export function getPluginScope(plugin) {
  const raw = plugin?.scope || plugin?.meta?.scope;
  if (!raw || typeof raw !== 'object') return null;
  const models = Array.isArray(raw.models)
    ? raw.models.filter((item) => typeof item === 'string' && item.trim())
    : [];
  const rawChannelTypes = raw.channel_types ?? raw.channelTypes;
  const channel_types = Array.isArray(rawChannelTypes)
    ? rawChannelTypes.filter((item) => Number.isInteger(item))
    : [];
  if (models.length === 0 && channel_types.length === 0) return null;
  return { models, channel_types };
}

export function isPluginTransform(plugin) {
  return Boolean(
    plugin?.transform ||
      (Array.isArray(plugin?.transform_hooks) &&
        plugin.transform_hooks.length > 0),
  );
}

export function isPluginTask(plugin) {
  if (plugin?.task !== undefined) return Boolean(plugin.task);
  return !isPluginTransform(plugin);
}

export function getFieldKind(field) {
  if (!field || typeof field !== 'object') return 'json';
  if (field.type === 'boolean') return 'boolean';
  if (
    Array.isArray(field.enum) &&
    field.enum.length > 0 &&
    field.type !== 'array' &&
    field.type !== 'object'
  ) {
    return 'enum';
  }
  if (field.type === 'integer' || field.type === 'number') {
    return field.unit === 'byte' ? 'bytes' : 'number';
  }
  if (field.type === 'string') {
    if (field.format === 'keywords') return 'keywords';
    if (field.format === 'textarea') return 'textarea';
    if (field.format === 'password') return 'password';
    if (field.format === 'url') return 'url';
    return 'text';
  }
  if (field.type === 'array') {
    if (field.items?.type === 'string') {
      if (Array.isArray(field.items.enum) && field.items.enum.length > 0) {
        return 'enumList';
      }
      return 'stringArray';
    }
    const itemProps = Object.values(field.items?.properties || {});
    if (
      field.items?.type === 'object' &&
      itemProps.length > 0 &&
      itemProps.every(
        (sub) => sub && sub.type !== 'array' && sub.type !== 'object',
      )
    ) {
      return 'rows';
    }
    return 'json';
  }
  if (field.type === 'object') {
    if (field.properties && Object.keys(field.properties).length > 0) {
      return 'nestedObject';
    }
    const valType = field.additionalProperties?.type;
    if (valType && valType !== 'array' && valType !== 'object') {
      return 'keyValueMap';
    }
    return 'json';
  }
  return 'json';
}

function deepClone(val) {
  if (val === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return val;
  }
}

export function buildConfigDefaults(schema) {
  const result = {};
  const properties = schema?.properties || {};
  for (const [name, field] of Object.entries(properties)) {
    if (field.default !== undefined) {
      result[name] = deepClone(field.default);
    } else if (getFieldKind(field) === 'nestedObject') {
      const nested = buildConfigDefaults(field);
      if (Object.keys(nested).length > 0) {
        result[name] = nested;
      }
    }
  }
  return result;
}

export function isFieldVisible(field, properties, values) {
  const conditions = field?.visibleWhen;
  if (!conditions || typeof conditions !== 'object') return true;
  for (const [siblingName, expectedValues] of Object.entries(conditions)) {
    const allowed = Array.isArray(expectedValues)
      ? expectedValues
      : [expectedValues];
    const sibling = properties?.[siblingName];
    let current = values?.[siblingName];
    if (current === undefined || current === '') {
      current = sibling?.default;
    }
    if (
      typeof current === 'string' &&
      (sibling?.type === 'number' || sibling?.type === 'integer')
    ) {
      current = Number(current);
    }
    if (!allowed.some((expected) => expected === current)) {
      return false;
    }
  }
  return true;
}

function isValidHttpUrl(text) {
  try {
    const parsed = new URL(text);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.hash === ''
    );
  } catch {
    return false;
  }
}

export function normalizeAndValidateConfig(schema, values, t, prefix = '') {
  const properties = schema?.properties || {};
  const required = new Set(schema?.required || []);
  const config = {};
  const errors = {};

  for (const [name, field] of Object.entries(properties)) {
    const path = prefix ? `${prefix}.${name}` : name;
    const visible = isFieldVisible(field, properties, values);
    const kind = getFieldKind(field);
    const raw = values?.[name];
    let fieldError = '';
    let isEmpty = false;

    if (kind === 'boolean') {
      if (raw !== undefined) {
        config[name] = Boolean(raw);
      } else if (field.default !== undefined) {
        config[name] = Boolean(field.default);
      }
    } else if (kind === 'enum') {
      isEmpty = raw === undefined || raw === null || raw === '';
      if (!isEmpty) {
        config[name] = raw;
      }
    } else if (kind === 'number' || kind === 'bytes') {
      isEmpty = raw === undefined || raw === null || raw === '';
      if (!isEmpty) {
        const num = Number(raw);
        if (!Number.isFinite(num)) {
          fieldError = t('请输入有效数字');
        } else if (field.type === 'integer' && !Number.isInteger(num)) {
          fieldError = t('请输入整数');
        } else if (field.minimum !== undefined && num < field.minimum) {
          fieldError = t('不能小于 {{value}}', { value: field.minimum });
        } else if (field.maximum !== undefined && num > field.maximum) {
          fieldError = t('不能大于 {{value}}', { value: field.maximum });
        } else {
          config[name] = num;
        }
      }
    } else if (
      kind === 'text' ||
      kind === 'textarea' ||
      kind === 'keywords' ||
      kind === 'password' ||
      kind === 'url'
    ) {
      const text = typeof raw === 'string' ? raw : '';
      isEmpty = text.trim() === '';
      if (!isEmpty) {
        if (field.format === 'url' && !isValidHttpUrl(text)) {
          fieldError = t('请输入以 http:// 或 https:// 开头的完整地址');
        } else if (
          field.minLength !== undefined &&
          [...text].length < field.minLength
        ) {
          fieldError = t('至少输入 {{count}} 个字符', {
            count: field.minLength,
          });
        } else if (
          field.maxLength !== undefined &&
          [...text].length > field.maxLength
        ) {
          fieldError = t('最多输入 {{count}} 个字符', {
            count: field.maxLength,
          });
        } else {
          config[name] = text;
        }
      }
    } else if (kind === 'enumList' || kind === 'stringArray') {
      const arr = Array.isArray(raw)
        ? raw.map((item) => String(item).trim()).filter(Boolean)
        : [];
      isEmpty = arr.length === 0;
      if (!isEmpty) {
        config[name] = arr;
      } else if (kind === 'enumList') {
        config[name] = [];
      }
    } else if (kind === 'rows') {
      const list = Array.isArray(raw) ? raw : [];
      isEmpty = list.length === 0;
      const cleaned = [];
      list.forEach((row, index) => {
        const sub = normalizeAndValidateConfig(
          field.items,
          row && typeof row === 'object' ? row : {},
          t,
          `${path}.${index}`,
        );
        if (visible) {
          Object.assign(errors, sub.errors);
        }
        cleaned.push(sub.config);
      });
      if (cleaned.length > 0 || required.has(name)) {
        config[name] = cleaned;
      }
    } else if (kind === 'nestedObject') {
      const obj =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const sub = normalizeAndValidateConfig(field, obj, t, path);
      if (visible) {
        Object.assign(errors, sub.errors);
      }
      if (Object.keys(sub.config).length > 0) {
        config[name] = sub.config;
      }
    } else if (kind === 'keyValueMap') {
      const obj =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const entries = Object.entries(obj).filter(([k]) => String(k).trim());
      isEmpty = entries.length === 0;
      if (!isEmpty) {
        const valField = field.additionalProperties;
        const mapVal = {};
        for (const [k, v] of entries) {
          if (valField?.type === 'integer' || valField?.type === 'number') {
            const num = Number(v);
            if (!Number.isFinite(num)) {
              fieldError = t('请输入有效数字');
            } else {
              mapVal[k.trim()] = num;
            }
          } else if (valField?.type === 'boolean') {
            mapVal[k.trim()] = Boolean(v);
          } else {
            mapVal[k.trim()] = v;
          }
        }
        if (!fieldError) {
          config[name] = mapVal;
        }
      }
    } else {
      // json fallback: value can be already parsed object/array or raw JSON text
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        isEmpty = trimmed === '';
        if (!isEmpty) {
          try {
            config[name] = JSON.parse(trimmed);
          } catch {
            fieldError = t('请输入合法的 JSON');
          }
        }
      } else if (raw !== undefined && raw !== null) {
        config[name] = raw;
      } else {
        isEmpty = true;
      }
    }

    if (visible) {
      if (fieldError) {
        errors[path] = fieldError;
      } else if (isEmpty && required.has(name)) {
        errors[path] = t('此项为必填项');
      }
    }
  }

  return { config, errors };
}

export function buildDryRunPath(format, model) {
  if (format === 'openai_responses') return '/v1/responses';
  if (format === 'claude') return '/v1/messages';
  if (format === 'gemini') {
    return `/v1beta/models/${model || 'gemini-2.5-flash'}:generateContent`;
  }
  return '/v1/chat/completions';
}

export function buildDryRunExample(format, model) {
  const samplePrompt =
    'My email is alice@example.com. Summarize the attached notes in three bullet points.';
  if (format === 'openai_responses') {
    return {
      model,
      instructions: 'You are a concise assistant.',
      input: [{ role: 'user', content: samplePrompt }],
      reasoning: { effort: 'low' },
    };
  }
  if (format === 'claude') {
    return {
      model,
      max_tokens: 1024,
      system: 'You are a concise assistant.',
      messages: [{ role: 'user', content: samplePrompt }],
    };
  }
  if (format === 'gemini') {
    return {
      systemInstruction: { parts: [{ text: 'You are a concise assistant.' }] },
      contents: [{ role: 'user', parts: [{ text: samplePrompt }] }],
      generationConfig: { maxOutputTokens: 1024 },
    };
  }
  return {
    model,
    messages: [
      { role: 'system', content: 'You are a concise assistant.' },
      { role: 'user', content: samplePrompt },
    ],
    stream: false,
  };
}
