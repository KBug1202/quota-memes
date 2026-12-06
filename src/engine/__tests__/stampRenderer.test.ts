import { render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItemSvgArt, getItemImagePath } from '../../components/items/ItemSvgArt';
import type { DefaultItemId } from '../../types/models';
import {
  createCutoutFromImage,
  createPaperStampFromImage,
  detectImageHasTransparency,
  isValidImportUrl,
} from '../stampRenderer';

const ALL_DEFAULT_IDS: DefaultItemId[] = [
  'su-57',
  't90m-tank',
  'ram-ddr5-16gb',
  'xbox-5',
  'gta-6',
  'quan-huy',
  'valorant-rr',
  'robux',
  'primogem',
  'vbucks',
  'pubg-uc',
  'pho-viet',
];

describe('ItemSvgArt & getItemImagePath', () => {
  it('resolves bundled transparent cutout PNG paths for all 12 default items', () => {
    for (const id of ALL_DEFAULT_IDS) {
      expect(getItemImagePath(id)).toBe(`./items/${id}.png`);
    }
  });

  it('renders <img> cutout via ItemSvgArt React component', () => {
    const { container } = render(
      createElement(ItemSvgArt, { svgId: 'ram-ddr5-16gb', size: 64, title: 'RAM DDR5 16GB' }),
    );
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('alt')).toBe('RAM DDR5 16GB');
    expect(img?.getAttribute('src')).toBe('./items/ram-ddr5-16gb.png');
  });
});

describe('stampRenderer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates import URLs strictly', () => {
    expect(isValidImportUrl('https://example.com/item.png')).toBe(true);
    expect(isValidImportUrl('http://example.com/item.png')).toBe(true);
    expect(isValidImportUrl('data:image/png;base64,abc')).toBe(true);
    expect(isValidImportUrl('javascript:alert(1)')).toBe(false);
    expect(isValidImportUrl('ftp://example.com/a.png')).toBe(false);
    expect(isValidImportUrl('')).toBe(false);
  });

  it('detects transparency and renders transparent cutouts & paper stamps cleanly', () => {
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const arr = new Uint8ClampedArray(w * h * 4);
        // Make half opaque and half transparent
        for (let i = 0; i < (w * h) / 2; i += 1) {
          arr[i * 4 + 3] = 255;
        }
        return { data: arr };
      }),
    };

    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 128,
          height: 128,
          getContext: () => mockCtx,
          toDataURL: () => 'data:image/png;base64,CUTOUT_OK',
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    });

    const fakeImg = { naturalWidth: 256, naturalHeight: 256 } as HTMLImageElement;
    expect(detectImageHasTransparency(fakeImg)).toBe(true);
    expect(createCutoutFromImage(fakeImg)).toBe('data:image/png;base64,CUTOUT_OK');
    expect(createPaperStampFromImage(fakeImg)).toBe('data:image/png;base64,CUTOUT_OK');
  });
});
