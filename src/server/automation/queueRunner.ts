import crypto from 'node:crypto';
import path from 'node:path';
import type {
  QueueEngineState,
  QueueTask,
  TaskLogEntry,
} from '../../shared/types.js';
import { Repository } from '../db/database.js';
import { SCREENSHOTS_DIR } from '../paths.js';
import { loadSelectorConfig } from '../services/selectorStore.js';
import { browserManager } from './browserManager.js';
import {
  AuthOrCaptchaRequiredError,
  executePublishToDraft,
} from './pddAdapter.js';

function randomDelay(minMs: number, maxMs: number): Promise<void> {
  const span = Math.max(0, maxMs - minMs);
  const ms = minMs + Math.floor(Math.random() * (span + 1));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 单店串行、多店互不阻塞的草稿箱推送队列调度器。
 */
export class QueueRunner {
  private runningShopIds = new Set<string>();
  private pausedShopIds = new Set<string>();

  constructor(private readonly repo: Repository) {
    this.recoverStaleTasks();
  }

  private recoverStaleTasks(): void {
    const tasks = this.repo.listTasks(200);
    const now = new Date().toISOString();
    const shopsWithLeftoverQueued = new Set<string>();
    for (const t of tasks) {
      if (t.status === 'running') {
        t.status = 'failed';
        t.currentStep = '服务重启导致任务中断';
        t.errorMessage = '服务重启中断，可点击重试';
        t.finishedAt = now;
        t.logs.push({
          timestamp: now,
          level: 'warn',
          message: '检测到服务重启，原执行中任务已自动标记为失败以便重试',
        });
        this.repo.saveTask(t);
        const product = this.repo.getProduct(t.productId);
        if (product && product.status === 'running') {
          this.repo.saveProduct({
            ...product,
            status: 'failed',
            lastError: t.errorMessage,
            updatedAt: now,
          });
        }
      } else if (t.status === 'queued' || t.status === 'paused_auth') {
        shopsWithLeftoverQueued.add(t.shopId);
        if (t.status === 'queued') {
          t.currentStep = '服务重启后已暂挂，点击恢复队列继续执行';
          this.repo.saveTask(t);
        }
      }
    }
    for (const shopId of shopsWithLeftoverQueued) {
      this.pausedShopIds.add(shopId);
    }
  }

  getState(): QueueEngineState {
    const cfg = this.repo.getQueueConfig();
    return {
      runningShopIds: Array.from(this.runningShopIds),
      pausedShopIds: Array.from(this.pausedShopIds),
      throttleMinMs: cfg.throttleMinMs,
      throttleMaxMs: cfg.throttleMaxMs,
      defaultHeadless: cfg.defaultHeadless,
    };
  }

  enqueueProducts(params: {
    productIds: string[];
    shopId: string;
    headless?: boolean;
  }): QueueTask[] {
    const shop = this.repo.getShop(params.shopId);
    if (!shop) {
      throw new Error(`未找到目标店铺: ${params.shopId}`);
    }

    const cfg = this.repo.getQueueConfig();
    const headless =
      params.headless !== undefined ? params.headless : cfg.defaultHeadless;

    const createdTasks: QueueTask[] = [];
    for (const productId of params.productIds) {
      const product = this.repo.getProduct(productId);
      if (!product) continue;

      const now = new Date().toISOString();
      const task: QueueTask = {
        id: `task-${crypto.randomUUID().slice(0, 8)}`,
        productId: product.id,
        productTitle: product.title,
        styleCode: product.styleCode,
        shopId: shop.id,
        shopName: shop.name,
        status: 'queued',
        headless,
        currentStep: '已加入队列等待执行',
        progress: 0,
        screenshotPath: null,
        errorMessage: null,
        logs: [
          {
            timestamp: now,
            level: 'info',
            message: `任务创建：目标店铺「${shop.name}」，模式：${headless ? '后台静默' : '前台可视'}`,
          },
        ],
        startedAt: null,
        finishedAt: null,
        createdAt: now,
      };

      this.repo.saveTask(task);
      this.repo.saveProduct({
        ...product,
        targetShopId: shop.id,
        status: 'queued',
        lastTaskId: task.id,
        lastError: null,
        updatedAt: now,
      });

      createdTasks.push(task);
    }

    if (createdTasks.length > 0 && !this.pausedShopIds.has(shop.id)) {
      void this.processShopQueue(shop.id);
    }

    return createdTasks;
  }

  pauseShopQueue(shopId: string): void {
    this.pausedShopIds.add(shopId);
  }

  resumeShopQueue(shopId: string): void {
    this.pausedShopIds.delete(shopId);

    // 将此前因人工验证暂停的 paused_auth 任务重置为 queued 优先重试
    const tasks = this.repo.listTasks(100);
    for (const t of tasks) {
      if (t.shopId === shopId && t.status === 'paused_auth') {
        const now = new Date().toISOString();
        t.status = 'queued';
        t.currentStep = '人工处理完成，等待继续执行';
        t.logs.push({
          timestamp: now,
          level: 'info',
          message: '人工确认恢复队列执行',
        });
        this.repo.saveTask(t);

        const product = this.repo.getProduct(t.productId);
        if (product) {
          this.repo.saveProduct({
            ...product,
            status: 'queued',
            updatedAt: now,
          });
        }
      }
    }

    void this.processShopQueue(shopId);
  }

  retryTask(taskId: string): QueueTask {
    const oldTask = this.repo.getTask(taskId);
    if (!oldTask) {
      throw new Error(`未找到任务: ${taskId}`);
    }
    const created = this.enqueueProducts({
      productIds: [oldTask.productId],
      shopId: oldTask.shopId,
      headless: oldTask.headless,
    });
    return created[0];
  }

  retryAllFailedTasks(): QueueTask[] {
    const failed = this.repo
      .listTasks(200)
      .filter((t) => t.status === 'failed');
    const seenProducts = new Set<string>();
    const created: QueueTask[] = [];
    for (const t of failed) {
      if (seenProducts.has(t.productId)) continue;
      const product = this.repo.getProduct(t.productId);
      if (!product || product.status === 'queued' || product.status === 'running') {
        continue;
      }
      const shop = this.repo.getShop(t.shopId);
      if (!shop) continue;
      seenProducts.add(t.productId);
      created.push(
        ...this.enqueueProducts({
          productIds: [t.productId],
          shopId: t.shopId,
          headless: t.headless,
        }),
      );
    }
    return created;
  }

  clearFinishedTasks(): number {
    return this.repo.deleteFinishedTasks();
  }

  cancelTask(taskId: string): QueueTask | null {
    const task = this.repo.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'queued' && task.status !== 'paused_auth') {
      return task;
    }
    const now = new Date().toISOString();
    task.status = 'cancelled';
    task.currentStep = '任务已手动取消';
    task.finishedAt = now;
    task.logs.push({
      timestamp: now,
      level: 'warn',
      message: '任务被用户取消',
    });
    this.repo.saveTask(task);

    const product = this.repo.getProduct(task.productId);
    if (product && (product.status === 'queued' || product.status === 'paused_auth')) {
      this.repo.saveProduct({
        ...product,
        status: 'ready',
        updatedAt: now,
      });
    }
    return task;
  }

  private async processShopQueue(shopId: string): Promise<void> {
    if (this.runningShopIds.has(shopId) || this.pausedShopIds.has(shopId)) {
      return;
    }

    this.runningShopIds.add(shopId);
    try {
      while (!this.pausedShopIds.has(shopId)) {
        const pending = this.repo.listPendingQueuedTasksForShop(shopId);
        if (pending.length === 0) break;

        const nextTask = pending[0];
        await this.runSingleTask(nextTask);

        // 如果任务触发暂停，停止继续取下一条
        if (this.pausedShopIds.has(shopId)) break;

        const more = this.repo.listPendingQueuedTasksForShop(shopId);
        if (more.length > 0) {
          const cfg = this.repo.getQueueConfig();
          await randomDelay(cfg.throttleMinMs, cfg.throttleMaxMs);
        }
      }
    } finally {
      this.runningShopIds.delete(shopId);
    }
  }

  private async runSingleTask(task: QueueTask): Promise<void> {
    const shop = this.repo.getShop(task.shopId);
    const product = this.repo.getProduct(task.productId);
    if (!shop || !product) {
      task.status = 'failed';
      task.errorMessage = '店铺或商品记录已不存在';
      task.finishedAt = new Date().toISOString();
      this.repo.saveTask(task);
      return;
    }

    const templates = this.repo.listTemplates();
    const template =
      (product.templateId ? this.repo.getTemplate(product.templateId) : null) ||
      templates[0];
    if (!template) {
      task.status = 'failed';
      task.errorMessage = '未找到可用手机壳类目模板';
      task.finishedAt = new Date().toISOString();
      this.repo.saveTask(task);
      return;
    }

    const appendLog = (
      level: TaskLogEntry['level'],
      message: string,
    ): void => {
      task.logs.push({
        timestamp: new Date().toISOString(),
        level,
        message,
      });
    };

    const startTime = new Date().toISOString();
    task.status = 'running';
    task.startedAt = startTime;
    task.currentStep = '正在初始化店铺浏览器';
    task.progress = 5;
    this.repo.saveTask(task);
    this.repo.saveProduct({
      ...product,
      status: 'running',
      updatedAt: startTime,
    });

    const config = loadSelectorConfig();

    try {
      const result = await browserManager.withShopLock(shop.id, () =>
        executePublishToDraft({
          taskId: task.id,
          shop,
          product,
          template,
          config,
          headless: task.headless,
          callbacks: {
            onStep: (step, progress, msg) => {
              task.currentStep = step;
              task.progress = progress;
              if (msg) appendLog('info', msg);
              this.repo.saveTask(task);
            },
            onLog: (level, msg) => {
              appendLog(level, msg);
              this.repo.saveTask(task);
            },
          },
        }),
      );

      const finishTime = new Date().toISOString();
      task.status = 'succeeded';
      task.progress = 100;
      task.currentStep = result.verified
        ? '已成功加入草稿箱'
        : '已点击保存（建议打开草稿箱核实）';
      task.screenshotPath = result.screenshotPath;
      task.finishedAt = finishTime;
      if (!result.verified) {
        task.errorMessage = '未检测到保存成功提示，请打开草稿箱确认是否已保存';
      }
      appendLog(
        result.verified ? 'success' : 'warn',
        result.verified
          ? `加入草稿箱完成: ${result.draftUrl}`
          : `已点击保存但未确认成功提示: ${result.draftUrl}`,
      );
      this.repo.saveTask(task);

      this.repo.saveProduct({
        ...product,
        status: 'draft_saved',
        lastError: result.verified
          ? null
          : '未检测到保存成功提示，请打开草稿箱核实',
        pddDraftUrl: result.draftUrl,
        updatedAt: finishTime,
      });
      this.repo.updateShop(shop.id, {
        loginStatus: 'logged_in',
        lastCheckedAt: finishTime,
      });
    } catch (err) {
      const failTime = new Date().toISOString();

      if (err instanceof AuthOrCaptchaRequiredError) {
        this.pausedShopIds.add(shop.id);
        task.status = 'paused_auth';
        task.currentStep =
          err.reason === 'login_expired'
            ? '等待扫码登录（已唤起窗口）'
            : '等待安全验证（已唤起窗口）';
        task.errorMessage = err.message;
        appendLog('warn', err.message);

        // 切回有头可见窗口置前交由人工完成验证
        try {
          const page = await browserManager.bringShopToFront(shop, err.currentUrl);
          const shot = path.join(SCREENSHOTS_DIR, `${task.id}_paused.png`);
          await page.screenshot({ path: shot, fullPage: true });
          task.screenshotPath = shot;
        } catch {
          // 忽略置前异常
        }

        this.repo.saveTask(task);
        this.repo.saveProduct({
          ...product,
          status: 'paused_auth',
          lastError: err.message,
          updatedAt: failTime,
        });
        if (err.reason === 'login_expired') {
          this.repo.updateShop(shop.id, {
            loginStatus: 'expired',
            lastCheckedAt: failTime,
          });
        }
        return;
      }

      const msg = err instanceof Error ? err.message : String(err);
      task.status = 'failed';
      task.errorMessage = msg;
      task.finishedAt = failTime;
      task.currentStep = '执行失败';
      appendLog('error', msg);

      // 尝试自动补救抓取失败现场截图
      if (!task.screenshotPath) {
        try {
          const page = await browserManager.getPrimaryPage(shop, {
            headless: task.headless,
          });
          const shot = path.join(SCREENSHOTS_DIR, `${task.id}_fail.png`);
          await page.screenshot({ path: shot, fullPage: true });
          task.screenshotPath = shot;
        } catch {
          // 忽略截图失败
        }
      }

      this.repo.saveTask(task);
      this.repo.saveProduct({
        ...product,
        status: 'failed',
        lastError: msg,
        updatedAt: failTime,
      });
    }
  }
}
