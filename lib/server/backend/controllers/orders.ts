import 'server-only';
import { randomBytes } from 'node:crypto';
import { after } from 'next/server';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, can, requireAdmin, requireUserOrAdmin } from '../auth';
import { discountRefused } from '../discount-guard';
import { createCustomer, customerErrors, findUserBy, type CustomerAttributes } from '../customers';
import { check, db, fetchRange, isInvalidLookup } from '../data';
import { HttpException, permit, present, RecordInvalid, RecordNotFound, renderJson, stringParam, type Params, type ParamValue } from '../http';
import { castDecimal, castInteger, castString, Errors, MESSAGES } from '../model';
import type { ActionContext } from '../router';
import {
  adminOrderDetailJson,
  ORDER_DETAIL_SELECT,
  whatsappJson,
  ORDER_SELECT,
  orderJson,
  adminCourierJson,
  type OrderDetailRow,
  type Decimal,
  type OrderedProductRow,
  type OrderRow,
} from '../serializers';
import { bill, billFor, unitPriceAfterDiscounts, type Bill, type BillLine } from '@/lib/bill';
import { extraDiscountAmount, extraDiscountProblem, parseExtraDiscount, type ExtraDiscount } from '@/lib/extra-discount';
import { NORMAL_DELIVERY_SLOT, parseDeliveryOption, parseDeliveryType, PICKUP_SLOT, type DeliveryType } from '@/lib/delivery-type';
import { cityMessage, validateCustomerContact, validateGuestContact } from '@/lib/guest-checkout';
import { listedCity, type DeliveryCity } from '@/lib/delivery-cities';
import { minimumOrderMessage, minimumOrderShortfall } from '@/lib/minimum-order';
import { toMoney, toPaisa } from '@/lib/money';
import { parseOrderInstructions } from '@/lib/order-instructions';
import { DELIVERED_FINAL_MESSAGE, isDeliveredStatus } from '@/lib/order-status';
import { guestActor, userActor } from '@/lib/idempotency';
import { claimedIdempotencyKey, sealGuestToken } from '@/lib/server/idempotency';
import {
  cartWeight,
  changedChargeMessage,
  DELIVERY_LIMITS,
  DELIVERY_MESSAGES,
  deliveryColumns,
  quoteDelivery,
  quoteMessage,
  type DeliveryQuote,
  type DeliverySettings,
  type DeliverySnapshot,
  type WeighedLine,
} from '../delivery';
import { createGuestToken, GUEST_TOKEN_PATTERN, guestTokenMatches } from '../guest-token';
import { quoteItems, type QuoteItemInput, type QuotedLine } from '../pricing';
import { closedToday, loadSchedule, storeNow, unavailableSlot, type OrderRefusal } from '../schedule';
import { deliverySettings } from '../settings';
import { deliveryCities } from '../courier-cities';
import { autoBookOrder } from '../courier-store';
import { queueOrderPush, type PushEvent } from '@/lib/server/push';
import { sendOrderConfirmation, whatsappEnabled } from '@/lib/server/whatsapp';
import { positiveInt } from './products';
import { parseDate } from './revenues';
import { paymentAttempts, releaseOverdue } from './payments';
import { COD, isOnlineMethod } from '@/lib/payments';
import { methodOffered, onlinePaymentsEnabled, paymentTimeoutMinutes } from '@/lib/server/payments';

// Api::OrdersController and the Order, OrderItem and ShippingAddress models.

/** Ruby truthiness of a param: anything but nil and false. */
const truthy = (value: ParamValue | undefined) => value !== undefined && value !== null && value !== false;

/** `value[:key]` on something Ruby indexes like a Hash; anything else raised (a 500). */
function hashParam(value: ParamValue | undefined, name: string): Params {
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof File)) return value;
  throw new HttpException(500, `${name} is not a hash`);
}

async function findOrder(rawId: unknown, userId?: number): Promise<OrderRow> {
  let query = db().from('orders').select(ORDER_SELECT).eq('id', rubyToI(rawId));
  if (userId !== undefined) query = query.eq('user_id', userId);
  const { data, error } = await query.limit(1);
  if (error && !isInvalidLookup(error)) throw new Error(`${error.code} ${error.message}`);
  if (!data || data.length === 0) throw new RecordNotFound(`order ${String(rawId)}`);
  return data[0] as unknown as OrderRow;
}

// GET /orders: admins (role admin) see every order, customers their own; filters are admin-only.
export async function index(ctx: ActionContext): Promise<Response> {
  const denied = await requireUserOrAdmin(ctx.auth);
  if (denied) return denied;
  const { params } = ctx;
  const admin = await ctx.auth.currentAdmin();
  const filters: Array<(query: any) => any> = [];
  let ordered = true;

  if (admin) {
    authorize(admin, 'order.index');
    if (truthy(params.userId)) {
      // `orders = Order.where(user_id: ...)` replaces the scope, dropping its ordering too.
      const userId = rubyToI(stringParam(params.userId));
      filters.push((query) => query.eq('user_id', userId));
      ordered = false;
    }
    if (present(params.status) && params.status !== 'all') {
      const status = stringParam(params.status);
      filters.push((query) => query.eq('status', status));
    }
    // By payment (added after the port): cash on delivery, online (any), or one online payment status.
    const paymentStatus = stringParam(params.paymentStatus);
    if (paymentStatus === 'cod') filters.push((query) => query.is('payment_status', null));
    else if (paymentStatus === 'online') filters.push((query) => query.not('payment_status', 'is', null));
    else if (paymentStatus && ['pending_payment', 'paid', 'failed', 'cancelled', 'expired'].includes(paymentStatus)) {
      filters.push((query) => query.eq('payment_status', paymentStatus));
    }
    // Orders whose delivery charge the shop still sets (added with delivery by distance).
    if (params.deliveryCharge === 'pending') filters.push((query) => query.eq('delivery_charge_pending', true));
    // Date.parse(...).beginning_of_day / end_of_day, in UTC.
    const start = present(params.startDate) ? parseDate(params.startDate) : null;
    const end = present(params.endDate) ? parseDate(params.endDate) : null;
    if (start) filters.push((query) => query.gte('created_at', `${start}T00:00:00`));
    if (end) filters.push((query) => query.lte('created_at', `${end}T23:59:59.999999`));
  } else {
    const user = await ctx.auth.currentUser();
    filters.push((query) => query.eq('user_id', user?.id ?? 0));
  }

  const filtered = (query: any) => filters.reduce((current, apply) => apply(current), query);
  const page = positiveInt(params.page, 1);
  const perPage = positiveInt(params.perPage, 10);

  const counted = await filtered(db().from('orders').select('id', { count: 'exact', head: true }));
  if (counted.error) throw new Error(counted.error.message);
  const totalCount: number = counted.count ?? 0;

  const rows = await fetchRange<OrderRow>(
    (from, to) => {
      const query = filtered(db().from('orders').select(ORDER_SELECT));
      const sorted = ordered ? query.order('created_at', { ascending: false }).order('id', { ascending: false }) : query.order('id');
      return sorted.range(from, to);
    },
    (page - 1) * perPage,
    perPage,
  );

  return renderJson({
    // Admins also see a failed courier booking (added with order tracking; never on the golden master's
    // orders, which have none).
    orders: rows.map((row) => (admin ? { ...orderJson(row), ...adminCourierJson(row) } : orderJson(row))),
    pagination: { currentPage: page, totalPages: Math.ceil(totalCount / perPage), totalCount, perPage },
  });
}

// GET /orders/:id
export async function show(ctx: ActionContext): Promise<Response> {
  const denied = await requireUserOrAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  if (admin) {
    const order = await findOrder(ctx.params.id);
    authorize(admin, 'order.show');
    return renderJson(orderJson(order));
  }
  const user = await ctx.auth.currentUser();
  return renderJson(orderJson(await findOrder(ctx.params.id, user?.id ?? 0)));
}

// GET /orders/:id/details (added after the port): an order as it was placed, for the admin's order page.
// The role is checked before the order is looked up, so no one else can tell which ids exist.
export async function details(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'order.show');

  const { data, error } = await db().from('orders').select(ORDER_DETAIL_SELECT).eq('id', rubyToI(ctx.params.id)).limit(1);
  if (error && !isInvalidLookup(error)) throw new Error(`${error.code} ${error.message}`);
  if (!data || data.length === 0) throw new RecordNotFound(`order ${String(ctx.params.id)}`);
  const order = data[0] as unknown as OrderDetailRow;

  const productIds = [...new Set(order.order_items.map((item) => item.product_id).filter((id): id is number => id !== null))];
  const products = new Map<number, OrderedProductRow>();
  if (productIds.length > 0) {
    const rows = check(await db().from('products').select('id, slug, image, image_file_url, deleted_at').in('id', productIds)) as OrderedProductRow[];
    for (const row of rows) products.set(row.id, row);
  }
  const json = adminOrderDetailJson(order, products);
  // An online payment's attempts at PayFast (added after the port): references and outcomes only.
  if (json.payment) Object.assign(json.payment, { attempts: await paymentAttempts(order.id) });
  // Whether the site can send WhatsApp confirmations (the order page's "Resend confirmation").
  return renderJson({ ...json, whatsappEnabled: whatsappEnabled() });
}

const WHATSAPP_COLUMNS = 'whatsapp_status, whatsapp_confirmed_at, whatsapp_error, whatsapp_attempts, whatsapp_last_attempt_at, whatsapp_delivery';

// POST /orders/:id/whatsapp (added later): the admin's "Resend confirmation" on the order page. Sends
// the WhatsApp confirmation again (or for the first time) and answers once Meta has: the order's
// WhatsApp state, and what happened. Only for a pending order the customer hasn't answered yet.
export async function resendWhatsApp(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'order.update');
  const id = rubyToI(ctx.params.id);
  const found = check(await db().from('orders').select('id').eq('id', id).limit(1)) as { id: number }[];
  if (found.length === 0) throw new RecordNotFound(`order ${String(ctx.params.id)}`);
  if (!whatsappEnabled()) return renderJson({ message: "WhatsApp isn't set up on this site, so no confirmation can be sent." }, 422);
  const result = await sendOrderConfirmation(id, { resend: true });
  if (result.status === 'skipped') return renderJson({ message: result.reason }, 422);
  const rows = check(await db().from('orders').select(WHATSAPP_COLUMNS).eq('id', id).limit(1)) as Parameters<typeof whatsappJson>[0][];
  return renderJson({ result: result.status, error: result.status === 'failed' ? result.error : null, whatsapp: rows[0] ? whatsappJson(rows[0]) : null });
}

/** A manual order's customer: found by email, else by phone; otherwise a guest account is created. */
async function customerForManualOrder(shipping: Params): Promise<{ id: number }> {
  const { email, phone } = shipping;
  const found = present(email)
    ? await findUserBy('email', castString(email) ?? '')
    : present(phone)
      ? await findUserBy('phone_number', castString(phone) ?? '')
      : null;
  if (found) return found;

  // User.create!: invalid attributes raise, which Rails renders as a 422 (D-12).
  const attributes: CustomerAttributes = {
    email: truthy(email) ? castString(email) : `guest_${Math.floor(Date.now() / 1000)}@phoneorder.local`,
    name: truthy(shipping.name) ? castString(shipping.name) : 'Phone Order Customer',
    phone_number: castString(phone),
    address: castString(shipping.address),
  };
  const password = randomBytes(16).toString('hex');
  const errors = await customerErrors(attributes, password);
  if (errors.length > 0) throw new RecordInvalid(`Validation failed: ${errors.join(', ')}`);
  return createCustomer(attributes, password);
}

/** A cart line as the pages send it (current and earlier cart shapes); prices come from the catalog. */
export function itemInput(entry: ParamValue): QuoteItemInput {
  const item = hashParam(entry, 'item');
  const productId = castInteger(item.product_id ?? item.id);
  const sizeId = castInteger(item.sizeId ?? item.size_id ?? null);
  return {
    productId,
    sizeId,
    purchase: item.purchase === 'bulk' ? 'bulk' : item.purchase === 'pack' || present(item.packSize) ? 'pack' : 'single',
    quantity: castInteger(item.quantity),
    color: castString(item.color ?? null) || null,
    price: present(item.price) ? Number(castDecimal(item.price)) : null,
  };
}

interface OrderAttributes {
  status: string | null;
  payment_method: string | null;
  delivery_slot: string | null;
  subtotal: string | number | null;
  delivery_charges: string | number | null;
  total: string | number | null;
}

/** Order validations (the user always exists here). */
function orderErrors(order: OrderAttributes, raw: Partial<Record<keyof OrderAttributes, ParamValue>>, itemsValid = true): Errors {
  const beforeCast = (key: keyof OrderAttributes) => (key in raw ? raw[key] : (order[key] as ParamValue));
  const errors = new Errors();
  if (!itemsValid) errors.add('order_items', MESSAGES.invalid);
  errors.presence('status', order.status);
  errors.presence('payment_method', order.payment_method);
  errors.presence('delivery_slot', order.delivery_slot);
  errors.presence('subtotal', order.subtotal);
  errors.numericality('subtotal', beforeCast('subtotal'), { greaterThanOrEqualTo: 0, scale: 2 });
  errors.presence('delivery_charges', order.delivery_charges);
  errors.numericality('delivery_charges', beforeCast('delivery_charges'), { greaterThanOrEqualTo: 0, scale: 2 });
  errors.presence('total', order.total);
  errors.numericality('total', beforeCast('total'), { greaterThan: 0, scale: 2 });
  return errors;
}

function invalidOrder(messages: string[]): Response {
  return renderJson({ message: messages.join(' '), errors: messages }, 422);
}

/** An online order refused by the schedule; `code` tells the page to show the closure or new times. */
function refusedOrder(refusal: OrderRefusal): Response {
  return renderJson({ message: refusal.message, errors: [refusal.message], code: refusal.code }, 422);
}

/**
 * How an order reaches the customer (added for courier delivery): `deliveryType` 'delivery' or 'pickup'.
 * An older page's `deliveryOption: 'normal'` is a delivery; urgent delivery is gone. `legacy`: the request
 * names neither (an older page, or the golden master's), so its `deliverySlot` is kept and checked as before.
 */
export function deliveryKind(params: Params): { type: DeliveryType; legacy: boolean } | { problem: string } {
  const type = parseDeliveryType(params.deliveryType);
  if (type === 'invalid') return { problem: DELIVERY_MESSAGES.invalidType };
  if (type) return { type, legacy: false };
  const option = parseDeliveryOption(params.deliveryOption);
  if (option === 'invalid') return { problem: DELIVERY_MESSAGES.invalidOption };
  if (option === 'urgent') return { problem: DELIVERY_MESSAGES.urgentGone };
  return { type: 'delivery', legacy: option === null };
}

/**
 * Delivery for an order, priced like the cart quote (lib/server/backend/delivery.ts): nothing for a pickup;
 * for a delivery the courier's cheapest service for the cart's weight and the city, free from the
 * free-delivery amount. A charge sent by the page only detects a change, like item prices: a different
 * one is refused with the new amount (`checkSeen` false for staff's phone orders).
 */
function orderDelivery(
  params: Params,
  input: { type: DeliveryType; city: unknown; subtotal: number; lines: readonly WeighedLine[]; settings: DeliverySettings; cities: readonly DeliveryCity[] },
  { checkSeen = true }: { checkSeen?: boolean } = {},
): { quote: DeliveryQuote } | { problem: string } {
  const quote = quoteDelivery(input);
  const message = quoteMessage(quote);
  if (message) return { problem: message };
  if (checkSeen && present(params.deliveryCharges) && quote.charge !== null) {
    const seen = toPaisa(castDecimal(params.deliveryCharges));
    if (seen !== toPaisa(quote.charge)) return { problem: changedChargeMessage(quote.charge, quote.city) };
  }
  return { quote };
}

/**
 * An online order (a customer's or a guest's) whose items come to less than the admin's minimum
 * (lib/minimum-order.ts): the subtotal as quoted from the catalog, before delivery. Its message, or null.
 */
function belowMinimum(subtotal: number, settings: DeliverySettings): string | null {
  return minimumOrderShortfall(subtotal, settings.minimumOrderAmount) > 0 ? minimumOrderMessage(settings.minimumOrderAmount, subtotal) : null;
}

/** A delivery charge typed by staff: rupees, 0 or more, at most 2 decimals; null when not given, NaN when wrong. */
function typedCharge(value: ParamValue | undefined): number | null {
  if (value === undefined || value === null || value === '') return null;
  const raw = typeof value === 'number' ? String(value) : stringParam(value)?.trim();
  const charge = raw !== undefined && /^\d{1,6}(\.\d{1,2})?$/.test(raw) ? Number(raw) : Number.NaN;
  return Number.isFinite(charge) && charge <= DELIVERY_LIMITS.maxCharge ? charge : Number.NaN;
}

/** create_order's items, from the quoted lines. */
type LineDiscount = (ExtraDiscount & { amount: number }) | null;

const STAFF_ONLY_DISCOUNT = 'An extra discount can only be given on a manual order by staff.';

/** Whether any item carries an extra discount (whatever its value). */
function asksExtraDiscount(items: unknown): boolean {
  return (
    Array.isArray(items) &&
    items.some((entry) => entry !== null && typeof entry === 'object' && parseExtraDiscount((entry as Record<string, unknown>).extraDiscount).discount !== null)
  );
}

/** Each manual order line's extra discount, checked against its catalog price; the problems by line title. */
function extraDiscounts(items: unknown, lines: QuotedLine[]): { discounts: LineDiscount[]; problems: string[] } {
  const entries = Array.isArray(items) ? items : [];
  const problems: string[] = [];
  const discounts = lines.map((line, index): LineDiscount => {
    const entry = entries[index];
    const { discount, error } = parseExtraDiscount(entry !== null && typeof entry === 'object' ? (entry as Record<string, unknown>).extraDiscount : undefined);
    const problem = error ?? (discount ? extraDiscountProblem(discount, line.unitPrice) : null);
    if (problem) problems.push(`${line.title}: ${problem}.`);
    return discount && !problem ? { ...discount, amount: extraDiscountAmount(line.unitPrice, discount) } : null;
  });
  return { discounts, problems };
}

/** An amount as create_order takes it: rupees to the paisa, as text ("7.60"). */
const money = (value: number) => toMoney(value).toFixed(2);

/** A quoted line as the bill sees it: its catalog unit price and any extra discount (a manual order's). */
function billLine(line: QuotedLine, discount: LineDiscount): BillLine {
  return { unitPrice: line.unitPrice, quantity: line.quantity, extraDiscount: discount ? { type: discount.type, value: discount.value } : null };
}

/** The order's bill: the lines after their extra discounts, plus delivery; only the total is rounded. */
function orderBill(lines: QuotedLine[], discounts: LineDiscount[], deliveryCharges: number): Bill {
  return billFor(
    lines.map((line, index) => billLine(line, discounts[index] ?? null)),
    deliveryCharges,
  );
}

/** The order's money columns from its bill. */
function billColumns(totals: Bill): Pick<OrderAttributes, 'subtotal' | 'delivery_charges' | 'total'> {
  return { subtotal: money(totals.subtotal), delivery_charges: money(totals.deliveryCharges ?? 0), total: money(totals.total ?? 0) };
}

function orderItems(lines: QuotedLine[], discounts: LineDiscount[] = []) {
  return lines.map((line, index) => ({
    product_id: line.productId,
    product_size_id: line.sizeId,
    size_name: line.sizeName,
    name: line.title,
    // What is charged: the catalog price less any extra discount (a manual order's).
    price: money(unitPriceAfterDiscounts(billLine(line, discounts[index] ?? null))),
    ...(discounts[index] && {
      extra_discount_type: discounts[index]!.type,
      extra_discount_value: money(discounts[index]!.value),
      extra_discount_amount: money(discounts[index]!.amount),
    }),
    image: line.image,
    quantity: line.quantity,
    pack_size: line.packSize,
    color: line.color,
    // Snapshots for the admin's order details (20261002000001).
    original_price: money(line.originalPrice),
    sku: line.sku,
  }));
}

interface CreateOrderArgs {
  p_user_id: number | null;
  p_order: Record<string, unknown>;
  p_items: ReturnType<typeof orderItems>;
  p_address: Record<string, string | null> | null;
}

/**
 * create_order. When the route handler claimed the request's Idempotency-Key (the mobile app's contract,
 * M0b; lib/server/idempotency.ts), the order is recorded on that claim in the same transaction, with a
 * guest's token sealed, so a retry finds the order even if this answer gets lost.
 */
async function placeOrder(
  ctx: ActionContext,
  args: CreateOrderArgs,
  { actor, guestToken }: { actor: string | null; guestToken?: string },
): Promise<{ order_id?: number; stock_errors?: unknown[] }> {
  const key = actor ? claimedIdempotencyKey(ctx.request) : null;
  if (!actor || !key) return check(await db().rpc('create_order', args));
  const sealed = guestToken ? sealGuestToken(guestToken, actor, key) : null;
  return check(await db().rpc('create_order_for_request', { ...args, p_actor: actor, p_key: key, p_guest_token_cipher: sealed }));
}

const GUEST_MESSAGES = {
  slot: 'Please choose a delivery time slot.',
  payment: 'Cash on delivery is the only payment method for now.',
} as const;

const PAYMENT_MESSAGE = 'Please choose a payment method we offer: cash on delivery or an online payment.';

/**
 * Online payment (added after the port; docs/PAYMENTS.md): an online way to pay, while it is on, is
 * accepted for checkout orders, and such an order awaits its payment until the deadline. Returns the
 * columns create_order stores, or null when the method isn't accepted. Cash on delivery: no columns.
 */
async function onlinePaymentColumns(method: unknown): Promise<{ payment_status?: string; payment_expires_at?: string } | null> {
  if (method === COD) return {};
  if (!isOnlineMethod(method) || !methodOffered(method)) return null;
  // Orders left unpaid past their deadline give their stock back before this one takes some (PayFast
  // asked about one of them at most, so the checkout never waits long).
  await releaseOverdue(10, { checks: 1 });
  const deadline = new Date(Date.now() + paymentTimeoutMinutes() * 60_000).toISOString().replace('Z', '');
  return { payment_status: 'pending_payment', payment_expires_at: deadline };
}

/**
 * POST /orders by a guest (added after the port): `guest: true` and no session. The contact details
 * are checked (lib/guest-checkout.ts), items and delivery priced exactly like a customer's order, and
 * no account is created: the order has no user, its address holds the guest's details, and the answer
 * carries the token of the guest's order link (only its hash is stored).
 */
async function createGuestOrder(ctx: ActionContext): Promise<Response> {
  const { params } = ctx;
  const shipping = params.shippingAddress;
  const isAddress = shipping !== null && typeof shipping === 'object' && !Array.isArray(shipping) && !(shipping instanceof File);
  // Delivery (by courier: a listed city and the address) or pickup from the shop (neither).
  const kind = deliveryKind(params);
  const pickup = 'type' in kind && kind.type === 'pickup';
  // The shop's city list (Leopards' cities): a delivery goes only to one of them. Read only when a city
  // is given, so a form without one is answered before any database access.
  const typedCity = isAddress && typeof (shipping as Params).city === 'string' ? String((shipping as Params).city).trim() : '';
  const cities = !pickup && typedCity ? await deliveryCities() : null;
  const { contact, errors } = validateGuestContact(isAddress ? shipping : null, { pickup, cities });
  if ('problem' in kind) errors.push(kind.problem);
  // A delivery or a pickup has no delivery time; an older page's request still sends one.
  const legacy = 'legacy' in kind && kind.legacy;
  const slot = legacy ? (typeof params.deliverySlot === 'string' ? params.deliverySlot.trim() : '') : pickup ? PICKUP_SLOT : NORMAL_DELIVERY_SLOT;
  if (!('problem' in kind) && (!slot || slot.length > 100)) errors.push(GUEST_MESSAGES.slot);
  const payment = await onlinePaymentColumns(params.paymentMethod);
  if (!payment) errors.push(onlinePaymentsEnabled() ? PAYMENT_MESSAGE : GUEST_MESSAGES.payment);
  const { instructions, error: instructionsError } = parseOrderInstructions(params.instructions);
  if (instructionsError) errors.push(instructionsError);
  if (errors.length > 0 || !contact || 'problem' in kind) return invalidOrder(errors);
  // The delivery schedule (added after the port): no orders on a day off, whatever an older page sends,
  // and an older page's delivery time still on offer.
  const schedule = await loadSchedule();
  const moment = storeNow();
  const refusal = closedToday(schedule, moment) ?? (legacy ? unavailableSlot(slot, schedule, moment) : null);
  if (refusal) return refusedOrder(refusal);

  if (asksExtraDiscount(params.items)) return invalidOrder([STAFF_ONLY_DISCOUNT]);
  const inputs: QuoteItemInput[] = Array.isArray(params.items) ? params.items.map(itemInput) : [];
  if (inputs.length === 0) return invalidOrder(['Your cart is empty. Please add a product before placing the order.']);
  const quote = await quoteItems(inputs);
  if (!quote.ok) return invalidOrder(quote.lines.flatMap((line) => line.problems));
  const settings = await deliverySettings();
  const short = belowMinimum(quote.subtotal, settings);
  if (short) return invalidOrder([short]);
  const delivery = orderDelivery(params, { type: kind.type, city: contact.city, subtotal: quote.subtotal, lines: quote.lines, settings, cities: cities ?? [] });
  if ('problem' in delivery) return invalidOrder([delivery.problem]);
  // The bill (lib/bill.ts): exact to the paisa, only the total rounded to a whole rupee.
  const totals = orderBill(quote.lines, [], delivery.quote.charge ?? 0);
  const order: OrderAttributes = {
    status: 'pending',
    payment_method: payment && 'payment_status' in payment ? String(params.paymentMethod) : COD,
    delivery_slot: slot,
    ...billColumns(totals),
  };
  const orderErrorsFound = orderErrors(order, { subtotal: order.subtotal, delivery_charges: order.delivery_charges, total: order.total });
  if (!orderErrorsFound.empty) return renderJson({ errors: orderErrorsFound.fullMessages() }, 422);

  const { token, hash } = createGuestToken();
  const result = await placeOrder(
    ctx,
    {
      p_user_id: null,
      p_order: {
        ...order,
        rounding_adjustment: money(totals.roundingAdjustment ?? 0),
        ...deliveryColumns(delivery.quote),
        guest_token_hash: hash,
        instructions,
        ...payment,
      },
      p_items: orderItems(quote.lines),
      p_address: { name: contact.name, email: contact.email, phone: contact.phone, address: contact.address, city: contact.city, zip_code: null },
    },
    { actor: guestActor(contact.phone), guestToken: token },
  );
  if (!result.order_id) {
    const again = await quoteItems(inputs);
    const problems = again.lines.flatMap((line) => line.problems);
    return invalidOrder(problems.length > 0 ? problems : ['Some items sold out just now. Please review your cart and try again.']);
  }
  return renderJson({ orderId: String(result.order_id), guestToken: token }, 201);
}

// POST /orders/:id/guest (added after the port): a guest's own order, with the token of its link in the
// body (never in a URL). Only orders without a user, and only with the right token; anything else is
// the same 404, so nobody can tell which orders exist.
export async function guestShow(ctx: ActionContext): Promise<Response> {
  const token = ctx.params.token;
  if (typeof token !== 'string' || !GUEST_TOKEN_PATTERN.test(token)) throw new RecordNotFound('guest order');
  const { data, error } = await db().from('orders').select(`${ORDER_SELECT}, guest_token_hash`).eq('id', rubyToI(ctx.params.id)).is('user_id', null).limit(1);
  if (error && !isInvalidLookup(error)) throw new Error(`${error.code} ${error.message}`);
  const row = data?.[0] as unknown as (OrderRow & { guest_token_hash: string | null }) | undefined;
  if (!row || !guestTokenMatches(token, row.guest_token_hash)) throw new RecordNotFound('guest order');
  return renderJson(orderJson(row));
}

/** A customer's details from the order's shipping address (lib/guest-checkout.ts), cast as Rails casts params. */
function customerContact(value: ParamValue | undefined, pickup: boolean, cities: readonly DeliveryCity[]) {
  const shipping: Params = truthy(value) ? hashParam(value, 'shippingAddress') : {};
  return validateCustomerContact(
    {
      name: castString(shipping.name),
      phone: castString(shipping.phone),
      email: castString(shipping.email),
      address: castString(shipping.address),
      city: castString(shipping.city),
    },
    { pickup, cities },
  );
}

/** The optional zip code of a shipping address. */
function zipCode(shipping: Params): string | null {
  return present(shipping.zipCode) ? castString(shipping.zipCode) : null;
}

const MANUAL_MESSAGES = {
  city: "Please choose the customer's city from the list.",
  address: "Please enter the customer's delivery address.",
} as const;

// POST /orders: checkout by a customer, or a manual (phone) order by an admin with `adminCreated`.
export async function create(ctx: ActionContext): Promise<Response> {
  // Guest checkout (added after the port): only an explicit `guest: true` from a caller without a
  // session. Anyone else without one is refused as before.
  if (ctx.params.guest === true && !(await ctx.auth.currentUser()) && !(await ctx.auth.currentAdmin())) return createGuestOrder(ctx);
  const denied = await requireUserOrAdmin(ctx.auth);
  if (denied) return denied;
  const { params } = ctx;
  const admin = await ctx.auth.currentAdmin();

  const manual = Boolean(admin && truthy(params.adminCreated));
  let user: { id: number } | null = null;
  if (manual) {
    authorize(admin, 'order.create');
    // Added with sub-users: extra discounts belong to the Discounts section.
    if (asksExtraDiscount(params.items) && !can(admin, 'discount.update')) return discountRefused();
    if (!present(params.shippingAddress)) {
      return renderJson({ error: 'Shipping address is required for admin-created orders' }, 422);
    }
  } else {
    user = await ctx.auth.currentUser();
    if (!user) return renderJson({ error: 'Unauthorized' }, 401);
  }
  // Delivery by courier, or pickup from the shop (added with courier delivery); an older request is a delivery.
  const kind = deliveryKind(params);
  if ('problem' in kind) return invalidOrder([kind.problem]);
  const pickup = kind.type === 'pickup';
  // A customer's order needs a name and a Pakistani mobile (stored as 03XXXXXXXXX), and for a delivery a
  // listed city and an address; the email is optional (the mobile app's contract, M0b). Staff's phone
  // orders keep Rails' rule further down, with the city a delivery is priced by.
  // The shop's city list (Leopards' cities): a delivery goes only to one of them; none listed, none at all.
  const cities = pickup ? [] : await deliveryCities();
  const customer = manual ? null : customerContact(params.shippingAddress, pickup, cities);
  if (customer && !customer.contact) return invalidOrder(customer.errors);
  const manualShipping = manual ? hashParam(params.shippingAddress, 'shippingAddress') : null;
  const manualCity = manualShipping && !pickup ? (listedCity(castString(manualShipping.city), cities)?.name ?? null) : null;
  if (manualShipping && !pickup) {
    if (!manualCity) return invalidOrder([cities.length === 0 ? cityMessage(cities) : MANUAL_MESSAGES.city]);
    if (!kind.legacy && !present(manualShipping.address)) return invalidOrder([MANUAL_MESSAGES.address]);
  }
  // Staff may set the delivery charge themselves on a phone order (only those who may change orders).
  const override = manual ? typedCharge(params.deliveryChargeOverride) : null;
  if (override !== null) {
    authorize(admin, 'order.update');
    if (Number.isNaN(override)) return invalidOrder([DELIVERY_CHARGE_MESSAGES.amount]);
  }
  // A customer's order follows the delivery schedule (added after the port): none on a day off, and an
  // older page's delivery time still on offer. Staff entering a phone order may take one any day, at any time.
  const schedule = manual ? null : await loadSchedule();
  const moment = storeNow();
  const closed = schedule ? closedToday(schedule, moment) : null;
  if (closed) return refusedOrder(closed);
  // The delivery time: staff's choice on a phone order, an older page's as sent; a checkout delivery or
  // pickup has none. A time no longer on offer is refused before pricing; a missing one still gets Rails'
  // "can't be blank" below.
  const deliverySlot = manual || kind.legacy ? castString(params.deliverySlot) : pickup ? PICKUP_SLOT : NORMAL_DELIVERY_SLOT;
  const requestedSlot = !manual && kind.legacy ? deliverySlot?.trim() : null;
  const unavailable = schedule && requestedSlot ? unavailableSlot(requestedSlot, schedule, moment) : null;
  if (unavailable) return refusedOrder(unavailable);
  // The customer's instructions (added after the port): optional plain text, checked before pricing.
  const { instructions, error: instructionsError } = parseOrderInstructions(params.instructions);
  if (instructionsError) return invalidOrder([instructionsError]);
  // A checkout order pays cash on delivery or online (added after the port); a missing method still gets
  // Rails' "can't be blank" below. Staff's phone orders keep the method staff chose.
  const blankMethod =
    params.paymentMethod === undefined || params.paymentMethod === null || (typeof params.paymentMethod === 'string' && params.paymentMethod.trim() === '');
  const payment = manual || blankMethod ? {} : await onlinePaymentColumns(params.paymentMethod);
  if (!payment) return invalidOrder([PAYMENT_MESSAGE]);

  // Prices, totals and stock come from the catalog, never from the request (F-9).
  const inputs: QuoteItemInput[] = [];
  if (truthy(params.items)) {
    if (!Array.isArray(params.items)) throw new HttpException(500, 'items is not an array');
    for (const entry of params.items) inputs.push(itemInput(entry));
  }
  if (inputs.length === 0) return invalidOrder(['Your cart is empty. Please add a product before placing the order.']);
  // An extra discount on a line is for staff's manual orders only (added after the port).
  if (!manual && asksExtraDiscount(params.items)) return invalidOrder([STAFF_ONLY_DISCOUNT]);
  const quote = await quoteItems(inputs);
  if (!quote.ok) return invalidOrder(quote.lines.flatMap((line) => line.problems));
  const extras = manual ? extraDiscounts(params.items, quote.lines) : { discounts: [], problems: [] };
  if (extras.problems.length > 0) return invalidOrder(extras.problems);
  // The items' total once the extra discounts are off (the quote's own when there are none), to the paisa.
  const itemsTotal = extras.discounts.some(Boolean) ? orderBill(quote.lines, extras.discounts, 0).subtotal : quote.subtotal;
  const settings = await deliverySettings();
  // The minimum order is for online orders; staff entering a phone order may go below it.
  const short = manual ? null : belowMinimum(quote.subtotal, settings);
  if (short) return invalidOrder([short]);
  const city = manual ? manualCity : (customer?.contact?.city ?? null);
  // A customer's page must have shown this charge; staff's page can't know how their extra discounts
  // meet the free-delivery amount, and the order page shows them the charge the server set.
  const delivery = orderDelivery(params, { type: kind.type, city, subtotal: itemsTotal, lines: quote.lines, settings, cities }, { checkSeen: !manual });
  if ('problem' in delivery) return invalidOrder([delivery.problem]);
  // The bill (lib/bill.ts), as the cart, checkout and manual order page show it: exact to the paisa,
  // only the total rounded to a whole rupee, the difference stored as the rounding adjustment.
  const totals = orderBill(quote.lines, extras.discounts, override ?? delivery.quote.charge ?? 0);
  const order: OrderAttributes = {
    // Staff take phone orders already agreed with the customer: Approved (added after the port).
    status: manual ? 'approved' : 'pending',
    payment_method: castString(params.paymentMethod),
    delivery_slot: deliverySlot ?? null,
    ...billColumns(totals),
  };
  const raw = { subtotal: order.subtotal, delivery_charges: order.delivery_charges, total: order.total };

  // A customer's order keeps the address checked above (M0b): for a pickup the name, phone and email
  // only. A staff's phone order follows Rails for an older request (has_one :shipping_address saved after
  // the order without failing it, so an address without all of name, email, phone and address is simply
  // not stored); one naming delivery or pickup keeps the customer's details either way.
  let address: Record<string, string | null> | null = null;
  if (customer?.contact) {
    address = { ...customer.contact, zip_code: zipCode(hashParam(params.shippingAddress, 'shippingAddress')) };
  } else if (manualShipping) {
    const candidate = {
      name: castString(manualShipping.name),
      email: castString(manualShipping.email),
      phone: castString(manualShipping.phone),
      address: pickup ? null : castString(manualShipping.address),
      city: manualCity,
      zip_code: zipCode(manualShipping),
    };
    const addressErrors = new Errors();
    const required = kind.legacy ? (['name', 'email', 'phone', 'address'] as const) : (['name', 'email', 'phone'] as const);
    for (const key of required) addressErrors.presence(key, candidate[key]);
    if (addressErrors.empty) address = candidate;
  }

  const errors = orderErrors(order, raw);
  if (!errors.empty) return renderJson({ errors: errors.fullMessages() }, 422);
  if (manual) user = await customerForManualOrder(manualShipping!);

  const result = await placeOrder(
    ctx,
    {
      p_user_id: user!.id,
      p_order: {
        ...order,
        rounding_adjustment: money(totals.roundingAdjustment ?? 0),
        ...deliveryColumns(delivery.quote, override !== null ? { source: 'manual', setBy: admin?.id ?? null } : {}),
        instructions,
        ...payment,
      },
      p_items: orderItems(quote.lines, extras.discounts),
      p_address: address,
    },
    // Staff's phone orders take no Idempotency-Key.
    { actor: manual ? null : userActor(user!.id) },
  );
  // Another order took the last pieces between the check above and this one: say what is left now.
  if (!result.order_id) {
    const again = await quoteItems(inputs);
    const problems = again.lines.flatMap((line) => line.problems);
    return invalidOrder(problems.length > 0 ? problems : ['Some items sold out just now. Please review your cart and try again.']);
  }
  // Rails answered 422 here when a product was sold below cost, although the order was saved
  // (D-14); the loss is now recorded as revenue and the order confirmed (F-8).
  return renderJson({ orderId: String(result.order_id) }, 201);
}

export const DELIVERY_CHARGE_MESSAGES = {
  amount: 'Enter the delivery charge in rupees, 0 or more, with at most 2 decimals.',
  paidOnline: 'An order paid online keeps its amounts.',
  closed: 'This order is delivered or cancelled, so its delivery charge stays as it is.',
  booked: 'This order is booked with the courier. Cancel the booking first, then change its delivery.',
  noCalculated: 'This order has no calculated delivery charge to go back to. Enter the charge instead.',
  type: 'Choose delivery or pickup from the shop.',
} as const;

/** Why an order's delivery can't change now (paid online, closed, booked with the courier), or null. */
async function deliveryLocked(order: { id: number; status: string; payment_status?: string | null }): Promise<string | null> {
  if (order.payment_status) return DELIVERY_CHARGE_MESSAGES.paidOnline;
  if (['delivered', 'cancelled'].includes(order.status)) return DELIVERY_CHARGE_MESSAGES.closed;
  const booked = check(await db().from('shipments').select('id').eq('order_id', order.id).in('status', ['booking', 'booked']).limit(1)) as { id: number }[];
  return booked.length > 0 ? DELIVERY_CHARGE_MESSAGES.booked : null;
}

const refused = (message: string) => renderJson({ message, errors: [message] }, 422);

/** A timestamp as the database keeps it (UTC, without a zone). */
const utcNow = () => new Date().toISOString().replace('Z', '');

// POST /orders/:id/delivery-charge { deliveryCharges } or { useCalculated: true } (added with delivery by
// distance; courier delivery): staff set an order's delivery charge themselves (any amount, 0 too: a
// 'manual' charge, who and when recorded), or go back to the one calculated from the courier's rates. The
// bill is worked out again (lib/bill.ts: exact to the paisa, only the total rounded) and the order no
// longer waits for its charge. Not for orders paid online (their amounts are PayFast's), delivered,
// cancelled or booked with the courier (the courier collects the booked amount).
export async function setDeliveryCharge(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'order.update');
  const order = await findOrder(ctx.params.id);
  const locked = await deliveryLocked(order);
  if (locked) return refused(locked);
  const calculated = ctx.params.useCalculated === true;
  let charge: number;
  if (calculated) {
    const found = check(await db().from('orders').select('delivery_charge_calculated').eq('id', order.id).limit(1)) as {
      delivery_charge_calculated: Decimal;
    }[];
    const amount = found[0]?.delivery_charge_calculated;
    if (amount === null || amount === undefined) return refused(DELIVERY_CHARGE_MESSAGES.noCalculated);
    charge = toMoney(amount);
  } else {
    const typed = typedCharge(ctx.params.deliveryCharges);
    if (typed === null || Number.isNaN(typed)) return refused(DELIVERY_CHARGE_MESSAGES.amount);
    charge = typed;
  }
  const totals = bill(order.subtotal ?? 0, charge);
  const saved = await db()
    .from('orders')
    .update({
      delivery_charges: money(totals.deliveryCharges ?? 0),
      rounding_adjustment: money(totals.roundingAdjustment ?? 0),
      total: money(totals.total ?? 0),
      delivery_charge_pending: false,
      delivery_charge_source: calculated ? 'calculated' : 'manual',
      delivery_charge_set_at: utcNow(),
      delivery_charge_set_by: admin?.id ?? null,
      updated_at: utcNow(),
    })
    .eq('id', order.id);
  // Delivered meanwhile: the database refuses the change (orders_delivered_final), as the check above does.
  if (isDeliveredFinalError(saved.error)) return refused(DELIVERY_CHARGE_MESSAGES.closed);
  check(saved);
  return renderJson({
    deliveryCharges: totals.deliveryCharges,
    roundingAdjustment: totals.roundingAdjustment,
    total: totals.total,
    deliveryChargePending: false,
    deliveryChargeSource: calculated ? 'calculated' : 'manual',
  });
}

interface DeliveryOrderRow {
  id: number;
  user_id: number | null;
  status: string;
  payment_status: string | null;
  subtotal: Decimal;
  delivery_slot: string | null;
  delivery_weight_grams: number | null;
  delivery_quote: DeliverySnapshot | null;
  users: { name: string | null; email: string | null; phone_number: string | null } | null;
  shipping_addresses: Array<{ id: number; name: string; email: string | null; phone: string; address: string | null; city: string | null }>;
  order_items: Array<{ product_id: number | null; product_size_id: number | null; quantity: number; pack_size: number | null; name: string }>;
}

/**
 * The parcel's weight of an order placed before weights were kept: its items at today's catalog weights
 * (a piece's, a pack's own or its pieces'), the default weight for an item without one.
 */
async function orderItemLines(items: DeliveryOrderRow['order_items']): Promise<WeighedLine[]> {
  const productIds = [...new Set(items.map((item) => item.product_id).filter((id): id is number => id !== null))];
  const sizeIds = [...new Set(items.map((item) => item.product_size_id).filter((id): id is number => id !== null))];
  type Weights = { id: number; weight_grams: number | null; pack_weight_grams: number | null; pack_mode: string | null };
  const products = new Map<number, Weights>();
  const sizes = new Map<number, Weights>();
  if (productIds.length > 0) {
    for (const row of check(await db().from('products').select('id, weight_grams, pack_weight_grams, pack_mode').in('id', productIds)) as Weights[])
      products.set(row.id, row);
  }
  if (sizeIds.length > 0) {
    for (const row of check(await db().from('product_sizes').select('id, weight_grams, pack_weight_grams, pack_mode').in('id', sizeIds)) as Weights[])
      sizes.set(row.id, row);
  }
  return items.map((item) => {
    const variant =
      (item.product_size_id !== null ? sizes.get(item.product_size_id) : undefined) ?? (item.product_id !== null ? products.get(item.product_id) : undefined);
    const piece = variant?.weight_grams ?? null;
    const weightGrams = item.pack_size ? (variant?.pack_weight_grams ?? (piece !== null ? piece * item.pack_size : null)) : piece;
    return { weightGrams, quantity: item.quantity, packSize: item.pack_size };
  });
}

// PUT /orders/:id/delivery { deliveryType, city?, address? } (added with courier delivery): staff change an
// order to a pickup from the shop or to a delivery (to the city and address given, or those it has). The
// charge is calculated again from today's rates for the order's weight and city (free from the
// free-delivery amount; nothing for a pickup), the bill worked out again, and any charge staff had set is
// replaced. Same limits as setting the charge.
export async function updateDelivery(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'order.update');
  const found = check(
    await db()
      .from('orders')
      .select(
        'id, user_id, status, payment_status, subtotal, delivery_slot, delivery_weight_grams, delivery_quote, users(name, email, phone_number), ' +
          'shipping_addresses(id, name, email, phone, address, city), order_items(product_id, product_size_id, quantity, pack_size, name)',
      )
      .eq('id', rubyToI(ctx.params.id))
      .limit(1),
  ) as unknown as DeliveryOrderRow[];
  const order = found[0];
  if (!order) throw new RecordNotFound(`order ${String(ctx.params.id)}`);
  const locked = await deliveryLocked(order);
  if (locked) return refused(locked);
  const type = parseDeliveryType(ctx.params.deliveryType);
  if (type === null || type === 'invalid') return refused(DELIVERY_CHARGE_MESSAGES.type);

  const shipping = [...order.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  // A delivery goes only to a city of the shop's list (Leopards' cities).
  const cities = type === 'delivery' ? await deliveryCities() : [];
  const city = type === 'delivery' ? (listedCity(stringParam(ctx.params.city) ?? shipping?.city ?? '', cities)?.name ?? null) : null;
  const address = type === 'delivery' ? stringParam(ctx.params.address)?.trim() || shipping?.address?.trim() || null : null;
  const problems: string[] = [];
  if (type === 'delivery' && !city) problems.push(cities.length === 0 ? cityMessage(cities) : MANUAL_MESSAGES.city);
  if (type === 'delivery' && !address) problems.push(MANUAL_MESSAGES.address);
  if (address && address.length > 500) problems.push('The address can be at most 500 characters.');
  if (problems.length > 0) return renderJson({ message: problems.join(' '), errors: problems }, 422);

  // The weight the order was placed with, else its items at today's weights.
  const lines: WeighedLine[] = order.delivery_weight_grams
    ? [{ weightGrams: order.delivery_weight_grams, quantity: 1, packSize: null }]
    : await orderItemLines(order.order_items);
  const settings = await deliverySettings();
  const subtotal = toMoney(order.subtotal ?? 0);
  const quote = quoteDelivery({ type, city, subtotal, lines, settings, cities });
  if (quote.snapshot && order.delivery_weight_grams) {
    quote.snapshot.defaultedLines = order.delivery_quote?.defaultedLines ?? cartWeight(lines, settings.defaultWeightGrams).defaultedLines;
  }
  const charge = quote.charge ?? 0;
  const totals = bill(subtotal, charge);
  // The fixed delivery times of a checkout order follow the type; staff's own time on a phone order stays.
  const fixedSlot = order.delivery_slot === NORMAL_DELIVERY_SLOT || order.delivery_slot === PICKUP_SLOT;
  const saved = await db()
    .from('orders')
    .update({
      delivery_type: type,
      delivery_service: quote.courier?.chosen.code ?? null,
      delivery_quote: quote.snapshot,
      delivery_weight_grams: Math.max(1, quote.weightGrams),
      delivery_charge_calculated: money(charge),
      delivery_charge_source: 'calculated',
      delivery_charges: money(totals.deliveryCharges ?? 0),
      rounding_adjustment: money(totals.roundingAdjustment ?? 0),
      total: money(totals.total ?? 0),
      delivery_charge_pending: false,
      delivery_charge_set_at: utcNow(),
      delivery_charge_set_by: admin?.id ?? null,
      ...(fixedSlot && { delivery_slot: type === 'pickup' ? PICKUP_SLOT : NORMAL_DELIVERY_SLOT }),
      updated_at: utcNow(),
    })
    .eq('id', order.id);
  if (isDeliveredFinalError(saved.error)) return refused(DELIVERY_CHARGE_MESSAGES.closed);
  check(saved);

  // A delivery's address and city: on the order's shipping address, or a new one with the customer's details.
  if (type === 'delivery') {
    if (shipping) {
      check(await db().from('shipping_addresses').update({ address, city, updated_at: utcNow() }).eq('id', shipping.id));
    } else {
      check(
        await db()
          .from('shipping_addresses')
          .insert({
            order_id: order.id,
            name: order.users?.name ?? 'Customer',
            email: order.users?.email ?? null,
            phone: order.users?.phone_number ?? '',
            address,
            city,
            created_at: utcNow(),
            updated_at: utcNow(),
          }),
      );
    }
  }
  return renderJson({
    deliveryType: type,
    deliveryCharges: totals.deliveryCharges,
    roundingAdjustment: totals.roundingAdjustment,
    total: totals.total,
    deliveryChargeCalculated: charge,
    deliveryChargeSource: 'calculated',
  });
}

const ORDER_PARAMS = ['status', 'payment_method', 'delivery_slot', 'subtotal', 'delivery_charges', 'total'] as const;

/** The database's refusal to change a delivered order (the trigger orders_delivered_final, 20261123000001). */
function isDeliveredFinalError(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '55000' && error.message === DELIVERED_FINAL_MESSAGE;
}

const deliveredFinal = () => renderJson({ errors: [DELIVERED_FINAL_MESSAGE] }, 422);

/** The mobile app's push for an order moved by staff (docs/PUSH.md): Approved, On the way, Delivered. */
const STATUS_PUSH: Record<string, PushEvent> = { approved: 'confirmed', 'on-the-way': 'on_the_way', on_the_way: 'on_the_way', delivered: 'delivered' };

// PATCH/PUT /orders/:id: top-level permitted fields only (the admin UI sends { status }).
export async function update(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const order = await findOrder(ctx.params.id);
  authorize(await ctx.auth.currentAdmin(), 'order.update');
  const permitted = permit(ctx.params, ORDER_PARAMS);

  const current: OrderAttributes = {
    status: order.status,
    payment_method: order.payment_method,
    delivery_slot: order.delivery_slot,
    subtotal: order.subtotal,
    delivery_charges: order.delivery_charges,
    total: order.total,
  };
  const next = { ...current };
  const raw: Partial<Record<keyof OrderAttributes, ParamValue>> = {};
  for (const key of ORDER_PARAMS) {
    if (!(key in permitted)) continue;
    const decimal = key === 'subtotal' || key === 'delivery_charges' || key === 'total';
    (next as Record<string, unknown>)[key] = decimal ? castDecimal(permitted[key]) : castString(permitted[key]);
    raw[key] = permitted[key];
  }
  const changes: Record<string, unknown> = {};
  for (const key of ORDER_PARAMS) {
    const decimal = key === 'subtotal' || key === 'delivery_charges' || key === 'total';
    const same = decimal ? Number(current[key]) === Number(next[key]) : current[key] === next[key];
    if (!same) changes[key] = next[key];
  }
  // Delivered is final (the mobile app's contract, M0b): nothing about a delivered order changes again,
  // and the database refuses it too (orders_delivered_final). Writing the same values is no change.
  if (isDeliveredStatus(order.status) && Object.keys(changes).length > 0) return deliveredFinal();

  const errors = orderErrors(next, raw);
  if (!errors.empty) return renderJson({ errors: errors.fullMessages() }, 422);

  // An order paid online (added after the port): its money is PayFast's record, so its method and
  // amounts never change here, and it moves along (Approved, On the way...) only once it is paid.
  if (order.payment_status && Object.keys(changes).length > 0) {
    const money = ['payment_method', 'subtotal', 'delivery_charges', 'total'].some((key) => key in changes);
    if (money) return renderJson({ errors: ['An order paid online keeps its payment method and amounts'] }, 422);
    if (order.payment_status !== 'paid') {
      return renderJson(
        {
          errors: [order.payment_status === 'pending_payment' ? 'This order is still awaiting its online payment' : 'This order was not paid and is cancelled'],
        },
        422,
      );
    }
  }
  // A delivery charge written here is staff's own (added with courier delivery): who and when.
  if ('delivery_charges' in changes) {
    const admin = await ctx.auth.currentAdmin();
    Object.assign(changes, { delivery_charge_source: 'manual', delivery_charge_set_at: utcNow(), delivery_charge_set_by: admin?.id ?? null });
  }
  if (Object.keys(changes).length > 0) {
    const saved = await db().from('orders').update(changes).eq('id', order.id);
    // Delivered meanwhile (another admin, the same moment): the database's refusal, answered the same way.
    if (isDeliveredFinalError(saved.error)) return deliveredFinal();
    check(saved);
    // Approved by staff (added with order tracking): booked with the courier after answering, when
    // automatic booking is on (docs/COURIER.md; it never throws, and an order tried before is left alone).
    if (changes.status === 'approved') after(() => autoBookOrder(order.id));
    // The customer's phones hear it, once per event (lib/server/push.ts).
    const pushed = typeof changes.status === 'string' ? STATUS_PUSH[changes.status] : undefined;
    if (pushed) queueOrderPush(order.id, [pushed]);
  }
  return renderJson(orderJson(await findOrder(order.id)));
}
