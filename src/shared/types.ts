export type ShopLoginStatus = 'unknown' | 'logged_in' | 'expired';
export type BrowserChannel = 'msedge' | 'chrome' | 'chromium';

export interface Shop {
  id: string;
  name: string;
  profileDir: string;
  browserChannel: BrowserChannel;
  loginStatus: ShopLoginStatus;
  lastCheckedAt: string | null;
  defaultShippingTemplate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceModel {
  id: string;
  brand: string;
  series: string;
  name: string;
  code: string;
  priceDelta: number;
  sortOrder: number;
  enabled: boolean;
}

export interface VariantPriceRule {
  keyword: string;
  priceDelta: number;
  codeSuffix?: string;
}

export interface TemplateModelSelection {
  modelId: string;
  priceDeltaOverride?: number;
}

export interface CaseTemplate {
  id: string;
  name: string;
  categoryPath: string[];
  attributes: Record<string, string>;
  titleTemplate: string;
  brandLabel: string;
  coreModelsLabel: string;
  materialLabel: string;
  styleLabel: string;
  skuCodePattern: string;
  baseGroupPrice: number;
  singlePriceMarkup: number;
  defaultStock: number;
  shippingTemplate: string;
  deliveryPromise: string;
  servicePromises: string[];
  modelSelections: TemplateModelSelection[];
  variantPriceRules: VariantPriceRule[];
  createdAt: string;
  updatedAt: string;
}

export type ImageRole = 'main' | 'sku' | 'detail';
export type ImageComplianceStatus = 'unchecked' | 'ok' | 'auto_fixed' | 'error';
export type ImageFitMode = 'white' | 'edge' | 'blur' | 'cover';

export interface ImageAsset {
  id: string;
  role: ImageRole;
  originalPath: string;
  processedPath: string | null;
  fileName: string;
  label: string;
  width: number;
  height: number;
  sizeBytes: number;
  processedWidth: number | null;
  processedHeight: number | null;
  processedSizeBytes: number | null;
  complianceStatus: ImageComplianceStatus;
  complianceNote: string;
}

export interface ProductVariant {
  id: string;
  name: string;
  code: string;
  imageId: string | null;
  imagePath: string | null;
  priceDelta: number;
  enabled: boolean;
}

export interface ProductSku {
  id: string;
  variantId: string;
  variantName: string;
  modelId: string;
  modelName: string;
  modelCode: string;
  skuCode: string;
  groupPrice: number;
  singlePrice: number;
  stock: number;
  imagePath: string | null;
  enabled: boolean;
}

export type ProductStatus =
  | 'draft_pending'
  | 'ready'
  | 'queued'
  | 'running'
  | 'paused_auth'
  | 'draft_saved'
  | 'failed';

export interface ImageCheckSummary {
  total: number;
  compliant: number;
  fixed: number;
  errors: number;
  warnings: string[];
}

export interface ProductItem {
  id: string;
  styleCode: string;
  name: string;
  title: string;
  templateId: string | null;
  targetShopId: string | null;
  sourceDir: string;
  status: ProductStatus;
  mainImages: ImageAsset[];
  detailImages: ImageAsset[];
  variants: ProductVariant[];
  skus: ProductSku[];
  baseGroupPrice: number | null;
  attributesOverride: Record<string, string>;
  notes: string;
  imageCheckSummary: ImageCheckSummary;
  lastTaskId: string | null;
  lastError: string | null;
  pddDraftUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export type QueueTaskStatus =
  | 'queued'
  | 'running'
  | 'paused_auth'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export interface TaskLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

export interface QueueTask {
  id: string;
  productId: string;
  productTitle: string;
  styleCode: string;
  shopId: string;
  shopName: string;
  status: QueueTaskStatus;
  headless: boolean;
  currentStep: string;
  progress: number;
  screenshotPath: string | null;
  errorMessage: string | null;
  logs: TaskLogEntry[];
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface SelectorFieldConfig {
  key: string;
  label: string;
  description: string;
  selectors: string[];
  actionType: 'input' | 'click' | 'upload' | 'select_text' | 'custom';
  required: boolean;
}

export interface PddSelectorConfig {
  version: string;
  publishUrl: string;
  loginUrl: string;
  goodsListUrl: string;
  updatedAt: string;
  fields: SelectorFieldConfig[];
}

export interface ScanFolderPreviewItem {
  folderName: string;
  folderPath: string;
  styleCode: string;
  name: string;
  mainImageCount: number;
  skuImageCount: number;
  detailImageCount: number;
  excelMatched: boolean;
  excelTitle?: string;
  excelBasePrice?: number;
  excelTemplateName?: string;
  excelShopName?: string;
  warnings: string[];
  alreadyImported: boolean;
}

export interface QueueEngineState {
  runningShopIds: string[];
  pausedShopIds: string[];
  throttleMinMs: number;
  throttleMaxMs: number;
  defaultHeadless: boolean;
}
