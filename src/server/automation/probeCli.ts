import { getDb, Repository } from '../db/database.js';
import { loadSelectorConfig } from '../services/selectorStore.js';
import { probePublishPageDom } from './pddAdapter.js';
import { browserManager } from './browserManager.js';

async function main() {
  const repo = new Repository(getDb());
  const shops = repo.listShops();
  const shopId = process.argv[2] || shops[0]?.id;
  const shop = shops.find((s) => s.id === shopId);
  if (!shop) {
    console.error('未找到店铺记录');
    process.exit(1);
  }
  const cfg = loadSelectorConfig();
  const url = process.argv[3] || cfg.publishUrl;
  console.log(`正在探测店铺「${shop.name}」页面元素: ${url}`);
  const result = await probePublishPageDom(shop, url);
  console.log(`当前页面: ${result.title} (${result.url})`);
  console.table(result.elements.slice(0, 40));
  await browserManager.closeAll();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
