'use strict';

const MAX_ROWS = 100;
const MAX_QUANTITY = 2147483647;
class OrderDetailsError extends Error {}
const invalid = message => { throw new OrderDetailsError(message); };
const positiveInt = value => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) && Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= MAX_QUANTITY;
const normalizeNumber = value => String(value ?? '').trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/^K/i, '');

function orderItems(order = {}) {
  if (Array.isArray(order.order_items) && order.order_items.length) return order.order_items;
  return [{ device_model: order.device_model, quantity: order.quantity, config_type: order.config_type, warehouse_id: order.warehouse_id }];
}

function normalizeOrderDetails(body, previous = null) {
  // Older clients must not silently overwrite structured data.
  const suppliedItems = body.order_items !== undefined;
  if (!suppliedItems && previous?.order_items?.length > 1) invalid('برای ویرایش فاکتور چندردیفی، صفحه را به‌روز کنید.');
  const rawItems = suppliedItems ? body.order_items : orderItems(body);
  if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > MAX_ROWS) invalid('حداقل یک ردیف کالا وارد کنید.');
  const items = rawItems.map(row => {
    if (!row || !positiveInt(row.device_model) || !positiveInt(row.quantity) || !positiveInt(row.warehouse_id) || typeof row.config_type !== 'string' || !row.config_type.trim()) invalid('مدل، تعداد صحیح، کانفیگ و انبار هر ردیف الزامی است.');
    return { device_model: Number(row.device_model), quantity: Number(row.quantity), config_type: row.config_type.trim(), warehouse_id: Number(row.warehouse_id) };
  });
  const quantity = items.reduce((sum, row) => sum + row.quantity, 0);
  if (quantity > MAX_QUANTITY) invalid('تعداد کل دستگاه‌ها معتبر نیست.');
  const suppliedPurchases = body.purchase_entries !== undefined;
  if (!suppliedPurchases && previous?.purchase_entries?.length > 1) invalid('برای ویرایش چند شماره خرید، صفحه را به‌روز کنید.');
  const legacyNumber = normalizeNumber(body.purchase_number);
  const rawPurchases = suppliedPurchases ? body.purchase_entries : legacyNumber ? [{ number: legacyNumber }] : [];
  if (!Array.isArray(rawPurchases) || rawPurchases.length > MAX_ROWS) invalid('شماره‌های خرید معتبر نیستند.');
  const seen = new Set();
  const purchases = rawPurchases.map(row => {
    const number = normalizeNumber(row?.number);
    if (!/^\d{1,100}$/.test(number)) invalid('شماره خرید باید عددی باشد.');
    const key = number.replace(/^0+(?=\d)/, '');
    if (seen.has(key)) invalid('شماره خرید تکراری است.');
    seen.add(key);
    if (rawPurchases.length > 1 && !positiveInt(row?.quantity)) invalid('تعداد دستگاه برای هر شماره خرید الزامی است.');
    return { number, quantity: rawPurchases.length > 1 ? Number(row.quantity) : null };
  });
  if (purchases.reduce((sum, row) => sum + (row.quantity || 0), 0) > quantity) invalid('مجموع تعداد خریدها نباید از تعداد کل دستگاه‌ها بیشتر باشد.');
  return { items, purchases, quantity, first: items[0], purchaseNumber: purchases[0]?.number || '' };
}

async function validateOrderLookups(db, details, previous = null) {
  const prior = previous ? orderItems(previous) : [];
  for (const [field, table, column] of [['device_model', 'device_models', 'id'], ['warehouse_id', 'warehouses', 'id'], ['config_type', 'config_types', 'name']]) {
    const values = [...new Set(details.items.map(row => row[field]))];
    const result = await db.query(`SELECT ${column} AS value, is_active FROM ${table} WHERE ${column} = ANY($1::${column === 'id' ? 'int' : 'text'}[])`, [values]);
    for (const value of values) {
      if (!result.rows.some(row => String(row.value) === String(value) && (row.is_active || prior.some(item => String(item[field]) === String(value))))) invalid('مدل، انبار یا نوع کانفیگ انتخاب‌شده معتبر نیست.');
    }
  }
}
module.exports = { OrderDetailsError, normalizeOrderDetails, orderItems, validateOrderLookups };
