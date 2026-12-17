import type {
  CaseTemplate,
  DeviceModel,
  ImageFitMode,
  PddSelectorConfig,
  ProductItem,
  QueueEngineState,
  QueueTask,
  ScanFolderPreviewItem,
  Shop,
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
    targetShopId: string | null;
    duplicateMode?: 'skip' | 'overwrite' | 'copy';
    fitMode?: ImageFitMode;
  }) =>
    request<{ imported: ProductItem[]; skippedCount?: number }>(
      '/api/import/commit',
      {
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
      templateId: string;
      preserveCustomTitle?: boolean;
      baseGroupPrice?: number | null;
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
      models: DeviceModel[];
    }>('/api/backup/config'),
  importConfigBackup: (payload: {
    templates?: CaseTemplate[];
    models?: DeviceModel[];
  }) =>
    request<{ modelCount: number; templateCount: number }>(
      '/api/backup/config',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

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
};

export const api: typeof realApi = IS_DEMO_MODE
  ? (demoApi as typeof realApi)
  : realApi;
