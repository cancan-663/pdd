import type {
  AttributeTemplate,
  CaseTemplate,
  ColorTemplate,
  DeviceModel,
  ImageFitMode,
  KnowledgeItem,
  KnowledgeSource,
  PddSelectorConfig,
  PriceTemplate,
  ProductItem,
  ProductSku,
  ProductVariant,
  QueueEngineState,
  QueueTask,
  ScanFolderPreviewItem,
  Shop,
} from '@shared/types';
import {
  DEFAULT_ATTRIBUTE_TEMPLATES,
  DEFAULT_COLOR_TEMPLATES,
  DEFAULT_PRICE_TEMPLATES,
} from '@shared/catalogPresets';
import { renderTemplateTitlePreview } from '../utils/format';
import { resolveReadyOrPendingStatus } from '@shared/preflight';

const STORAGE_KEY = 'pdd_lister_demo_state_v1';

function svgCardDataUrl(params: {
  bg: string;
  accent: string;
  title: string;
  subtitle: string;
  width?: number;
  height?: number;
}): string {
  const w = params.width || 800;
  const h = params.height || 800;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${params.bg}"/>
        <stop offset="100%" stop-color="#ffffff"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect x="${Math.round(w * 0.25)}" y="${Math.round(h * 0.12)}" width="${Math.round(w * 0.5)}" height="${Math.round(h * 0.76)}" rx="48" fill="#ffffff" stroke="${params.accent}" stroke-width="10"/>
    <rect x="${Math.round(w * 0.31)}" y="${Math.round(h * 0.17)}" width="${Math.round(w * 0.17)}" height="${Math.round(h * 0.15)}" rx="22" fill="${params.bg}" stroke="${params.accent}" stroke-width="4"/>
    <circle cx="${Math.round(w * 0.36)}" cy="${Math.round(h * 0.22)}" r="16" fill="${params.accent}" opacity="0.75"/>
    <circle cx="${Math.round(w * 0.43)}" cy="${Math.round(h * 0.27)}" r="16" fill="${params.accent}" opacity="0.5"/>
    <text x="50%" y="${Math.round(h * 0.54)}" font-family="sans-serif" font-size="34" font-weight="700" fill="#1e293b" text-anchor="middle">${params.title}</text>
    <text x="50%" y="${Math.round(h * 0.62)}" font-family="sans-serif" font-size="22" fill="#64748b" text-anchor="middle">${params.subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface DemoState {
  shops: Shop[];
  models: DeviceModel[];
  templates: CaseTemplate[];
  products: ProductItem[];
  tasks: QueueTask[];
  queueConfig: {
    throttleMinMs: number;
    throttleMaxMs: number;
    defaultHeadless: boolean;
  };
  pausedShopIds: string[];
  runningShopIds: string[];
  selectors: PddSelectorConfig;
}

function buildSkusForDemo(
  styleCode: string,
  tpl: CaseTemplate,
  models: DeviceModel[],
  variants: ProductVariant[],
  baseOverride: number | null,
  options?: { resetVariantRules?: boolean; existingSkus?: ProductSku[] },
): { variants: ProductVariant[]; skus: ProductSku[] } {
  const basePrice = baseOverride && baseOverride > 0 ? baseOverride : tpl.baseGroupPrice;
  const selectedIds = new Set(tpl.modelSelections.map((m) => m.modelId));
  const selectedModels = models
    .filter((m) => selectedIds.has(m.id))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const existingMap = new Map(
    (options?.existingSkus || []).map((s) => [`${s.variantId}::${s.modelId}`, s]),
  );

  const enrichedVariants = variants.map((v) => {
    let delta = 0;
    for (const r of tpl.variantPriceRules) {
      if (r.keyword.trim() && v.name.toLowerCase().includes(r.keyword.toLowerCase())) {
        delta += Number(r.priceDelta) || 0;
      }
    }
    return {
      ...v,
      priceDelta: options?.resetVariantRules
        ? delta
        : v.priceDelta !== 0
          ? v.priceDelta
          : delta,
    };
  });

  const skus: ProductSku[] = [];
  for (const v of enrichedVariants) {
    for (const m of selectedModels) {
      const existing = existingMap.get(`${v.id}::${m.id}`);
      const override = tpl.modelSelections.find((s) => s.modelId === m.id)?.priceDeltaOverride;
      const modelDelta = override ?? m.priceDelta;
      const groupPrice = Math.max(0.01, Math.round((basePrice + v.priceDelta + modelDelta) * 100) / 100);
      const singlePrice = Math.round((groupPrice + tpl.singlePriceMarkup) * 100) / 100;
      skus.push({
        id: existing?.id || `sku-${styleCode}-${v.code}-${m.code}`,
        variantId: v.id,
        variantName: v.name,
        modelId: m.id,
        modelName: m.name,
        modelCode: m.code,
        skuCode: `${styleCode}-${v.code}-${m.code}`,
        groupPrice,
        singlePrice,
        stock: existing ? existing.stock : tpl.defaultStock,
        imagePath: v.imagePath,
        enabled: v.enabled ? (existing ? existing.enabled : true) : false,
      });
    }
  }
  return { variants: enrichedVariants, skus };
}

function createInitialState(): DemoState {
  const now = new Date().toISOString();
  const shops: Shop[] = [
    {
      id: 'shop-demo-1',
      name: '拼多多主力手机壳店（演示）',
      profileDir: 'C:\\pdd-lister\\data\\profiles\\shop-demo-1',
      browserChannel: 'chromium',
      loginStatus: 'logged_in',
      lastCheckedAt: now,
      defaultShippingTemplate: '全国包邮模板',
      notes: '在线演示店铺（已模拟登录）',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'shop-demo-2',
      name: '潮玩数码配件二店（演示）',
      profileDir: 'C:\\pdd-lister\\data\\profiles\\shop-demo-2',
      browserChannel: 'msedge',
      loginStatus: 'unknown',
      lastCheckedAt: null,
      defaultShippingTemplate: '偏远地区补差模板',
      notes: '',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const models: DeviceModel[] = [
    { id: 'm-ip16pm', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16 Pro Max', code: 'IP16PM', priceDelta: 2, sortOrder: 10, enabled: true },
    { id: 'm-ip16p', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16 Pro', code: 'IP16P', priceDelta: 1, sortOrder: 20, enabled: true },
    { id: 'm-ip16', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16', code: 'IP16', priceDelta: 0, sortOrder: 30, enabled: true },
    { id: 'm-ip15pm', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15 Pro Max', code: 'IP15PM', priceDelta: 1, sortOrder: 40, enabled: true },
    { id: 'm-ip15p', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15 Pro', code: 'IP15P', priceDelta: 0, sortOrder: 50, enabled: true },
    { id: 'm-ip15', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15', code: 'IP15', priceDelta: 0, sortOrder: 60, enabled: true },
    { id: 'm-ip14pm', brand: '苹果', series: 'iPhone 14 系列', name: 'iPhone 14 Pro Max', code: 'IP14PM', priceDelta: 0, sortOrder: 70, enabled: true },
    { id: 'm-ip14', brand: '苹果', series: 'iPhone 14 系列', name: 'iPhone 14', code: 'IP14', priceDelta: 0, sortOrder: 80, enabled: true },
    { id: 'm-hw-m70p', brand: '华为', series: 'Mate 70 系列', name: 'Mate 70 Pro', code: 'HWM70P', priceDelta: 2, sortOrder: 210, enabled: true },
    { id: 'm-hw-m70', brand: '华为', series: 'Mate 70 系列', name: 'Mate 70', code: 'HWM70', priceDelta: 0, sortOrder: 220, enabled: true },
    { id: 'm-hw-p70p', brand: '华为', series: 'Pura 70 系列', name: 'Pura 70 Pro', code: 'HWP70P', priceDelta: 1, sortOrder: 230, enabled: true },
  ];

  const tplApple: CaseTemplate = {
    id: 'tpl-apple-silicone',
    name: '苹果全系列卡通/透明防摔壳标准模板',
    categoryPath: ['3C数码配件', '手机配件', '手机保护套/壳'],
    attributes: {
      适用手机品牌: 'Apple/苹果',
      材质: 'TPU软壳',
      保护套质地: '硅胶/TPU',
      流行元素: '彩绘/防摔/气囊',
      风格: '可爱/创意/ins风',
    },
    titleTemplate: '适用{brand}{coreModels}{material}{name}防摔手机壳',
    brandLabel: '苹果',
    coreModelsLabel: '16/15/14ProMax',
    materialLabel: '液态硅胶',
    styleLabel: '高级感',
    skuCodePattern: '{styleCode}-{variantCode}-{modelCode}',
    baseGroupPrice: 16.8,
    singlePriceMarkup: 6,
    defaultStock: 999,
    shippingTemplate: '全国包邮模板',
    deliveryPromise: '48小时内发货',
    servicePromises: ['7天无理由退换', '假一赔十', '坏单包赔'],
    modelSelections: models
      .filter((m) => m.brand === '苹果')
      .map((m) => ({ modelId: m.id })),
    variantPriceRules: [
      { keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' },
      { keyword: '支架', priceDelta: 4, codeSuffix: 'STD' },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const tplHuawei: CaseTemplate = {
    id: 'tpl-huawei-business',
    name: '华为Mate/Pura系列商务素皮防摔壳模板',
    categoryPath: ['3C数码配件', '手机配件', '手机保护套/壳'],
    attributes: {
      适用手机品牌: 'HUAWEI/华为',
      材质: '仿皮/PC硬壳',
      保护套质地: '素皮',
      风格: '商务/简约',
    },
    titleTemplate: '适用{brand}{coreModels}{material}{name}防摔手机壳',
    brandLabel: '华为',
    coreModelsLabel: 'Mate70/Pura70Pro',
    materialLabel: '素皮',
    styleLabel: '商务轻奢',
    skuCodePattern: '{styleCode}-{variantCode}-{modelCode}',
    baseGroupPrice: 24.9,
    singlePriceMarkup: 8,
    defaultStock: 800,
    shippingTemplate: '全国包邮模板',
    deliveryPromise: '48小时内发货',
    servicePromises: ['7天无理由退换', '假一赔十'],
    modelSelections: models
      .filter((m) => m.brand === '华为')
      .map((m) => ({ modelId: m.id })),
    variantPriceRules: [
      { keyword: '磁吸', priceDelta: 6, codeSuffix: 'MAG' },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const bearV1 = svgCardDataUrl({ bg: '#FFF4E6', accent: '#F59E0B', title: '奶油白小熊', subtitle: 'KC101 · 气囊防摔' });
  const bearV2 = svgCardDataUrl({ bg: '#FDE6D2', accent: '#B45309', title: '焦糖棕小熊', subtitle: 'KC101 · 磨砂手感' });
  const bearV3 = svgCardDataUrl({ bg: '#E0F2FE', accent: '#0284C7', title: '磁吸透明小熊', subtitle: 'KC101 · MagSafe (+¥5)' });
  const bearMain2 = svgCardDataUrl({ bg: '#FFE8CC', accent: '#EA580C', title: '奶油小熊细节图', subtitle: '已自动补白边至 900×900' });
  const bearDetail1 = svgCardDataUrl({ bg: '#F8FAFC', accent: '#475569', title: '四角气囊防摔实测', subtitle: '详情长图 790×900', width: 790, height: 900 });

  const kc101Variants: ProductVariant[] = [
    { id: 'v-101-1', name: '奶油白小熊', code: 'WHTBEAR', imageId: 'img-101-v1', imagePath: bearV1, priceDelta: 0, enabled: true },
    { id: 'v-101-2', name: '焦糖棕小熊', code: 'BRNBEAR', imageId: 'img-101-v2', imagePath: bearV2, priceDelta: 0, enabled: true },
    { id: 'v-101-3', name: '磁吸透明小熊', code: 'CLRMAG', imageId: 'img-101-v3', imagePath: bearV3, priceDelta: 5, enabled: true },
  ];

  const kc101: ProductItem = {
    id: 'prod-demo-101',
    styleCode: 'KC101',
    name: '奶油小熊气囊壳',
    title: '适用苹果16/15ProMax手机壳奶油小熊液态硅胶防摔软壳',
    templateId: tplApple.id,
    targetShopId: 'shop-demo-1',
    sourceDir: 'D:\\手机壳素材\\12月新款\\KC101_奶油小熊气囊壳',
    status: 'ready',
    mainImages: [
      {
        id: 'img-101-m1',
        role: 'main',
        originalPath: bearV1,
        processedPath: bearV1,
        fileName: '01_主图.jpg',
        label: '01_主图',
        width: 800,
        height: 800,
        sizeBytes: 184320,
        processedWidth: 800,
        processedHeight: 800,
        processedSizeBytes: 184320,
        complianceStatus: 'ok',
        complianceNote: '合规 (800x800, 180KB)',
      },
      {
        id: 'img-101-m2',
        role: 'main',
        originalPath: bearMain2,
        processedPath: bearMain2,
        fileName: '02_主图.jpg',
        label: '02_主图',
        width: 900,
        height: 720,
        sizeBytes: 215040,
        processedWidth: 900,
        processedHeight: 900,
        processedSizeBytes: 229376,
        complianceStatus: 'auto_fixed',
        complianceNote: '比例 900x720 非1:1，已自动白边居中至正方形',
      },
    ],
    detailImages: [
      {
        id: 'img-101-d1',
        role: 'detail',
        originalPath: bearDetail1,
        processedPath: bearDetail1,
        fileName: '01_详情.jpg',
        label: '01_详情',
        width: 790,
        height: 900,
        sizeBytes: 307200,
        processedWidth: 790,
        processedHeight: 900,
        processedSizeBytes: 307200,
        complianceStatus: 'ok',
        complianceNote: '合规 (790x900, 300KB)',
      },
    ],
    variants: kc101Variants,
    skus: buildSkusForDemo('KC101', tplApple, models, kc101Variants, 15.8).skus,
    baseGroupPrice: 15.8,
    attributesOverride: {},
    notes: '主推款，支持磁吸加价 +5 元，可点右上角「专注审款」体验键盘流操作',
    imageCheckSummary: { total: 6, compliant: 5, fixed: 1, errors: 0, warnings: [] },
    lastTaskId: null,
    lastError: null,
    pddDraftUrl: null,
    createdAt: now,
    updatedAt: now,
  };

  const titV1 = svgCardDataUrl({ bg: '#E2E8F0', accent: '#334155', title: '原色钛灰', subtitle: 'KC102 · 电镀边框' });
  const titV2 = svgCardDataUrl({ bg: '#CBD5E1', accent: '#0F172A', title: '暗夜黑支架', subtitle: 'KC102 · 隐藏支架 (+¥4)' });
  const kc102Variants: ProductVariant[] = [
    { id: 'v-102-1', name: '钛灰色', code: 'GRY', imageId: 'img-102-v1', imagePath: titV1, priceDelta: 0, enabled: true },
    { id: 'v-102-2', name: '暗夜黑支架', code: 'BLKSTD', imageId: 'img-102-v2', imagePath: titV2, priceDelta: 4, enabled: true },
  ];

  const kc102: ProductItem = {
    id: 'prod-demo-102',
    styleCode: 'KC102',
    name: '极简钛灰电镀支架壳',
    title: renderTemplateTitlePreview(tplApple, '极简钛灰电镀支架壳', 'KC102'),
    templateId: tplApple.id,
    targetShopId: 'shop-demo-1',
    sourceDir: 'D:\\手机壳素材\\12月新款\\KC102_极简钛灰电镀支架壳',
    status: 'draft_saved',
    mainImages: [
      {
        id: 'img-102-m1',
        role: 'main',
        originalPath: titV1,
        processedPath: titV1,
        fileName: '01_主图.jpg',
        label: '01_主图',
        width: 800,
        height: 800,
        sizeBytes: 172000,
        processedWidth: 800,
        processedHeight: 800,
        processedSizeBytes: 172000,
        complianceStatus: 'ok',
        complianceNote: '合规 (800x800, 168KB)',
      },
    ],
    detailImages: [
      {
        id: 'img-102-d1',
        role: 'detail',
        originalPath: titV2,
        processedPath: titV2,
        fileName: '01_详情.jpg',
        label: '01_详情',
        width: 790,
        height: 800,
        sizeBytes: 240000,
        processedWidth: 790,
        processedHeight: 800,
        processedSizeBytes: 240000,
        complianceStatus: 'ok',
        complianceNote: '合规 (790x800, 234KB)',
      },
    ],
    variants: kc102Variants,
    skus: buildSkusForDemo('KC102', tplApple, models, kc102Variants, 19.9).skus,
    baseGroupPrice: 19.9,
    attributesOverride: {},
    notes: '商务款支架，已完成草稿箱自动入库演示',
    imageCheckSummary: { total: 4, compliant: 4, fixed: 0, errors: 0, warnings: [] },
    lastTaskId: 'task-demo-102',
    lastError: null,
    pddDraftUrl: 'https://cancan-663.github.io/pdd/?mockSaved=KC102',
    createdAt: now,
    updatedAt: now,
  };

  const flwV1 = svgCardDataUrl({ bg: '#FCE7F3', accent: '#DB2777', title: '落日郁金香', subtitle: 'KC103 · 炫彩菲林' });
  const flwV2 = svgCardDataUrl({ bg: '#EDE9FE', accent: '#7C3AED', title: '磁吸郁金香', subtitle: 'KC103 · MagSafe (+¥6)' });
  const kc103Variants: ProductVariant[] = [
    { id: 'v-103-1', name: '落日粉郁金香', code: 'PNKFLW', imageId: 'img-103-v1', imagePath: flwV1, priceDelta: 0, enabled: true },
    { id: 'v-103-2', name: '磁吸紫郁金香', code: 'PURMAG', imageId: 'img-103-v2', imagePath: flwV2, priceDelta: 6, enabled: true },
  ];

  const kc103: ProductItem = {
    id: 'prod-demo-103',
    styleCode: 'KC103',
    name: '落日郁金香素皮壳',
    title: renderTemplateTitlePreview(tplHuawei, '落日郁金香素皮壳', 'KC103'),
    templateId: tplHuawei.id,
    targetShopId: 'shop-demo-2',
    sourceDir: 'D:\\手机壳素材\\12月新款\\KC103_落日郁金香素皮壳',
    status: 'ready',
    mainImages: [
      {
        id: 'img-103-m1',
        role: 'main',
        originalPath: flwV1,
        processedPath: flwV1,
        fileName: '01_主图.jpg',
        label: '01_主图',
        width: 800,
        height: 800,
        sizeBytes: 195000,
        processedWidth: 800,
        processedHeight: 800,
        processedSizeBytes: 195000,
        complianceStatus: 'ok',
        complianceNote: '合规 (800x800, 190KB)',
      },
    ],
    detailImages: [],
    variants: kc103Variants,
    skus: buildSkusForDemo('KC103', tplHuawei, models, kc103Variants, 26.8).skus,
    baseGroupPrice: 26.8,
    attributesOverride: {},
    notes: '华为专场款',
    imageCheckSummary: { total: 3, compliant: 3, fixed: 0, errors: 0, warnings: ['缺少详情图（可在本地补充后导入）'] },
    lastTaskId: null,
    lastError: null,
    pddDraftUrl: null,
    createdAt: now,
    updatedAt: now,
  };

  const demoShot = svgCardDataUrl({
    bg: '#ECFDF5',
    accent: '#059669',
    title: '保存草稿成功截图预览',
    subtitle: 'KC102 · 已填入 2 款式 / 16 条 SKU',
    width: 1100,
    height: 700,
  });

  const tasks: QueueTask[] = [
    {
      id: 'task-demo-102',
      productId: kc102.id,
      productTitle: kc102.title,
      styleCode: kc102.styleCode,
      shopId: 'shop-demo-1',
      shopName: '拼多多主力手机壳店（演示）',
      status: 'succeeded',
      headless: false,
      currentStep: '已成功加入草稿箱',
      progress: 100,
      screenshotPath: demoShot,
      errorMessage: null,
      logs: [
        { timestamp: now, level: 'info', message: '任务创建：目标店铺「拼多多主力手机壳店（演示）」' },
        { timestamp: now, level: 'info', message: '已填写商品标题并上传 1 张合规主图' },
        { timestamp: now, level: 'info', message: '已写入 2 个款式与 16 条双规格 SKU 报价/编码' },
        { timestamp: now, level: 'success', message: '成功保存到草稿箱（在线演示模拟）' },
      ],
      startedAt: now,
      finishedAt: now,
      createdAt: now,
    },
  ];

  const selectors: PddSelectorConfig = {
    version: '1.0.0',
    publishUrl: 'http://localhost:3456/mock-pdd/goods_add',
    loginUrl: 'http://localhost:3456/mock-pdd/goods_list',
    goodsListUrl: 'http://localhost:3456/mock-pdd/goods_list',
    updatedAt: now,
    fields: [
      {
        key: 'login_indicator',
        label: '已登录态标志',
        description: '用于判定当前店铺后台是否保持有效登录',
        actionType: 'custom',
        required: true,
        selectors: ['[class*="mall-name"]', 'text=发布新商品'],
      },
      {
        key: 'title_input',
        label: '商品标题输入框',
        description: '填写自动拼接并微调后的手机壳商品标题',
        actionType: 'input',
        required: true,
        selectors: ['input[placeholder*="商品标题"]', 'input[placeholder*="请输入商品标题"]'],
      },
      {
        key: 'save_draft_btn',
        label: '保存草稿按钮',
        description: '完成填写后点击存入拼多多草稿箱',
        actionType: 'click',
        required: true,
        selectors: ['button:has-text("保存草稿")', 'button:has-text("存草稿")'],
      },
    ],
  };

  return {
    shops,
    models,
    templates: [tplApple, tplHuawei],
    products: [kc101, kc102, kc103],
    tasks,
    queueConfig: {
      throttleMinMs: 2500,
      throttleMaxMs: 5500,
      defaultHeadless: false,
    },
    pausedShopIds: [],
    runningShopIds: [],
    selectors,
  };
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as DemoState;
    }
  } catch {
    // 忽略读取异常
  }
  const init = createInitialState();
  saveState(init);
  return init;
}

function saveState(state: DemoState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略配额异常
  }
}

export const demoApi = {
  resetDemo(): void {
    const init = createInitialState();
    saveState(init);
  },

  async listShops(): Promise<Shop[]> {
    return loadState().shops;
  },

  async createShop(payload: {
    name: string;
    browserChannel?: Shop['browserChannel'];
    defaultShippingTemplate?: string;
    notes?: string;
  }): Promise<Shop> {
    const state = loadState();
    const now = new Date().toISOString();
    const shop: Shop = {
      id: `shop-${Math.random().toString(36).slice(2, 8)}`,
      name: payload.name.trim(),
      profileDir: `C:\\pdd-lister\\data\\profiles\\${payload.name.trim()}`,
      browserChannel: payload.browserChannel || 'chromium',
      loginStatus: 'unknown',
      lastCheckedAt: null,
      defaultShippingTemplate: payload.defaultShippingTemplate || '全国包邮模板',
      notes: payload.notes || '',
      createdAt: now,
      updatedAt: now,
    };
    state.shops.push(shop);
    saveState(state);
    return shop;
  },

  async updateShop(id: string, patch: Partial<Shop>): Promise<Shop> {
    const state = loadState();
    const idx = state.shops.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('店铺不存在');
    state.shops[idx] = {
      ...state.shops[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    saveState(state);
    return state.shops[idx];
  },

  async deleteShop(id: string): Promise<{ deleted: boolean }> {
    const state = loadState();
    state.shops = state.shops.filter((s) => s.id !== id);
    state.products = state.products.map((p) =>
      p.targetShopId === id ? { ...p, targetShopId: null } : p,
    );
    saveState(state);
    return { deleted: true };
  },

  async openShopUrl(_id: string, url?: string) {
    return { ok: true, url: url || 'https://mms.pinduoduo.com/goods/goods_list' };
  },

  async pickFolder() {
    throw new Error('在线演示版无法浏览本机硬盘，请本地运行 npm start 体验');
  },

  async openFolder() {
    throw new Error('在线演示版无法打开本地文件夹，请本地运行 npm start 体验');
  },

  async openShopLogin(id: string) {
    const state = loadState();
    const shop = state.shops.find((s) => s.id === id);
    if (!shop) throw new Error('店铺不存在');
    shop.loginStatus = 'logged_in';
    shop.lastCheckedAt = new Date().toISOString();
    saveState(state);
    return {
      shop,
      status: shop.loginStatus,
      detail: '在线演示模式：已模拟打开店铺浏览器并完成扫码登录',
    };
  },

  async checkShopLogin(id: string) {
    const state = loadState();
    const shop = state.shops.find((s) => s.id === id);
    if (!shop) throw new Error('店铺不存在');
    shop.loginStatus = 'logged_in';
    shop.lastCheckedAt = new Date().toISOString();
    saveState(state);
    return {
      shop,
      status: shop.loginStatus,
      detail: '在线演示模式：登录态有效',
    };
  },

  async probeShopDom() {
    return {
      url: 'https://cancan-663.github.io/pdd/demo-publish',
      title: '拼多多发布页（演示抓取）',
      elements: [
        {
          tag: 'input',
          type: 'text',
          placeholder: '请输入商品标题',
          text: '',
          id: 'goods-title',
          className: 'pdd-input',
          suggestedSelector: 'input[placeholder*="请输入商品标题"]',
        },
        {
          tag: 'button',
          type: 'button',
          placeholder: '',
          text: '保存草稿',
          id: 'save-draft-btn',
          className: 'pdd-btn-primary',
          suggestedSelector: 'button:has-text("保存草稿")',
        },
      ],
    };
  },

  async listModels(): Promise<DeviceModel[]> {
    return loadState().models;
  },

  async saveModel(
    model: Omit<DeviceModel, 'id'> & { id?: string },
  ): Promise<DeviceModel> {
    const state = loadState();
    const id = model.id || `m-${Math.random().toString(36).slice(2, 8)}`;
    const next: DeviceModel = { ...model, id, code: model.code.toUpperCase() };
    const idx = state.models.findIndex((m) => m.id === id);
    if (idx >= 0) state.models[idx] = next;
    else state.models.push(next);
    saveState(state);
    return next;
  },

  async deleteModel(id: string): Promise<{ deleted: boolean }> {
    const state = loadState();
    state.models = state.models.filter((m) => m.id !== id);
    saveState(state);
    return { deleted: true };
  },

  async listTemplates(): Promise<CaseTemplate[]> {
    return loadState().templates;
  },

  async saveTemplate(
    tpl: Omit<CaseTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<CaseTemplate> {
    const state = loadState();
    const now = new Date().toISOString();
    const id = tpl.id || `tpl-${Math.random().toString(36).slice(2, 8)}`;
    const existing = state.templates.find((t) => t.id === id);
    const next: CaseTemplate = {
      ...tpl,
      id,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const idx = state.templates.findIndex((t) => t.id === id);
    if (idx >= 0) state.templates[idx] = next;
    else state.templates.unshift(next);
    saveState(state);
    return next;
  },

  async deleteTemplate(id: string): Promise<{ deleted: boolean }> {
    const state = loadState();
    state.templates = state.templates.filter((t) => t.id !== id);
    saveState(state);
    return { deleted: true };
  },

  async getDefaultSamplePath() {
    return { path: 'D:\\手机壳素材\\示例素材包' };
  },

  async createSampleMaterials(rootDir?: string) {
    return { rootDir: rootDir || 'D:\\手机壳素材\\示例素材包' };
  },

  async scanImportDir(
    rootDir: string,
  ): Promise<{ rootDir: string; items: ScanFolderPreviewItem[] }> {
    const state = loadState();
    const existingDirs = new Set(state.products.map((p) => p.sourceDir));
    const items: ScanFolderPreviewItem[] = [
      {
        folderName: 'KC104_薄荷碎花波浪壳',
        folderPath: `${rootDir}\\KC104_薄荷碎花波浪壳`,
        styleCode: 'KC104',
        name: '薄荷碎花波浪壳',
        mainImageCount: 3,
        skuImageCount: 2,
        detailImageCount: 2,
        excelMatched: true,
        excelTitle: '适用苹果16ProMax薄荷绿碎花波浪边防摔手机壳ins风',
        excelBasePrice: 17.8,
        warnings: [],
        alreadyImported: existingDirs.has(`${rootDir}\\KC104_薄荷碎花波浪壳`),
      },
      {
        folderName: 'KC105_透黑磁吸镜头支架壳',
        folderPath: `${rootDir}\\KC105_透黑磁吸镜头支架壳`,
        styleCode: 'KC105',
        name: '透黑磁吸镜头支架壳',
        mainImageCount: 2,
        skuImageCount: 2,
        detailImageCount: 1,
        excelMatched: false,
        warnings: [],
        alreadyImported: existingDirs.has(`${rootDir}\\KC105_透黑磁吸镜头支架壳`),
      },
    ];
    return { rootDir, items };
  },

  async commitImport(payload: {
    folderPaths: string[];
    rootDir?: string;
    templateId: string;
    targetShopId: string | null;
    duplicateMode?: 'skip' | 'overwrite' | 'copy';
    fitMode?: ImageFitMode;
  }): Promise<{ imported: ProductItem[]; skippedCount?: number }> {
    const state = loadState();
    const tpl =
      state.templates.find((t) => t.id === payload.templateId) ||
      state.templates[0];
    const now = new Date().toISOString();
    const imported: ProductItem[] = [];
    let skippedCount = 0;

    for (const fp of payload.folderPaths) {
      const existingIdx = state.products.findIndex((p) => p.sourceDir === fp);
      if (existingIdx >= 0 && payload.duplicateMode === 'skip') {
        skippedCount++;
        continue;
      }
      const folderName = fp.split(/[/\\]/).pop() || 'KC_NEW';
      const [codePart, ...nameParts] = folderName.split('_');
      const styleCode = (codePart || 'KC109').toUpperCase();
      const name = nameParts.join('_') || folderName;

      const thumbA = svgCardDataUrl({
        bg: '#DCFCE7',
        accent: '#16A34A',
        title: name,
        subtitle: `${styleCode} · 主图预览`,
      });
      const thumbB = svgCardDataUrl({
        bg: '#E0E7FF',
        accent: '#4F46E5',
        title: `磁吸${name}`,
        subtitle: `${styleCode} · 自动加价 (+¥5)`,
      });

      const variants: ProductVariant[] = [
        {
          id: `v-${styleCode}-1`,
          name: '标准配色',
          code: 'STD',
          imageId: `img-${styleCode}-v1`,
          imagePath: thumbA,
          priceDelta: 0,
          enabled: true,
        },
        {
          id: `v-${styleCode}-2`,
          name: '磁吸升级款',
          code: 'MAG',
          imageId: `img-${styleCode}-v2`,
          imagePath: thumbB,
          priceDelta: 5,
          enabled: true,
        },
      ];

      const item: ProductItem = {
        id: `prod-${Math.random().toString(36).slice(2, 8)}`,
        styleCode,
        name,
        title: renderTemplateTitlePreview(tpl, name, styleCode),
        templateId: tpl.id,
        targetShopId: payload.targetShopId,
        sourceDir: fp,
        status: 'ready',
        mainImages: [
          {
            id: `img-${styleCode}-m1`,
            role: 'main',
            originalPath: thumbA,
            processedPath: thumbA,
            fileName: '01_主图.jpg',
            label: '01_主图',
            width: 800,
            height: 800,
            sizeBytes: 180000,
            processedWidth: 800,
            processedHeight: 800,
            processedSizeBytes: 180000,
            complianceStatus: 'ok',
            complianceNote: '合规 (800x800, 176KB)',
          },
        ],
        detailImages: [
          {
            id: `img-${styleCode}-d1`,
            role: 'detail',
            originalPath: thumbB,
            processedPath: thumbB,
            fileName: '01_详情.jpg',
            label: '01_详情',
            width: 790,
            height: 850,
            sizeBytes: 220000,
            processedWidth: 790,
            processedHeight: 850,
            processedSizeBytes: 220000,
            complianceStatus: 'ok',
            complianceNote: '合规 (790x850, 215KB)',
          },
        ],
        variants,
        skus: buildSkusForDemo(styleCode, tpl, state.models, variants, null).skus,
        baseGroupPrice: null,
        attributesOverride: {},
        notes: '在线演示批量导入生成',
        imageCheckSummary: { total: 4, compliant: 4, fixed: 0, errors: 0, warnings: [] },
        lastTaskId: null,
        lastError: null,
        pddDraftUrl: null,
        createdAt: now,
        updatedAt: now,
      };
      const existingIdx2 = state.products.findIndex((p) => p.sourceDir === fp);
      if (existingIdx2 >= 0 && payload.duplicateMode === 'overwrite') {
        state.products[existingIdx2] = { ...item, id: state.products[existingIdx2].id };
        imported.push(state.products[existingIdx2]);
      } else {
        state.products.unshift(item);
        imported.push(item);
      }
    }

    saveState(state);
    return { imported, skippedCount };
  },

  async listProducts(): Promise<ProductItem[]> {
    return loadState().products;
  },

  async updateProduct(
    id: string,
    patch: Partial<ProductItem>,
  ): Promise<ProductItem> {
    const state = loadState();
    const idx = state.products.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('商品不存在');
    state.products[idx] = {
      ...state.products[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    saveState(state);
    return state.products[idx];
  },

  async applyTemplate(
    id: string,
    payload: {
      templateId: string;
      preserveCustomTitle?: boolean;
      baseGroupPrice?: number | null;
      resetVariantRules?: boolean;
    },
  ): Promise<ProductItem> {
    const state = loadState();
    const idx = state.products.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('商品不存在');
    const tpl = state.templates.find((t) => t.id === payload.templateId);
    if (!tpl) throw new Error('模板不存在');

    const prev = state.products[idx];
    const basePrice =
      payload.baseGroupPrice !== undefined
        ? payload.baseGroupPrice
        : prev.baseGroupPrice;
    const built = buildSkusForDemo(
      prev.styleCode,
      tpl,
      state.models,
      prev.variants,
      basePrice,
      {
        resetVariantRules:
          payload.resetVariantRules ?? tpl.id !== prev.templateId,
        existingSkus: prev.skus,
      },
    );
    const next: ProductItem = {
      ...prev,
      templateId: tpl.id,
      baseGroupPrice: basePrice,
      title: payload.preserveCustomTitle
        ? prev.title
        : renderTemplateTitlePreview(tpl, prev.name, prev.styleCode),
      variants: built.variants,
      skus: built.skus,
      updatedAt: new Date().toISOString(),
    };
    state.products[idx] = next;
    saveState(state);
    return next;
  },

  async reprocessImages(
    id: string,
    _options?: { fitMode?: ImageFitMode; rescanFolder?: boolean },
  ): Promise<ProductItem> {
    const state = loadState();
    const p = state.products.find((item) => item.id === id);
    if (!p) throw new Error('商品不存在');
    return p;
  },

  async rebuildTitle(
    id: string,
    options?: { previewOnly?: boolean },
  ): Promise<ProductItem> {
    const state = loadState();
    const idx = state.products.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('商品不存在');
    const item = state.products[idx];
    const tpl =
      state.templates.find((t) => t.id === item.templateId) ||
      state.templates[0];
    const title = renderTemplateTitlePreview(tpl, item.name, item.styleCode);
    if (options?.previewOnly) {
      return { ...item, title };
    }
    state.products[idx] = {
      ...item,
      title,
      updatedAt: new Date().toISOString(),
    };
    saveState(state);
    return state.products[idx];
  },

  async cloneProduct(id: string, targetShopId?: string | null): Promise<ProductItem> {
    const state = loadState();
    const existing = state.products.find((p) => p.id === id);
    if (!existing) throw new Error('商品不存在');
    const now = new Date().toISOString();
    const cloned: ProductItem = {
      ...structuredClone(existing),
      id: `prod-${Math.random().toString(36).slice(2, 8)}`,
      styleCode: `${existing.styleCode}-COPY`,
      targetShopId:
        targetShopId !== undefined ? targetShopId : existing.targetShopId,
      status: 'ready',
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    state.products.unshift(cloned);
    saveState(state);
    return cloned;
  },

  async batchUpdateProducts(payload: {
    ids: string[];
    targetShopId?: string | null;
    templateId?: string;
    preserveCustomTitle?: boolean;
    priceDelta?: number;
    priceEnding?: number;
  }): Promise<{ updatedCount: number }> {
    const state = loadState();
    const idSet = new Set(payload.ids);
    const tpl = payload.templateId
      ? state.templates.find((t) => t.id === payload.templateId)
      : undefined;
    let updatedCount = 0;
    const now = new Date().toISOString();
    state.products = state.products.map((p) => {
      if (!idSet.has(p.id)) return p;
      updatedCount++;
      let next = { ...p, updatedAt: now };
      if (payload.targetShopId !== undefined) {
        next.targetShopId = payload.targetShopId;
      }
      if (tpl) {
        const built = buildSkusForDemo(
          next.styleCode,
          tpl,
          state.models,
          next.variants,
          next.baseGroupPrice,
          { resetVariantRules: tpl.id !== next.templateId, existingSkus: next.skus },
        );
        next = {
          ...next,
          templateId: tpl.id,
          title: payload.preserveCustomTitle
            ? next.title
            : renderTemplateTitlePreview(tpl, next.name, next.styleCode),
          variants: built.variants,
          skus: built.skus,
        };
      }
      if (payload.priceDelta !== undefined || payload.priceEnding !== undefined) {
        next.skus = next.skus.map((s) => {
          if (!s.enabled) return s;
          const diff = Math.max(0, s.singlePrice - s.groupPrice);
          let g = s.groupPrice;
          if (payload.priceDelta !== undefined) {
            g = Math.max(0.01, Math.round((g + payload.priceDelta) * 100) / 100);
          }
          if (payload.priceEnding !== undefined) {
            g = Math.round((Math.floor(g) + payload.priceEnding) * 100) / 100 || payload.priceEnding;
          }
          return { ...s, groupPrice: g, singlePrice: Math.round((g + diff) * 100) / 100 };
        });
      }
      return next;
    });
    saveState(state);
    return { updatedCount };
  },

  async deleteProduct(id: string): Promise<{ deleted: boolean }> {
    const state = loadState();
    state.products = state.products.filter((p) => p.id !== id);
    saveState(state);
    return { deleted: true };
  },

  async batchDeleteProducts(ids: string[]): Promise<{ deletedCount: number }> {
    const state = loadState();
    const set = new Set(ids);
    const before = state.products.length;
    state.products = state.products.filter((p) => !set.has(p.id));
    saveState(state);
    return { deletedCount: before - state.products.length };
  },

  async getQueue(): Promise<{ state: QueueEngineState; tasks: QueueTask[] }> {
    const s = loadState();
    return {
      state: {
        runningShopIds: s.runningShopIds,
        pausedShopIds: s.pausedShopIds,
        throttleMinMs: s.queueConfig.throttleMinMs,
        throttleMaxMs: s.queueConfig.throttleMaxMs,
        defaultHeadless: s.queueConfig.defaultHeadless,
      },
      tasks: s.tasks,
    };
  },

  async updateQueueConfig(cfg: {
    throttleMinMs?: number;
    throttleMaxMs?: number;
    defaultHeadless?: boolean;
  }): Promise<QueueEngineState> {
    const s = loadState();
    s.queueConfig = {
      throttleMinMs: cfg.throttleMinMs ?? s.queueConfig.throttleMinMs,
      throttleMaxMs: cfg.throttleMaxMs ?? s.queueConfig.throttleMaxMs,
      defaultHeadless: cfg.defaultHeadless ?? s.queueConfig.defaultHeadless,
    };
    saveState(s);
    return {
      runningShopIds: s.runningShopIds,
      pausedShopIds: s.pausedShopIds,
      ...s.queueConfig,
    };
  },

  async enqueueProducts(payload: {
    productIds: string[];
    shopId: string;
    headless?: boolean;
  }): Promise<{ tasks: QueueTask[] }> {
    const s = loadState();
    const shop = s.shops.find((sh) => sh.id === payload.shopId) || s.shops[0];
    const now = new Date().toISOString();
    const created: QueueTask[] = [];

    for (const pid of payload.productIds) {
      const prod = s.products.find((p) => p.id === pid);
      if (!prod) continue;
      const taskId = `task-${Math.random().toString(36).slice(2, 8)}`;
      const task: QueueTask = {
        id: taskId,
        productId: prod.id,
        productTitle: prod.title,
        styleCode: prod.styleCode,
        shopId: shop.id,
        shopName: shop.name,
        status: 'queued',
        headless: payload.headless ?? s.queueConfig.defaultHeadless,
        currentStep: '已加入队列等待执行（在线模拟）',
        progress: 0,
        screenshotPath: null,
        errorMessage: null,
        logs: [
          {
            timestamp: now,
            level: 'info',
            message: `任务创建：目标店铺「${shop.name}」（演示模拟推送）`,
          },
        ],
        startedAt: null,
        finishedAt: null,
        createdAt: now,
      };
      s.tasks.unshift(task);
      prod.status = 'queued';
      prod.targetShopId = shop.id;
      prod.lastTaskId = taskId;
      prod.updatedAt = now;
      created.push(task);
    }

    if (created.length > 0 && !s.pausedShopIds.includes(shop.id)) {
      if (!s.runningShopIds.includes(shop.id)) {
        s.runningShopIds.push(shop.id);
      }
      saveState(s);
      simulateQueueProgress(created.map((t) => t.id), shop.id);
    } else {
      saveState(s);
    }

    return { tasks: created };
  },

  async pauseShopQueue(shopId: string): Promise<QueueEngineState> {
    const s = loadState();
    if (!s.pausedShopIds.includes(shopId)) s.pausedShopIds.push(shopId);
    saveState(s);
    return (await this.getQueue()).state;
  },

  async resumeShopQueue(shopId: string): Promise<QueueEngineState> {
    const s = loadState();
    s.pausedShopIds = s.pausedShopIds.filter((id) => id !== shopId);
    const pendingIds = s.tasks
      .filter((t) => t.shopId === shopId && (t.status === 'queued' || t.status === 'paused_auth'))
      .map((t) => t.id);
    if (pendingIds.length > 0 && !s.runningShopIds.includes(shopId)) {
      s.runningShopIds.push(shopId);
    }
    saveState(s);
    if (pendingIds.length > 0) simulateQueueProgress(pendingIds, shopId);
    return (await this.getQueue()).state;
  },

  async retryTask(taskId: string): Promise<QueueTask> {
    const s = loadState();
    const old = s.tasks.find((t) => t.id === taskId);
    if (!old) throw new Error('任务不存在');
    const res = await this.enqueueProducts({
      productIds: [old.productId],
      shopId: old.shopId,
      headless: old.headless,
    });
    return res.tasks[0];
  },

  async cancelTask(taskId: string): Promise<QueueTask> {
    const s = loadState();
    const task = s.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('任务不存在');
    task.status = 'cancelled';
    task.currentStep = '任务已手动取消';
    task.finishedAt = new Date().toISOString();
    const prod = s.products.find((p) => p.id === task.productId);
    if (prod && (prod.status === 'queued' || prod.status === 'paused_auth')) {
      prod.status = 'ready';
    }
    saveState(s);
    return task;
  },

  async retryAllFailedTasks(): Promise<{ tasks: QueueTask[] }> {
    const s = loadState();
    const failed = s.tasks.filter((t) => t.status === 'failed');
    const seen = new Set<string>();
    const created: QueueTask[] = [];
    for (const t of failed) {
      if (seen.has(t.productId)) continue;
      seen.add(t.productId);
      const res = await this.enqueueProducts({
        productIds: [t.productId],
        shopId: t.shopId,
        headless: t.headless,
      });
      created.push(...res.tasks);
    }
    return { tasks: created };
  },

  async clearFinishedTasks(): Promise<{ clearedCount: number }> {
    const s = loadState();
    const before = s.tasks.length;
    s.tasks = s.tasks.filter(
      (t) =>
        t.status === 'queued' ||
        t.status === 'running' ||
        t.status === 'paused_auth',
    );
    saveState(s);
    return { clearedCount: before - s.tasks.length };
  },

  async exportConfigBackup() {
    const s = loadState();
    return {
      exportedAt: new Date().toISOString(),
      version: '1.0',
      templates: s.templates,
      models: s.models,
    };
  },

  async importConfigBackup(payload: {
    templates?: CaseTemplate[];
    models?: DeviceModel[];
  }) {
    const s = loadState();
    let modelCount = 0;
    let templateCount = 0;
    for (const m of payload.models || []) {
      const i = s.models.findIndex((x) => x.id === m.id);
      if (i >= 0) s.models[i] = m;
      else s.models.push(m);
      modelCount++;
    }
    for (const t of payload.templates || []) {
      const i = s.templates.findIndex((x) => x.id === t.id);
      if (i >= 0) s.templates[i] = t;
      else s.templates.unshift(t);
      templateCount++;
    }
    saveState(s);
    return { modelCount, templateCount };
  },

  async getSelectors() {
    return loadState().selectors;
  },

  async saveSelectors(cfg: PddSelectorConfig) {
    const s = loadState();
    s.selectors = { ...cfg, updatedAt: new Date().toISOString() };
    saveState(s);
    return s.selectors;
  },

  async resetSelectors() {
    const init = createInitialState();
    const s = loadState();
    s.selectors = init.selectors;
    saveState(s);
    return s.selectors;
  },

  async switchTargetMode(mode: 'pdd' | 'mock') {
    const s = loadState();
    s.selectors = {
      ...s.selectors,
      publishUrl:
        mode === 'mock'
          ? 'http://localhost:3456/mock-pdd/goods_add'
          : 'https://mms.pinduoduo.com/goods/goods_add',
      updatedAt: new Date().toISOString(),
    };
    saveState(s);
    return s.selectors;
  },

  async recognizeCase(payload: { text?: string; folderName?: string }) {
    const s = loadState();
    const matched = s.models.slice(0, 4).map((m) => ({
      rawText: m.name,
      modelId: m.id,
      brand: m.brand,
      series: m.series,
      modelName: m.name,
      code: m.code,
      confidence: 0.9,
      isUnregistered: false,
      source: 'text' as const,
    }));
    return {
      detectedBrand: '苹果',
      primaryModel: matched[0]?.modelName || 'iPhone 16 Pro Max',
      matchedModels: matched,
      unregisteredModels: [],
      material: '液态硅胶',
      craft: ['磁吸'],
      style: ['可爱卡通', 'ins风简约'],
      colors: ['奶油白'],
      features: ['气囊防摔', '全包镜头保护', '磁吸无线充'],
      sellingPoints: ['气囊防摔', '磁吸无线充', '全包镜头保护'],
      suggestedName: payload.folderName || '奶油小熊磁吸气囊壳',
      suggestedAttributes: {
        适用手机品牌: 'Apple/苹果',
        材质: '液态硅胶',
        保护套质地: '硅胶/TPU',
        流行元素: '磁吸/气囊防摔',
        风格: '可爱/ins风',
      },
      cameraCutoutNote: '在线演示模式仿真识别结果',
      ocrText: payload.text || '',
      confidence: 0.91,
      needsReview: false,
      reviewReason: null,
      providerName: '在线演示仿真引擎',
      usedFallback: true,
      rawSummary: '演示模式已模拟完成手机壳型号与卖点识别',
      createdAt: new Date().toISOString(),
    };
  },

  async generateTitles(payload: { productName?: string }) {
    const name = payload.productName || '奶油小熊气囊壳';
    return {
      candidates: [
        {
          id: 'demo-tc-1',
          title: `适用苹果16/15ProMax${name}液态硅胶全包防摔手机壳`,
          style: 'search_boost' as const,
          styleLabel: '高搜词全面型',
          units: 54,
          isCompliant: true,
          complianceFixes: [],
          warnings: [],
          reason: '演示候选：覆盖核心热搜型号词与材质防摔卖点',
        },
        {
          id: 'demo-tc-2',
          title: `适用苹果16ProMax磁吸防摔${name}镜头全包新款保护套`,
          style: 'pain_point' as const,
          styleLabel: '功能卖点转化型',
          units: 54,
          isCompliant: true,
          complianceFixes: [],
          warnings: [],
          reason: '演示候选：前置磁吸与防摔痛点卖点',
        },
        {
          id: 'demo-tc-3',
          title: `适用苹果16/15高级感ins风${name}男女网红硅胶手机壳`,
          style: 'aesthetic' as const,
          styleLabel: '颜值种草风格型',
          units: 52,
          isCompliant: true,
          complianceFixes: [],
          warnings: [],
          reason: '演示候选：突出风格颜值与人群种草词',
        },
      ],
      providerName: '在线演示仿真引擎',
      usedFallback: true,
    };
  },

  async quickCreateProduct(payload: {
    images?: Array<{ fileName: string; base64DataUrl?: string; localPath?: string }>;
    title?: string;
    productName?: string;
    templateId?: string | null;
    targetShopId?: string | null;
    baseGroupPrice?: number | null;
    costPrice?: number | null;
    modelSelectionMode?: ProductItem['modelSelectionMode'];
    selectedModelIds?: string[];
  }) {
    const s = loadState();
    const base = s.products[0];
    const tpl =
      (payload.templateId
        ? s.templates.find((t) => t.id === payload.templateId)
        : null) || s.templates[0];
    const now = new Date().toISOString();
    const mainImages = (payload.images || []).map((img, idx) => ({
      id: `img-qk-${Date.now()}-${idx}`,
      role: 'main' as const,
      originalPath: img.base64DataUrl || img.localPath || '',
      processedPath: img.base64DataUrl || img.localPath || '',
      fileName: img.fileName,
      label: img.fileName,
      width: 800,
      height: 800,
      sizeBytes: 120000,
      processedWidth: 800,
      processedHeight: 800,
      processedSizeBytes: 120000,
      complianceStatus: 'ok' as const,
      complianceNote: '合规',
    }));

    const effectiveModels =
      payload.modelSelectionMode === 'manual'
        ? s.models.filter((m) => (payload.selectedModelIds || []).includes(m.id))
        : payload.modelSelectionMode === 'template'
          ? s.models.filter((m) =>
              tpl.modelSelections.some((ms) => ms.modelId === m.id),
            )
          : payload.selectedModelIds && payload.selectedModelIds.length > 0
            ? s.models.filter((m) => payload.selectedModelIds!.includes(m.id))
            : s.models.filter((m) =>
                tpl.modelSelections.some((ms) => ms.modelId === m.id),
              );

    const styleCode = `QK${Math.floor(100 + Math.random() * 900)}`;
    const variants: ProductVariant[] = [
      {
        id: `v-${styleCode}-1`,
        name: '默认主图款',
        code: 'STD',
        imageId: mainImages[0]?.id || null,
        imagePath: mainImages[0]?.processedPath || null,
        priceDelta: 0,
        enabled: true,
      },
    ];
    const effectiveTpl: CaseTemplate = {
      ...tpl,
      modelSelections: effectiveModels.map((m) => ({ modelId: m.id })),
    };
    const built = buildSkusForDemo(
      styleCode,
      effectiveTpl,
      s.models,
      variants,
      payload.baseGroupPrice ?? null,
    );

    const created: ProductItem = {
      ...base,
      id: `prod-${Math.random().toString(36).slice(2, 8)}`,
      styleCode,
      name: payload.productName || '新款防摔手机壳',
      title: payload.title || base.title,
      templateId: tpl.id,
      targetShopId: payload.targetShopId ?? s.shops[0]?.id ?? null,
      status: 'draft_pending',
      mainImages,
      detailImages: [],
      variants: built.variants,
      skus: built.skus,
      baseGroupPrice: payload.baseGroupPrice ?? null,
      costPrice: payload.costPrice ?? null,
      modelSelectionMode: payload.modelSelectionMode || 'auto',
      imageCheckSummary: {
        total: mainImages.length,
        compliant: mainImages.length,
        fixed: 0,
        errors: 0,
        warnings: [],
      },
      lastTaskId: null,
      lastError: null,
      pddDraftUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    created.status = resolveReadyOrPendingStatus(created);
    s.products.unshift(created);
    saveState(s);
    return created;
  },

  async registerUnregisteredModel(payload: { model: { brand: string; series: string; modelName: string; code: string } }) {
    const s = loadState();
    const created: DeviceModel = {
      id: `m-${Math.random().toString(36).slice(2, 8)}`,
      brand: payload.model.brand || '通用',
      series: payload.model.series || '新机型系列',
      name: payload.model.modelName,
      code: payload.model.code || 'NEW',
      aliases: [],
      priceDelta: 0,
      sortOrder: 900,
      enabled: true,
    };
    s.models.push(created);
    saveState(s);
    return { model: created };
  },

  async getTitleRules() {
    return {
      hotKeywords: ['防摔', '全包镜头', '高级感', '磁吸无线充'],
      bannedWords: ['全网最低', '第一', '绝对', '100%', '官方正品'],
      brandPrefixRequired: true,
      maxUnits: 60,
      customPrompt: '演示模式标题规则',
    };
  },
  async saveTitleRules(rules: {
    hotKeywords: string[];
    bannedWords: string[];
    brandPrefixRequired: boolean;
    maxUnits: number;
    customPrompt: string;
  }) {
    return rules;
  },

  async listAiProfiles() {
    return [];
  },
  async saveAiProfile() {
    throw new Error('在线演示版不支持持久化外接 API Key，请在本地桌面版运行');
  },
  async deleteAiProfile() {
    return { deleted: true };
  },
  async testAiProfile() {
    throw new Error('在线演示版无法发起真实外接 API 探测');
  },

  async listHttpConnectors() {
    return [];
  },
  async saveHttpConnector() {
    throw new Error('在线演示版不支持保存自定义 HTTP 连接器，请在本地桌面版运行');
  },
  async deleteHttpConnector() {
    return { deleted: true };
  },
  async testHttpConnector() {
    throw new Error('在线演示版无法触发真实 Webhook');
  },

  async listErpConnectors() {
    return [];
  },
  async saveErpConnector() {
    throw new Error('在线演示版不支持保存 ERP 连接器');
  },
  async testErpConnector() {
    throw new Error('在线演示版无法测试 ERP 连接器');
  },

  async getLocalRestApiConfig() {
    return {
      enabled: true,
      bindHost: '127.0.0.1' as const,
      requireToken: true,
      hasToken: true,
      tokenMasked: 'pdd_****demo',
      allowedOrigins: [],
    };
  },
  async getLocalRestApiToken() {
    return { token: 'demo-local-token-only' };
  },
  async saveLocalRestApiConfig() {
    return {
      config: {
        enabled: true,
        bindHost: '127.0.0.1' as const,
        requireToken: true,
        hasToken: true,
        tokenMasked: 'pdd_****demo',
        allowedOrigins: [],
      },
    };
  },
  async listApiCallLogs() {
    return [];
  },
  async clearApiCallLogs() {
    return { clearedCount: 0 };
  },

  async probeWorkbench() {
    return {
      platform: 'win32',
      checkedAt: new Date().toISOString(),
      executablePath: null,
      windows: [],
      cdpEndpoints: [],
      uiaAvailable: false,
      recommendedChannel: 'browser' as const,
      diagnostics: ['在线演示模式：本地运行 Electron 桌面外挂后可探测真实拼多多商家工作台窗口'],
    };
  },
  async listWorkbenchWindows() {
    return { windows: [] };
  },
  async launchWorkbenchCdp() {
    return { launched: false, message: '请在本地 Windows 桌面版中使用' };
  },
  async captureWorkbenchPage() {
    throw new Error('在线演示版无法读取本机拼多多商家工作台窗口');
  },

  async listAttributeTemplates(): Promise<AttributeTemplate[]> {
    const now = new Date().toISOString();
    return DEFAULT_ATTRIBUTE_TEMPLATES.map((a) => ({
      ...a,
      createdAt: now,
      updatedAt: now,
    }));
  },
  async saveAttributeTemplate(
    tpl: Omit<AttributeTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): Promise<AttributeTemplate> {
    const now = new Date().toISOString();
    return {
      ...tpl,
      id: tpl.id || `attr-tpl-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
  },
  async deleteAttributeTemplate() {
    return { deleted: true };
  },

  async listColorTemplates(): Promise<ColorTemplate[]> {
    const now = new Date().toISOString();
    return DEFAULT_COLOR_TEMPLATES.map((c) => ({
      ...c,
      createdAt: now,
      updatedAt: now,
    }));
  },
  async saveColorTemplate(
    tpl: Omit<ColorTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): Promise<ColorTemplate> {
    const now = new Date().toISOString();
    return {
      ...tpl,
      id: tpl.id || `color-tpl-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
  },
  async deleteColorTemplate() {
    return { deleted: true };
  },

  async listPriceTemplates(): Promise<PriceTemplate[]> {
    const now = new Date().toISOString();
    return DEFAULT_PRICE_TEMPLATES.map((p) => ({
      ...p,
      createdAt: now,
      updatedAt: now,
    }));
  },
  async savePriceTemplate(
    tpl: Omit<PriceTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): Promise<PriceTemplate> {
    const now = new Date().toISOString();
    return {
      ...tpl,
      id: tpl.id || `price-tpl-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
  },
  async deletePriceTemplate() {
    return { deleted: true };
  },

  async listKnowledgeSources(): Promise<KnowledgeSource[]> {
    return [];
  },
  async createSampleKnowledge() {
    return { rootDir: 'demo://knowledge-sample' };
  },
  async importKnowledgeFolder() {
    throw new Error('在线演示版无法扫描本机文件夹，请在本地运行使用');
  },
  async resyncKnowledgeSource() {
    throw new Error('在线演示版无法同步本机文件夹');
  },
  async deleteKnowledgeSource() {
    return { deleted: true };
  },
  async listKnowledgeItems(): Promise<KnowledgeItem[]> {
    return [];
  },
  async saveKnowledgeItem(
    item: Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): Promise<KnowledgeItem> {
    const now = new Date().toISOString();
    return {
      ...item,
      id: item.id || `kb-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
  },
  async updateKnowledgeItem(id: string, patch: Partial<KnowledgeItem>) {
    const now = new Date().toISOString();
    return {
      id,
      sourceId: null,
      sourceFile: '',
      sourceKind: 'manual' as const,
      styleCode: '',
      name: '示例知识条目',
      brand: '苹果',
      models: [],
      colors: [],
      material: '',
      craft: [],
      styles: [],
      sellingPoints: [],
      attributes: {},
      costPrice: null,
      suggestedPrice: null,
      imagePaths: [],
      rawText: '',
      tags: [],
      enabled: true,
      createdAt: now,
      updatedAt: now,
      ...patch,
    };
  },
  async deleteKnowledgeItem() {
    return { deleted: true };
  },
  async searchKnowledge() {
    return { items: [], refs: [] };
  },
  async convertKnowledgeToProducts() {
    return { products: [] };
  },
  async batchRestoreProducts(items: ProductItem[]) {
    const state = loadState();
    let restoredCount = 0;
    for (const item of items) {
      if (!item?.id) continue;
      const idx = state.products.findIndex((p) => p.id === item.id);
      if (idx >= 0) state.products[idx] = item;
      else state.products.unshift(item);
      restoredCount++;
    }
    saveState(state);
    return { restoredCount };
  },
  async approveReviewProduct(id: string) {
    const state = loadState();
    const product = state.products.find((p) => p.id === id) || null;
    const task =
      state.tasks.find((t) => t.productId === id && t.status === 'paused_review') ||
      null;
    if (task) {
      task.status = 'queued';
      task.currentStep = '人工复核已确认，等待队列执行';
      task.errorMessage = null;
    }
    if (product) {
      product.status = task ? 'queued' : 'ready';
      product.lastError = null;
    }
    saveState(state);
    if (task) simulateQueueProgress([task.id], task.shopId);
    return { task, product };
  },
  async approveReviewTask(taskId: string) {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('任务不存在');
    task.status = 'queued';
    task.currentStep = '人工复核已确认，等待队列执行';
    task.errorMessage = null;
    const prod = state.products.find((p) => p.id === task.productId);
    if (prod) {
      prod.status = 'queued';
      prod.lastError = null;
    }
    saveState(state);
    simulateQueueProgress([task.id], task.shopId);
    return task;
  },
  async confirmVerifiedProduct(id: string) {
    const state = loadState();
    const prod = state.products.find((p) => p.id === id);
    if (!prod) throw new Error('商品不存在');
    prod.status = 'draft_saved';
    prod.lastError = null;
    const task = prod.lastTaskId
      ? state.tasks.find((t) => t.id === prod.lastTaskId)
      : null;
    if (task && task.status === 'pending_verify') {
      task.status = 'succeeded';
      task.verified = true;
      task.errorMessage = null;
      task.currentStep = '人工核实已存入草稿箱';
    }
    saveState(state);
    return prod;
  },
  async enqueueMultiShop(payload: {
    groups: Array<{ shopId: string; productIds: string[] }>;
    headless?: boolean;
  }) {
    const allTasks: QueueTask[] = [];
    for (const g of payload.groups) {
      const res = await demoApi.enqueueProducts({
        productIds: g.productIds,
        shopId: g.shopId,
        headless: payload.headless,
      });
      allTasks.push(...res.tasks);
    }
    return { tasks: allTasks };
  },
  async extractTemplateFromKnowledge() {
    throw new Error('在线演示版请先在本地导入知识库');
  },
};

function simulateQueueProgress(taskIds: string[], shopId: string): void {
  const steps = [
    { delay: 600, progress: 25, step: '打开发布页并填写标题' },
    { delay: 1300, progress: 55, step: '上传合规主图与款式图' },
    { delay: 2000, progress: 85, step: '写入双规格 SKU 报价矩阵' },
    { delay: 2700, progress: 100, step: '已成功加入草稿箱' },
  ];

  taskIds.forEach((taskId, order) => {
    const baseOffset = order * 2900;
    steps.forEach((st) => {
      window.setTimeout(() => {
        const state = loadState();
        if (state.pausedShopIds.includes(shopId)) return;
        const task = state.tasks.find((t) => t.id === taskId);
        if (!task || task.status === 'cancelled') return;
        const prod = state.products.find((p) => p.id === task.productId);
        const now = new Date().toISOString();

        if (st.progress < 100) {
          task.status = 'running';
          task.startedAt = task.startedAt || now;
          task.currentStep = st.step;
          task.progress = st.progress;
          task.logs.push({ timestamp: now, level: 'info', message: st.step });
          if (prod) prod.status = 'running';
        } else {
          task.status = 'succeeded';
          task.progress = 100;
          task.currentStep = st.step;
          task.finishedAt = now;
          task.screenshotPath = svgCardDataUrl({
            bg: '#ECFDF5',
            accent: '#059669',
            title: `${task.styleCode} 保存草稿成功`,
            subtitle: `已在演练中写入 ${prod?.skus.length || 0} 条 SKU`,
            width: 1100,
            height: 700,
          });
          task.logs.push({
            timestamp: now,
            level: 'success',
            message: '模拟保存草稿完成（真实浏览器自动化请本地运行）',
          });
          if (prod) {
            prod.status = 'draft_saved';
            prod.updatedAt = now;
          }
          const stillActive = state.tasks.some(
            (t) =>
              t.shopId === shopId &&
              (t.status === 'queued' || t.status === 'running'),
          );
          if (!stillActive) {
            state.runningShopIds = state.runningShopIds.filter(
              (id) => id !== shopId,
            );
          }
        }
        saveState(state);
      }, baseOffset + st.delay);
    });
  });
}
