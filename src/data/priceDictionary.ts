export interface PriceDictionaryEntry {
  id: string;
  label: string;
  keywords: string[];
  /** Reference price in VND (converted via vndRate when priceUSD is absent) */
  priceVND?: number;
  /** Direct reference price in USD when priced globally */
  priceUSD?: number;
}

export const PRICE_DICTIONARY: PriceDictionaryEntry[] = [
  {
    id: 'chuot',
    label: 'Chuột gaming',
    keywords: ['chuột', 'chuot', 'mouse'],
    priceVND: 450_000,
  },
  {
    id: 'ban-phim',
    label: 'Bàn phím cơ',
    keywords: ['bàn phím', 'ban phim', 'keyboard', 'keychron'],
    priceVND: 1_200_000,
  },
  {
    id: 'ssd',
    label: 'Ổ cứng SSD 500GB',
    keywords: ['ssd', 'nvme', 'ổ cứng', 'o cung'],
    priceVND: 950_000,
  },
  {
    id: 'ram',
    label: 'Thanh RAM 16GB',
    keywords: ['ram', 'ddr4', 'ddr5'],
    priceVND: 2_500_000,
  },
  {
    id: 'man-hinh',
    label: 'Màn hình 27 inch',
    keywords: ['màn hình', 'man hinh', 'monitor'],
    priceVND: 4_500_000,
  },
  {
    id: 'tai-nghe',
    label: 'Tai nghe Bluetooth',
    keywords: ['tai nghe', 'headphone', 'earphone', 'airpods'],
    priceVND: 650_000,
  },
  {
    id: 'netflix',
    label: 'Gói Netflix tháng',
    keywords: ['netflix'],
    priceVND: 273_000,
  },
  {
    id: 'spotify',
    label: 'Spotify Premium tháng',
    keywords: ['spotify'],
    priceVND: 65_000,
  },
  {
    id: 'tra-sua',
    label: 'Ly trà sữa full topping',
    keywords: ['trà sữa', 'tra sua', 'milk tea', 'boba'],
    priceVND: 55_000,
  },
  {
    id: 'ca-phe',
    label: 'Cà phê sữa đá',
    keywords: ['cà phê', 'ca phe', 'cafe', 'coffee'],
    priceVND: 38_000,
  },
  {
    id: 'pho',
    label: 'Tô phở đặc biệt',
    keywords: ['phở', 'pho'],
    priceVND: 60_000,
  },
  {
    id: 'banh-mi',
    label: 'Ổ bánh mì thịt',
    keywords: ['bánh mì', 'banh mi'],
    priceVND: 30_000,
  },
  {
    id: 'sach',
    label: 'Sách kỹ thuật / tiểu thuyết',
    keywords: ['sách', 'sach', 'book'],
    priceVND: 180_000,
  },
  {
    id: 'ao',
    label: 'Áo thun dev',
    keywords: ['áo', 'ao', 'shirt', 'hoodie'],
    priceVND: 280_000,
  },
  {
    id: 'cap-sac',
    label: 'Cáp sạc nhanh Type-C',
    keywords: ['cáp', 'cap sac', 'sạc', 'charger', 'cable'],
    priceVND: 150_000,
  },
];
