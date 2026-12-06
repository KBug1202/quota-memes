import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  ClipboardPaste,
  ImagePlus,
  Link2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { extractPriceAutofill } from '../../engine/priceAutofill';
import { formatVnd, usdToVnd } from '../../engine/pricingMath';
import {
  createCutoutFromImage,
  createPaperStampFromImage,
  detectImageHasTransparency,
  isValidImportUrl,
  loadImageForStamp,
} from '../../engine/stampRenderer';
import { MIN_ITEM_PRICE_USD, type CatalogItem } from '../../types/models';
import { Badge, Button, Input, Modal, ToggleSwitch } from '../ui';

export interface CustomItemModalProps {
  open: boolean;
  onClose: () => void;
  vndRate: number;
  onSaveItem: (item: CatalogItem) => Promise<{ error?: string }>;
  onUiInteract: () => void;
}

const SOURCE_LABELS: Record<'regex' | 'dictionary' | 'multi-number', string> = {
  regex: 'Regex',
  dictionary: 'Từ điển',
  'multi-number': 'Số nhanh',
};

export function CustomItemModal({
  open,
  onClose,
  vndRate,
  onSaveItem,
  onUiInteract,
}: CustomItemModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const [hasTransparency, setHasTransparency] = useState(false);
  const [usePaperFrame, setUsePaperFrame] = useState(true);

  const [name, setName] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [sourceFileName, setSourceFileName] = useState('');
  const [clipboardText, setClipboardText] = useState('');
  const [stampDataUrl, setStampDataUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const resetDraft = useCallback(() => {
    setName('');
    setPriceInput('');
    setUrlInput('');
    setSourceFileName('');
    setClipboardText('');
    setStampDataUrl(null);
    setIsDragging(false);
    setIsLoadingImage(false);
    setImageError(null);
    setFormError(null);
    setIsSaving(false);
  }, []);

  const handleClose = useCallback(() => {
    resetDraft();
    onClose();
  }, [onClose, resetDraft]);

  const isDataImageUrl = urlInput.trim().toLowerCase().startsWith('data:image/');

  const autofill = useMemo(
    () =>
      extractPriceAutofill({
        text: [name, clipboardText].filter(Boolean).join(' '),
        fileName: sourceFileName || undefined,
        url: !isDataImageUrl && urlInput.trim() ? urlInput.trim() : undefined,
        vndRate,
      }),
    [name, clipboardText, sourceFileName, urlInput, isDataImageUrl, vndRate],
  );

  const applyAutofillIfEmpty = useCallback(
    (input: { text?: string; fileName?: string; url?: string }) => {
      const safeUrl =
        input.url && !input.url.trim().toLowerCase().startsWith('data:image/')
          ? input.url
          : undefined;
      const result = extractPriceAutofill({
        text: input.text,
        fileName: input.fileName,
        url: safeUrl,
        vndRate,
      });
      if (result.suggestedName) {
        setName((prev) => (prev.trim() ? prev : result.suggestedName));
      }
      if (result.primaryPriceUSD !== null) {
        setPriceInput((prev) =>
          prev.trim() ? prev : result.primaryPriceUSD!.toFixed(2),
        );
      }
    },
    [vndRate],
  );

  const processImageSource = useCallback(
    async (source: File | Blob | string, meta?: { fileName?: string; url?: string }) => {
      setIsLoadingImage(true);
      setImageError(null);
      setFormError(null);

      if (meta?.fileName) {
        setSourceFileName(meta.fileName);
        applyAutofillIfEmpty({ fileName: meta.fileName });
      }
      if (meta?.url) {
        applyAutofillIfEmpty({ url: meta.url });
      }

      const loaded = await loadImageForStamp(source);
      if (loaded.image) {
        try {
          loadedImgRef.current = loaded.image;
          const transparent = detectImageHasTransparency(loaded.image);
          setHasTransparency(transparent);
          const shouldFrame = !transparent;
          setUsePaperFrame(shouldFrame);
          const dataUrl = shouldFrame
            ? createPaperStampFromImage(loaded.image, 160)
            : createCutoutFromImage(loaded.image, 160);
          setStampDataUrl(dataUrl);
          setImageError(null);
        } catch (err) {
          setImageError(
            err instanceof Error
              ? err.message
              : 'Không thể đóng khung Tem Giấy cho ảnh này.',
          );
        }
      } else {
        setImageError(
          loaded.errorMessage ??
            'Không thể tải ảnh. Hãy thử dán ảnh bằng Ctrl+V hoặc kéo thả file.',
        );
      }

      setIsLoadingImage(false);
    },
    [applyAutofillIfEmpty],
  );

  const handleFileSelected = useCallback(
    (file: File | undefined | null) => {
      if (!file) return;
      onUiInteract();
      void processImageSource(file, { fileName: file.name });
    },
    [onUiInteract, processImageSource],
  );

  const handleUrlSubmit = useCallback(async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    onUiInteract();

    // Always run 3-tier price autofill immediately even on HTML product pages
    applyAutofillIfEmpty({ url: trimmed });

    if (!isValidImportUrl(trimmed)) {
      setImageError(
        'URL không hợp lệ. Chỉ chấp nhận http://, https:// hoặc data:image/.',
      );
      return;
    }

    await processImageSource(trimmed, { url: trimmed });
  }, [applyAutofillIfEmpty, onUiInteract, processImageSource, urlInput]);

  const handlePastePayload = useCallback(
    (clipboardData: DataTransfer | null | undefined, target?: EventTarget | null) => {
      if (!clipboardData) return;

      const items = Array.from(clipboardData.items ?? []);
      const imageItem = items.find((item) => item.type.startsWith('image/'));
      if (imageItem) {
        const blob = imageItem.getAsFile();
        if (blob) {
          onUiInteract();
          void processImageSource(blob, {
            fileName: blob.name || undefined,
          });
          return;
        }
      }

      const pastedText = clipboardData.getData('text/plain')?.trim();
      if (!pastedText) return;

      // Avoid overwriting normal input editing unless pasted onto dropzone or URL
      const isInputEl =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;

      if (isValidImportUrl(pastedText)) {
        setUrlInput(pastedText);
        applyAutofillIfEmpty({ url: pastedText });
        if (!isInputEl) {
          void processImageSource(pastedText, { url: pastedText });
        }
      } else if (!isInputEl) {
        setClipboardText(pastedText);
        applyAutofillIfEmpty({ text: pastedText });
      }
    },
    [applyAutofillIfEmpty, onUiInteract, processImageSource],
  );

  // Document-level Ctrl+V paste listener while modal is open
  useEffect(() => {
    if (!open) return;

    const onDocumentPaste = (event: globalThis.ClipboardEvent) => {
      handlePastePayload(event.clipboardData, event.target);
    };

    document.addEventListener('paste', onDocumentPaste);
    return () => {
      document.removeEventListener('paste', onDocumentPaste);
    };
  }, [handlePastePayload, open]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    const parsedPrice = Number(priceInput);

    if (!stampDataUrl) {
      setFormError('Vui lòng nạp hoặc dán ảnh để đóng khung Tem Giấy trước khi lưu.');
      return;
    }
    if (!trimmedName) {
      setFormError('Vui lòng nhập tên vật phẩm.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < MIN_ITEM_PRICE_USD) {
      setFormError(`Giá vật phẩm tối thiểu phải từ $${MIN_ITEM_PRICE_USD.toFixed(2)} USD.`);
      return;
    }

    setIsSaving(true);
    setFormError(null);
    onUiInteract();

    const newItem: CatalogItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      priceUSD: Number(parsedPrice.toFixed(2)),
      category: 'custom',
      isCustom: true,
      stampDataUrl,
      createdAt: new Date().toISOString(),
    };

    const res = await onSaveItem(newItem);
    setIsSaving(false);

    if (res.error) {
      setFormError(res.error);
      return;
    }

    handleClose();
  };

  const parsedPriceNum = Number(priceInput);
  const vndPreview =
    Number.isFinite(parsedPriceNum) && parsedPriceNum > 0
      ? formatVnd(usdToVnd(parsedPriceNum, vndRate))
      : null;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Nhập Ảnh & Tự Điền Giá"
      subtitle="Đóng khung Tem Giấy Cel-Shaded · Gợi ý giá 3 tầng"
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="paper" size="md" onClick={handleClose}>
            Hủy
          </Button>
          <Button
            variant="gold"
            size="md"
            disabled={isSaving || isLoadingImage}
            onClick={() => void handleSave()}
            data-testid="save-custom-item-btn"
          >
            {isSaving ? 'Đang lưu...' : 'Lưu vật phẩm'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-12">
          {/* Drop & File Picker Zone */}
          <div className="sm:col-span-7 space-y-2.5">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              data-testid="custom-item-dropzone"
              className={[
                'rounded-xl border-2 border-solid p-4 text-center transition-colors',
                isDragging
                  ? 'border-[var(--jade-fill)] bg-[var(--jade-paper)]'
                  : 'border-[var(--ink-hairline)] bg-[var(--paper-ivory)]',
              ].join(' ')}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                data-testid="custom-item-file-input"
                className="hidden"
                onChange={(event) =>
                  handleFileSelected(event.target.files?.[0])
                }
              />

              <div className="flex flex-col items-center gap-2">
                <span
                  data-keep-ink="true"
                  className="btn-3band-gold inline-flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#241C14]"
                >
                  <Upload size={18} strokeWidth={2.2} />
                </span>
                <p className="text-xs font-extrabold text-[var(--ink-primary)]">
                  Kéo thả ảnh vào đây hoặc nhấn Ctrl+V để dán
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="paper"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    icon={<ImagePlus size={14} strokeWidth={2.2} />}
                  >
                    Chọn file ảnh
                  </Button>
                  <Badge variant="paper" icon={<ClipboardPaste size={12} strokeWidth={2.2} />}>
                    Ctrl+V
                  </Badge>
                </div>
              </div>
            </div>

            {stampDataUrl ? (
              <div className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-3 py-2">
                <ToggleSwitch
                  label="Đóng khung Tem Giấy Cel-Shaded"
                  description={
                    hasTransparency
                      ? 'Đã nhận diện ảnh tách phông trong suốt — tắt khung để đường nét đứt bám sát viền'
                      : 'Tắt nếu muốn giữ nguyên ảnh không khung'
                  }
                  checked={usePaperFrame}
                  onChange={(nextFrame) => {
                    onUiInteract();
                    setUsePaperFrame(nextFrame);
                    if (loadedImgRef.current) {
                      try {
                        setStampDataUrl(
                          nextFrame
                            ? createPaperStampFromImage(loadedImgRef.current, 160)
                            : createCutoutFromImage(loadedImgRef.current, 160),
                        );
                      } catch {
                        // ignore
                      }
                    }
                  }}
                />
              </div>
            ) : null}

            {/* URL Import Row */}
            <div className="flex items-end gap-2">
              <Input
                label="Hoặc dán URL sản phẩm / URL ảnh"
                value={urlInput}
                onChange={(event) => {
                  const val = event.target.value;
                  setUrlInput(val);
                  if (/^https?:\/\/[^/\s]+\/\S+/i.test(val.trim())) {
                    applyAutofillIfEmpty({ url: val });
                  }
                }}
                placeholder="https://shop.example/chuot-250k"
                prefix={<Link2 size={14} strokeWidth={2.2} />}
                containerClassName="flex-1"
                data-testid="custom-item-url-input"
              />
              <Button
                variant="paper"
                size="md"
                disabled={isLoadingImage || !urlInput.trim()}
                onClick={() => void handleUrlSubmit()}
                data-testid="custom-item-url-fetch-btn"
              >
                {isLoadingImage ? 'Đang tải...' : 'Nạp URL'}
              </Button>
            </div>

            {imageError ? (
              <p
                role="alert"
                data-testid="custom-item-image-error"
                className="rounded-lg border border-[var(--vermilion-fill)] bg-[var(--vermilion-paper)] px-2.5 py-1.5 text-xs font-bold text-[var(--vermilion-ink)]"
              >
                {imageError}
              </p>
            ) : null}
          </div>

          {/* Paper Stamp Preview */}
          <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl border-2 border-[var(--ink-hairline)] bg-[var(--paper-ivory)] p-3">
            <span className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[var(--ink-secondary)]">
              Xem trước Tem Giấy
            </span>
            {stampDataUrl ? (
              <img
                src={stampDataUrl}
                alt="Tem Giấy xem trước"
                data-testid="custom-stamp-preview"
                className="h-32 w-32 object-contain"
              />
            ) : (
              <div className="flex h-32 w-32 flex-col items-center justify-center rounded-xl border-2 border-solid border-[var(--ink-hairline)] bg-[var(--paper-cream)] text-center p-2">
                <ImagePlus size={24} strokeWidth={2.2} className="text-[var(--ink-muted)]" />
                <span className="mt-1 text-[11px] font-bold text-[var(--ink-muted)]">
                  Chưa có ảnh
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Name & Price Inputs */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Tên vật phẩm"
            value={name}
            onChange={(event) => {
              const val = event.target.value;
              setName(val);
              setFormError(null);
            }}
            placeholder="Ví dụ: Chuột gaming 250k"
            data-testid="custom-item-name-input"
          />

          <Input
            label="Đơn giá (USD)"
            type="number"
            min={MIN_ITEM_PRICE_USD}
            step="0.01"
            value={priceInput}
            onChange={(event) => {
              setPriceInput(event.target.value);
              setFormError(null);
            }}
            placeholder="0.01"
            prefix="$"
            suffix={vndPreview ? <span className="tabular-nums">≈ {vndPreview}</span> : undefined}
            className="tabular-nums font-mono-num"
            data-testid="custom-item-price-input"
          />
        </div>

        {/* 3-Tier Autofill Price Chips */}
        {autofill.chips.length > 0 ? (
          <div className="space-y-1.5 rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] p-2.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--ink-primary)]">
              <Sparkles size={13} strokeWidth={2.2} className="text-[var(--gold-text)]" />
              <span>Gợi ý tự điền giá 3 tầng (chạm để chọn):</span>
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="autofill-chips">
              {autofill.chips.map((chip) => (
                <button
                  key={`${chip.source}-${chip.priceUSD}`}
                  type="button"
                  onClick={() => {
                    onUiInteract();
                    setPriceInput(chip.priceUSD.toFixed(2));
                    if (!name.trim() && autofill.suggestedName) {
                      setName(autofill.suggestedName);
                    }
                    setFormError(null);
                  }}
                  className="btn-3band btn-3band-paper inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold"
                >
                  <span className="tabular-nums font-mono-num">{chip.label}</span>
                  <span className="text-[10px] font-extrabold text-[var(--gold-text)]">
                    · {SOURCE_LABELS[chip.source]}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {formError ? (
          <p
            role="alert"
            data-testid="custom-item-form-error"
            className="rounded-lg border border-[var(--vermilion-fill)] bg-[var(--vermilion-paper)] px-3 py-2 text-xs font-bold text-[var(--vermilion-ink)]"
          >
            {formError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
