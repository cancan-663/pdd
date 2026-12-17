import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import { DB_PATH, PROFILES_DIR, ensureRuntimeDirs } from '../paths.js';
import type {
  CaseTemplate,
  DeviceModel,
  ProductItem,
  QueueEngineState,
  QueueTask,
  Shop,
} from '../../shared/types.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureRuntimeDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDefaultsIfEmpty(db);
  dbInstance = db;
  return db;
}

/**
 * 供测试注入内存数据库（:memory:）或独立数据库路径。
 */
export function createIsolatedDb(dbPath = ':memory:'): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDefaultsIfEmpty(db);
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      profile_dir TEXT NOT NULL,
      browser_channel TEXT NOT NULL DEFAULT 'chromium',
      login_status TEXT NOT NULL DEFAULT 'unknown',
      last_checked_at TEXT,
      default_shipping_template TEXT NOT NULL DEFAULT '全国包邮',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_models (
      id TEXT PRIMARY KEY,
      brand TEXT NOT NULL,
      series TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      price_delta REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS case_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category_path_json TEXT NOT NULL,
      attributes_json TEXT NOT NULL,
      title_template TEXT NOT NULL,
      brand_label TEXT NOT NULL DEFAULT '',
      core_models_label TEXT NOT NULL DEFAULT '',
      material_label TEXT NOT NULL DEFAULT '',
      style_label TEXT NOT NULL DEFAULT '',
      sku_code_pattern TEXT NOT NULL,
      base_group_price REAL NOT NULL,
      single_price_markup REAL NOT NULL DEFAULT 5,
      default_stock INTEGER NOT NULL DEFAULT 999,
      shipping_template TEXT NOT NULL DEFAULT '全国包邮',
      delivery_promise TEXT NOT NULL DEFAULT '48小时内发货',
      service_promises_json TEXT NOT NULL,
      model_selections_json TEXT NOT NULL,
      variant_price_rules_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      style_code TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      template_id TEXT,
      target_shop_id TEXT,
      source_dir TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft_pending',
      main_images_json TEXT NOT NULL DEFAULT '[]',
      detail_images_json TEXT NOT NULL DEFAULT '[]',
      variants_json TEXT NOT NULL DEFAULT '[]',
      skus_json TEXT NOT NULL DEFAULT '[]',
      base_group_price REAL,
      attributes_override_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      image_check_summary_json TEXT NOT NULL DEFAULT '{}',
      last_task_id TEXT,
      last_error TEXT,
      pdd_draft_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS queue_tasks (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_title TEXT NOT NULL,
      style_code TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      headless INTEGER NOT NULL DEFAULT 0,
      current_step TEXT NOT NULL DEFAULT '等待队列调度',
      progress INTEGER NOT NULL DEFAULT 0,
      screenshot_path TEXT,
      error_message TEXT,
      logs_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);
}

function seedDefaultsIfEmpty(db: DatabaseSync): void {
  const modelCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM device_models').get() as {
      cnt: number;
    }
  ).cnt;

  const now = new Date().toISOString();

  if (modelCount === 0) {
    const defaultModels: Omit<DeviceModel, 'enabled'>[] = [
      { id: 'm-ip16pm', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16 Pro Max', code: 'IP16PM', priceDelta: 2, sortOrder: 10 },
      { id: 'm-ip16p', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16 Pro', code: 'IP16P', priceDelta: 1, sortOrder: 20 },
      { id: 'm-ip16plus', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16 Plus', code: 'IP16PL', priceDelta: 1, sortOrder: 30 },
      { id: 'm-ip16', brand: '苹果', series: 'iPhone 16 系列', name: 'iPhone 16', code: 'IP16', priceDelta: 0, sortOrder: 40 },
      { id: 'm-ip15pm', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15 Pro Max', code: 'IP15PM', priceDelta: 1, sortOrder: 50 },
      { id: 'm-ip15p', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15 Pro', code: 'IP15P', priceDelta: 0, sortOrder: 60 },
      { id: 'm-ip15plus', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15 Plus', code: 'IP15PL', priceDelta: 0, sortOrder: 70 },
      { id: 'm-ip15', brand: '苹果', series: 'iPhone 15 系列', name: 'iPhone 15', code: 'IP15', priceDelta: 0, sortOrder: 80 },
      { id: 'm-ip14pm', brand: '苹果', series: 'iPhone 14 系列', name: 'iPhone 14 Pro Max', code: 'IP14PM', priceDelta: 0, sortOrder: 90 },
      { id: 'm-ip14p', brand: '苹果', series: 'iPhone 14 系列', name: 'iPhone 14 Pro', code: 'IP14P', priceDelta: 0, sortOrder: 100 },
      { id: 'm-ip14', brand: '苹果', series: 'iPhone 14 系列', name: 'iPhone 14', code: 'IP14', priceDelta: 0, sortOrder: 110 },
      { id: 'm-ip13pm', brand: '苹果', series: 'iPhone 13 系列', name: 'iPhone 13 Pro Max', code: 'IP13PM', priceDelta: 0, sortOrder: 120 },
      { id: 'm-ip13p', brand: '苹果', series: 'iPhone 13 系列', name: 'iPhone 13 Pro', code: 'IP13P', priceDelta: 0, sortOrder: 130 },
      { id: 'm-ip13', brand: '苹果', series: 'iPhone 13 系列', name: 'iPhone 13', code: 'IP13', priceDelta: 0, sortOrder: 140 },
      { id: 'm-hw-m70p', brand: '华为', series: 'Mate 70 系列', name: 'Mate 70 Pro', code: 'HWM70P', priceDelta: 2, sortOrder: 210 },
      { id: 'm-hw-m70', brand: '华为', series: 'Mate 70 系列', name: 'Mate 70', code: 'HWM70', priceDelta: 0, sortOrder: 220 },
      { id: 'm-hw-m60p', brand: '华为', series: 'Mate 60 系列', name: 'Mate 60 Pro', code: 'HWM60P', priceDelta: 0, sortOrder: 230 },
      { id: 'm-hw-m60', brand: '华为', series: 'Mate 60 系列', name: 'Mate 60', code: 'HWM60', priceDelta: 0, sortOrder: 240 },
      { id: 'm-hw-p70p', brand: '华为', series: 'Pura 70 系列', name: 'Pura 70 Pro', code: 'HWP70P', priceDelta: 1, sortOrder: 250 },
      { id: 'm-hw-p70', brand: '华为', series: 'Pura 70 系列', name: 'Pura 70', code: 'HWP70', priceDelta: 0, sortOrder: 260 },
      { id: 'm-xm15p', brand: '小米', series: '小米 15 系列', name: '小米15 Pro', code: 'XM15P', priceDelta: 1, sortOrder: 310 },
      { id: 'm-xm15', brand: '小米', series: '小米 15 系列', name: '小米15', code: 'XM15', priceDelta: 0, sortOrder: 320 },
      { id: 'm-xm14', brand: '小米', series: '小米 14 系列', name: '小米14', code: 'XM14', priceDelta: 0, sortOrder: 330 },
    ];

    const insertModel = db.prepare(`
      INSERT INTO device_models (id, brand, series, name, code, price_delta, sort_order, enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    for (const m of defaultModels) {
      insertModel.run(m.id, m.brand, m.series, m.name, m.code, m.priceDelta, m.sortOrder);
    }
  }

  const tplCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM case_templates').get() as {
      cnt: number;
    }
  ).cnt;

  if (tplCount === 0) {
    const insertTpl = db.prepare(`
      INSERT INTO case_templates (
        id, name, category_path_json, attributes_json, title_template,
        brand_label, core_models_label, material_label, style_label,
        sku_code_pattern, base_group_price, single_price_markup, default_stock,
        shipping_template, delivery_promise, service_promises_json,
        model_selections_json, variant_price_rules_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const appleModels = [
      'm-ip16pm', 'm-ip16p', 'm-ip16plus', 'm-ip16',
      'm-ip15pm', 'm-ip15p', 'm-ip15plus', 'm-ip15',
      'm-ip14pm', 'm-ip14p', 'm-ip14',
      'm-ip13pm', 'm-ip13p', 'm-ip13',
    ].map((modelId) => ({ modelId }));

    insertTpl.run(
      'tpl-apple-silicone',
      '苹果全系列卡通/透明防摔壳标准模板',
      JSON.stringify(['3C数码配件', '手机配件', '手机保护套/壳']),
      JSON.stringify({
        适用手机品牌: 'Apple/苹果',
        材质: 'TPU软壳',
        保护套质地: '硅胶/TPU',
        流行元素: '彩绘/防摔/气囊',
        风格: '可爱/创意/ins风',
      }),
      '适用{brand}{coreModels}{material}{name}防摔手机壳',
      '苹果',
      '16/15/14ProMax',
      '液态硅胶',
      '高级感',
      '{styleCode}-{variantCode}-{modelCode}',
      16.8,
      6,
      999,
      '全国包邮模板',
      '48小时内发货',
      JSON.stringify(['7天无理由退换', '假一赔十', '坏单包赔']),
      JSON.stringify(appleModels),
      JSON.stringify([
        { keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' },
        { keyword: '支架', priceDelta: 4, codeSuffix: 'STD' },
        { keyword: '挂绳', priceDelta: 3, codeSuffix: 'STR' },
      ]),
      now,
      now,
    );

    const huaweiModels = [
      'm-hw-m70p', 'm-hw-m70', 'm-hw-m60p', 'm-hw-m60', 'm-hw-p70p', 'm-hw-p70',
    ].map((modelId) => ({ modelId }));

    insertTpl.run(
      'tpl-huawei-business',
      '华为Mate/Pura系列商务素皮防摔壳模板',
      JSON.stringify(['3C数码配件', '手机配件', '手机保护套/壳']),
      JSON.stringify({
        适用手机品牌: 'HUAWEI/华为',
        材质: '仿皮/PC硬壳',
        保护套质地: '素皮',
        流行元素: '散热/磁吸/镜头全包',
        风格: '商务/简约',
      }),
      '适用{brand}{coreModels}{material}{name}防摔手机壳',
      '华为',
      'Mate70/60/Pura70',
      '素皮',
      '商务轻奢',
      '{styleCode}-{variantCode}-{modelCode}',
      24.9,
      8,
      800,
      '全国包邮模板',
      '48小时内发货',
      JSON.stringify(['7天无理由退换', '假一赔十']),
      JSON.stringify(huaweiModels),
      JSON.stringify([
        { keyword: '磁吸', priceDelta: 6, codeSuffix: 'MAG' },
        { keyword: '旋转支架', priceDelta: 8, codeSuffix: 'RSTD' },
      ]),
      now,
      now,
    );
  }

  const shopCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM shops').get() as { cnt: number }
  ).cnt;

  if (shopCount === 0) {
    const shopId = 'shop-default-1';
    db.prepare(`
      INSERT INTO shops (
        id, name, profile_dir, browser_channel, login_status,
        last_checked_at, default_shipping_template, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      shopId,
      '拼多多主力手机壳店（示例）',
      path.join(PROFILES_DIR, shopId),
      'chromium',
      'unknown',
      null,
      '全国包邮模板',
      '请点击“登录/检查登录态”唤起独立浏览器扫码登录商家后台',
      now,
      now,
    );
  }

  const queueSetting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('queue_config') as { value_json: string } | undefined;
  if (!queueSetting) {
    db.prepare('INSERT INTO app_settings (key, value_json) VALUES (?, ?)').run(
      'queue_config',
      JSON.stringify({
        throttleMinMs: 2500,
        throttleMaxMs: 5500,
        defaultHeadless: false,
      }),
    );
  }
}

export class Repository {
  constructor(private readonly db: DatabaseSync) {}

  // ==================== Shops ====================
  listShops(): Shop[] {
    const rows = this.db
      .prepare('SELECT * FROM shops ORDER BY created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map(this.mapShop);
  }

  getShop(id: string): Shop | null {
    const row = this.db
      .prepare('SELECT * FROM shops WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapShop(row) : null;
  }

  createShop(input: {
    name: string;
    browserChannel?: Shop['browserChannel'];
    defaultShippingTemplate?: string;
    notes?: string;
  }): Shop {
    const id = `shop-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const profileDir = path.join(PROFILES_DIR, id);
    this.db
      .prepare(`
        INSERT INTO shops (
          id, name, profile_dir, browser_channel, login_status,
          last_checked_at, default_shipping_template, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'unknown', NULL, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.name.trim(),
        profileDir,
        input.browserChannel || 'chromium',
        input.defaultShippingTemplate || '全国包邮模板',
        input.notes || '',
        now,
        now,
      );
    return this.getShop(id)!;
  }

  updateShop(id: string, patch: Partial<Shop>): Shop | null {
    const existing = this.getShop(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE shops SET
          name = ?,
          browser_channel = ?,
          login_status = ?,
          last_checked_at = ?,
          default_shipping_template = ?,
          notes = ?,
          updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.name ?? existing.name,
        patch.browserChannel ?? existing.browserChannel,
        patch.loginStatus ?? existing.loginStatus,
        patch.lastCheckedAt !== undefined
          ? patch.lastCheckedAt
          : existing.lastCheckedAt,
        patch.defaultShippingTemplate ?? existing.defaultShippingTemplate,
        patch.notes ?? existing.notes,
        now,
        id,
      );
    return this.getShop(id);
  }

  deleteShop(id: string): boolean {
    this.db
      .prepare('UPDATE products SET target_shop_id = NULL WHERE target_shop_id = ?')
      .run(id);
    const res = this.db.prepare('DELETE FROM shops WHERE id = ?').run(id);
    return res.changes > 0;
  }

  private mapShop(r: Record<string, unknown>): Shop {
    return {
      id: String(r.id),
      name: String(r.name),
      profileDir: String(r.profile_dir),
      browserChannel: (r.browser_channel as Shop['browserChannel']) || 'msedge',
      loginStatus: (r.login_status as Shop['loginStatus']) || 'unknown',
      lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
      defaultShippingTemplate: String(r.default_shipping_template || ''),
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Device Models ====================
  listDeviceModels(): DeviceModel[] {
    const rows = this.db
      .prepare('SELECT * FROM device_models ORDER BY sort_order ASC, brand ASC, name ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      brand: String(r.brand),
      series: String(r.series),
      name: String(r.name),
      code: String(r.code),
      priceDelta: Number(r.price_delta),
      sortOrder: Number(r.sort_order),
      enabled: Boolean(r.enabled),
    }));
  }

  upsertDeviceModel(model: Omit<DeviceModel, 'id'> & { id?: string }): DeviceModel {
    const id = model.id || `m-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(`
        INSERT INTO device_models (id, brand, series, name, code, price_delta, sort_order, enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          brand = excluded.brand,
          series = excluded.series,
          name = excluded.name,
          code = excluded.code,
          price_delta = excluded.price_delta,
          sort_order = excluded.sort_order,
          enabled = excluded.enabled
      `)
      .run(
        id,
        model.brand.trim(),
        model.series.trim(),
        model.name.trim(),
        model.code.trim().toUpperCase(),
        Number(model.priceDelta) || 0,
        Number(model.sortOrder) || 100,
        model.enabled ? 1 : 0,
      );
    return this.listDeviceModels().find((m) => m.id === id)!;
  }

  deleteDeviceModel(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM device_models WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  // ==================== Case Templates ====================
  listTemplates(): CaseTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM case_templates ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(this.mapTemplate);
  }

  getTemplate(id: string): CaseTemplate | null {
    const row = this.db
      .prepare('SELECT * FROM case_templates WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapTemplate(row) : null;
  }

  saveTemplate(
    tpl: Omit<CaseTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): CaseTemplate {
    const now = new Date().toISOString();
    const existing = tpl.id ? this.getTemplate(tpl.id) : null;
    const id = existing?.id || tpl.id || `tpl-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;

    this.db
      .prepare(`
        INSERT INTO case_templates (
          id, name, category_path_json, attributes_json, title_template,
          brand_label, core_models_label, material_label, style_label,
          sku_code_pattern, base_group_price, single_price_markup, default_stock,
          shipping_template, delivery_promise, service_promises_json,
          model_selections_json, variant_price_rules_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          category_path_json = excluded.category_path_json,
          attributes_json = excluded.attributes_json,
          title_template = excluded.title_template,
          brand_label = excluded.brand_label,
          core_models_label = excluded.core_models_label,
          material_label = excluded.material_label,
          style_label = excluded.style_label,
          sku_code_pattern = excluded.sku_code_pattern,
          base_group_price = excluded.base_group_price,
          single_price_markup = excluded.single_price_markup,
          default_stock = excluded.default_stock,
          shipping_template = excluded.shipping_template,
          delivery_promise = excluded.delivery_promise,
          service_promises_json = excluded.service_promises_json,
          model_selections_json = excluded.model_selections_json,
          variant_price_rules_json = excluded.variant_price_rules_json,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        tpl.name.trim(),
        JSON.stringify(tpl.categoryPath),
        JSON.stringify(tpl.attributes),
        tpl.titleTemplate,
        tpl.brandLabel,
        tpl.coreModelsLabel,
        tpl.materialLabel,
        tpl.styleLabel,
        tpl.skuCodePattern,
        Number.isFinite(Number(tpl.baseGroupPrice)) && Number(tpl.baseGroupPrice) > 0
          ? Number(tpl.baseGroupPrice)
          : 9.9,
        Number.isFinite(Number(tpl.singlePriceMarkup))
          ? Math.max(0, Number(tpl.singlePriceMarkup))
          : 5,
        Number.isFinite(Number(tpl.defaultStock))
          ? Math.max(0, Math.floor(Number(tpl.defaultStock)))
          : 999,
        tpl.shippingTemplate,
        tpl.deliveryPromise,
        JSON.stringify(tpl.servicePromises),
        JSON.stringify(tpl.modelSelections),
        JSON.stringify(tpl.variantPriceRules),
        createdAt,
        now,
      );

    return this.getTemplate(id)!;
  }

  deleteTemplate(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM case_templates WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapTemplate(r: Record<string, unknown>): CaseTemplate {
    return {
      id: String(r.id),
      name: String(r.name),
      categoryPath: JSON.parse(String(r.category_path_json)),
      attributes: JSON.parse(String(r.attributes_json)),
      titleTemplate: String(r.title_template),
      brandLabel: String(r.brand_label || ''),
      coreModelsLabel: String(r.core_models_label || ''),
      materialLabel: String(r.material_label || ''),
      styleLabel: String(r.style_label || ''),
      skuCodePattern: String(r.sku_code_pattern),
      baseGroupPrice: Number(r.base_group_price),
      singlePriceMarkup: Number(r.single_price_markup),
      defaultStock: Number(r.default_stock),
      shippingTemplate: String(r.shipping_template),
      deliveryPromise: String(r.delivery_promise),
      servicePromises: JSON.parse(String(r.service_promises_json)),
      modelSelections: JSON.parse(String(r.model_selections_json)),
      variantPriceRules: JSON.parse(String(r.variant_price_rules_json)),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Products ====================
  listProducts(): ProductItem[] {
    const rows = this.db
      .prepare('SELECT * FROM products ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(this.mapProduct);
  }

  getProduct(id: string): ProductItem | null {
    const row = this.db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapProduct(row) : null;
  }

  getProductBySourceDir(sourceDir: string): ProductItem | null {
    const row = this.db
      .prepare('SELECT * FROM products WHERE source_dir = ?')
      .get(sourceDir) as Record<string, unknown> | undefined;
    return row ? this.mapProduct(row) : null;
  }

  saveProduct(item: ProductItem): ProductItem {
    this.db
      .prepare(`
        INSERT INTO products (
          id, style_code, name, title, template_id, target_shop_id, source_dir,
          status, main_images_json, detail_images_json, variants_json, skus_json,
          base_group_price, attributes_override_json, notes, image_check_summary_json,
          last_task_id, last_error, pdd_draft_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          style_code = excluded.style_code,
          name = excluded.name,
          title = excluded.title,
          template_id = excluded.template_id,
          target_shop_id = excluded.target_shop_id,
          source_dir = excluded.source_dir,
          status = excluded.status,
          main_images_json = excluded.main_images_json,
          detail_images_json = excluded.detail_images_json,
          variants_json = excluded.variants_json,
          skus_json = excluded.skus_json,
          base_group_price = excluded.base_group_price,
          attributes_override_json = excluded.attributes_override_json,
          notes = excluded.notes,
          image_check_summary_json = excluded.image_check_summary_json,
          last_task_id = excluded.last_task_id,
          last_error = excluded.last_error,
          pdd_draft_url = excluded.pdd_draft_url,
          updated_at = excluded.updated_at
      `)
      .run(
        item.id,
        item.styleCode,
        item.name,
        item.title,
        item.templateId,
        item.targetShopId,
        item.sourceDir,
        item.status,
        JSON.stringify(item.mainImages),
        JSON.stringify(item.detailImages),
        JSON.stringify(item.variants),
        JSON.stringify(item.skus),
        item.baseGroupPrice,
        JSON.stringify(item.attributesOverride),
        item.notes,
        JSON.stringify(item.imageCheckSummary),
        item.lastTaskId,
        item.lastError,
        item.pddDraftUrl,
        item.createdAt,
        item.updatedAt,
      );
    return this.getProduct(item.id)!;
  }

  deleteProduct(id: string): boolean {
    const res = this.db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return res.changes > 0;
  }

  private mapProduct(r: Record<string, unknown>): ProductItem {
    return {
      id: String(r.id),
      styleCode: String(r.style_code),
      name: String(r.name),
      title: String(r.title),
      templateId: r.template_id ? String(r.template_id) : null,
      targetShopId: r.target_shop_id ? String(r.target_shop_id) : null,
      sourceDir: String(r.source_dir || ''),
      status: r.status as ProductItem['status'],
      mainImages: JSON.parse(String(r.main_images_json || '[]')),
      detailImages: JSON.parse(String(r.detail_images_json || '[]')),
      variants: JSON.parse(String(r.variants_json || '[]')),
      skus: JSON.parse(String(r.skus_json || '[]')),
      baseGroupPrice:
        r.base_group_price !== null && r.base_group_price !== undefined
          ? Number(r.base_group_price)
          : null,
      attributesOverride: JSON.parse(String(r.attributes_override_json || '{}')),
      notes: String(r.notes || ''),
      imageCheckSummary: JSON.parse(
        String(
          r.image_check_summary_json ||
            '{"total":0,"compliant":0,"fixed":0,"errors":0,"warnings":[]}',
        ),
      ),
      lastTaskId: r.last_task_id ? String(r.last_task_id) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      pddDraftUrl: r.pdd_draft_url ? String(r.pdd_draft_url) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Queue Tasks ====================
  listTasks(limit = 100): QueueTask[] {
    const rows = this.db
      .prepare('SELECT * FROM queue_tasks ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map(this.mapTask);
  }

  deleteFinishedTasks(): number {
    const res = this.db
      .prepare(
        "DELETE FROM queue_tasks WHERE status IN ('succeeded', 'failed', 'cancelled')",
      )
      .run();
    return Number(res.changes || 0);
  }

  getTask(id: string): QueueTask | null {
    const row = this.db
      .prepare('SELECT * FROM queue_tasks WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapTask(row) : null;
  }

  listPendingQueuedTasksForShop(shopId: string): QueueTask[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM queue_tasks WHERE shop_id = ? AND status = 'queued' ORDER BY created_at ASC",
      )
      .all(shopId) as Record<string, unknown>[];
    return rows.map(this.mapTask);
  }

  saveTask(task: QueueTask): QueueTask {
    this.db
      .prepare(`
        INSERT INTO queue_tasks (
          id, product_id, product_title, style_code, shop_id, shop_name,
          status, headless, current_step, progress, screenshot_path,
          error_message, logs_json, started_at, finished_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          headless = excluded.headless,
          current_step = excluded.current_step,
          progress = excluded.progress,
          screenshot_path = excluded.screenshot_path,
          error_message = excluded.error_message,
          logs_json = excluded.logs_json,
          started_at = excluded.started_at,
          finished_at = excluded.finished_at
      `)
      .run(
        task.id,
        task.productId,
        task.productTitle,
        task.styleCode,
        task.shopId,
        task.shopName,
        task.status,
        task.headless ? 1 : 0,
        task.currentStep,
        task.progress,
        task.screenshotPath,
        task.errorMessage,
        JSON.stringify(task.logs),
        task.startedAt,
        task.finishedAt,
        task.createdAt,
      );
    return this.getTask(task.id)!;
  }

  private mapTask(r: Record<string, unknown>): QueueTask {
    return {
      id: String(r.id),
      productId: String(r.product_id),
      productTitle: String(r.product_title),
      styleCode: String(r.style_code),
      shopId: String(r.shop_id),
      shopName: String(r.shop_name),
      status: r.status as QueueTask['status'],
      headless: Boolean(r.headless),
      currentStep: String(r.current_step),
      progress: Number(r.progress),
      screenshotPath: r.screenshot_path ? String(r.screenshot_path) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      logs: JSON.parse(String(r.logs_json || '[]')),
      startedAt: r.started_at ? String(r.started_at) : null,
      finishedAt: r.finished_at ? String(r.finished_at) : null,
      createdAt: String(r.created_at),
    };
  }

  // ==================== Settings ====================
  getQueueConfig(): Pick<
    QueueEngineState,
    'throttleMinMs' | 'throttleMaxMs' | 'defaultHeadless'
  > {
    const row = this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get('queue_config') as { value_json: string } | undefined;
    if (!row) {
      return { throttleMinMs: 2500, throttleMaxMs: 5500, defaultHeadless: false };
    }
    return JSON.parse(row.value_json);
  }

  saveQueueConfig(
    cfg: Pick<
      QueueEngineState,
      'throttleMinMs' | 'throttleMaxMs' | 'defaultHeadless'
    >,
  ): void {
    this.db
      .prepare(`
        INSERT INTO app_settings (key, value_json) VALUES ('queue_config', ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
      `)
      .run(JSON.stringify(cfg));
  }
}
