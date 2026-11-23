import 'server-only';
import { randomBytes } from 'node:crypto';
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
  type OrderDetailRow,
  type OrderedProductRow,
  type OrderRow,
} from '../serializers';
import { bill, billFor, unitPriceAfterDiscounts, type Bill, type BillLine } from '@/lib/bill';
import { extraDiscountAmount, extraDiscountProblem, parseExtraDiscount, type ExtraDiscount } from '@/lib/extra-discount';
import { MAX_PLACE_LENGTH, NORMAL_DELIVERY_SLOT, parseDeliveryOption, type DeliveryOption } from '@/lib/delivery-options';
import { validateCustomerContact, validateGuestContact } from '@/lib/guest-checkout';
import { minimumOrderMessage, minimumOrderShortfall } from '@/lib/minimum-order';
import { toMoney } from '@/lib/money';
import { parseOrderInstructions } from '@/lib/order-instructions';
import { DELIVERED_FINAL_MESSAGE, isDeliveredStatus } from '@/lib/order-status';
import { guestActor, userActor } from '@/lib/idempotency';
import { claimedIdempotencyKey, sealGuestToken } from '@/lib/server/idempotency';
import { roadDistanceKm } from '@/lib/server/road-distance';
import {
  changedChargeMessage,
  DELIVERY_LIMITS,
  DELIVERY_MESSAGES,
  parseLocation,
  quoteDelivery,
  unavailableMessage,
  type DeliveryQuote,
  type DeliverySettings,
} from '../delivery';
import { createGuestToken, GUEST_TOKEN_PATTERN, guestTokenMatches } from '../guest-token';
import { quoteItems, type QuoteItemInput, type QuotedLine } from '../pricing';
import { closedToday, loadSchedule, storeNow, unavailableSlot, type OrderRefusal } from '../schedule';
import { deliverySettings } from '../settings';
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
    orders: rows.map(orderJson),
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
 * Delivery for an order (added after the port), priced like the cart quote. A fixed charge is the
 * admin's, whatever the request holds. By distance the order needs a pin inside the delivery area and
 * a road distance worked out here; a charge sent by the browser only detects a change, like item prices.
 */
async function orderDelivery(
  params: Params,
  subtotal: number,
  settings: DeliverySettings,
  option: DeliveryOption | null = null,
  { onlinePayment = false }: { onlinePayment?: boolean } = {},
): Promise<{ quote: DeliveryQuote } | { problem: string }> {
  const { location, invalid } = parseLocation(params.deliveryLocation);
  if (settings.deliveryPricing !== 'flat' && invalid) return { problem: DELIVERY_MESSAGES.invalidLocation };
  // The checkout says so when its map couldn't load: the order goes on the typed address alone.
  const quote = await quoteDelivery(subtotal, location, settings, roadDistanceKm, option, { noPin: params.noDeliveryPin === true });
  if (quote.pricing === 'flat' && quote.status === 'priced') return { quote };
  if (quote.status === 'needs_location') return { problem: DELIVERY_MESSAGES.needsLocation };
  // Outside the delivery area: the shop sets the charge on the order, so the amount to pay isn't known
  // yet and only cash on delivery will do.
  if (quote.status === 'to_confirm') return onlinePayment ? { problem: TO_CONFIRM_ONLINE } : { quote };
  if (quote.status === 'unavailable' || quote.charge === null) return { problem: unavailableMessage(quote.problem) };
  const seen = present(params.deliveryCharges) ? Math.round(Number(castDecimal(params.deliveryCharges)) * 100) / 100 : null;
  if (seen !== null && seen !== quote.charge) return { problem: changedChargeMessage(quote.charge ?? 0) };
  return { quote };
}

const TO_CONFIRM_ONLINE = "Online payment isn't available while the delivery charge is to be confirmed. Please choose cash on delivery.";

/**
 * An online order (a customer's or a guest's) whose items come to less than the admin's minimum
 * (lib/minimum-order.ts): the subtotal as quoted from the catalog, before delivery. Its message, or null.
 */
function belowMinimum(subtotal: number, settings: DeliverySettings): string | null {
  return minimumOrderShortfall(subtotal, settings.minimumOrderAmount) > 0 ? minimumOrderMessage(settings.minimumOrderAmount, subtotal) : null;
}

/**
 * The order's delivery details for create_order: the pin (and, by distance, the km and how they were
 * measured), whether the shop still sets the charge, and, when the checkout named them (added after
 * the port), the option and the place picked. An older page's order with a fixed charge has none.
 */
function deliveryColumns(quote: DeliveryQuote, place: string | null = null): Record<string, string | boolean> {
  const columns: Record<string, string | boolean> = {};
  if (quote.status === 'to_confirm') columns.delivery_charge_pending = true;
  if (quote.location) {
    columns.delivery_latitude = quote.location.lat.toFixed(6);
    columns.delivery_longitude = quote.location.lng.toFixed(6);
  }
  if (quote.pricing === 'distance' && quote.distanceKm !== null) columns.delivery_distance_km = quote.distanceKm.toFixed(2);
  if (quote.pricing === 'distance' && quote.distanceSource) columns.delivery_distance_source = quote.distanceSource;
  if (quote.option) columns.delivery_option = quote.option;
  if (place) columns.delivery_place = place;
  return columns;
}

/** The place the customer picked in the checkout's search ("Farid Town, Sahiwal…"), if any. */
function deliveryPlace(value: ParamValue | undefined): string | null {
  if (typeof value !== 'string') return null;
  const place = value.trim().slice(0, MAX_PLACE_LENGTH).trim();
  return place || null;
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
  // Orders left unpaid past their deadline give their stock back before this one takes some.
  await releaseOverdue(10);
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
  const { contact, errors } = validateGuestContact(isAddress ? shipping : null);
  // Normal delivery has no delivery time; urgent delivery (and an older page) needs one.
  const option = parseDeliveryOption(params.deliveryOption);
  if (option === 'invalid') errors.push(DELIVERY_MESSAGES.invalidOption);
  const slot = option === 'normal' ? NORMAL_DELIVERY_SLOT : typeof params.deliverySlot === 'string' ? params.deliverySlot.trim() : '';
  if (option !== 'invalid' && (!slot || slot.length > 100)) errors.push(GUEST_MESSAGES.slot);
  const payment = await onlinePaymentColumns(params.paymentMethod);
  if (!payment) errors.push(onlinePaymentsEnabled() ? PAYMENT_MESSAGE : GUEST_MESSAGES.payment);
  const { instructions, error: instructionsError } = parseOrderInstructions(params.instructions);
  if (instructionsError) errors.push(instructionsError);
  if (errors.length > 0 || !contact || option === 'invalid') return invalidOrder(errors);
  // The delivery schedule (added after the port): no orders on a day off, whatever an older page sends,
  // and a delivery time still on offer.
  const schedule = await loadSchedule();
  const moment = storeNow();
  const refusal = closedToday(schedule, moment) ?? (option === 'normal' ? null : unavailableSlot(slot, schedule, moment));
  if (refusal) return refusedOrder(refusal);

  if (asksExtraDiscount(params.items)) return invalidOrder([STAFF_ONLY_DISCOUNT]);
  const inputs: QuoteItemInput[] = Array.isArray(params.items) ? params.items.map(itemInput) : [];
  if (inputs.length === 0) return invalidOrder(['Your cart is empty. Please add a product before placing the order.']);
  const quote = await quoteItems(inputs);
  if (!quote.ok) return invalidOrder(quote.lines.flatMap((line) => line.problems));
  const settings = await deliverySettings();
  const short = belowMinimum(quote.subtotal, settings);
  if (short) return invalidOrder([short]);
  const delivery = await orderDelivery(params, quote.subtotal, settings, option, { onlinePayment: Boolean(payment && 'payment_status' in payment) });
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
        ...deliveryColumns(delivery.quote, deliveryPlace(params.deliveryPlace)),
        guest_token_hash: hash,
        instructions,
        ...payment,
      },
      p_items: orderItems(quote.lines),
      p_address: { name: contact.name, email: contact.email, phone: contact.phone, address: contact.address, city: null, zip_code: null },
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
function customerContact(value: ParamValue | undefined) {
  const shipping: Params = truthy(value) ? hashParam(value, 'shippingAddress') : {};
  return validateCustomerContact({
    name: castString(shipping.name),
    phone: castString(shipping.phone),
    email: castString(shipping.email),
    address: castString(shipping.address),
  });
}

/** The optional city and zip code of a shipping address. */
function cityAndZip(shipping: Params): { city: string | null; zip_code: string | null } {
  return {
    city: present(shipping.city) ? castString(shipping.city) : null,
    zip_code: present(shipping.zipCode) ? castString(shipping.zipCode) : null,
  };
}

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
  // A customer's order needs a name, a Pakistani mobile (stored as 03XXXXXXXXX) and an address; the email
  // is optional (the mobile app's contract, M0b). Staff's phone orders keep Rails' rule further down.
  const customer = manual ? null : customerContact(params.shippingAddress);
  if (customer && !customer.contact) return invalidOrder(customer.errors);
  // Normal or urgent delivery (added after the port); a request naming neither is priced as before.
  const option = parseDeliveryOption(params.deliveryOption);
  if (option === 'invalid') return invalidOrder([DELIVERY_MESSAGES.invalidOption]);
  // A customer's order follows the delivery schedule (added after the port): none on a day off, and a
  // delivery time still on offer. Staff entering a phone order may take one any day, at any time.
  const schedule = manual ? null : await loadSchedule();
  const moment = storeNow();
  const closed = schedule ? closedToday(schedule, moment) : null;
  if (closed) return refusedOrder(closed);
  // A delivery time no longer on offer is refused before pricing (no road distance asked for); a missing
  // one still gets Rails' "can't be blank" below. Normal delivery has none.
  const requestedSlot = option === 'normal' ? NORMAL_DELIVERY_SLOT : castString(params.deliverySlot)?.trim();
  const unavailable = schedule && requestedSlot && option !== 'normal' ? unavailableSlot(requestedSlot, schedule, moment) : null;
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
  const delivery = await orderDelivery(params, itemsTotal, settings, option, { onlinePayment: Boolean(payment && 'payment_status' in payment) });
  if ('problem' in delivery) return invalidOrder([delivery.problem]);
  // The bill (lib/bill.ts), as the cart, checkout and manual order page show it: exact to the paisa,
  // only the total rounded to a whole rupee, the difference stored as the rounding adjustment.
  const totals = orderBill(quote.lines, extras.discounts, delivery.quote.charge ?? 0);
  const order: OrderAttributes = {
    // Staff take phone orders already agreed with the customer: Approved (added after the port).
    status: manual ? 'approved' : 'pending',
    payment_method: castString(params.paymentMethod),
    delivery_slot: option === 'normal' ? NORMAL_DELIVERY_SLOT : castString(params.deliverySlot),
    ...billColumns(totals),
  };
  const raw = { subtotal: order.subtotal, delivery_charges: order.delivery_charges, total: order.total };

  // A customer's order keeps the address checked above (M0b). A staff's phone order follows Rails:
  // has_one :shipping_address is saved after the order without failing it, so an address without all
  // of name, email, phone and address is simply not stored.
  let address: Record<string, string | null> | null = null;
  if (customer?.contact) {
    address = { ...customer.contact, ...cityAndZip(hashParam(params.shippingAddress, 'shippingAddress')) };
  } else if (manual && truthy(params.shippingAddress)) {
    const shipping = hashParam(params.shippingAddress, 'shippingAddress');
    const candidate = {
      name: castString(shipping.name),
      email: castString(shipping.email),
      phone: castString(shipping.phone),
      address: castString(shipping.address),
      ...cityAndZip(shipping),
    };
    const addressErrors = new Errors();
    for (const key of ['name', 'email', 'phone', 'address'] as const) addressErrors.presence(key, candidate[key]);
    if (addressErrors.empty) address = candidate;
  }

  const errors = orderErrors(order, raw);
  if (!errors.empty) return renderJson({ errors: errors.fullMessages() }, 422);
  if (manual) user = await customerForManualOrder(hashParam(params.shippingAddress, 'shippingAddress'));

  const result = await placeOrder(
    ctx,
    {
      p_user_id: user!.id,
      p_order: {
        ...order,
        rounding_adjustment: money(totals.roundingAdjustment ?? 0),
        ...deliveryColumns(delivery.quote, deliveryPlace(params.deliveryPlace)),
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
} as const;

// POST /orders/:id/delivery-charge { deliveryCharges } (added with delivery by distance): staff set the
// delivery charge of an order placed outside the delivery area (or correct one set before). The bill
// is worked out again (lib/bill.ts: exact to the paisa, only the total rounded) and the order no
// longer waits for its charge. Not for orders paid online (their amounts are PayFast's), delivered or
// cancelled ones.
export async function setDeliveryCharge(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'order.update');
  const order = await findOrder(ctx.params.id);
  if (order.payment_status) return renderJson({ message: DELIVERY_CHARGE_MESSAGES.paidOnline, errors: [DELIVERY_CHARGE_MESSAGES.paidOnline] }, 422);
  if (['delivered', 'cancelled'].includes(order.status)) {
    return renderJson({ message: DELIVERY_CHARGE_MESSAGES.closed, errors: [DELIVERY_CHARGE_MESSAGES.closed] }, 422);
  }
  const raw = typeof ctx.params.deliveryCharges === 'number' ? String(ctx.params.deliveryCharges) : stringParam(ctx.params.deliveryCharges)?.trim();
  const charge = raw !== undefined && /^\d{1,6}(\.\d{1,2})?$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isFinite(charge) || charge > DELIVERY_LIMITS.maxCharge) {
    return renderJson({ message: DELIVERY_CHARGE_MESSAGES.amount, errors: [DELIVERY_CHARGE_MESSAGES.amount] }, 422);
  }
  const totals = bill(order.subtotal ?? 0, charge);
  const saved = await db()
    .from('orders')
    .update({
      delivery_charges: money(totals.deliveryCharges ?? 0),
      rounding_adjustment: money(totals.roundingAdjustment ?? 0),
      total: money(totals.total ?? 0),
      delivery_charge_pending: false,
      delivery_charge_set_at: new Date().toISOString().replace('Z', ''),
      delivery_charge_set_by: admin?.id ?? null,
      updated_at: new Date().toISOString().replace('Z', ''),
    })
    .eq('id', order.id);
  // Delivered meanwhile: the database refuses the change (orders_delivered_final), as the check above does.
  if (isDeliveredFinalError(saved.error)) return renderJson({ message: DELIVERY_CHARGE_MESSAGES.closed, errors: [DELIVERY_CHARGE_MESSAGES.closed] }, 422);
  check(saved);
  return renderJson({
    deliveryCharges: totals.deliveryCharges,
    roundingAdjustment: totals.roundingAdjustment,
    total: totals.total,
    deliveryChargePending: false,
  });
}

const ORDER_PARAMS = ['status', 'payment_method', 'delivery_slot', 'subtotal', 'delivery_charges', 'total'] as const;

/** The database's refusal to change a delivered order (the trigger orders_delivered_final, 20261123000001). */
function isDeliveredFinalError(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '55000' && error.message === DELIVERED_FINAL_MESSAGE;
}

const deliveredFinal = () => renderJson({ errors: [DELIVERED_FINAL_MESSAGE] }, 422);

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
  if (Object.keys(changes).length > 0) {
    const saved = await db().from('orders').update(changes).eq('id', order.id);
    // Delivered meanwhile (another admin, the same moment): the database's refusal, answered the same way.
    if (isDeliveredFinalError(saved.error)) return deliveredFinal();
    check(saved);
  }
  return renderJson(orderJson(await findOrder(order.id)));
}
