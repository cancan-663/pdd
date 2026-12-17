import fs from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright';
import type { BrowserChannel, Shop } from '../../shared/types.js';

interface ManagedContext {
  context: BrowserContext;
  headless: boolean;
  channel: BrowserChannel;
}

/**
 * 管理多个拼多多店铺的独立持久化 BrowserContext。
 * 同一个店铺（同一 profileDir）严格复用或切换单一实例，防止锁冲突。
 */
class BrowserManager {
  private contexts = new Map<string, ManagedContext>();
  private locks = new Map<string, Promise<unknown>>();

  async withShopLock<T>(shopId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(shopId) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      shopId,
      next.catch(() => undefined),
    );
    return next;
  }

  async getOrLaunchContext(
    shop: Shop,
    options: { headless: boolean },
  ): Promise<BrowserContext> {
    const existing = this.contexts.get(shop.id);
    if (existing) {
      // 如果要求的无头/有头模式与浏览器通道一致且上下文仍活跃，直接复用
      let alive = false;
      try {
        existing.context.pages();
        const browser = existing.context.browser();
        alive = browser ? browser.isConnected() : true;
      } catch {
        alive = false;
      }
      if (
        alive &&
        existing.headless === options.headless &&
        existing.channel === shop.browserChannel
      ) {
        return existing.context;
      }
      await this.closeContext(shop.id);
    }

    fs.mkdirSync(shop.profileDir, { recursive: true });

    const launchOptions: Parameters<typeof chromium.launchPersistentContext>[1] = {
      headless: options.headless,
      timeout: 30000,
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-default-browser-check',
        '--disable-gpu',
      ],
    };

    if (shop.browserChannel === 'msedge' || shop.browserChannel === 'chrome') {
      launchOptions.channel = shop.browserChannel;
    }

    let context: BrowserContext;
    try {
      context = await chromium.launchPersistentContext(
        shop.profileDir,
        launchOptions,
      );
    } catch (err) {
      // 如果指定 Edge/Chrome 通道失败（例如系统进程锁死或策略阻拦），自动回退到 Playwright 内置 Chromium
      if (launchOptions.channel) {
        delete launchOptions.channel;
        context = await chromium.launchPersistentContext(
          shop.profileDir,
          launchOptions,
        );
      } else {
        throw err;
      }
    }

    context.on('close', () => {
      const current = this.contexts.get(shop.id);
      if (current?.context === context) {
        this.contexts.delete(shop.id);
      }
    });

    this.contexts.set(shop.id, {
      context,
      headless: options.headless,
      channel: shop.browserChannel,
    });

    return context;
  }

  async getPrimaryPage(
    shop: Shop,
    options: { headless: boolean },
  ): Promise<Page> {
    const context = await this.getOrLaunchContext(shop, options);
    const pages = context.pages();
    if (pages.length > 0) {
      return pages[0];
    }
    return context.newPage();
  }

  async bringShopToFront(shop: Shop, targetUrl?: string): Promise<Page> {
    const page = await this.getPrimaryPage(shop, { headless: false });
    if (targetUrl && page.url() !== targetUrl) {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    }
    await page.bringToFront();
    return page;
  }

  async closeContext(shopId: string): Promise<void> {
    const entry = this.contexts.get(shopId);
    if (!entry) return;
    this.contexts.delete(shopId);
    try {
      await entry.context.close();
    } catch {
      // 忽略已关闭上下文异常
    }
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.contexts.keys());
    await Promise.all(ids.map((id) => this.closeContext(id)));
  }

  hasActiveContext(shopId: string): boolean {
    return this.contexts.has(shopId);
  }
}

export const browserManager = new BrowserManager();
