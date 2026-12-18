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
  Rocket,
  SlidersHorizontal,
  Store,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';

export type GuideNavKey = 'workbench' | 'import' | 'templates' | 'shops';

interface Props {
  open: boolean;
  isDemoMode: boolean;
  onClose: () => void;
  onJumpTo: (nav: GuideNavKey, guideToast?: string) => void;
}

type GuideTab = 'steps' | 'folders' | 'faq';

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
    targetNav: GuideNavKey;
    toastHint: string;
  };
}

const STEPS: StepDef[] = [
  {
    shortTitle: '1. 准备素材或生成样图',
    title: '第 1 步：把手机壳图片按款装进文件夹',
    subtitle: '一款手机壳建 1 个文件夹，把主图、款式图、详情图放进去就行。',
    badge: '准备工作 · 约 30 秒',
    bullets: [
      '每款手机壳建一个文件夹（例如「KC101_奶油小熊气囊壳」），里面放 3 个子文件夹：主图、SKU图、详情图。',
      '「SKU图」里的图片文件名，就是买家看到的颜色/图案名称（如：奶油白小熊.jpg、磁吸透明小熊.jpg）。',
      '如果你手里暂时没有整理好的图，完全没关系！直接去「素材导入中心」点「生成测试示例素材」，系统会帮你自动生成 2 套标准样图拿来练手。',
    ],
    tip: '怕放错文件夹？可以点上方「文件夹怎么放图」标签看图解，照着放就行。',
    actionLabel: '带我去「素材导入中心」',
    targetNav: 'import',
    toastHint: '第 1 步：点「生成测试示例素材」可一键体验，或点「浏览文件夹」选你自己的图片目录',
  },
  {
    shortTitle: '2. 扫描导入并自动算价',
    title: '第 2 步：一键扫描导入，自动补白边 + 算全机型价格',
    subtitle: '不用手工 P 图，也不用一条条填 14 个手机型号。',
    badge: '省力核心 · 自动处理',
    bullets: [
      '在「素材导入中心」选好素材总文件夹，点「扫描目录」，下方会列出识别到的所有款式。',
      '选择要套用的「默认模板」（比如苹果全系列标准模板）和「默认店铺」，点红色按钮「导入到工作台」。',
      '系统会自动把非正方形（非 1:1）的主图补成正方形（绝不破坏你的原图），并按「颜色款式 × 适用机型」自动算好所有 SKU 的拼单价、单买价和商家编码。',
    ],
    tip: '想提前改好默认机型、价格或标题话术？随时可以去「模板与机型库」里改一次，以后每款都能复用。',
    actionLabel: '去「素材导入中心」导入',
    targetNav: 'import',
    toastHint: '第 2 步：扫描出款式后，选好默认模板与店铺，点击「导入到工作台」',
    secondaryAction: {
      label: '顺便看看「模板与机型库」',
      targetNav: 'templates',
      toastHint: '在这里可以提前设置各品牌适用机型、基准价和「磁吸 +5 元」等自动加价规则',
    },
  },
  {
    shortTitle: '3. 检查标题和价格',
    title: '第 3 步：在工作台快速核对标题、图和价格',
    subtitle: '系统自带「上架体检」，帮你在发之前把超字数和错价拦下来。',
    badge: '防出错 · 快捷精修',
    bullets: [
      '导入完成后会自动回到「上架工作台」。点任意商品的标题或右侧「设置图标」，就能展开详情抽屉改标题、改价或看原图/修图对比。',
      '某款颜色临时断货？在详情里直接点击对应的颜色卡片，就能一键停用该颜色对应的全部机型，不用一行行取消勾选。',
      '新款特别多时，强烈推荐点工作台上的「专注过款」按钮：全屏左边看大图、右边改价，按键盘左右键翻款，效率翻倍！',
    ],
    tip: '看到商品旁有红/橙色体检提示（如标题超 60 字符、含极限词、单买价低于拼单价），顺手点进去改一下再推更稳妥。',
    actionLabel: '带我去「上架工作台」',
    targetNav: 'workbench',
    toastHint: '第 3 步：点击任意商品标题可编辑详情，或点「专注过款」全屏快速核对',
  },
  {
    shortTitle: '4. 扫码登录并推草稿箱',
    title: '第 4 步：先用演练沙盒试一遍，再连真实店铺推草稿箱',
    subtitle: '全程只保存到拼多多「草稿箱」，绝不会擅自上架开卖！',
    badge: '最后一步 · 安心上货',
    bullets: [
      '【新手先练手】看顶部标签显示黄色「演练沙盒」时，在工作台勾选商品 → 点红色按钮「推入草稿箱」，右下角会弹出实时进度条，完全安全零风险。',
      '【连接真实店铺】去「店铺与执行日志」切到「真实拼多多商家后台」→ 点店铺卡片的「打开窗口扫码登录」→ 用拼多多商家版 App 扫码登录。',
      '【遇到滑块/验证码别慌】推送途中若弹出验证码，系统会自动暂停并把浏览器窗口弹到最前面；你手动滑完后，点顶部黄色条里的「完成验证并继续」即可无缝续跑。',
    ],
    tip: '新手建议保持右上角为「前台可视填表」，可以亲眼看着浏览器自动帮你填标题、传图并点保存草稿。',
    actionLabel: '带我去「店铺与执行日志」',
    targetNav: 'shops',
    toastHint: '第 4 步：可先用「演练沙盒」体验推送，准备上真店时切到「真实拼多多商家后台」并扫码登录',
  },
];

const GLOSSARY: Array<{ term: string; plain: string; tag: string }> = [
  {
    term: '演练沙盒',
    tag: '安全练手',
    plain: '内置的“假拼多多发布页”。在这个模式下点推送，只会在本地演练，完全不会动你的真实店铺。',
  },
  {
    term: '真实拼多多后台',
    tag: '正式干活',
    plain: '连接拼多多官方商家后台。扫码登录后，自动帮你把商品资料填进真实店铺的草稿箱。',
  },
  {
    term: '前台可视填表',
    tag: '推荐新手',
    plain: '自动填表时会把浏览器窗口弹出来，你能亲眼看到每一步操作，遇到验证码也方便直接处理。',
  },
  {
    term: '后台静默填表',
    tag: '老手省心',
    plain: '浏览器藏在后台悄悄填表，不弹窗口打扰你做别的事（只有弹验证码时才会自动把窗口唤出来）。',
  },
  {
    term: '模板与机型库',
    tag: '一次配置',
    plain: '提前把苹果/华为常见型号、默认发货承诺、运费模板存成“样板”，以后每上新款直接套用，省得重复选。',
  },
  {
    term: '双规格 SKU 矩阵',
    tag: '自动组合',
    plain: '把「颜色款式」和「适用手机型号」自动两两配对。比如 3 个颜色 × 14 个机型 = 自动生成 42 条价格和库存。',
  },
];

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: '点「推入草稿箱」会不会直接把商品上架卖出去？',
    a: '绝对不会！系统最后一步只会点击「保存草稿」，商品会安安静静存到拼多多后台的草稿箱里，等你最后核对无误再手动点上架发布。',
  },
  {
    q: '为什么我打开网页顶上写着「在线演示版」，扫不了我自己电脑里的文件夹？',
    a: 'GitHub Pages 网页链接是纯浏览器在线体验版，网页本身无权读取你电脑硬盘里的图片，也不能控制本机浏览器登录拼多多。想要真正读取本地文件夹并自动填表，请把项目下载到电脑，直接双击文件夹里的「启动看板.bat」运行本地完整版！',
  },
  {
    q: '我的主图不是正方形（1:1），导入前需要自己用 PS 裁吗？',
    a: '不需要！在「素材导入中心」导入时可以选择「补白边 / 边缘色填充 / 模糊延展 / 居中裁剪」，系统会自动另存一份符合拼多多尺寸要求的图片，完全不会修改你的原始图片文件。',
  },
  {
    q: '我有 2 个以上的拼多多店铺，在这里同时用会串号关联吗？',
    a: '不会串号。你在「店铺与执行日志」里每新增一个店铺，系统都会在本地分配独立的浏览器缓存目录（Profile），各店铺登录态完全隔离，并且每个店铺内部按随机间隔一条一条串行推送，防风控更稳妥。',
  },
  {
    q: '为什么推送到一半停住了，顶部冒出一条黄色横幅？',
    a: '这是正常的防风控保护：当拼多多登录过期或弹出滑块验证码时，工具会自动暂停队列并把对应店铺的浏览器弹到最前面。你手工扫码或划完滑块后，回到看板点黄色横幅里的「完成验证并继续」就会自动接着跑剩下的商品。',
  },
  {
    q: '真实拼多多后台推完草稿后，需要去草稿箱看一眼吗？',
    a: '建议看一眼！因为拼多多商家后台发布页偶尔会改版，目前自动工具会自动填好类目、标题、主图、详情图、运费模板并保存草稿；如果遇到后台界面改版导致某些规格输入框没填进去，可以直接在草稿箱里顺手补齐，或在「店铺与执行日志 → 页面控件抓取与校准」里更新一下按钮定位。',
  },
];

export function OnboardingGuideModal({
  open,
  isDemoMode,
  onClose,
  onJumpTo,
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
      onClick={onClose}
      className="fixed inset-0 z-[88] bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] bg-white rounded-2xl shadow-[0_24px_64px_-12px_rgba(15,23,42,0.3)] ring-1 ring-slate-900/10 flex flex-col overflow-hidden animate-pop-in"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-rose-50/70 via-white to-amber-50/50 border-b border-slate-200/80 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ef443a] to-[#c8231a] text-white flex items-center justify-center shadow-[0_3px_10px_-2px_rgba(224,46,36,0.4)] shrink-0 mt-0.5">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  新手 3 分钟上手教程
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-medium">
                  <ShieldCheck className="w-3 h-3" />
                  只存草稿箱 · 不会误上架
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                不用懂任何代码或专业术语，跟着下面 4 步走一遍，以后上新款手机壳只要点几下鼠标。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            title="关闭教程 (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Clarification Strip */}
        {isDemoMode && (
          <div className="px-6 py-2 bg-amber-50/90 border-b border-amber-200/70 text-xs text-amber-900 flex items-center justify-between gap-3 shrink-0">
            <span>
              <strong>小提示：</strong>
              你现在打开的是<strong>网页在线体验版</strong>，可以直接随便点按钮熟悉流程；想扫描自己电脑的真实文件夹并连接拼多多后台，请把仓库下载到电脑后双击{' '}
              <code className="px-1.5 py-0.5 rounded bg-white border border-amber-200 font-mono text-[11px]">
                启动看板.bat
              </code>
              。
            </span>
          </div>
        )}

        {/* Section Tabs */}
        <div className="px-6 pt-3 bg-white border-b border-slate-200/80 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('steps')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'steps'
                ? 'border-[#e02e24] text-[#e02e24]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Rocket className="w-3.5 h-3.5" />
            手把手 4 步走通
          </button>
          <button
            type="button"
            onClick={() => setTab('folders')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'folders'
                ? 'border-[#e02e24] text-[#e02e24]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            文件夹怎么放图（图解）
          </button>
          <button
            type="button"
            onClick={() => setTab('faq')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'faq'
                ? 'border-[#e02e24] text-[#e02e24]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            名词大白话 & 常见问题
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#F8F9FB]">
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
                          ? 'bg-white border-rose-200 shadow-xs ring-2 ring-[#e02e24]/15'
                          : 'bg-white/60 border-slate-200/70 hover:bg-white'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          active
                            ? 'bg-[#e02e24] text-white'
                            : passed
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {passed ? '✓' : idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-semibold truncate ${
                            active ? 'text-slate-900' : 'text-slate-600'
                          }`}
                        >
                          {item.shortTitle}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.badge}
                        </div>
                      </div>
                    </button>
                  );
                })}

                <div className="mt-3 p-3 rounded-xl bg-white/80 border border-slate-200/70 text-[11px] text-slate-500 leading-relaxed space-y-1">
                  <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    最快上手路线
                  </div>
                  <p>
                    点 <strong>素材导入中心</strong> → 点 <strong>生成测试示例素材</strong> → 点 <strong>导入到工作台</strong> → 勾 1 个款点 <strong>推入草稿箱</strong>，1 分钟就能看懂全流程！
                  </p>
                </div>
              </div>

              {/* Active Step Card (Right) */}
              <div className="md:col-span-8 card-surface p-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-full bg-rose-50 text-[#e02e24] text-[11px] font-semibold border border-rose-200/80">
                      {step.badge}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      步骤 {stepIdx + 1} / {STEPS.length}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {step.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">{step.subtitle}</p>
                  </div>

                  {/* Step Visual Mini-Diagram */}
                  <StepIllustration stepIdx={stepIdx} />

                  <ul className="space-y-2.5">
                    {step.bullets.map((line, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed"
                      >
                        <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {i + 1}
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/80 border border-amber-200/70 text-xs text-amber-900 leading-relaxed">
                    <strong>贴心提示：</strong>
                    {step.tip}
                  </div>
                </div>

                {/* Step Footer Controls */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                      disabled={stepIdx === 0}
                      className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-40"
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
                        className="btn-dark inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-medium"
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
                        onClick={() =>
                          onJumpTo(
                            step.secondaryAction!.targetNav,
                            step.secondaryAction!.toastHint,
                          )
                        }
                        className="btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium"
                      >
                        {step.secondaryAction.label}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onJumpTo(step.targetNav, step.toastHint)}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold"
                    >
                      {step.actionLabel}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'folders' && (
            <div className="space-y-4">
              <div className="card-surface p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    照着这个结构摆图片，导入一次成功
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    只需要在电脑里建一个总文件夹，里面「每一款手机壳一个子文件夹」，再放 3 个图片小文件夹即可。
                  </p>
                </div>

                {/* Visual Folder Tree */}
                <div className="card-inset p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>你的素材总目录</span>
                    <span className="text-[11px] font-normal text-slate-500">
                      （比如 D:\手机壳素材\12月新款 — 扫描时就选这个总目录）
                    </span>
                  </div>

                  <div className="pl-5 border-l-2 border-slate-200 space-y-3 ml-2">
                    {/* Case 1 */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
                        <Folder className="w-4 h-4 text-sky-500 shrink-0" />
                        <span className="font-mono bg-white px-2 py-0.5 rounded border border-slate-200">
                          KC101_奶油小熊气囊壳
                        </span>
                        <span className="text-[11px] font-normal text-slate-500">
                          「下划线前面 = 货号/款号」，「后面 = 款式名称」（也可以直接写中文名）
                        </span>
                      </div>

                      <div className="pl-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                            <ImageIcon className="w-3.5 h-3.5 text-rose-500" />
                            主图/
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            01_主图.jpg, 02_主图.jpg
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug pt-0.5">
                            放商品轮播图（建议 1~10 张），非正方形会自动补白边。
                          </p>
                        </div>

                        <div className="bg-white rounded-xl border border-rose-200 p-3 space-y-1 ring-1 ring-rose-500/10">
                          <div className="flex items-center gap-1.5 font-semibold text-[#e02e24]">
                            <ImageIcon className="w-3.5 h-3.5" />
                            SKU图/（最重要）
                          </div>
                          <div className="font-mono text-[11px] text-slate-700">
                            奶油白小熊.jpg, 磁吸透明.jpg
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug pt-0.5">
                            <strong>图片文件名 = 买家选的颜色名！</strong>带「磁吸 / 支架」还会自动加价。
                          </p>
                        </div>

                        <div className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                            <ImageIcon className="w-3.5 h-3.5 text-indigo-500" />
                            详情图/
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            01_详情.jpg, 02_详情.jpg
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug pt-0.5">
                            放商品详情页长图，按文件名数字顺序上传。
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Optional Excel */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-mono bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-800 font-medium">
                        手机壳批量补充表.xlsx
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                        可选 · 没有也能导入
                      </span>
                      <span className="text-[11px] text-slate-500">
                        只有想给不同款式单独指定标题、拼单价、模板或店铺时才需要，导入页可一键下载表格模板。
                      </span>
                    </div>
                  </div>
                </div>

                {/* Do & Don't */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 space-y-1.5">
                    <div className="font-semibold text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      推荐做法
                    </div>
                    <ul className="space-y-1 text-emerald-900/90 list-disc list-inside leading-relaxed">
                      <li>SKU 图用中文起名：<code>焦糖棕小熊.jpg</code>、<code>磁吸透明.jpg</code></li>
                      <li>扫描时直接选最外层的「总目录」，一次导入 10~50 款</li>
                      <li>Windows 右键复制路径带双引号直接粘贴，系统会自动清理</li>
                    </ul>
                  </div>
                  <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-3.5 space-y-1.5">
                    <div className="font-semibold text-rose-800 flex items-center gap-1.5">
                      <XCircle className="w-4 h-4" />
                      新手常见踩坑
                    </div>
                    <ul className="space-y-1 text-rose-900/90 list-disc list-inside leading-relaxed">
                      <li>把所有图片直接散放在总目录里（没按款建子文件夹）</li>
                      <li>SKU 图起名叫 <code>1.jpg</code>、<code>2.jpg</code>，导致款式名变成数字 1、2</li>
                      <li>扫描时点进太深一层（选进了「主图」里面），导致扫不到款式</li>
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
                    className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                  >
                    去「素材导入中心」试一下
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'faq' && (
            <div className="space-y-5">
              {/* Plain Glossary */}
              <div className="card-surface p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    界面上的几个词都是啥意思？（大白话版）
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {GLOSSARY.map((g) => (
                    <div
                      key={g.term}
                      className="card-inset p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {g.term}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-semibold text-slate-600">
                          {g.tag}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {g.plain}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* FAQ Accordion */}
              <div className="card-surface overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">
                    新手最常问的 6 个问题
                  </h3>
                </div>
                <div className="divide-y divide-slate-100">
                  {FAQS.map((item, idx) => {
                    const expanded = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenFaqIdx(expanded ? null : idx)
                          }
                          className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                        >
                          <span className="text-xs font-semibold text-slate-800">
                            {idx + 1}. {item.q}
                          </span>
                          {expanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </button>
                        {expanded && (
                          <div className="px-5 pb-4 text-xs text-slate-600 leading-relaxed">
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
        <div className="px-6 py-3 bg-white border-t border-slate-200/80 flex items-center justify-between gap-3 text-xs text-slate-500 shrink-0">
          <span>
            以后随时可以点左下角或右上角的「新手教程」重新打开查看
          </span>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary px-4 py-1.5 rounded-xl text-xs font-semibold"
          >
            我明白了，开始使用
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
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200/80">
          <Folder className="w-4 h-4 text-amber-500" />
          <span className="font-mono font-semibold text-slate-800">
            KC101_奶油小熊
          </span>
        </div>
        <ArrowRight className="w-4 h-4 text-slate-400" />
        <div className="flex items-center gap-1.5">
          <span className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-medium border border-rose-200/70">
            主图/
          </span>
          <span className="px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-700 font-medium border border-sky-200/70">
            SKU图/
          </span>
          <span className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-medium border border-indigo-200/70">
            详情图/
          </span>
        </div>
      </div>
    );
  }
  if (stepIdx === 1) {
    return (
      <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-2.5 text-xs">
        <span className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium">
          3 张颜色 SKU 图
        </span>
        <span className="text-slate-400 font-bold">×</span>
        <span className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium inline-flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-sky-600" />
          模板 14 款机型
        </span>
        <ArrowRight className="w-4 h-4 text-slate-400" />
        <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
          自动生成 42 条定价与编码
        </span>
      </div>
    );
  }
  if (stepIdx === 2) {
    return (
      <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
          单款抽屉改价 / 停用颜色
        </span>
        <span className="text-slate-300">或</span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">
          专注过款 · 键盘一路翻完
        </span>
      </div>
    );
  }
  return (
    <div className="card-inset p-3.5 flex flex-wrap items-center justify-center gap-2.5 text-xs">
      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700">
        <Store className="w-3.5 h-3.5 text-[#e02e24]" />
        扫码登录店铺
      </span>
      <ArrowRight className="w-4 h-4 text-slate-400" />
      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[#e02e24] font-semibold">
        <Rocket className="w-3.5 h-3.5" />
        推入草稿箱
      </span>
      <ArrowRight className="w-4 h-4 text-slate-400" />
      <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
        核对无误再手动发布
      </span>
    </div>
  );
}
