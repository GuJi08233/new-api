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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Banner,
  Button,
  Checkbox,
  Empty,
  Input,
  Modal,
  Radio,
  RadioGroup,
  Select,
  Space,
  Spin,
  Switch,
  TabPane,
  Tabs,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import {
  IconCopy,
  IconDelete,
  IconPlay,
  IconRefresh,
  IconStop,
} from '@douyinfe/semi-icons';
import { API, copy, showError, showSuccess } from '../../../../helpers';

const { Text } = Typography;

const REDACTED_MARKER = '[REDACTED]';

const VIRTUAL_MODEL_PRESETS = [
  'request-capture',
  'claude-capture',
  'gpt-5-capture',
  'gemini-capture',
];

const TRANSPORT_OR_UNSAFE_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'content-type',
  'content-encoding',
  'accept-encoding',
  'expect',
  'authorization',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'mj-api-secret',
  'new-api-user',
  'cookie',
  'cookie2',
  'set-cookie',
  'set-cookie2',
  'forwarded',
  'x-real-ip',
  'true-client-ip',
  'x-client-ip',
  'x-cluster-client-ip',
  'via',
  'cdn-loop',
  'origin',
  'referer',
]);

const SESSION_ID_HEADER_NAMES = new Set([
  'x-claude-code-session-id',
  'session_id',
  'session-id',
  'x-session-id',
  'x-opencode-session',
  'x-opencode-session-id',
  'x-deepseek-harness-session-id',
  'x-astrbot-conversation-id',
  'thread_id',
  'thread-id',
]);

const UUID_HEADER_NAMES = new Set(['x-client-request-id', 'x-request-id']);

const PASSTHROUGH_DYNAMIC_HEADER_NAMES = new Set([
  'x-codex-turn-state',
  'x-codex-turn-metadata',
  'x-codex-window-id',
  'x-codex-parent-thread-id',
]);

const BODY_CONVERSATION_KEYS = new Set([
  'model',
  'stream',
  'messages',
  'input',
  'contents',
  'prompt',
  'tools',
]);

const DURATION_OPTIONS = [
  { label: '5 分钟', value: 300 },
  { label: '10 分钟', value: 600 },
  { label: '15 分钟', value: 900 },
  { label: '30 分钟', value: 1800 },
];

const MAX_ITEMS_OPTIONS = [
  { label: '最近 5 条', value: 5 },
  { label: '最近 10 条', value: 10 },
  { label: '最近 20 条', value: 20 },
];

const EMPTY_SNAPSHOT = {
  channel_id: 0,
  recording: false,
  model_name: 'request-capture',
  only_self: true,
  started_at: 0,
  expires_at: 0,
  max_items: 10,
  items: [],
};

const isExcludedHeaderName = (name, value) => {
  const lower = String(name || '').toLowerCase();
  if (!lower) return { excluded: true, reason: 'transport' };
  if (value === REDACTED_MARKER) {
    return { excluded: true, reason: 'sensitive' };
  }
  if (TRANSPORT_OR_UNSAFE_HEADERS.has(lower)) {
    return { excluded: true, reason: 'transport' };
  }
  if (
    lower.startsWith('x-forwarded-') ||
    lower.startsWith('cf-') ||
    lower.startsWith('sec-websocket-') ||
    lower.startsWith('sec-fetch-') ||
    lower.startsWith('sec-ch-')
  ) {
    return { excluded: true, reason: 'transport' };
  }
  if (
    lower.endsWith('-token') ||
    lower.endsWith('-secret') ||
    lower.endsWith('-api-key') ||
    lower.endsWith('-apikey')
  ) {
    return { excluded: true, reason: 'sensitive' };
  }
  return { excluded: false, reason: '' };
};

const getDefaultHeaderValueMode = (name) => {
  const lower = String(name || '').toLowerCase();
  if (SESSION_ID_HEADER_NAMES.has(lower)) {
    return 'session_id';
  }
  if (UUID_HEADER_NAMES.has(lower)) {
    return 'uuid';
  }
  if (PASSTHROUGH_DYNAMIC_HEADER_NAMES.has(lower)) {
    return 'client_header';
  }
  return 'literal';
};

const resolveHeaderOverrideValue = (name, literalValue, mode) => {
  switch (mode) {
    case 'client_header':
      return `{client_header:${name}}`;
    case 'session_id':
      return '{session_id}';
    case 'uuid':
      return '{uuid}';
    default:
      return literalValue;
  }
};

const formatTimestamp = (ms) => {
  if (!ms) return '-';
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(ms);
  }
};

const formatBytes = (size) => {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};

const formatHeadersLines = (headersMap) => {
  const keys = Object.keys(headersMap || {}).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );
  const lines = [];
  for (const key of keys) {
    const vals = Array.isArray(headersMap[key]) ? headersMap[key] : [];
    for (const val of vals) {
      lines.push(`${key}: ${val}`);
    }
  }
  return lines.join('\n');
};

const escapeSingleQuote = (str) => String(str || '').replace(/'/g, `'\\''`);

const buildRedactedCurl = (item) => {
  if (!item) return '';
  const hasUpstream =
    item.upstream_url && item.upstream_url !== '(virtual-capture-mock)';
  const url = hasUpstream ? item.upstream_url : item.client_path || '';
  const lines = [
    `curl -X ${item.method || 'POST'} '${escapeSingleQuote(url)}'`,
  ];
  const headersMap =
    hasUpstream && Object.keys(item.upstream_headers || {}).length > 0
      ? item.upstream_headers
      : item.client_headers || {};
  const keys = Object.keys(headersMap).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );
  for (const key of keys) {
    const vals = Array.isArray(headersMap[key]) ? headersMap[key] : [];
    for (const val of vals) {
      lines.push(`  -H '${escapeSingleQuote(`${key}: ${val}`)}'`);
    }
  }
  if (item.request_body && !item.request_body_binary) {
    lines.push(`  --data-raw '${escapeSingleQuote(item.request_body)}'`);
  }
  return lines.join(' \\\n');
};

const summarizeJsonValue = (val) => {
  try {
    const text = typeof val === 'string' ? val : JSON.stringify(val);
    if (text.length > 120) {
      return `${text.slice(0, 120)}...`;
    }
    return text;
  } catch {
    return String(val);
  }
};

const ChannelRequestCaptureModal = ({
  visible,
  onCancel,
  channelId,
  channelName,
  initialMode,
  passThroughBodyEnabled,
  passThroughHeadersEnabled,
  onApplyHeaderOverride,
  onApplyParamOverride,
}) => {
  const { t } = useTranslation();
  const hasChannel = Boolean(channelId && Number(channelId) > 0);
  const resolvedDefaultMode =
    initialMode === 'virtual' || !hasChannel ? 'virtual' : 'channel';
  const [captureMode, setCaptureMode] = useState(resolvedDefaultMode);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(600);
  const [maxItems, setMaxItems] = useState(10);
  const [virtualModelName, setVirtualModelName] = useState('request-capture');
  const [virtualOnlySelf, setVirtualOnlySelf] = useState(true);
  const [snapshot, setSnapshot] = useState(EMPTY_SNAPSHOT);
  const [selectedId, setSelectedId] = useState('');
  const [headerSource, setHeaderSource] = useState('client');
  const [selectedHeaders, setSelectedHeaders] = useState({});
  const [headerModes, setHeaderModes] = useState({});
  const [selectedBodyFields, setSelectedBodyFields] = useState({});
  const [bodyKeepOrigin, setBodyKeepOrigin] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (visible) {
      setCaptureMode(
        initialMode === 'virtual' || !hasChannel ? 'virtual' : 'channel',
      );
    }
  }, [visible, initialMode, hasChannel]);

  const apiBase = useMemo(() => {
    if (captureMode === 'virtual') {
      return '/api/channel/request_capture/virtual';
    }
    return hasChannel ? `/api/channel/${channelId}/request_capture` : '';
  }, [captureMode, hasChannel, channelId]);

  const fetchSnapshot = useCallback(
    async ({ silent = false } = {}) => {
      if (!apiBase) return;
      if (!silent) setLoading(true);
      try {
        const res = await API.get(apiBase);
        if (res.data?.success && res.data?.data) {
          const next = res.data.data;
          setSnapshot(next);
          if (captureMode === 'virtual') {
            if (next.model_name) setVirtualModelName(next.model_name);
            if (typeof next.only_self === 'boolean') {
              setVirtualOnlySelf(next.only_self);
            }
          }
          setSelectedId((prev) => {
            const list = next.items || [];
            if (prev && list.some((item) => item.id === prev)) {
              return prev;
            }
            return list[0]?.id || '';
          });
        } else if (!silent) {
          showError(res.data?.message || t('获取请求录制状态失败'));
        }
      } catch (error) {
        if (!silent) {
          showError(error?.message || t('获取请求录制状态失败'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [apiBase, captureMode, t],
  );

  useEffect(() => {
    if (visible && apiBase) {
      setSnapshot(EMPTY_SNAPSHOT);
      setSelectedId('');
      fetchSnapshot();
    }
  }, [visible, apiBase, fetchSnapshot]);

  // Poll captured requests while recording is active and modal is visible.
  useEffect(() => {
    if (!visible || !apiBase || !snapshot.recording) {
      return undefined;
    }
    const timer = setInterval(() => {
      fetchSnapshot({ silent: true });
    }, 2500);
    return () => clearInterval(timer);
  }, [visible, apiBase, snapshot.recording, fetchSnapshot]);

  // Update remaining countdown timer while recording is active.
  useEffect(() => {
    if (!visible || !snapshot.recording) {
      return undefined;
    }
    setNowMs(Date.now());
    const ticker = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [visible, snapshot.recording]);

  const selectedItem = useMemo(() => {
    const items = snapshot.items || [];
    if (!items.length) return null;
    return items.find((item) => item.id === selectedId) || items[0];
  }, [snapshot.items, selectedId]);

  const hasUpstreamHeaders = useMemo(
    () => Object.keys(selectedItem?.upstream_headers || {}).length > 0,
    [selectedItem],
  );

  useEffect(() => {
    if (!hasUpstreamHeaders && headerSource === 'upstream') {
      setHeaderSource('client');
    }
  }, [hasUpstreamHeaders, headerSource]);

  const headerRows = useMemo(() => {
    if (!selectedItem) return [];
    const rawMap =
      headerSource === 'upstream' && hasUpstreamHeaders
        ? selectedItem.upstream_headers || {}
        : selectedItem.client_headers || {};
    return Object.keys(rawMap)
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map((name) => {
        const vals = Array.isArray(rawMap[name]) ? rawMap[name] : [];
        const joined = vals.join(', ');
        const { excluded, reason } = isExcludedHeaderName(name, joined);
        return {
          name,
          value: joined,
          excluded,
          reason,
          defaultMode: getDefaultHeaderValueMode(name),
        };
      });
  }, [selectedItem, headerSource, hasUpstreamHeaders]);

  // Reset header selections whenever the selected request or source changes.
  useEffect(() => {
    const nextSelected = {};
    const nextModes = {};
    for (const row of headerRows) {
      nextSelected[row.name] = !row.excluded;
      nextModes[row.name] = row.defaultMode;
    }
    setSelectedHeaders(nextSelected);
    setHeaderModes(nextModes);
  }, [headerRows]);

  const parsedBodyObject = useMemo(() => {
    if (!selectedItem?.request_body || selectedItem.request_body_binary) {
      return null;
    }
    try {
      const parsed = JSON.parse(selectedItem.request_body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }, [selectedItem]);

  const bodyEntries = useMemo(() => {
    if (!parsedBodyObject) return [];
    return Object.entries(parsedBodyObject).map(([key, value]) => ({
      key,
      value,
      isConversationKey: BODY_CONVERSATION_KEYS.has(key),
      preview: summarizeJsonValue(value),
    }));
  }, [parsedBodyObject]);

  useEffect(() => {
    const next = {};
    for (const entry of bodyEntries) {
      next[entry.key] = !entry.isConversationKey;
    }
    setSelectedBodyFields(next);
  }, [bodyEntries]);

  const formattedBodyText = useMemo(() => {
    if (!selectedItem?.request_body) return '';
    if (parsedBodyObject) {
      return JSON.stringify(parsedBodyObject, null, 2);
    }
    return selectedItem.request_body;
  }, [selectedItem, parsedBodyObject]);

  const remainingSeconds = useMemo(() => {
    if (!snapshot.recording || !snapshot.expires_at) return 0;
    return Math.max(0, Math.floor((snapshot.expires_at - nowMs) / 1000));
  }, [snapshot.recording, snapshot.expires_at, nowMs]);

  const handleStart = async () => {
    if (!apiBase) return;
    setActionBusy(true);
    try {
      const payload =
        captureMode === 'virtual'
          ? {
              model_name: virtualModelName.trim() || 'request-capture',
              duration_seconds: durationSeconds,
              max_items: maxItems,
              clear: false,
              only_self: virtualOnlySelf,
            }
          : {
              duration_seconds: durationSeconds,
              max_items: maxItems,
              clear: false,
            };
      const res = await API.post(`${apiBase}/start`, payload);
      if (res.data?.success && res.data?.data) {
        setSnapshot(res.data.data);
        showSuccess(
          captureMode === 'virtual'
            ? t('已开启虚拟录制模型，请直接向该模型发送请求')
            : t('已开始录制该渠道的真实请求'),
        );
      } else {
        showError(res.data?.message || t('开始录制失败'));
      }
    } catch (error) {
      showError(error?.message || t('开始录制失败'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleStop = async () => {
    if (!apiBase) return;
    setActionBusy(true);
    try {
      const res = await API.post(`${apiBase}/stop`);
      if (res.data?.success && res.data?.data) {
        setSnapshot(res.data.data);
        showSuccess(t('已停止录制，已捕获的请求记录已保留'));
      } else {
        showError(res.data?.message || t('停止录制失败'));
      }
    } catch (error) {
      showError(error?.message || t('停止录制失败'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleClear = async () => {
    if (!apiBase) return;
    setActionBusy(true);
    try {
      const res = await API.delete(apiBase);
      if (res.data?.success && res.data?.data) {
        setSnapshot(res.data.data);
        setSelectedId('');
        showSuccess(t('已清空录制记录'));
      } else {
        showError(res.data?.message || t('清空记录失败'));
      }
    } catch (error) {
      showError(error?.message || t('清空记录失败'));
    } finally {
      setActionBusy(false);
    }
  };

  const buildSelectedHeaderOverrideMap = () => {
    const out = {};
    for (const row of headerRows) {
      if (!selectedHeaders[row.name]) continue;
      const mode = headerModes[row.name] || 'literal';
      const val = resolveHeaderOverrideValue(row.name, row.value, mode);
      if (val !== '') {
        out[row.name] = val;
      }
    }
    return out;
  };

  const handleApplyHeaders = (applyMode) => {
    const map = buildSelectedHeaderOverrideMap();
    if (Object.keys(map).length === 0) {
      showError(t('请至少勾选一个请求头'));
      return;
    }
    onApplyHeaderOverride?.(map, applyMode);
  };

  const handleCopyHeadersJson = async () => {
    const map = buildSelectedHeaderOverrideMap();
    if (Object.keys(map).length === 0) {
      showError(t('请至少勾选一个请求头'));
      return;
    }
    if (await copy(JSON.stringify(map, null, 2))) {
      showSuccess(t('已复制请求头 JSON'));
    } else {
      showError(t('复制失败'));
    }
  };

  const buildSelectedBodyOperations = () => {
    const ops = [];
    for (const entry of bodyEntries) {
      if (!selectedBodyFields[entry.key]) continue;
      ops.push({
        mode: 'set',
        path: entry.key,
        value: entry.value,
        ...(bodyKeepOrigin ? { keep_origin: true } : {}),
      });
    }
    return ops;
  };

  const handleApplyBodyOps = (applyMode) => {
    const ops = buildSelectedBodyOperations();
    if (ops.length === 0) {
      showError(t('请至少勾选一个请求体字段'));
      return;
    }
    onApplyParamOverride?.(ops, applyMode);
  };

  const handleCopyText = async (text, successMsg) => {
    if (!text) return;
    if (await copy(text)) {
      showSuccess(successMsg);
    } else {
      showError(t('复制失败'));
    }
  };

  const selectRecommendedHeaders = () => {
    const next = {};
    for (const row of headerRows) {
      next[row.name] = !row.excluded;
    }
    setSelectedHeaders(next);
  };

  const selectNoHeaders = () => {
    const next = {};
    for (const row of headerRows) {
      next[row.name] = false;
    }
    setSelectedHeaders(next);
  };

  const valueModeOptions = useMemo(
    () => [
      { label: t('固定捕获值'), value: 'literal' },
      { label: t('透传客户端 ({client_header})'), value: 'client_header' },
      { label: t('动态会话 ID ({session_id})'), value: 'session_id' },
      { label: t('随机 UUID ({uuid})'), value: 'uuid' },
    ],
    [t],
  );

  const items = snapshot.items || [];
  const selectedHeaderCount = headerRows.filter(
    (row) => selectedHeaders[row.name],
  ).length;
  const selectedBodyCount = bodyEntries.filter(
    (entry) => selectedBodyFields[entry.key],
  ).length;
  const canWriteToChannel = Boolean(onApplyHeaderOverride);

  return (
    <Modal
      visible={visible}
      onCancel={onCancel}
      footer={null}
      width={1080}
      style={{ maxWidth: '96vw' }}
      bodyStyle={{ maxHeight: '80vh', overflowY: 'auto', paddingTop: 12 }}
      title={
        <div className='flex items-center gap-2 flex-wrap'>
          <span>{t('渠道请求短时录制与复用')}</span>
          {captureMode === 'virtual' ? (
            <Tag color='purple'>
              {t('虚拟录制模型')} · {snapshot.model_name || virtualModelName}
            </Tag>
          ) : (
            channelName && <Tag color='blue'>{channelName}</Tag>
          )}
          {snapshot.recording ? (
            <Tag color='green'>
              {t('录制中')} · {Math.floor(remainingSeconds / 60)}:
              {String(remainingSeconds % 60).padStart(2, '0')}
            </Tag>
          ) : (
            <Tag color='grey'>{t('未录制')}</Tag>
          )}
        </div>
      }
    >
      <div className='space-y-3'>
        {hasChannel && (
          <div className='flex items-center justify-between flex-wrap gap-2'>
            <RadioGroup
              type='button'
              buttonSize='small'
              value={captureMode}
              onChange={(e) => setCaptureMode(e.target.value)}
            >
              <Radio value='virtual'>{t('虚拟录制模型（免上游）')}</Radio>
              <Radio value='channel'>{t('本渠道实时录制')}</Radio>
            </RadioGroup>
            <Text type='tertiary' size='small'>
              {captureMode === 'virtual'
                ? t(
                    '免上游、免扣费：直接请求指定录制模型名即可捕获，且可在任意渠道编辑页复用',
                  )
                : t(
                    '捕获经过当前真实渠道的请求，同时对照客户端原始头与上游实际发出头',
                  )}
            </Text>
          </div>
        )}

        {captureMode === 'channel' &&
          (!passThroughBodyEnabled || !passThroughHeadersEnabled) && (
            <Banner
              type='info'
              fullMode={false}
              closeIcon={null}
              description={t(
                '提示：如需完整抓下真实客户端（如 Claude Code / Codex）的原始请求头和请求体，建议先开启当前渠道的「全部透传」并保存，再开始录制并发送一次请求。',
              )}
            />
          )}

        {captureMode === 'virtual' && (
          <Banner
            type='info'
            fullMode={false}
            closeIcon={null}
            description={t(
              '虚拟录制模型不会调用任何上游渠道、不扣费，支持 OpenAI Chat / Responses / Anthropic Messages / Gemini 的流式与非流式模拟返回。客户端可直接请求下方填写的模型名（录制中也会出现在 /v1/models 列表）。',
            )}
          />
        )}

        {/* Controls Bar */}
        <div className='space-y-2.5 p-3 rounded-lg border border-semi-color-border bg-semi-color-fill-0'>
          {captureMode === 'virtual' && (
            <div className='flex flex-wrap items-center gap-2'>
              <Text strong size='small'>
                {t('录制模型名')}
              </Text>
              <Input
                size='small'
                value={virtualModelName}
                onChange={(val) => setVirtualModelName(val)}
                disabled={snapshot.recording}
                placeholder='request-capture'
                style={{ width: 220 }}
              />
              <Button
                size='small'
                theme='borderless'
                icon={<IconCopy />}
                onClick={() =>
                  handleCopyText(
                    snapshot.recording
                      ? snapshot.model_name
                      : virtualModelName.trim() || 'request-capture',
                    t('已复制录制模型名'),
                  )
                }
              >
                {t('复制模型名')}
              </Button>
              {!snapshot.recording && (
                <Space spacing='tight' wrap>
                  {VIRTUAL_MODEL_PRESETS.map((presetName) => (
                    <Tag
                      key={presetName}
                      size='small'
                      color={virtualModelName === presetName ? 'blue' : 'grey'}
                      className='cursor-pointer'
                      onClick={() => setVirtualModelName(presetName)}
                    >
                      {presetName}
                    </Tag>
                  ))}
                </Space>
              )}
              <div className='flex items-center gap-1.5 ml-auto'>
                <Switch
                  size='small'
                  checked={virtualOnlySelf}
                  disabled={snapshot.recording}
                  onChange={setVirtualOnlySelf}
                />
                <Text size='small'>{t('仅拦截当前管理员账号')}</Text>
              </div>
            </div>
          )}

          <div className='flex flex-wrap items-center justify-between gap-2'>
            <Space wrap>
              <Select
                size='small'
                value={durationSeconds}
                onChange={(val) => setDurationSeconds(val)}
                disabled={snapshot.recording}
                style={{ width: 110 }}
                optionList={DURATION_OPTIONS.map((opt) => ({
                  label: t(opt.label),
                  value: opt.value,
                }))}
              />
              <Select
                size='small'
                value={maxItems}
                onChange={(val) => setMaxItems(val)}
                disabled={snapshot.recording}
                style={{ width: 115 }}
                optionList={MAX_ITEMS_OPTIONS.map((opt) => ({
                  label: t(opt.label),
                  value: opt.value,
                }))}
              />
              {!snapshot.recording ? (
                <Button
                  type='primary'
                  theme='solid'
                  size='small'
                  icon={<IconPlay />}
                  loading={actionBusy}
                  onClick={handleStart}
                >
                  {t('开始录制')}
                </Button>
              ) : (
                <Button
                  type='warning'
                  theme='solid'
                  size='small'
                  icon={<IconStop />}
                  loading={actionBusy}
                  onClick={handleStop}
                >
                  {t('停止录制')}
                </Button>
              )}
              <Button
                size='small'
                icon={<IconRefresh />}
                loading={loading}
                onClick={() => fetchSnapshot()}
              >
                {t('刷新')}
              </Button>
              <Button
                size='small'
                type='danger'
                icon={<IconDelete />}
                disabled={items.length === 0 && !snapshot.recording}
                loading={actionBusy}
                onClick={handleClear}
              >
                {t('清空')}
              </Button>
            </Space>
            <Text type='tertiary' size='small'>
              {t(
                '敏感凭据（Authorization / API Key / Cookie）会自动脱敏，仅暂存内存/Redis，不落库',
              )}
            </Text>
          </div>
        </div>

        <Spin spinning={loading}>
          {items.length === 0 ? (
            <div className='py-10'>
              <Empty
                title={
                  snapshot.recording
                    ? captureMode === 'virtual'
                      ? t('正在等待请求命中虚拟录制模型...')
                      : t('正在等待请求进入该渠道...')
                    : t('暂无录制到的请求')
                }
                description={
                  snapshot.recording
                    ? captureMode === 'virtual'
                      ? t(
                          '请使用你的客户端（带当前管理员账号的 API Key）直接请求模型 {{model}}，页面每 2.5 秒会自动刷新。',
                          {
                            model:
                              snapshot.model_name ||
                              virtualModelName ||
                              'request-capture',
                          },
                        )
                      : t(
                          '请现在使用你的客户端向该渠道发送一次请求，页面每 2.5 秒会自动刷新。',
                        )
                    : t(
                        '点击上方「开始录制」，再使用客户端发起一次请求即可捕获。',
                      )
                }
              />
            </div>
          ) : (
            <div className='grid grid-cols-1 lg:grid-cols-12 gap-3'>
              {/* Left: Captured Request List */}
              <div className='lg:col-span-4 space-y-2 max-h-[54vh] overflow-y-auto pr-1'>
                {items.map((item) => {
                  const active = selectedItem?.id === item.id;
                  const statusOk =
                    item.upstream_status >= 200 && item.upstream_status < 300;
                  const isVirtualItem =
                    item.upstream_url === '(virtual-capture-mock)';
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        active
                          ? 'border-semi-color-primary bg-semi-color-primary-light-default'
                          : 'border-semi-color-border hover:bg-semi-color-fill-0'
                      }`}
                    >
                      <div className='flex items-center justify-between gap-1 mb-1'>
                        <Space spacing='tight'>
                          <Tag size='small' color='blue'>
                            {item.method || 'POST'}
                          </Tag>
                          {item.upstream_status ? (
                            <Tag
                              size='small'
                              color={statusOk ? 'green' : 'red'}
                            >
                              {item.upstream_status}
                            </Tag>
                          ) : item.error ? (
                            <Tag size='small' color='red'>
                              ERR
                            </Tag>
                          ) : null}
                          {isVirtualItem ? (
                            <Tag size='small' color='purple'>
                              {t('虚拟录制')}
                            </Tag>
                          ) : item.pass_through_body &&
                            item.pass_through_headers ? (
                            <Tag size='small' color='cyan'>
                              {t('全透传')}
                            </Tag>
                          ) : item.pass_through_headers ? (
                            <Tag size='small' color='cyan'>
                              {t('头透传')}
                            </Tag>
                          ) : null}
                        </Space>
                        <Text type='tertiary' size='small'>
                          {formatTimestamp(item.captured_at)}
                        </Text>
                      </div>
                      <div className='text-xs font-mono truncate'>
                        {item.client_path || '-'}
                      </div>
                      <div className='flex items-center justify-between text-xs text-semi-color-text-2 mt-1'>
                        <span className='truncate'>
                          {item.origin_model || item.upstream_model || '-'}
                        </span>
                        <span className='shrink-0 ml-2'>
                          {item.duration_ms ? `${item.duration_ms}ms` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right: Inspector & One-Click Copy */}
              <div className='lg:col-span-8 border border-semi-color-border rounded-lg p-3 min-w-0'>
                {selectedItem && (
                  <Tabs type='line' size='small'>
                    {/* Tab 1: Header Extraction */}
                    <TabPane
                      tab={`${t('提取请求头')} (${selectedHeaderCount}/${headerRows.length})`}
                      itemKey='headers'
                    >
                      <div className='space-y-3 pt-2'>
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                          {hasUpstreamHeaders ? (
                            <RadioGroup
                              type='button'
                              buttonSize='small'
                              value={headerSource}
                              onChange={(e) => setHeaderSource(e.target.value)}
                            >
                              <Radio value='client'>
                                {t('客户端原始请求头')}
                              </Radio>
                              <Radio value='upstream'>
                                {t('实际发往上游请求头')}
                              </Radio>
                            </RadioGroup>
                          ) : (
                            <Tag size='small' color='blue'>
                              {t('客户端原始请求头')}
                            </Tag>
                          )}
                          <Space spacing='tight'>
                            <Button
                              size='small'
                              theme='borderless'
                              onClick={selectRecommendedHeaders}
                            >
                              {t('仅选特征头')}
                            </Button>
                            <Button
                              size='small'
                              theme='borderless'
                              onClick={selectNoHeaders}
                            >
                              {t('取消全选')}
                            </Button>
                          </Space>
                        </div>

                        <div className='max-h-[34vh] overflow-y-auto border border-semi-color-border rounded-md divide-y divide-semi-color-border'>
                          {headerRows.map((row) => (
                            <div
                              key={row.name}
                              className='p-2 flex flex-col sm:flex-row sm:items-center gap-2 text-xs'
                            >
                              <div className='flex items-start gap-2 flex-1 min-w-0'>
                                <Checkbox
                                  checked={Boolean(selectedHeaders[row.name])}
                                  onChange={(e) =>
                                    setSelectedHeaders((prev) => ({
                                      ...prev,
                                      [row.name]: e.target.checked,
                                    }))
                                  }
                                />
                                <div className='min-w-0 flex-1'>
                                  <div className='flex items-center gap-1.5 flex-wrap'>
                                    <span className='font-mono font-medium break-all'>
                                      {row.name}
                                    </span>
                                    {row.reason === 'sensitive' && (
                                      <Tag size='small' color='orange'>
                                        {t('敏感/已脱敏')}
                                      </Tag>
                                    )}
                                    {row.reason === 'transport' && (
                                      <Tag size='small' color='grey'>
                                        {t('传输/代理头')}
                                      </Tag>
                                    )}
                                  </div>
                                  <div className='font-mono text-semi-color-text-2 break-all mt-0.5'>
                                    {row.value}
                                  </div>
                                </div>
                              </div>
                              <div className='sm:w-48 shrink-0'>
                                <Select
                                  size='small'
                                  style={{ width: '100%' }}
                                  disabled={!selectedHeaders[row.name]}
                                  value={headerModes[row.name] || 'literal'}
                                  onChange={(val) =>
                                    setHeaderModes((prev) => ({
                                      ...prev,
                                      [row.name]: val,
                                    }))
                                  }
                                  optionList={valueModeOptions}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className='flex flex-wrap items-center justify-end gap-2'>
                          <Button
                            size='small'
                            icon={<IconCopy />}
                            onClick={handleCopyHeadersJson}
                          >
                            {t('复制为 JSON')}
                          </Button>
                          {canWriteToChannel && (
                            <>
                              <Button
                                size='small'
                                type='secondary'
                                onClick={() => handleApplyHeaders('replace')}
                              >
                                {t('替换请求头覆盖')}
                              </Button>
                              <Button
                                size='small'
                                type='primary'
                                theme='solid'
                                onClick={() => handleApplyHeaders('merge')}
                              >
                                {t('合并写入请求头覆盖')}
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </TabPane>

                    {/* Tab 2: Request Body Extraction */}
                    <TabPane
                      tab={`${t('提取请求体')} (${selectedBodyCount}/${bodyEntries.length})`}
                      itemKey='body'
                    >
                      <div className='space-y-3 pt-2'>
                        {selectedItem.request_body_binary ? (
                          <Banner
                            type='warning'
                            fullMode={false}
                            closeIcon={null}
                            description={t(
                              '该请求体为二进制内容（如音频/文件上传），暂不支持直接解析为 JSON 参数覆盖。',
                            )}
                          />
                        ) : !parsedBodyObject ? (
                          <Banner
                            type='info'
                            fullMode={false}
                            closeIcon={null}
                            description={
                              selectedItem.request_body_truncated
                                ? t(
                                    '该请求体超过 256 KB 已被截断，无法完整解析为 JSON 对象；可在「原始请求」页查看或复制已捕获片段。',
                                  )
                                : t('未捕获到 JSON 对象格式的请求体。')
                            }
                          />
                        ) : (
                          <>
                            <div className='flex flex-wrap items-center justify-between gap-2'>
                              <div className='flex items-center gap-2'>
                                <Switch
                                  size='small'
                                  checked={bodyKeepOrigin}
                                  onChange={setBodyKeepOrigin}
                                />
                                <Text size='small'>
                                  {t(
                                    '仅在请求缺少该字段时补充（keep_origin: true）',
                                  )}
                                </Text>
                              </div>
                              <Text type='tertiary' size='small'>
                                {t('大小')}:{' '}
                                {formatBytes(selectedItem.request_body_size)}
                              </Text>
                            </div>

                            <div className='max-h-[34vh] overflow-y-auto border border-semi-color-border rounded-md divide-y divide-semi-color-border'>
                              {bodyEntries.map((entry) => (
                                <div
                                  key={entry.key}
                                  className='p-2 flex items-start gap-2 text-xs'
                                >
                                  <Checkbox
                                    checked={Boolean(
                                      selectedBodyFields[entry.key],
                                    )}
                                    onChange={(e) =>
                                      setSelectedBodyFields((prev) => ({
                                        ...prev,
                                        [entry.key]: e.target.checked,
                                      }))
                                    }
                                  />
                                  <div className='min-w-0 flex-1'>
                                    <div className='flex items-center gap-1.5 flex-wrap'>
                                      <span className='font-mono font-medium'>
                                        {entry.key}
                                      </span>
                                      {entry.isConversationKey && (
                                        <Tag size='small' color='grey'>
                                          {t('对话/路由字段')}
                                        </Tag>
                                      )}
                                    </div>
                                    <div className='font-mono text-semi-color-text-2 break-all mt-0.5'>
                                      {entry.preview}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className='flex flex-wrap items-center justify-end gap-2'>
                              <Button
                                size='small'
                                icon={<IconCopy />}
                                onClick={() =>
                                  handleCopyText(
                                    formattedBodyText,
                                    t('已复制请求体 JSON'),
                                  )
                                }
                              >
                                {t('复制请求体 JSON')}
                              </Button>
                              {onApplyParamOverride && (
                                <>
                                  <Button
                                    size='small'
                                    type='secondary'
                                    onClick={() =>
                                      handleApplyBodyOps('replace')
                                    }
                                  >
                                    {t('替换参数覆盖')}
                                  </Button>
                                  <Button
                                    size='small'
                                    type='primary'
                                    theme='solid'
                                    onClick={() => handleApplyBodyOps('append')}
                                  >
                                    {t('追加规则到参数覆盖')}
                                  </Button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </TabPane>

                    {/* Tab 3: Raw & cURL */}
                    <TabPane tab={t('原始请求 / cURL')} itemKey='raw'>
                      <div className='space-y-3 pt-2 max-h-[46vh] overflow-y-auto'>
                        <div>
                          <div className='flex items-center justify-between mb-1'>
                            <Text strong size='small'>
                              {t('客户端原始请求头')}
                            </Text>
                            <Button
                              size='small'
                              theme='borderless'
                              icon={<IconCopy />}
                              onClick={() =>
                                handleCopyText(
                                  formatHeadersLines(
                                    selectedItem.client_headers,
                                  ),
                                  t('已复制客户端原始请求头'),
                                )
                              }
                            >
                              {t('复制')}
                            </Button>
                          </div>
                          <div className='text-xs font-mono text-semi-color-text-2 mb-1 break-all'>
                            {selectedItem.method} {selectedItem.client_path}
                          </div>
                          <pre className='m-0 p-2 rounded bg-semi-color-fill-0 border border-semi-color-border text-xs font-mono whitespace-pre-wrap break-all max-h-36 overflow-y-auto'>
                            {formatHeadersLines(selectedItem.client_headers) ||
                              '-'}
                          </pre>
                        </div>

                        {hasUpstreamHeaders && (
                          <div>
                            <div className='flex items-center justify-between mb-1'>
                              <Text strong size='small'>
                                {t('实际发往上游请求头')}
                              </Text>
                              <Button
                                size='small'
                                theme='borderless'
                                icon={<IconCopy />}
                                onClick={() =>
                                  handleCopyText(
                                    formatHeadersLines(
                                      selectedItem.upstream_headers,
                                    ),
                                    t('已复制上游请求头'),
                                  )
                                }
                              >
                                {t('复制')}
                              </Button>
                            </div>
                            <div className='text-xs font-mono text-semi-color-text-2 mb-1 break-all'>
                              {selectedItem.method} {selectedItem.upstream_url}
                            </div>
                            <pre className='m-0 p-2 rounded bg-semi-color-fill-0 border border-semi-color-border text-xs font-mono whitespace-pre-wrap break-all max-h-36 overflow-y-auto'>
                              {formatHeadersLines(
                                selectedItem.upstream_headers,
                              ) || '-'}
                            </pre>
                          </div>
                        )}

                        <div>
                          <div className='flex items-center justify-between mb-1'>
                            <Space spacing='tight'>
                              <Text strong size='small'>
                                {t('请求体')}
                              </Text>
                              <Text type='tertiary' size='small'>
                                ({formatBytes(selectedItem.request_body_size)}
                                {selectedItem.request_body_truncated
                                  ? ` · ${t('已截断前 256 KB')}`
                                  : ''}
                                )
                              </Text>
                            </Space>
                            <Space spacing='tight'>
                              <Button
                                size='small'
                                theme='borderless'
                                icon={<IconCopy />}
                                onClick={() =>
                                  handleCopyText(
                                    formattedBodyText,
                                    t('已复制请求体'),
                                  )
                                }
                              >
                                {t('复制 Body')}
                              </Button>
                              <Button
                                size='small'
                                theme='borderless'
                                icon={<IconCopy />}
                                onClick={() =>
                                  handleCopyText(
                                    buildRedactedCurl(selectedItem),
                                    t('已复制脱敏 cURL 命令'),
                                  )
                                }
                              >
                                {t('复制 cURL')}
                              </Button>
                            </Space>
                          </div>
                          <pre className='m-0 p-2 rounded bg-semi-color-fill-0 border border-semi-color-border text-xs font-mono whitespace-pre-wrap break-all max-h-48 overflow-y-auto'>
                            {selectedItem.request_body_binary
                              ? t('[二进制请求体已省略]')
                              : formattedBodyText || '-'}
                          </pre>
                        </div>
                      </div>
                    </TabPane>
                  </Tabs>
                )}
              </div>
            </div>
          )}
        </Spin>
      </div>
    </Modal>
  );
};

export default ChannelRequestCaptureModal;
