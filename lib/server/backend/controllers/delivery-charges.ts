import 'server-only';
import { COURIER_SERVICES, parseRateCard, type RateCard } from '@/lib/courier-rate-card';
import { CITY_MESSAGES, listedCity, sameCityName } from '@/lib/delivery-cities';
import { quoteCourier } from '@/lib/server/courier-tariff';
import { WEIGHT_LIMITS } from '@/lib/weight';
import { authorize, requireAdmin } from '../auth';
import { cityListProvider, courierCityStatus, deliveryCities, originCityNames, savedCourierCities } from '../courier-cities';
import { DELIVERY_MESSAGES, parseThreshold } from '../delivery';
import { renderJson } from '../http';
import type { ActionContext } from '../router';
import { deliverySettings, saveDeliveryCharges } from '../settings';

// Store → Delivery charges (added with courier delivery): the courier's rate card (Leopards COD tariff),
// the origin city whose customers get the "local" prices, the default weight of a product without one,
// and the free-delivery amount. For admins who may change delivery (lib/admin-permissions.ts
// `delivery.update`: the super admin, admins, and staff with the Delivery section). The origin city is
// one of Leopards' own cities (its saved list, courier-cities.ts), written as Leopards writes it; while no
// list is saved, any name is kept and the page warns.

const MESSAGES = {
  originCity: "The origin city: please choose it from Leopards' city list.",
  originBlank: 'Enter the origin city.',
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

/** Where parcels may start from: the saved Leopards cities that allow it (empty while none is saved). */
async function originChoices(): Promise<string[]> {
  return originCityNames(await savedCourierCities(cityListProvider()));
}

async function chargesJson() {
  const [settings, origins, cities] = await Promise.all([deliverySettings(), originChoices(), courierCityStatus()]);
  return {
    rateCard: settings.rateCard,
    originCity: settings.originCity,
    defaultWeightGrams: settings.defaultWeightGrams,
    freeDeliveryThreshold: settings.freeDeliveryThreshold,
    services: COURIER_SERVICES,
    // Added with Leopards' city list: the origin's choices, whether the saved origin is one of them
    // (null while no list is saved), and the list's last refresh.
    originCities: origins,
    originCityListed: origins.length > 0 ? origins.some((name) => sameCityName(name, settings.originCity)) : null,
    courierCities: cities,
  };
}

/** The origin city a request names: Leopards' own spelling when a list is saved, else the name as typed. */
function originFrom(value: unknown, origins: readonly string[]): { name: string } | { problem: string } {
  const typed = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!typed || typed.length > 100) return { problem: MESSAGES.originBlank };
  if (origins.length === 0) return { name: typed };
  const name = origins.find((origin) => sameCityName(origin, typed));
  return name ? { name } : { problem: MESSAGES.originCity };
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
  const origin = originFrom(params.originCity, await originChoices());
  if ('problem' in origin) problems.push({ path: 'originCity', message: origin.problem });
  const defaultWeightGrams = wholeGrams(params.defaultWeightGrams);
  if (defaultWeightGrams === null) problems.push({ path: 'defaultWeightGrams', message: MESSAGES.defaultWeight });
  const threshold = parseThreshold(params.freeDeliveryThreshold);
  if (Number.isNaN(threshold)) problems.push({ path: 'freeDeliveryThreshold', message: DELIVERY_MESSAGES.threshold });
  if (problems.length > 0 || !card || 'problem' in origin || defaultWeightGrams === null) {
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
  const cities = await deliveryCities();
  const city = listedCity(params.city, cities);
  if (!city) problems.push({ path: 'city', message: cities.length === 0 ? CITY_MESSAGES.unavailable : CITY_MESSAGES.required });
  const typedOrigin = params.originCity === undefined ? null : originFrom(params.originCity, await originChoices());
  const originCity = typedOrigin && 'name' in typedOrigin ? typedOrigin.name : settings.originCity;
  if (problems.length > 0 || weightGrams === null || !city) {
    const errors = problems.map((problem) => problem.message);
    return renderJson({ message: errors.join(' '), errors, problems }, 422);
  }
  return renderJson({ ...quoteCourier(card, { weightGrams, city: city.name, originCity }), city: city.name, originCity });
}
