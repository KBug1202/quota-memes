import { useMemo, useState } from 'react';
import { ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import { DEFAULT_ITEMS } from '../../data/defaultItems';
import { formatMoney } from '../../engine/pricingMath';
import {
  CATEGORY_LABELS_BY_LANG,
  STUDIO_STRINGS,
  getLocalizedItemName,
} from '../../i18n/translations';
import type {
  CatalogItem,
  CurrencyCode,
  ItemCategory,
  LanguageCode,
} from '../../types/models';
import { Badge, Button, Panel, Tabs, type TabItem } from '../ui';
import { ItemSvgArt } from './ItemSvgArt';

export interface ItemCatalogPanelProps {
  customItems: CatalogItem[];
  selectedItemId: string;
  currency: CurrencyCode;
  vndRate: number;
  onSelectItem: (item: CatalogItem) => void;
  onDeleteCustomItem: (id: string) => void;
  onOpenCustomModal: () => void;
  onUiInteract: () => void;
  language?: LanguageCode;
}

type FilterCategory = 'all' | ItemCategory;

const CATEGORY_ORDER: FilterCategory[] = [
  'all',
  'tech',
  'gaming',
  'food',
  'custom',
];

export function ItemCatalogPanel({
  customItems,
  selectedItemId,
  currency,
  vndRate,
  onSelectItem,
  onDeleteCustomItem,
  onOpenCustomModal,
  onUiInteract,
  language = 'vi',
}: ItemCatalogPanelProps) {
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('all');
  const t = STUDIO_STRINGS[language];
  const catLabels = CATEGORY_LABELS_BY_LANG[language];

  const allItems = useMemo(
    () => [...customItems, ...DEFAULT_ITEMS],
    [customItems],
  );

  const filteredItems = useMemo(() => {
    if (activeCategory === 'all') return allItems;
    if (activeCategory === 'custom') {
      return allItems.filter((item) => item.isCustom);
    }
    return allItems.filter((item) => item.category === activeCategory);
  }, [activeCategory, allItems]);

  const categoryTabs: TabItem<FilterCategory>[] = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        id: cat,
        label: catLabels[cat],
        badge:
          cat === 'custom' && customItems.length > 0 ? (
            <span className="tabular-nums font-mono-num text-[10px] font-extrabold opacity-80">
              {customItems.length}
            </span>
          ) : undefined,
      })),
    [catLabels, customItems.length],
  );

  return (
    <Panel
      title={t.catalogTitle}
      subtitle={`${allItems.length} ${t.catalogSubtitleSuffix}`}
      actions={
        <Button
          variant="gold"
          size="sm"
          onClick={() => {
            onUiInteract();
            onOpenCustomModal();
          }}
          data-testid="open-custom-item-modal"
          icon={<ImagePlus size={15} strokeWidth={2.2} />}
        >
          <span>{t.importImage}</span>
        </Button>
      }
      variant="cream"
    >
      <div className="space-y-3.5">
        <Tabs
          tabs={categoryTabs}
          activeId={activeCategory}
          onChange={(cat) => {
            onUiInteract();
            setActiveCategory(cat);
          }}
          size="sm"
          ariaLabel="Lọc danh mục vật phẩm"
          className="w-full"
        />

        {filteredItems.length === 0 ? (
          <div className="rounded-xl border-2 border-solid border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-4 py-8 text-center">
            <p className="text-sm font-bold text-[var(--ink-secondary)]">
              {t.emptyCustom}
            </p>
            <div className="mt-3">
              <Button
                variant="gold"
                size="sm"
                onClick={() => {
                  onUiInteract();
                  onOpenCustomModal();
                }}
                icon={<ImagePlus size={14} strokeWidth={2.2} />}
              >
                {t.importNow}
              </Button>
            </div>
          </div>
        ) : (
          <div
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4"
            role="listbox"
            aria-label="Danh sách vật phẩm quy đổi"
          >
            {filteredItems.map((item) => {
              const isSelected = item.id === selectedItemId;
              return (
                <div key={item.id} className="relative">
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`catalog-item-${item.id}`}
                    onClick={() => {
                      onUiInteract();
                      onSelectItem(item);
                    }}
                    className={[
                      'cartoon-card flex h-full w-full flex-col items-center justify-between rounded-xl p-2.5 text-center',
                      isSelected ? 'cartoon-card-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <div className="flex h-16 w-16 items-center justify-center">
                      {item.stampDataUrl || item.imagePath ? (
                        <img
                          src={item.stampDataUrl || item.imagePath}
                          alt={item.name}
                          className="h-14 w-14 object-contain"
                          draggable={false}
                        />
                      ) : (
                        <ItemSvgArt
                          svgId={item.svgId ?? 'pho-viet'}
                          size={58}
                          title={item.name}
                        />
                      )}
                    </div>

                    <div className="mt-1.5 w-full space-y-1">
                      <p className="line-clamp-2 text-xs font-extrabold leading-tight text-[var(--ink-primary)]">
                        {getLocalizedItemName(item, language)}
                      </p>
                      <div className="flex items-center justify-center gap-1">
                        <Badge
                          variant={isSelected ? 'gold' : 'paper'}
                          className="!px-2 !py-0.5 text-[11px]"
                        >
                          <span className="tabular-nums font-mono-num">
                            {formatMoney(item.priceUSD, currency, vndRate)}
                          </span>
                        </Badge>
                      </div>
                    </div>

                    {isSelected ? (
                      <span
                        className="absolute top-1.5 left-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#241C14] bg-[var(--gold-main)]"
                        data-keep-ink="true"
                        aria-hidden="true"
                      >
                        <Sparkles size={11} strokeWidth={2.4} />
                      </span>
                    ) : null}
                  </button>

                  {item.isCustom ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onUiInteract();
                        onDeleteCustomItem(item.id);
                      }}
                      aria-label={`Xóa ${item.name}`}
                      title={`Xóa ${item.name}`}
                      data-testid={`delete-custom-item-${item.id}`}
                      className="absolute top-1.5 right-1.5 z-[4] inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#241C14] bg-[var(--vermilion-paper)] text-[var(--vermilion-ink)] hover:bg-[var(--vermilion-fill)] hover:text-[#FFFCF5]"
                    >
                      <Trash2 size={12} strokeWidth={2.2} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Panel>
  );
}
