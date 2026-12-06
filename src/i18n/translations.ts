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
    'valorant-rr': 'Valorant RR',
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
    'valorant-rr': 'Valorant RR',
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
  tabPolicy: string;
  perItem: string;
  spent: string;
  testRain: string;
  reset: string;
  resetTitle: string;
  catalogTitle: string;
  catalogSubtitleSuffix: string;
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
  policyTrustBadges: string[];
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
  policyManualOnlyBadge: string;
  policyOpenFileNote: string;
  policyViewFullBtn: string;
  syncLockedMsg: string;
  syncOfflineModeMsg: string;
  syncDoneDiffMsg: (n: number) => string;
  syncDoneMultiMsg: (src: string, added: number, updated: number) => string;
  syncDoneSameMsg: string;
  syncFallbackMsg: string;
  savedCustomPriceMsg: (name: string) => string;
  restoredPriceMsg: (name: string) => string;
  addedCustomModelMsg: (name: string) => string;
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
    tabPolicy: 'Chính sách',
    perItem: '/ món',
    spent: 'Đã tiêu',
    testRain: 'Spam',
    reset: 'Đặt lại',
    resetTitle: 'Đặt lại bộ đếm phiên',
    catalogTitle: 'Kho Vật Phẩm',
    catalogSubtitleSuffix: 'vật phẩm · Chọn mục tiêu quy đổi',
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
    offlineManualDesc: 'Chặn toàn bộ request tới OpenRouter; chỉ dùng giá nhập tay bên dưới.',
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
      'Nguồn giá uy tín (models.dev/api.json · openrouter.ai/api/v1/models · BerriAI/litellm GitHub): chỉ gọi khi bạn bấm Đồng bộ hoặc chạy quota-meme sync; chặn 100% khi bật Chế độ Ngoại tuyến.',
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
    policyHeaderTitle: 'Cam kết Quyền riêng tư & Minh bạch Bảo mật',
    policyHeaderSubtitle:
      'Xưởng Quy Đổi Token được thiết kế theo nguyên tắc 100% cục bộ (Local-First): dữ liệu hội thoại, prompt và mã nguồn của bạn không bao giờ rời khỏi máy tính.',
    policyTrustBadges: [
      '100% Cục bộ · Không mở web server',
      '0 Telemetry · 0 Analytics',
      'Không tải prompt hay mã nguồn',
      'Có công tắc Ngoại tuyến chặn 100% mạng',
    ],
    policyLocalDataTitle: '1. Dữ liệu chỉ đọc & lưu trữ trên máy bạn',
    policyLocalDataItems: [
      {
        title: 'Chỉ đọc số liệu token & tên model',
        detail:
          'Plugin chỉ đọc số lượng token tiêu thụ và tên model từ log cục bộ của Antigravity, Claude Code, Codex, Gemini CLI, Cline/Roo Code. Nội dung hội thoại và mã nguồn không bao giờ bị sao chép hay gửi đi.',
      },
      {
        title: 'Thư mục lưu trữ duy nhất do bạn kiểm soát',
        detail:
          'Toàn bộ cấu hình (config.json), thống kê phiên (state.json), ảnh tự nhập (custom-items.json) và âm thanh cá nhân (sounds/) nằm gọn trong ~/.config/quota-memes/ (Linux) hoặc %APPDATA%\\quota-memes\\ (Windows).',
      },
      {
        title: 'Giao tiếp nội bộ khép kín (không mở cổng LAN/Internet)',
        detail:
          'CLI, cửa sổ Cài đặt và Overlay chỉ trao đổi qua Unix Domain Socket ($XDG_RUNTIME_DIR/quota-memes.sock) trên Linux hoặc loopback nội bộ 127.0.0.1 trên Windows.',
      },
    ],
    policyNetworkTitle: '2. Minh bạch 100% mọi kết nối mạng có thể phát sinh',
    policyNetworkCols: ['Đích kết nối', 'Mục đích', 'Khi nào chạy', 'Cách kiểm soát / Tắt'],
    policyNetworkRows: [
      {
        target: 'models.dev · OpenRouter · BerriAI/LiteLLM',
        purpose: 'Cập nhật bảng giá $/1M token mới nhất cho các model AI.',
        trigger: 'Chỉ khi bạn chủ động bấm "Đồng bộ" hoặc chạy quota-meme sync (không chạy ngầm).',
        control: 'Bật "Chế độ Ngoại tuyến" để chặn 100% mọi request.',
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
    policyPermissionsTitle: '3. Quyền hệ thống & Lý do cần sử dụng',
    policyPermissionsItems: [
      {
        title: 'Đọc vị trí khung cửa sổ (hyprctl / Win32 EnumWindows)',
        detail:
          'Chỉ dùng để biết tọa độ X/Y và kích thước cửa sổ CLI/IDE nhằm gắn đúng icon vào góc cửa sổ đó. Tuyệt đối KHÔNG chụp màn hình, KHÔNG ghi lại phím bấm (keylogger).',
      },
      {
        title: 'Phát âm thanh (pw-play / paplay / winsound)',
        detail:
          'Chỉ phát hiệu ứng âm thanh tiến độ và rơi vật phẩm theo gói bạn chọn. Tuyệt đối KHÔNG truy cập hay ghi âm microphone.',
      },
      {
        title: 'Ẩn từng icon độc lập',
        detail:
          'Bạn có thể ẩn riêng icon trên bất kỳ cửa sổ nào bằng chuột phải -> "Ẩn icon này" mà không ảnh hưởng đến các cửa sổ khác.',
      },
    ],
    policyControlsTitle: '4. Điều khiển Quyền riêng tư nhanh',
    policyOfflineActiveBadge: 'Chế độ Ngoại tuyến ĐANG BẬT · Chặn 100% request giá',
    policyManualOnlyBadge: 'Mạng chỉ chạy thủ công khi bạn bấm Đồng bộ',
    policyOpenFileNote: 'Tài liệu chính sách đầy đủ được lưu cùng mã nguồn tại tệp PRIVACY.md.',
    policyViewFullBtn: 'Đọc đầy đủ Chính sách & Bảo mật',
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
    tabPolicy: 'Policy',
    perItem: '/ item',
    spent: 'Spent',
    testRain: 'Spam',
    reset: 'Reset',
    resetTitle: 'Reset session counters',
    catalogTitle: 'Item Catalog',
    catalogSubtitleSuffix: 'items · Pick conversion target',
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
    offlineManualDesc: 'Blocks all requests to OpenRouter; uses only manual prices below.',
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
      'Reputable pricing registries (models.dev/api.json · openrouter.ai/api/v1/models · BerriAI/litellm GitHub): called ONLY when you click Sync or run quota-meme sync; 100% blocked when Offline Mode is enabled.',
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
    policyHeaderTitle: 'Privacy & Security Transparency Policy',
    policyHeaderSubtitle:
      'Quota Memes is built 100% Local-First: your AI conversations, prompts, and source code never leave your machine.',
    policyTrustBadges: [
      '100% Local · Zero Web Server',
      '0 Telemetry · 0 Analytics',
      'Zero Prompt or Code Uploads',
      'One-Click Offline Kill Switch',
    ],
    policyLocalDataTitle: '1. Data Read & Stored Strictly on Your Machine',
    policyLocalDataItems: [
      {
        title: 'Token counts & model names only',
        detail:
          'The plugin reads only token usage metrics and model IDs from local logs (Antigravity, Claude Code, Codex, Gemini CLI, Cline/Roo Code). Prompt text and source code are never transmitted.',
      },
      {
        title: 'Single user-controlled data folder',
        detail:
          'All settings (config.json), session stats (state.json), custom images (custom-items.json), and personal audio (sounds/) stay inside ~/.config/quota-memes/ (Linux) or %APPDATA%\\quota-memes\\ (Windows).',
      },
      {
        title: 'Closed local IPC (no LAN/Internet ports)',
        detail:
          'CLI, Settings, and Overlay communicate strictly over a local Unix Domain Socket ($XDG_RUNTIME_DIR/quota-memes.sock) on Linux or loopback-only 127.0.0.1 on Windows.',
      },
    ],
    policyNetworkTitle: '2. Complete Outbound Network Transparency',
    policyNetworkCols: ['Endpoint / Action', 'Purpose', 'When It Runs', 'How to Disable'],
    policyNetworkRows: [
      {
        target: 'models.dev · OpenRouter · BerriAI/LiteLLM',
        purpose: 'Fetch latest $/1M token pricing rates for AI models.',
        trigger: 'Manual only when clicking Sync or running quota-meme sync (never runs silently).',
        control: 'Enable Offline Mode to block 100% of requests.',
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
    policyPermissionsTitle: '3. System Permissions Explained',
    policyPermissionsItems: [
      {
        title: 'Window geometry queries (hyprctl / Win32 EnumWindows)',
        detail:
          'Used strictly to read AI window X/Y coordinates and size so icons anchor to each window corner. NEVER captures screenshots and NEVER logs keystrokes.',
      },
      {
        title: 'Audio playback (pw-play / paplay / winsound)',
        detail:
          'Used strictly to play progress and drop sound effects from your chosen bundle. NEVER accesses or records your microphone.',
      },
      {
        title: 'Per-window icon hiding',
        detail:
          'Right-click any single icon and choose "Hide this icon" to turn off only that window while keeping all other windows active.',
      },
    ],
    policyControlsTitle: '4. Quick Privacy Controls',
    policyOfflineActiveBadge: 'Offline Mode ACTIVE · 100% of pricing requests blocked',
    policyManualOnlyBadge: 'Network runs manually only when you click Sync',
    policyOpenFileNote: 'Full policy documentation is bundled with the source code in PRIVACY.md.',
    policyViewFullBtn: 'Read Full Privacy & Security Policy',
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
      '  quota-meme item <pho-viet|mi-hao-hao|brass-bullet|rtx-5090|mercedes-benz|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-rr|robux|primogem|vbucks|pubg-uc>',
      '  quota-meme audio volume <0-100> | quota-meme audio bundle <list|water|wood-paper|arcade-8bit|minimal|create <name>|delete <id>>',
      '  quota-meme theme <light|dark> | quota-meme lang <vi|en> | quota-meme currency <usd|vnd>',
      '  quota-meme always-show <on|off> | quota-meme offline <on|off> | quota-meme fall <80-500|bottom>',
      '  quota-meme icon-size <44-112> | quota-meme icon-opacity <35-100>',
      '  quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems> <on|off>',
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
    '  quota-meme item <pho-viet|su-57|t90m-tank|ram-ddr5-16gb|xbox-5|gta-6|quan-huy|valorant-rr|robux|primogem|vbucks|pubg-uc>',
    '  quota-meme audio volume <0-100> | quota-meme audio bundle <list|water|wood-paper|arcade-8bit|minimal|create <name>|delete <id>>',
    '  quota-meme theme <light|dark> | quota-meme lang <vi|en> | quota-meme currency <usd|vnd>',
    '  quota-meme always-show <on|off> | quota-meme offline <on|off> | quota-meme fall <80-500|bottom>',
    '  quota-meme icon-size <44-112> | quota-meme icon-opacity <35-100>',
    '  quota-meme component <showCountBadge|showHoverRing|showFadedBase|showRainEffect|showQuickPopupAudio|showQuickPopupFall|showQuickPopupItems> <on|off>',
    '  quota-meme studio (mở cửa sổ Cài đặt trực quan)',
    'Hãy thực hiện yêu cầu tùy chỉnh sau giúp tôi:',
    '[Nhập yêu cầu của bạn tại đây]',
  ].join('\n');
}
