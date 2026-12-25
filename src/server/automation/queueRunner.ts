import crypto from 'node:crypto';
import path from 'node:path';
import type {
  ProductItem,
  QueueEngineState,
  QueueTask,
  TaskLogEntry,
} from '../../shared/types.js';
import { Repository } from '../db/database.js';
import { SCREENSHOTS_DIR } from '../paths.js';
import { loadSelectorConfig } from '../services/selectorStore.js';
import { resolveReadyOrPendingStatus } from '../../shared/preflight.js';
import { browserManager } from './browserManager.js';
import { AuthOrCaptchaRequiredError } from './pddAdapter.js';
import { executeHybridPublishToDraft } from './workbenchChannel.js';
import { dispatchHttpConnectorsByRole } from '../services/connectors/httpConnector.js';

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

  constructor(
    private readonly repo: Repository,
    private readonly executor: typeof executeHybridPublishToDraft = executeHybridPublishToDraft,
  ) {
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
    pauseOnLowConfidence?: boolean;
  }): QueueTask[] {
    const shop = this.repo.getShop(params.shopId);
    if (!shop) {
      throw new Error(`未找到目标店铺: ${params.shopId}`);
    }

    const cfg = this.repo.getQueueConfig();
    const headless =
      params.headless !== undefined ? params.headless : cfg.defaultHeadless;
    const pauseOnLowConfidence =
      params.pauseOnLowConfidence ?? params.productIds.length > 1;

    const createdTasks: QueueTask[] = [];
    for (const productId of params.productIds) {
      const product = this.repo.getProduct(productId);
      if (!product) continue;

      const now = new Date().toISOString();
      const lowConf =
        pauseOnLowConfidence &&
        Boolean(product.recognitionResult?.needsReview) &&
        (product.recognitionResult?.confidence ?? 1) < 0.65;

      const task: QueueTask = {
        id: `task-${crypto.randomUUID().slice(0, 8)}`,
        productId: product.id,
        productTitle: product.title,
        styleCode: product.styleCode,
        shopId: shop.id,
        shopName: shop.name,
        status: lowConf ? 'paused_review' : 'queued',
        headless,
        currentStep: lowConf
          ? '识别置信度偏低，已暂停等待人工复核确认'
          : '已加入队列等待执行',
        progress: 0,
        screenshotPath: null,
        errorMessage: lowConf
          ? product.recognitionResult?.reviewReason || 'AI 识别置信度低于 65%，建议核对型号与标题后继续'
          : null,
        logs: [
          {
            timestamp: now,
            level: lowConf ? 'warn' : 'info',
            message: lowConf
              ? `任务暂挂复核：${product.recognitionResult?.reviewReason || '识别置信度偏低'}`
              : `任务创建：目标店铺「${shop.name}」，通道：${shop.automationChannel || 'auto'}，模式：${headless ? '后台静默' : '前台可视'}`,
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
        status: lowConf ? 'paused_review' : 'queued',
        lastTaskId: task.id,
        lastError: task.errorMessage,
        updatedAt: now,
      });

      createdTasks.push(task);
    }

    if (
      createdTasks.some((t) => t.status === 'queued') &&
      !this.pausedShopIds.has(shop.id)
    ) {
      void this.processShopQueue(shop.id);
    }

    return createdTasks;
  }

  pauseShopQueue(shopId: string): void {
    this.pausedShopIds.add(shopId);
  }

  resumeShopQueue(shopId: string): void {
    this.pausedShopIds.delete(shopId);

    // 仅恢复因登录/安全验证暂停（paused_auth）的任务；
    // 待人工复核（paused_review）的任务必须逐款人工确认放行，绝不能在恢复店铺队列时被悄悄跳过！
    const tasks = this.repo.listTasks(200);
    for (const t of tasks) {
      if (t.shopId === shopId && t.status === 'paused_auth') {
        const now = new Date().toISOString();
        t.status = 'queued';
        t.currentStep = '验证完成，等待继续执行';
        t.errorMessage = null;
        t.logs.push({
          timestamp: now,
          level: 'info',
          message: '登录/验证确认完成，恢复队列执行',
        });
        this.repo.saveTask(t);

        const product = this.repo.getProduct(t.productId);
        if (product) {
          this.repo.saveProduct({
            ...product,
            status: 'queued',
            lastError: null,
            updatedAt: now,
          });
        }
      }
    }

    void this.processShopQueue(shopId);
  }

  /**
   * 仅放行用户明确确认复核通过的单个任务（不影响其他仍在等待复核的商品）。
   */
  approveReviewTask(taskId: string): QueueTask {
    const task = this.repo.getTask(taskId);
    if (!task) {
      throw new Error(`未找到任务: ${taskId}`);
    }
    if (task.status !== 'paused_review') {
      return task;
    }
    const now = new Date().toISOString();
    task.status = 'queued';
    task.currentStep = '人工复核已确认，等待队列执行';
    task.errorMessage = null;
    task.logs.push({
      timestamp: now,
      level: 'info',
      message: '人工复核通过，单款放行进入草稿队列',
    });
    const savedTask = this.repo.saveTask(task);

    const product = this.repo.getProduct(task.productId);
    if (product) {
      this.repo.saveProduct({
        ...product,
        status: 'queued',
        lastError: null,
        recognitionResult: product.recognitionResult
          ? { ...product.recognitionResult, needsReview: false }
          : product.recognitionResult,
        updatedAt: now,
      });
    }

    if (!this.pausedShopIds.has(task.shopId)) {
      void this.processShopQueue(task.shopId);
    }
    return savedTask;
  }

  /**
   * 按商品 ID 放行该商品对应的待复核任务。
   */
  approveReviewProduct(productId: string): QueueTask | null {
    const product = this.repo.getProduct(productId);
    if (!product) {
      throw new Error('商品不存在');
    }
    const reviewTask = this.repo
      .listTasks(200)
      .find((t) => t.productId === productId && t.status === 'paused_review');
    if (reviewTask) {
      return this.approveReviewTask(reviewTask.id);
    }
    if (product.status === 'paused_review') {
      const now = new Date().toISOString();
      const updated = {
        ...product,
        recognitionResult: product.recognitionResult
          ? { ...product.recognitionResult, needsReview: false }
          : product.recognitionResult,
        lastError: null,
        updatedAt: now,
      };
      updated.status = resolveReadyOrPendingStatus(updated);
      this.repo.saveProduct(updated);
    }
    return null;
  }

  /**
   * 人工核实待核实任务/商品确实已存入草稿箱后，手动确认转为已存草稿。
   */
  confirmVerifiedProduct(productId: string): ProductItem {
    const product = this.repo.getProduct(productId);
    if (!product) {
      throw new Error('商品不存在');
    }
    const now = new Date().toISOString();
    const task = product.lastTaskId ? this.repo.getTask(product.lastTaskId) : null;
    if (task && task.status === 'pending_verify') {
      task.status = 'succeeded';
      task.verified = true;
      task.skuIncomplete = false;
      task.currentStep = '人工核实已存入草稿箱';
      task.errorMessage = null;
      task.logs.push({
        timestamp: now,
        level: 'success',
        message: '用户已在草稿箱核实无误，标记为已存草稿',
      });
      this.repo.saveTask(task);
    }
    return this.repo.saveProduct({
      ...product,
      status: 'draft_saved',
      lastError: null,
      updatedAt: now,
    });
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
    if (
      task.status !== 'queued' &&
      task.status !== 'paused_auth' &&
      task.status !== 'paused_review'
    ) {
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
    if (
      product &&
      (product.status === 'queued' ||
        product.status === 'paused_auth' ||
        product.status === 'paused_review')
    ) {
      this.repo.saveProduct({
        ...product,
        status: resolveReadyOrPendingStatus(product),
        lastError: null,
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
    const effectiveAttrTplId =
      product.attributeTemplateId ?? template.attributeTemplateId ?? null;
    const attributeTemplate = effectiveAttrTplId
      ? this.repo.getAttributeTemplate(effectiveAttrTplId)
      : null;

    try {
      const result = await browserManager.withShopLock(shop.id, () =>
        this.executor({
          taskId: task.id,
          shop,
          product,
          template,
          attributeTemplate,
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
      const isFullyVerified = Boolean(result.verified && result.skuComplete);
      const pendingReason = !result.verified
        ? result.skuWarning
          ? `未收到保存成功提示，且${result.skuWarning}`
          : '未收到保存成功提示，请核实草稿箱'
        : !result.skuComplete
          ? result.skuWarning ||
            `已填写基础信息，${result.skuTotalCount} 条规格报价待核对`
          : null;

      task.status = isFullyVerified ? 'succeeded' : 'pending_verify';
      task.verified = isFullyVerified;
      task.skuIncomplete = !result.skuComplete;
      task.channelUsed = result.channelUsed;
      task.progress = 100;
      task.currentStep = isFullyVerified
        ? '已确认存入草稿箱'
        : pendingReason || '未收到保存成功提示，请核实草稿箱';
      task.screenshotPath = result.screenshotPath;
      task.finishedAt = finishTime;
      task.errorMessage = isFullyVerified ? null : pendingReason;

      appendLog(
        isFullyVerified ? 'success' : 'warn',
        isFullyVerified
          ? `已确认存入草稿箱 [${result.channelUsed}]: ${result.draftUrl}`
          : `等待人工核实 [${result.channelUsed}]: ${pendingReason}`,
      );
      this.repo.saveTask(task);

      const savedProduct = this.repo.saveProduct({
        ...product,
        status: isFullyVerified ? 'draft_saved' : 'pending_verify',
        lastError: isFullyVerified ? null : pendingReason,
        pddDraftUrl: result.draftUrl,
        updatedAt: finishTime,
      });
      this.repo.updateShop(shop.id, {
        loginStatus: 'logged_in',
        lastCheckedAt: finishTime,
      });

      // 异步触发 Webhook（严格区分已确认保存成功 vs 待核实，绝不把未确认回执报成成功）
      void dispatchHttpConnectorsByRole({
        repo: this.repo,
        role: 'post_draft_webhook',
        context: {
          event: isFullyVerified ? 'draft.saved' : 'draft.pending_verify',
          shop: { id: shop.id, name: shop.name },
          channelUsed: result.channelUsed,
          verified: isFullyVerified,
          skuComplete: result.skuComplete,
          pendingReason,
          draftUrl: result.draftUrl,
          product: {
            id: savedProduct.id,
            styleCode: savedProduct.styleCode,
            title: savedProduct.title,
            skuCount: savedProduct.skus.filter((s) => s.enabled).length,
          },
        },
      }).catch(() => undefined);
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
