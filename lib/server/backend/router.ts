import 'server-only';
import { Authentication } from './auth';
import * as archive from './controllers/archive';
import * as appConfig from './controllers/app-config';
import * as auth from './controllers/auth';
import * as categories from './controllers/categories';
import * as courier from './controllers/courier';
import * as deliveryCharges from './controllers/delivery-charges';
import * as imports from './controllers/imports';
import * as orders from './controllers/orders';
import * as products from './controllers/products';
import * as productImages from './controllers/product-images';
import * as revenues from './controllers/revenues';
import * as schedule from './controllers/schedule';
import * as brands from './controllers/brands';
import * as addresses from './controllers/addresses';
import * as payments from './controllers/payments';
import * as push from './controllers/push';
import * as sizes from './controllers/sizes';
import * as staff from './controllers/staff';
import * as store from './controllers/store';
import * as track from './controllers/track';
import { readParams, renderError, renderException, type Params, type ParamsWrapper } from './http';

export interface ActionContext {
  request: Request;
  params: Params;
  auth: Authentication;
}

type Action = (ctx: ActionContext) => Promise<Response>;

// ParamsWrapper keys and model attributes (db/schema.rb) of the controllers that read wrapped params.
const PRODUCT: ParamsWrapper = {
  key: 'product',
  attributes: [
    'id',
    'original_id',
    'category_id',
    'name',
    'description',
    'image',
    'stock',
    'featured',
    'created_at',
    'updated_at',
    'selling_price',
    'purchasing_price',
    'track_stock_quantity',
    'status',
    'has_sizes',
    'default_size_id',
    'base_price',
    'discounted_price',
    'slug',
  ],
};
const PRODUCT_SIZE: ParamsWrapper = {
  key: 'product_size',
  attributes: [
    'id',
    'product_id',
    'size_name',
    'size_code',
    'price',
    'selling_price',
    'purchasing_price',
    'stock',
    'sku',
    'status',
    'position',
    'created_at',
    'updated_at',
    'discounted_price',
  ],
};
const CATEGORY: ParamsWrapper = { key: 'category', attributes: ['id', 'original_id', 'name', 'description', 'created_at', 'updated_at'] };

interface Route {
  methods: string[];
  pattern: RegExp;
  names: string[];
  action: Action;
  wrapper?: ParamsWrapper;
}

const routes: Route[] = [];

/** Same paths as config/routes.rb (relative to /api); earlier entries win, as in Rails. */
function route(methods: string | string[], path: string, action: Action, wrapper?: ParamsWrapper) {
  const names: string[] = [];
  // Rails segments stop at "/" and "."; an optional ".format" suffix is ignored.
  const source = path.replace(/:(\w+)/g, (_, name: string) => {
    names.push(name);
    return '([^/.]+)';
  });
  routes.push({ methods: Array.isArray(methods) ? methods : [methods], pattern: new RegExp(`^${source}(?:\\.\\w+)?$`), names, action, wrapper });
}

const UPDATE = ['PATCH', 'PUT'];

route('POST', '/auth/user-login', auth.userLogin);
route('POST', '/auth/user-register', auth.userRegister);
route('POST', '/auth/logout', auth.userLogout);
route('POST', '/auth/change-password', auth.changePassword);
route('POST', '/auth/forgot-password', auth.forgotPassword);
route('POST', '/auth/reset-password', auth.resetPassword);
route('POST', '/auth/refresh', auth.refreshSession);
// Added after the port, for the mobile app: the logged-in customer's profile.
route('GET', '/me', auth.me);
// Added after the port, for the mobile app's "Delete my account": the customer closes their own account.
route('DELETE', '/account', auth.closeAccount);
// Added after the port, for the mobile app: update prompts and the server's switches.
route('GET', '/app/config', appConfig.show);
route('POST', '/admin/login', auth.adminLogin);
route('GET', '/admin/session', auth.adminSession);
// Added with sub-users: the super admin's Team page.
route('GET', '/admin/staff', staff.index);
route('POST', '/admin/staff', staff.create);
route('PATCH', '/admin/staff/:id', staff.update);
route('DELETE', '/admin/staff/:id', staff.destroy);
route('POST', '/admin/staff/:id/password', staff.resetPassword);

// Added after the port, before the category routes ("export" would read as a category id).
route('GET', '/categories/export', imports.exportCategories);
route('POST', '/categories/import', imports.importCategories);
// resources :categories
route('GET', '/categories', categories.index, CATEGORY);
route('POST', '/categories', categories.create, CATEGORY);
route('GET', '/categories/:id', categories.show, CATEGORY);
route(UPDATE, '/categories/:id', categories.update, CATEGORY);
route('DELETE', '/categories/:id', categories.destroy, CATEGORY);

// resources :products, with the nested sizes routes first (Rails draws the block before the parent).
route('PUT', '/products/:product_id/sizes/:id/set_default', sizes.setDefault, PRODUCT_SIZE);
route('PUT', '/products/:product_id/sizes/reorder', sizes.reorder, PRODUCT_SIZE);
route('GET', '/products/:product_id/sizes', sizes.index, PRODUCT_SIZE);
route('POST', '/products/:product_id/sizes', sizes.create, PRODUCT_SIZE);
route('GET', '/products/:product_id/sizes/:id', sizes.show, PRODUCT_SIZE);
route(UPDATE, '/products/:product_id/sizes/:id', sizes.update, PRODUCT_SIZE);
route('DELETE', '/products/:product_id/sizes/:id', sizes.destroy, PRODUCT_SIZE);
// Added after the port, before the product routes ("export" would read as a product id).
// A product's pictures (added after the port): at most 5, one the cover.
route('GET', '/products/:id/images', productImages.index);
route('POST', '/products/:id/images', productImages.create);
route('PUT', '/products/:id/images/:image_id/cover', productImages.setCover);
route('DELETE', '/products/:id/images/:image_id', productImages.destroy);

route('GET', '/products/export', imports.exportProducts);
route('POST', '/products/import', imports.importProducts);
route('GET', '/products', products.index, PRODUCT);
route('POST', '/products', products.create, PRODUCT);
route('GET', '/products/:id', products.show, PRODUCT);
route(UPDATE, '/products/:id', products.update, PRODUCT);
route('DELETE', '/products/:id', products.destroy, PRODUCT);
route('GET', '/products/by-slug/:slug', products.showBySlug, PRODUCT);
route('GET', '/products/:id/related', products.related, PRODUCT);

// GET /v1/products/search is not ported: it always failed in Rails and has no callers (plan P5).

// resources :orders (OrdersController has no destroy action, so DELETE answers 404 as before)
route('GET', '/orders', orders.index);
route('POST', '/orders', orders.create);
route('GET', '/orders/:id', orders.show);
route(UPDATE, '/orders/:id', orders.update);

route('GET', '/revenues', revenues.revenuesIndex);

// Added after the port: the cart's live prices and stock, and the store settings.
route('POST', '/cart/quote', store.cartQuote);
route('GET', '/settings', store.showSettings);
route(UPDATE, '/settings', store.updateSettings);
// Added with courier delivery: the city list, and the courier's rates the admin keeps.
route('GET', '/cities', store.cities);
route('GET', '/delivery-charges', deliveryCharges.show);
route(UPDATE, '/delivery-charges', deliveryCharges.update);
route('POST', '/delivery-charges/preview', deliveryCharges.preview);
// Added after the port: delivery times and days off.
route('GET', '/ordering', schedule.showOrdering);
route('GET', '/schedule', schedule.showSchedule);
route(UPDATE, '/schedule', schedule.saveSchedule);
route('GET', '/store-hours', schedule.showStoreHours);
route(UPDATE, '/store-hours', schedule.saveStoreHoursAction);

// Added after the port: brands (a brand by its slug for the storefront, by its id for the admin).
route('GET', '/brands', brands.index);
route('POST', '/brands', brands.create);
route('GET', '/brands/:id', brands.show);
route(UPDATE, '/brands/:id', brands.update);
route('DELETE', '/brands/:id', brands.destroy);

// Added after the port: a customer's saved delivery addresses (their own only).
route('GET', '/addresses', addresses.index);
route('POST', '/addresses', addresses.create);
route(UPDATE, '/addresses/:id', addresses.update);
route('DELETE', '/addresses/:id', addresses.destroy);

// Added after the port: an order as it was placed, for the admin's order page.
route('GET', '/orders/:id/details', orders.details);
route('POST', '/orders/:id/whatsapp', orders.resendWhatsApp);
// Added with delivery by distance: staff set the charge of an order placed outside the delivery area.
route('POST', '/orders/:id/delivery-charge', orders.setDeliveryCharge);
// Added with courier delivery: staff change an order to a pickup or a delivery (to a city and address).
route(UPDATE, '/orders/:id/delivery', orders.updateDelivery);
// Added later: a refund made in PayFast's portal, recorded on the paid attempt.
route('POST', '/orders/:id/payments/:reference/refund', payments.recordRefund);
// Added later: the WhatsApp set-up check on the admin's Settings.
route('GET', '/whatsapp/health', store.whatsappHealthAction);
// Added later: courier booking and tracking from the admin's order page (docs/COURIER.md).
route('GET', '/courier/cities', courier.cities);
route('POST', '/courier/cities/sync', courier.syncCities);
route('POST', '/courier/sync', courier.sync);
route('GET', '/orders/:id/shipment', courier.show);
route('POST', '/orders/:id/shipment', courier.book);
route('POST', '/orders/:id/shipment/refresh', courier.refresh);
route('POST', '/orders/:id/shipment/cancel', courier.cancel);
route('POST', '/orders/:id/shipment/tariff', courier.tariff);
// Added with automatic courier booking: Retry, and the switch with Leopards' shipment type names.
route('POST', '/orders/:id/shipment/retry', courier.retry);
route('POST', '/orders/:id/shipment/whatsapp', courier.resendTracking);
// Added with order tracking: a parcel's whereabouts, public (rate-limited by app/api/track).
route('POST', '/track', track.lookup);
route('GET', '/courier/settings', courier.settings);
route('PUT', '/courier/settings', courier.updateSettings);

// Added after the port: a guest's own order, with the token of its link in the body.
route('POST', '/orders/:id/guest', orders.guestShow);

// Added for the mobile app (milestone M0d): its push devices, and the scheduled read of Expo's receipts.
route('POST', '/push/devices', push.register);
route('DELETE', '/push/devices/:token', push.destroy);
route('POST', '/push/receipts', push.receipts);

// Added after the port: online payments (PayFast hosted checkout; docs/PAYMENTS.md).
route('POST', '/payments/start', payments.start);
route('POST', '/payments/notify', payments.notify);
route('POST', '/payments/return', payments.returned);
route('POST', '/payments/app-return', payments.appReturned);
route('POST', '/payments/status', payments.status);
route('POST', '/payments/cancel', payments.cancel);
route('POST', '/payments/expire', payments.expire);

// Added after the port: archived (soft-deleted) products and categories, for the super admin only.
route('GET', '/archive/products', archive.archivedProducts);
route('GET', '/archive/categories', archive.archivedCategories);
route('POST', '/products/:id/restore', archive.restoreProduct);
route('POST', '/categories/:id/restore', archive.restoreCategory);
// Restore or permanently delete archived products, one or a selection.
route('POST', '/archive/products/bulk', archive.bulkProducts);
route('DELETE', '/archive/products/:id', archive.purgeProduct);

/** Handles a request the way the Rails API would, in process. */
export async function dispatch(request: Request): Promise<Response> {
  // Rack::Head: a HEAD request runs the GET route and is answered without a body.
  if (request.method === 'HEAD') {
    const response = await dispatch(new Request(request, { method: 'GET' }));
    return new Response(null, { status: response.status, headers: response.headers });
  }
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api(?=\/)/, '').replace(/\/+$/, '') || '/';
  try {
    for (const candidate of routes) {
      if (!candidate.methods.includes(request.method)) continue;
      const match = candidate.pattern.exec(path);
      if (!match) continue;
      const pathParams = Object.fromEntries(candidate.names.map((name, index) => [name, decodeURIComponent(match[index + 1])]));
      const params = await readParams(request, pathParams, candidate.wrapper);
      return await candidate.action({ request, params, auth: new Authentication(request) });
    }
    return renderException(404, request);
  } catch (error) {
    return renderError(error, request);
  }
}
