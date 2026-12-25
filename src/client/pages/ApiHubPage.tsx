import { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  Webhook,
  Database,
  ShieldCheck,
  Terminal,
  Plus,
  Trash2,
  Play,
  Save,
  Copy,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  Loader2,
  Activity,
} from 'lucide-react';
import type {
  AiModelProfile,
  AiModelProfileInput,
  ApiCallLog,
  CustomHttpConnector,
  CustomHttpConnectorInput,
  CustomHttpConnectorRole,
  ErpConnectorConfig,
  LocalRestApiConfig,
  TitleRulesConfig,
} from '@shared/types';
import { api } from '../api/client';
import { useToast } from '../components/Toast';

type HubTab = 'ai' | 'http' | 'erp' | 'title_rules' | 'local_api';

const HTTP_ROLE_LABEL: Record<CustomHttpConnectorRole, string> = {
  recognition: '自定义外部识图/型号识别',
  sourcing: '货源/报价数据拉取',
  post_recognize_webhook: '识别完成后 Webhook 回调',
  post_draft_webhook: '草稿保存成功后 Webhook 回调',
  erp_sync: '自定义 ERP 同步接口',
};

export function ApiHubPage() {
  const toast = useToast();
  const [tab, setTab] = useState<HubTab>('ai');

  const [aiProfiles, setAiProfiles] = useState<AiModelProfile[]>([]);
  const [httpConnectors, setHttpConnectors] = useState<CustomHttpConnector[]>([]);
  const [erpConnectors, setErpConnectors] = useState<ErpConnectorConfig[]>([]);
  const [titleRules, setTitleRules] = useState<TitleRulesConfig | null>(null);
  const [localApiCfg, setLocalApiCfg] = useState<LocalRestApiConfig | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [callLogs, setCallLogs] = useState<ApiCallLog[]>([]);
  const [loading, setLoading] = useState(true);

  // AI 表单草稿
  const [editingAi, setEditingAi] = useState<AiModelProfileInput>({
    name: '',
    kind: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    supportsVision: true,
    isDefaultVision: false,
    isDefaultTitle: false,
    temperature: 0.3,
    maxTokens: 1200,
    timeoutMs: 35000,
    enabled: true,
  });
  const [testingAiId, setTestingAiId] = useState<string | null>(null);

  // 自定义 HTTP 连接器表单草稿
  const [editingHttp, setEditingHttp] = useState<CustomHttpConnectorInput>({
    name: '',
    role: 'post_draft_webhook',
    method: 'POST',
    url: '',
    authType: 'none',
    authHeaderName: 'X-API-Key',
    secret: '',
    bodyTemplate:
      '{"event":"{{event}}","text":"{{text}}","folderName":"{{folderName}}"}',
    responseMapping: { detectedBrand: 'data.brand', models: 'data.models' },
    enabled: true,
    timeoutMs: 15000,
  });
  const [httpMappingText, setHttpMappingText] = useState(
    '{\n  "detectedBrand": "data.brand",\n  "models": "data.models"\n}',
  );
  const [testingHttpId, setTestingHttpId] = useState<string | null>(null);

  // ERP 密钥输入缓存
  const [erpDrafts, setErpDrafts] = useState<
    Record<
      string,
      {
        endpoint: string;
        appKey: string;
        appSecret: string;
        accessToken: string;
        shopExternalId: string;
        enabled: boolean;
      }
    >
  >({});
  const [testingErpId, setTestingErpId] = useState<string | null>(null);

  // 标题规则临时文本
  const [hotWordsText, setHotWordsText] = useState('');
  const [bannedWordsText, setBannedWordsText] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ais, https, erps, rules, localCfg, logs] = await Promise.all([
        api.listAiProfiles(),
        api.listHttpConnectors(),
        api.listErpConnectors(),
        api.getTitleRules(),
        api.getLocalRestApiConfig(),
        api.listApiCallLogs(60),
      ]);
      setAiProfiles(ais);
      setHttpConnectors(https);
      setErpConnectors(erps);
      setTitleRules(rules);
      setHotWordsText(rules.hotKeywords.join('、'));
      setBannedWordsText(rules.bannedWords.join('、'));
      setLocalApiCfg(localCfg);
      setCallLogs(logs);

      const nextErpDrafts: typeof erpDrafts = {};
      for (const e of erps) {
        nextErpDrafts[e.id] = {
          endpoint: e.endpoint,
          appKey: e.appKey,
          appSecret: '',
          accessToken: '',
          shopExternalId: e.shopExternalId,
          enabled: e.enabled,
        };
      }
      setErpDrafts(nextErpDrafts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveAi = async () => {
    if (!editingAi.name.trim() || !editingAi.baseUrl.trim() || !editingAi.model.trim()) {
      toast.warning('请填写模型方案名称、Base URL 和模型 ID');
      return;
    }
    try {
      await api.saveAiProfile(editingAi);
      toast.success(`已保存 AI 模型方案「${editingAi.name}」`);
      setEditingAi({
        name: '',
        kind: 'openai_compatible',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        model: 'gpt-4o-mini',
        supportsVision: true,
        isDefaultVision: false,
        isDefaultTitle: false,
        temperature: 0.3,
        maxTokens: 1200,
        timeoutMs: 35000,
        enabled: true,
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestAi = async (id: string) => {
    setTestingAiId(id);
    try {
      const res = await api.testAiProfile(id);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingAiId(null);
    }
  };

  const handleSaveHttp = async () => {
    if (!editingHttp.name.trim() || !editingHttp.url.trim()) {
      toast.warning('请填写连接器名称与请求 URL');
      return;
    }
    let mapping: Record<string, string> = {};
    try {
      mapping = httpMappingText.trim() ? JSON.parse(httpMappingText) : {};
    } catch {
      toast.error('响应字段映射必须是合法 JSON 对象');
      return;
    }
    try {
      await api.saveHttpConnector({
        ...editingHttp,
        responseMapping: mapping,
      });
      toast.success(`已保存 HTTP 连接器「${editingHttp.name}」`);
      setEditingHttp({
        name: '',
        role: 'post_draft_webhook',
        method: 'POST',
        url: '',
        authType: 'none',
        authHeaderName: 'X-API-Key',
        secret: '',
        bodyTemplate:
          '{"event":"{{event}}","text":"{{text}}","folderName":"{{folderName}}"}',
        responseMapping: {},
        enabled: true,
        timeoutMs: 15000,
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestHttp = async (id: string) => {
    setTestingHttpId(id);
    try {
      const res = await api.testHttpConnector(id);
      if (res.ok) {
        toast.success(`连接器调用成功（HTTP ${res.statusCode}，${res.durationMs}ms）`);
      } else {
        toast.error(res.errorMessage || '连接器调用失败');
      }
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingHttpId(null);
    }
  };

  const handleSaveErp = async (erp: ErpConnectorConfig) => {
    const d = erpDrafts[erp.id];
    if (!d) return;
    try {
      await api.saveErpConnector({
        id: erp.id,
        kind: erp.kind,
        name: erp.name,
        endpoint: d.endpoint,
        appKey: d.appKey,
        appSecret: d.appSecret || undefined,
        accessToken: d.accessToken || undefined,
        shopExternalId: d.shopExternalId,
        enabled: d.enabled,
      });
      toast.success(`已保存「${erp.name}」配置`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestErp = async (id: string) => {
    setTestingErpId(id);
    try {
      const res = await api.testErpConnector(id);
      if (res.ok) toast.success(res.message);
      else toast.warning(res.message);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingErpId(null);
    }
  };

  const handleSaveTitleRules = async () => {
    if (!titleRules) return;
    try {
      const hotKeywords = hotWordsText
        .split(/[,，、\n\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const bannedWords = bannedWordsText
        .split(/[,，、\n\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await api.saveTitleRules({
        ...titleRules,
        hotKeywords,
        bannedWords,
      });
      setTitleRules(saved);
      toast.success('标题合规词库与生成规则已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleRevealToken = async () => {
    if (revealedToken) {
      setRevealedToken(null);
      return;
    }
    try {
      const res = await api.getLocalRestApiToken();
      setRevealedToken(res.token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopyToken = async () => {
    try {
      const token = revealedToken || (await api.getLocalRestApiToken()).token;
      await navigator.clipboard.writeText(token);
      toast.success('本地 API Token 已复制到剪贴板');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRotateToken = async () => {
    try {
      const res = await api.saveLocalRestApiConfig({ regenerateToken: true });
      setLocalApiCfg(res.config);
      if (res.plainToken) setRevealedToken(res.plainToken);
      toast.success('已重新签发本地 API Token');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* 顶部子标签页 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-white border border-slate-900/[0.06] shadow-xs">
          {[
            { id: 'ai' as const, label: 'AI 多模型网关', icon: Cpu },
            { id: 'http' as const, label: '自定义 HTTP / Webhook', icon: Webhook },
            { id: 'erp' as const, label: '拼多多开放平台 / ERP', icon: Database },
            { id: 'title_rules' as const, label: '标题词库与合规规则', icon: ShieldCheck },
            { id: 'local_api' as const, label: '对外本地 API 与日志', icon: Terminal },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新配置
        </button>
      </div>

      {/* Tab 1: AI 多模型网关 */}
      {tab === 'ai' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-3">
            <div className="card-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    已配置 AI 模型方案（视觉识图与写标题可分开绑定）
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    支持所有 OpenAI 兼容接口（通义千问/豆包/硅基流动/DeepSeek/中转站）与 Google Gemini 原生接口，密钥本机 AES-256 加密存储。
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {aiProfiles.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-slate-200/90 bg-slate-50/50 hover:bg-white transition-colors space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-xs text-slate-900">
                            {p.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-[10px] font-mono text-slate-700">
                            {p.kind === 'gemini' ? 'Gemini原生' : 'OpenAI兼容'}
                          </span>
                          {p.isDefaultVision && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-[#c8231a] border border-rose-200 text-[10px] font-semibold">
                              默认识图
                            </span>
                          )}
                          {p.isDefaultTitle && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                              默认写标题
                            </span>
                          )}
                          {!p.enabled && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">
                              未启用
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono truncate">
                          模型：{p.model} · 密钥：{p.hasApiKey ? p.apiKeyMasked : '未填入'}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono truncate">
                          {p.baseUrl}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingAi({
                              id: p.id,
                              name: p.name,
                              kind: p.kind,
                              baseUrl: p.baseUrl,
                              apiKey: '',
                              model: p.model,
                              supportsVision: p.supportsVision,
                              isDefaultVision: p.isDefaultVision,
                              isDefaultTitle: p.isDefaultTitle,
                              temperature: p.temperature,
                              maxTokens: p.maxTokens,
                              timeoutMs: p.timeoutMs,
                              enabled: p.enabled,
                            })
                          }
                          className="btn-secondary px-2 py-1 rounded-lg text-[11px] font-medium"
                        >
                          编辑 / 填 Key
                        </button>
                        <button
                          type="button"
                          disabled={testingAiId === p.id}
                          onClick={() => void handleTestAi(p.id)}
                          className="btn-secondary px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          {testingAiId === p.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3 text-emerald-600" />
                          )}
                          测连通
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteAiProfile(p.id);
                            toast.info(`已删除「${p.name}」`);
                            await loadAll();
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {p.lastTestMessage && (
                      <div
                        className={`text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                          p.lastTestOk
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {p.lastTestOk ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{p.lastTestMessage}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="card-surface p-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#e02e24]" />
                {editingAi.id ? '编辑 AI 模型方案' : '新增外接 AI 模型方案'}
              </h3>

              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="block text-slate-600 mb-1 font-medium">方案名称</label>
                  <input
                    value={editingAi.name}
                    onChange={(e) => setEditingAi({ ...editingAi, name: e.target.value })}
                    placeholder="例如：硅基流动 Qwen2.5-VL / 火山豆包视觉"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">协议类型</label>
                    <select
                      value={editingAi.kind}
                      onChange={(e) =>
                        setEditingAi({
                          ...editingAi,
                          kind: e.target.value as AiModelProfileInput['kind'],
                        })
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="openai_compatible">OpenAI 兼容格式</option>
                      <option value="gemini">Google Gemini 原生</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">模型 ID</label>
                    <input
                      value={editingAi.model}
                      onChange={(e) => setEditingAi({ ...editingAi, model: e.target.value })}
                      placeholder="如 qwen-vl-max-latest"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-600 mb-1 font-medium">API Base URL</label>
                  <input
                    value={editingAi.baseUrl}
                    onChange={(e) => setEditingAi({ ...editingAi, baseUrl: e.target.value })}
                    placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 mb-1 font-medium">
                    API Key {editingAi.id ? '（留空则保留已保存密钥）' : ''}
                  </label>
                  <input
                    type="password"
                    value={editingAi.apiKey || ''}
                    onChange={(e) => setEditingAi({ ...editingAi, apiKey: e.target.value })}
                    placeholder="sk-..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingAi.supportsVision}
                      onChange={(e) =>
                        setEditingAi({ ...editingAi, supportsVision: e.target.checked })
                      }
                    />
                    <span>支持视觉识图</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingAi.enabled !== false}
                      onChange={(e) =>
                        setEditingAi({ ...editingAi, enabled: e.target.checked })
                      }
                    />
                    <span>启用此方案</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingAi.isDefaultVision}
                      onChange={(e) =>
                        setEditingAi({ ...editingAi, isDefaultVision: e.target.checked })
                      }
                    />
                    <span>设为默认识图模型</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingAi.isDefaultTitle}
                      onChange={(e) =>
                        setEditingAi({ ...editingAi, isDefaultTitle: e.target.checked })
                      }
                    />
                    <span>设为默认写标题模型</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveAi()}
                    className="btn-primary flex-1 py-2 rounded-xl font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    保存模型配置
                  </button>
                  {editingAi.id && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingAi({
                          name: '',
                          kind: 'openai_compatible',
                          baseUrl: 'https://api.openai.com/v1',
                          apiKey: '',
                          model: 'gpt-4o-mini',
                          supportsVision: true,
                          isDefaultVision: false,
                          isDefaultTitle: false,
                          enabled: true,
                        })
                      }
                      className="btn-secondary px-3 py-2 rounded-xl font-medium"
                    >
                      取消编辑
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: 自定义 HTTP / Webhook 连接器 */}
      {tab === 'http' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 space-y-3">
            <div className="card-surface p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                自定义外部 HTTP / Webhook 连接器
              </h2>
              <p className="text-xs text-slate-500">
                可自由对接自建识图服务、选品库接口，或在识别完成、草稿保存成功后自动回调推送事件至钉钉/飞书/自建后台。
              </p>

              {httpConnectors.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                  暂无自定义 HTTP 连接器，可在右侧新建
                </div>
              ) : (
                <div className="space-y-2.5">
                  {httpConnectors.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono">
                            {c.method}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {c.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px]">
                            {HTTP_ROLE_LABEL[c.role]}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={testingHttpId === c.id}
                            onClick={() => void handleTestHttp(c.id)}
                            className="btn-secondary px-2 py-1 rounded-lg text-[11px]"
                          >
                            {testingHttpId === c.id ? '请求中...' : '发测试'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteHttpConnector(c.id);
                              await loadAll();
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {c.url}
                      </div>
                      {c.lastMessage && (
                        <div
                          className={`text-[11px] ${
                            c.lastStatusOk ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          最近执行：{c.lastMessage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="card-surface p-4 space-y-2.5 text-xs">
              <h3 className="text-sm font-semibold text-slate-900">
                新建自定义 HTTP 连接器
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">连接器名称</label>
                  <input
                    value={editingHttp.name}
                    onChange={(e) =>
                      setEditingHttp({ ...editingHttp, name: e.target.value })
                    }
                    placeholder="例如：草稿入库飞书通知"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">触发角色</label>
                  <select
                    value={editingHttp.role}
                    onChange={(e) =>
                      setEditingHttp({
                        ...editingHttp,
                        role: e.target.value as CustomHttpConnectorRole,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200"
                  >
                    {Object.entries(HTTP_ROLE_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">方法</label>
                  <select
                    value={editingHttp.method}
                    onChange={(e) =>
                      setEditingHttp({
                        ...editingHttp,
                        method: e.target.value as CustomHttpConnectorInput['method'],
                      })
                    }
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 font-mono"
                  >
                    <option value="POST">POST</option>
                    <option value="GET">GET</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                  </select>
                </div>
                <div className="col-span-3">
                  <label className="block text-slate-600 mb-1">请求 URL</label>
                  <input
                    value={editingHttp.url}
                    onChange={(e) =>
                      setEditingHttp({ ...editingHttp, url: e.target.value })
                    }
                    placeholder="https://your-service.example.com/webhook"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">鉴权方式</label>
                  <select
                    value={editingHttp.authType}
                    onChange={(e) =>
                      setEditingHttp({
                        ...editingHttp,
                        authType: e.target.value as CustomHttpConnectorInput['authType'],
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="none">无鉴权</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="api_key_header">自定义 Header Key</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">密钥 / Token</label>
                  <input
                    type="password"
                    value={editingHttp.secret || ''}
                    onChange={(e) =>
                      setEditingHttp({ ...editingHttp, secret: e.target.value })
                    }
                    placeholder="可选，加密存储"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1">
                  请求体 JSON 模板（支持 {'{{event}}'} / {'{{text}}'} / {'{{product.title}}'} 占位符）
                </label>
                <textarea
                  rows={3}
                  value={editingHttp.bodyTemplate || ''}
                  onChange={(e) =>
                    setEditingHttp({ ...editingHttp, bodyTemplate: e.target.value })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1">
                  响应 JSONPath 字段映射（自定义识图接口使用）
                </label>
                <textarea
                  rows={3}
                  value={httpMappingText}
                  onChange={(e) => setHttpMappingText(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono text-[11px]"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleSaveHttp()}
                className="btn-primary w-full py-2 rounded-xl font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                保存连接器
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: 拼多多开放平台 / ERP 骨架 */}
      {tab === 'erp' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {erpConnectors.map((erp) => {
            const d = erpDrafts[erp.id] || {
              endpoint: erp.endpoint,
              appKey: erp.appKey,
              appSecret: '',
              accessToken: '',
              shopExternalId: erp.shopExternalId,
              enabled: erp.enabled,
            };
            return (
              <div key={erp.id} className="card-surface p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {erp.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {erp.statusNote}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-medium shrink-0">
                    <input
                      type="checkbox"
                      checked={d.enabled}
                      onChange={(e) =>
                        setErpDrafts((prev) => ({
                          ...prev,
                          [erp.id]: { ...d, enabled: e.target.checked },
                        }))
                      }
                    />
                    启用
                  </label>
                </div>

                <div>
                  <label className="block text-slate-600 mb-1">网关端点</label>
                  <input
                    value={d.endpoint}
                    onChange={(e) =>
                      setErpDrafts((prev) => ({
                        ...prev,
                        [erp.id]: { ...d, endpoint: e.target.value },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-[11px]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1">
                      App Key / Client ID
                    </label>
                    <input
                      value={d.appKey}
                      onChange={(e) =>
                        setErpDrafts((prev) => ({
                          ...prev,
                          [erp.id]: { ...d, appKey: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">
                      App Secret {erp.hasAppSecret ? `(${erp.appSecretMasked})` : ''}
                    </label>
                    <input
                      type="password"
                      value={d.appSecret}
                      onChange={(e) =>
                        setErpDrafts((prev) => ({
                          ...prev,
                          [erp.id]: { ...d, appSecret: e.target.value },
                        }))
                      }
                      placeholder={erp.hasAppSecret ? '留空保持不变' : '填入密钥'}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1">
                      Access Token{' '}
                      {erp.hasAccessToken ? `(${erp.accessTokenMasked})` : ''}
                    </label>
                    <input
                      type="password"
                      value={d.accessToken}
                      onChange={(e) =>
                        setErpDrafts((prev) => ({
                          ...prev,
                          [erp.id]: { ...d, accessToken: e.target.value },
                        }))
                      }
                      placeholder="授权令牌（可选）"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">外部店铺编号</label>
                    <input
                      value={d.shopExternalId}
                      onChange={(e) =>
                        setErpDrafts((prev) => ({
                          ...prev,
                          [erp.id]: { ...d, shopExternalId: e.target.value },
                        }))
                      }
                      placeholder="可选"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveErp(erp)}
                    className="btn-primary flex-1 py-1.5 rounded-xl font-semibold"
                  >
                    保存凭证
                  </button>
                  <button
                    type="button"
                    disabled={testingErpId === erp.id}
                    onClick={() => void handleTestErp(erp.id)}
                    className="btn-secondary px-3 py-1.5 rounded-xl font-medium"
                  >
                    {testingErpId === erp.id ? '校验中...' : '校验签名/连通'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 4: 标题合规词库与规则 */}
      {tab === 'title_rules' && titleRules && (
        <div className="card-surface p-5 space-y-4 max-w-3xl text-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              拼多多手机壳标题生成与合规风控规则
            </h2>
            <p className="text-slate-500 mt-0.5">
              无论 AI 自动写标题还是本地兜底模板，都会经过这里的 60 字符限制、品牌防侵权前缀与违禁词替换规则强制过滤。
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                等效字符上限（默认 60 = 30 汉字）
              </label>
              <input
                type="number"
                value={titleRules.maxUnits}
                onChange={(e) =>
                  setTitleRules({
                    ...titleRules,
                    maxUnits: Number(e.target.value) || 60,
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={titleRules.brandPrefixRequired}
                  onChange={(e) =>
                    setTitleRules({
                      ...titleRules,
                      brandPrefixRequired: e.target.checked,
                    })
                  }
                />
                强制品牌词前自动补「适用」防侵权前缀
              </label>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              店铺手机壳热搜词库（用顿号或逗号分隔）
            </label>
            <textarea
              rows={2}
              value={hotWordsText}
              onChange={(e) => setHotWordsText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              违禁词 / 极限词黑名单（命中时自动拦截替换）
            </label>
            <textarea
              rows={3}
              value={bannedWordsText}
              onChange={(e) => setBannedWordsText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              AI 写标题系统提示词（System Prompt）
            </label>
            <textarea
              rows={3}
              value={titleRules.customPrompt}
              onChange={(e) =>
                setTitleRules({ ...titleRules, customPrompt: e.target.value })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleSaveTitleRules()}
            className="btn-primary px-5 py-2 rounded-xl font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            保存标题规则
          </button>
        </div>
      )}

      {/* Tab 5: 对外本地 REST API & 调用日志 */}
      {tab === 'local_api' && localApiCfg && (
        <div className="space-y-4">
          <div className="card-surface p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  插件对外本地 REST API（/api/v1/*）
                </h2>
                <p className="text-slate-500 mt-0.5">
                  供你的脚本、Excel 宏或自动化程序直接调用本插件的手机壳识图、写标题与草稿推送能力。默认仅监听本机 <code className="font-mono">127.0.0.1</code>。
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={localApiCfg.enabled}
                    onChange={async (e) => {
                      const res = await api.saveLocalRestApiConfig({
                        enabled: e.target.checked,
                      });
                      setLocalApiCfg(res.config);
                      toast.info(e.target.checked ? '已启用本地 REST API' : '已关闭本地 REST API');
                    }}
                  />
                  启用本地 API
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={localApiCfg.requireToken}
                    onChange={async (e) => {
                      const res = await api.saveLocalRestApiConfig({
                        requireToken: e.target.checked,
                      });
                      setLocalApiCfg(res.config);
                    }}
                  />
                  强制 Bearer Token 鉴权
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <span className="font-medium text-slate-600">本地访问令牌：</span>
              <code className="flex-1 font-mono text-[11px] text-slate-900 truncate">
                {revealedToken || localApiCfg.tokenMasked || '未生成'}
              </code>
              <button
                type="button"
                onClick={() => void handleToggleRevealToken()}
                className="btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1"
              >
                {revealedToken ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                {revealedToken ? '隐藏' : '查看'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                复制
              </button>
              <button
                type="button"
                onClick={() => void handleRotateToken()}
                className="btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1 text-amber-800"
              >
                <RefreshCw className="w-3 h-3" />
                重置令牌
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 font-mono text-[11px]">
              <div className="p-2.5 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto">
                <div className="text-slate-400 mb-1"># 1. 识别手机壳型号 + 卖点</div>
                {`POST http://127.0.0.1:3456/api/v1/recognize\nAuthorization: Bearer <TOKEN>\n{"text":"适用苹果16/15ProMax 磁吸防摔气囊壳"}`}
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto">
                <div className="text-slate-400 mb-1"># 2. 一键建款并推入草稿箱</div>
                {`POST http://127.0.0.1:3456/api/v1/products/quick-create\nPOST http://127.0.0.1:3456/api/v1/drafts/push\n{"productId":"prod-xxxx"}`}
              </div>
            </div>
          </div>

          <div className="card-surface p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#e02e24]" />
                最近外接 API 调用日志（密钥已自动脱敏）
              </h3>
              <button
                type="button"
                onClick={async () => {
                  await api.clearApiCallLogs();
                  setCallLogs([]);
                  toast.info('已清空 API 调用日志');
                }}
                className="btn-secondary px-2.5 py-1 rounded-lg text-xs"
              >
                清空日志
              </button>
            </div>

            {callLogs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                暂无 API 调用记录
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                {callLogs.map((log) => (
                  <div
                    key={log.id}
                    className="py-2 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            log.ok
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {log.statusCode ?? (log.ok ? 'OK' : 'ERR')}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {log.targetName}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {log.durationMs}ms
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        {log.method} {log.url}
                      </div>
                      {log.errorMessage && (
                        <div className="text-[11px] text-rose-600 truncate">
                          {log.errorMessage}
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                      {log.createdAt.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
