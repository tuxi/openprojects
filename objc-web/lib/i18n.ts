export type Locale = "zh-Hans" | "en";

export type Dict = {
  brandTagline: string;
  slogan: string;
  sloganSub: string;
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
    brandTagline: "软件项目市场",
    slogan: "不必从零开始。",
    sloganSub: "发现项目，探索源码，创造属于自己的产品。",
    icpLicense: "京ICP备19030687号-2",
    searchPlaceholder: "搜索项目、语言或框架…",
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
    apiOffline: "服务端未连接，当前展示为空。",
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
      priceLogin: "免费（需登录）",
      pricePublic: "公开",
      versionKey: "版本",
      noVersion: "尚未发布版本，本项目目前仅提供展示资料",
      fileUnit: (n) => `${n} 个文件`,
      fileDetail: "文件详情",
      zoom: "查看原图",
    },
  },
  en: {
    brandTagline: "The Project Marketplace",
    slogan: "Don't start from scratch.",
    sloganSub: "Discover projects. Explore source code. Build your own.",
    icpLicense: "京ICP备19030687号-2",
    searchPlaceholder: "Search projects, languages, frameworks…",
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
    apiOffline: "API not reachable; showing empty state.",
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
      priceLogin: "Free (sign-in)",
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
