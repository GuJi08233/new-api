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
  Collapse,
  Divider,
  Input,
  Modal,
  Select,
  Space,
  Switch,
  Tag,
  TagInput,
  TextArea,
  Typography,
} from '@douyinfe/semi-ui';
import { IconPlay } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../helpers';
import RequestPluginConfigForm from './RequestPluginConfigForm';
import TaskPluginIcon from './TaskPluginIcon';
import RequestPluginLogSection, {
  RequestPluginAdminTrace,
} from '../../components/table/usage-logs/components/RequestPluginLogSection';
import {
  buildConfigDefaults,
  buildDryRunExample,
  buildDryRunPath,
  DRY_RUN_FORMATS,
  EFFORT_LABEL_KEYS,
  formatBytes,
  getPluginConfigSchema,
  getPluginDisplayName,
  getPluginScope,
  normalizeAndValidateConfig,
  resolveLocalizedPluginText,
  STAGE_LABEL_KEYS,
  STAGE_TAG_COLORS,
} from './requestPluginUtils';

const { Text } = Typography;

const RequestPluginInstanceModal = ({
  visible,
  instance,
  plugins = [],
  groupOptions = [],
  saving = false,
  serverError = '',
  onCancel,
  onSave,
}) => {
  const { t, i18n } = useTranslation();
  const isEdit = Boolean(instance?.id);

  const [pluginKey, setPluginKey] = useState('');
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [disableFetch, setDisableFetch] = useState(false);
  const [globalScope, setGlobalScope] = useState(false);
  const [groups, setGroups] = useState([]);
  const [models, setModels] = useState([]);
  const [followPluginScope, setFollowPluginScope] = useState(false);
  const [config, setConfig] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [nameError, setNameError] = useState('');
  const [pluginError, setPluginError] = useState('');

  // Dry run state
  const [dryRunFormat, setDryRunFormat] = useState(DRY_RUN_FORMATS[0].value);
  const [dryRunModel, setDryRunModel] = useState(DRY_RUN_FORMATS[0].model);
  const [dryRunBody, setDryRunBody] = useState(() =>
    JSON.stringify(
      buildDryRunExample(DRY_RUN_FORMATS[0].value, DRY_RUN_FORMATS[0].model),
      null,
      2,
    ),
  );
  const [dryRunReply, setDryRunReply] = useState('');
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [dryRunResult, setDryRunResult] = useState(null);
  const [dryRunError, setDryRunError] = useState('');

  const selectedPlugin = useMemo(
    () => plugins.find((item) => item.key === pluginKey) || null,
    [plugins, pluginKey],
  );
  const configSchema = useMemo(
    () => getPluginConfigSchema(selectedPlugin),
    [selectedPlugin],
  );
  const declaredScope = useMemo(
    () => getPluginScope(selectedPlugin),
    [selectedPlugin],
  );
  const confirmedScope = declaredScope || instance?.plugin_scope || null;
  const pluginSamples = useMemo(
    () => (Array.isArray(selectedPlugin?.samples) ? selectedPlugin.samples : []),
    [selectedPlugin],
  );

  useEffect(() => {
    if (!visible) return;
    if (instance) {
      const targetPlugin = plugins.find((p) => p.key === instance.plugin);
      const targetSchema = getPluginConfigSchema(targetPlugin);
      const defaults = buildConfigDefaults(targetSchema);
      setPluginKey(instance.plugin || '');
      setName(instance.name || '');
      setEnabled(instance.enabled !== false);
      setDisableFetch(instance.disable_fetch === true);
      setGlobalScope(instance.global === true);
      setGroups(Array.isArray(instance.groups) ? instance.groups : []);
      setModels(Array.isArray(instance.models) ? instance.models : []);
      setFollowPluginScope(Boolean(instance.plugin_scope));
      setConfig({
        ...defaults,
        ...(instance.config && typeof instance.config === 'object'
          ? instance.config
          : {}),
      });
    } else {
      // 默认 global: false，避免新实例意外全局生效
      setPluginKey('');
      setName('');
      setEnabled(true);
      setDisableFetch(false);
      setGlobalScope(false);
      setGroups([]);
      setModels([]);
      setFollowPluginScope(false);
      setConfig({});
    }
    setFieldErrors({});
    setNameError('');
    setPluginError('');
    setDryRunResult(null);
    setDryRunError('');
    setDryRunReply('');
    const defaultFmt = DRY_RUN_FORMATS[0];
    setDryRunFormat(defaultFmt.value);
    setDryRunModel(defaultFmt.model);
    setDryRunBody(
      JSON.stringify(
        buildDryRunExample(defaultFmt.value, defaultFmt.model),
        null,
        2,
      ),
    );
  }, [visible, instance, plugins]);

  const handlePluginChange = (nextKey) => {
    const prevPlugin = selectedPlugin;
    const prevDefaultName = prevPlugin
      ? getPluginDisplayName(prevPlugin, i18n.language)
      : '';
    const nextPlugin = plugins.find((item) => item.key === nextKey) || null;
    const nextSchema = getPluginConfigSchema(nextPlugin);
    const nextDefaultName = nextPlugin
      ? getPluginDisplayName(nextPlugin, i18n.language)
      : nextKey;

    setPluginKey(nextKey);
    setPluginError('');
    if (!name.trim() || name.trim() === prevDefaultName) {
      setName(nextDefaultName);
      setNameError('');
    }
    setConfig(buildConfigDefaults(nextSchema));
    setFieldErrors({});
    setFollowPluginScope(false);
    setDryRunResult(null);
    setDryRunError('');

    const firstSample = Array.isArray(nextPlugin?.samples)
      ? nextPlugin.samples[0]
      : null;
    if (firstSample?.body && typeof firstSample.body === 'object') {
      const fmt = firstSample.format || DRY_RUN_FORMATS[0].value;
      const sampleModel =
        (typeof firstSample.body.model === 'string' &&
          firstSample.body.model.trim()) ||
        DRY_RUN_FORMATS.find((f) => f.value === fmt)?.model ||
        DRY_RUN_FORMATS[0].model;
      setDryRunFormat(fmt);
      setDryRunModel(sampleModel);
      setDryRunBody(JSON.stringify(firstSample.body, null, 2));
      setDryRunReply(
        typeof firstSample.reply === 'string' ? firstSample.reply : '',
      );
    } else {
      setDryRunReply('');
    }
  };

  const buildDraftInstance = () => {
    let finalConfig = config;
    if (configSchema) {
      const validated = normalizeAndValidateConfig(configSchema, config, t);
      if (Object.keys(validated.errors).length > 0) {
        setFieldErrors(validated.errors);
        return null;
      }
      setFieldErrors({});
      finalConfig = validated.config;
    }

    const base = {
      id: instance?.id || '',
      name: name.trim(),
      plugin: pluginKey,
      enabled,
      disable_fetch: disableFetch,
      global: followPluginScope ? false : globalScope,
      groups: followPluginScope || globalScope ? [] : groups,
      models: followPluginScope ? [] : models,
      config: finalConfig,
      plugin_scope:
        followPluginScope && confirmedScope ? confirmedScope : null,
    };
    return base;
  };

  const handleSubmit = () => {
    let hasError = false;
    if (!pluginKey) {
      setPluginError(t('请选择请求处理插件'));
      hasError = true;
    }
    if (!name.trim()) {
      setNameError(t('请输入实例名称'));
      hasError = true;
    }
    const draft = buildDraftInstance();
    if (hasError || !draft) return;
    onSave(draft);
  };

  const handleFormatChange = (nextFormat) => {
    const meta =
      DRY_RUN_FORMATS.find((item) => item.value === nextFormat) ||
      DRY_RUN_FORMATS[0];
    setDryRunFormat(meta.value);
    setDryRunModel(meta.model);
    setDryRunBody(
      JSON.stringify(buildDryRunExample(meta.value, meta.model), null, 2),
    );
    setDryRunResult(null);
    setDryRunError('');
  };

  const applySample = (sample) => {
    if (!sample) return;
    const fmt = sample.format || DRY_RUN_FORMATS[0].value;
    const sampleModel =
      (typeof sample.body?.model === 'string' && sample.body.model.trim()) ||
      DRY_RUN_FORMATS.find((item) => item.value === fmt)?.model ||
      DRY_RUN_FORMATS[0].model;
    setDryRunFormat(fmt);
    setDryRunModel(sampleModel);
    setDryRunBody(JSON.stringify(sample.body || {}, null, 2));
    setDryRunReply(typeof sample.reply === 'string' ? sample.reply : '');
    setDryRunResult(null);
    setDryRunError('');
  };

  const handleDryRun = async () => {
    if (!pluginKey) {
      setDryRunError(t('请先选择插件'));
      return;
    }
    const draft = buildDraftInstance();
    if (!draft) {
      setDryRunError(t('请先修正配置表单中的错误'));
      return;
    }
    let parsedBody = null;
    try {
      parsedBody = JSON.parse(dryRunBody);
    } catch {
      setDryRunError(t('测试请求体必须是合法的 JSON 对象'));
      return;
    }
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      setDryRunError(t('测试请求体必须是合法的 JSON 对象'));
      return;
    }

    const effectiveModel =
      dryRunModel.trim() ||
      (typeof parsedBody.model === 'string' && parsedBody.model.trim()) ||
      DRY_RUN_FORMATS.find((f) => f.value === dryRunFormat)?.model ||
      'gpt-4.1-mini';

    setDryRunLoading(true);
    setDryRunError('');
    setDryRunResult(null);
    try {
      const payload = {
        format: dryRunFormat,
        path: buildDryRunPath(dryRunFormat, effectiveModel),
        model: effectiveModel,
        body: parsedBody,
        instance: {
          ...draft,
          name: draft.name || pluginKey,
          enabled: true,
        },
      };
      if (dryRunReply.trim() !== '') {
        payload.reply = dryRunReply;
      }
      const res = await API.post(
        '/api/request_plugin/dry_run',
        payload,
        { skipErrorHandler: true },
      );
      if (res.data?.success) {
        setDryRunResult(res.data.data || {});
      } else {
        setDryRunError(res.data?.message || t('试运行失败'));
      }
    } catch (error) {
      const msg =
        error?.response?.data?.message || error?.message || t('试运行失败');
      setDryRunError(msg);
      showError(msg);
    } finally {
      setDryRunLoading(false);
    }
  };

  const pluginOptionList = useMemo(
    () =>
      plugins.map((p) => {
        const display = getPluginDisplayName(p, i18n.language);
        return {
          value: p.key,
          label: display !== p.key ? `${display} (${p.key})` : p.key,
        };
      }),
    [plugins, i18n.language],
  );

  return (
    <Modal
      title={isEdit ? t('编辑请求处理实例') : t('新增请求处理实例')}
      visible={visible}
      onCancel={onCancel}
      onOk={handleSubmit}
      okText={t('保存')}
      cancelText={t('取消')}
      confirmLoading={saving}
      maskClosable={false}
      width={860}
      style={{ maxWidth: '95vw' }}
      bodyStyle={{ maxHeight: '72vh', overflowY: 'auto' }}
    >
      <div className='space-y-4'>
        {serverError && (
          <Banner
            type='danger'
            closeIcon={null}
            description={
              <div className='whitespace-pre-wrap break-words'>{serverError}</div>
            }
          />
        )}

        {/* 基本信息 */}
        <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
          <div className='space-y-1.5'>
            <div className='text-sm font-medium'>
              {t('插件')} <span className='text-red-500'>*</span>
            </div>
            <Select
              style={{ width: '100%' }}
              value={pluginKey || undefined}
              disabled={isEdit || saving}
              filter
              placeholder={t('请选择请求处理插件')}
              optionList={pluginOptionList}
              onChange={handlePluginChange}
            />
            {pluginError && (
              <Text type='danger' size='small'>
                {pluginError}
              </Text>
            )}
          </div>

          <div className='space-y-1.5'>
            <div className='text-sm font-medium'>
              {t('实例名称')} <span className='text-red-500'>*</span>
            </div>
            <Input
              value={name}
              maxLength={64}
              disabled={saving}
              placeholder={t('例如：History Guard 默认实例')}
              onChange={(val) => {
                setName(val);
                if (val.trim()) setNameError('');
              }}
            />
            {nameError && (
              <Text type='danger' size='small'>
                {nameError}
              </Text>
            )}
          </div>
        </div>

        {selectedPlugin && (
          <div className='flex items-start gap-3 rounded-lg bg-[var(--semi-color-fill-0)] p-3'>
            <TaskPluginIcon
              pluginKey={selectedPlugin.key}
              name={getPluginDisplayName(selectedPlugin, i18n.language)}
              icon={selectedPlugin.icon}
              hasIcon={selectedPlugin.has_icon}
              size={28}
            />
            <div className='min-w-0 flex-1 space-y-1'>
              <div className='flex flex-wrap items-center gap-1.5'>
                <Text strong size='small'>
                  {getPluginDisplayName(selectedPlugin, i18n.language)}
                </Text>
                {selectedPlugin.version && (
                  <Tag size='small'>v{selectedPlugin.version}</Tag>
                )}
                {(selectedPlugin.transform_hooks || []).map((hook) => (
                  <Tag
                    key={hook}
                    size='small'
                    color={STAGE_TAG_COLORS[hook] || 'cyan'}
                  >
                    {STAGE_LABEL_KEYS[hook]
                      ? `${t(STAGE_LABEL_KEYS[hook])} (${hook})`
                      : hook}
                  </Tag>
                ))}
                {selectedPlugin.optional && (
                  <Tag size='small' color='grey'>
                    {t('可选插件')}
                  </Tag>
                )}
              </div>
              {selectedPlugin.description && (
                <div className='text-xs text-[var(--semi-color-text-2)]'>
                  {resolveLocalizedPluginText(
                    selectedPlugin.description,
                    i18n.language,
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className='flex items-center justify-between rounded-lg border border-[var(--semi-color-border)] px-3 py-2.5'>
          <div>
            <div className='text-sm font-medium'>{t('启用实例')}</div>
            <Text type='tertiary' size='small'>
              {t('停用后该实例不会参与请求处理，已保存配置与渠道绑定保持不变')}
            </Text>
          </div>
          <Switch checked={enabled} disabled={saving} onChange={setEnabled} />
        </div>

        <div className='flex items-center justify-between rounded-lg border border-[var(--semi-color-border)] px-3 py-2.5'>
          <div>
            <div className='text-sm font-medium'>
              {t('禁用网络请求 (关闭 utils.fetch)')}
            </div>
            <Text type='tertiary' size='small'>
              {t(
                '开启后该实例在所有阶段均禁止通过 utils.fetch 发起外部网络请求',
              )}
            </Text>
          </div>
          <Switch
            checked={disableFetch}
            disabled={saving}
            onChange={setDisableFetch}
          />
        </div>

        {/* 参数配置 */}
        {pluginKey && (
          <div className='space-y-2'>
            <Divider align='left'>
              <Text strong size='small'>
                {t('参数配置')}
              </Text>
            </Divider>
            {selectedPlugin ? (
              <div className='rounded-lg border border-[var(--semi-color-border)] p-3'>
                <RequestPluginConfigForm
                  schema={configSchema}
                  value={config}
                  errors={fieldErrors}
                  disabled={saving}
                  onChange={setConfig}
                />
              </div>
            ) : (
              <Banner
                type='warning'
                closeIcon={null}
                description={t(
                  '当前插件已停用或未安装，实例不会运行，但原有配置会保留。',
                )}
              />
            )}
          </div>
        )}

        {/* 生效范围 */}
        <div className='space-y-3'>
          <Divider align='left'>
            <Text strong size='small'>
              {t('生效范围')}
            </Text>
          </Divider>

          {confirmedScope && (
            <div className='rounded-lg border border-[var(--semi-color-border)] p-3 space-y-2'>
              <div className='flex items-center justify-between'>
                <div>
                  <div className='text-sm font-medium'>
                    {t('跟随插件推荐范围')}
                  </div>
                  <Text type='tertiary' size='small'>
                    {t('自动匹配插件声明的模型与渠道类型，无需在渠道中单独绑定')}
                  </Text>
                </div>
                <Switch
                  checked={followPluginScope}
                  disabled={saving}
                  onChange={(checked) => {
                    setFollowPluginScope(checked);
                    if (checked) {
                      setGlobalScope(false);
                    }
                  }}
                />
              </div>
              {followPluginScope && (
                <div className='flex flex-wrap gap-1.5 pt-1 text-xs'>
                  {confirmedScope.models?.length > 0 && (
                    <Space wrap>
                      <Text type='tertiary' size='small'>
                        {t('匹配模型')}：
                      </Text>
                      {confirmedScope.models.map((m) => (
                        <Tag key={m} size='small' color='blue'>
                          {m}
                        </Tag>
                      ))}
                    </Space>
                  )}
                  {confirmedScope.channel_types?.length > 0 && (
                    <Space wrap>
                      <Text type='tertiary' size='small'>
                        {t('匹配渠道类型')}：
                      </Text>
                      {confirmedScope.channel_types.map((ct) => (
                        <Tag key={ct} size='small' color='purple'>
                          #{ct}
                        </Tag>
                      ))}
                    </Space>
                  )}
                </div>
              )}
            </div>
          )}

          {!followPluginScope && (
            <div className='space-y-3 rounded-lg border border-[var(--semi-color-border)] p-3'>
              <div className='flex items-center justify-between'>
                <div>
                  <div className='text-sm font-medium'>{t('全局生效')}</div>
                  <Text type='tertiary' size='small'>
                    {t(
                      '开启后对所有请求生效；关闭时仅对下方指定分组或手动绑定了该实例的渠道生效',
                    )}
                  </Text>
                </div>
                <Switch
                  checked={globalScope}
                  disabled={saving}
                  onChange={setGlobalScope}
                />
              </div>

              {!globalScope && (
                <div className='space-y-1.5'>
                  <div className='text-sm font-medium'>{t('指定分组')}</div>
                  <Select
                    multiple
                    filter
                    showClear
                    style={{ width: '100%' }}
                    value={groups}
                    disabled={saving}
                    optionList={groupOptions}
                    placeholder={t('留空则仅在手动绑定了该实例的渠道上生效')}
                    onChange={(val) => setGroups(val || [])}
                  />
                </div>
              )}

              <div className='space-y-1.5'>
                <div className='text-sm font-medium'>{t('指定模型')}</div>
                <TagInput
                  value={models}
                  disabled={saving}
                  placeholder={t('可选，留空表示对所有模型生效；输入模型名后按回车添加')}
                  onChange={(val) => setModels(val || [])}
                />
              </div>
            </div>
          )}
        </div>

        {/* 试运行面板 */}
        {pluginKey && selectedPlugin && (
          <Collapse>
            <Collapse.Panel
              header={t('试运行（Dry Run）')}
              itemKey='dry-run'
            >
              <div className='space-y-3'>
                <div className='flex flex-wrap items-center gap-2'>
                  <Select
                    style={{ width: 220 }}
                    value={dryRunFormat}
                    optionList={DRY_RUN_FORMATS.map((f) => ({
                      value: f.value,
                      label: f.label,
                    }))}
                    onChange={handleFormatChange}
                  />
                  <Input
                    style={{ width: 200 }}
                    value={dryRunModel}
                    placeholder={t('模型名称')}
                    onChange={setDryRunModel}
                  />
                  <Button
                    theme='solid'
                    icon={<IconPlay />}
                    loading={dryRunLoading}
                    onClick={handleDryRun}
                  >
                    {t('运行测试')}
                  </Button>
                </div>

                {pluginSamples.length > 0 && (
                  <div className='flex flex-wrap items-center gap-1.5'>
                    <Text type='tertiary' size='small'>
                      {t('插件示例')}：
                    </Text>
                    {pluginSamples.map((sample, idx) => (
                      <Button
                        key={idx}
                        size='small'
                        type='tertiary'
                        onClick={() => applySample(sample)}
                      >
                        {resolveLocalizedPluginText(sample.name, i18n.language) ||
                          `${t('示例')} ${idx + 1}`}
                      </Button>
                    ))}
                  </div>
                )}

                <TextArea
                  rows={7}
                  value={dryRunBody}
                  onChange={setDryRunBody}
                  style={{ fontFamily: 'monospace' }}
                  placeholder={t('输入 JSON 格式的测试请求体')}
                />

                <div className='space-y-1'>
                  <Text strong size='small'>
                    {t('模拟回复文本（可选，用于测试 reply 钩子）')}
                  </Text>
                  <TextArea
                    rows={3}
                    value={dryRunReply}
                    onChange={setDryRunReply}
                    placeholder={t(
                      '可选：输入示例回复文本以测试 reply 阶段（如关键词过滤、脱敏或内容审核）',
                    )}
                  />
                </div>

                {dryRunError && (
                  <Banner
                    type='danger'
                    closeIcon={null}
                    description={dryRunError}
                  />
                )}

                {dryRunResult && (
                  <div className='space-y-2 rounded-lg border border-[var(--semi-color-border)] p-3 bg-[var(--semi-color-fill-0)]'>
                    {dryRunResult.rejected && (
                      <Banner
                        type='danger'
                        closeIcon={null}
                        description={`${t('请求被拦截')} [${dryRunResult.rejected.code || '-'}]: ${dryRunResult.rejected.message || ''}`}
                      />
                    )}
                    {dryRunResult.failed && (
                      <Banner
                        type='warning'
                        closeIcon={null}
                        description={`${t('插件执行失败')}: ${dryRunResult.failed.error || ''}`}
                      />
                    )}
                    {!dryRunResult.rejected && !dryRunResult.failed && (
                      <Banner
                        type='success'
                        closeIcon={null}
                        description={t('试运行完成')}
                      />
                    )}

                    {(dryRunResult.reasoning_effort ||
                      dryRunResult.reasoning_effort_before) && (
                      <div className='flex flex-wrap items-center gap-2 text-xs'>
                        <Text strong size='small'>
                          {t('推理强度')}：
                        </Text>
                        {dryRunResult.reasoning_effort_before && (
                          <Tag size='small' color='grey'>
                            {EFFORT_LABEL_KEYS[
                              dryRunResult.reasoning_effort_before
                            ]
                              ? t(
                                  EFFORT_LABEL_KEYS[
                                    dryRunResult.reasoning_effort_before
                                  ],
                                )
                              : dryRunResult.reasoning_effort_before}
                          </Tag>
                        )}
                        {dryRunResult.reasoning_effort_before &&
                          dryRunResult.reasoning_effort && <span>→</span>}
                        {dryRunResult.reasoning_effort && (
                          <Tag size='small' color='indigo'>
                            {EFFORT_LABEL_KEYS[dryRunResult.reasoning_effort]
                              ? t(
                                  EFFORT_LABEL_KEYS[
                                    dryRunResult.reasoning_effort
                                  ],
                                )
                              : dryRunResult.reasoning_effort}
                          </Tag>
                        )}
                      </div>
                    )}

                    {dryRunResult.reply && (
                      <div className='space-y-1'>
                        <Text strong size='small'>
                          {t('回复检查结果')}
                        </Text>
                        {typeof dryRunResult.reply === 'object' &&
                          dryRunResult.reply.stopped && (
                            <Banner
                              type='danger'
                              closeIcon={null}
                              description={`${t('回复被中止')} [${dryRunResult.reply.stopped.code || '-'}]: ${dryRunResult.reply.stopped.message || ''}`}
                            />
                          )}
                        <pre className='text-xs bg-[var(--semi-color-bg-0)] rounded p-2.5 max-h-48 overflow-auto whitespace-pre-wrap break-words'>
                          {typeof dryRunResult.reply === 'string'
                            ? dryRunResult.reply
                            : dryRunResult.reply.text ?? ''}
                        </pre>
                      </div>
                    )}

                    {Array.isArray(dryRunResult.media) &&
                      dryRunResult.media.length > 0 && (
                        <div className='space-y-1'>
                          <Text strong size='small'>
                            {t('媒体处理结果')}
                          </Text>
                          <div className='space-y-1'>
                            {dryRunResult.media.map((media, mIdx) => (
                              <div
                                key={media.index ?? mIdx}
                                className='flex flex-wrap items-center gap-1.5 text-xs'
                              >
                                <Tag size='small' color='blue'>
                                  {t('图片 #{{index}}', {
                                    index: (media.index ?? mIdx) + 1,
                                  })}
                                </Tag>
                                <span>
                                  {media.from?.mime || '-'}{' '}
                                  {formatBytes(media.from?.bytes)} →{' '}
                                  {media.to?.mime || '-'}{' '}
                                  {formatBytes(media.to?.bytes)}
                                </span>
                                {media.lossless && (
                                  <Tag size='small' color='green'>
                                    {t('无损')}
                                  </Tag>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {Array.isArray(dryRunResult.attachments) &&
                      dryRunResult.attachments.length > 0 && (
                        <div className='space-y-1'>
                          <Text strong size='small'>
                            {t('附件检查摘要')}
                          </Text>
                          <div className='flex flex-wrap gap-1.5 text-xs'>
                            {dryRunResult.attachments.map((att, aIdx) => (
                              <Tag
                                key={aIdx}
                                size='small'
                                color={
                                  att.status === 'checked'
                                    ? 'green'
                                    : att.status === 'truncated'
                                      ? 'amber'
                                      : 'grey'
                                }
                              >
                                {att.kind || t('文件')} ·{' '}
                                {att.status === 'checked'
                                  ? t('已检查')
                                  : att.status === 'truncated'
                                    ? t('仅检查前部内容')
                                    : t('未检查')}
                                {att.rewritten ? ` · ${t('已改写')}` : ''}
                              </Tag>
                            ))}
                          </div>
                        </div>
                      )}

                    {Array.isArray(dryRunResult.steps) &&
                      dryRunResult.steps.length > 0 && (
                        <div className='space-y-1'>
                          <Text strong size='small'>
                            {t('执行步骤')}
                          </Text>
                          <RequestPluginAdminTrace steps={dryRunResult.steps} />
                        </div>
                      )}

                    {Array.isArray(dryRunResult.record) &&
                      dryRunResult.record.length > 0 && (
                        <div className='space-y-1'>
                          <Text strong size='small'>
                            {t('日志展示效果')}
                          </Text>
                          <RequestPluginLogSection
                            records={dryRunResult.record}
                          />
                        </div>
                      )}

                    {dryRunResult.body !== undefined && (
                      <div className='space-y-1'>
                        <Text strong size='small'>
                          {t('输出请求体')}
                        </Text>
                        <pre className='text-xs bg-[var(--semi-color-bg-0)] rounded p-2.5 max-h-56 overflow-auto whitespace-pre-wrap break-all'>
                          {JSON.stringify(dryRunResult.body, null, 2)}
                        </pre>
                      </div>
                    )}

                    {dryRunResult.headers &&
                      ((dryRunResult.headers.set &&
                        Object.keys(dryRunResult.headers.set).length > 0) ||
                        (Array.isArray(dryRunResult.headers.remove) &&
                          dryRunResult.headers.remove.length > 0)) && (
                        <div className='space-y-1'>
                          <Text strong size='small'>
                            {t('请求头变更')}
                          </Text>
                          <pre className='text-xs bg-[var(--semi-color-bg-0)] rounded p-2.5 max-h-40 overflow-auto whitespace-pre-wrap break-all'>
                            {JSON.stringify(dryRunResult.headers, null, 2)}
                          </pre>
                        </div>
                      )}
                  </div>
                )}
              </div>
            </Collapse.Panel>
          </Collapse>
        )}
      </div>
    </Modal>
  );
};

export default RequestPluginInstanceModal;
