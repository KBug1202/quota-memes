import type {
  CatalogItem,
  DefaultItemId,
  ItemCategory,
  LanguageCode,
} from '../types/models';
import type { PluginConfig } from '../engine/cliAdapters/types';

export const ITEM_NAMES_BY_LANG: Record<LanguageCode, Record<DefaultItemId, string>> = {
  vi: {
    'su-57': 'Chiến Đấu Cơ Su-57',
    't90m-tank': 'Xe Tăng Nga T-90M',
    'brass-bullet': 'Đạn Đồng 5.56mm',
    'rtx-5090': 'GPU RTX 5090',
    'ram-ddr5-16gb': 'RAM DDR5 16GB',
    'xbox-5': 'Xbox 5',
    'mercedes-benz': 'Xe Hơi Mercedes-Benz',
    'gta-6': 'Game GTA 6',
    'quan-huy': 'Quân Huy Liên Quân',
    'valorant-vp': 'Valorant VP',
    robux: 'Robux Roblox',
    primogem: 'Nguyên Thạch Genshin',
    vbucks: 'V-Bucks Fortnite',
    'pubg-uc': 'UC PUBG Mobile',
    'pho-viet': 'Bát Phở Việt Nam',
    'mi-hao-hao': 'Mì Tôm Hảo Hảo',
  },
  en: {
    'su-57': 'Su-57 Stealth Fighter',
    't90m-tank': 'Russian T-90M Tank',
    'brass-bullet': '5.56mm Brass Bullet',
    'rtx-5090': 'NVIDIA RTX 5090 GPU',
    'ram-ddr5-16gb': '16GB DDR5 RAM',
    'xbox-5': 'Xbox 5 Console',
    'mercedes-benz': 'Mercedes-Benz Car',
    'gta-6': 'GTA 6 Game',
    'quan-huy': 'AoV Vouchers (Quan Huy)',
    'valorant-vp': 'Valorant VP',
    robux: 'Roblox Robux',
    primogem: 'Genshin Primogem',
    vbucks: 'Fortnite V-Bucks',
    'pubg-uc': 'PUBG Mobile UC',
    'pho-viet': 'Vietnamese Pho Bowl',
    'mi-hao-hao': 'Hao Hao Instant Noodles',
  },
};

export const CATEGORY_LABELS_BY_LANG: Record<
  LanguageCode,
  Record<'all' | ItemCategory, string>
> = {
  vi: {
    all: 'Tất cả',
    tech: 'Công nghệ & Quân sự',
    gaming: 'Game & Tiền tệ',
    lifestyle: 'Đời sống',
    food: 'Ẩm thực',
    custom: 'Tự nhập',
  },
  en: {
    all: 'All',
    tech: 'Tech & Military',
    gaming: 'Gaming & Currency',
    lifestyle: 'Lifestyle',
    food: 'Food',
    custom: 'Custom',
  },
};

export function getLocalizedItemName(item: CatalogItem, lang: LanguageCode = 'vi'): string {
  if (!item.isCustom && item.svgId) {
    const mapped = ITEM_NAMES_BY_LANG[lang]?.[item.svgId];
    if (mapped) return mapped;
  }
  return item.name;
}

export interface StudioStrings {
  loading: string;
  brandTitle: string;
  overlayOn: string;
  overlayOff: string;
  currencyTitle: string;
  muteTitle: string;
  unmuteTitle: string;
  themeTitle: string;
  langTitle: string;
  closeTitle: string;
  tabItems: string;
  tabAudio: string;
  tabDisplay: string;
  tabCustomize: string;
  tabSessions: string;
  tabDaily: string;
  tabPolicy: string;
  perItem: string;
  spent: string;
  testRain: string;
  reset: string;
  resetTitle: string;
  catalogTitle: string;
  catalogSubtitleSuffix: string;
  searchItemsPlaceholder: string;
  clearSearch: string;
  emptySearch: (query: string) => string;
  importImage: string;
  emptyCustom: string;
  importNow: string;
  audioVolumePanel: string;
  muteAll: string;
  masterVolume: string;
  timbreLabel: string;
  timbreWater: string;
  timbreWood: string;
  timbre8bit: string;
  timbreMinimal: string;
  channelUi: string;
  channelProgress: string;
  channelBounce: string;
  customSoundsPanel: string;
  bundlePanelTitle: string;
  createBundlePlaceholder: string;
  createBundleBtn: string;
  previewBundleBtn: string;
  bundleDetailsTitle: string;
  builtInBadge: string;
  customBundleBadge: string;
  fallbackLabel: string;
  fallbackSilent: string;
  slotUi: string;
  slotProgress: string;
  slotStamp: string;
  slotBounce: string;
  synthSourceLabel: (styleName: string) => string;
  silentSourceLabel: string;
  deleteBundleTitle: string;
  defaultLabel: string;
  chooseFile: string;
  previewSound: string;
  restoreDefault: string;
  appearancePanel: string;
  themeLabel: string;
  themeLight: string;
  themeDark: string;
  languageLabel: string;
  uiScaleLabel: string;
  reducedFx: string;
  overlayBehaviorPanel: string;
  alwaysShowIcon: string;
  alwaysShowDesc: string;
  fallHeightLabel: string;
  fallBottom: string;
  showCountBadge: string;
  overlayAutoStart: string;
  includeSubagents: string;
  inlineCardEnabled: string;
  componentsPanel: string;
  compHoverRing: string;
  compFadedBase: string;
  compRainEffect: string;
  compPopupAudio: string;
  compPopupFall: string;
  compPopupItems: string;
  compStudioBar: string;
  compStudioQuota: string;
  iconSizeLabel: string;
  iconOpacityLabel: string;
  aiPromptPanel: string;
  aiPromptHint: string;
  copyPromptBtn: string;
  copiedPromptBtn: string;
  sessionsPanel: string;
  noSessions: string;
  quotaHeading: string;
  refreshQuota: string;
  quotaEmpty: string;
  pricingPanel: string;
  pricingSourceLabel: string;
  pricingSourceAuto: string;
  pricingSourceModelsDev: string;
  pricingSourceOpenRouter: string;
  pricingSourceLiteLLM: string;
  lockPricingTitle: string;
  syncBtn: string;
  offlineManualToggle: string;
  offlineManualDesc: string;
  autoPricingToggle: string;
  autoPricingDesc: string;
  pricingIntervalLabel: string;
  intervalShort5s: string;
  intervalShort15s: string;
  intervalShort30s: string;
  intervalShort1m: string;
  intervalShort5m: string;
  intervalShort15m: string;
  intervalShort30m: string;
  intervalShort1h: string;
  intervalShort6h: string;
  intervalShort12h: string;
  intervalShort24h: string;
  inputPer1M: string;
  cacheWritePer1M: string;
  cacheReadPer1M: string;
  outputPer1M: string;
  savePrice: string;
  resetPrice: string;
  addCustomModel: string;
  customModelNamePlaceholder: string;
  addModelBtn: string;
  privacyPanel: string;
  privacySummary: string;
  privacyBullets: string[];
  hiddenIconsPanel: string;
  hiddenIconsEmpty: string;
  restoreIconBtn: string;
  restoreAllIconsBtn: string;
  hideThisSessionIconTitle: string;
  showThisSessionIconTitle: string;
  sessionIconHiddenBadge: string;
  policyHeaderTitle: string;
  policyHeaderSubtitle: string;
  policyLocalDataTitle: string;
  policyLocalDataItems: Array<{ title: string; detail: string }>;
  policyNetworkTitle: string;
  policyNetworkCols: [string, string, string, string];
  policyNetworkRows: Array<{
    target: string;
    purpose: string;
    trigger: string;
    control: string;
  }>;
  policyPermissionsTitle: string;
  policyPermissionsItems: Array<{ title: string; detail: string }>;
  policyControlsTitle: string;
  policyOfflineActiveBadge: string;
  policyAutoSyncBadge: (intervalLabel: string) => string;
  policyManualOnlyBadge: string;
  policyOpenFileNote: string;
  syncLockedMsg: string;
  syncOfflineModeMsg: string;
  syncDoneDiffMsg: (n: number) => string;
  syncDoneMultiMsg: (src: string, added: number, updated: number) => string;
  syncDoneSameMsg: string;
  syncFallbackMsg: string;
  savedCustomPriceMsg: (name: string) => string;
  restoredPriceMsg: (name: string) => string;
  addedCustomModelMsg: (name: string) => string;
  // Daily Summary & Heatmap + Per-CLI Quota Scope
  dailyQuickBadge: string;
  dailyQuickOpenTitle: string;
  dailyRefreshNowBtn: string;
  tokenPollIntervalLabel: string;
  tokenPollIntervalDesc: string;
  dailyRefreshIntervalLabel: string;
  dailyRefreshIntervalDesc: string;
  dailyPanelTitle: string;
  dailyPeriodYear: string;
  dailyPeriodMonth: string;
  dailyPeriodDay: string;
  dailyMetricTokens: string;
  dailyMetricCost: string;
  dailyKpiTotal: string;
  dailyKpiCurrentStreak: string;
  dailyKpiLongestStreak: string;
  dailyKpiActiveDays: string;
  dailyDaysUnit: string;
  dailyLess: string;
  dailyMore: string;
  dailyHeroTitle: string;
  dailyHeroTitleDay: string;
  dailyHeroTitleMonth: string;
  dailyHeroTitleYear: string;
  dailyBackToMonth: string;
  dailyBackToYear: string;
  dailyJumpCurrent: string;
  dailyMonthlyBreakdownTitle: string;
  dailyNoActivity: string;
  dailyNoActivityMonth: string;
  dailyNoActivityYear: string;
  dailyBreakdownCli: string;
  dailyBreakdownModel: string;
  dailyInputLabel: string;
  dailyCacheLabel: string;
  dailyCacheReadLabel: string;
  dailyCacheWriteLabel: string;
  dailyOutputLabel: string;
  dailyTurnsLabel: string;
  recalculateBtn: string;
  recalculatingBtn: string;
  recalculatedMsg: (oldStr: string, newStr: string, days: number) => string;
  officialPricingLinkBtn: string;
  contextTierLabel: (kTokens: number, pIn: number, pCr: number, pOut: number) => string;
  conversionPerItemTitle: (itemName: string, itemMoney: string) => string;
  tokensPerItemUnit: string;
  dailyControlsTitle: string;
  dailyResetMidnightLabel: string;
  dailyResetMidnightDesc: string;
  dailySummaryNotifLabel: string;
  dailySummaryNotifDesc: string;
  dailySummaryTimeLabel: string;
  quotaScopeLabel: string;
  quotaScopePerCli: string;
  quotaScopePerSession: string;
  quotaScopeDesc: string;
  rainScopeLabel: string;
  rainScopeCliWindow: string;
  rainScopeEverywhere: string;
  rainScopeDesc: string;
  sessionsPooledTitle: string;
  sessionsIndividualTitle: string;
  sessionsViewPooledBtn: string;
  sessionsViewIndividualBtn: string;
  noCliPools: string;
  dailyWeekdaysShort: [string, string, string, string, string, string, string];
  dailyMonthsShort: string[];
  closeModalTitle: string;
  closeModalDesc: string;
  closeModalStudioOnlyBtn: string;
  closeModalQuitAllBtn: string;
  closeModalCancelBtn: string;
  closeModalRememberLabel: string;
  closeBehaviorLabel: string;
  closeBehaviorAsk: string;
  closeBehaviorStudioOnly: string;
  closeBehaviorQuitAll: string;
  closeBehaviorDesc: string;
}

export const STUDIO_STRINGS: Record<LanguageCode, StudioStrings> = {
  vi: {
    loading: 'Đang tải Cài đặt...',
    brandTitle: 'Cài đặt · Xưởng Quota',
    overlayOn: 'Overlay Bật',
    overlayOff: 'Overlay Tắt',
    currencyTitle: 'Đổi tiền tệ USD / VND',
    muteTitle: 'Tắt âm thanh',
    unmuteTitle: 'Bật âm thanh',
    themeTitle: 'Đổi giao diện Sáng / Tối',
    langTitle: 'Chuyển ngôn ngữ Tiếng Việt / English',
    closeTitle: 'Đóng cài đặt (Esc)',
    tabItems: 'Vật phẩm',
    tabAudio: 'Âm thanh',
    tabDisplay: 'Hiển thị',
    tabCustomize: 'Tùy biến & AI',
    tabSessions: 'Phiên & Giá',
    tabDaily: 'Tổng kết',
    tabPolicy: 'Chính sách',
    perItem: '/ món',
    spent: 'Đã tiêu',
    testRain: 'Spam',
    reset: 'Đặt lại',
    resetTitle: 'Đặt lại bộ đếm phiên',
    catalogTitle: 'Kho Vật Phẩm',
    catalogSubtitleSuffix: 'vật phẩm · Chọn mục tiêu quy đổi',
    searchItemsPlaceholder: 'Tìm vật phẩm theo tên...',
    clearSearch: 'Xóa tìm kiếm',
    emptySearch: (q) => `Không tìm thấy vật phẩm nào khớp "${q}".`,
    importImage: '+ Nhập ảnh',
    emptyCustom: 'Chưa có vật phẩm tự nhập nào.',
    importNow: '+ Nhập ảnh ngay',
    audioVolumePanel: 'Âm lượng & Chất âm',
    muteAll: 'Tắt tiếng toàn bộ',
    masterVolume: 'Âm lượng tổng (kéo để chỉnh)',
    timbreLabel: 'Chất âm tổng hợp',
    timbreWater: 'Nước (Mặc định)',
    timbreWood: 'Gỗ & Giấy',
    timbre8bit: 'Arcade 8-bit',
    timbreMinimal: 'Tối giản',
    channelUi: 'Âm bấm nút UI',
    channelProgress: 'Âm tiến độ & chốt rơi',
    channelBounce: 'Âm va chạm nảy',
    customSoundsPanel: 'Âm thanh cá nhân',
    bundlePanelTitle: 'Gói âm thanh (Sound Bundles)',
    createBundlePlaceholder: 'Tên gói mới (VD: Mưa đêm)...',
    createBundleBtn: '+ Tạo gói',
    previewBundleBtn: 'Nghe thử cả gói',
    bundleDetailsTitle: '4 kênh biệt lập của gói đang chọn',
    builtInBadge: 'Mặc định',
    customBundleBadge: 'Tự tạo',
    fallbackLabel: 'Kênh trống phát theo',
    fallbackSilent: 'Im lặng (Chỉ phát file tự thêm)',
    slotUi: 'Bấm nút UI',
    slotProgress: 'Tăng tiến độ',
    slotStamp: 'Chốt rơi vật phẩm',
    slotBounce: 'Nảy xuống sàn',
    synthSourceLabel: (styleName) => `Tổng hợp · ${styleName}`,
    silentSourceLabel: 'Im lặng (chưa chọn file)',
    deleteBundleTitle: 'Xóa gói âm thanh tự tạo',
    defaultLabel: 'Mặc định',
    chooseFile: 'Chọn file',
    previewSound: 'Nghe thử',
    restoreDefault: 'Khôi phục mặc định',
    appearancePanel: 'Giao diện & Ngôn ngữ',
    themeLabel: 'Chủ đề (Sáng / Tối)',
    themeLight: 'Sáng',
    themeDark: 'Tối',
    languageLabel: 'Ngôn ngữ hiển thị',
    uiScaleLabel: 'Tỉ lệ chữ',
    reducedFx: 'Giảm hiệu ứng chuyển động',
    overlayBehaviorPanel: 'Hành vi Icon & Mưa rơi',
    alwaysShowIcon: 'Luôn cho item xuất hiện trên màn hình',
    alwaysShowDesc: 'Hiện icon ngay cả khi 0 token (tự ghim góc màn hình nếu chưa mở CLI)',
    fallHeightLabel: 'Độ cao rơi tối đa (0 = đáy cửa sổ)',
    fallBottom: 'Đáy cửa sổ',
    showCountBadge: 'Hiện bộ đếm +N góc icon',
    overlayAutoStart: 'Tự động bật Overlay khi chạy CLI',
    includeSubagents: 'Tính gộp token Subagent',
    inlineCardEnabled: 'In thẻ tóm tắt trong terminal',
    componentsPanel: 'Chỉnh sửa tổng thể Component (đồng bộ tức thì)',
    compHoverRing: 'Vòng sáng khi di chuột vào icon',
    compFadedBase: 'Nền ảnh mờ phía dưới phần đã đầy',
    compRainEffect: 'Hiệu ứng mưa vật phẩm rơi khi chốt +1',
    compPopupAudio: 'Menu chuột phải: Phần chỉnh âm thanh',
    compPopupFall: 'Menu chuột phải: Phần chỉnh độ cao rơi',
    compPopupItems: 'Menu chuột phải: Danh sách đổi vật phẩm',
    compStudioBar: 'Cài đặt: Thanh xem nhanh vật phẩm đang chọn',
    compStudioQuota: 'Cài đặt: Thẻ hạn mức agy usage',
    iconSizeLabel: 'Kích thước icon Overlay',
    iconOpacityLabel: 'Độ rõ nét icon',
    aiPromptPanel: 'Prompt cho AI để tự tùy biến app',
    aiPromptHint: 'Sao chép prompt này dán vào bất kỳ AI nào (Antigravity, Claude, Codex, Gemini, ChatGPT) để AI tự chỉnh app theo ý bạn.',
    copyPromptBtn: 'Sao chép Prompt cho AI',
    copiedPromptBtn: 'Đã sao chép Prompt',
    sessionsPanel: 'Phiên AI đang chạy',
    noSessions: 'Chưa có phiên nào tiêu token.',
    quotaHeading: 'Hạn mức Antigravity CLI',
    refreshQuota: 'Làm mới',
    quotaEmpty: 'Bấm Làm mới để đọc hạn mức agy usage.',
    pricingPanel: 'Bảng giá Model ($ / 1M token)',
    pricingSourceLabel: 'Nguồn đồng bộ uy tín',
    pricingSourceAuto: 'Tự động (models.dev → OpenRouter → LiteLLM)',
    pricingSourceModelsDev: 'models.dev (Chuẩn hãng — Khuyên dùng)',
    pricingSourceOpenRouter: 'OpenRouter API (Thị trường real-time)',
    pricingSourceLiteLLM: 'LiteLLM GitHub (BerriAI chính thức)',
    lockPricingTitle: 'Khóa / Mở khóa bảng giá',
    syncBtn: 'Đồng bộ',
    offlineManualToggle: 'Chế độ Ngoại tuyến — Tắt cập nhật giá từ server',
    offlineManualDesc: 'Chặn toàn bộ request tới server giá; chỉ dùng giá snapshot & nhập tay bên dưới.',
    autoPricingToggle: 'Tự động cập nhật giá model',
    autoPricingDesc: 'Tự đồng bộ bảng giá định kỳ khi chế độ Ngoại tuyến & Khóa giá đang tắt.',
    pricingIntervalLabel: 'Chu kỳ cập nhật',
    intervalShort5s: '5s',
    intervalShort15s: '15s',
    intervalShort30s: '30s',
    intervalShort1m: '1p',
    intervalShort5m: '5p',
    intervalShort15m: '15p',
    intervalShort30m: '30p',
    intervalShort1h: '1h',
    intervalShort6h: '6h',
    intervalShort12h: '12h',
    intervalShort24h: '24h',
    inputPer1M: 'Input ($/1M)',
    cacheWritePer1M: 'Cache Write ($/1M)',
    cacheReadPer1M: 'Cache Read ($/1M)',
    outputPer1M: 'Output ($/1M)',
    savePrice: 'Lưu giá thủ công',
    resetPrice: 'Giá chuẩn',
    addCustomModel: 'Thêm model tùy chỉnh',
    customModelNamePlaceholder: 'Tên model (VD: my-local-llm)',
    addModelBtn: 'Thêm',
    privacyPanel: 'Chính sách Quyền riêng tư & Kết nối Mạng',
    privacySummary: 'Xưởng Quy Đổi Token chạy cục bộ (không host web, không gửi prompt/code, 0 telemetry).',
    privacyBullets: [
      'Nguồn giá uy tín (models.dev/api.json · openrouter.ai/api/v1/models · BerriAI/litellm GitHub): tự động cập nhật định kỳ theo chu kỳ bạn chọn (mặc định 24h) khi tắt Ngoại tuyến & Khóa giá, hoặc khi bạn bấm Đồng bộ; chặn 100% khi bật Chế độ Ngoại tuyến.',
      'URL ảnh tùy chỉnh: chỉ tải khi bạn tự dán liên kết https:// trong hộp thoại Nhập ảnh.',
      'Hạn mức agy usage: đọc cục bộ từ CLI agy trên máy bạn; lịch sử hội thoại không bao giờ rời khỏi máy.',
      'Xem chi tiết tại tệp PRIVACY.md trong thư mục dự án.',
    ],
    hiddenIconsPanel: 'Icon đang ẩn riêng lẻ',
    hiddenIconsEmpty: 'Không có icon nào đang bị ẩn. Chuột phải lên bất kỳ icon nào và chọn "Ẩn icon này" để ẩn riêng cửa sổ đó.',
    restoreIconBtn: 'Hiện lại',
    restoreAllIconsBtn: 'Hiện tất cả',
    hideThisSessionIconTitle: 'Ẩn riêng icon của phiên/cửa sổ này',
    showThisSessionIconTitle: 'Hiện lại icon của phiên/cửa sổ này',
    sessionIconHiddenBadge: 'Đang ẩn',
    policyHeaderTitle: 'Quyền riêng tư & Kết nối mạng',
    policyHeaderSubtitle:
      'Hội thoại, prompt và mã nguồn luôn ở trên máy bạn (0 telemetry, 0 web server). Ứng dụng chỉ gửi request lấy bảng giá model công khai trừ khi bật Chế độ Ngoại tuyến.',
    policyLocalDataTitle: '1. Dữ liệu cục bộ',
    policyLocalDataItems: [
      {
        title: 'Chỉ đọc số token & tên model',
        detail: 'Đọc từ log cục bộ; không sao chép hay gửi prompt/mã nguồn.',
      },
      {
        title: 'Lưu tại 1 thư mục duy nhất',
        detail: '~/.config/quota-memes/ (Linux) hoặc %APPDATA%\\quota-memes\\ (Windows).',
      },
      {
        title: 'IPC nội bộ khép kín',
        detail: 'Chỉ giao tiếp qua Unix socket (Linux) hoặc 127.0.0.1 (Windows).',
      },
    ],
    policyNetworkTitle: '2. Kết nối mạng ra ngoài',
    policyNetworkCols: ['Đích kết nối', 'Mục đích', 'Khi nào chạy', 'Cách kiểm soát / Tắt'],
    policyNetworkRows: [
      {
        target: 'models.dev · OpenRouter · BerriAI/LiteLLM',
        purpose: 'Cập nhật bảng giá $/1M token mới nhất cho các model AI.',
        trigger: 'Tự động định kỳ mỗi N giờ (mặc định 24h) khi bật "Tự động cập nhật giá" và tắt Ngoại tuyến/Khóa giá, hoặc khi bấm "Đồng bộ" / quota-meme sync.',
        control: 'Tắt "Tự động cập nhật giá" để chỉ chạy thủ công, hoặc bật "Chế độ Ngoại tuyến" để chặn 100% request.',
      },
      {
        target: 'URL ảnh https://... (Nhập ảnh)',
        purpose: 'Tải hình ảnh vật phẩm từ liên kết bạn tự dán.',
        trigger: 'Chỉ khi bạn dán URL trong hộp thoại Nhập ảnh.',
        control: 'Chọn file ảnh từ máy tính -> 0 kết nối mạng.',
      },
      {
        target: 'Trang giá chính thức của hãng AI',
        purpose: 'Mở tài liệu tham khảo giá trong trình duyệt mặc định.',
        trigger: 'Chỉ khi bạn chủ động bấm vào liên kết.',
        control: 'Không bấm -> không bao giờ mở.',
      },
      {
        target: 'Lệnh cục bộ agy usage --json',
        purpose: 'Hiển thị phần trăm hạn mức còn lại của tài khoản agy.',
        trigger: 'Gọi trực tiếp CLI agy đã cài trên máy bạn.',
        control: 'Có thể ẩn thẻ hạn mức trong mục Tùy biến.',
      },
    ],
    policyPermissionsTitle: '3. Quyền hệ thống',
    policyPermissionsItems: [
      {
        title: 'Tọa độ cửa sổ (hyprctl / Win32 EnumWindows)',
        detail: 'Chỉ để gắn icon vào góc cửa sổ AI — không chụp màn hình, không keylogger.',
      },
      {
        title: 'Phát âm thanh (Rust rodio / CPAL)',
        detail: 'Chỉ phát hiệu ứng âm thanh — không truy cập microphone.',
      },
    ],
    policyControlsTitle: '4. Chế độ Ngoại tuyến',
    policyOfflineActiveBadge: 'Chế độ Ngoại tuyến ĐANG BẬT · Chặn 100% request giá',
    policyAutoSyncBadge: (intervalLabel) =>
      `Tự động cập nhật giá mỗi ${intervalLabel} · Ngoại tuyến sẽ chặn 100%`,
    policyManualOnlyBadge: 'Mạng chỉ chạy thủ công khi bạn bấm Đồng bộ',
    policyOpenFileNote: 'Chi tiết đầy đủ nằm tại tệp PRIVACY.md trong mã nguồn.',
    syncLockedMsg: 'Bảng giá đang khóa.',
    syncOfflineModeMsg: 'Chế độ Ngoại tuyến đang bật — đã chặn mọi request đồng bộ giá.',
    syncDoneDiffMsg: (n) => `Đã đồng bộ · ${n} model đổi giá.`,
    syncDoneMultiMsg: (src, added, updated) =>
      `Đã đồng bộ từ ${src} · +${added} model mới · ${updated} cập nhật giá.`,
    syncDoneSameMsg: 'Đã đồng bộ — bảng giá đã mới nhất.',
    syncFallbackMsg: 'Offline — dùng Snapshot Chuẩn.',
    savedCustomPriceMsg: (name) => `Đã lưu đủ 4 cột giá thủ công cho ${name}.`,
    restoredPriceMsg: (name) => `Đã khôi phục giá chuẩn cho ${name}.`,
    addedCustomModelMsg: (name) => `Đã thêm model tùy chỉnh ${name}.`,
    dailyQuickBadge: 'Heatmap',
    dailyQuickOpenTitle: 'Mở Tổng kết & Bản đồ nhiệt ngày',
    dailyRefreshNowBtn: 'Làm mới',
    tokenPollIntervalLabel: 'Chu kỳ đo token',
    tokenPollIntervalDesc: 'Quét log token theo từng đợt để nhẹ máy và tránh làm mới UI liên tục (mặc định 30s; vẫn tự chốt khi AI kết thúc lượt).',
    dailyRefreshIntervalLabel: 'Chu kỳ tự làm mới Heatmap',
    dailyRefreshIntervalDesc: 'Tự động cập nhật lịch nhiệt định kỳ để tiết kiệm CPU (mặc định 1h; vẫn có thể bấm Làm mới bất cứ lúc nào).',
    dailyPanelTitle: 'Tổng hợp Token theo Ngày / Tháng / Năm',
    dailyPeriodYear: 'Năm',
    dailyPeriodMonth: 'Tháng',
    dailyPeriodDay: 'Ngày',
    dailyMetricTokens: 'Token',
    dailyMetricCost: 'Chi phí / Vật phẩm',
    dailyKpiTotal: 'Tổng trong kỳ',
    dailyKpiCurrentStreak: 'Chuỗi hiện tại',
    dailyKpiLongestStreak: 'Chuỗi dài nhất',
    dailyKpiActiveDays: 'Ngày hoạt động',
    dailyDaysUnit: 'ngày',
    dailyLess: 'Ít',
    dailyMore: 'Nhiều',
    dailyHeroTitle: 'Chi tiết ngày đang chọn',
    dailyHeroTitleDay: 'Tổng hợp ngày đang chọn',
    dailyHeroTitleMonth: 'Tổng hợp tháng đang chọn',
    dailyHeroTitleYear: 'Tổng hợp năm đang chọn',
    dailyBackToMonth: 'Xem cả tháng',
    dailyBackToYear: 'Xem cả năm',
    dailyJumpCurrent: 'Hiện tại',
    dailyMonthlyBreakdownTitle: 'Tổng hợp theo từng tháng',
    dailyNoActivity: 'Chưa có token nào được ghi nhận trong ngày này.',
    dailyNoActivityMonth: 'Chưa có token nào được ghi nhận trong tháng này.',
    dailyNoActivityYear: 'Chưa có token nào được ghi nhận trong năm này.',
    dailyBreakdownCli: 'Phân bổ theo CLI / App',
    dailyBreakdownModel: 'Phân bổ theo Model AI',
    dailyInputLabel: 'Input (Đọc)',
    dailyCacheLabel: 'Cache',
    dailyCacheReadLabel: 'Cache Read',
    dailyCacheWriteLabel: 'Cache Write',
    dailyOutputLabel: 'Output',
    dailyTurnsLabel: 'lượt',
    recalculateBtn: 'Quy đổi lại',
    recalculatingBtn: 'Đang quy đổi...',
    recalculatedMsg: (oldStr, newStr, days) =>
      `Đã quy đổi lại theo giá Input/Cache/Output: ${oldStr} -> ${newStr} (${days} ngày).`,
    officialPricingLinkBtn: 'Bảng giá hãng',
    contextTierLabel: (kTokens, pIn, pCr, pOut) =>
      `>${kTokens}k ctx: In $${pIn} · Cache $${pCr} · Out $${pOut}`,
    conversionPerItemTitle: (itemName, itemMoney) =>
      `Quy đổi 1 ${itemName} (${itemMoney}) theo từng loại token`,
    tokensPerItemUnit: 'tok / món',
    dailyControlsTitle: 'Cài đặt Tổng kết ngày & Gộp Quota CLI',
    dailyResetMidnightLabel: 'Tự đặt lại Overlay lúc 00:00 mỗi ngày',
    dailyResetMidnightDesc: 'Tự động reset bộ đếm nổi sang ngày mới lúc nửa đêm (lịch sử ngày cũ vẫn được lưu trọn vẹn).',
    dailySummaryNotifLabel: 'Thông báo Tổng kết cuối ngày',
    dailySummaryNotifDesc: 'Hiển thị tổng chi phí, token & số vật phẩm quy đổi cuối ngày theo giờ chọn.',
    dailySummaryTimeLabel: 'Giờ tổng kết',
    quotaScopeLabel: 'Phạm vi tính Quota',
    quotaScopePerCli: 'Gộp chung theo loại CLI',
    quotaScopePerSession: 'Từng cửa sổ CLI riêng (Mặc định)',
    quotaScopeDesc: 'Tính riêng token và phần dư cho từng cửa sổ/phiên CLI độc lập, hoặc gộp chung mọi cửa sổ cùng loại CLI.',
    rainScopeLabel: 'Phạm vi hiển thị đồ rơi',
    rainScopeCliWindow: 'Chỉ trong cửa sổ CLI riêng',
    rainScopeEverywhere: 'Mọi màn hình (hiện thẳng)',
    rainScopeDesc: 'Chọn chỉ thả đồ rơi gọn trong cửa sổ CLI tạo ra token, hoặc thả thẳng từ mép trên màn hình bạn đang xem khi bất kỳ CLI nào chốt món.',
    sessionsPooledTitle: 'Quota gộp chung theo CLI',
    sessionsIndividualTitle: 'Phiên AI riêng lẻ',
    sessionsViewPooledBtn: 'Gộp theo CLI',
    sessionsViewIndividualBtn: 'Từng phiên',
    noCliPools: 'Chưa có CLI nào ghi nhận token hôm nay.',
    dailyWeekdaysShort: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
    dailyMonthsShort: ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'Th10', 'Th11', 'Th12'],
    closeModalTitle: 'Đóng Cài đặt (Studio)?',
    closeModalDesc:
      'Overlay vật phẩm vẫn đang chạy nền. Bạn muốn chỉ đóng cửa sổ Cài đặt hay tắt hoàn toàn cả Quota Memes?',
    closeModalStudioOnlyBtn: 'Chỉ đóng Studio (giữ Overlay chạy nền)',
    closeModalQuitAllBtn: 'Tắt tất cả (Studio + Overlay)',
    closeModalCancelBtn: 'Hủy',
    closeModalRememberLabel: 'Ghi nhớ lựa chọn của tôi (có thể đổi lại trong tab Hiển thị)',
    closeBehaviorLabel: 'Hành vi khi đóng Studio',
    closeBehaviorAsk: 'Luôn hỏi',
    closeBehaviorStudioOnly: 'Chỉ đóng Studio',
    closeBehaviorQuitAll: 'Tắt tất cả',
    closeBehaviorDesc:
      'Chọn việc xảy ra khi bấm đóng cửa sổ Studio lúc Overlay đang chạy nền.',
  },
  en: {
    loading: 'Loading Settings...',
    brandTitle: 'Settings · Quota Memes',
    overlayOn: 'Overlay On',
    overlayOff: 'Overlay Off',
    currencyTitle: 'Switch currency USD / VND',
    muteTitle: 'Mute audio',
    unmuteTitle: 'Unmute audio',
    themeTitle: 'Toggle Light / Dark theme',
    langTitle: 'Switch language Vietnamese / English',
    closeTitle: 'Close settings (Esc)',
    tabItems: 'Items',
    tabAudio: 'Audio',
    tabDisplay: 'Display',
    tabCustomize: 'Customize & AI',
    tabSessions: 'Sessions & Pricing',
    tabDaily: 'Summary',
    tabPolicy: 'Policy',
    perItem: '/ item',
    spent: 'Spent',
    testRain: 'Spam',
    reset: 'Reset',
    resetTitle: 'Reset session counters',
    catalogTitle: 'Item Catalog',
    catalogSubtitleSuffix: 'items · Pick conversion target',
    searchItemsPlaceholder: 'Search items by name...',
    clearSearch: 'Clear search',
    emptySearch: (q) => `No items match "${q}".`,
    importImage: '+ Import Image',
    emptyCustom: 'No custom items yet.',
    importNow: '+ Import Image Now',
    audioVolumePanel: 'Volume & Sound Profile',
    muteAll: 'Mute all audio',
    masterVolume: 'Master volume (drag to adjust)',
    timbreLabel: 'Synthesized sound profile',
    timbreWater: 'Water (Default)',
    timbreWood: 'Wood & Paper',
    timbre8bit: 'Arcade 8-bit',
    timbreMinimal: 'Minimal',
    channelUi: 'UI tactile clicks',
    channelProgress: 'Progress & drop chime',
    channelBounce: 'Rain bounce impact',
    customSoundsPanel: 'Personal Audio Slots',
    bundlePanelTitle: 'Sound Bundles',
    createBundlePlaceholder: 'New bundle name (e.g. Rain)...',
    createBundleBtn: '+ Create',
    previewBundleBtn: 'Preview Bundle',
    bundleDetailsTitle: '4 Isolated Channels in Active Bundle',
    builtInBadge: 'Built-in',
    customBundleBadge: 'Custom',
    fallbackLabel: 'Empty channels fallback',
    fallbackSilent: 'Silent (Only play imported files)',
    slotUi: 'UI tactile click',
    slotProgress: 'Progress fill',
    slotStamp: 'Item drop chime',
    slotBounce: 'Floor bounce',
    synthSourceLabel: (styleName) => `Synth · ${styleName}`,
    silentSourceLabel: 'Silent (no file imported)',
    deleteBundleTitle: 'Delete custom sound bundle',
    defaultLabel: 'Default',
    chooseFile: 'Choose file',
    previewSound: 'Preview',
    restoreDefault: 'Restore default',
    appearancePanel: 'Appearance & Language',
    themeLabel: 'Theme (Light / Dark)',
    themeLight: 'Light',
    themeDark: 'Dark',
    languageLabel: 'Display language',
    uiScaleLabel: 'Text scale',
    reducedFx: 'Reduce motion effects',
    overlayBehaviorPanel: 'Icon & Rain Behavior',
    alwaysShowIcon: 'Always show item on screen',
    alwaysShowDesc: 'Show icons even at 0 tokens (pins a corner icon if no AI window is open)',
    fallHeightLabel: 'Max fall height (0 = window bottom)',
    fallBottom: 'Window bottom',
    showCountBadge: 'Show +N corner counter badge',
    overlayAutoStart: 'Auto-start Overlay on CLI usage',
    includeSubagents: 'Include subagent tokens',
    inlineCardEnabled: 'Print summary card in CLI terminal',
    componentsPanel: 'Global Component Visibility (live sync)',
    compHoverRing: 'Hover & drag highlight ring on icon',
    compFadedBase: 'Faded base silhouette under rising fill',
    compRainEffect: 'Falling item rain animation on +1',
    compPopupAudio: 'Right-click menu: Audio controls',
    compPopupFall: 'Right-click menu: Fall height controls',
    compPopupItems: 'Right-click menu: Quick item switcher',
    compStudioBar: 'Settings: Active item summary bar',
    compStudioQuota: 'Settings: agy usage quota card',
    iconSizeLabel: 'Overlay icon size',
    iconOpacityLabel: 'Icon opacity',
    aiPromptPanel: 'AI Customization Prompt',
    aiPromptHint: 'Copy this prompt into any AI assistant (Antigravity, Claude, Codex, Gemini, ChatGPT) to customize Quota Memes directly.',
    copyPromptBtn: 'Copy AI Prompt',
    copiedPromptBtn: 'Prompt Copied',
    sessionsPanel: 'Active AI Sessions',
    noSessions: 'No sessions have spent tokens yet.',
    quotaHeading: 'Antigravity CLI Quota',
    refreshQuota: 'Refresh',
    quotaEmpty: 'Click Refresh to read agy usage limits.',
    pricingPanel: 'Model Pricing ($ / 1M tokens)',
    pricingSourceLabel: 'Reputable pricing registry',
    pricingSourceAuto: 'Auto (models.dev → OpenRouter → LiteLLM)',
    pricingSourceModelsDev: 'models.dev (Official provider rates)',
    pricingSourceOpenRouter: 'OpenRouter API (Live market rates)',
    pricingSourceLiteLLM: 'LiteLLM GitHub (BerriAI official)',
    lockPricingTitle: 'Lock / Unlock pricing',
    syncBtn: 'Sync',
    offlineManualToggle: 'Offline Mode — Disable server price updates',
    offlineManualDesc: 'Blocks all pricing server requests; uses only snapshot & manual prices below.',
    autoPricingToggle: 'Auto-update model prices',
    autoPricingDesc: 'Periodically syncs prices from models.dev / OpenRouter / LiteLLM when Offline & Lock are OFF.',
    pricingIntervalLabel: 'Update interval',
    intervalShort5s: '5s',
    intervalShort15s: '15s',
    intervalShort30s: '30s',
    intervalShort1m: '1m',
    intervalShort5m: '5m',
    intervalShort15m: '15m',
    intervalShort30m: '30m',
    intervalShort1h: '1h',
    intervalShort6h: '6h',
    intervalShort12h: '12h',
    intervalShort24h: '24h',
    inputPer1M: 'Input ($/1M)',
    cacheWritePer1M: 'Cache Write ($/1M)',
    cacheReadPer1M: 'Cache Read ($/1M)',
    outputPer1M: 'Output ($/1M)',
    savePrice: 'Save Manual Prices',
    resetPrice: 'Reset Default',
    addCustomModel: 'Add custom model',
    customModelNamePlaceholder: 'Model name (e.g. my-local-llm)',
    addModelBtn: 'Add',
    privacyPanel: 'Privacy & Network Policy',
    privacySummary: 'Quota Memes runs locally (zero web server, zero prompt/code upload, zero telemetry).',
    privacyBullets: [
      'Reputable pricing registries (models.dev/api.json · openrouter.ai/api/v1/models · BerriAI/litellm GitHub): auto-syncs on your chosen interval (default 24h) when Offline Mode & Pricing Lock are OFF, or manually via Sync; 100% blocked when Offline Mode is enabled.',
      'Custom Image URLs: fetched ONLY when you manually paste an https:// URL in Import Image.',
      'agy usage quota: executed locally via your agy CLI; conversation transcripts never leave your machine.',
      'See full details in PRIVACY.md in the repository root.',
    ],
    hiddenIconsPanel: 'Individually Hidden Icons',
    hiddenIconsEmpty: 'No icons are currently hidden. Right-click any icon and choose "Hide this icon" to hide just that window.',
    restoreIconBtn: 'Restore',
    restoreAllIconsBtn: 'Restore all',
    hideThisSessionIconTitle: 'Hide icon for this window/session only',
    showThisSessionIconTitle: 'Restore icon for this window/session',
    sessionIconHiddenBadge: 'Hidden',
    policyHeaderTitle: 'Privacy & Network Policy',
    policyHeaderSubtitle:
      'Conversations, prompts, and source code stay on your machine (zero telemetry, zero web server). Public model pricing is fetched from external registries unless Offline Mode is enabled.',
    policyLocalDataTitle: '1. Local Data',
    policyLocalDataItems: [
      {
        title: 'Token counts & model IDs only',
        detail: 'Read from local logs; prompt text and source code never leave your machine.',
      },
      {
        title: 'Single data folder',
        detail: '~/.config/quota-memes/ (Linux) or %APPDATA%\\quota-memes\\ (Windows).',
      },
      {
        title: 'Closed local IPC',
        detail: 'Unix Domain Socket (Linux) or loopback 127.0.0.1 (Windows) only.',
      },
    ],
    policyNetworkTitle: '2. Outbound Network Requests',
    policyNetworkCols: ['Endpoint / Action', 'Purpose', 'When It Runs', 'How to Disable'],
    policyNetworkRows: [
      {
        target: 'models.dev · OpenRouter · BerriAI/LiteLLM',
        purpose: 'Fetch latest $/1M token pricing rates for AI models.',
        trigger: 'Auto-syncs every N hours (default 24h) when Auto-update is ON and Offline/Lock are OFF, or manually via Sync / quota-meme sync.',
        control: 'Turn off Auto-update for manual-only sync, or enable Offline Mode to block 100% of requests.',
      },
      {
        target: 'Custom Image URL (https://...)',
        purpose: 'Load a custom item image from a link you paste.',
        trigger: 'Only when you paste a URL in Import Image.',
        control: 'Pick a local image file -> zero network calls.',
      },
      {
        target: 'Official Provider Pricing Docs',
        purpose: 'Open provider pricing reference in your default browser.',
        trigger: 'Only on explicit click.',
        control: 'Never opened automatically.',
      },
      {
        target: 'Local agy usage --json command',
        purpose: 'Display remaining quota percentages.',
        trigger: 'Runs your locally installed agy CLI.',
        control: 'Hide quota card anytime in Customize tab.',
      },
    ],
    policyPermissionsTitle: '3. System Permissions',
    policyPermissionsItems: [
      {
        title: 'Window geometry (hyprctl / Win32 EnumWindows)',
        detail: 'Anchors icons to AI windows only — no screenshots, no keylogging.',
      },
      {
        title: 'Audio playback (Rust rodio / CPAL)',
        detail: 'Plays sound effects only — never accesses your microphone.',
      },
    ],
    policyControlsTitle: '4. Offline Mode',
    policyOfflineActiveBadge: 'Offline Mode ACTIVE · 100% of pricing requests blocked',
    policyAutoSyncBadge: (intervalLabel) =>
      `Auto-syncing prices every ${intervalLabel} · Offline Mode blocks 100%`,
    policyManualOnlyBadge: 'Network runs manually only when you click Sync',
    policyOpenFileNote: 'Full documentation is bundled in PRIVACY.md.',
    syncLockedMsg: 'Pricing is locked.',
    syncOfflineModeMsg: 'Offline Mode is active — all pricing sync requests blocked.',
    syncDoneDiffMsg: (n) => `Synced · ${n} model(s) updated.`,
    syncDoneMultiMsg: (src, added, updated) =>
      `Synced from ${src} · +${added} new · ${updated} price updates.`,
    syncDoneSameMsg: 'Synced — model prices are up to date.',
    syncFallbackMsg: 'Offline — using built-in snapshot.',
    savedCustomPriceMsg: (name) => `Saved all 4 manual token rates for ${name}.`,
    restoredPriceMsg: (name) => `Restored default rates for ${name}.`,
    addedCustomModelMsg: (name) => `Added custom model ${name}.`,
    dailyQuickBadge: 'Heatmap',
    dailyQuickOpenTitle: 'Open Daily Summary & Heatmap',
    dailyRefreshNowBtn: 'Refresh',
    tokenPollIntervalLabel: 'Token measurement interval',
    tokenPollIntervalDesc: 'Batches token log scans on a schedule to save CPU and avoid constant UI refreshes (default 30s; still captures turn-end Stop events).',
    dailyRefreshIntervalLabel: 'Heatmap auto-refresh',
    dailyRefreshIntervalDesc: 'Auto-refreshes the heatmap on a schedule to save CPU (default 1h; you can always click Refresh anytime).',
    dailyPanelTitle: 'Token Summary (Day / Month / Year)',
    dailyPeriodYear: 'Year',
    dailyPeriodMonth: 'Month',
    dailyPeriodDay: 'Day',
    dailyMetricTokens: 'Tokens',
    dailyMetricCost: 'Cost / Item',
    dailyKpiTotal: 'Period Total',
    dailyKpiCurrentStreak: 'Current Streak',
    dailyKpiLongestStreak: 'Longest Streak',
    dailyKpiActiveDays: 'Active Days',
    dailyDaysUnit: 'days',
    dailyLess: 'Less',
    dailyMore: 'More',
    dailyHeroTitle: 'Selected Day Breakdown',
    dailyHeroTitleDay: 'Selected Day Summary',
    dailyHeroTitleMonth: 'Selected Month Summary',
    dailyHeroTitleYear: 'Selected Year Summary',
    dailyBackToMonth: 'Full month',
    dailyBackToYear: 'Full year',
    dailyJumpCurrent: 'Current',
    dailyMonthlyBreakdownTitle: 'Monthly Breakdown',
    dailyNoActivity: 'No AI token activity recorded for this day.',
    dailyNoActivityMonth: 'No AI token activity recorded for this month.',
    dailyNoActivityYear: 'No AI token activity recorded for this year.',
    dailyBreakdownCli: 'Breakdown by CLI / App',
    dailyBreakdownModel: 'Breakdown by AI Model',
    dailyInputLabel: 'Input (Read)',
    dailyCacheLabel: 'Cache',
    dailyCacheReadLabel: 'Cache Read',
    dailyCacheWriteLabel: 'Cache Write',
    dailyOutputLabel: 'Output',
    dailyTurnsLabel: 'turns',
    recalculateBtn: 'Re-convert',
    recalculatingBtn: 'Re-converting...',
    recalculatedMsg: (oldStr, newStr, days) =>
      `Re-converted with Input/Cache/Output rates: ${oldStr} -> ${newStr} (${days} day(s)).`,
    officialPricingLinkBtn: 'Official Docs',
    contextTierLabel: (kTokens, pIn, pCr, pOut) =>
      `>${kTokens}k ctx: In $${pIn} · Cache $${pCr} · Out $${pOut}`,
    conversionPerItemTitle: (itemName, itemMoney) =>
      `1 ${itemName} (${itemMoney}) equivalent by token type`,
    tokensPerItemUnit: 'tok / item',
    dailyControlsTitle: 'Daily Rollover & Shared CLI Quota Settings',
    dailyResetMidnightLabel: 'Auto-reset Overlay at midnight (00:00)',
    dailyResetMidnightDesc: 'Starts a fresh floating counter each day at midnight while preserving full daily history.',
    dailySummaryNotifLabel: 'End-of-day Summary Notification',
    dailySummaryNotifDesc: 'Shows your daily spend, tokens & converted items at the scheduled time.',
    dailySummaryTimeLabel: 'Summary time',
    quotaScopeLabel: 'Quota Scope',
    quotaScopePerCli: 'Pooled per CLI type',
    quotaScopePerSession: 'Per CLI window (Default)',
    quotaScopeDesc: 'Track tokens independently per CLI window/session, or pool all windows of the same CLI type together.',
    rainScopeLabel: 'Falling Item Display',
    rainScopeCliWindow: 'CLI window only',
    rainScopeEverywhere: 'All screens (everywhere)',
    rainScopeDesc: 'Drop items only inside the active CLI window that earned them, or rain straight onto your current screen whenever any background CLI earns an item.',
    sessionsPooledTitle: 'Unified Per-CLI Quota Pools',
    sessionsIndividualTitle: 'Individual AI Sessions',
    sessionsViewPooledBtn: 'Per-CLI Pools',
    sessionsViewIndividualBtn: 'Individual Sessions',
    noCliPools: 'No CLI pools have spent tokens yet today.',
    dailyWeekdaysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    dailyMonthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    closeModalTitle: 'Close Settings (Studio)?',
    closeModalDesc:
      'The floating Overlay is still running in the background. Do you want to close Studio only or quit Quota Memes completely?',
    closeModalStudioOnlyBtn: 'Close Studio only (keep Overlay running)',
    closeModalQuitAllBtn: 'Quit everything (Studio + Overlay)',
    closeModalCancelBtn: 'Cancel',
    closeModalRememberLabel: 'Remember my choice (changeable in the Display tab)',
    closeBehaviorLabel: 'When closing Studio',
    closeBehaviorAsk: 'Always ask',
    closeBehaviorStudioOnly: 'Close Studio only',
    closeBehaviorQuitAll: 'Quit everything',
    closeBehaviorDesc:
      'Choose what happens when you close the Studio window while Overlay is running in the background.',
  },
};

export function buildAiCustomizePrompt(lang: LanguageCode, config?: PluginConfig | null): string {
  const curItem = config?.selectedItemId ?? 'pho-viet';
  const curTheme = config?.theme ?? 'dark';
  const curTimbre = config?.audio?.activeBundleId ?? config?.audio?.timbre ?? 'water';
  const curAlways = config?.alwaysShowIcon ? 'on' : 'off';
  const curOffline = config?.offlineManualPricing ? 'on' : 'off';

  if (lang === 'en') {
    return [
      'You are helping me customize the "Quota Memes" AI token-to-item desktop overlay & CLI plugin.',
      'Current config summary:',
      `- Active item: ${curItem} | Theme: ${curTheme} | Sound bundle: ${curTimbre} | Always-show: ${curAlways} | Offline pricing: ${curOffline}`,
      '- Config file: ~/.config/quota-memes/config.json (Linux) or %APPDATA%\\quota-memes\\config.json (Windows)',
      '- Available CLI commands (changes sync live to ALL visible icons immediately):',
      '  quota-meme item <pho-viet|mi-hao-hao|brass-bullet|rtx-5090|mercedes-benz|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-vp|robux|primogem|vbucks|pubg-uc>',
      '  quota-meme audio volume <0-100> | quota-meme audio bundle <list|water|wood-paper|arcade-8bit|minimal|create <name>|delete <id>>',
      '  quota-meme theme <light|dark> | quota-meme lang <vi|en> | quota-meme currency <usd|vnd>',
      '  quota-meme always-show <on|off> | quota-meme offline <on|off> | quota-meme fall <80-500|bottom>',
      '  quota-meme icon-size <44-112> | quota-meme icon-opacity <35-100>',
      '  quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems> <on|off>',
      '  quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]',
      '  quota-meme summary-period <day|month|year>',
      '  quota-meme quota-scope <per-cli|per-session> | quota-meme daily-reset <on|off> | quota-meme daily-summary <on|off|HH:MM>',
      '  quota-meme auto-sync <on|off> | quota-meme sync-interval <15-10080>',
      '  quota-meme recalculate [--sync] [--no-transcripts] [--json]',
      '  quota-meme studio (opens native Settings window)',
      'Please apply the following customization for me:',
      '[Describe what you want to change here]',
    ].join('\n');
  }

  return [
    'Bạn hãy giúp tôi tùy chỉnh ứng dụng "Xưởng Quy Đổi Token (Quota Memes)" — plugin theo dõi token AI & overlay vật phẩm trên từng cửa sổ CLI/Desktop.',
    'Trạng thái cấu hình hiện tại:',
    `- Vật phẩm: ${curItem} | Giao diện: ${curTheme} | Gói âm thanh: ${curTimbre} | Luôn hiện icon: ${curAlways} | Giá ngoại tuyến: ${curOffline}`,
    '- Tệp cấu hình: ~/.config/quota-memes/config.json (Linux) hoặc %APPDATA%\\quota-memes\\config.json (Windows)',
    '- Các lệnh CLI có sẵn (mọi thay đổi tự động đồng bộ tức thì lên toàn bộ icon đang hiển thị):',
    '  quota-meme item <pho-viet|mi-hao-hao|brass-bullet|rtx-5090|mercedes-benz|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-vp|robux|primogem|vbucks|pubg-uc>',
    '  quota-meme audio volume <0-100> | quota-meme audio bundle <list|water|wood-paper|arcade-8bit|minimal|create <name>|delete <id>>',
    '  quota-meme theme <light|dark> | quota-meme lang <vi|en> | quota-meme currency <usd|vnd>',
    '  quota-meme always-show <on|off> | quota-meme offline <on|off> | quota-meme fall <80-500|bottom>',
    '  quota-meme icon-size <44-112> | quota-meme icon-opacity <35-100>',
    '  quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems> <on|off>',
    '  quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]',
      '  quota-meme summary-period <day|month|year>',
    '  quota-meme quota-scope <per-cli|per-session> | quota-meme daily-reset <on|off> | quota-meme daily-summary <on|off|HH:MM>',
    '  quota-meme auto-sync <on|off> | quota-meme sync-interval <15-10080>',
    '  quota-meme recalculate [--sync] [--no-transcripts] [--json]',
    '  quota-meme studio (mở cửa sổ Cài đặt trực quan)',
    'Hãy thực hiện yêu cầu tùy chỉnh sau giúp tôi:',
    '[Nhập yêu cầu của bạn tại đây]',
  ].join('\n');
}
