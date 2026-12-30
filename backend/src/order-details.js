'use strict';

const MAX_ROWS = 100;
const MAX_QUANTITY = 2147483647;
class OrderDetailsError extends Error {}
const invalid = message => { throw new OrderDetailsError(message); };
const positiveInt = value => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) && Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= MAX_QUANTITY;
const normalizeNumber = value => String(value ?? '').trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/^K/i, '');
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const isInternalWarehouse = name => String(name || '').trim() === 'داخلی';

function orderItems(order = {}) {
  if (Array.isArray(order.order_items) && order.order_items.length) return order.order_items;
  return [{ device_model: order.device_model, quantity: order.quantity, config_type: order.config_type, warehouse_id: order.warehouse_id }];
}

function hasItemPurchases(order) {
  return Array.isArray(order?.order_items) && order.order_items.length > 0 && order.order_items.every(row => Array.isArray(row.purchase_entries));
}

function legacyPurchases(order = {}) {
  if (Array.isArray(order.purchase_entries) && order.purchase_entries.length) return order.purchase_entries;
  const number = normalizeNumber(order.purchase_number);
  return number ? [{ number, quantity: null }] : [];
}

function normalizeOrderDetails(body, previous = null) {
  // Reject older browser forms, rather than overwrite per-server information.
  const rawItems = body?.order_items;
  if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > MAX_ROWS ||
      rawItems.some(row => !row || !Array.isArray(row.purchase_entries))) {
    invalid('فرم ثبت فاکتور به‌روز نیست یا ردیف سرور وارد نشده است؛ صفحه را مجدداً بارگذاری کنید.');
  }
  const items = rawItems.map((row, index) => {
    const prefix = 'سرور ' + (index + 1) + ': ';
    if (!positiveInt(row.device_model) || !positiveInt(row.quantity) || !positiveInt(row.warehouse_id) || typeof row.config_type !== 'string' || !row.config_type.trim()) invalid(prefix + 'مدل، تعداد صحیح، کانفیگ و انبار الزامی است.');
    const rawPurchases = row.purchase_entries;
    if (rawPurchases.length > MAX_ROWS) invalid(prefix + 'تعداد شماره‌های خرید بیش از حد مجاز است.');
    const seen = new Set();
    const purchases = rawPurchases.map(purchase => {
      const number = normalizeNumber(purchase?.number);
      if (!/^\d{1,100}$/.test(number)) invalid(prefix + 'شماره خرید معتبر وارد کنید.');
      const key = number.replace(/^0+(?=\d)/, '');
      if (seen.has(key)) invalid(prefix + 'شماره خرید تکراری است.');
      seen.add(key);
      if (rawPurchases.length > 1 && !positiveInt(purchase?.quantity)) invalid(prefix + 'تعداد دستگاه برای هر شماره خرید الزامی است.');
      const warranty = text(purchase?.warranty);
      if (!warranty) invalid(prefix + 'انتخاب گارانتی برای هر شماره خرید الزامی است.');
      return { number, quantity: rawPurchases.length > 1 ? Number(purchase.quantity) : null, warranty };
    });
    if (purchases.reduce((sum, p) => sum + (p.quantity || 0), 0) > Number(row.quantity)) invalid(prefix + 'مجموع تعداد خریدها نباید از تعداد دستگاه‌های همین سرور بیشتر باشد.');
    // One purchase has one warranty; with several, the warranties belong to their purchase rows.
    const warranty = purchases.length === 1 ? purchases[0].warranty : purchases.length > 1 ? '' : text(row.warranty);
    return { device_model: Number(row.device_model), quantity: Number(row.quantity), config_type: row.config_type.trim(), warehouse_id: Number(row.warehouse_id), warranty, purchase_entries: purchases };
  });
  const quantity = items.reduce((sum, row) => sum + row.quantity, 0);
  if (quantity > MAX_QUANTITY) invalid('تعداد کل دستگاه‌ها معتبر نیست.');
  const purchases = items.flatMap((row, item_index) => row.purchase_entries.map(p => ({ ...p, item_index })));
  const legacyWarranty = items[0].warranty || items[0].purchase_entries[0]?.warranty || '';
  return { items, purchases, quantity, first: items[0], purchaseNumber: purchases[0]?.number || '', legacyWarranty, legacyPurchaseAck: body.legacy_purchase_ack === true };
}

async function validateOrderLookups(db, details, previous = null) {
  const prior = previous ? orderItems(previous) : [];
  let warehouses = [];
  for (const [field, table, column] of [['device_model', 'device_models', 'id'], ['warehouse_id', 'warehouses', 'id'], ['config_type', 'config_types', 'name']]) {
    const values = [...new Set(details.items.map(row => row[field]))];
    // For legacy records, include the former warehouse IDs when deciding whether
    // their old, invoice-wide purchases can be attributed automatically.
    const queriedValues = field === 'warehouse_id' ? [...new Set([...values, ...prior.map(row=>Number(row.warehouse_id)).filter(positiveInt)])] : values;
    const result = await db.query(`SELECT ${column} AS value, name, is_active FROM ${table} WHERE ${column} = ANY($1::${column === 'id' ? 'int' : 'text'}[])`, [queriedValues]);
    if (field === 'warehouse_id') warehouses = result.rows;
    for (const value of values) {
      if (!result.rows.some(row => String(row.value) === String(value) && (row.is_active || prior.some(item => String(item[field]) === String(value))))) invalid('مدل، انبار یا نوع کانفیگ انتخاب‌شده معتبر نیست.');
    }
  }
  const internal = id => isInternalWarehouse(warehouses.find(row => String(row.value) === String(id))?.name);
  const priorHasLegacyPurchases = previous && !hasItemPurchases(previous) && legacyPurchases(previous).length > 0;
  if (priorHasLegacyPurchases && prior.filter(row=>internal(row.warehouse_id)).length !== 1 && !details.legacyPurchaseAck) {
    invalid('شماره خریدهای قبلی ارتباط مشخصی با مدل‌ها ندارند؛ ابتدا اطلاعات قبلی را بررسی و تأیید کنید.');
  }
  for (const [index, row] of details.items.entries()) {
    const prefix = 'سرور ' + (index + 1) + ': ';
    if (internal(row.warehouse_id)) {
      if (!row.purchase_entries.length) invalid(prefix + 'برای انبار داخلی ثبت شماره خرید الزامی است.');
    } else {
      if (row.purchase_entries.length) invalid(prefix + 'شماره خرید فقط برای انبار داخلی قابل ثبت است.');
      if (!row.warranty) invalid(prefix + 'انتخاب گارانتی الزامی است.');
    }
  }
  const values = [...new Set(details.items.flatMap(row => [row.warranty,...row.purchase_entries.map(p=>p.warranty)]).filter(Boolean))];
  const previousValues = previous ? new Set([text(previous.warranty),...prior.flatMap(row=>[text(row.warranty), ...(Array.isArray(row.purchase_entries) ? row.purchase_entries.map(p=>text(p.warranty)) : [])])].filter(Boolean)) : new Set();
  if (values.length) {
    const result = await db.query('SELECT id::text AS value, name, is_active FROM warranties WHERE id::text = ANY($1::text[]) OR name = ANY($1::text[])', [values]);
    for (const value of values) {
      if (!result.rows.some(row => (row.value === value || row.name === value) && row.is_active) && !previousValues.has(value)) invalid('گارانتی انتخاب‌شده معتبر نیست.');
    }
  }
}
module.exports = { OrderDetailsError, normalizeOrderDetails, orderItems, validateOrderLookups, hasItemPurchases, legacyPurchases };
