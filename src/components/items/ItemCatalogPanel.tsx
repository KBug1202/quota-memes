import { useMemo, useState } from 'react';
import { ImagePlus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { DEFAULT_ITEMS } from '../../data/defaultItems';
import { formatMoney } from '../../engine/pricingMath';
import {
  STUDIO_STRINGS,
  getLocalizedItemName,
} from '../../i18n/translations';
import type {
  CatalogItem,
  CurrencyCode,
  LanguageCode,
} from '../../types/models';
import { Badge, Button, Panel } from '../ui';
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

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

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
  const [searchQuery, setSearchQuery] = useState('');
  const t = STUDIO_STRINGS[language];

  const allItems = useMemo(
    () => [...customItems, ...DEFAULT_ITEMS],
    [customItems],
  );

  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const filteredItems = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery);
    if (!normalizedQuery) return allItems;

    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return allItems.filter((item) => {
      const haystack = normalizeSearchText(
        [
          getLocalizedItemName(item, 'vi'),
          getLocalizedItemName(item, 'en'),
          item.name,
          item.id,
        ].join(' '),
      );
      return tokens.every((token) => haystack.includes(token));
    });
  }, [allItems, searchQuery]);

  return (
    <Panel
      title={t.catalogTitle}
      subtitle={
        isSearching
          ? `${filteredItems.length}/${allItems.length} ${t.catalogSubtitleSuffix}`
          : `${allItems.length} ${t.catalogSubtitleSuffix}`
      }
      variant="cream"
    >
      <div className="space-y-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            variant="gold"
            size="sm"
            onClick={() => {
              onUiInteract();
              onOpenCustomModal();
            }}
            data-testid="open-custom-item-modal"
            className="self-start sm:self-auto"
          >
            +custom
          </Button>

          <div className="relative w-full shrink-0 sm:w-60">
            <Search
              size={14}
              strokeWidth={2.3}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--ink-muted)]"
            />
            <input
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery.length > 0) {
                  e.preventDefault();
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              data-clear-on-escape="true"
              data-testid="catalog-search-input"
              aria-label={t.searchItemsPlaceholder}
              placeholder={t.searchItemsPlaceholder}
              className="w-full rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] py-1.5 pr-8 pl-8 text-xs font-bold text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--border-gold)] focus:outline-none"
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onUiInteract();
                  setSearchQuery('');
                }}
                aria-label={t.clearSearch}
                title={t.clearSearch}
                data-testid="catalog-search-clear"
                className="absolute top-1/2 right-1.5 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--paper-parchment)] hover:text-[var(--ink-primary)]"
              >
                <X size={13} strokeWidth={2.4} />
              </button>
            ) : null}
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-xl border-2 border-solid border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-4 py-8 text-center">
            <p className="text-sm font-bold text-[var(--ink-secondary)]">
              {isSearching ? t.emptySearch(trimmedQuery) : t.emptyCustom}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {isSearching ? (
                <Button
                  variant="paper"
                  size="sm"
                  onClick={() => {
                    onUiInteract();
                    setSearchQuery('');
                  }}
                  data-testid="catalog-search-reset-btn"
                  icon={<X size={14} strokeWidth={2.2} />}
                >
                  {t.clearSearch}
                </Button>
              ) : null}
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
