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
import { Tag, Typography } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  EFFORT_LABEL_KEYS,
  formatBytes,
  resolveLocalizedPluginText,
  STAGE_LABEL_KEYS,
  STAGE_TAG_COLORS,
} from '../../../../pages/TaskPlugin/requestPluginUtils';

const { Text } = Typography;

const IMAGE_FORMAT_NAMES = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'image/avif': 'AVIF',
  'image/heic': 'HEIC',
  'image/bmp': 'BMP',
  'image/svg+xml': 'SVG',
};

function imageFormatName(mime) {
  if (!mime) return '-';
  return (
    IMAGE_FORMAT_NAMES[mime] ||
    String(mime)
      .replace(/^image\//, '')
      .toUpperCase()
  );
}

const CHANGE_OP_LABELS = {
  replace: '改写',
  add: '新增',
  remove: '删除',
  move: '移动',
  copy: '复制',
  test: '检查',
};

const VALUE_TYPE_LABELS = {
  string: '文本',
  number: '数字',
  boolean: '布尔值',
  array: '数组',
  object: '对象',
  null: '空值',
};

const FINDING_CATEGORY_LABELS = {
  email: '邮箱地址',
  phone: '手机号',
  id_card: '身份证号',
  bank_card: '银行卡号',
  api_key: 'API 密钥',
  ipv4: 'IP 地址',
  custom: '自定义规则',
};

const ATTACHMENT_KIND_LABELS = {
  image: '图片',
  document: '文档',
  audio: '音频',
  video: '视频',
  other: '文件',
};

const ATTACHMENT_REASON_LABELS = {
  unsupported: '不支持读取该类型文件文本',
  reference: '文件未包含在请求内',
  too_large: '文件过大',
  unreadable: '无法读取文件内容',
  limit: '达到本次请求检查上限',
  no_text: '文件中无可读文本',
  busy: '服务繁忙',
  not_rewritable: '无法改写该附件',
};

function formatChangeSummary(change, t) {
  if (!change) return '';
  if (change.type) {
    const typeLabel = VALUE_TYPE_LABELS[change.type]
      ? t(VALUE_TYPE_LABELS[change.type])
      : change.type;
    if (change.length !== undefined && change.length !== null) {
      if (change.type === 'string') {
        return t('{{type}}，{{count}} 字符', {
          type: typeLabel,
          count: change.length,
        });
      }
      if (change.type === 'array') {
        return t('{{type}}，{{count}} 项', {
          type: typeLabel,
          count: change.length,
        });
      }
      if (change.type === 'object') {
        return t('{{type}}，{{count}} 个字段', {
          type: typeLabel,
          count: change.length,
        });
      }
    }
    return typeLabel;
  }
  if (change.summary) return String(change.summary);
  if (
    typeof change.value === 'number' ||
    typeof change.value === 'boolean' ||
    change.value === null
  ) {
    return String(change.value);
  }
  if (typeof change.value === 'string' && change.value.length <= 64) {
    return change.value;
  }
  return '';
}

export const RequestPluginLogSection = ({ records }) => {
  const { t, i18n } = useTranslation();
  if (!Array.isArray(records) || records.length === 0) return null;

  return (
    <div className='space-y-2 max-w-[680px]'>
      {records.map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        if (!('plugin' in item) && item.truncated) {
          return (
            <div key={`truncated-${idx}`}>
              <Text type='tertiary' size='small'>
                {t('另有 {{count}} 个步骤未展示', { count: item.truncated })}
              </Text>
            </div>
          );
        }

        const displayName =
          resolveLocalizedPluginText(item.name, i18n.language) || item.plugin;
        const notice = resolveLocalizedPluginText(item.notice, i18n.language);
        const stageLabel = STAGE_LABEL_KEYS[item.stage]
          ? t(STAGE_LABEL_KEYS[item.stage])
          : item.stage;
        const findings = Array.isArray(item.findings) ? item.findings : [];
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const headersSet = Array.isArray(item.headers?.set)
          ? item.headers.set
          : [];
        const headersRemove = Array.isArray(item.headers?.remove)
          ? item.headers.remove
          : [];
        const headersOverridden = new Set(
          (item.headers?.overridden || []).map((h) => String(h).toLowerCase()),
        );
        const mediaList = Array.isArray(item.media) ? item.media : [];
        const attachments = Array.isArray(item.attachments)
          ? item.attachments
          : [];
        const checkedAttachmentCount = attachments.filter(
          (att) => att.status === 'checked' || att.status === 'truncated',
        ).length;
        const uncheckedAttachmentCount =
          attachments.length - checkedAttachmentCount;
        const effortLabel = item.reasoning_effort
          ? EFFORT_LABEL_KEYS[item.reasoning_effort]
            ? t(EFFORT_LABEL_KEYS[item.reasoning_effort])
            : item.reasoning_effort
          : '';

        return (
          <div
            key={`${item.plugin}-${item.stage}-${idx}`}
            className='rounded-lg border border-[var(--semi-color-border)] p-2.5 space-y-1.5 bg-[var(--semi-color-bg-1)]'
          >
            <div className='flex flex-wrap items-center gap-1.5'>
              <Text strong size='small'>
                {displayName}
              </Text>
              {item.plugin && displayName !== item.plugin && (
                <Text
                  type='tertiary'
                  size='small'
                  style={{ fontFamily: 'monospace' }}
                >
                  ({item.plugin})
                </Text>
              )}
              {item.stage && (
                <Tag
                  size='small'
                  color={STAGE_TAG_COLORS[item.stage] || 'cyan'}
                >
                  {stageLabel} ({item.stage})
                </Tag>
              )}
              {(item.masked ?? 0) > 0 && (
                <Tag size='small' color='violet'>
                  {t('已脱敏 {{count}} 处', { count: item.masked })}
                </Tag>
              )}
              {effortLabel && (
                <Tag size='small' color='indigo'>
                  {t('推理强度：{{effort}}', { effort: effortLabel })}
                </Tag>
              )}
              {item.unchecked && (
                <Tag size='small' color='amber'>
                  {item.audio ? t('音频未检查') : t('未检查')}
                </Tag>
              )}
              {item.rejected && (
                <Tag size='small' color='red'>
                  {item.stage === 'reply'
                    ? t('已中止 ({{code}})', {
                        code: item.rejected.code || 'rejected',
                      })
                    : t('已拦截 ({{code}})', {
                        code: item.rejected.code || 'rejected',
                      })}
                </Tag>
              )}
            </div>

            {notice && (
              <div className='text-xs text-[var(--semi-color-text-1)] break-words'>
                {notice}
              </div>
            )}

            {findings.length > 0 && (
              <div className='flex flex-wrap items-center gap-1.5 text-xs'>
                <Text type='tertiary' size='small'>
                  {t('命中规则')}：
                </Text>
                {findings.map((finding, fIdx) => {
                  const ruleName =
                    finding.rule ||
                    (FINDING_CATEGORY_LABELS[finding.category]
                      ? t(FINDING_CATEGORY_LABELS[finding.category])
                      : finding.category) ||
                    '-';
                  return (
                    <Tag key={fIdx} size='small' color='orange'>
                      {ruleName} × {finding.count ?? 1}
                    </Tag>
                  );
                })}
              </div>
            )}

            {mediaList.length > 0 && (
              <div className='space-y-1 text-xs'>
                <Text type='tertiary' size='small'>
                  {t('媒体重编码')}：
                </Text>
                {mediaList.map((media, mIdx) => {
                  const fromBytes = media.from?.bytes;
                  const toBytes = media.to?.bytes;
                  return (
                    <div
                      key={media.index ?? mIdx}
                      className='flex flex-wrap items-center gap-1.5'
                    >
                      <Tag size='small' color='blue'>
                        {t('图片 #{{index}}', {
                          index: (media.index ?? mIdx) + 1,
                        })}
                      </Tag>
                      <span>
                        {imageFormatName(media.from?.mime)}{' '}
                        {formatBytes(fromBytes)} →{' '}
                        {imageFormatName(media.to?.mime)} {formatBytes(toBytes)}
                      </span>
                      {media.lossless && (
                        <Tag size='small' color='green'>
                          {t('无损')}
                        </Tag>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {changes.length > 0 && (
              <div className='space-y-1'>
                {changes.map((change, cIdx) => {
                  const opLabel = CHANGE_OP_LABELS[change.op]
                    ? t(CHANGE_OP_LABELS[change.op])
                    : change.op;
                  const target = change.from
                    ? `${change.from} → ${change.path}`
                    : change.path;
                  const summary = formatChangeSummary(change, t);
                  return (
                    <div
                      key={cIdx}
                      className='flex flex-wrap items-center gap-1.5 text-xs'
                    >
                      <Tag size='small' color='grey'>
                        {opLabel}
                      </Tag>
                      <span
                        className={`font-mono break-all ${
                          change.overridden
                            ? 'line-through text-[var(--semi-color-text-2)]'
                            : ''
                        }`}
                      >
                        {target}
                      </span>
                      {summary && (
                        <Text type='tertiary' size='small'>
                          ({summary})
                        </Text>
                      )}
                      {change.overridden && (
                        <Tag size='small' color='amber'>
                          {t('已被渠道设置覆盖')}
                        </Tag>
                      )}
                    </div>
                  );
                })}
                {(item.more_changes ?? 0) > 0 && (
                  <Text type='tertiary' size='small'>
                    {t('另有 {{count}} 项变更', { count: item.more_changes })}
                  </Text>
                )}
              </div>
            )}

            {headersSet.length > 0 && (
              <div className='text-xs flex flex-wrap items-center gap-1'>
                <Text type='tertiary' size='small'>
                  {t('设置请求头')}：
                </Text>
                {headersSet.map((h) => (
                  <Tag
                    key={h}
                    size='small'
                    color={
                      headersOverridden.has(String(h).toLowerCase())
                        ? 'amber'
                        : 'grey'
                    }
                  >
                    {h}
                    {headersOverridden.has(String(h).toLowerCase())
                      ? ` (${t('已覆盖')})`
                      : ''}
                  </Tag>
                ))}
              </div>
            )}

            {headersRemove.length > 0 && (
              <div className='text-xs flex flex-wrap items-center gap-1'>
                <Text type='tertiary' size='small'>
                  {t('移除请求头')}：
                </Text>
                {headersRemove.map((h) => (
                  <Tag key={h} size='small' color='grey'>
                    {h}
                  </Tag>
                ))}
              </div>
            )}

            {attachments.length > 0 && (
              <div className='space-y-0.5 text-xs'>
                <div className='flex flex-wrap items-center gap-1.5'>
                  <Text type='tertiary' size='small'>
                    {t('附件检查')}：
                  </Text>
                  <Text type='tertiary' size='small'>
                    {t('已检查 {{checked}} / 未检查 {{unchecked}}', {
                      checked: checkedAttachmentCount,
                      unchecked: uncheckedAttachmentCount,
                    })}
                  </Text>
                </div>
                {attachments.map((att, aIdx) => {
                  const kindLabel = ATTACHMENT_KIND_LABELS[att.kind]
                    ? t(ATTACHMENT_KIND_LABELS[att.kind])
                    : att.kind;
                  const reasonLabel = att.reason
                    ? ATTACHMENT_REASON_LABELS[att.reason]
                      ? t(ATTACHMENT_REASON_LABELS[att.reason])
                      : att.reason
                    : '';
                  return (
                    <div key={aIdx} className='flex flex-wrap items-center gap-1.5'>
                      <span>{kindLabel}</span>
                      <Tag
                        size='small'
                        color={
                          att.status === 'checked'
                            ? 'green'
                            : att.status === 'truncated'
                              ? 'amber'
                              : 'grey'
                        }
                      >
                        {att.status === 'checked'
                          ? t('已检查')
                          : att.status === 'truncated'
                            ? t('仅检查前部内容')
                            : t('未检查')}
                      </Tag>
                      {reasonLabel && (
                        <Text type='tertiary' size='small'>
                          {reasonLabel}
                        </Text>
                      )}
                      {att.rewritten && (
                        <Tag size='small' color='blue'>
                          {t('已改写')}
                        </Tag>
                      )}
                    </div>
                  );
                })}
                {(item.more_attachments ?? 0) > 0 && (
                  <Text type='tertiary' size='small'>
                    {t('另有 {{count}} 个附件', { count: item.more_attachments })}
                  </Text>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const RequestPluginAdminTrace = ({ steps }) => {
  const { t } = useTranslation();
  if (!Array.isArray(steps) || steps.length === 0) return null;

  return (
    <div className='space-y-2 max-w-[680px]'>
      {steps.map((step, idx) => {
        if (!step || typeof step !== 'object') return null;
        const stageLabel = STAGE_LABEL_KEYS[step.stage]
          ? t(STAGE_LABEL_KEYS[step.stage])
          : step.stage;
        const errText = step.error_class || step.error;
        const findings = Array.isArray(step.findings) ? step.findings : [];
        const changes = Array.isArray(step.changes) ? step.changes : [];

        return (
          <div
            key={`${step.instance || step.plugin}-${step.stage}-${idx}`}
            className='rounded-lg border border-[var(--semi-color-border)] p-2.5 space-y-1 bg-[var(--semi-color-bg-1)] text-xs'
          >
            <div className='flex flex-wrap items-center gap-1.5'>
              <Text strong size='small'>
                {step.name || step.instance || step.plugin}
              </Text>
              {step.instance && step.name && (
                <Text
                  type='tertiary'
                  size='small'
                  style={{ fontFamily: 'monospace' }}
                >
                  ({step.instance})
                </Text>
              )}
              {step.plugin && (
                <Tag size='small' color='violet'>
                  {step.plugin}
                  {step.version ? `@${step.version}` : ''}
                </Tag>
              )}
              {step.stage && (
                <Tag
                  size='small'
                  color={STAGE_TAG_COLORS[step.stage] || 'cyan'}
                >
                  {stageLabel} ({step.stage})
                </Tag>
              )}
              {step.action && (
                <Tag
                  size='small'
                  color={
                    step.action === 'reject'
                      ? 'red'
                      : step.action === 'error'
                        ? 'amber'
                        : step.action === 'modify' || step.action === 'rewrite'
                          ? 'blue'
                          : 'grey'
                  }
                >
                  {step.action}
                </Tag>
              )}
              {step.duration_ms !== undefined && step.duration_ms !== null && (
                <Tag size='small' color='grey'>
                  {t('{{ms}} ms', { ms: step.duration_ms })}
                </Tag>
              )}
            </div>

            {errText && (
              <div className='flex flex-wrap items-center gap-1.5'>
                <Tag size='small' color='red'>
                  {t('错误类型')}
                </Tag>
                <span className='font-mono text-red-500 break-all'>
                  {errText}
                </span>
              </div>
            )}

            {(step.rule || findings.length > 0) && (
              <div className='flex flex-wrap items-center gap-1.5'>
                <Text type='tertiary' size='small'>
                  {t('规则')}：
                </Text>
                {step.rule && (
                  <Tag size='small' color='orange'>
                    {step.rule}
                  </Tag>
                )}
                {findings.map((f, fIdx) => (
                  <Tag key={fIdx} size='small' color='orange'>
                    {f.rule || f.category || '-'} × {f.count ?? 1}
                  </Tag>
                ))}
              </div>
            )}

            {changes.length > 0 && (
              <div className='space-y-0.5'>
                {changes.map((change, cIdx) => {
                  const opLabel = CHANGE_OP_LABELS[change.op]
                    ? t(CHANGE_OP_LABELS[change.op])
                    : change.op;
                  const target = change.from
                    ? `${change.from} → ${change.path}`
                    : change.path;
                  const summary = formatChangeSummary(change, t);
                  return (
                    <div
                      key={cIdx}
                      className='flex flex-wrap items-center gap-1.5'
                    >
                      <Tag size='small' color='grey'>
                        {opLabel}
                      </Tag>
                      <span
                        className={`font-mono break-all ${
                          change.overridden
                            ? 'line-through text-[var(--semi-color-text-2)]'
                            : ''
                        }`}
                      >
                        {target}
                      </span>
                      {summary && (
                        <Text type='tertiary' size='small'>
                          ({summary})
                        </Text>
                      )}
                      {change.overridden && (
                        <Tag size='small' color='amber'>
                          {t('已被渠道设置覆盖')}
                        </Tag>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default RequestPluginLogSection;
