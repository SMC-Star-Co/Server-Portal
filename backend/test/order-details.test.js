'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrderDetails, OrderDetailsError, validateOrderLookups } = require('../src/order-details');
const first = {device_model: 3, quantity: 6, config_type:'Base', warehouse_id:1};
const second = {device_model: 5, quantity: 6, config_type:'Config', warehouse_id:2};
const multi = {order_items:[first,second],purchase_entries:[{number:'8992',quantity:6},{number:'8993',quantity:6}]};
test('legacy purchase and model preserve fields without quantity requirement', () => {
  const result = normalizeOrderDetails({...first,purchase_number:'K8992'});
  assert.equal(result.quantity,6);
  assert.deepEqual(result.items,[first]);
  assert.deepEqual(result.purchases,[{number:'8992',quantity:null}]);
});
test('multi-model order uses first model, sum and actual per-row quantities', () => {
  const result = normalizeOrderDetails({...multi,quantity:999,device_model:999});
  assert.deepEqual(result.first,first);
  assert.equal(result.quantity,12);
  assert.deepEqual(result.items,[first,second]);
  assert.deepEqual(result.purchases,multi.purchase_entries);
});
test('partial purchases and single purchase without quantity are supported', () => {
  assert.equal(normalizeOrderDetails({...multi,purchase_entries:[{number:'10',quantity:2},{number:'11',quantity:3}]}).purchases.length,2);
  assert.deepEqual(normalizeOrderDetails({...first,purchase_entries:[{number:'10'}]}).purchases,[{number:'10',quantity:null}]);
});
test('malformed purchase quantities, duplicates, and excessive total are rejected', () => {
  for (const purchases of [[{number:'10'},{number:'11',quantity:1}],[{number:'10',quantity:0},{number:'11',quantity:1}],[{number:'10',quantity:1.5},{number:'11',quantity:1}],[{number:'10',quantity:6},{number:'11',quantity:7}],[{number:'0010',quantity:1},{number:'۱۰',quantity:2}],[{number:'',quantity:1}]]) {
    assert.throws(()=>normalizeOrderDetails({...multi,purchase_entries:purchases}),OrderDetailsError);
  }
});
test('invalid items and stale client edits are rejected', () => {
  for (const order_items of [[],null,[{...first,quantity:0}],[{...first,quantity:1.5}],[{...first,warehouse_id:null}]]) {
    assert.throws(()=>normalizeOrderDetails({...multi,order_items}),OrderDetailsError);
  }
  assert.throws(()=>normalizeOrderDetails(first,{order_items:[first,second]}),OrderDetailsError);
  assert.throws(()=>normalizeOrderDetails(first,{purchase_entries:multi.purchase_entries}),OrderDetailsError);
});
test('lookup validation checks every row and accepts previously used inactive lookups', async () => {
  const details=normalizeOrderDetails(multi);
  const db={query:async(sql,[values])=>({rows:values.map(value=>({value,is_active:value!==5}))})};
  await assert.rejects(()=>validateOrderLookups(db,details),OrderDetailsError);
  await validateOrderLookups(db,details,{order_items:[first,second]});
});
