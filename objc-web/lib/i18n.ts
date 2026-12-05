export type Locale = "zh-Hans" | "en";

export const brandCampaign = "Explore software. Create with AI.";

export type Dict = {
  brandTagline: string;
  brandHeadline: string;
  brandSubtitle: string;
  supportingSlogan: string;
  icpLicense: string;
  searchPlaceholder: string;
  navDiscover: string;
  navLibrary: string;
  signIn: string;
  allProjects: string;
  filters: string;
  reset: string;
  sortLabel: string;
  sortLatest: string;
  sortFeatured: string;
  clear: string;
  emptyTitle: string;
  emptyBody: string;
  apiOffline: string;
  projectUnit: (n: number) => string;
  groups: {
    platform: string;
    language: string;
    framework: string;
    availability: string;
    form: string;
    maintenance: string;
    build: string;
    updated: string;
  };
  updatedWithin: { d30: string; d365: string };
  offers: string;
  releases: string;
  knownIssues: string;
  whatWorks: string;
  notImplemented: string;
  specs: string;
  truth: string;
  maintenance: string;
  maturity: string;
  sourceOrigin: string;
  aiMethod: string;
  getFree: string;
  showOnly: string;
  purchase: string;
  notWired: string;
  back: string;
  stale: string;
  buildDeclared: string;
  runtimeDeclared: string;
  unverifiedShort: string;
  latestBuild: string;
  historicalPass: string;
  notFound: string;
  languageNotice: string;
  detail: {
    gallery: string;
    noMedia: string;
    files: string;
    platformHosted: string;
    released: string;
    declared: string;
    platformVerified: string;
    historicalPass: string;
    firstPass: string;
    envUnit: string;
    versionNotes: string;
    install: string;
    allVersions: string;
    specsLatest: string;
    unmaintained: string;
    blocked: string;
    historicalNote: string;
    truth1: string;
    truth2: string;
    openLink: string;
    about: string;
    originTitle: string;
    originalAuthor: string;
    upstreamProject: string;
    originalLicense: string;
    upstreamVersion: string;
    curatedBy: string;
    licenseUnknown: string;
    redistributionLabel: string;
    redistribution: Record<string, string>;
    thirdPartyNote: string;
    delivery: Record<string, string>;
    scope: Record<string, string>;
    priceLogin: string;
    pricePublic: string;
    versionKey: string;
    noVersion: string;
    fileUnit: (n: number) => string;
    fileDetail: string;
    zoom: string;
  };
};

export const dict: Record<string, Dict> = {
  "zh-Hans": {
    brandTagline: "面向 AI 时代软件创造者的项目探索平台。",
    brandHeadline: "创造，从探索开始。",
    brandSubtitle: "发现真实的软件成果，探索新的可能，创造属于自己的软件。",
    supportingSlogan: "不必从零开始。",
    icpLicense: "京ICP备19030687号-2",
    searchPlaceholder: "搜索项目、玩法或功能…",
    navDiscover: "发现",
    navLibrary: "我的项目库",
    signIn: "登录",
    allProjects: "全部项目",
    filters: "筛选",
    reset: "重置",
    sortLabel: "排序",
    sortLatest: "最新",
    sortFeatured: "精选",
    clear: "清除",
    emptyTitle: "没有匹配的项目",
    emptyBody: "试试减少筛选条件，或换一个关键词。",
    apiOffline: "暂时无法加载，请重试。",
    projectUnit: (n) => `${n} 个项目`,
    groups: {
      platform: "平台",
      language: "语言",
      framework: "框架",
      availability: "获取方式",
      form: "项目形态",
      maintenance: "维护状态",
      build: "编译状态",
      updated: "更新时间",
    },
    updatedWithin: { d30: "近 30 天", d365: "近一年" },
    offers: "获取方式",
    releases: "版本",
    knownIssues: "已知问题",
    whatWorks: "已实现",
    notImplemented: "未实现",
    specs: "技术规格",
    truth: "真实性说明",
    maintenance: "维护",
    maturity: "完成度",
    sourceOrigin: "源码权属",
    aiMethod: "开发方式",
    getFree: "免费获取",
    showOnly: "仅展示",
    purchase: "购买（P1）",
    notWired: "外链入口",
    back: "返回发现页",
    stale: "验证已超过 180 天",
    buildDeclared: "构建（申报）",
    runtimeDeclared: "运行（申报）",
    unverifiedShort: "未验证",
    latestBuild: "平台最近验证",
    historicalPass: "历史通过环境",
    notFound: "项目不存在或不可见",
    languageNotice: "此内容暂无目标语言版本，以下为原文。",
    detail: {
      gallery: "展示资料",
      noMedia: "该项目尚未上传展示资料",
      files: "文件",
      platformHosted: "平台托管",
      released: "发布于",
      declared: "作者申报",
      platformVerified: "平台验证",
      historicalPass: "历史通过",
      firstPass: "首次",
      envUnit: "个环境",
      versionNotes: "版本说明",
      install: "安装与运行",
      allVersions: "全部版本",
      specsLatest: "技术规格（最新版本）",
      unmaintained: "已停止维护",
      blocked: "已暂停下载",
      historicalNote: "历史资料",
      truth1: "已知问题随页面公开展示，不做隐藏。",
      truth2: "验证等级由记录派生，平台不提供人工「设为已验证」。",
      openLink: "打开链接",
      about: "项目说明",
      originTitle: "项目来源与贡献",
      originalAuthor: "原始作者",
      upstreamProject: "原始项目",
      originalLicense: "原始许可证",
      upstreamVersion: "上游版本",
      curatedBy: "平台整理",
      licenseUnknown: "未知（如实标注）",
      redistributionLabel: "再分发",
      redistribution: {
        allowed: "允许再分发",
        restricted: "有条件再分发",
        prohibited: "禁止再分发",
        unknown: "再分发未确认",
      },
      thirdPartyNote: "第三方资源说明",
      delivery: {
        source: "源码",
        binary: "编译产物",
        demo: "试玩 / 演示",
        repository: "开源仓库",
        license: "商业授权",
      },
      scope: {
        single_release: "仅含当前版本",
        all_releases: "含当前全部版本",
        include_future: "含后续更新",
      },
      priceLogin: "免费",
      pricePublic: "公开",
      versionKey: "版本",
      noVersion: "尚未发布版本，本项目目前仅提供展示资料",
      fileUnit: (n) => `${n} 个文件`,
      fileDetail: "文件详情",
      zoom: "查看原图",
    },
  },
  en: {
    brandTagline: "A project exploration platform for software creators in the AI era.",
    brandHeadline: "Creation begins with exploration.",
    brandSubtitle: "Discover real software projects, explore new possibilities, and build something of your own.",
    supportingSlogan: "Don't start from scratch.",
    icpLicense: "京ICP备19030687号-2",
    searchPlaceholder: "Projects, features, or gameplay…",
    navDiscover: "Discover",
    navLibrary: "Library",
    signIn: "Sign in",
    allProjects: "All projects",
    filters: "Filters",
    reset: "Reset",
    sortLabel: "Sort",
    sortLatest: "Latest",
    sortFeatured: "Featured",
    clear: "clear",
    emptyTitle: "No matching projects",
    emptyBody: "Try removing a filter or a different keyword.",
    apiOffline: "Could not load this page. Try again.",
    projectUnit: (n) => (n === 1 ? "1 project" : `${n} projects`),
    groups: {
      platform: "Platform",
      language: "Language",
      framework: "Framework",
      availability: "Availability",
      form: "Project form",
      maintenance: "Maintenance",
      build: "Build status",
      updated: "Updated",
    },
    updatedWithin: { d30: "Last 30 days", d365: "Last year" },
    offers: "How to get it",
    releases: "Versions",
    knownIssues: "Known issues",
    whatWorks: "Implemented",
    notImplemented: "Not implemented",
    specs: "Tech specs",
    truth: "Truthfulness",
    maintenance: "Maintenance",
    maturity: "Maturity",
    sourceOrigin: "Source origin",
    aiMethod: "Development",
    getFree: "Get for free",
    showOnly: "Showcase",
    purchase: "Buy (P1)",
    notWired: "External link",
    back: "Back to discover",
    stale: "Verified over 180 days ago",
    buildDeclared: "Declared build",
    runtimeDeclared: "Declared runtime",
    unverifiedShort: "Unverified",
    latestBuild: "Latest platform check",
    historicalPass: "Historically passed",
    notFound: "Project not found or not visible",
    languageNotice: "This content has no translation yet; showing the original.",
    detail: {
      gallery: "Media",
      noMedia: "No media uploaded yet",
      files: "files",
      platformHosted: "Platform hosted",
      released: "Released",
      declared: "Author-declared",
      platformVerified: "Platform-verified",
      historicalPass: "Previously passed",
      firstPass: "first",
      envUnit: "environments",
      versionNotes: "Release notes",
      install: "Install & run",
      allVersions: "All versions",
      specsLatest: "Specs (latest)",
      unmaintained: "Unmaintained",
      blocked: "Downloads suspended",
      historicalNote: "Historical material",
      truth1: "Known issues are always shown in public, never hidden.",
      truth2: "Verification levels are derived from records; there is no manual override.",
      openLink: "Open link",
      about: "About",
      originTitle: "Origin & contributions",
      originalAuthor: "Original author",
      upstreamProject: "Original project",
      originalLicense: "Original license",
      upstreamVersion: "Upstream version",
      curatedBy: "Platform curation",
      licenseUnknown: "Unknown (stated as-is)",
      redistributionLabel: "Redistribution",
      redistribution: {
        allowed: "Redistribution allowed",
        restricted: "Conditional redistribution",
        prohibited: "Redistribution prohibited",
        unknown: "Redistribution unconfirmed",
      },
      thirdPartyNote: "Third-party resources",
      delivery: {
        source: "Source code",
        binary: "Build",
        demo: "Demo",
        repository: "Repository",
        license: "Commercial license",
      },
      scope: {
        single_release: "This version only",
        all_releases: "All current versions",
        include_future: "Includes future updates",
      },
      priceLogin: "Free",
      pricePublic: "Public",
      versionKey: "Version",
      noVersion: "No published version — showcase only",
      fileUnit: (n) => `${n} file${n === 1 ? "" : "s"}`,
      fileDetail: "File details",
      zoom: "View original",
    },
  },
};

export function getDict(locale: string): Dict {
  return dict[locale] ?? dict["zh-Hans"];
}

type Lex = {
  form: Record<string, string>;
  maturity: Record<string, string>;
  maintenance: Record<string, string>;
  development: Record<string, string>;
  origin: Record<string, string>;
  purpose: Record<string, string>;
  level: Record<string, string>;
  /** 封面角标空间有限，用短标签；完整说法留给详情页 */
  levelShort: Record<string, string>;
  availability: Record<string, string>;
  /** 卡片上用短标签，详情页用完整说法 */
  availabilityShort: Record<string, string>;
  build: Record<string, string>;
  runtime: Record<string, string>;
};

// 系统词表必须完整双语；项目内容允许原文回退并提示。
const zh: Lex = {
  form: {
    gui_app: "GUI 应用",
    game: "游戏",
    cli: "命令行",
    server: "服务端",
    library: "组件",
    template: "模板",
    historical: "历史项目",
    unfinished: "未完成",
  },
  maturity: { concept: "概念", prototype: "原型", in_progress: "开发中", usable: "可用", complete: "完整" },
  maintenance: {
    unknown: "状态未说明",
    active: "活跃维护",
    low_activity: "低频维护",
    unmaintained: "停止维护",
    archived: "已归档",
  },
  development: {
    handwritten: "人工编写",
    ai_assisted: "AI 辅助",
    ai_generated: "AI 生成",
    mixed: "混合",
    unknown: "未说明",
  },
  origin: {
    self_authored: "原创",
    work_for_hire: "委托开发",
    licensed: "已获授权",
    open_source_derivative: "开源衍生",
    third_party_resale: "代理销售",
  },
  purpose: {
    live: "运行截图",
    historical: "历史资料",
    concept: "概念示意",
    technical: "技术说明",
    artwork: "封面",
  },
  level: { L3: "运行已验证", L2: "构建已验证", L1: "作者声明", L0: "未验证" },
  levelShort: { L3: "运行验证", L2: "构建验证", L1: "作者声明", L0: "" },
  availability: { free: "免费获取", paid: "付费", open_source: "开源", demo: "提供试玩", showcase: "仅展示" },
  availabilityShort: { free: "免费", paid: "付费", open_source: "开源", demo: "试玩", showcase: "仅展示" },
  build: { passing: "构建可通过", failing: "当前无法构建", partial: "部分可构建", unknown: "未验证编译" },
  runtime: { running: "可运行", not_running: "无法运行", partial: "部分可用", unknown: "未说明" },
};

const en: Lex = {
  form: {
    gui_app: "GUI app",
    game: "Game",
    cli: "CLI",
    server: "Server",
    library: "Library",
    template: "Template",
    historical: "Historical",
    unfinished: "Unfinished",
  },
  maturity: {
    concept: "Concept",
    prototype: "Prototype",
    in_progress: "In progress",
    usable: "Usable",
    complete: "Complete",
  },
  maintenance: {
    unknown: "Maintenance unknown",
    active: "Actively maintained",
    low_activity: "Low activity",
    unmaintained: "Unmaintained",
    archived: "Archived",
  },
  development: {
    handwritten: "Handwritten",
    ai_assisted: "AI assisted",
    ai_generated: "AI generated",
    mixed: "Mixed",
    unknown: "Unknown",
  },
  origin: {
    self_authored: "Original",
    work_for_hire: "Work for hire",
    licensed: "Licensed",
    open_source_derivative: "Open-source derivative",
    third_party_resale: "Authorized resale",
  },
  purpose: {
    live: "Live screenshot",
    historical: "Historical",
    concept: "Concept",
    technical: "Technical",
    artwork: "Artwork",
  },
  level: { L3: "Runtime verified", L2: "Build verified", L1: "Author claim", L0: "Unverified" },
  levelShort: { L3: "Runtime", L2: "Build", L1: "Claimed", L0: "" },
  availability: { free: "Free", paid: "Paid", open_source: "Open source", demo: "Demo", showcase: "Showcase" },
  availabilityShort: { free: "Free", paid: "Paid", open_source: "Open source", demo: "Demo", showcase: "Showcase" },
  build: { passing: "Builds", failing: "Needs repair", partial: "Partly builds", unknown: "Build unverified" },
  runtime: { running: "Runs", not_running: "Does not run", partial: "Partly works", unknown: "Unknown" },
};

const lexicon: Record<string, Lex> = { "zh-Hans": zh, en };

export function lex(locale: string): Lex {
  return lexicon[locale] ?? zh;
}

/** 平台优先，其次语言、框架、用途。 */
const KIND_RANK: Record<string, number> = { platform: 0, language: 1, framework: 2, environment: 3, topic: 4 };

export function orderTags<T extends { kind: string; name: string }>(tags: T[]): T[] {
  return [...tags].sort((a, b) => (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9));
}

const ui = {
  "zh-Hans": {
    navigation: "主导航", switchLanguage: "切换到英文", search: "搜索", searchShortcut: "按 / 打开搜索",
    explore: "探索项目", loading: "正在载入…", retry: "重试", remove: "移除", close: "关闭",
    previous: "上一张", next: "下一张", quickAccess: "查看获取方式", previewClaim: "预览态不可领取",
    claimError: "领取失败，请重试。", noCover: "暂无封面", sizeUnknown: "大小待补充", channels: "分发渠道",
    automaticChannel: "下载时由服务端选择可用渠道。", downloadInfo: "下载信息", accessCode: "提取码",
    copyCode: "复制提取码", copied: "已复制", copyFailed: "复制失败，可手动复制提取码。",
    visitChannel: "前往分发渠道", networkError: "请求失败，请重试。", noChannel: "该文件当前没有可用渠道。",
    downloadDenied: "无法下载", signInLibrary: "请先登录查看已获取的项目", signOut: "退出登录", signOutFailed: "退出登录失败，请重试。",
    searchTrigger: "搜索项目", globalSearch: "搜索项目", globalSearchHint: "输入项目名称、功能、玩法、效果或技术关键词。", searchKeyHelp: "Enter 搜索 · Esc 关闭",
    editSearch: "修改搜索词", clearFilters: "清除筛选", viewResults: "查看结果",
    searchExamples: "也可以试试搜索这些已发布项目",
    experienceEvidence: "体验与验证", tryDemo: "打开试玩", demoPackage: "查看试玩包", demoSignIn: "登录后可获取试玩包",
    noDemo: "当前暂无可用试玩入口", demoBlocked: "当前无法获取试玩",
    noEvidenceRelease: "暂无发布版本可核对", evidenceVersion: "验证信息对应",
    latestBuildEvidence: "最近构建验证", latestRunEvidence: "最近运行验证",
    verifiedPass: "通过", verifiedFail: "失败", verifiedSkipped: "未执行", verifiedUnknown: "暂无验证记录", verifiedInconclusive: "结果不确定",
    displayLevel: "验证等级", noticesLastUpdated: "最后更新", noticesOutdated: "可能无法在最新环境运行，使用前请先看已知问题。",
    noticesHistoricalEnv: "原环境", noticesHistoricalBuild: "当前环境可能无法直接构建。",
    noticesHistoricalUnknown: "原环境未在版本信息中登记，详见展示资料。",
    noticesBlocked: "平台正在核查。", ownershipNote: "权属", dependencyNote: "依赖说明",
    accountMenu: "账号菜单", register: "注册", sessionLoading: "正在确认登录状态",
    sessionExpired: "登录已过期，请重新登录。", sessionUnavailable: "暂时无法确认登录状态。",
    accountSigningOut: "正在退出…", authFailed: "登录或注册未完成，请重试。",
    authSignUp: "注册并登录", authDisplayName: "昵称", authEmail: "邮箱", authPassword: "密码（至少 8 位）",
    authClaim: "登录后可继续获取这个项目。", authIntro: "登录后可领取免费项目。",
    authToSignUp: "没有账号？注册", authToSignIn: "已有账号？登录", authBack: "返回发现页",
    libraryIntro: "在这里查看你已获取的项目、授权和工程文件。",
    libraryEmptyHint: "从发现页找一个感兴趣的项目。获取后，文件和授权会保存在这里。",
    libraryUnavailable: "暂时无法载入项目库",
    versionPreview: "这里显示该版本的文件资料，实际可获取的文件以项目库中的授权为准。",
    authInvalidCredentials: "邮箱或密码错误。", authRateLimited: "操作过于频繁，请稍后再试。",
    downloadExpired: "链接已过期，请关闭窗口并重新获取。",
    claimSignInHint: "登录后可免费领取。",
    showOnlyHint: "可以浏览项目资料，目前没有可获取的文件或外部交付入口。",
    outcomesAndLimits: "成果与限制", contact: "联系 objc.com",
    emptyLibrary: "还没有获取任何项目", noFiles: "该权益暂无文件", getFile: "获取",
    available: "可下载", projectDelisted: "项目已下架", releaseDisabled: "当前不可下载", blocked: "禁止下载",
    checksumUnknown: "SHA-256 未核实", license: "授权", expires: "链接有效期", aboutMaturity: "完成度说明",
    providers: { platform: "平台托管", baidu: "百度网盘", quark: "夸克网盘", aliyun_drive: "阿里云盘", google_drive: "Google Drive", github: "GitHub", gitlab: "GitLab", gitee: "Gitee", official: "官方渠道", other: "其他渠道" },
  },
  en: {
    navigation: "Main navigation", switchLanguage: "Switch to Chinese", search: "Search", searchShortcut: "Press / to open search",
    explore: "Explore projects", loading: "Loading…", retry: "Try again", remove: "Remove", close: "Close",
    previous: "Previous image", next: "Next image", quickAccess: "See access options", previewClaim: "Claiming is disabled in preview",
    claimError: "Could not claim this project. Try again.", noCover: "No cover", sizeUnknown: "Size unknown", channels: "Distribution",
    automaticChannel: "The server selects an available channel when you download.", downloadInfo: "Download information", accessCode: "Access code",
    copyCode: "Copy access code", copied: "Copied", copyFailed: "Copy failed. Copy the access code manually.",
    visitChannel: "Open provider", networkError: "The request failed. Try again.", noChannel: "This file has no available channel.",
    downloadDenied: "Download denied", signInLibrary: "Sign in to see your library", signOut: "Sign out", signOutFailed: "Couldn't sign out. Try again.",
    searchTrigger: "Search", globalSearch: "Search projects", globalSearchHint: "Search by project name, feature, gameplay idea, outcome, or technology.", searchKeyHelp: "Enter to search · Esc to close",
    editSearch: "Edit search", clearFilters: "Clear filters", viewResults: "View results",
    searchExamples: "Try looking for one of these published projects",
    experienceEvidence: "Experience and evidence", tryDemo: "Open demo", demoPackage: "See demo package", demoSignIn: "Sign in to get the demo package",
    noDemo: "No playable demo currently available", demoBlocked: "Demo access is currently unavailable",
    noEvidenceRelease: "No published release to verify", evidenceVersion: "Evidence for",
    latestBuildEvidence: "Most recent build check", latestRunEvidence: "Most recent run check",
    verifiedPass: "Passed", verifiedFail: "Failed", verifiedSkipped: "Skipped", verifiedUnknown: "No verification record", verifiedInconclusive: "Inconclusive",
    displayLevel: "Verification level", noticesLastUpdated: "Last updated", noticesOutdated: "May not run in current environments. Check the known issues before use.",
    noticesHistoricalEnv: "Original environment", noticesHistoricalBuild: "It may not build in current environments.",
    noticesHistoricalUnknown: "The original environment is absent from release records. See the project media.",
    noticesBlocked: "Under review by the platform.", ownershipNote: "Source rights", dependencyNote: "Dependency notes",
    accountMenu: "Account menu", register: "Sign up", sessionLoading: "Checking sign-in status",
    sessionExpired: "Your session has expired. Sign in again.", sessionUnavailable: "We couldn’t check your sign-in status.",
    accountSigningOut: "Signing out…", authFailed: "We couldn’t sign you in. Try again.",
    authSignUp: "Create account", authDisplayName: "Display name", authEmail: "Email", authPassword: "Password (min 8)",
    authClaim: "Sign in to continue getting this project.", authIntro: "Sign in to claim free projects.",
    authToSignUp: "No account? Sign up", authToSignIn: "Have an account? Sign in", authBack: "Back to discover",
    libraryIntro: "Find the projects you’ve acquired, along with their licenses and files.",
    libraryEmptyHint: "Explore projects to find a starting point. Once you acquire one, its files and license will appear here.",
    libraryUnavailable: "Couldn’t load your library",
    versionPreview: "File information is for this version. Your library shows the files covered by your access.",
    authInvalidCredentials: "Incorrect email or password.", authRateLimited: "Too many attempts. Try again later.",
    downloadExpired: "This link has expired. Close the dialog and request the file again.",
    claimSignInHint: "Sign in to claim for free.",
    showOnlyHint: "Project materials are available to browse. There are currently no files or external delivery links.",
    outcomesAndLimits: "Outcomes and limitations", contact: "Contact objc.com",
    emptyLibrary: "Your library is empty", noFiles: "This entitlement has no files", getFile: "Get",
    available: "Available", projectDelisted: "Project delisted", releaseDisabled: "Download unavailable", blocked: "Downloads blocked",
    checksumUnknown: "SHA-256 unverified", license: "License", expires: "Link expiration", aboutMaturity: "Maturity notes",
    providers: { platform: "Platform storage", baidu: "Baidu Netdisk", quark: "Quark Drive", aliyun_drive: "Aliyun Drive", google_drive: "Google Drive", github: "GitHub", gitlab: "GitLab", gitee: "Gitee", official: "Official channel", other: "Other channel" },
  },
} satisfies Record<Locale, { providers: Record<string, string> } & Record<string, string | Record<string, string>>>;

export function uiCopy(locale: string) {
  return locale === "en" ? ui.en : ui["zh-Hans"];
}

export function providerLabel(locale: string, provider: string) {
  const labels: Record<string, string> = uiCopy(locale).providers;
  return labels[provider] ?? provider;
}
