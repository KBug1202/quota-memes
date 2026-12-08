import { describe, expect, it } from 'vitest';
import { DEFAULT_ITEMS } from '../../data/defaultItems';
import { extractPriceAutofill } from '../priceAutofill';

describe('defaultItems & 3-tier priceAutofill (AC 4)', () => {
  it('provides exact 16 default items across 4 categories', () => {
    expect(DEFAULT_ITEMS).toHaveLength(16);
    const categories = new Set(DEFAULT_ITEMS.map((item) => item.category));
    expect(categories).toEqual(new Set(['tech', 'gaming', 'lifestyle', 'food']));

    const priceById = Object.fromEntries(DEFAULT_ITEMS.map((item) => [item.id, item.priceUSD]));
    expect(priceById['su-57']).toBe(40_000_000);
    expect(priceById['t90m-tank']).toBe(4_500_000);
    expect(priceById['brass-bullet']).toBe(0.5);
    expect(priceById['rtx-5090']).toBe(1_999);
    expect(priceById['ram-ddr5-16gb']).toBe(199);
    expect(priceById['xbox-5']).toBe(799.99);
    expect(priceById['mercedes-benz']).toBe(63_900);
    expect(priceById['gta-6']).toBe(79.99);
    expect(priceById['quan-huy']).toBe(0.0192);
    expect(priceById['valorant-vp']).toBe(0.0105);
    expect(priceById['robux']).toBe(0.01);
    expect(priceById['primogem']).toBe(0.0165);
    expect(priceById['vbucks']).toBe(0.0112);
    expect(priceById['pubg-uc']).toBe(0.0165);
    expect(priceById['pho-viet']).toBe(1.92);
    expect(priceById['mi-hao-hao']).toBe(0.17);
  });

  it('Tier 1 Regex: extracts USD, k, triệu/tr, and đ/vnd formats accurately', () => {
    const usdDollar = extractPriceAutofill({
      fileName: 'keycap-artisan-$19.99.png',
    });
    expect(usdDollar.primaryPriceUSD).toBe(19.99);
    expect(usdDollar.suggestedName.toLowerCase()).toContain('keycap artisan');

    const usdSuffix = extractPriceAutofill({ text: 'Mechanical switch 15usd' });
    expect(usdSuffix.primaryPriceUSD).toBe(15);

    const vndK = extractPriceAutofill({
      url: 'https://shop.example/chuot-logitech-250k',
      vndRate: 25_000,
    });
    expect(vndK.primaryPriceUSD).toBe(10); // 250,000 / 25,000

    const vndDong = extractPriceAutofill({
      text: 'Tai nghe Sony 450.000đ',
      vndRate: 25_000,
    });
    expect(vndDong.primaryPriceUSD).toBe(18); // 450,000 / 25,000

    const vndTrieu = extractPriceAutofill({
      text: 'Màn hình 1,5 triệu',
      vndRate: 25_000,
    });
    expect(vndTrieu.primaryPriceUSD).toBe(60); // 1,500,000 / 25,000

    const vndTr = extractPriceAutofill({
      text: 'SSD 1.8tr',
      vndRate: 25_000,
    });
    expect(vndTr.primaryPriceUSD).toBe(72); // 1,800,000 / 25,000
  });

  it('Tier 2 Dictionary: suggests local market price chips from Vietnamese/English keywords', () => {
    const res = extractPriceAutofill({
      text: 'Ly trà sữa trân châu',
      vndRate: 25_000,
    });
    expect(res.primaryPriceUSD).toBeCloseTo(2.2, 2); // 55,000 / 25,000
    expect(res.chips.some((c) => c.source === 'dictionary')).toBe(true);

    const ssdRes = extractPriceAutofill({
      fileName: 'o-cung-ssd-samsung.jpg',
      vndRate: 25_000,
    });
    expect(ssdRes.chips.some((c) => c.source === 'dictionary')).toBe(true);
    expect(ssdRes.primaryPriceUSD).toBeCloseTo(38, 2);
  });

  it('Tier 3 Multi-Number: extracts deduplicated quick-pick chips for multiple numbers', () => {
    const res = extractPriceAutofill({
      text: 'Combo 12.50 hoac 29.99 hoac 12.50',
    });
    const multiChips = res.chips.filter((c) => c.source === 'multi-number');
    expect(multiChips).toHaveLength(2);
    expect(multiChips.map((c) => c.priceUSD)).toEqual([12.5, 29.99]);
  });

  it('handles empty input gracefully', () => {
    const empty = extractPriceAutofill({});
    expect(empty.suggestedName).toBe('');
    expect(empty.primaryPriceUSD).toBeNull();
    expect(empty.chips).toEqual([]);
  });
});
