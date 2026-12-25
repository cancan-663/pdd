import { useEffect, useState } from 'react';
import {
  BookOpen,
  X,
  ArrowRight,
  ArrowLeft,
  Folder,
  FolderOpen,
  FileSpreadsheet,
  Image as ImageIcon,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Sparkles,
  Send,
  SlidersHorizontal,
  Store,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Layers,
  PanelRight,
  Focus,
  RotateCcw,
  Eye,
  Compass,
} from 'lucide-react';
import { ProductStatusBadge } from './StatusBadge';

export type GuideNavKey = 'workbench' | 'import' | 'templates' | 'shops';

interface Props {
  open: boolean;
  isDemoMode: boolean;
  onClose: () => void;
  onJumpTo: (nav: GuideNavKey, guideToast?: string) => void;
  onSwitchToSidebar?: () => void;
  onShowChecklist?: () => void;
}

type GuideTab = 'steps' | 'statuses' | 'folders' | 'faq';

interface StepDef {
  title: string;
  shortTitle: string;
  subtitle: string;
  badge: string;
  bullets: string[];
  tip: string;
  actionLabel: string;
  targetNav: GuideNavKey;
  toastHint: string;
  secondaryAction?: {
    label: string;
    kind: 'nav' | 'sidebar';
    targetNav?: GuideNavKey;
    toastHint?: string;
  };
}

const STEPS: StepDef[] = [
  {
    shortTitle: '1. 选好模式与目标店铺',
    title: '第 1 步：单款快录用「单款侧栏」，批量处理用「上架工作台」',
    subtitle: '两种界面随时切换，编辑中的图片、文案和标题会自动暂存不丢失。',
    badge: '认识界面 · 30 秒',
    bullets: [
      '平时一两款零散上新，可以点右上角「单款侧栏」吸附在拼多多商家工作台旁边，拖图、识别、拟标题一步到位。',
      '一次性要上几十款新款，就在「上架工作台」走「素材导入 → 专注审款 → 批量加入草稿队列」。',
      '操作前先确认目标店铺：系统支持多店铺独立隔离并绑定各自窗口，找不到对应店铺窗口时会自动停止，严防串店。',
    ],
    tip: '不确定会不会点错？顶部显示黄色「演练模式」时，所有提交都只在本地模拟，绝不触碰真实店铺。',
    actionLabel: '去「店铺与记录」看店铺设置',
    targetNav: 'shops',
    toastHint: '在这里可切换「演练模式 / 真实店铺」、扫码登录及为每家店绑定专属工作台窗口',
    secondaryAction: {
      label: '体验「单款侧栏」',
      kind: 'sidebar',
    },
  },
  {
    shortTitle: '2. 添加图片与供货商文案',
    title: '第 2 步：拖图贴图或整批扫描文件夹，自动修图并算全机型价格',
    subtitle: '不用手工裁剪方图，也不用逐条手算几十个手机型号的价格。',
    badge: '素材录入 · 省时核心',
    bullets: [
      '在「单款侧栏」直接拖图或按 Ctrl+V 粘贴截图，也可以点「从当前商品读取」；识别完成后输入区会自动收起，把机型、标题和价格直接送到眼前。',
      '在「素材导入」选定本地素材总目录（或先点「生成测试示例素材」练手），扫描后可一次导入几十款，非 1:1 主图自动无损补白边。',
      '如果 Excel 表里已经写好了商品标题，默认策略「仅补充空白标题」会完整保留你的原标题，绝不擅自覆盖。',
    ],
    tip: '单款侧栏保存后会自动清空价格与成本，防止上款报价误带到下一款；需要沿用时可手动点「沿用上款报价」。',
    actionLabel: '去「素材导入」试一下',
    targetNav: 'import',
    toastHint: '点击「生成测试示例素材」即可 10 秒体验扫描导入，或点「浏览文件夹」选择自己的素材目录',
    secondaryAction: {
      label: '查看「模板与机型」',
      kind: 'nav',
      targetNav: 'templates',
      toastHint: '提前维护好商品模板、价格模板与常用机型后，以后每次上新都能直接套用',
    },
  },
  {
    shortTitle: '3. 核对机型、标题与价格',
    title: '第 3 步：用「专注审款」一路核对，价格构成一眼看清，改错随时撤销',
    subtitle: '全流程只让你盯着有疑问的项，正常的交给规则自动算好。',
    badge: '快速审款 · 放心防错',
    bullets: [
      '点击工作台上的「专注审款」，左边看大图、右边改标题和价格：Enter 跳下一行价格、Ctrl+S 保存、Ctrl+Enter 加入队列并跳下一款、←/→ 切款，还能点「稍后处理」先跳过。',
      '怀疑某条 SKU 价格算得不对？点击拼单价旁边的说明图标，就能直接看到「基础价 + 机型加价 + 款式加价」完整明细。',
      '在工作台勾选多款点「批量修改」时，会先预览影响款数、SKU 数和价格变动区间，确认后再应用；批量改价、改店、移除后还能在右上角提示里一键「撤销」。',
    ],
    tip: '只有完全通过提交前检查（有主图、标题 ≤ 60 字符、价格正常）的商品才会亮蓝色「可提交」，缺项会清晰标为「待完善」。',
    actionLabel: '回到「上架工作台」核对',
    targetNav: 'workbench',
    toastHint: '点击任意商品行右侧「核对商品」或右上角「专注审款」即可快速核对标题与规格报价',
  },
  {
    shortTitle: '4. 存入草稿并查看结果单',
    title: '第 4 步：加入草稿队列，整批跑完给你一张清晰结果单',
    subtitle: '严格区分「已存草稿」和「待核实」，绝不把没确认保存的算成成功。',
    badge: '安全入库 · 只存草稿',
    bullets: [
      '勾选商品后，若包含多家店，底部操作栏默认「按各自店铺提交」，互不串店；点击红色「加入草稿队列」即可自动排队填入。',
      '整批处理结束后，右下角会弹出一张「本批处理完成」结果单，分别列出已存草稿、等待核实、保存失败和待人工复核的数量，一键定位需要你处理的例外款。',
      '看到橙色「待核实」时，说明未收到平台保存成功提示或真实页面多规格报价需要核对，直接点「查看现场」和「核实草稿」打开草稿箱确认即可。',
    ],
    tip: '新手建议在顶部保持「显示填表过程」，可以亲眼看到每一步填写动作；熟练后再切「后台运行」。',
    actionLabel: '去「上架工作台」试存草稿',
    targetNav: 'workbench',
    toastHint: '在演练模式下勾选商品点「加入草稿队列」，可零风险体验完整进度条与结果汇总单',
  },
];

const STATUS_LEGEND: Array<{
  status: Parameters<typeof ProductStatusBadge>[0]['status'];
  meaning: string;
  nextAction: string;
}> = [
  {
    status: 'draft_pending',
    meaning: '缺少主图、标题为空或超过 60 字符、未选适用机型，或存在价格倒挂。',
    nextAction: '点击「核对商品」按红字提示补齐后，会自动变为「可提交」。',
  },
  {
    status: 'paused_review',
    meaning: '智能识别对机型存在疑问（置信度偏低或发现新机型），已自动拦下防止填错。',
    nextAction: '核对适用机型无误后，点「放行复核」单独放行该款（恢复店铺队列不会跳过它）。',
  },
  {
    status: 'ready',
    meaning: '已通过全部提交前检查（主图、标题、规格和价格均正常）。',
    nextAction: '可以直接勾选并点「加入草稿队列」。',
  },
  {
    status: 'running',
    meaning: '正在排队等待或正在向拼多多发布页自动填写资料。',
    nextAction: '无需操作，可在右下角进度条查看实时步骤。',
  },
  {
    status: 'pending_verify',
    meaning: '已尝试点击保存草稿，但未收到平台保存成功回执，或真实店铺多规格报价尚待人工核对。',
    nextAction: '点击「查看现场」看截图，点「核实草稿」去草稿箱确认无误后点 ✓ 标记为已存草稿。',
  },
  {
    status: 'draft_saved',
    meaning: '已收到平台保存成功回执，草稿确认入库。',
    nextAction: '随时点「打开草稿」前往拼多多商家后台检查并手动发布上架。',
  },
  {
    status: 'failed',
    meaning: '填写过程中出现异常（如网络波动、页面未加载出按钮或未找到对应店铺窗口）。',
    nextAction: '查看失败提示和现场截图，排查后点击重试即可。',
  },
];

const GLOSSARY: Array<{ term: string; tag: string; plain: string }> = [
  {
    term: '演练模式',
    tag: '安全练手',
    plain: '内置的仿真拼多多发布页。在该模式下操作不会连接真实店铺，适合新手随便试、放心点。',
  },
  {
    term: '单款侧栏',
    tag: '日常快录',
    plain: '可吸附在拼多多商家工作台旁边的窄窗口，拖图或贴文案后只留一个动态主按钮引导下一步。',
  },
  {
    term: '显示填表过程 / 后台运行',
    tag: '运行方式',
    plain: '「显示填表过程」会弹出窗口方便监看；「后台运行」静默干活不打扰，遇验证码时自动弹回前台。',
  },
  {
    term: '桌面辅助填写 / 独立浏览器模式',
    tag: '连接通道',
    plain: '直连工作台受限时自动使用的辅助通道：前者协助操作官方工作台窗口，后者用独立隔离浏览器登录。',
  },
  {
    term: '专注审款',
    tag: '连续过款',
    plain: '全屏左右对照审款界面，支持全键盘改价、切款、跳过稍后处理和直接入队，适合大批量新款。',
  },
  {
    term: '简洁模式 / 专业模式',
    tag: '界面精简',
    plain: '左侧栏底部可一键切换：日常运营只需「上架工作台、素材导入、模板与机型、店铺与记录」4 个核心入口。',
  },
];

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: '点击「加入草稿队列」会不会直接把商品上架开卖？',
    a: '绝对不会。系统只会执行「保存草稿」，商品只会存到拼多多后台的草稿箱里，绝不会擅自点击发布上架。',
  },
  {
    q: '多店铺同时使用时，会不会把 A 店的款误推到 B 店？',
    a: '不会。每家店铺都有独立隔离环境与专属窗口绑定。如果 A 店工作台关闭、只开着 B 店窗口，系统会直接停止并提示「找不到 A 店窗口，请重新绑定」，绝不会自动换店；批量提交多家店商品时也默认「按各自店铺提交」。',
  },
  {
    q: '在单款侧栏连续录款，上一款的价格会误带到下一款吗？',
    a: '不会。存到工作台或加入队列后，系统默认清空本款手动填写的拼单价与拿货成本（只保留店铺和常用模板）。如果你确实想沿用上一款价格，点击「沿用上款报价」即可，且页面会清晰标出价格来源。',
  },
  {
    q: 'Excel 表格里已经写好了商品标题，导入时会被自动生成的标题覆盖吗？',
    a: '默认不会。「素材导入」默认选中「仅补充空白标题」，你填好的标题会被完整保留，只有空白行才会自动拟标题；你也可以手动切换为「保留全部原始标题」或「重新生成全部标题」。',
  },
  {
    q: '批量改价、换模板或者误删商品后，能撤销吗？',
    a: '可以。在工作台完成批量修改或移除后，右上角成功提示会附带「撤销」按钮，点击即可恢复修改前的全部数据；替换商品标题时同样支持一键撤销。',
  },
  {
    q: '为什么有些商品完成后显示橙色「待核实」而不是绿色「已存草稿」？',
    a: '这是专门的防误判保护。只有真正检测到平台保存成功提示且多规格完整写入时，才会标为绿色「已存草稿」。如果没有收到保存回执，或者真实店铺多规格报价尚需人工核对，就会标为「待核实」，方便你点击「查看现场」和「核实草稿」逐一确认。',
  },
  {
    q: '为什么遇到登录过期或滑块验证时队列停住了？恢复队列会跳过待复核商品吗？',
    a: '遇到登录过期或安全验证时，系统会暂停对应店铺的队列并唤起窗口让你扫码/过验证。验证完成后点顶部「完成验证并恢复」即可继续跑后续排队商品；而待人工复核的商品不会被自动跳过，必须由你逐款确认后点「放行复核」。',
  },
];

export function OnboardingGuideModal({
  open,
  isDemoMode,
  onClose,
  onJumpTo,
  onSwitchToSidebar,
  onShowChecklist,
}: Props) {
  const [tab, setTab] = useState<GuideTab>('steps');
  const [stepIdx, setStepIdx] = useState(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const step = STEPS[stepIdx];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-guide-title"
      onClick={onClose}
      className="fixed inset-0 z-[88] bg-[#182336]/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] modal-surface flex flex-col overflow-hidden animate-pop-in"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-[#e4e9ef] flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-[#c52b22] text-white flex items-center justify-center shadow-[0_2px_8px_rgba(197,43,34,0.28)] shrink-0 mt-0.5">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="onboarding-guide-title"
                  className="text-[17px] font-bold text-[#182336]"
                >
                  新手快速上手指南
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#e3f6ee] text-[#09694c] border border-[#bee9d7] text-xs font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  仅存草稿 · 不直接开卖
                </span>
              </div>
              <p className="text-[13px] text-[#54657a] mt-1 leading-relaxed">
                不需要懂技术参数，跟着下面 4 步走一遍，就能放心批量处理手机壳上新。
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭新手指南"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#54657a] hover:text-[#182336] hover:bg-slate-100 transition-colors shrink-0"
            title="关闭 (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Clarification Strip */}
        {isDemoMode && (
          <div className="px-6 py-2 bg-[#fff2cf]/85 border-b border-[#f2d48f] text-xs text-[#995005] flex items-center justify-between gap-3 shrink-0">
            <span>
              <strong>当前为在线演示版：</strong>
              可自由体验所有按钮与演练入队流程，不会连接真实店铺；如需连接真实店铺与本地文件夹，请在电脑本地运行完整版。
            </span>
          </div>
        )}

        {/* Section Tabs */}
        <div className="px-6 bg-white border-b border-[#dfe4ea] flex items-center gap-6 overflow-x-auto shrink-0">
          {(
            [
              { id: 'steps', label: '4 步快速上手', icon: Compass },
              { id: 'statuses', label: '看懂 7 种商品状态', icon: Eye },
              { id: 'folders', label: '文件夹放图图解', icon: FolderOpen },
              { id: 'faq', label: '大白话 & 常见问题', icon: HelpCircle },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative h-11 text-[13px] font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'text-[#182336]'
                    : 'text-[#54657a] hover:text-[#182336]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[3px] rounded-t-full bg-[#c52b22]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#f4f6f9]">
          {tab === 'steps' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Step List (Left) */}
              <div className="md:col-span-4 space-y-2">
                {STEPS.map((item, idx) => {
                  const active = idx === stepIdx;
                  const passed = idx < stepIdx;
                  return (
                    <button
                      key={item.shortTitle}
                      type="button"
                      onClick={() => setStepIdx(idx)}
                      className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-center gap-3 ${
                        active
                          ? 'bg-white border-[#c52b22]/45 shadow-xs ring-2 ring-[#c52b22]/12'
                          : 'bg-white/70 border-[#dce3ea] hover:bg-white'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          active
                            ? 'bg-[#c52b22] text-white'
                            : passed
                              ? 'bg-[#e3f6ee] text-[#09694c]'
                              : 'bg-[#eef1f6] text-[#455568]'
                        }`}
                      >
                        {passed ? '✓' : idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-[13px] font-semibold truncate ${
                            active ? 'text-[#182336]' : 'text-[#455568]'
                          }`}
                        >
                          {item.shortTitle}
                        </div>
                        <div className="text-xs text-[#54657a] truncate mt-0.5">
                          {item.badge}
                        </div>
                      </div>
                    </button>
                  );
                })}

                <div className="mt-3 p-3.5 rounded-xl bg-white border border-[#dce3ea] text-xs text-[#54657a] leading-relaxed space-y-1.5">
                  <div className="font-semibold text-[#182336] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#c52b22]" />
                    最快 1 分钟体验路线
                  </div>
                  <p>
                    点 <strong>素材导入</strong> → <strong>生成测试示例素材</strong> →{' '}
                    <strong>导入到工作台</strong> → 勾选 1 款点{' '}
                    <strong>加入草稿队列</strong>，演练模式零风险看完整流程。
                  </p>
                </div>
              </div>

              {/* Active Step Card (Right) */}
              <div className="md:col-span-8 card-surface p-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#ffebe7] text-[#b62a20] text-xs font-semibold">
                      {step.badge}
                    </span>
                    <span className="text-xs text-[#54657a] tabular-nums">
                      第 {stepIdx + 1} / {STEPS.length} 步
                    </span>
                  </div>

                  <div>
                    <h3 className="text-[16px] font-bold text-[#182336] leading-snug">
                      {step.title}
                    </h3>
                    <p className="text-[13px] text-[#54657a] mt-1">
                      {step.subtitle}
                    </p>
                  </div>

                  <StepIllustration stepIdx={stepIdx} />

                  <ul className="space-y-2.5">
                    {step.bullets.map((line, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 text-[13px] text-[#182336] leading-relaxed"
                      >
                        <span className="w-5 h-5 rounded-md bg-[#eef1f6] text-[#182336] font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {i + 1}
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="px-3.5 py-2.5 rounded-lg bg-[#fff2cf]/75 border border-[#f2d48f] text-[13px] text-[#995005] leading-relaxed">
                    <strong>实用提醒：</strong>
                    {step.tip}
                  </div>
                </div>

                {/* Step Footer Controls */}
                <div className="pt-3 border-t border-[#e7ebf0] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                      disabled={stepIdx === 0}
                      className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      上一步
                    </button>
                    {stepIdx < STEPS.length - 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))
                        }
                        className="btn-dark h-9 px-3.5 rounded-lg text-[13px] font-medium inline-flex items-center gap-1"
                      >
                        下一步
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {step.secondaryAction && (
                      <button
                        type="button"
                        onClick={() => {
                          if (step.secondaryAction!.kind === 'sidebar') {
                            onClose();
                            onSwitchToSidebar?.();
                          } else if (step.secondaryAction!.targetNav) {
                            onJumpTo(
                              step.secondaryAction!.targetNav,
                              step.secondaryAction!.toastHint,
                            );
                          }
                        }}
                        className="btn-secondary h-9 px-3 rounded-lg text-[13px] font-medium"
                      >
                        {step.secondaryAction.label}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onJumpTo(step.targetNav, step.toastHint)}
                      className="btn-primary h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5"
                    >
                      {step.actionLabel}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'statuses' && (
            <div className="space-y-4">
              <div className="card-surface p-5 space-y-4">
                <div>
                  <h3 className="text-[15px] font-bold text-[#182336]">
                    一眼看懂工作台里的 7 种状态
                  </h3>
                  <p className="text-[13px] text-[#54657a] mt-1">
                    蓝色代表已通过检查可以直接提交，绿色只给已确认保存成功的结果，橙色和红色提醒你重点查看。
                  </p>
                </div>

                <div className="divide-y divide-[#e7ebf0] border border-[#dce3ea] rounded-xl overflow-hidden bg-white">
                  {STATUS_LEGEND.map((item) => (
                    <div
                      key={item.status}
                      className="p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start"
                    >
                      <div className="sm:col-span-2 pt-0.5">
                        <ProductStatusBadge status={item.status} />
                      </div>
                      <div className="sm:col-span-5 text-[13px] text-[#182336]">
                        {item.meaning}
                      </div>
                      <div className="sm:col-span-5 text-[13px] text-[#54657a]">
                        <strong className="text-[#182336]">下一步：</strong>
                        {item.nextAction}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-[#54657a]">
                    提示：点击工作台顶部对应的状态标签，可以一键只看该状态的商品。
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpTo(
                        'workbench',
                        '可点击顶部「待完善 / 待复核 / 可提交 / 待核实」快速筛选需要处理的商品',
                      )
                    }
                    className="btn-primary h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    回到上架工作台
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'folders' && (
            <div className="space-y-4">
              <div className="card-surface p-5 space-y-4">
                <div>
                  <h3 className="text-[15px] font-bold text-[#182336]">
                    批量导入文件夹怎么摆，一次就能扫出来
                  </h3>
                  <p className="text-[13px] text-[#54657a] mt-1">
                    建一个总文件夹，里面「一款手机壳一个子文件夹」，再放主图、SKU图、详情图 3 个目录即可。
                  </p>
                </div>

                <div className="card-inset p-4 space-y-2.5 text-[13px]">
                  <div className="flex items-center gap-2 font-semibold text-[#182336]">
                    <FolderOpen className="w-4 h-4 text-[#c97a08] shrink-0" />
                    <span>你的素材总目录</span>
                    <span className="text-xs font-normal text-[#54657a]">
                      （扫描时选这个最外层总目录，比如 D:\手机壳素材\12月新款）
                    </span>
                  </div>

                  <div className="pl-5 border-l-2 border-[#dce3ea] space-y-3 ml-2">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-[#182336]">
                        <Folder className="w-4 h-4 text-[#145f9a] shrink-0" />
                        <span className="font-mono text-xs bg-white px-2 py-0.5 rounded border border-[#dce3ea]">
                          KC101_奶油小熊气囊壳
                        </span>
                        <span className="text-xs font-normal text-[#54657a]">
                          下划线前是款号，后面是商品名（直接写中文名也行）
                        </span>
                      </div>

                      <div className="pl-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="bg-white rounded-lg border border-[#dce3ea] p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-[#182336] text-xs">
                            <ImageIcon className="w-3.5 h-3.5 text-[#c52b22]" />
                            主图/
                          </div>
                          <div className="font-mono text-xs text-[#54657a]">
                            01_主图.jpg, 02_主图.jpg
                          </div>
                          <p className="text-xs text-[#54657a] leading-snug pt-0.5">
                            放商品轮播图（建议 1~10 张），非 1:1 会自动无损补白边。
                          </p>
                        </div>

                        <div className="bg-white rounded-lg border border-[#c52b22]/40 p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-[#c52b22] text-xs">
                            <ImageIcon className="w-3.5 h-3.5" />
                            SKU图/（最关键）
                          </div>
                          <div className="font-mono text-xs text-[#182336]">
                            奶油白小熊.jpg, 磁吸透明.jpg
                          </div>
                          <p className="text-xs text-[#54657a] leading-snug pt-0.5">
                            <strong className="text-[#182336]">文件名就是颜色/款式名</strong>，带「磁吸 / 支架」会自动按模板加价。
                          </p>
                        </div>

                        <div className="bg-white rounded-lg border border-[#dce3ea] p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-[#182336] text-xs">
                            <ImageIcon className="w-3.5 h-3.5 text-[#26598b]" />
                            详情图/
                          </div>
                          <div className="font-mono text-xs text-[#54657a]">
                            01_详情.jpg, 02_详情.jpg
                          </div>
                          <p className="text-xs text-[#54657a] leading-snug pt-0.5">
                            放商品详情长图，系统会按数字顺序自动上传。
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <FileSpreadsheet className="w-4 h-4 text-[#09694c] shrink-0" />
                      <span className="font-mono text-xs bg-white px-2 py-0.5 rounded border border-[#dce3ea] text-[#182336] font-medium">
                        手机壳批量补充表.xlsx
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#e3f6ee] text-[#09694c] text-xs font-medium">
                        可选 · 默认保留你填好的标题
                      </span>
                      <span className="text-xs text-[#54657a]">
                        用于按款指定标题、拼单价、拿货成本、模板或目标店铺；导入页可下载现成表格模板。
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                  <div className="rounded-xl bg-[#e3f6ee]/55 border border-[#bee9d7] p-3.5 space-y-1.5">
                    <div className="font-semibold text-[#09694c] flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      推荐做法
                    </div>
                    <ul className="space-y-1 text-[#182336] list-disc list-inside text-xs leading-relaxed">
                      <li>SKU 图用中文颜色起名：<code>焦糖棕小熊.jpg</code>、<code>磁吸透明.jpg</code></li>
                      <li>扫描时选最外层的「总目录」，一次导入 10~50 款</li>
                      <li>导入中途哪怕有 1 款格式异常，其余成功的款也会自动保留，失败项可单独重试</li>
                    </ul>
                  </div>
                  <div className="rounded-xl bg-[#fdecec]/65 border border-[#f6c5c2] p-3.5 space-y-1.5">
                    <div className="font-semibold text-[#b42318] flex items-center gap-1.5">
                      <XCircle className="w-4 h-4" />
                      常见踩坑
                    </div>
                    <ul className="space-y-1 text-[#182336] list-disc list-inside text-xs leading-relaxed">
                      <li>把所有款的图片散放在总目录里，没有按款建子文件夹</li>
                      <li>SKU 图起名成 <code>1.jpg</code>、<code>2.jpg</code>，导致款式名称变成数字</li>
                      <li>浏览目录时点进「主图」里面一层，导致扫描不到款式目录</li>
                    </ul>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpTo(
                        'import',
                        '可先点击右上角「生成测试示例素材」查看标准文件夹效果',
                      )
                    }
                    className="btn-primary h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    去「素材导入」试一下
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'faq' && (
            <div className="space-y-5">
              <div className="card-surface p-5 space-y-3">
                <h3 className="text-[15px] font-bold text-[#182336]">
                  界面名词大白话对照
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {GLOSSARY.map((g) => (
                    <div key={g.term} className="card-inset p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-[#182336]">
                          {g.term}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#dce3ea] text-xs font-medium text-[#54657a]">
                          {g.tag}
                        </span>
                      </div>
                      <p className="text-xs text-[#54657a] leading-relaxed">
                        {g.plain}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card-surface overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#e7ebf0]">
                  <h3 className="text-[15px] font-bold text-[#182336]">
                    运营最常问的 7 个问题
                  </h3>
                </div>
                <div className="divide-y divide-[#e7ebf0]">
                  {FAQS.map((item, idx) => {
                    const expanded = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(expanded ? null : idx)}
                          className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#f9fbfd] transition-colors"
                        >
                          <span className="text-[13px] font-semibold text-[#182336]">
                            {idx + 1}. {item.q}
                          </span>
                          {expanded ? (
                            <ChevronUp className="w-4 h-4 text-[#54657a] shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#54657a] shrink-0" />
                          )}
                        </button>
                        {expanded && (
                          <div className="px-5 pb-4 text-[13px] text-[#54657a] leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Bottom Footer */}
        <div className="px-6 py-3 bg-white border-t border-[#e4e9ef] flex flex-wrap items-center justify-between gap-3 text-xs text-[#54657a] shrink-0">
          <div className="flex items-center gap-3">
            <span>随时可点击左侧「新手引导」或顶部帮助图标重新打开</span>
            {onShowChecklist && (
              <button
                type="button"
                onClick={() => {
                  onShowChecklist();
                  onClose();
                }}
                className="text-[#215b97] font-semibold hover:underline"
              >
                在工作台显示起步任务清单
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary h-9 px-4 rounded-lg text-[13px] font-semibold"
          >
            知道了，开始使用
          </button>
        </div>
      </div>
    </div>
  );
}

function StepIllustration({ stepIdx }: { stepIdx: number }) {
  if (stepIdx === 0) {
    return (
      <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
          <PanelRight className="w-3.5 h-3.5 text-[#c52b22]" />
          单款侧栏（随手录 1 款）
        </span>
        <span className="text-[#54657a]">随时无缝切换</span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
          <Store className="w-3.5 h-3.5 text-[#145f9a]" />
          上架工作台（批量管几十款）
        </span>
      </div>
    );
  }
  if (stepIdx === 1) {
    return (
      <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-2.5 text-xs">
        <span className="px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
          商品图 / 供货商文案
        </span>
        <ArrowRight className="w-4 h-4 text-[#54657a]" />
        <span className="px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium inline-flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[#145f9a]" />
          匹配机型 + 拟标题 + 套模板
        </span>
        <ArrowRight className="w-4 h-4 text-[#54657a]" />
        <span className="px-3 py-1.5 rounded-lg bg-[#e3f6ee] border border-[#bee9d7] text-[#09694c] font-semibold">
          自动生成规格与报价
        </span>
      </div>
    );
  }
  if (stepIdx === 2) {
    return (
      <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
          <Focus className="w-3.5 h-3.5 text-[#c52b22]" />
          专注审款全键盘过款
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#145f9a]" />
          先预览再批量修改
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e6f2ff] border border-[#c8e1fb] text-[#145f9a] font-semibold">
          <RotateCcw className="w-3.5 h-3.5" />
          改错随时一键撤销
        </span>
      </div>
    );
  }
  return (
    <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-2.5 text-xs">
      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ffebe7] border border-[#f6c5c2] text-[#b62a20] font-semibold">
        <Send className="w-3.5 h-3.5" />
        加入草稿队列
      </span>
      <ArrowRight className="w-4 h-4 text-[#54657a]" />
      <span className="px-3 py-1.5 rounded-lg bg-white border border-[#dce3ea] text-[#182336] font-medium">
        本批结果单（已存 / 待核实 / 待复核）
      </span>
      <ArrowRight className="w-4 h-4 text-[#54657a]" />
      <span className="px-3 py-1.5 rounded-lg bg-[#e3f6ee] border border-[#bee9d7] text-[#09694c] font-semibold">
        去草稿箱确认发布
      </span>
    </div>
  );
}
