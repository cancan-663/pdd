import fs from 'node:fs';
import { SELECTORS_PATH } from '../paths.js';
import type { PddSelectorConfig } from '../../shared/types.js';

export function getDefaultSelectorConfig(): PddSelectorConfig {
  return {
    version: '1.0.0',
    publishUrl: 'https://mms.pinduoduo.com/goods/goods_add',
    loginUrl: 'https://mms.pinduoduo.com/login/',
    goodsListUrl: 'https://mms.pinduoduo.com/goods/goods_list',
    updatedAt: new Date().toISOString(),
    fields: [
      {
        key: 'login_indicator',
        label: '已登录态标志',
        description: '用于判定当前店铺后台是否保持有效登录',
        actionType: 'custom',
        required: true,
        selectors: [
          '[class*="mall-name"]',
          '[class*="shop-name"]',
          'a[href*="goods_list"]',
          'text=发布新商品',
        ],
      },
      {
        key: 'captcha_indicator',
        label: '验证码/风控弹窗标志',
        description: '命中时立刻暂停队列并置前浏览器等待人工完成验证',
        actionType: 'custom',
        required: false,
        selectors: [
          'iframe[src*="captcha"]',
          '[class*="captcha"]',
          '[class*="verify-modal"]',
          'text=请拖动滑块',
          'text=安全验证',
        ],
      },
      {
        key: 'category_search_input',
        label: '类目搜索框',
        description: '发布前选择类目时的搜索输入框',
        actionType: 'input',
        required: true,
        selectors: [
          'input[placeholder*="类目"]',
          'input[placeholder*="搜索商品类目"]',
          'input[placeholder*="请输入关键字"]',
        ],
      },
      {
        key: 'category_confirm_btn',
        label: '确认类目并发布按钮',
        description: '选中类目后点击进入商品详情编辑页',
        actionType: 'click',
        required: true,
        selectors: [
          'button:has-text("确认发布该类商品")',
          'button:has-text("下一步")',
          'button:has-text("创建商品")',
        ],
      },
      {
        key: 'title_input',
        label: '商品标题输入框',
        description: '填写自动拼接并微调后的手机壳商品标题',
        actionType: 'input',
        required: true,
        selectors: [
          'input[placeholder*="商品标题"]',
          'input[placeholder*="请输入商品标题"]',
          'textarea[placeholder*="标题"]',
          '[data-testid="goods-title"] input',
        ],
      },
      {
        key: 'main_image_upload',
        label: '轮播主图上传控件',
        description: '支持多图上传的 file input（匹配商品轮播图区域）',
        actionType: 'upload',
        required: true,
        selectors: [
          '[class*="carousel"] input[type="file"]',
          '[class*="main-pic"] input[type="file"]',
          '[class*="goods-img"] input[type="file"]',
          'input[type="file"][accept*="image"]',
        ],
      },
      {
        key: 'spec_add_btn',
        label: '添加规格按钮',
        description: '点击新增第一规格（款式/颜色）或第二规格（适用机型）',
        actionType: 'click',
        required: true,
        selectors: [
          'button:has-text("添加规格")',
          'span:has-text("添加规格")',
          '[class*="add-spec"]',
        ],
      },
      {
        key: 'detail_image_upload',
        label: '详情图上传控件',
        description: '商品详情页图片上传 input',
        actionType: 'upload',
        required: true,
        selectors: [
          '[class*="detail"] input[type="file"]',
          '[class*="desc"] input[type="file"]',
        ],
      },
      {
        key: 'shipping_template_select',
        label: '运费模板下拉框',
        description: '选择模板内配置好的运费模板名称',
        actionType: 'select_text',
        required: true,
        selectors: [
          '[class*="freight"] [role="combobox"]',
          '[placeholder*="运费模板"]',
          'text=运费模板 >> .. >> input',
        ],
      },
      {
        key: 'save_draft_btn',
        label: '保存草稿按钮',
        description: '完成填写后点击存入拼多多草稿箱',
        actionType: 'click',
        required: true,
        selectors: [
          'button:has-text("保存草稿")',
          'button:has-text("存草稿")',
          'button:has-text("暂存草稿")',
        ],
      },
      {
        key: 'draft_saved_toast',
        label: '草稿保存成功提示',
        description: '确认草稿保存成功的反馈文案或跳转特征',
        actionType: 'custom',
        required: false,
        selectors: [
          'text=保存草稿成功',
          'text=草稿保存成功',
          'text=已保存至草稿箱',
        ],
      },
    ],
  };
}

export function loadSelectorConfig(): PddSelectorConfig {
  try {
    if (fs.existsSync(SELECTORS_PATH)) {
      const raw = fs.readFileSync(SELECTORS_PATH, 'utf8');
      return JSON.parse(raw) as PddSelectorConfig;
    }
  } catch {
    // 配置文件损坏时回退到默认配置
  }
  const defaults = getDefaultSelectorConfig();
  saveSelectorConfig(defaults);
  return defaults;
}

export function saveSelectorConfig(config: PddSelectorConfig): PddSelectorConfig {
  const next: PddSelectorConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(SELECTORS_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
