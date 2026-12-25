import type {
  AiModelProfile,
  AiModelProfileInput,
  ApiCallLog,
  AttributeTemplate,
  CaseRecognitionResult,
  CaseTemplate,
  ColorApplyMode,
  ColorTemplate,
  CustomHttpConnector,
  CustomHttpConnectorInput,
  DeviceModel,
  ErpConnectorConfig,
  ErpConnectorInput,
  ImageFitMode,
  ImportTitleMode,
  KnowledgeItem,
  KnowledgeMatchRef,
  KnowledgeSource,
  LocalRestApiConfig,
  ModelSelectionMode,
  PddSelectorConfig,
  PriceTemplate,
  ProductItem,
  QueueEngineState,
  QueueTask,
  RecognizedModelMatch,
  ScanFolderPreviewItem,
  Shop,
  TitleCandidate,
  TitleRulesConfig,
  WorkbenchPageSnapshot,
  WorkbenchProbeReport,
  WorkbenchWindowInfo,
} from '@shared/types';
import { demoApi } from './demoStore';

export const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export function fileUrl(localPath?: string | null): string {
  if (!localPath) return '';
  if (
    localPath.startsWith('data:') ||
    localPath.startsWith('http://') ||
    localPath.startsWith('https://')
  ) {
    return localPath;
  }
  return `/api/files?path=${encodeURIComponent(localPath)}`;
}

export function resetDemoStore(): void {
  if (IS_DEMO_MODE) {
    demoApi.resetDemo();
  }
}

const realApi = {
  // Shops
  listShops: () => request<Shop[]>('/api/shops'),
  createShop: (payload: {
    name: string;
    browserChannel?: Shop['browserChannel'];
    defaultShippingTemplate?: string;
    notes?: string;
  }) =>
    request<Shop>('/api/shops', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateShop: (id: string, patch: Partial<Shop>) =>
    request<Shop>(`/api/shops/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteShop: (id: string) =>
    request<{ deleted: boolean }>(`/api/shops/${id}`, { method: 'DELETE' }),
  openShopLogin: (id: string) =>
    request<{ shop: Shop; status: Shop['loginStatus']; detail: string }>(
      `/api/shops/${id}/open-login`,
      { method: 'POST' },
    ),
  checkShopLogin: (id: string) =>
    request<{ shop: Shop; status: Shop['loginStatus']; detail: string }>(
      `/api/shops/${id}/check-login`,
      { method: 'POST' },
    ),
  openShopUrl: (id: string, url?: string) =>
    request<{ ok: boolean; url: string }>(`/api/shops/${id}/open-url`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  pickFolder: () =>
    request<{ path: string | null }>('/api/system/pick-folder', {
      method: 'POST',
    }),
  openFolder: (folderPath: string) =>
    request<{ ok: boolean }>('/api/system/open-folder', {
      method: 'POST',
      body: JSON.stringify({ path: folderPath }),
    }),
  probeShopDom: (id: string, url?: string) =>
    request<{
      url: string;
      title: string;
      elements: Array<{
        tag: string;
        type: string;
        placeholder: string;
        text: string;
        id: string;
        className: string;
        suggestedSelector: string;
      }>;
    }>(`/api/shops/${id}/probe-dom`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  // Models & Templates
  listModels: () => request<DeviceModel[]>('/api/models'),
  saveModel: (model: Omit<DeviceModel, 'id'> & { id?: string }) =>
    request<DeviceModel>('/api/models', {
      method: 'POST',
      body: JSON.stringify(model),
    }),
  deleteModel: (id: string) =>
    request<{ deleted: boolean }>(`/api/models/${id}`, { method: 'DELETE' }),

  listTemplates: () => request<CaseTemplate[]>('/api/templates'),
  saveTemplate: (
    tpl: Omit<CaseTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ) =>
    request<CaseTemplate>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    }),
  deleteTemplate: (id: string) =>
    request<{ deleted: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),

  // Sub-Templates: Attribute / Color / Price
  listAttributeTemplates: () =>
    request<AttributeTemplate[]>('/api/attribute-templates'),
  saveAttributeTemplate: (
    tpl: Omit<AttributeTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ) =>
    request<AttributeTemplate>('/api/attribute-templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    }),
  deleteAttributeTemplate: (id: string) =>
    request<{ deleted: boolean }>(`/api/attribute-templates/${id}`, {
      method: 'DELETE',
    }),

  listColorTemplates: () => request<ColorTemplate[]>('/api/color-templates'),
  saveColorTemplate: (
    tpl: Omit<ColorTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ) =>
    request<ColorTemplate>('/api/color-templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    }),
  deleteColorTemplate: (id: string) =>
    request<{ deleted: boolean }>(`/api/color-templates/${id}`, {
      method: 'DELETE',
    }),

  listPriceTemplates: () => request<PriceTemplate[]>('/api/price-templates'),
  savePriceTemplate: (
    tpl: Omit<PriceTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ) =>
    request<PriceTemplate>('/api/price-templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    }),
  deletePriceTemplate: (id: string) =>
    request<{ deleted: boolean }>(`/api/price-templates/${id}`, {
      method: 'DELETE',
    }),

  // Knowledge Base
  listKnowledgeSources: () =>
    request<KnowledgeSource[]>('/api/knowledge/sources'),
  createSampleKnowledge: (rootDir?: string) =>
    request<{ rootDir: string }>('/api/knowledge/create-sample', {
      method: 'POST',
      body: JSON.stringify({ rootDir }),
    }),
  importKnowledgeFolder: (payload: {
    rootDir: string;
    name?: string;
    useVisionAi?: boolean;
  }) =>
    request<{
      source: KnowledgeSource;
      items: KnowledgeItem[];
      summary: {
        scannedFiles: number;
        spreadsheets: number;
        documents: number;
        productFolders: number;
        importedItems: number;
        skippedCount?: number;
      };
      skippedFiles?: Array<{ filePath: string; fileName: string; reason: string }>;
    }>('/api/knowledge/import-folder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resyncKnowledgeSource: (id: string, useVisionAi?: boolean) =>
    request<{
      source: KnowledgeSource;
      items: KnowledgeItem[];
      summary: {
        scannedFiles: number;
        spreadsheets: number;
        documents: number;
        productFolders: number;
        importedItems: number;
        skippedCount?: number;
      };
      skippedFiles?: Array<{ filePath: string; fileName: string; reason: string }>;
    }>(`/api/knowledge/sources/${id}/resync`, {
      method: 'POST',
      body: JSON.stringify(
        useVisionAi !== undefined ? { useVisionAi } : {},
      ),
    }),
  deleteKnowledgeSource: (id: string, deleteItems = true) =>
    request<{ deleted: boolean }>(
      `/api/knowledge/sources/${id}?deleteItems=${deleteItems ? '1' : '0'}`,
      { method: 'DELETE' },
    ),
  listKnowledgeItems: (params?: {
    sourceId?: string;
    brand?: string;
    keyword?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.sourceId) qs.set('sourceId', params.sourceId);
    if (params?.brand) qs.set('brand', params.brand);
    if (params?.keyword) qs.set('keyword', params.keyword);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<KnowledgeItem[]>(`/api/knowledge/items${suffix}`);
  },
  saveKnowledgeItem: (
    item: Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ) =>
    request<KnowledgeItem>('/api/knowledge/items', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateKnowledgeItem: (id: string, patch: Partial<KnowledgeItem>) =>
    request<KnowledgeItem>(`/api/knowledge/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteKnowledgeItem: (id: string) =>
    request<{ deleted: boolean }>(`/api/knowledge/items/${id}`, {
      method: 'DELETE',
    }),
  searchKnowledge: (payload: {
    queryText?: string;
    styleCode?: string;
    brand?: string;
    limit?: number;
  }) =>
    request<{ items: KnowledgeItem[]; refs: KnowledgeMatchRef[] }>(
      '/api/knowledge/search',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  convertKnowledgeToProducts: (payload: {
    itemIds: string[];
    templateId?: string | null;
    attributeTemplateId?: string | null;
    colorTemplateId?: string | null;
    colorApplyMode?: ColorApplyMode;
    priceTemplateId?: string | null;
    targetShopId?: string | null;
    fitMode?: ImageFitMode;
  }) =>
    request<{ products: ProductItem[] }>('/api/knowledge/items/to-products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  extractTemplateFromKnowledge: (payload: {
    kind: 'attribute' | 'color' | 'price';
    itemIds: string[];
    name?: string;
  }) =>
    request<{
      kind: 'attribute' | 'color' | 'price';
      template: AttributeTemplate | ColorTemplate | PriceTemplate;
    }>('/api/knowledge/items/extract-template', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Import
  getDefaultSamplePath: () =>
    request<{ path: string }>('/api/import/default-sample-path'),
  createSampleMaterials: (rootDir?: string) =>
    request<{ rootDir: string }>('/api/import/create-sample', {
      method: 'POST',
      body: JSON.stringify({ rootDir }),
    }),
  scanImportDir: (rootDir: string) =>
    request<{ rootDir: string; items: ScanFolderPreviewItem[] }>(
      '/api/import/scan',
      {
        method: 'POST',
        body: JSON.stringify({ rootDir }),
      },
    ),
  commitImport: (payload: {
    folderPaths: string[];
    rootDir?: string;
    templateId: string;
    attributeTemplateId?: string | null;
    colorTemplateId?: string | null;
    colorApplyMode?: ColorApplyMode;
    priceTemplateId?: string | null;
    defaultCostPrice?: number | null;
    targetShopId: string | null;
    duplicateMode?: 'skip' | 'overwrite' | 'copy';
    fitMode?: ImageFitMode;
    autoRecognize?: boolean;
    autoGenerateTitle?: boolean;
    titleGenerateMode?: ImportTitleMode;
  }) =>
    request<{
      imported: ProductItem[];
      skippedCount?: number;
      skipped?: Array<{ folderPath: string; folderName: string; reason: string }>;
      failed?: Array<{ folderPath: string; folderName: string; error: string }>;
    }>('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Products
  listProducts: () => request<ProductItem[]>('/api/products'),
  updateProduct: (id: string, patch: Partial<ProductItem>) =>
    request<ProductItem>(`/api/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  applyTemplate: (
    id: string,
    payload: {
      templateId?: string;
      attributeTemplateId?: string | null;
      colorTemplateId?: string | null;
      colorApplyMode?: ColorApplyMode;
      priceTemplateId?: string | null;
      applyColorChanges?: boolean;
      preserveCustomTitle?: boolean;
      baseGroupPrice?: number | null;
      costPrice?: number | null;
      resetVariantRules?: boolean;
    },
  ) =>
    request<ProductItem>(`/api/products/${id}/apply-template`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reprocessImages: (
    id: string,
    options?: { fitMode?: ImageFitMode; rescanFolder?: boolean },
  ) =>
    request<ProductItem>(`/api/products/${id}/reprocess-images`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),
  rebuildTitle: (id: string, options?: { previewOnly?: boolean }) =>
    request<ProductItem>(`/api/products/${id}/rebuild-title`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),
  cloneProduct: (id: string, targetShopId?: string | null) =>
    request<ProductItem>(`/api/products/${id}/clone`, {
      method: 'POST',
      body: JSON.stringify(
        targetShopId !== undefined ? { targetShopId } : {},
      ),
    }),
  batchUpdateProducts: (payload: {
    ids: string[];
    targetShopId?: string | null;
    templateId?: string;
    attributeTemplateId?: string | null;
    colorTemplateId?: string | null;
    colorApplyMode?: ColorApplyMode;
    priceTemplateId?: string | null;
    costPrice?: number | null;
    preserveCustomTitle?: boolean;
    priceDelta?: number;
    priceEnding?: number;
  }) =>
    request<{ updatedCount: number }>('/api/products/batch-update', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteProduct: (id: string) =>
    request<{ deleted: boolean }>(`/api/products/${id}`, { method: 'DELETE' }),
  batchDeleteProducts: (ids: string[]) =>
    request<{ deletedCount: number }>('/api/products/batch-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  batchRestoreProducts: (items: ProductItem[]) =>
    request<{ restoredCount: number }>('/api/products/batch-restore', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  approveReviewProduct: (id: string) =>
    request<{ task: QueueTask | null; product: ProductItem | null }>(
      `/api/products/${id}/approve-review`,
      { method: 'POST' },
    ),
  confirmVerifiedProduct: (id: string) =>
    request<ProductItem>(`/api/products/${id}/confirm-verified`, {
      method: 'POST',
    }),

  // Queue
  getQueue: () =>
    request<{ state: QueueEngineState; tasks: QueueTask[] }>('/api/queue'),
  updateQueueConfig: (cfg: {
    throttleMinMs?: number;
    throttleMaxMs?: number;
    defaultHeadless?: boolean;
  }) =>
    request<QueueEngineState>('/api/queue/config', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),
  enqueueProducts: (payload: {
    productIds: string[];
    shopId: string;
    headless?: boolean;
  }) =>
    request<{ tasks: QueueTask[] }>('/api/queue/enqueue', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  enqueueMultiShop: (payload: {
    groups: Array<{ shopId: string; productIds: string[] }>;
    headless?: boolean;
  }) =>
    request<{ tasks: QueueTask[] }>('/api/queue/enqueue-multi', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveReviewTask: (taskId: string) =>
    request<QueueTask>(`/api/queue/tasks/${taskId}/approve-review`, {
      method: 'POST',
    }),
  pauseShopQueue: (shopId: string) =>
    request<QueueEngineState>(`/api/queue/shops/${shopId}/pause`, {
      method: 'POST',
    }),
  resumeShopQueue: (shopId: string) =>
    request<QueueEngineState>(`/api/queue/shops/${shopId}/resume`, {
      method: 'POST',
    }),
  retryTask: (taskId: string) =>
    request<QueueTask>(`/api/queue/tasks/${taskId}/retry`, { method: 'POST' }),
  cancelTask: (taskId: string) =>
    request<QueueTask>(`/api/queue/tasks/${taskId}/cancel`, { method: 'POST' }),

  retryAllFailedTasks: () =>
    request<{ tasks: QueueTask[] }>('/api/queue/retry-failed', {
      method: 'POST',
    }),
  clearFinishedTasks: () =>
    request<{ clearedCount: number }>('/api/queue/clear-finished', {
      method: 'POST',
    }),
  exportConfigBackup: () =>
    request<{
      exportedAt: string;
      version: string;
      templates: CaseTemplate[];
      attributeTemplates?: AttributeTemplate[];
      colorTemplates?: ColorTemplate[];
      priceTemplates?: PriceTemplate[];
      models: DeviceModel[];
      knowledgeItems?: KnowledgeItem[];
    }>('/api/backup/config'),
  importConfigBackup: (payload: {
    templates?: CaseTemplate[];
    attributeTemplates?: AttributeTemplate[];
    colorTemplates?: ColorTemplate[];
    priceTemplates?: PriceTemplate[];
    models?: DeviceModel[];
    knowledgeItems?: KnowledgeItem[];
  }) =>
    request<{
      modelCount: number;
      templateCount: number;
      attributeTemplateCount?: number;
      colorTemplateCount?: number;
      priceTemplateCount?: number;
      knowledgeItemCount?: number;
    }>('/api/backup/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Selectors
  getSelectors: () => request<PddSelectorConfig>('/api/selectors'),
  saveSelectors: (cfg: PddSelectorConfig) =>
    request<PddSelectorConfig>('/api/selectors', {
      method: 'PUT',
      body: JSON.stringify(cfg),
    }),
  resetSelectors: () =>
    request<PddSelectorConfig>('/api/selectors/reset', { method: 'POST' }),
  switchTargetMode: (mode: 'pdd' | 'mock', port?: number) =>
    request<PddSelectorConfig>('/api/selectors/mode', {
      method: 'POST',
      body: JSON.stringify(port ? { mode, port } : { mode }),
    }),

  // ==================== 手机壳识别、AI 写标题与快捷建款 ====================
  recognizeCase: (payload: {
    images?: Array<{ filePath?: string; base64DataUrl?: string; mimeType?: string }>;
    text?: string;
    fileNames?: string[];
    folderName?: string;
    profileId?: string;
    productId?: string;
  }) =>
    request<CaseRecognitionResult>('/api/hub/recognize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateTitles: (payload: {
    recognition?: CaseRecognitionResult | null;
    productId?: string;
    productName?: string;
    brand?: string;
    modelNames?: string[];
    material?: string;
    features?: string[];
    styles?: string[];
    templateId?: string;
    profileId?: string;
  }) =>
    request<{
      candidates: TitleCandidate[];
      providerName: string;
      usedFallback: boolean;
      fallbackReason?: string;
    }>('/api/hub/generate-titles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  quickCreateProduct: (payload: {
    images?: Array<{
      fileName: string;
      base64DataUrl?: string;
      localPath?: string;
      role?: 'main' | 'sku' | 'detail';
      label?: string;
    }>;
    text?: string;
    title?: string;
    productName?: string;
    styleCode?: string;
    templateId?: string | null;
    attributeTemplateId?: string | null;
    colorTemplateId?: string | null;
    colorApplyMode?: ColorApplyMode;
    priceTemplateId?: string | null;
    targetShopId?: string | null;
    baseGroupPrice?: number | null;
    costPrice?: number | null;
    modelSelectionMode?: ModelSelectionMode;
    selectedModelIds?: string[];
    unregisteredModels?: RecognizedModelMatch[];
    variantNames?: string[];
    recognitionResult?: CaseRecognitionResult | null;
    titleCandidates?: TitleCandidate[];
    knowledgeRefs?: KnowledgeMatchRef[];
    attributesOverride?: Record<string, string>;
    notes?: string;
    fitMode?: ImageFitMode;
    autoRecognize?: boolean;
    autoGenerateTitle?: boolean;
    allowPartialDraft?: boolean;
  }) =>
    request<ProductItem>('/api/hub/quick-create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  registerUnregisteredModel: (payload: {
    model: RecognizedModelMatch;
    productId?: string;
  }) =>
    request<{ model: DeviceModel }>('/api/hub/models/register-unregistered', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTitleRules: () => request<TitleRulesConfig>('/api/hub/title-rules'),
  saveTitleRules: (rules: TitleRulesConfig) =>
    request<TitleRulesConfig>('/api/hub/title-rules', {
      method: 'PUT',
      body: JSON.stringify(rules),
    }),

  // ==================== 外接 API 连接器与对外本地 REST API ====================
  listAiProfiles: () => request<AiModelProfile[]>('/api/hub/ai-profiles'),
  saveAiProfile: (payload: AiModelProfileInput) =>
    request<AiModelProfile>('/api/hub/ai-profiles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAiProfile: (id: string) =>
    request<{ deleted: boolean }>(`/api/hub/ai-profiles/${id}`, {
      method: 'DELETE',
    }),
  testAiProfile: (id: string, apiKey?: string) =>
    request<{
      ok: boolean;
      durationMs: number;
      message: string;
      reply?: string;
      profile: AiModelProfile;
    }>(`/api/hub/ai-profiles/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    }),

  listHttpConnectors: () =>
    request<CustomHttpConnector[]>('/api/hub/http-connectors'),
  saveHttpConnector: (payload: CustomHttpConnectorInput) =>
    request<CustomHttpConnector>('/api/hub/http-connectors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteHttpConnector: (id: string) =>
    request<{ deleted: boolean }>(`/api/hub/http-connectors/${id}`, {
      method: 'DELETE',
    }),
  testHttpConnector: (id: string, context?: Record<string, unknown>) =>
    request<{
      ok: boolean;
      statusCode: number | null;
      durationMs: number;
      mappedData: Record<string, unknown>;
      errorMessage?: string;
      connector: CustomHttpConnector;
    }>(`/api/hub/http-connectors/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(context ? { context } : {}),
    }),

  listErpConnectors: () =>
    request<ErpConnectorConfig[]>('/api/hub/erp-connectors'),
  saveErpConnector: (payload: ErpConnectorInput) =>
    request<ErpConnectorConfig>('/api/hub/erp-connectors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  testErpConnector: (id: string) =>
    request<{
      ok: boolean;
      message: string;
      signedPreview?: Record<string, string>;
    }>(`/api/hub/erp-connectors/${id}/test`, { method: 'POST' }),

  getLocalRestApiConfig: () =>
    request<LocalRestApiConfig>('/api/hub/local-rest-api'),
  getLocalRestApiToken: () =>
    request<{ token: string }>('/api/hub/local-rest-api/token'),
  saveLocalRestApiConfig: (payload: {
    enabled?: boolean;
    bindHost?: '127.0.0.1' | '0.0.0.0';
    requireToken?: boolean;
    allowedOrigins?: string[];
    regenerateToken?: boolean;
  }) =>
    request<{ config: LocalRestApiConfig; plainToken?: string }>(
      '/api/hub/local-rest-api',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  listApiCallLogs: (limit = 80) =>
    request<ApiCallLog[]>(`/api/hub/logs?limit=${limit}`),
  clearApiCallLogs: () =>
    request<{ clearedCount: number }>('/api/hub/logs', { method: 'DELETE' }),

  // ==================== 拼多多商家工作台窗口探测与抓页 ====================
  probeWorkbench: () => request<WorkbenchProbeReport>('/api/workbench/probe'),
  listWorkbenchWindows: () =>
    request<{ windows: WorkbenchWindowInfo[] }>('/api/workbench/windows'),
  launchWorkbenchCdp: (executablePath: string, port = 9222) =>
    request<{ launched: boolean; message: string }>('/api/workbench/launch-cdp', {
      method: 'POST',
      body: JSON.stringify({ executablePath, port }),
    }),
  captureWorkbenchPage: (payload: {
    shopId?: string | null;
    cdpPort?: number | null;
    hwnd?: string | null;
  }) =>
    request<WorkbenchPageSnapshot>('/api/workbench/capture-page', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export const api: typeof realApi = IS_DEMO_MODE
  ? (demoApi as typeof realApi)
  : realApi;
