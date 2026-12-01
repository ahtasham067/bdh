import 'server-only';
import { COURIER_SERVICES, parseRateCard, type RateCard } from '@/lib/courier-rate-card';
import { CITY_MESSAGES, findCity } from '@/lib/pakistan-cities';
import { quoteCourier } from '@/lib/server/courier-tariff';
import { WEIGHT_LIMITS } from '@/lib/weight';
import { authorize, requireAdmin } from '../auth';
import { DELIVERY_MESSAGES, parseThreshold } from '../delivery';
import { renderJson } from '../http';
import type { ActionContext } from '../router';
import { deliverySettings, saveDeliveryCharges } from '../settings';

// Store → Delivery charges (added with courier delivery): the courier's rate card (Leopards COD tariff),
// the origin city whose customers get the "local" prices, the default weight of a product without one,
// and the free-delivery amount. For admins who may change delivery (lib/admin-permissions.ts
// `delivery.update`: the super admin, admins, and staff with the Delivery section).

const MESSAGES = {
  originCity: `The origin city: ${CITY_MESSAGES.required}`,
  defaultWeight: 'Enter the default weight as a whole number of grams, from 1 g to 100 kg.',
  weight: 'Enter a weight as a whole number of grams, from 1 g to 100 kg.',
} as const;

async function rights(ctx: ActionContext): Promise<Response | { adminId: number }> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'delivery.update');
  return { adminId: admin!.id };
}

async function chargesJson() {
  const settings = await deliverySettings();
  return {
    rateCard: settings.rateCard,
    originCity: settings.originCity,
    defaultWeightGrams: settings.defaultWeightGrams,
    freeDeliveryThreshold: settings.freeDeliveryThreshold,
    services: COURIER_SERVICES,
  };
}

const wholeGrams = (value: unknown): number | null => {
  const grams = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(grams) && grams >= WEIGHT_LIMITS.minGrams && grams <= WEIGHT_LIMITS.maxGrams ? grams : null;
};

// GET /delivery-charges: the rates and settings as saved, with the services' names and times.
export async function show(ctx: ActionContext): Promise<Response> {
  const allowed = await rights(ctx);
  if (allowed instanceof Response) return allowed;
  return renderJson(await chargesJson());
}

// PUT /delivery-charges { rateCard, originCity, defaultWeightGrams, freeDeliveryThreshold }: every value
// checked (numbers, none negative, slabs from light to heavy; lib/courier-rate-card.ts), then saved together.
// 422 { message, errors, problems: [{ path, message }] } names each wrong field for the form.
export async function update(ctx: ActionContext): Promise<Response> {
  const allowed = await rights(ctx);
  if (allowed instanceof Response) return allowed;
  const params = ctx.params as Record<string, unknown>;
  const { card, problems } = parseRateCard(params.rateCard);
  const origin = findCity(params.originCity);
  if (!origin) problems.push({ path: 'originCity', message: MESSAGES.originCity });
  const defaultWeightGrams = wholeGrams(params.defaultWeightGrams);
  if (defaultWeightGrams === null) problems.push({ path: 'defaultWeightGrams', message: MESSAGES.defaultWeight });
  const threshold = parseThreshold(params.freeDeliveryThreshold);
  if (Number.isNaN(threshold)) problems.push({ path: 'freeDeliveryThreshold', message: DELIVERY_MESSAGES.threshold });
  if (problems.length > 0 || !card || !origin || defaultWeightGrams === null) {
    const errors = problems.map((problem) => problem.message);
    return renderJson({ message: errors.join(' '), errors, problems }, 422);
  }
  await saveDeliveryCharges(allowed.adminId, { rateCard: card, originCity: origin.name, defaultWeightGrams, freeDeliveryThreshold: threshold });
  return renderJson(await chargesJson());
}

// POST /delivery-charges/preview { weightGrams, city, rateCard? }: what each service would charge for a
// parcel to a city, and the one an order would pay, with the saved rates or the ones being edited.
export async function preview(ctx: ActionContext): Promise<Response> {
  const allowed = await rights(ctx);
  if (allowed instanceof Response) return allowed;
  const params = ctx.params as Record<string, unknown>;
  const settings = await deliverySettings();
  let card: RateCard = settings.rateCard;
  const problems: { path: string; message: string }[] = [];
  if (params.rateCard !== undefined) {
    const parsed = parseRateCard(params.rateCard);
    problems.push(...parsed.problems);
    if (parsed.card) card = parsed.card;
  }
  const weightGrams = wholeGrams(params.weightGrams);
  if (weightGrams === null) problems.push({ path: 'weightGrams', message: MESSAGES.weight });
  const city = findCity(params.city);
  if (!city) problems.push({ path: 'city', message: CITY_MESSAGES.required });
  const originCity = params.originCity === undefined ? settings.originCity : (findCity(params.originCity)?.name ?? settings.originCity);
  if (problems.length > 0 || weightGrams === null || !city) {
    const errors = problems.map((problem) => problem.message);
    return renderJson({ message: errors.join(' '), errors, problems }, 422);
  }
  return renderJson({ ...quoteCourier(card, { weightGrams, city: city.name, originCity }), city: city.name, originCity });
}
