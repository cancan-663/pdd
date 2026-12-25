export type ShopLoginStatus = 'unknown' | 'logged_in' | 'expired';
export type BrowserChannel = 'msedge' | 'chrome' | 'chromium';
export type AutomationChannelMode = 'auto' | 'cdp' | 'uia' | 'browser';

export interface Shop {
  id: string;
  name: string;
  profileDir: string;
  browserChannel: BrowserChannel;
  loginStatus: ShopLoginStatus;
  lastCheckedAt: string | null;
  defaultShippingTemplate: string;
  notes: string;
  automationChannel?: AutomationChannelMode;
  workbenchWindowTitle?: string | null;
  cdpPort?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceModel {
  id: string;
  brand: string;
  series: string;
  name: string;
  code: string;
  aliases?: string[];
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
  attributeTemplateId?: string | null;
  colorTemplateId?: string | null;
  priceTemplateId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ==================== 三大独立子模板：属性 / 颜色 / 价格 ====================

export type AttributeFieldInputType = 'select' | 'multi_select' | 'text';

export interface AttributeTemplateField {
  key: string;
  value: string;
  required?: boolean;
  inputType?: AttributeFieldInputType;
}

export interface AttributeTemplate {
  id: string;
  name: string;
  description: string;
  brandHint: string;
  fields: AttributeTemplateField[];
  categoryPath?: string[];
  shippingTemplate?: string;
  deliveryPromise?: string;
  servicePromises?: string[];
  createdAt: string;
  updatedAt: string;
}

export type ColorApplyMode = 'match_existing' | 'match_and_fill' | 'replace_all';

export interface ColorTemplateItem {
  id: string;
  name: string;
  aliases: string[];
  code: string;
  hexColor?: string;
  priceDelta: number;
  defaultImagePath?: string | null;
  enabled: boolean;
  sortOrder: number;
}

export interface ColorVariantAddon {
  id: string;
  name: string;
  codeSuffix: string;
  priceDelta: number;
  joinSeparator?: string;
  enabled: boolean;
}

export interface ColorTemplate {
  id: string;
  name: string;
  description: string;
  defaultApplyMode: ColorApplyMode;
  items: ColorTemplateItem[];
  addons: ColorVariantAddon[];
  createdAt: string;
  updatedAt: string;
}

export type PricingMode = 'fixed_base' | 'cost_formula';
export type PriceAdjustmentMode = 'fixed_add' | 'multiplier';
export type PriceEndingRule = 'none' | 'dot8' | 'dot9' | 'dot99' | 'ceil_int';

export interface ModelTierPriceRule {
  keyword: string;
  priceDelta: number;
}

export interface PriceTemplate {
  id: string;
  name: string;
  description: string;
  pricingMode: PricingMode;
  baseGroupPrice: number;
  defaultCostPrice: number;
  shippingCost: number;
  costFormulaType: 'multiplier' | 'margin';
  markupMultiplier: number;
  fixedProfit: number;
  targetMarginRate: number;
  platformFeeRate: number;
  singlePriceMode: PriceAdjustmentMode;
  singlePriceValue: number;
  marketPriceMode: PriceAdjustmentMode;
  marketPriceValue: number;
  useModelDefaultDelta: boolean;
  modelTierRules: ModelTierPriceRule[];
  variantPriceRules: VariantPriceRule[];
  endingRule: PriceEndingRule;
  defaultStock: number;
  createdAt: string;
  updatedAt: string;
}

// ==================== 手机壳知识库 ====================

export type KnowledgeSourceFileKind =
  | 'folder_product'
  | 'spreadsheet'
  | 'document'
  | 'manual';

export interface KnowledgeSource {
  id: string;
  name: string;
  rootDir: string;
  fileCount: number;
  itemCount: number;
  useVisionAi: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeItem {
  id: string;
  sourceId: string | null;
  sourceFile: string;
  sourceKind: KnowledgeSourceFileKind;
  styleCode: string;
  name: string;
  brand: string;
  models: string[];
  colors: string[];
  material: string;
  craft: string[];
  styles: string[];
  sellingPoints: string[];
  attributes: Record<string, string>;
  costPrice: number | null;
  suggestedPrice: number | null;
  imagePaths: string[];
  rawText: string;
  tags: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeMatchRef {
  itemId: string;
  styleCode: string;
  name: string;
  brand: string;
  score: number;
  matchedReasons: string[];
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
  colorHex?: string;
  baseColorName?: string;
  addonName?: string;
  addonPriceDelta?: number;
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
  marketPrice?: number;
  stock: number;
  imagePath: string | null;
  enabled: boolean;
  isUnregisteredModel?: boolean;
  priceLocked?: boolean;
}

export type ProductStatus =
  | 'draft_pending'
  | 'ready'
  | 'queued'
  | 'running'
  | 'paused_auth'
  | 'paused_review'
  | 'pending_verify'
  | 'draft_saved'
  | 'failed';

export type ModelSelectionMode = 'auto' | 'template' | 'manual';
export type ImportTitleMode = 'fill_blank' | 'keep_original' | 'overwrite_all';

export interface ImageCheckSummary {
  total: number;
  compliant: number;
  fixed: number;
  errors: number;
  warnings: string[];
}

// ==================== 手机壳复合识别与自动写标题 ====================

export interface RecognizedModelMatch {
  rawText: string;
  modelId: string | null;
  brand: string;
  series: string;
  modelName: string;
  code: string;
  confidence: number;
  isUnregistered: boolean;
  source: 'vision' | 'text' | 'filename' | 'api';
}

export interface CaseRecognitionResult {
  detectedBrand: string;
  primaryModel: string | null;
  matchedModels: RecognizedModelMatch[];
  unregisteredModels: RecognizedModelMatch[];
  material: string;
  craft: string[];
  style: string[];
  colors: string[];
  features: string[];
  sellingPoints: string[];
  suggestedName: string;
  suggestedAttributes: Record<string, string>;
  cameraCutoutNote: string;
  ocrText: string;
  confidence: number;
  needsReview: boolean;
  reviewReason: string | null;
  providerName: string;
  usedFallback: boolean;
  rawSummary: string;
  knowledgeRefs?: KnowledgeMatchRef[];
  suggestedCostPrice?: number | null;
  createdAt: string;
}

export type TitleStyleKind =
  | 'search_boost'
  | 'pain_point'
  | 'aesthetic'
  | 'template_fallback';

export interface TitleCandidate {
  id: string;
  title: string;
  style: TitleStyleKind;
  styleLabel: string;
  units: number;
  isCompliant: boolean;
  complianceFixes: string[];
  warnings: string[];
  reason: string;
}

export interface TitleRulesConfig {
  hotKeywords: string[];
  bannedWords: string[];
  brandPrefixRequired: boolean;
  maxUnits: number;
  customPrompt: string;
}

export interface ProductItem {
  id: string;
  styleCode: string;
  name: string;
  title: string;
  templateId: string | null;
  attributeTemplateId?: string | null;
  colorTemplateId?: string | null;
  priceTemplateId?: string | null;
  targetShopId: string | null;
  sourceDir: string;
  status: ProductStatus;
  mainImages: ImageAsset[];
  detailImages: ImageAsset[];
  variants: ProductVariant[];
  skus: ProductSku[];
  baseGroupPrice: number | null;
  costPrice?: number | null;
  attributesOverride: Record<string, string>;
  notes: string;
  imageCheckSummary: ImageCheckSummary;
  lastTaskId: string | null;
  lastError: string | null;
  pddDraftUrl: string | null;
  recognitionResult?: CaseRecognitionResult | null;
  titleCandidates?: TitleCandidate[];
  unregisteredModels?: RecognizedModelMatch[];
  knowledgeRefs?: KnowledgeMatchRef[];
  allowPartialDraft?: boolean;
  modelSelectionMode?: ModelSelectionMode;
  createdAt: string;
  updatedAt: string;
}

export type QueueTaskStatus =
  | 'queued'
  | 'running'
  | 'paused_auth'
  | 'paused_review'
  | 'pending_verify'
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
  channelUsed?: 'cdp' | 'uia' | 'browser' | 'mock';
  verified?: boolean;
  skuIncomplete?: boolean;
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
  excelCostPrice?: number;
  excelTemplateName?: string;
  excelAttributeTemplateName?: string;
  excelColorTemplateName?: string;
  excelPriceTemplateName?: string;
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

// ==================== 分层外接 API 与连接器体系 ====================

export type AiProviderKind = 'openai_compatible' | 'gemini';

export interface AiModelProfile {
  id: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  model: string;
  supportsVision: boolean;
  isDefaultVision: boolean;
  isDefaultTitle: boolean;
  extraHeaders: Record<string, string>;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiModelProfileInput {
  id?: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  apiKey?: string;
  clearApiKey?: boolean;
  model: string;
  supportsVision: boolean;
  isDefaultVision: boolean;
  isDefaultTitle: boolean;
  extraHeaders?: Record<string, string>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  enabled?: boolean;
}

export type CustomHttpConnectorRole =
  | 'recognition'
  | 'sourcing'
  | 'post_recognize_webhook'
  | 'post_draft_webhook'
  | 'erp_sync';

export interface CustomHttpConnector {
  id: string;
  name: string;
  role: CustomHttpConnectorRole;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  headers: Record<string, string>;
  authType: 'none' | 'bearer' | 'api_key_header';
  authHeaderName: string;
  hasSecret: boolean;
  secretMasked: string;
  bodyTemplate: string;
  responseMapping: Record<string, string>;
  enabled: boolean;
  timeoutMs: number;
  lastCalledAt: string | null;
  lastStatusOk: boolean | null;
  lastMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomHttpConnectorInput {
  id?: string;
  name: string;
  role: CustomHttpConnectorRole;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  headers?: Record<string, string>;
  authType?: 'none' | 'bearer' | 'api_key_header';
  authHeaderName?: string;
  secret?: string;
  clearSecret?: boolean;
  bodyTemplate?: string;
  responseMapping?: Record<string, string>;
  enabled?: boolean;
  timeoutMs?: number;
}

export type ErpConnectorKind =
  | 'pdd_open_platform'
  | 'dianxiaomi'
  | 'jushuitan'
  | 'wangdiantong';

export interface ErpConnectorConfig {
  id: string;
  kind: ErpConnectorKind;
  name: string;
  endpoint: string;
  appKey: string;
  hasAppSecret: boolean;
  appSecretMasked: string;
  hasAccessToken: boolean;
  accessTokenMasked: string;
  shopExternalId: string;
  extraConfig: Record<string, string>;
  enabled: boolean;
  statusNote: string;
  updatedAt: string;
}

export interface ErpConnectorInput {
  id?: string;
  kind: ErpConnectorKind;
  name: string;
  endpoint: string;
  appKey: string;
  appSecret?: string;
  accessToken?: string;
  shopExternalId?: string;
  extraConfig?: Record<string, string>;
  enabled?: boolean;
}

export interface LocalRestApiConfig {
  enabled: boolean;
  bindHost: '127.0.0.1' | '0.0.0.0';
  requireToken: boolean;
  hasToken: boolean;
  tokenMasked: string;
  allowedOrigins: string[];
}

export interface ApiCallLog {
  id: string;
  category: 'ai' | 'http_connector' | 'erp' | 'local_api';
  targetName: string;
  method: string;
  url: string;
  statusCode: number | null;
  ok: boolean;
  durationMs: number;
  requestPreview: string;
  responsePreview: string;
  errorMessage: string | null;
  createdAt: string;
}

// ==================== Windows 商家工作台探测与双通道 ====================

export interface WorkbenchWindowInfo {
  hwnd: string;
  pid: number;
  processName: string;
  title: string;
  bounds: { x: number; y: number; width: number; height: number };
  isMinimized: boolean;
  isForeground: boolean;
  inferredShopName: string;
}

export interface WorkbenchCdpEndpoint {
  port: number;
  wsUrl: string | null;
  targetCount: number;
  pddPages: Array<{ id: string; title: string; url: string }>;
}

export interface WorkbenchProbeReport {
  platform: string;
  checkedAt: string;
  executablePath: string | null;
  windows: WorkbenchWindowInfo[];
  cdpEndpoints: WorkbenchCdpEndpoint[];
  uiaAvailable: boolean;
  recommendedChannel: 'cdp' | 'uia' | 'browser';
  diagnostics: string[];
}

export interface WorkbenchPageSnapshot {
  channel: 'cdp' | 'uia' | 'browser';
  url: string;
  pageTitle: string;
  goodsTitle: string;
  imageUrls: string[];
  localCachedImages: string[];
  rawText: string;
  existingSpecs: string[];
  extractedAttributes?: Record<string, string>;
  capturedAt: string;
}

export interface DesktopShellState {
  isElectron: boolean;
  mode: 'sidebar' | 'workbench';
  pinned: boolean;
  dockToWorkbench: boolean;
  boundHwnd: string | null;
  boundWindowTitle: string | null;
  shortcut: string;
}
