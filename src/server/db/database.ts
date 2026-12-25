import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import { DB_PATH, PROFILES_DIR, ensureRuntimeDirs } from '../paths.js';
import {
  DEFAULT_DEVICE_MODELS,
  DEFAULT_TITLE_RULES,
} from '../services/defaultCatalog.js';
import {
  DEFAULT_ATTRIBUTE_TEMPLATES,
  DEFAULT_COLOR_TEMPLATES,
  DEFAULT_PRICE_TEMPLATES,
} from '../../shared/catalogPresets.js';
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
} from '../services/secretStore.js';
import type {
  AiModelProfile,
  AiModelProfileInput,
  ApiCallLog,
  AttributeTemplate,
  CaseTemplate,
  ColorTemplate,
  CustomHttpConnector,
  CustomHttpConnectorInput,
  DeviceModel,
  ErpConnectorConfig,
  ErpConnectorInput,
  KnowledgeItem,
  KnowledgeSource,
  LocalRestApiConfig,
  PriceTemplate,
  ProductItem,
  QueueEngineState,
  QueueTask,
  Shop,
  TitleRulesConfig,
} from '../../shared/types.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureRuntimeDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  migrateSchema(db);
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
  migrateSchema(db);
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
      automation_channel TEXT NOT NULL DEFAULT 'auto',
      workbench_window_title TEXT,
      cdp_port INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_models (
      id TEXT PRIMARY KEY,
      brand TEXT NOT NULL,
      series TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      aliases_json TEXT NOT NULL DEFAULT '[]',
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
      attribute_template_id TEXT,
      color_template_id TEXT,
      price_template_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attribute_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      brand_hint TEXT NOT NULL DEFAULT '',
      fields_json TEXT NOT NULL DEFAULT '[]',
      category_path_json TEXT,
      shipping_template TEXT,
      delivery_promise TEXT,
      service_promises_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS color_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      default_apply_mode TEXT NOT NULL DEFAULT 'match_existing',
      items_json TEXT NOT NULL DEFAULT '[]',
      addons_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS price_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      pricing_mode TEXT NOT NULL DEFAULT 'fixed_base',
      base_group_price REAL NOT NULL DEFAULT 16.8,
      default_cost_price REAL NOT NULL DEFAULT 5,
      shipping_cost REAL NOT NULL DEFAULT 2.5,
      cost_formula_type TEXT NOT NULL DEFAULT 'multiplier',
      markup_multiplier REAL NOT NULL DEFAULT 2.2,
      fixed_profit REAL NOT NULL DEFAULT 2,
      target_margin_rate REAL NOT NULL DEFAULT 0.35,
      platform_fee_rate REAL NOT NULL DEFAULT 0.05,
      single_price_mode TEXT NOT NULL DEFAULT 'fixed_add',
      single_price_value REAL NOT NULL DEFAULT 5,
      market_price_mode TEXT NOT NULL DEFAULT 'multiplier',
      market_price_value REAL NOT NULL DEFAULT 2.2,
      use_model_default_delta INTEGER NOT NULL DEFAULT 1,
      model_tier_rules_json TEXT NOT NULL DEFAULT '[]',
      variant_price_rules_json TEXT NOT NULL DEFAULT '[]',
      ending_rule TEXT NOT NULL DEFAULT 'none',
      default_stock INTEGER NOT NULL DEFAULT 999,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      root_dir TEXT NOT NULL UNIQUE,
      file_count INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      use_vision_ai INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_items (
      id TEXT PRIMARY KEY,
      source_id TEXT,
      source_file TEXT NOT NULL DEFAULT '',
      source_kind TEXT NOT NULL DEFAULT 'manual',
      style_code TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      models_json TEXT NOT NULL DEFAULT '[]',
      colors_json TEXT NOT NULL DEFAULT '[]',
      material TEXT NOT NULL DEFAULT '',
      craft_json TEXT NOT NULL DEFAULT '[]',
      styles_json TEXT NOT NULL DEFAULT '[]',
      selling_points_json TEXT NOT NULL DEFAULT '[]',
      attributes_json TEXT NOT NULL DEFAULT '{}',
      cost_price REAL,
      suggested_price REAL,
      image_paths_json TEXT NOT NULL DEFAULT '[]',
      raw_text TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      style_code TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      template_id TEXT,
      attribute_template_id TEXT,
      color_template_id TEXT,
      price_template_id TEXT,
      target_shop_id TEXT,
      source_dir TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft_pending',
      main_images_json TEXT NOT NULL DEFAULT '[]',
      detail_images_json TEXT NOT NULL DEFAULT '[]',
      variants_json TEXT NOT NULL DEFAULT '[]',
      skus_json TEXT NOT NULL DEFAULT '[]',
      base_group_price REAL,
      cost_price REAL,
      attributes_override_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      image_check_summary_json TEXT NOT NULL DEFAULT '{}',
      last_task_id TEXT,
      last_error TEXT,
      pdd_draft_url TEXT,
      recognition_result_json TEXT,
      title_candidates_json TEXT NOT NULL DEFAULT '[]',
      unregistered_models_json TEXT NOT NULL DEFAULT '[]',
      knowledge_refs_json TEXT NOT NULL DEFAULT '[]',
      allow_partial_draft INTEGER NOT NULL DEFAULT 1,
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
      channel_used TEXT,
      verified INTEGER,
      sku_incomplete INTEGER,
      current_step TEXT NOT NULL DEFAULT '等待队列调度',
      progress INTEGER NOT NULL DEFAULT 0,
      screenshot_path TEXT,
      error_message TEXT,
      logs_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_model_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'openai_compatible',
      base_url TEXT NOT NULL,
      api_key_enc TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL,
      supports_vision INTEGER NOT NULL DEFAULT 1,
      is_default_vision INTEGER NOT NULL DEFAULT 0,
      is_default_title INTEGER NOT NULL DEFAULT 0,
      extra_headers_json TEXT NOT NULL DEFAULT '{}',
      temperature REAL NOT NULL DEFAULT 0.3,
      max_tokens INTEGER NOT NULL DEFAULT 1200,
      timeout_ms INTEGER NOT NULL DEFAULT 30000,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_tested_at TEXT,
      last_test_ok INTEGER,
      last_test_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_http_connectors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'post_draft_webhook',
      method TEXT NOT NULL DEFAULT 'POST',
      url TEXT NOT NULL,
      headers_json TEXT NOT NULL DEFAULT '{}',
      auth_type TEXT NOT NULL DEFAULT 'none',
      auth_header_name TEXT NOT NULL DEFAULT 'X-API-Key',
      secret_enc TEXT NOT NULL DEFAULT '',
      body_template TEXT NOT NULL DEFAULT '',
      response_mapping_json TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 1,
      timeout_ms INTEGER NOT NULL DEFAULT 15000,
      last_called_at TEXT,
      last_status_ok INTEGER,
      last_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_connectors (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      app_key TEXT NOT NULL DEFAULT '',
      app_secret_enc TEXT NOT NULL DEFAULT '',
      access_token_enc TEXT NOT NULL DEFAULT '',
      shop_external_id TEXT NOT NULL DEFAULT '',
      extra_config_json TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 0,
      status_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_call_logs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      target_name TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      status_code INTEGER,
      ok INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      request_preview TEXT NOT NULL DEFAULT '',
      response_preview TEXT NOT NULL DEFAULT '',
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string,
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrateSchema(db: DatabaseSync): void {
  ensureColumn(db, 'shops', 'automation_channel', "TEXT NOT NULL DEFAULT 'auto'");
  ensureColumn(db, 'shops', 'workbench_window_title', 'TEXT');
  ensureColumn(db, 'shops', 'cdp_port', 'INTEGER');

  ensureColumn(db, 'device_models', 'aliases_json', "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn(db, 'case_templates', 'attribute_template_id', 'TEXT');
  ensureColumn(db, 'case_templates', 'color_template_id', 'TEXT');
  ensureColumn(db, 'case_templates', 'price_template_id', 'TEXT');

  ensureColumn(db, 'products', 'attribute_template_id', 'TEXT');
  ensureColumn(db, 'products', 'color_template_id', 'TEXT');
  ensureColumn(db, 'products', 'price_template_id', 'TEXT');
  ensureColumn(db, 'products', 'cost_price', 'REAL');
  ensureColumn(db, 'products', 'knowledge_refs_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'products', 'recognition_result_json', 'TEXT');
  ensureColumn(
    db,
    'products',
    'title_candidates_json',
    "TEXT NOT NULL DEFAULT '[]'",
  );
  ensureColumn(
    db,
    'products',
    'unregistered_models_json',
    "TEXT NOT NULL DEFAULT '[]'",
  );
  ensureColumn(
    db,
    'products',
    'allow_partial_draft',
    'INTEGER NOT NULL DEFAULT 1',
  );
  ensureColumn(db, 'products', 'model_selection_mode', 'TEXT');

  ensureColumn(db, 'queue_tasks', 'channel_used', 'TEXT');
  ensureColumn(db, 'queue_tasks', 'verified', 'INTEGER');
  ensureColumn(db, 'queue_tasks', 'sku_incomplete', 'INTEGER');
}

function seedDefaultsIfEmpty(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // 机型库：首次初始化全量写入；已有旧库平滑补齐新增主流品牌及别名
  const insertModel = db.prepare(`
    INSERT OR IGNORE INTO device_models
      (id, brand, series, name, code, aliases_json, price_delta, sort_order, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const backfillAliases = db.prepare(`
    UPDATE device_models
    SET aliases_json = ?
    WHERE id = ? AND (aliases_json IS NULL OR aliases_json = '' OR aliases_json = '[]')
  `);
  for (const m of DEFAULT_DEVICE_MODELS) {
    const aliasesJson = JSON.stringify(m.aliases);
    insertModel.run(
      m.id,
      m.brand,
      m.series,
      m.name,
      m.code,
      aliasesJson,
      m.priceDelta,
      m.sortOrder,
    );
    backfillAliases.run(aliasesJson, m.id);
  }

  // 预置三大独立子模板（属性模板 / 颜色模板 / 价格模板），仅当对应表为空时写入
  const attrTplCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM attribute_templates').get() as {
      cnt: number;
    }
  ).cnt;
  if (attrTplCount === 0) {
    const insertAttrTpl = db.prepare(`
      INSERT INTO attribute_templates (
        id, name, description, brand_hint, fields_json,
        category_path_json, shipping_template, delivery_promise, service_promises_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of DEFAULT_ATTRIBUTE_TEMPLATES) {
      insertAttrTpl.run(
        a.id,
        a.name,
        a.description,
        a.brandHint,
        JSON.stringify(a.fields),
        a.categoryPath ? JSON.stringify(a.categoryPath) : null,
        a.shippingTemplate ?? null,
        a.deliveryPromise ?? null,
        a.servicePromises ? JSON.stringify(a.servicePromises) : null,
        now,
        now,
      );
    }
  }

  const colorTplCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM color_templates').get() as {
      cnt: number;
    }
  ).cnt;
  if (colorTplCount === 0) {
    const insertColorTpl = db.prepare(`
      INSERT INTO color_templates (
        id, name, description, default_apply_mode, items_json, addons_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of DEFAULT_COLOR_TEMPLATES) {
      insertColorTpl.run(
        c.id,
        c.name,
        c.description,
        c.defaultApplyMode,
        JSON.stringify(c.items),
        JSON.stringify(c.addons),
        now,
        now,
      );
    }
  }

  const priceTplCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM price_templates').get() as {
      cnt: number;
    }
  ).cnt;
  if (priceTplCount === 0) {
    const insertPriceTpl = db.prepare(`
      INSERT INTO price_templates (
        id, name, description, pricing_mode, base_group_price,
        default_cost_price, shipping_cost, cost_formula_type,
        markup_multiplier, fixed_profit, target_margin_rate, platform_fee_rate,
        single_price_mode, single_price_value, market_price_mode, market_price_value,
        use_model_default_delta, model_tier_rules_json, variant_price_rules_json,
        ending_rule, default_stock, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of DEFAULT_PRICE_TEMPLATES) {
      insertPriceTpl.run(
        p.id,
        p.name,
        p.description,
        p.pricingMode,
        p.baseGroupPrice,
        p.defaultCostPrice,
        p.shippingCost,
        p.costFormulaType,
        p.markupMultiplier,
        p.fixedProfit,
        p.targetMarginRate,
        p.platformFeeRate,
        p.singlePriceMode,
        p.singlePriceValue,
        p.marketPriceMode,
        p.marketPriceValue,
        p.useModelDefaultDelta ? 1 : 0,
        JSON.stringify(p.modelTierRules),
        JSON.stringify(p.variantPriceRules),
        p.endingRule,
        p.defaultStock,
        now,
        now,
      );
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
        model_selections_json, variant_price_rules_json,
        attribute_template_id, color_template_id, price_template_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      'attr-tpl-apple-silicone',
      'color-tpl-silicone-hot6',
      'price-tpl-standard-168',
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
      'attr-tpl-huawei-business',
      'color-tpl-business-4',
      'price-tpl-cost-margin',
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
        last_checked_at, default_shipping_template, notes,
        automation_channel, workbench_window_title, cdp_port, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auto', NULL, NULL, ?, ?)
    `).run(
      shopId,
      '拼多多主力手机壳店（示例）',
      path.join(PROFILES_DIR, shopId),
      'chromium',
      'unknown',
      null,
      '全国包邮模板',
      '可绑定电脑上已打开的拼多多商家工作台窗口，或使用独立浏览器扫码登录',
      now,
      now,
    );
  }

  // 预置 3 套常见 AI 大模型连接配置模板（默认未启用，填入 Key 即可一键测通启用）
  const aiCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM ai_model_profiles').get() as {
      cnt: number;
    }
  ).cnt;
  if (aiCount === 0) {
    const insertAi = db.prepare(`
      INSERT INTO ai_model_profiles (
        id, name, kind, base_url, api_key_enc, model, supports_vision,
        is_default_vision, is_default_title, extra_headers_json,
        temperature, max_tokens, timeout_ms, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, '{}', ?, ?, ?, 0, ?, ?)
    `);
    insertAi.run(
      'ai-preset-qwen-vl',
      '通义千问 Qwen-VL（阿里云百炼 OpenAI 兼容）',
      'openai_compatible',
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
      'qwen-vl-max-latest',
      1,
      1,
      1,
      0.3,
      1200,
      35000,
      now,
      now,
    );
    insertAi.run(
      'ai-preset-doubao',
      '豆包视觉 / 火山方舟（OpenAI 兼容）',
      'openai_compatible',
      'https://ark.cn-beijing.volces.com/api/v3',
      'doubao-1-5-vision-pro-32k-250115',
      1,
      0,
      0,
      0.3,
      1200,
      35000,
      now,
      now,
    );
    insertAi.run(
      'ai-preset-gemini',
      'Google Gemini 2.5 Flash（原生多模态）',
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta',
      'gemini-2.5-flash',
      1,
      0,
      0,
      0.3,
      1400,
      35000,
      now,
      now,
    );
  }

  // 预置拼多多开放平台与主流 ERP 连接器骨架（默认未启用，填入凭证即生效）
  const insertErp = db.prepare(`
    INSERT OR IGNORE INTO erp_connectors (
      id, kind, name, endpoint, app_key, app_secret_enc, access_token_enc,
      shop_external_id, extra_config_json, enabled, status_note, updated_at
    ) VALUES (?, ?, ?, ?, '', '', '', '', ?, 0, ?, ?)
  `);
  insertErp.run(
    'erp-pdd-open',
    'pdd_open_platform',
    '拼多多开放平台官方 API',
    'https://gw-api.pinduoduo.com/api/router',
    JSON.stringify({ signMethod: 'md5', defaultCatId: '6398' }),
    '预置标准 MD5 签名与商品/草稿同步骨架，填入 client_id / client_secret / access_token 后即可启用',
    now,
  );
  insertErp.run(
    'erp-dianxiaomi',
    'dianxiaomi',
    '店小秘 ERP 连接器',
    'https://www.dianxiaomi.com/api',
    JSON.stringify({ syncInventory: 'true', syncSkuCode: 'true' }),
    '预置店小秘商品与商家编码同步骨架，填入企业密钥即可对接',
    now,
  );
  insertErp.run(
    'erp-jushuitan',
    'jushuitan',
    '聚水潭 ERP 连接器',
    'https://openapi.jushuitan.com',
    JSON.stringify({ version: '2', syncSkuCode: 'true' }),
    '预置聚水潭开放平台签名与 SKU 同步骨架，填入 app_key / app_secret / access_token 即可启用',
    now,
  );
  insertErp.run(
    'erp-wangdiantong',
    'wangdiantong',
    '旺店通 ERP 连接器',
    'https://api.wangdian.cn/openapi2',
    JSON.stringify({ sid: '', syncStock: 'true' }),
    '预置旺店通 OpenAPI2 骨架，填入 sid / appkey / appsecret 即可启用',
    now,
  );

  // 基础设置初始化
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

  const titleRulesSetting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('title_rules') as { value_json: string } | undefined;
  if (!titleRulesSetting) {
    db.prepare('INSERT INTO app_settings (key, value_json) VALUES (?, ?)').run(
      'title_rules',
      JSON.stringify(DEFAULT_TITLE_RULES),
    );
  }

  const localApiSetting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('local_rest_api') as { value_json: string } | undefined;
  if (!localApiSetting) {
    const initialToken = `pdd_local_${crypto.randomBytes(18).toString('hex')}`;
    db.prepare('INSERT INTO app_settings (key, value_json) VALUES (?, ?)').run(
      'local_rest_api',
      JSON.stringify({
        enabled: true,
        bindHost: '127.0.0.1',
        requireToken: true,
        tokenEnc: encryptSecret(initialToken),
        allowedOrigins: ['http://localhost:3456', 'http://127.0.0.1:3456'],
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
    return rows.map((r) => this.mapShop(r));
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
    automationChannel?: Shop['automationChannel'];
    workbenchWindowTitle?: string | null;
    cdpPort?: number | null;
  }): Shop {
    const id = `shop-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const profileDir = path.join(PROFILES_DIR, id);
    this.db
      .prepare(`
        INSERT INTO shops (
          id, name, profile_dir, browser_channel, login_status,
          last_checked_at, default_shipping_template, notes,
          automation_channel, workbench_window_title, cdp_port,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'unknown', NULL, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.name.trim(),
        profileDir,
        input.browserChannel || 'chromium',
        input.defaultShippingTemplate || '全国包邮模板',
        input.notes || '',
        input.automationChannel || 'auto',
        input.workbenchWindowTitle ?? null,
        input.cdpPort ?? null,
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
          automation_channel = ?,
          workbench_window_title = ?,
          cdp_port = ?,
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
        patch.automationChannel ?? existing.automationChannel ?? 'auto',
        patch.workbenchWindowTitle !== undefined
          ? patch.workbenchWindowTitle
          : (existing.workbenchWindowTitle ?? null),
        patch.cdpPort !== undefined ? patch.cdpPort : (existing.cdpPort ?? null),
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
      automationChannel:
        (r.automation_channel as Shop['automationChannel']) || 'auto',
      workbenchWindowTitle: r.workbench_window_title
        ? String(r.workbench_window_title)
        : null,
      cdpPort:
        r.cdp_port !== null && r.cdp_port !== undefined
          ? Number(r.cdp_port)
          : null,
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
      aliases: safeJsonParse<string[]>(r.aliases_json, []),
      priceDelta: Number(r.price_delta),
      sortOrder: Number(r.sort_order),
      enabled: Boolean(r.enabled),
    }));
  }

  upsertDeviceModel(model: Omit<DeviceModel, 'id'> & { id?: string }): DeviceModel {
    const id = model.id || `m-${crypto.randomUUID().slice(0, 8)}`;
    const aliases = Array.from(
      new Set(
        (model.aliases || [])
          .map((a) => a.trim())
          .filter(Boolean),
      ),
    );
    this.db
      .prepare(`
        INSERT INTO device_models (id, brand, series, name, code, aliases_json, price_delta, sort_order, enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          brand = excluded.brand,
          series = excluded.series,
          name = excluded.name,
          code = excluded.code,
          aliases_json = excluded.aliases_json,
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
        JSON.stringify(aliases),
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
    return rows.map((r) => this.mapTemplate(r));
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
          model_selections_json, variant_price_rules_json,
          attribute_template_id, color_template_id, price_template_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          attribute_template_id = excluded.attribute_template_id,
          color_template_id = excluded.color_template_id,
          price_template_id = excluded.price_template_id,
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
        tpl.attributeTemplateId ?? null,
        tpl.colorTemplateId ?? null,
        tpl.priceTemplateId ?? null,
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
      categoryPath: safeJsonParse(r.category_path_json, []),
      attributes: safeJsonParse(r.attributes_json, {}),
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
      servicePromises: safeJsonParse(r.service_promises_json, []),
      modelSelections: safeJsonParse(r.model_selections_json, []),
      variantPriceRules: safeJsonParse(r.variant_price_rules_json, []),
      attributeTemplateId: r.attribute_template_id
        ? String(r.attribute_template_id)
        : null,
      colorTemplateId: r.color_template_id ? String(r.color_template_id) : null,
      priceTemplateId: r.price_template_id ? String(r.price_template_id) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Attribute Templates ====================
  listAttributeTemplates(): AttributeTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM attribute_templates ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapAttributeTemplate(r));
  }

  getAttributeTemplate(id: string): AttributeTemplate | null {
    const row = this.db
      .prepare('SELECT * FROM attribute_templates WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAttributeTemplate(row) : null;
  }

  saveAttributeTemplate(
    tpl: Omit<AttributeTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): AttributeTemplate {
    const now = new Date().toISOString();
    const existing = tpl.id ? this.getAttributeTemplate(tpl.id) : null;
    const id =
      existing?.id || tpl.id || `attr-tpl-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;
    const fields = (tpl.fields || [])
      .map((f) => ({
        key: String(f.key || '').trim(),
        value: String(f.value ?? '').trim(),
        required: Boolean(f.required),
        inputType: f.inputType || 'text',
      }))
      .filter((f) => Boolean(f.key));

    this.db
      .prepare(`
        INSERT INTO attribute_templates (
          id, name, description, brand_hint, fields_json,
          category_path_json, shipping_template, delivery_promise, service_promises_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          brand_hint = excluded.brand_hint,
          fields_json = excluded.fields_json,
          category_path_json = excluded.category_path_json,
          shipping_template = excluded.shipping_template,
          delivery_promise = excluded.delivery_promise,
          service_promises_json = excluded.service_promises_json,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        (tpl.name || '未命名属性模板').trim(),
        String(tpl.description || '').trim(),
        String(tpl.brandHint || '').trim(),
        JSON.stringify(fields),
        tpl.categoryPath && tpl.categoryPath.length > 0
          ? JSON.stringify(tpl.categoryPath.filter(Boolean))
          : null,
        tpl.shippingTemplate?.trim() || null,
        tpl.deliveryPromise?.trim() || null,
        tpl.servicePromises && tpl.servicePromises.length > 0
          ? JSON.stringify(tpl.servicePromises)
          : null,
        createdAt,
        now,
      );
    return this.getAttributeTemplate(id)!;
  }

  deleteAttributeTemplate(id: string): boolean {
    this.db
      .prepare(
        'UPDATE case_templates SET attribute_template_id = NULL WHERE attribute_template_id = ?',
      )
      .run(id);
    this.db
      .prepare(
        'UPDATE products SET attribute_template_id = NULL WHERE attribute_template_id = ?',
      )
      .run(id);
    const res = this.db
      .prepare('DELETE FROM attribute_templates WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapAttributeTemplate(r: Record<string, unknown>): AttributeTemplate {
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ''),
      brandHint: String(r.brand_hint || ''),
      fields: safeJsonParse(r.fields_json, []),
      categoryPath: r.category_path_json
        ? safeJsonParse<string[]>(r.category_path_json, [])
        : undefined,
      shippingTemplate: r.shipping_template
        ? String(r.shipping_template)
        : undefined,
      deliveryPromise: r.delivery_promise
        ? String(r.delivery_promise)
        : undefined,
      servicePromises: r.service_promises_json
        ? safeJsonParse<string[]>(r.service_promises_json, [])
        : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Color Templates ====================
  listColorTemplates(): ColorTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM color_templates ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapColorTemplate(r));
  }

  getColorTemplate(id: string): ColorTemplate | null {
    const row = this.db
      .prepare('SELECT * FROM color_templates WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapColorTemplate(row) : null;
  }

  saveColorTemplate(
    tpl: Omit<ColorTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): ColorTemplate {
    const now = new Date().toISOString();
    const existing = tpl.id ? this.getColorTemplate(tpl.id) : null;
    const id =
      existing?.id || tpl.id || `color-tpl-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;

    const items = (tpl.items || [])
      .map((it, idx) => ({
        id: it.id || `ci-${crypto.randomUUID().slice(0, 6)}`,
        name: String(it.name || '').trim(),
        aliases: Array.from(
          new Set((it.aliases || []).map((a) => String(a).trim()).filter(Boolean)),
        ),
        code: String(it.code || '').trim().toUpperCase(),
        hexColor: it.hexColor || '#94a3b8',
        priceDelta: Number.isFinite(Number(it.priceDelta))
          ? Number(it.priceDelta)
          : 0,
        defaultImagePath: it.defaultImagePath || null,
        enabled: it.enabled !== false,
        sortOrder: Number.isFinite(Number(it.sortOrder))
          ? Number(it.sortOrder)
          : (idx + 1) * 10,
      }))
      .filter((it) => Boolean(it.name));

    const addons = (tpl.addons || [])
      .map((ad) => ({
        id: ad.id || `ca-${crypto.randomUUID().slice(0, 6)}`,
        name: String(ad.name || '').trim(),
        codeSuffix: String(ad.codeSuffix || '').trim().toUpperCase(),
        priceDelta: Number.isFinite(Number(ad.priceDelta))
          ? Number(ad.priceDelta)
          : 0,
        joinSeparator: ad.joinSeparator ?? '-',
        enabled: ad.enabled !== false,
      }))
      .filter((ad) => Boolean(ad.name));

    this.db
      .prepare(`
        INSERT INTO color_templates (
          id, name, description, default_apply_mode, items_json, addons_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          default_apply_mode = excluded.default_apply_mode,
          items_json = excluded.items_json,
          addons_json = excluded.addons_json,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        (tpl.name || '未命名颜色模板').trim(),
        String(tpl.description || '').trim(),
        tpl.defaultApplyMode || 'match_existing',
        JSON.stringify(items),
        JSON.stringify(addons),
        createdAt,
        now,
      );
    return this.getColorTemplate(id)!;
  }

  deleteColorTemplate(id: string): boolean {
    this.db
      .prepare(
        'UPDATE case_templates SET color_template_id = NULL WHERE color_template_id = ?',
      )
      .run(id);
    this.db
      .prepare(
        'UPDATE products SET color_template_id = NULL WHERE color_template_id = ?',
      )
      .run(id);
    const res = this.db
      .prepare('DELETE FROM color_templates WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapColorTemplate(r: Record<string, unknown>): ColorTemplate {
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ''),
      defaultApplyMode:
        (r.default_apply_mode as ColorTemplate['defaultApplyMode']) ||
        'match_existing',
      items: safeJsonParse(r.items_json, []),
      addons: safeJsonParse(r.addons_json, []),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Price Templates ====================
  listPriceTemplates(): PriceTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM price_templates ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapPriceTemplate(r));
  }

  getPriceTemplate(id: string): PriceTemplate | null {
    const row = this.db
      .prepare('SELECT * FROM price_templates WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapPriceTemplate(row) : null;
  }

  savePriceTemplate(
    tpl: Omit<PriceTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): PriceTemplate {
    const now = new Date().toISOString();
    const existing = tpl.id ? this.getPriceTemplate(tpl.id) : null;
    const id =
      existing?.id || tpl.id || `price-tpl-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;

    this.db
      .prepare(`
        INSERT INTO price_templates (
          id, name, description, pricing_mode, base_group_price,
          default_cost_price, shipping_cost, cost_formula_type,
          markup_multiplier, fixed_profit, target_margin_rate, platform_fee_rate,
          single_price_mode, single_price_value, market_price_mode, market_price_value,
          use_model_default_delta, model_tier_rules_json, variant_price_rules_json,
          ending_rule, default_stock, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          pricing_mode = excluded.pricing_mode,
          base_group_price = excluded.base_group_price,
          default_cost_price = excluded.default_cost_price,
          shipping_cost = excluded.shipping_cost,
          cost_formula_type = excluded.cost_formula_type,
          markup_multiplier = excluded.markup_multiplier,
          fixed_profit = excluded.fixed_profit,
          target_margin_rate = excluded.target_margin_rate,
          platform_fee_rate = excluded.platform_fee_rate,
          single_price_mode = excluded.single_price_mode,
          single_price_value = excluded.single_price_value,
          market_price_mode = excluded.market_price_mode,
          market_price_value = excluded.market_price_value,
          use_model_default_delta = excluded.use_model_default_delta,
          model_tier_rules_json = excluded.model_tier_rules_json,
          variant_price_rules_json = excluded.variant_price_rules_json,
          ending_rule = excluded.ending_rule,
          default_stock = excluded.default_stock,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        (tpl.name || '未命名价格模板').trim(),
        String(tpl.description || '').trim(),
        tpl.pricingMode === 'cost_formula' ? 'cost_formula' : 'fixed_base',
        Number.isFinite(Number(tpl.baseGroupPrice)) && Number(tpl.baseGroupPrice) > 0
          ? Number(tpl.baseGroupPrice)
          : 16.8,
        Number.isFinite(Number(tpl.defaultCostPrice)) && Number(tpl.defaultCostPrice) >= 0
          ? Number(tpl.defaultCostPrice)
          : 5,
        Number.isFinite(Number(tpl.shippingCost)) && Number(tpl.shippingCost) >= 0
          ? Number(tpl.shippingCost)
          : 2.5,
        tpl.costFormulaType === 'margin' ? 'margin' : 'multiplier',
        Number.isFinite(Number(tpl.markupMultiplier)) && Number(tpl.markupMultiplier) > 0
          ? Number(tpl.markupMultiplier)
          : 2.2,
        Number.isFinite(Number(tpl.fixedProfit)) ? Number(tpl.fixedProfit) : 2,
        Number.isFinite(Number(tpl.targetMarginRate))
          ? Math.min(0.85, Math.max(0, Number(tpl.targetMarginRate)))
          : 0.35,
        Number.isFinite(Number(tpl.platformFeeRate))
          ? Math.min(0.4, Math.max(0, Number(tpl.platformFeeRate)))
          : 0.05,
        tpl.singlePriceMode === 'multiplier' ? 'multiplier' : 'fixed_add',
        Number.isFinite(Number(tpl.singlePriceValue))
          ? Number(tpl.singlePriceValue)
          : 5,
        tpl.marketPriceMode === 'fixed_add' ? 'fixed_add' : 'multiplier',
        Number.isFinite(Number(tpl.marketPriceValue))
          ? Number(tpl.marketPriceValue)
          : 2.2,
        tpl.useModelDefaultDelta === false ? 0 : 1,
        JSON.stringify(tpl.modelTierRules || []),
        JSON.stringify(tpl.variantPriceRules || []),
        tpl.endingRule || 'none',
        Number.isFinite(Number(tpl.defaultStock))
          ? Math.max(0, Math.floor(Number(tpl.defaultStock)))
          : 999,
        createdAt,
        now,
      );
    return this.getPriceTemplate(id)!;
  }

  deletePriceTemplate(id: string): boolean {
    this.db
      .prepare(
        'UPDATE case_templates SET price_template_id = NULL WHERE price_template_id = ?',
      )
      .run(id);
    this.db
      .prepare(
        'UPDATE products SET price_template_id = NULL WHERE price_template_id = ?',
      )
      .run(id);
    const res = this.db
      .prepare('DELETE FROM price_templates WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapPriceTemplate(r: Record<string, unknown>): PriceTemplate {
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ''),
      pricingMode:
        r.pricing_mode === 'cost_formula' ? 'cost_formula' : 'fixed_base',
      baseGroupPrice: Number(r.base_group_price),
      defaultCostPrice: Number(r.default_cost_price),
      shippingCost: Number(r.shipping_cost),
      costFormulaType: r.cost_formula_type === 'margin' ? 'margin' : 'multiplier',
      markupMultiplier: Number(r.markup_multiplier),
      fixedProfit: Number(r.fixed_profit),
      targetMarginRate: Number(r.target_margin_rate),
      platformFeeRate: Number(r.platform_fee_rate),
      singlePriceMode:
        r.single_price_mode === 'multiplier' ? 'multiplier' : 'fixed_add',
      singlePriceValue: Number(r.single_price_value),
      marketPriceMode:
        r.market_price_mode === 'fixed_add' ? 'fixed_add' : 'multiplier',
      marketPriceValue: Number(r.market_price_value),
      useModelDefaultDelta: Boolean(r.use_model_default_delta),
      modelTierRules: safeJsonParse(r.model_tier_rules_json, []),
      variantPriceRules: safeJsonParse(r.variant_price_rules_json, []),
      endingRule:
        (r.ending_rule as PriceTemplate['endingRule']) || 'none',
      defaultStock: Number(r.default_stock),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Knowledge Base (Sources & Items) ====================
  listKnowledgeSources(): KnowledgeSource[] {
    const rows = this.db
      .prepare('SELECT * FROM knowledge_sources ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapKnowledgeSource(r));
  }

  getKnowledgeSource(id: string): KnowledgeSource | null {
    const row = this.db
      .prepare('SELECT * FROM knowledge_sources WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapKnowledgeSource(row) : null;
  }

  getKnowledgeSourceByDir(rootDir: string): KnowledgeSource | null {
    const row = this.db
      .prepare('SELECT * FROM knowledge_sources WHERE root_dir = ?')
      .get(rootDir) as Record<string, unknown> | undefined;
    return row ? this.mapKnowledgeSource(row) : null;
  }

  saveKnowledgeSource(
    src: Omit<KnowledgeSource, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): KnowledgeSource {
    const now = new Date().toISOString();
    const existing =
      (src.id ? this.getKnowledgeSource(src.id) : null) ||
      this.getKnowledgeSourceByDir(src.rootDir);
    const id = existing?.id || src.id || `kb-src-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;
    this.db
      .prepare(`
        INSERT INTO knowledge_sources (
          id, name, root_dir, file_count, item_count, use_vision_ai,
          last_synced_at, last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          root_dir = excluded.root_dir,
          file_count = excluded.file_count,
          item_count = excluded.item_count,
          use_vision_ai = excluded.use_vision_ai,
          last_synced_at = excluded.last_synced_at,
          last_error = excluded.last_error,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        (src.name || path.basename(src.rootDir) || '手机壳资料库').trim(),
        src.rootDir,
        Number(src.fileCount) || 0,
        Number(src.itemCount) || 0,
        src.useVisionAi ? 1 : 0,
        src.lastSyncedAt ?? null,
        src.lastError ?? null,
        createdAt,
        now,
      );
    return this.getKnowledgeSource(id)!;
  }

  deleteKnowledgeSource(id: string, deleteItems = true): boolean {
    if (deleteItems) {
      this.db.prepare('DELETE FROM knowledge_items WHERE source_id = ?').run(id);
    } else {
      this.db
        .prepare('UPDATE knowledge_items SET source_id = NULL WHERE source_id = ?')
        .run(id);
    }
    const res = this.db
      .prepare('DELETE FROM knowledge_sources WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapKnowledgeSource(r: Record<string, unknown>): KnowledgeSource {
    return {
      id: String(r.id),
      name: String(r.name),
      rootDir: String(r.root_dir),
      fileCount: Number(r.file_count || 0),
      itemCount: Number(r.item_count || 0),
      useVisionAi: Boolean(r.use_vision_ai),
      lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listKnowledgeItems(filters?: {
    sourceId?: string;
    brand?: string;
    keyword?: string;
    enabledOnly?: boolean;
  }): KnowledgeItem[] {
    const rows = this.db
      .prepare('SELECT * FROM knowledge_items ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    let items = rows.map((r) => this.mapKnowledgeItem(r));
    if (filters?.sourceId) {
      items = items.filter((it) => it.sourceId === filters.sourceId);
    }
    if (filters?.brand) {
      items = items.filter((it) => it.brand === filters.brand);
    }
    if (filters?.enabledOnly) {
      items = items.filter((it) => it.enabled);
    }
    if (filters?.keyword?.trim()) {
      const kw = filters.keyword.trim().toLowerCase();
      items = items.filter((it) =>
        [
          it.styleCode,
          it.name,
          it.brand,
          it.material,
          it.models.join(' '),
          it.colors.join(' '),
          it.sellingPoints.join(' '),
          it.tags.join(' '),
          it.rawText,
        ]
          .join(' ')
          .toLowerCase()
          .includes(kw),
      );
    }
    return items;
  }

  getKnowledgeItem(id: string): KnowledgeItem | null {
    const row = this.db
      .prepare('SELECT * FROM knowledge_items WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapKnowledgeItem(row) : null;
  }

  saveKnowledgeItem(
    item: Omit<KnowledgeItem, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ): KnowledgeItem {
    const now = new Date().toISOString();
    const existing = item.id ? this.getKnowledgeItem(item.id) : null;
    const id = existing?.id || item.id || `kb-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || now;
    this.db
      .prepare(`
        INSERT INTO knowledge_items (
          id, source_id, source_file, source_kind, style_code, name, brand,
          models_json, colors_json, material, craft_json, styles_json,
          selling_points_json, attributes_json, cost_price, suggested_price,
          image_paths_json, raw_text, tags_json, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          source_id = excluded.source_id,
          source_file = excluded.source_file,
          source_kind = excluded.source_kind,
          style_code = excluded.style_code,
          name = excluded.name,
          brand = excluded.brand,
          models_json = excluded.models_json,
          colors_json = excluded.colors_json,
          material = excluded.material,
          craft_json = excluded.craft_json,
          styles_json = excluded.styles_json,
          selling_points_json = excluded.selling_points_json,
          attributes_json = excluded.attributes_json,
          cost_price = excluded.cost_price,
          suggested_price = excluded.suggested_price,
          image_paths_json = excluded.image_paths_json,
          raw_text = excluded.raw_text,
          tags_json = excluded.tags_json,
          enabled = excluded.enabled,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        item.sourceId ?? null,
        item.sourceFile || '',
        item.sourceKind || 'manual',
        (item.styleCode || '').trim(),
        (item.name || '未命名手机壳资料').trim(),
        (item.brand || '').trim(),
        JSON.stringify(Array.from(new Set(item.models || []))),
        JSON.stringify(Array.from(new Set(item.colors || []))),
        (item.material || '').trim(),
        JSON.stringify(Array.from(new Set(item.craft || []))),
        JSON.stringify(Array.from(new Set(item.styles || []))),
        JSON.stringify(Array.from(new Set(item.sellingPoints || []))),
        JSON.stringify(item.attributes || {}),
        item.costPrice !== undefined && item.costPrice !== null && Number.isFinite(Number(item.costPrice))
          ? Number(item.costPrice)
          : null,
        item.suggestedPrice !== undefined && item.suggestedPrice !== null && Number.isFinite(Number(item.suggestedPrice))
          ? Number(item.suggestedPrice)
          : null,
        JSON.stringify(Array.from(new Set(item.imagePaths || []))),
        String(item.rawText || '').slice(0, 8000),
        JSON.stringify(Array.from(new Set(item.tags || []))),
        item.enabled === false ? 0 : 1,
        createdAt,
        now,
      );
    return this.getKnowledgeItem(id)!;
  }

  deleteKnowledgeItem(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM knowledge_items WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  deleteKnowledgeItemsBySource(sourceId: string): number {
    const res = this.db
      .prepare('DELETE FROM knowledge_items WHERE source_id = ?')
      .run(sourceId);
    return Number(res.changes || 0);
  }

  private mapKnowledgeItem(r: Record<string, unknown>): KnowledgeItem {
    return {
      id: String(r.id),
      sourceId: r.source_id ? String(r.source_id) : null,
      sourceFile: String(r.source_file || ''),
      sourceKind:
        (r.source_kind as KnowledgeItem['sourceKind']) || 'manual',
      styleCode: String(r.style_code || ''),
      name: String(r.name),
      brand: String(r.brand || ''),
      models: safeJsonParse(r.models_json, []),
      colors: safeJsonParse(r.colors_json, []),
      material: String(r.material || ''),
      craft: safeJsonParse(r.craft_json, []),
      styles: safeJsonParse(r.styles_json, []),
      sellingPoints: safeJsonParse(r.selling_points_json, []),
      attributes: safeJsonParse(r.attributes_json, {}),
      costPrice:
        r.cost_price !== null && r.cost_price !== undefined
          ? Number(r.cost_price)
          : null,
      suggestedPrice:
        r.suggested_price !== null && r.suggested_price !== undefined
          ? Number(r.suggested_price)
          : null,
      imagePaths: safeJsonParse(r.image_paths_json, []),
      rawText: String(r.raw_text || ''),
      tags: safeJsonParse(r.tags_json, []),
      enabled: Boolean(r.enabled),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Products ====================
  listProducts(): ProductItem[] {
    const rows = this.db
      .prepare('SELECT * FROM products ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapProduct(r));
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
          id, style_code, name, title, template_id,
          attribute_template_id, color_template_id, price_template_id,
          target_shop_id, source_dir,
          status, main_images_json, detail_images_json, variants_json, skus_json,
          base_group_price, cost_price, attributes_override_json, notes, image_check_summary_json,
          last_task_id, last_error, pdd_draft_url,
          recognition_result_json, title_candidates_json, unregistered_models_json,
          knowledge_refs_json, allow_partial_draft, model_selection_mode, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          style_code = excluded.style_code,
          name = excluded.name,
          title = excluded.title,
          template_id = excluded.template_id,
          attribute_template_id = excluded.attribute_template_id,
          color_template_id = excluded.color_template_id,
          price_template_id = excluded.price_template_id,
          target_shop_id = excluded.target_shop_id,
          source_dir = excluded.source_dir,
          status = excluded.status,
          main_images_json = excluded.main_images_json,
          detail_images_json = excluded.detail_images_json,
          variants_json = excluded.variants_json,
          skus_json = excluded.skus_json,
          base_group_price = excluded.base_group_price,
          cost_price = excluded.cost_price,
          attributes_override_json = excluded.attributes_override_json,
          notes = excluded.notes,
          image_check_summary_json = excluded.image_check_summary_json,
          last_task_id = excluded.last_task_id,
          last_error = excluded.last_error,
          pdd_draft_url = excluded.pdd_draft_url,
          recognition_result_json = excluded.recognition_result_json,
          title_candidates_json = excluded.title_candidates_json,
          unregistered_models_json = excluded.unregistered_models_json,
          knowledge_refs_json = excluded.knowledge_refs_json,
          allow_partial_draft = excluded.allow_partial_draft,
          model_selection_mode = excluded.model_selection_mode,
          updated_at = excluded.updated_at
      `)
      .run(
        item.id,
        item.styleCode,
        item.name,
        item.title,
        item.templateId,
        item.attributeTemplateId ?? null,
        item.colorTemplateId ?? null,
        item.priceTemplateId ?? null,
        item.targetShopId,
        item.sourceDir,
        item.status,
        JSON.stringify(item.mainImages),
        JSON.stringify(item.detailImages),
        JSON.stringify(item.variants),
        JSON.stringify(item.skus),
        item.baseGroupPrice,
        item.costPrice ?? null,
        JSON.stringify(item.attributesOverride),
        item.notes,
        JSON.stringify(item.imageCheckSummary),
        item.lastTaskId,
        item.lastError,
        item.pddDraftUrl,
        item.recognitionResult ? JSON.stringify(item.recognitionResult) : null,
        JSON.stringify(item.titleCandidates || []),
        JSON.stringify(item.unregisteredModels || []),
        JSON.stringify(item.knowledgeRefs || []),
        item.allowPartialDraft === false ? 0 : 1,
        item.modelSelectionMode ?? null,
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
      attributeTemplateId: r.attribute_template_id
        ? String(r.attribute_template_id)
        : null,
      colorTemplateId: r.color_template_id ? String(r.color_template_id) : null,
      priceTemplateId: r.price_template_id ? String(r.price_template_id) : null,
      targetShopId: r.target_shop_id ? String(r.target_shop_id) : null,
      sourceDir: String(r.source_dir || ''),
      status: r.status as ProductItem['status'],
      mainImages: safeJsonParse(r.main_images_json, []),
      detailImages: safeJsonParse(r.detail_images_json, []),
      variants: safeJsonParse(r.variants_json, []),
      skus: safeJsonParse(r.skus_json, []),
      baseGroupPrice:
        r.base_group_price !== null && r.base_group_price !== undefined
          ? Number(r.base_group_price)
          : null,
      costPrice:
        r.cost_price !== null && r.cost_price !== undefined
          ? Number(r.cost_price)
          : null,
      attributesOverride: safeJsonParse(r.attributes_override_json, {}),
      notes: String(r.notes || ''),
      imageCheckSummary: safeJsonParse(r.image_check_summary_json, {
        total: 0,
        compliant: 0,
        fixed: 0,
        errors: 0,
        warnings: [],
      }),
      lastTaskId: r.last_task_id ? String(r.last_task_id) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      pddDraftUrl: r.pdd_draft_url ? String(r.pdd_draft_url) : null,
      recognitionResult: r.recognition_result_json
        ? safeJsonParse(r.recognition_result_json, null)
        : null,
      titleCandidates: safeJsonParse(r.title_candidates_json, []),
      unregisteredModels: safeJsonParse(r.unregistered_models_json, []),
      knowledgeRefs: safeJsonParse(r.knowledge_refs_json, []),
      allowPartialDraft:
        r.allow_partial_draft === undefined
          ? true
          : Boolean(r.allow_partial_draft),
      modelSelectionMode: r.model_selection_mode
        ? (String(r.model_selection_mode) as ProductItem['modelSelectionMode'])
        : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Queue Tasks ====================
  listTasks(limit = 100): QueueTask[] {
    const rows = this.db
      .prepare('SELECT * FROM queue_tasks ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapTask(r));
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
    return rows.map((r) => this.mapTask(r));
  }

  saveTask(task: QueueTask): QueueTask {
    this.db
      .prepare(`
        INSERT INTO queue_tasks (
          id, product_id, product_title, style_code, shop_id, shop_name,
          status, headless, channel_used, verified, sku_incomplete, current_step, progress, screenshot_path,
          error_message, logs_json, started_at, finished_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          headless = excluded.headless,
          channel_used = excluded.channel_used,
          verified = excluded.verified,
          sku_incomplete = excluded.sku_incomplete,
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
        task.channelUsed ?? null,
        task.verified === undefined ? null : task.verified ? 1 : 0,
        task.skuIncomplete === undefined ? null : task.skuIncomplete ? 1 : 0,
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
      channelUsed: r.channel_used
        ? (String(r.channel_used) as QueueTask['channelUsed'])
        : undefined,
      verified:
        r.verified === null || r.verified === undefined
          ? undefined
          : Boolean(r.verified),
      skuIncomplete:
        r.sku_incomplete === null || r.sku_incomplete === undefined
          ? undefined
          : Boolean(r.sku_incomplete),
      currentStep: String(r.current_step),
      progress: Number(r.progress),
      screenshotPath: r.screenshot_path ? String(r.screenshot_path) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      logs: safeJsonParse(r.logs_json, []),
      startedAt: r.started_at ? String(r.started_at) : null,
      finishedAt: r.finished_at ? String(r.finished_at) : null,
      createdAt: String(r.created_at),
    };
  }

  // ==================== AI Model Profiles ====================
  listAiProfiles(): AiModelProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_model_profiles ORDER BY enabled DESC, updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapAiProfile(r));
  }

  getAiProfile(id: string): AiModelProfile | null {
    const row = this.db
      .prepare('SELECT * FROM ai_model_profiles WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAiProfile(row) : null;
  }

  getAiProfileSecret(id: string): string {
    const row = this.db
      .prepare('SELECT api_key_enc FROM ai_model_profiles WHERE id = ?')
      .get(id) as { api_key_enc?: string } | undefined;
    return decryptSecret(row?.api_key_enc);
  }

  getDefaultAiProfile(purpose: 'vision' | 'title'): {
    profile: AiModelProfile;
    apiKey: string;
  } | null {
    const all = this.listAiProfiles().filter((p) => p.enabled && p.hasApiKey);
    if (all.length === 0) return null;
    const picked =
      purpose === 'vision'
        ? all.find((p) => p.isDefaultVision && p.supportsVision) ||
          all.find((p) => p.supportsVision) ||
          null
        : all.find((p) => p.isDefaultTitle) || all[0] || null;
    if (!picked) return null;
    return {
      profile: picked,
      apiKey: this.getAiProfileSecret(picked.id),
    };
  }

  saveAiProfile(input: AiModelProfileInput): AiModelProfile {
    const now = new Date().toISOString();
    const existingRow = input.id
      ? (this.db
          .prepare('SELECT * FROM ai_model_profiles WHERE id = ?')
          .get(input.id) as Record<string, unknown> | undefined)
      : undefined;
    const id = existingRow
      ? String(existingRow.id)
      : input.id || `ai-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existingRow ? String(existingRow.created_at) : now;

    let apiKeyEnc = existingRow ? String(existingRow.api_key_enc || '') : '';
    if (input.clearApiKey) {
      apiKeyEnc = '';
    } else if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
      apiKeyEnc = encryptSecret(input.apiKey);
    }

    if (input.isDefaultVision) {
      this.db
        .prepare('UPDATE ai_model_profiles SET is_default_vision = 0 WHERE id != ?')
        .run(id);
    }
    if (input.isDefaultTitle) {
      this.db
        .prepare('UPDATE ai_model_profiles SET is_default_title = 0 WHERE id != ?')
        .run(id);
    }

    this.db
      .prepare(`
        INSERT INTO ai_model_profiles (
          id, name, kind, base_url, api_key_enc, model, supports_vision,
          is_default_vision, is_default_title, extra_headers_json,
          temperature, max_tokens, timeout_ms, enabled,
          last_tested_at, last_test_ok, last_test_message, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          kind = excluded.kind,
          base_url = excluded.base_url,
          api_key_enc = excluded.api_key_enc,
          model = excluded.model,
          supports_vision = excluded.supports_vision,
          is_default_vision = excluded.is_default_vision,
          is_default_title = excluded.is_default_title,
          extra_headers_json = excluded.extra_headers_json,
          temperature = excluded.temperature,
          max_tokens = excluded.max_tokens,
          timeout_ms = excluded.timeout_ms,
          enabled = excluded.enabled,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        input.name.trim(),
        input.kind,
        input.baseUrl.trim().replace(/\/+$/, ''),
        apiKeyEnc,
        input.model.trim(),
        input.supportsVision ? 1 : 0,
        input.isDefaultVision ? 1 : 0,
        input.isDefaultTitle ? 1 : 0,
        JSON.stringify(input.extraHeaders || {}),
        Number.isFinite(Number(input.temperature)) ? Number(input.temperature) : 0.3,
        Number.isFinite(Number(input.maxTokens)) ? Number(input.maxTokens) : 1200,
        Number.isFinite(Number(input.timeoutMs)) ? Number(input.timeoutMs) : 30000,
        input.enabled === false ? 0 : 1,
        existingRow?.last_tested_at ? String(existingRow.last_tested_at) : null,
        existingRow?.last_test_ok !== undefined && existingRow?.last_test_ok !== null
          ? Number(existingRow.last_test_ok)
          : null,
        existingRow?.last_test_message
          ? String(existingRow.last_test_message)
          : null,
        createdAt,
        now,
      );

    return this.getAiProfile(id)!;
  }

  updateAiProfileTestResult(
    id: string,
    ok: boolean,
    message: string,
  ): AiModelProfile | null {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE ai_model_profiles
        SET last_tested_at = ?, last_test_ok = ?, last_test_message = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(now, ok ? 1 : 0, message, now, id);
    return this.getAiProfile(id);
  }

  deleteAiProfile(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM ai_model_profiles WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapAiProfile(r: Record<string, unknown>): AiModelProfile {
    const enc = String(r.api_key_enc || '');
    const decrypted = decryptSecret(enc);
    return {
      id: String(r.id),
      name: String(r.name),
      kind: (r.kind as AiModelProfile['kind']) || 'openai_compatible',
      baseUrl: String(r.base_url),
      model: String(r.model),
      supportsVision: Boolean(r.supports_vision),
      isDefaultVision: Boolean(r.is_default_vision),
      isDefaultTitle: Boolean(r.is_default_title),
      extraHeaders: safeJsonParse(r.extra_headers_json, {}),
      temperature: Number(r.temperature ?? 0.3),
      maxTokens: Number(r.max_tokens ?? 1200),
      timeoutMs: Number(r.timeout_ms ?? 30000),
      enabled: Boolean(r.enabled),
      hasApiKey: Boolean(decrypted),
      apiKeyMasked: decrypted ? maskSecret(decrypted) : '',
      lastTestedAt: r.last_tested_at ? String(r.last_tested_at) : null,
      lastTestOk:
        r.last_test_ok === null || r.last_test_ok === undefined
          ? null
          : Boolean(r.last_test_ok),
      lastTestMessage: r.last_test_message ? String(r.last_test_message) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Custom HTTP Connectors ====================
  listHttpConnectors(): CustomHttpConnector[] {
    const rows = this.db
      .prepare('SELECT * FROM custom_http_connectors ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapHttpConnector(r));
  }

  getHttpConnector(id: string): CustomHttpConnector | null {
    const row = this.db
      .prepare('SELECT * FROM custom_http_connectors WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapHttpConnector(row) : null;
  }

  getHttpConnectorSecret(id: string): string {
    const row = this.db
      .prepare('SELECT secret_enc FROM custom_http_connectors WHERE id = ?')
      .get(id) as { secret_enc?: string } | undefined;
    return decryptSecret(row?.secret_enc);
  }

  saveHttpConnector(input: CustomHttpConnectorInput): CustomHttpConnector {
    const now = new Date().toISOString();
    const existingRow = input.id
      ? (this.db
          .prepare('SELECT * FROM custom_http_connectors WHERE id = ?')
          .get(input.id) as Record<string, unknown> | undefined)
      : undefined;
    const id = existingRow
      ? String(existingRow.id)
      : input.id || `http-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existingRow ? String(existingRow.created_at) : now;

    let secretEnc = existingRow ? String(existingRow.secret_enc || '') : '';
    if (input.clearSecret) {
      secretEnc = '';
    } else if (input.secret !== undefined && input.secret.trim() !== '') {
      secretEnc = encryptSecret(input.secret);
    }

    this.db
      .prepare(`
        INSERT INTO custom_http_connectors (
          id, name, role, method, url, headers_json, auth_type, auth_header_name,
          secret_enc, body_template, response_mapping_json, enabled, timeout_ms,
          last_called_at, last_status_ok, last_message, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          role = excluded.role,
          method = excluded.method,
          url = excluded.url,
          headers_json = excluded.headers_json,
          auth_type = excluded.auth_type,
          auth_header_name = excluded.auth_header_name,
          secret_enc = excluded.secret_enc,
          body_template = excluded.body_template,
          response_mapping_json = excluded.response_mapping_json,
          enabled = excluded.enabled,
          timeout_ms = excluded.timeout_ms,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        input.name.trim(),
        input.role,
        input.method,
        input.url.trim(),
        JSON.stringify(input.headers || {}),
        input.authType || 'none',
        input.authHeaderName || 'X-API-Key',
        secretEnc,
        input.bodyTemplate ?? '',
        JSON.stringify(input.responseMapping || {}),
        input.enabled === false ? 0 : 1,
        Number.isFinite(Number(input.timeoutMs)) ? Number(input.timeoutMs) : 15000,
        existingRow?.last_called_at ? String(existingRow.last_called_at) : null,
        existingRow?.last_status_ok !== undefined &&
          existingRow?.last_status_ok !== null
          ? Number(existingRow.last_status_ok)
          : null,
        existingRow?.last_message ? String(existingRow.last_message) : null,
        createdAt,
        now,
      );

    return this.getHttpConnector(id)!;
  }

  updateHttpConnectorStatus(
    id: string,
    ok: boolean,
    message: string,
  ): CustomHttpConnector | null {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE custom_http_connectors
        SET last_called_at = ?, last_status_ok = ?, last_message = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(now, ok ? 1 : 0, message, now, id);
    return this.getHttpConnector(id);
  }

  deleteHttpConnector(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM custom_http_connectors WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  private mapHttpConnector(r: Record<string, unknown>): CustomHttpConnector {
    const decrypted = decryptSecret(String(r.secret_enc || ''));
    return {
      id: String(r.id),
      name: String(r.name),
      role: r.role as CustomHttpConnector['role'],
      method: r.method as CustomHttpConnector['method'],
      url: String(r.url),
      headers: safeJsonParse(r.headers_json, {}),
      authType: (r.auth_type as CustomHttpConnector['authType']) || 'none',
      authHeaderName: String(r.auth_header_name || 'X-API-Key'),
      hasSecret: Boolean(decrypted),
      secretMasked: decrypted ? maskSecret(decrypted) : '',
      bodyTemplate: String(r.body_template || ''),
      responseMapping: safeJsonParse(r.response_mapping_json, {}),
      enabled: Boolean(r.enabled),
      timeoutMs: Number(r.timeout_ms ?? 15000),
      lastCalledAt: r.last_called_at ? String(r.last_called_at) : null,
      lastStatusOk:
        r.last_status_ok === null || r.last_status_ok === undefined
          ? null
          : Boolean(r.last_status_ok),
      lastMessage: r.last_message ? String(r.last_message) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== ERP Connectors ====================
  listErpConnectors(): ErpConnectorConfig[] {
    const rows = this.db
      .prepare('SELECT * FROM erp_connectors ORDER BY id ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapErpConnector(r));
  }

  getErpConnector(id: string): ErpConnectorConfig | null {
    const row = this.db
      .prepare('SELECT * FROM erp_connectors WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapErpConnector(row) : null;
  }

  getErpConnectorSecrets(id: string): {
    appSecret: string;
    accessToken: string;
  } {
    const row = this.db
      .prepare('SELECT app_secret_enc, access_token_enc FROM erp_connectors WHERE id = ?')
      .get(id) as
      | { app_secret_enc?: string; access_token_enc?: string }
      | undefined;
    return {
      appSecret: decryptSecret(row?.app_secret_enc),
      accessToken: decryptSecret(row?.access_token_enc),
    };
  }

  saveErpConnector(input: ErpConnectorInput): ErpConnectorConfig {
    const now = new Date().toISOString();
    const existingRow = this.db
      .prepare('SELECT * FROM erp_connectors WHERE id = ? OR kind = ?')
      .get(input.id || '', input.kind) as Record<string, unknown> | undefined;
    const id = existingRow
      ? String(existingRow.id)
      : input.id || `erp-${input.kind}`;

    const appSecretEnc =
      input.appSecret && input.appSecret.trim()
        ? encryptSecret(input.appSecret)
        : String(existingRow?.app_secret_enc || '');
    const accessTokenEnc =
      input.accessToken && input.accessToken.trim()
        ? encryptSecret(input.accessToken)
        : String(existingRow?.access_token_enc || '');

    const hasCreds = Boolean(
      input.appKey.trim() && decryptSecret(appSecretEnc),
    );
    const statusNote = hasCreds
      ? input.enabled
        ? '凭证已配置并启用，可参与草稿与编码同步'
        : '凭证已保存（当前未启用）'
      : '骨架已就绪，请填入 App Key 与密钥后启用';

    this.db
      .prepare(`
        INSERT INTO erp_connectors (
          id, kind, name, endpoint, app_key, app_secret_enc, access_token_enc,
          shop_external_id, extra_config_json, enabled, status_note, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          endpoint = excluded.endpoint,
          app_key = excluded.app_key,
          app_secret_enc = excluded.app_secret_enc,
          access_token_enc = excluded.access_token_enc,
          shop_external_id = excluded.shop_external_id,
          extra_config_json = excluded.extra_config_json,
          enabled = excluded.enabled,
          status_note = excluded.status_note,
          updated_at = excluded.updated_at
      `)
      .run(
        id,
        input.kind,
        input.name.trim(),
        input.endpoint.trim(),
        input.appKey.trim(),
        appSecretEnc,
        accessTokenEnc,
        (input.shopExternalId || '').trim(),
        JSON.stringify(input.extraConfig || {}),
        input.enabled ? 1 : 0,
        statusNote,
        now,
      );

    return this.getErpConnector(id)!;
  }

  private mapErpConnector(r: Record<string, unknown>): ErpConnectorConfig {
    const appSecret = decryptSecret(String(r.app_secret_enc || ''));
    const accessToken = decryptSecret(String(r.access_token_enc || ''));
    return {
      id: String(r.id),
      kind: r.kind as ErpConnectorConfig['kind'],
      name: String(r.name),
      endpoint: String(r.endpoint),
      appKey: String(r.app_key || ''),
      hasAppSecret: Boolean(appSecret),
      appSecretMasked: appSecret ? maskSecret(appSecret) : '',
      hasAccessToken: Boolean(accessToken),
      accessTokenMasked: accessToken ? maskSecret(accessToken) : '',
      shopExternalId: String(r.shop_external_id || ''),
      extraConfig: safeJsonParse(r.extra_config_json, {}),
      enabled: Boolean(r.enabled),
      statusNote: String(r.status_note || ''),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== API Call Logs ====================
  appendApiCallLog(log: Omit<ApiCallLog, 'id' | 'createdAt'>): ApiCallLog {
    const id = `apilog-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO api_call_logs (
          id, category, target_name, method, url, status_code, ok,
          duration_ms, request_preview, response_preview, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        log.category,
        log.targetName,
        log.method,
        log.url,
        log.statusCode,
        log.ok ? 1 : 0,
        Math.max(0, Math.round(log.durationMs)),
        log.requestPreview.slice(0, 1200),
        log.responsePreview.slice(0, 1600),
        log.errorMessage ? log.errorMessage.slice(0, 600) : null,
        createdAt,
      );
    // 保留最近 300 条，防止数据库无限膨胀
    this.db
      .prepare(`
        DELETE FROM api_call_logs
        WHERE id NOT IN (
          SELECT id FROM api_call_logs ORDER BY created_at DESC LIMIT 300
        )
      `)
      .run();
    return { ...log, id, createdAt };
  }

  listApiCallLogs(limit = 80): ApiCallLog[] {
    const rows = this.db
      .prepare('SELECT * FROM api_call_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      category: r.category as ApiCallLog['category'],
      targetName: String(r.target_name),
      method: String(r.method),
      url: String(r.url),
      statusCode:
        r.status_code !== null && r.status_code !== undefined
          ? Number(r.status_code)
          : null,
      ok: Boolean(r.ok),
      durationMs: Number(r.duration_ms || 0),
      requestPreview: String(r.request_preview || ''),
      responsePreview: String(r.response_preview || ''),
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
    }));
  }

  clearApiCallLogs(): number {
    const res = this.db.prepare('DELETE FROM api_call_logs').run();
    return Number(res.changes || 0);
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
    return safeJsonParse(row.value_json, {
      throttleMinMs: 2500,
      throttleMaxMs: 5500,
      defaultHeadless: false,
    });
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

  getTitleRules(): TitleRulesConfig {
    const row = this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get('title_rules') as { value_json: string } | undefined;
    if (!row) return { ...DEFAULT_TITLE_RULES };
    const parsed = safeJsonParse<Partial<TitleRulesConfig>>(row.value_json, {});
    return {
      hotKeywords: Array.isArray(parsed.hotKeywords)
        ? parsed.hotKeywords
        : DEFAULT_TITLE_RULES.hotKeywords,
      bannedWords: Array.isArray(parsed.bannedWords)
        ? parsed.bannedWords
        : DEFAULT_TITLE_RULES.bannedWords,
      brandPrefixRequired:
        parsed.brandPrefixRequired !== undefined
          ? Boolean(parsed.brandPrefixRequired)
          : DEFAULT_TITLE_RULES.brandPrefixRequired,
      maxUnits:
        Number.isFinite(Number(parsed.maxUnits)) && Number(parsed.maxUnits) >= 20
          ? Number(parsed.maxUnits)
          : 60,
      customPrompt:
        typeof parsed.customPrompt === 'string'
          ? parsed.customPrompt
          : DEFAULT_TITLE_RULES.customPrompt,
    };
  }

  saveTitleRules(rules: TitleRulesConfig): TitleRulesConfig {
    const normalized: TitleRulesConfig = {
      hotKeywords: Array.from(
        new Set(rules.hotKeywords.map((w) => w.trim()).filter(Boolean)),
      ),
      bannedWords: Array.from(
        new Set(rules.bannedWords.map((w) => w.trim()).filter(Boolean)),
      ),
      brandPrefixRequired: Boolean(rules.brandPrefixRequired),
      maxUnits: Math.max(20, Math.min(120, Math.floor(rules.maxUnits || 60))),
      customPrompt: rules.customPrompt.trim(),
    };
    this.db
      .prepare(`
        INSERT INTO app_settings (key, value_json) VALUES ('title_rules', ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
      `)
      .run(JSON.stringify(normalized));
    return normalized;
  }

  private getRawLocalRestApiRecord(): {
    enabled: boolean;
    bindHost: '127.0.0.1' | '0.0.0.0';
    requireToken: boolean;
    tokenEnc: string;
    allowedOrigins: string[];
  } {
    const row = this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get('local_rest_api') as { value_json: string } | undefined;
    if (!row) {
      const token = `pdd_local_${crypto.randomBytes(18).toString('hex')}`;
      return {
        enabled: true,
        bindHost: '127.0.0.1',
        requireToken: true,
        tokenEnc: encryptSecret(token),
        allowedOrigins: ['http://localhost:3456', 'http://127.0.0.1:3456'],
      };
    }
    return safeJsonParse(row.value_json, {
      enabled: true,
      bindHost: '127.0.0.1' as const,
      requireToken: true,
      tokenEnc: '',
      allowedOrigins: [],
    });
  }

  getLocalRestApiConfig(): LocalRestApiConfig {
    const raw = this.getRawLocalRestApiRecord();
    const token = decryptSecret(raw.tokenEnc);
    return {
      enabled: Boolean(raw.enabled),
      bindHost: raw.bindHost === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
      requireToken: Boolean(raw.requireToken),
      hasToken: Boolean(token),
      tokenMasked: token ? maskSecret(token) : '',
      allowedOrigins: Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins : [],
    };
  }

  getLocalRestApiToken(): string {
    return decryptSecret(this.getRawLocalRestApiRecord().tokenEnc);
  }

  saveLocalRestApiConfig(
    patch: Partial<{
      enabled: boolean;
      bindHost: '127.0.0.1' | '0.0.0.0';
      requireToken: boolean;
      allowedOrigins: string[];
      regenerateToken: boolean;
    }>,
  ): { config: LocalRestApiConfig; plainToken?: string } {
    const current = this.getRawLocalRestApiRecord();
    let plainToken: string | undefined;
    let tokenEnc = current.tokenEnc;

    if (patch.regenerateToken || !decryptSecret(tokenEnc)) {
      plainToken = `pdd_local_${crypto.randomBytes(18).toString('hex')}`;
      tokenEnc = encryptSecret(plainToken);
    }

    const next = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      bindHost:
        patch.bindHost === '0.0.0.0' || patch.bindHost === '127.0.0.1'
          ? patch.bindHost
          : current.bindHost,
      requireToken:
        patch.requireToken !== undefined
          ? Boolean(patch.requireToken)
          : current.requireToken,
      tokenEnc,
      allowedOrigins: Array.isArray(patch.allowedOrigins)
        ? patch.allowedOrigins.map((s) => s.trim()).filter(Boolean)
        : current.allowedOrigins,
    };

    this.db
      .prepare(`
        INSERT INTO app_settings (key, value_json) VALUES ('local_rest_api', ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
      `)
      .run(JSON.stringify(next));

    return {
      config: this.getLocalRestApiConfig(),
      ...(plainToken ? { plainToken } : {}),
    };
  }
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
