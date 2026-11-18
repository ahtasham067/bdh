'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ImageIcon, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { CategoryCombobox, type PickerWords } from '@/components/admin/category-picker';
import { allows, useAdminIdentity } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { useBrands } from '@/hooks/use-brands';
import { authFetch } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import {
  effectiveDiscount,
  newSize,
  productFormFields,
  productFormProblems,
  sizeLabel,
  stockAndPricesSummary,
  type DiscountMode,
  type ProductFormState,
  type SellingDraft,
  type SizeDraft,
} from '@/lib/client/product-form';
import { formatCurrency, getCurrencySymbol } from '@/lib/currency';
import { cn } from '@/lib/utils';

const MAX_COLORS = 20;
const BRAND_WORDS: PickerWords = {
  choose: 'Choose a brand',
  noneYet: 'No brands yet (Catalog → Brands)',
  search: 'Search brands',
  notFound: 'No brand found.',
  clear: 'No brand',
};
const section = 'flex flex-col gap-6 rounded-card border border-line bg-surface p-5 sm:p-7';
const subsectionTitle = 'text-[17px] font-bold';
const hint = 'text-[14px] leading-[1.5] text-ink-muted';
const checkboxLabel = 'flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-bold';
const checkbox = 'size-5 shrink-0 accent-brand';
const iconButton = inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0' });

/** A numbered step of the form: ① Basic information, ② Variants, ③ Stock & pricing. */
function FormStep({
  step,
  id,
  title,
  lead,
  aside,
  children,
}: {
  step: number;
  id: string;
  title: string;
  lead?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={section} aria-labelledby={id}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-[14px] font-bold text-on-brand"
          >
            {step}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={id} className="font-display text-[18px] font-semibold leading-[1.25]">
              {title}
            </h2>
            {lead && <p className={hint}>{lead}</p>}
          </div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A price field: the currency in the label, a numeric keyboard on phones. */
function PriceInput({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return <Input id={id} inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />;
}

/**
 * Whether the discounts are shown but can't be changed (an account without the Discounts section;
 * the API refuses a change from it anyway). The form still sends them as they were.
 */
const DiscountLock = createContext(false);

/**
 * A discount (added after the port): a discounted price, or a percentage off whose price is shown
 * below it (the server works it out the same way, to the paisa).
 */
function DiscountField({
  id,
  label,
  hint: note,
  price,
  mode,
  discount,
  percent,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  price: string;
  mode: DiscountMode;
  discount: string;
  percent: string;
  onChange: (patch: { mode?: DiscountMode; discount?: string; percent?: string }) => void;
}) {
  const symbol = getCurrencySymbol();
  const locked = useContext(DiscountLock);
  const result = mode === 'percent' ? effectiveDiscount(price, '', 'percent', percent) : '';
  if (locked) {
    const shown =
      mode === 'percent' && percent.trim()
        ? `${percent.trim()}% off${result ? `: customers pay ${formatCurrency(Number(result))}` : ''}`
        : mode === 'price' && discount.trim()
          ? formatCurrency(Number(discount.replace(/,/g, '')))
          : 'No discount';
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[15px] font-bold text-ink">{label}</p>
        <p id={id} className="text-[15px] text-ink-soft">
          {shown}
        </p>
        <p className={hint}>Only staff with the Discounts section can change discounts.</p>
      </div>
    );
  }
  const toggle = (active: boolean) =>
    cn(
      'h-9 px-3 text-[14px] font-bold transition-colors outline-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-2',
      active ? 'bg-brand text-on-brand' : 'bg-surface text-ink-soft hover:bg-paper-hover',
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>{mode === 'percent' ? `${label} (% off)` : `${label} (${symbol})`}</Label>
        <div role="group" aria-label={`${label} as`} className="flex overflow-hidden rounded-[8px] border-[1.5px] border-line-strong">
          <button type="button" aria-pressed={mode === 'price'} onClick={() => onChange({ mode: 'price' })} className={toggle(mode === 'price')}>
            Price
          </button>
          <button type="button" aria-pressed={mode === 'percent'} onClick={() => onChange({ mode: 'percent' })} className={toggle(mode === 'percent')}>
            % off
          </button>
        </div>
      </div>
      {mode === 'price' ? (
        <PriceInput id={id} value={discount} onChange={(value) => onChange({ discount: value })} placeholder="No discount" />
      ) : (
        <div className="relative">
          <Input
            id={id}
            inputMode="decimal"
            value={percent}
            onChange={(event) => onChange({ percent: event.target.value })}
            placeholder="e.g. 10"
            className="pr-10"
          />
          <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-ink-muted">
            %
          </span>
        </div>
      )}
      {mode === 'percent' && result ? <p className={hint}>Customers pay {formatCurrency(Number(result))}.</p> : note && <p className={hint}>{note}</p>}
    </div>
  );
}

/** One way of selling (single pieces, or packs): a switch-like checkbox, and its fields when on. */
function SellingPanel({
  label,
  checked,
  onCheckedChange,
  children,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <fieldset className={cn('flex flex-col gap-3 rounded-[8px] border px-4 py-2', checked ? 'border-line-strong bg-surface pb-4' : 'border-line bg-paper')}>
      <label className={checkboxLabel}>
        <input type="checkbox" checked={checked} onChange={(event) => onCheckedChange(event.target.checked)} className={checkbox} />
        {label}
      </label>
      {checked && children}
    </fieldset>
  );
}

/**
 * Stock and cost, then single piece and pack selling, each with a price and an optional discounted
 * price. A size's single piece price is typed in its row in ② (`priceInRow`), so here it is only shown.
 */
function StockAndSelling({
  value,
  onChange,
  idPrefix,
  trackStock,
  priceInRow = false,
}: {
  value: SellingDraft & { stock: string; cost: string };
  onChange: (patch: Partial<SellingDraft & { stock: string; cost: string }>) => void;
  idPrefix: string;
  trackStock: boolean;
  priceInRow?: boolean;
}) {
  const symbol = getCurrencySymbol();
  // Without sizes the fields keep their short ids (#stock, #product-price…).
  const fieldId = (name: string) => (idPrefix === 'product' ? (name === 'stock' || name === 'cost' ? name : `product-${name}`) : `${idPrefix}-${name}`);
  const packPieces = Number(value.packSize);
  const bulk = value.packMode === 'bulk';
  const packDiscounted = Number(effectiveDiscount(value.packPrice, value.packDiscount, value.packDiscountMode, value.packDiscountPercent));
  const packEach = packDiscounted > 0 ? packDiscounted : Number(value.packPrice);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Stock (pieces)" htmlFor={fieldId('stock')} hint={trackStock ? undefined : 'Optional: not tracked, so orders are never limited.'}>
          <Input
            id={fieldId('stock')}
            inputMode="numeric"
            value={value.stock}
            onChange={(event) => onChange({ stock: event.target.value })}
            placeholder={trackStock ? '0' : 'Optional'}
          />
        </Field>
        <Field label={`Cost per piece (${symbol})`} htmlFor={fieldId('cost')} hint="What you pay (e.g. 4.66), for the revenue report">
          <PriceInput id={fieldId('cost')} value={value.cost} onChange={(cost) => onChange({ cost })} placeholder="0" />
        </Field>
      </div>
      <SellingPanel label="Sell single pieces" checked={value.sellSingle} onCheckedChange={(sellSingle) => onChange({ sellSingle })}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!priceInRow && (
            <Field label={`Price (${symbol})`} htmlFor={fieldId('price')}>
              <PriceInput id={fieldId('price')} value={value.price} onChange={(price) => onChange({ price })} placeholder="Per piece" />
            </Field>
          )}
          <DiscountField
            id={fieldId('discount')}
            label="Discount"
            hint={
              priceInRow
                ? `Optional. ${value.price.trim() ? `Price ${formatCurrency(Number(value.price.replace(/,/g, '')))}, set` : 'The price is set'} in step 2.`
                : 'Optional'
            }
            price={value.price}
            mode={value.discountMode}
            discount={value.discount}
            percent={value.discountPercent}
            onChange={({ mode, discount, percent }) =>
              onChange({
                ...(mode && { discountMode: mode }),
                ...(discount !== undefined && { discount }),
                ...(percent !== undefined && { discountPercent: percent }),
              })
            }
          />
        </div>
      </SellingPanel>
      <SellingPanel label="Pack/Bulk" checked={value.sellPack} onCheckedChange={(sellPack) => onChange({ sellPack })}>
        {/* Pack: a fixed box of pieces at one price. Bulk: pieces at a bulk price, from a minimum, any quantity above it. */}
        <div role="radiogroup" aria-label="Pack or bulk" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(
            [
              { mode: 'pack', title: 'Pack', text: 'A fixed box, e.g. a box of 12 at one price' },
              { mode: 'bulk', title: 'Bulk', text: 'A price per piece from a minimum, e.g. 12 or more' },
            ] as const
          ).map((option) => (
            <label
              key={option.mode}
              className={cn(
                'flex min-h-11 cursor-pointer items-start gap-3 rounded-[8px] border-[1.5px] px-3 py-2.5',
                value.packMode === option.mode ? 'border-brand bg-tint-brand' : 'border-line-strong bg-surface',
              )}
            >
              <input
                type="radio"
                name={fieldId('pack-mode')}
                value={option.mode}
                checked={value.packMode === option.mode}
                onChange={() => onChange({ packMode: option.mode })}
                className="mt-1 size-4 shrink-0 accent-brand"
              />
              <span className="flex flex-col">
                <span className="text-[15px] font-bold">{option.title}</span>
                <span className="text-[14px] text-ink-muted">{option.text}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={bulk ? 'Minimum quantity (pieces)' : 'Pieces per pack'} htmlFor={fieldId('pack-size')}>
            <Input
              id={fieldId('pack-size')}
              inputMode="numeric"
              value={value.packSize}
              onChange={(event) => onChange({ packSize: event.target.value })}
              placeholder={bulk ? 'e.g. 12' : 'e.g. 10'}
            />
          </Field>
          <Field label={bulk ? `Bulk price per piece (${symbol})` : `Pack price (${symbol})`} htmlFor={fieldId('pack-price')}>
            <PriceInput
              id={fieldId('pack-price')}
              value={value.packPrice}
              onChange={(packPrice) => onChange({ packPrice })}
              placeholder={bulk ? 'Per piece' : 'Whole pack'}
            />
          </Field>
          <DiscountField
            id={fieldId('pack-discount')}
            label={bulk ? 'Bulk discount' : 'Pack discount'}
            hint="Optional"
            price={value.packPrice}
            mode={value.packDiscountMode}
            discount={value.packDiscount}
            percent={value.packDiscountPercent}
            onChange={({ mode, discount, percent }) =>
              onChange({
                ...(mode && { packDiscountMode: mode }),
                ...(discount !== undefined && { packDiscount: discount }),
                ...(percent !== undefined && { packDiscountPercent: percent }),
              })
            }
          />
        </div>
        {!bulk && packPieces >= 2 && packEach > 0 && <p className={hint}>{formatCurrency(packEach / packPieces)} per piece in a pack.</p>}
        {bulk && packPieces >= 2 && packEach > 0 && (
          <p className={hint}>
            Customers order {packPieces} pieces or more, at {formatCurrency(packEach)} each ({formatCurrency(packEach * packPieces)} for {packPieces}).
          </p>
        )}
      </SellingPanel>
    </div>
  );
}

/** A size in ② Variants: its name and price, whether it is on sale and the default, its place. */
function SizeRow({
  size,
  index,
  count,
  invalid,
  onChange,
  onMove,
  onRemove,
  onDefault,
}: {
  size: SizeDraft;
  index: number;
  count: number;
  invalid: boolean;
  onChange: (patch: Partial<SizeDraft>) => void;
  onMove: (offset: number) => void;
  onRemove: () => void;
  onDefault: () => void;
}) {
  const id = `size-${size.key}`;
  const label = sizeLabel(size, index);
  return (
    <li className={cn('flex flex-col gap-3 rounded-[8px] border-[1.5px] bg-paper p-4', invalid ? 'border-sale' : 'border-line')} aria-label={label}>
      <div className="flex items-center justify-between gap-3">
        <h4 className="min-w-0 truncate font-display text-[16px] font-semibold">
          {size.name.trim() || `Size ${index + 1}`}
          {!size.active && <span className="font-sans text-[14px] font-normal text-ink-muted"> · inactive</span>}
        </h4>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={iconButton} onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${label} up`}>
            <ArrowUp size={18} aria-hidden="true" />
          </button>
          <button type="button" className={iconButton} onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${label} down`}>
            <ArrowDown size={18} aria-hidden="true" />
          </button>
          <button type="button" className={cn(iconButton, 'text-sale')} onClick={onRemove} aria-label={`Remove ${label}`}>
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Size" htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={size.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="e.g. 50, A4, Small"
            maxLength={50}
          />
        </Field>
        {/* The single piece price; a size sold only in packs has its pack price in ③. */}
        <Field
          label={`Price (${getCurrencySymbol()})`}
          htmlFor={`${id}-price`}
          hint={size.sellSingle ? undefined : 'Sold in packs: its pack price is in step 3.'}
        >
          <Input
            id={`${id}-price`}
            inputMode="decimal"
            value={size.sellSingle ? size.price : ''}
            onChange={(event) => onChange({ price: event.target.value })}
            placeholder={size.sellSingle ? 'e.g. 50' : 'Packs only'}
            disabled={!size.sellSingle}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-8">
        <label className={checkboxLabel}>
          <input type="checkbox" checked={size.active} onChange={(event) => onChange({ active: event.target.checked })} className={checkbox} />
          Active (on sale)
        </label>
        <label className={checkboxLabel}>
          <input type="radio" name="default-size" checked={size.isDefault} onChange={onDefault} className={checkbox} />
          Default size
        </label>
      </div>
    </li>
  );
}

/** A size's stock and prices in ③: a card that opens and closes, summed up on one line. */
function SizePricingCard({
  size,
  index,
  open,
  invalid,
  trackStock,
  onToggle,
  onChange,
}: {
  size: SizeDraft;
  index: number;
  open: boolean;
  invalid: boolean;
  trackStock: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<SizeDraft>) => void;
}) {
  const bodyId = useId();
  const label = sizeLabel(size, index);
  return (
    <li className={cn('rounded-[12px] border-[1.5px] bg-paper', invalid ? 'border-sale' : 'border-line')} aria-label={`Stock and prices of ${label}`}>
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex w-full items-center justify-between gap-3 rounded-[12px] px-4 py-3.5 text-left outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-5"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-display text-[17px] font-bold">{size.name.trim() || `Size ${index + 1}`}</span>
            <span className="text-[14px] text-ink-muted">{stockAndPricesSummary(size, trackStock)}</span>
          </span>
          <ChevronDown size={20} aria-hidden="true" className={cn('shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
      </h3>
      {open && (
        <div id={bodyId} className="border-t border-line px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
          <StockAndSelling value={size} onChange={onChange} idPrefix={`size-${size.key}`} trackStock={trackStock} priceInRow />
        </div>
      )}
    </li>
  );
}

/** The colors in ② Variants, and, once there are some, whether the product page shows the color disclaimer. */
function ColorsFields({
  colors,
  onChange,
  disclaimer,
  onDisclaimerChange,
}: {
  colors: ProductFormState['colors'];
  onChange: (colors: ProductFormState['colors']) => void;
  disclaimer: boolean;
  onDisclaimerChange: (disclaimer: boolean) => void;
}) {
  const update = (index: number, patch: Partial<ProductFormState['colors'][number]>) =>
    onChange(colors.map((color, i) => (i === index ? { ...color, ...patch } : color)));
  const label = (index: number) => colors[index].name.trim() || `color ${index + 1}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className={subsectionTitle}>Colors</h3>
        <p className={hint}>Customers choose one, with any size and single piece or pack. Leave it empty for a product that comes in one color.</p>
      </div>
      {colors.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {colors.map((color, index) => (
            <li key={index} className="flex items-center gap-2">
              <input
                type="color"
                value={color.hex}
                onChange={(event) => update(index, { hex: event.target.value.toUpperCase() })}
                aria-label={`Shade of ${label(index)}`}
                className="h-11 w-12 shrink-0 cursor-pointer rounded-[8px] border-[1.5px] border-line-strong bg-surface p-1"
              />
              <Input
                value={color.name}
                onChange={(event) => update(index, { name: event.target.value })}
                placeholder="Color name, e.g. Blue"
                aria-label={`Name of color ${index + 1}`}
                maxLength={30}
              />
              <button
                type="button"
                className={cn(iconButton, 'shrink-0 text-sale')}
                aria-label={`Remove ${label(index)}`}
                onClick={() => onChange(colors.filter((_, i) => i !== index))}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <button
          type="button"
          className={inkButton({ tone: 'outline', size: 'card' })}
          disabled={colors.length >= MAX_COLORS}
          onClick={() => onChange([...colors, { name: '', hex: '#1D2B4F' }])}
        >
          <Plus size={18} aria-hidden="true" />
          Add color
        </button>
      </div>
      {colors.length > 0 && (
        <div className="flex flex-col gap-1">
          <label className={cn(checkboxLabel, 'self-start')}>
            <input type="checkbox" checked={disclaimer} onChange={(event) => onDisclaimerChange(event.target.checked)} className={checkbox} />
            Show color variation disclaimer
          </label>
          <p className={hint}>
            Notes on the product page that the colors may vary slightly from the photos. Turn it on where shades vary, such as charts and art supplies; leave it
            off for products like ballpoint pens.
          </p>
        </div>
      )}
    </div>
  );
}

interface ProductFormProps {
  initial: ProductFormState;
  categories: { id: number; name: string }[];
  /** The product being edited; null for a new one. */
  productId: number | null;
  /** The image it has now, if any. */
  image?: string | null;
  /** Shown above the form (e.g. a failure to load the categories). */
  notice?: ReactNode;
}

/**
 * The admin product form, for new products and edits, in three steps: ① basic information and the
 * image, ② variants (colors and the sizes), ③ stock and pricing (for the product, or a card per
 * size: stock, single piece and pack prices and discounts). Saved together in one request.
 */
export function ProductForm({ initial, categories, productId, image, notice }: ProductFormProps) {
  const router = useRouter();
  const admin = useAdminIdentity();
  const [form, setForm] = useState<ProductFormState>(initial);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [preview, setPreview] = useState(image ?? '');
  // The stored picture is to be removed on save (an edit only).
  const [removeImage, setRemoveImage] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [invalidSizes, setInvalidSizes] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  // Size pricing cards the admin closed; a card with a problem opens again.
  const [closedSizes, setClosedSizes] = useState<Set<string>>(new Set());
  const savedSizes = initial.sizes.filter((size) => size.id !== null).length;

  const update = (patch: Partial<ProductFormState>) => setForm((current) => ({ ...current, ...patch }));
  // Every brand, switched-off ones too (named as such), so saving never drops a product's brand.
  const brands = useBrands(0, { admin: true }).map((brand) => (brand.active === false ? { ...brand, name: `${brand.name} (inactive)` } : brand));
  const updateSelling = (patch: Partial<SellingDraft>) => setForm((current) => ({ ...current, selling: { ...current.selling, ...patch } }));
  const updateSize = (key: string, patch: Partial<SizeDraft>) =>
    setForm((current) => ({ ...current, sizes: current.sizes.map((size) => (size.key === key ? { ...size, ...patch } : size)) }));

  const setHasSizes = (hasSizes: boolean) =>
    setForm((current) => {
      // The first size starts from the product's own stock and prices.
      if (hasSizes && current.sizes.length === 0) {
        return { ...current, hasSizes, sizes: [{ ...newSize(true), ...current.selling, stock: current.stock, cost: current.cost }] };
      }
      return { ...current, hasSizes };
    });

  const addSize = () =>
    setForm((current) => {
      const last = current.sizes[current.sizes.length - 1];
      // A new size sells the way the last one does, with its own name, stock and prices.
      const next: SizeDraft = {
        ...newSize(current.sizes.length === 0),
        sellSingle: last?.sellSingle ?? true,
        sellPack: last?.sellPack ?? false,
        packSize: last?.packSize ?? '',
      };
      return { ...current, sizes: [...current.sizes, next] };
    });

  const moveSize = (index: number, offset: number) =>
    setForm((current) => {
      const sizes = [...current.sizes];
      const [moved] = sizes.splice(index, 1);
      sizes.splice(index + offset, 0, moved);
      return { ...current, sizes };
    });

  const removeSize = (key: string) =>
    setForm((current) => {
      const sizes = current.sizes.filter((size) => size.key !== key);
      if (sizes.length > 0 && !sizes.some((size) => size.isDefault)) sizes[0] = { ...sizes[0], isDefault: true };
      return { ...current, sizes };
    });

  const handleImage = (file: File | null) => {
    setImageFile(file);
    setRemoveImage(false);
    if (!file) {
      if (imageInput.current) imageInput.current.value = '';
      setPreview(image ?? '');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setPreview(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const found = productFormProblems(form);
    setInvalidSizes(found.sizeKeys);
    setClosedSizes((closed) => new Set([...closed].filter((key) => !found.sizeKeys.has(key))));
    setProblems([]);
    if (found.messages.length > 0) {
      // A new list mounts a new notice, which scrolls itself into view.
      setTimeout(() => setProblems(found.messages), 0);
      return;
    }
    const action = { action: productId ? 'save this product' : 'create this product' };
    setSaving(true);
    try {
      const body = new FormData();
      for (const [name, value] of productFormFields(form)) body.append(name, value);
      if (imageFile) body.append('product[image_file]', imageFile);
      // An empty value removes the stored picture.
      else if (removeImage) body.append('product[image_file]', '');
      const response = await authFetch('admin', productId ? `/api/products/${productId}` : '/api/products', {
        method: productId ? 'PUT' : 'POST',
        body,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const listed = Array.isArray(data?.errors) ? data.errors.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
        setProblems(listed.length > 1 ? listed : [errorMessage(response.status, data, action)]);
        return;
      }
      router.push('/admin/products');
    } catch (failure) {
      setProblems([thrownErrorMessage(failure, action)]);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!productId) return;
    const action = { action: 'delete this product' };
    setSaving(true);
    setProblems([]);
    try {
      const response = await authFetch('admin', `/api/products/${productId}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setProblems([errorMessage(response.status, data, action)]);
        return;
      }
      router.push('/admin/products');
    } catch (failure) {
      setProblems([thrownErrorMessage(failure, action)]);
    } finally {
      setSaving(false);
    }
  };

  const toggleSize = (key: string) =>
    setClosedSizes((closed) => {
      const next = new Set(closed);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allClosed = form.sizes.length > 0 && form.sizes.every((size) => closedSizes.has(size.key));

  return (
    <DiscountLock.Provider value={admin !== null && !allows(admin, 'discount.update')}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {notice}

        <FormStep step={1} id="basics-title" title="Basic information" lead="The name, category, description and photo customers see.">
          <Field label="Product name" htmlFor="name">
            <Input id="name" value={form.name} onChange={(event) => update({ name: event.target.value })} placeholder="e.g. Blue ball pen" />
          </Field>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Category" htmlFor="category">
              <CategoryCombobox id="category" categories={categories} value={form.categoryId} onChange={(categoryId) => update({ categoryId })} />
            </Field>
            <Field label="Brand" htmlFor="brand" hint="Optional. Customers can browse a brand's products by category.">
              <CategoryCombobox id="brand" categories={brands} value={form.brandId} onChange={(brandId) => update({ brandId })} words={BRAND_WORDS} />
            </Field>
            <Field label="Visibility" htmlFor="status">
              <NativeSelect id="status" value={form.status} onChange={(event) => update({ status: event.target.value === 'draft' ? 'draft' : 'published' })}>
                <option value="published">Visible on the website</option>
                <option value="draft">Hidden (draft)</option>
              </NativeSelect>
            </Field>
          </div>
          <div className="flex flex-col gap-1">
            <label className={cn(checkboxLabel, 'self-start')}>
              <input type="checkbox" checked={form.featured} onChange={(event) => update({ featured: event.target.checked })} className={checkbox} />
              Featured on the home page
            </label>
            <p className={hint}>Featured products appear in the home page&apos;s &ldquo;Featured products&rdquo; row and its deal card.</p>
          </div>
          <div className="flex flex-col gap-1">
            <label className={cn(checkboxLabel, 'self-start')}>
              <input
                type="checkbox"
                checked={form.rateChangesFrequently}
                onChange={(event) => update({ rateChangesFrequently: event.target.checked })}
                className={checkbox}
              />
              Rate changes frequently
            </label>
            <p className={hint}>
              Listed in the Frequently Changing Rates List on the Import / Export page, to update its prices quickly. Prices never change by themselves.
            </p>
          </div>
          <Field label="Description" htmlFor="description">
            <Textarea
              id="description"
              value={form.description}
              onChange={(event) => update({ description: event.target.value })}
              rows={4}
              className="resize-none"
            />
          </Field>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-line bg-tint-stone">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Product preview" onError={() => setPreview('')} className="size-full object-cover" />
              ) : (
                <ImageIcon size={32} aria-hidden="true" className="text-ink-muted" />
              )}
            </div>
            <div className="flex min-w-0 grow flex-col gap-2.5">
              <Field label="Product image" htmlFor="image" hint="Optional. JPG, PNG or WebP, up to 4 MB." className="min-w-0">
                <Input
                  ref={imageInput}
                  id="image"
                  type="file"
                  accept="image/*"
                  onChange={(event) => handleImage(event.target.files?.[0] ?? null)}
                  className="pl-1.5"
                />
              </Field>
              {imageFile ? (
                <button type="button" onClick={() => handleImage(null)} className={cn(inkLink, 'self-start text-[15px]')}>
                  {image ? 'Keep the current picture' : 'Clear the chosen picture'}
                </button>
              ) : removeImage ? (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-ink-soft" role="status">
                  The picture is removed when you save.
                  <button
                    type="button"
                    onClick={() => {
                      setRemoveImage(false);
                      setPreview(image ?? '');
                    }}
                    className={inkLink}
                  >
                    Undo
                  </button>
                </p>
              ) : (
                image && (
                  <button
                    type="button"
                    onClick={() => {
                      setRemoveImage(true);
                      setPreview('');
                    }}
                    className={inkButton({ tone: 'control', size: 'card', className: 'self-start text-sale' })}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                    Remove picture
                  </button>
                )
              )}
            </div>
          </div>
        </FormStep>

        <FormStep step={2} id="variants-title" title="Variants" lead="The colors and sizes customers choose from.">
          <ColorsFields
            colors={form.colors}
            onChange={(colors) => update({ colors })}
            disclaimer={form.colorDisclaimer}
            onDisclaimerChange={(colorDisclaimer) => update({ colorDisclaimer })}
          />

          <div className="flex flex-col gap-3 border-t border-line pt-6">
            <div className="flex flex-col gap-1">
              <h3 className={subsectionTitle}>Sizes</h3>
              <p className={hint}>Each size and its price. Stock, cost, discounts and packs are in step 3.</p>
            </div>
            <label className={cn(checkboxLabel, 'self-start')}>
              <Switch checked={form.hasSizes} onCheckedChange={setHasSizes} aria-label="Comes in sizes" className="h-6 w-11 [&>span]:size-5" />
              Comes in sizes
            </label>
            {!form.hasSizes && savedSizes > 0 && (
              <Notice tone="info">
                Saving without sizes removes this product&apos;s {savedSizes} {savedSizes === 1 ? 'size' : 'sizes'}.
              </Notice>
            )}
            {form.hasSizes && (
              <>
                <ul className="flex flex-col gap-3">
                  {form.sizes.map((size, index) => (
                    <SizeRow
                      key={size.key}
                      size={size}
                      index={index}
                      count={form.sizes.length}
                      invalid={invalidSizes.has(size.key)}
                      onChange={(patch) => updateSize(size.key, patch)}
                      onMove={(offset) => moveSize(index, offset)}
                      onRemove={() => removeSize(size.key)}
                      onDefault={() =>
                        setForm((current) => ({ ...current, sizes: current.sizes.map((entry) => ({ ...entry, isDefault: entry.key === size.key })) }))
                      }
                    />
                  ))}
                </ul>
                <div>
                  <button type="button" onClick={addSize} className={inkButton({ tone: 'outline', size: 'card' })}>
                    <Plus size={18} aria-hidden="true" />
                    Add size
                  </button>
                </div>
              </>
            )}
          </div>
        </FormStep>

        <FormStep
          step={3}
          id="pricing-title"
          title="Stock & pricing"
          lead={
            form.hasSizes
              ? 'For each size: stock, cost, discounts and packs (its price is in step 2). Stock counts pieces: a pack of 10 uses 10 of them. Leave a discounted price empty for no discount.'
              : 'Stock counts pieces: a pack of 10 uses 10 of them. Leave a discounted price empty for no discount.'
          }
          aside={
            <label className={checkboxLabel}>
              <input type="checkbox" checked={form.trackStock} onChange={(event) => update({ trackStock: event.target.checked })} className={checkbox} />
              Track stock (stop selling at 0)
            </label>
          }
        >
          {!form.hasSizes ? (
            <StockAndSelling
              value={{ ...form.selling, stock: form.stock, cost: form.cost }}
              onChange={({ stock, cost, ...selling }) => {
                if (stock !== undefined) update({ stock });
                if (cost !== undefined) update({ cost });
                if (Object.keys(selling).length > 0) updateSelling(selling);
              }}
              idPrefix="product"
              trackStock={form.trackStock}
            />
          ) : form.sizes.length === 0 ? (
            <p className={hint}>Add a size in step 2 to set its stock and prices.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {form.sizes.length > 1 && (
                <button
                  type="button"
                  onClick={() => setClosedSizes(allClosed ? new Set() : new Set(form.sizes.map((size) => size.key)))}
                  className={cn(inkLink, 'self-end text-[15px]')}
                >
                  {allClosed ? 'Open all sizes' : 'Close all sizes'}
                </button>
              )}
              <ul className="flex flex-col gap-3">
                {form.sizes.map((size, index) => (
                  <SizePricingCard
                    key={size.key}
                    size={size}
                    index={index}
                    open={!closedSizes.has(size.key)}
                    invalid={invalidSizes.has(size.key)}
                    trackStock={form.trackStock}
                    onToggle={() => toggleSize(size.key)}
                    onChange={(patch) => updateSize(size.key, patch)}
                  />
                ))}
              </ul>
            </div>
          )}
        </FormStep>

        {problems.length > 0 && (
          <Notice tone="error" title={problems.length > 1 ? 'Please correct these and save again:' : undefined}>
            {problems.length === 1 ? (
              problems[0]
            ) : (
              <ul className="list-disc pl-5">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </Notice>
        )}

        {/* Save stays in reach while the form scrolls. */}
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-line bg-paper py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <button type="submit" disabled={saving} className={inkButton({ tone: 'solid', size: 'lg', className: 'grow sm:grow-0' })}>
            {saving ? 'Saving...' : productId ? 'Save changes' : 'Create product'}
          </button>
          <Link href="/admin/products" className={inkButton({ tone: 'control', size: 'lg' })}>
            Cancel
          </Link>
          {productId && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button type="button" disabled={saving} className={inkButton({ tone: 'control', size: 'lg', className: 'text-sale sm:ml-auto' })}>
                  <Trash2 size={18} aria-hidden="true" />
                  Delete product
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>Delete product</AlertDialogTitle>
                <AlertDialogDescription>
                  Delete {initial.name}? It leaves the shop and the product list; past orders keep their items. The super admin can restore it from Deleted
                  items.
                </AlertDialogDescription>
                <div className="flex justify-end gap-3">
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDelete} className="bg-sale hover:bg-sale-hover">
                    Delete
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </form>
    </DiscountLock.Provider>
  );
}
