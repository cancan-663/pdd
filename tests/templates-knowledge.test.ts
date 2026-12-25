import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createIsolatedDb, Repository } from '../src/server/db/database.js';
import {
  applyColorTemplateToVariants,
  applyPriceEndingRule,
  applyTemplateToProduct,
  buildSkuMatrix,
  computeBaseGroupPrice,
  filterAiAttributesForEmptySlots,
  resolveEffectiveAttributesAndLogistics,
} from '../src/server/services/skuGenerator.js';
import {
  createProductsFromKnowledgeItems,
  extractAttributeTemplateFromKnowledge,
  extractColorTemplateFromKnowledge,
  extractPriceTemplateFromKnowledge,
  extractTextFromDocx,
  generateSampleKnowledgeMaterials,
  importKnowledgeFolder,
  searchRelevantKnowledge,
} from '../src/server/services/knowledgeBase.js';
import { recognizePhoneCase } from '../src/server/services/caseRecognizer.js';
import type { ProductVariant } from '../src/shared/types.js';

/**
 * 构造一个最小合法 .docx（ZIP Store/Deflate 封装 word/document.xml）供零依赖解析测试。
 */
function buildMinimalDocxBuffer(xmlBody: string): Buffer {
  const fileName = Buffer.from('word/document.xml', 'utf8');
  const rawXml = Buffer.from(xmlBody, 'utf8');
  const deflated = zlib.deflateRawSync(rawXml);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0); // local file header sig
  localHeader.writeUInt16LE(20, 4); // version
  localHeader.writeUInt16LE(0, 6); // flags
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt32LE(deflated.length, 18); // compressed size
  localHeader.writeUInt32LE(rawXml.length, 22); // uncompressed size
  localHeader.writeUInt16LE(fileName.length, 26); // name length
  localHeader.writeUInt16LE(0, 28); // extra length

  return Buffer.concat([localHeader, fileName, deflated]);
}

describe('三大独立子模板（属性/颜色/价格）核心引擎测试', () => {
  it('预置三大子模板并支持 CRUD、与总模板组合绑定以及删除安全解绑', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);

    const attrTpls = repo.listAttributeTemplates();
    const colorTpls = repo.listColorTemplates();
    const priceTpls = repo.listPriceTemplates();
    const caseTpls = repo.listTemplates();

    expect(attrTpls.length).toBeGreaterThanOrEqual(3);
    expect(colorTpls.length).toBeGreaterThanOrEqual(3);
    expect(priceTpls.length).toBeGreaterThanOrEqual(3);
    expect(caseTpls[0].attributeTemplateId).toBeTruthy();
    expect(caseTpls[0].colorTemplateId).toBeTruthy();
    expect(caseTpls[0].priceTemplateId).toBeTruthy();

    // 删除某个子模板时自动解绑总模板外键
    const targetAttrId = caseTpls[0].attributeTemplateId!;
    expect(repo.deleteAttributeTemplate(targetAttrId)).toBe(true);
    const refreshedCase = repo.getTemplate(caseTpls[0].id)!;
    expect(refreshedCase.attributeTemplateId).toBeNull();

    db.close();
  });

  it('产品颜色模板：支持别名匹配已有 SKU 图、三种应用模式、附加版本裂变与防重复加价', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tpl = repo.listTemplates()[0];
    const allModels = repo.listDeviceModels();

    const colorTpl = repo.saveColorTemplate({
      name: '测试双色+磁吸裂变色板',
      description: '',
      defaultApplyMode: 'match_existing',
      items: [
        {
          id: 'c1',
          name: '暗夜黑',
          aliases: ['黑', '曜石黑'],
          code: 'BLK',
          hexColor: '#111111',
          priceDelta: 0,
          defaultImagePath: null,
          enabled: true,
          sortOrder: 10,
        },
        {
          id: 'c2',
          name: '奶油白',
          aliases: ['白', '奶白'],
          code: 'WHT',
          hexColor: '#fafafa',
          priceDelta: 1,
          defaultImagePath: null,
          enabled: true,
          sortOrder: 20,
        },
      ],
      addons: [
        {
          id: 'a1',
          name: '单壳',
          codeSuffix: '',
          priceDelta: 0,
          joinSeparator: '-',
          enabled: true,
        },
        {
          id: 'a2',
          name: '磁吸款',
          codeSuffix: 'MAG',
          priceDelta: 5,
          joinSeparator: '+',
          enabled: true,
        },
      ],
    });

    // 现有商品只有 1 张 SKU 图，文件名是别名 "曜石黑"
    const existingVariants: ProductVariant[] = [
      {
        id: 'v-raw-1',
        name: '曜石黑',
        code: 'RAW1',
        imageId: 'img-1',
        imagePath: '/tmp/black.jpg',
        priceDelta: 0,
        enabled: true,
      },
    ];

    // 模式 1：match_existing（匹配到暗夜黑，并展开 2 个版本，保留原实拍图）
    const matchedOnly = applyColorTemplateToVariants({
      existingVariants,
      colorTemplate: colorTpl,
      mode: 'match_existing',
    });
    expect(matchedOnly.length).toBe(2);
    expect(matchedOnly.map((v) => v.name)).toEqual(['暗夜黑-单壳', '暗夜黑+磁吸款']);
    expect(matchedOnly[0].imagePath).toBe('/tmp/black.jpg');
    expect(matchedOnly[1].priceDelta).toBe(5);

    // 模式 2：match_and_fill（补齐缺失的奶油白并展开 2×2=4 项）
    const filled = applyColorTemplateToVariants({
      existingVariants,
      colorTemplate: colorTpl,
      mode: 'match_and_fill',
      fallbackImagePath: '/tmp/cover.jpg',
    });
    expect(filled.length).toBe(4);
    expect(filled.some((v) => v.name === '奶油白+磁吸款' && v.priceDelta === 6)).toBe(true);

    // 结合价格模板（同样含「磁吸 +5」关键词）验证防重复加价：磁吸款应只加 1 次 +5，而非 +10
    const priceTpl = repo.savePriceTemplate({
      name: '测试固定价+磁吸防重',
      description: '',
      pricingMode: 'fixed_base',
      baseGroupPrice: 16,
      defaultCostPrice: 5,
      shippingCost: 2,
      costFormulaType: 'multiplier',
      markupMultiplier: 2,
      fixedProfit: 0,
      targetMarginRate: 0.35,
      platformFeeRate: 0.05,
      singlePriceMode: 'fixed_add',
      singlePriceValue: 5,
      marketPriceMode: 'multiplier',
      marketPriceValue: 2,
      useModelDefaultDelta: false,
      modelTierRules: [],
      variantPriceRules: [{ keyword: '磁吸', priceDelta: 5, codeSuffix: 'MAG' }],
      endingRule: 'none',
      defaultStock: 500,
    });

    const matrix = buildSkuMatrix({
      styleCode: 'T01',
      template: tpl,
      priceTemplate: priceTpl,
      allModels,
      variants: matchedOnly,
      resetVariantRules: true,
    });

    const stdSku = matrix.skus.find((s) => s.variantName === '暗夜黑-单壳')!;
    const magSku = matrix.skus.find((s) => s.variantName === '暗夜黑+磁吸款')!;
    expect(stdSku.groupPrice).toBe(16);
    expect(magSku.groupPrice).toBe(21); // 16 + 5（不会重复变成 26）
    expect(magSku.singlePrice).toBe(26);
    expect(magSku.marketPrice).toBe(42);
    expect(magSku.stock).toBe(500);

    db.close();
  });

  it('价格模板：支持成本毛利公式反推、机型分级加价与心理尾数取整', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tpl = repo.listTemplates()[0];
    const allModels = repo.listDeviceModels();

    const costPriceTpl = repo.savePriceTemplate({
      name: '成本毛利反推测试',
      description: '',
      pricingMode: 'cost_formula',
      baseGroupPrice: 19.9,
      defaultCostPrice: 6,
      shippingCost: 2.5,
      costFormulaType: 'margin',
      markupMultiplier: 2,
      fixedProfit: 1,
      targetMarginRate: 0.4,
      platformFeeRate: 0.1, // denom = 0.5 -> (6 + 2.5)/0.5 + 1 = 18
      singlePriceMode: 'fixed_add',
      singlePriceValue: 6,
      marketPriceMode: 'multiplier',
      marketPriceValue: 2.2,
      useModelDefaultDelta: false,
      modelTierRules: [{ keyword: 'Pro Max', priceDelta: 2 }],
      variantPriceRules: [],
      endingRule: 'dot8',
      defaultStock: 300,
    });

    const computedBase = computeBaseGroupPrice({
      template: tpl,
      priceTemplate: costPriceTpl,
      costPrice: 6,
    });
    expect(computedBase).toBe(18);
    expect(applyPriceEndingRule(18, 'dot8')).toBe(18.8);
    expect(applyPriceEndingRule(18.2, 'dot9')).toBe(18.9);

    const matrix = buildSkuMatrix({
      styleCode: 'COST1',
      template: tpl,
      priceTemplate: costPriceTpl,
      allModels,
      variants: [
        {
          id: 'v1',
          name: '纯黑',
          code: 'BLK',
          imageId: null,
          imagePath: null,
          priceDelta: 0,
          enabled: true,
        },
      ],
      costPrice: 6,
    });

    const pmSku = matrix.skus.find((s) => s.modelName.includes('Pro Max'))!;
    const stdModelSku = matrix.skus.find((s) => s.modelName === 'iPhone 16')!;
    expect(stdModelSku.groupPrice).toBe(18.8);
    expect(pmSku.groupPrice).toBe(20.8); // 18 + 2 -> .8
    expect(pmSku.marketPrice).toBeGreaterThan(pmSku.singlePrice);

    db.close();
  });

  it('属性分层合并优先级：总模板 -> 属性模板 -> AI 仅补空项 -> 单款手工覆写最高优先', () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tpl = repo.listTemplates()[0];
    const attrTpl = repo.saveAttributeTemplate({
      name: '专用属性模板',
      description: '',
      brandHint: '苹果',
      fields: [
        { key: '材质', value: '液态硅胶全包', required: true, inputType: 'select' },
        { key: '款式', value: '全包', required: true, inputType: 'select' },
      ],
      shippingTemplate: '顺丰包邮特快',
    });

    // AI 尝试覆盖已存在的「材质」，并提供一个模板没有的「防滑等级」
    const aiSuggested = { 材质: 'AI瞎猜材质', 防滑等级: '高防滑' };
    const filteredForProduct = filterAiAttributesForEmptySlots({
      template: tpl,
      attributeTemplate: attrTpl,
      aiSuggestedAttributes: aiSuggested,
    });
    expect(filteredForProduct['材质']).toBeUndefined();
    expect(filteredForProduct['防滑等级']).toBe('高防滑');

    const effective = resolveEffectiveAttributesAndLogistics({
      template: tpl,
      attributeTemplate: attrTpl,
      aiSuggestedAttributes: aiSuggested,
      productAttributesOverride: { 款式: '手工指定支架款' },
    });
    expect(effective.attributes['材质']).toBe('液态硅胶全包'); // 属性模板赢过总模板与 AI
    expect(effective.attributes['防滑等级']).toBe('高防滑'); // AI 补了空项
    expect(effective.attributes['款式']).toBe('手工指定支架款'); // 手工覆写最高优先
    expect(effective.shippingTemplate).toBe('顺丰包邮特快');

    db.close();
  });
});

describe('手机壳知识库文件夹导入、RAG 检索与一键转上架/沉淀模板测试', () => {
  it('递归导入混合资料文件夹（Excel + Markdown + 图片目录 + Docx），并验证 RAG 识别增强、转商品与提取三模板', async () => {
    const db = createIsolatedDb(':memory:');
    const repo = new Repository(db);
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdd-kb-test-'));

    try {
      await generateSampleKnowledgeMaterials(tmpRoot);

      // 额外写入一个最小 .docx 测试零依赖 Word 文本解析
      const docxPath = path.join(tmpRoot, 'SUP-905_芳纶凯夫拉超薄壳.docx');
      fs.writeFileSync(
        docxPath,
        buildMinimalDocxBuffer(
          `<w:document><w:body><w:p><w:t>款号: SUP-905</w:t></w:p><w:p><w:t>适用机型: iPhone 16 Pro Max / iPhone 17 Pro Max</w:t></w:p><w:p><w:t>材质: 凯夫拉碳纤</w:t></w:p><w:p><w:t>拿货价: 18.5</w:t></w:p><w:p><w:t>建议拼单价: 49.9</w:t></w:p></w:body></w:document>`,
        ),
      );
      expect(extractTextFromDocx(docxPath)).toContain('SUP-905');

      const imported = await importKnowledgeFolder({
        repo,
        rootDir: tmpRoot,
        name: '测试手机壳总资料库',
      });

      expect(imported.summary.spreadsheets).toBe(1);
      expect(imported.summary.documents).toBe(2); // md + docx
      expect(imported.summary.productFolders).toBe(1);
      expect(imported.items.length).toBeGreaterThanOrEqual(5);

      const sup901 = imported.items.find((i) => i.styleCode === 'SUP-901')!;
      expect(sup901).toBeTruthy();
      expect(sup901.costPrice).toBe(5.8);
      expect(sup901.suggestedPrice).toBe(18.8);
      expect(sup901.colors.length).toBeGreaterThanOrEqual(4);

      const sup905 = imported.items.find((i) => i.styleCode === 'SUP-905')!;
      expect(sup905).toBeTruthy();
      expect(sup905.costPrice).toBe(18.5);
      expect(sup905.material).toContain('凯夫拉');

      // 1) RAG 检索与识图增强
      const rag = searchRelevantKnowledge({
        repo,
        styleCode: 'SUP-901',
        queryText: '冰感液态硅胶磁吸',
      });
      expect(rag.items[0].styleCode).toBe('SUP-901');

      const rec = await recognizePhoneCase({
        repo,
        input: {
          styleCode: 'SUP-901',
          text: 'SUP-901 苹果手机壳',
        },
      });
      expect((rec.knowledgeRefs || []).length).toBeGreaterThan(0);
      expect(rec.suggestedCostPrice).toBe(5.8);
      expect(rec.material).toContain('液态硅胶');

      // 2) 一键将知识库条目转成待上架商品
      const converted = await createProductsFromKnowledgeItems({
        repo,
        itemIds: [sup901.id],
      });
      expect(converted.length).toBe(1);
      expect(converted[0].styleCode).toBe('SUP-901');
      expect(converted[0].costPrice).toBe(5.8);
      expect(converted[0].skus.length).toBeGreaterThan(0);
      expect((converted[0].knowledgeRefs || []).length).toBe(1);

      // 3) 一键从知识库沉淀三大模板
      const extractedAttr = extractAttributeTemplateFromKnowledge({
        repo,
        itemIds: [sup901.id],
      });
      expect(extractedAttr.fields.length).toBeGreaterThan(0);

      const extractedColor = extractColorTemplateFromKnowledge({
        repo,
        itemIds: [sup901.id],
      });
      expect(extractedColor.items.length).toBeGreaterThanOrEqual(4);

      const extractedPrice = extractPriceTemplateFromKnowledge({
        repo,
        itemIds: [sup901.id],
      });
      expect(extractedPrice.pricingMode).toBe('cost_formula');
      expect(extractedPrice.defaultCostPrice).toBe(5.8);

      // 4) 验证对商品独立切换价格模板（使用 applyTemplateToProduct）
      const repriced = applyTemplateToProduct({
        product: { ...converted[0], baseGroupPrice: null },
        template: repo.listTemplates()[0],
        priceTemplate: extractedPrice,
        allModels: repo.listDeviceModels(),
        preserveCustomTitle: true,
      });
      expect(repriced.priceTemplateId).toBe(extractedPrice.id);
      expect(repriced.skus.every((s) => (s.marketPrice || 0) > s.singlePrice)).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
      db.close();
    }
  });
});
