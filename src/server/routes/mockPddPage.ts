import express from 'express';

/**
 * 提供本地仿真“拼多多发布新商品页”演练环境。
 * 供未登录真实拼多多店铺前，完整端到端验证 Playwright 自动填表、图片上传、双规格生成与保存草稿链路。
 */
export function createMockPddRouter(): express.Router {
  const router = express.Router();

  router.get('/goods_add', (req, res) => {
    const simulateCaptcha = req.query.captcha === '1';
    res.type('html').send(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>拼多多商家后台 - 发布新商品（本地演练页面）</title>
  <style>
    body { font-family: "Microsoft YaHei", sans-serif; background: #f5f7fa; margin: 0; padding: 24px; color: #1f2937; }
    .card { max-width: 960px; margin: 0 auto 18px; background: #fff; border-radius: 12px; padding: 20px 24px; box-shadow: 0 1px 4px rgba(0,0,0,.06); }
    h1 { font-size: 20px; margin: 0 0 8px; }
    .badge { display: inline-block; background: #fff7ed; color: #c2410c; padding: 3px 10px; border-radius: 999px; font-size: 12px; border: 1px solid #fed7aa; }
    label { display: block; font-size: 13px; font-weight: 600; margin: 14px 0 6px; }
    input[type="text"], textarea, select { width: 100%; box-sizing: border-box; padding: 9px 12px; border: 1px solid #d1d5db; border-radius: 8px; font-size: 14px; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    button { background: #e02e24; color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-size: 14px; font-weight: 600; cursor: pointer; }
    button.secondary { background: #374151; }
    .preview-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .preview-item { font-size: 12px; background: #f3f4f6; padding: 4px 8px; border-radius: 6px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
    th, td { border: 1px solid #e5e7eb; padding: 6px 8px; text-align: left; }
    th { background: #f9fafb; }
    .toast { display: none; position: fixed; top: 20px; right: 20px; background: #16a34a; color: #fff; padding: 12px 20px; border-radius: 10px; font-weight: 600; box-shadow: 0 10px 20px rgba(0,0,0,.15); }
    .captcha-box { background: #fef2f2; border: 1px solid #fecaca; padding: 14px; border-radius: 8px; margin-bottom: 16px; color: #991b1b; }
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h1>发布新商品（本地仿真拼多多演练页）</h1>
        <span class="mall-name badge">测试店铺：拼多多主力手机壳店</span>
      </div>
      <a href="/mock-pdd/goods_list" style="font-size:13px;color:#2563eb;">商品列表</a>
    </div>
  </div>

  ${
    simulateCaptcha
      ? `<div class="card captcha-box"><strong>安全验证：请拖动滑块</strong>（此区域用于测试遇到风控验证时自动暂停队列并唤起浏览器置前）</div>`
      : ''
  }

  <div class="card">
    <label>1. 类目选择</label>
    <div style="display:flex;gap:10px;">
      <input type="text" placeholder="搜索商品类目" value="" />
      <button type="button" class="secondary" onclick="document.getElementById('cat-status').textContent='已确认类目：3C数码配件 > 手机配件 > 手机保护套/壳'">确认发布该类商品</button>
    </div>
    <div id="cat-status" style="font-size:12px;color:#059669;margin-top:6px;"></div>

    <label>2. 商品标题</label>
    <input type="text" placeholder="请输入商品标题" />

    <div class="row">
      <div>
        <label>适用手机品牌</label>
        <input type="text" data-attr-key="适用手机品牌" />
      </div>
      <div>
        <label>材质</label>
        <input type="text" data-attr-key="材质" />
      </div>
      <div>
        <label>保护套质地</label>
        <input type="text" data-attr-key="保护套质地" />
      </div>
      <div>
        <label>款式</label>
        <select data-attr-key="款式">
          <option value="">请选择</option>
          <option value="全包">全包</option>
          <option value="半包">半包</option>
          <option value="支架款">支架款</option>
          <option value="磁吸款">磁吸款</option>
          <option value="保护壳">保护壳</option>
        </select>
      </div>
      <div>
        <label>风格</label>
        <input type="text" data-attr-key="风格" />
      </div>
      <div>
        <label>流行元素</label>
        <input type="text" data-attr-key="流行元素" />
      </div>
      <div>
        <label>功能</label>
        <input type="text" data-attr-key="功能" />
      </div>
      <div>
        <label>是否支持磁吸</label>
        <input type="text" data-attr-key="是否支持磁吸" />
      </div>
    </div>

    <div class="carousel">
      <label>3. 商品轮播主图</label>
      <input type="file" accept="image/*" multiple onchange="renderFiles(this, 'main-preview')" />
      <div id="main-preview" class="preview-list"></div>
    </div>

    <label>4. 双规格与 SKU 矩阵（款式 × 适用机型）</label>
    <div style="display:flex;gap:8px;align-items:center;">
      <textarea id="mock-pdd-sku-json" rows="2" placeholder="自动化注入 SKU JSON"></textarea>
      <button type="button" id="mock-pdd-apply-sku-btn" class="secondary" onclick="applySkuJson()">添加规格</button>
    </div>
    <div id="sku-table-wrap"></div>

    <div class="detail">
      <label>5. 商品详情图</label>
      <input type="file" accept="image/*" multiple onchange="renderFiles(this, 'detail-preview')" />
      <div id="detail-preview" class="preview-list"></div>
    </div>

    <div class="freight">
      <label>6. 运费模板</label>
      <select role="combobox">
        <option value="全国包邮模板">全国包邮模板</option>
        <option value="偏远地区补差模板">偏远地区补差模板</option>
      </select>
    </div>

    <div style="margin-top:24px;display:flex;gap:12px;">
      <button type="button" onclick="saveDraft()">保存草稿</button>
    </div>
  </div>

  <div id="draft-toast" class="toast">保存草稿成功</div>

  <script>
    function renderFiles(input, targetId) {
      const box = document.getElementById(targetId);
      box.innerHTML = '';
      for (const f of input.files) {
        const div = document.createElement('div');
        div.className = 'preview-item';
        div.textContent = f.name + ' (' + Math.round(f.size / 1024) + 'KB)';
        box.appendChild(div);
      }
    }

    function applySkuJson() {
      const raw = document.getElementById('mock-pdd-sku-json').value;
      if (!raw) return;
      const data = JSON.parse(raw);
      const wrap = document.getElementById('sku-table-wrap');
      const rows = data.skus.slice(0, 30).map(s =>
        '<tr><td>' + s.variantName + '</td><td>' + s.modelName + '</td><td>¥' + s.groupPrice + '</td><td>¥' + s.singlePrice + '</td><td>¥' + (s.marketPrice || '') + '</td><td>' + s.stock + '</td><td>' + s.skuCode + '</td></tr>'
      ).join('');
      wrap.innerHTML = '<div style="font-size:12px;color:#059669;margin-top:8px;">已生成 ' + data.variants.length + ' 款式 / ' + data.skus.length + ' 条 SKU（下方展示前30条）</div>' +
        '<table><thead><tr><th>款式</th><th>适用机型</th><th>团购价</th><th>单买价</th><th>市场参考价</th><th>库存</th><th>商家编码</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }

    function saveDraft() {
      const toast = document.getElementById('draft-toast');
      toast.style.display = 'block';
      history.replaceState(null, '', '/mock-pdd/goods_add?saved=1&id=' + Date.now());
    }
  </script>
</body>
</html>`);
  });

  router.get('/goods_list', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>演练店铺商品列表</title></head>
<body>
  <div class="mall-name">测试店铺：拼多多主力手机壳店</div>
  <a href="/mock-pdd/goods_add">发布新商品</a>
</body>
</html>`);
  });

  return router;
}
