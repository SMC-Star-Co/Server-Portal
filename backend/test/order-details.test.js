'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrderDetails, OrderDetailsError, validateOrderLookups, hasItemPurchases } = require('../src/order-details');
const p = (number, quantity=null, warranty='1') => ({number,quantity,warranty});
const internal = {device_model:3,quantity:6,config_type:'Base',warehouse_id:1,purchase_entries:[p('8992',3),p('8993',3,'2')]};
const stock = {device_model:5,quantity:4,config_type:'Config',warehouse_id:2,warranty:'3',purchase_entries:[]};
const db = {
  async query(sql,[values]) {
    if (sql.includes('FROM warranties')) return {rows:['1','2','3'].filter(v=>values.includes(v)).map(value=>({value,name:value+' ماه',is_active:true}))};
    if (sql.includes('FROM warehouses')) return {rows:values.filter(v=>[1,2].includes(v)).map(value=>({value,name:value===1?'داخلی':'رودسر',is_active:true}))};
    return {rows:values.map(value=>({value,name:String(value),is_active:value!==99}))};
  }
};
const normal = rows => normalizeOrderDetails({order_items:rows});
test('model rows keep independent purchase references and warranties, with scalar compatibility', async () => {
  const result = normalizeOrderDetails({order_items:[internal,stock],quantity:999,device_model:999,purchase_number:'bad'});
  assert.equal(result.quantity,10);
  assert.equal(result.first.device_model,3);
  assert.equal(result.items[0].purchase_entries[1].warranty,'2');
  assert.equal(result.items[0].warranty,'');
  assert.equal(result.items[1].warranty,'3');
  assert.deepEqual(result.items[1].purchase_entries,[]);
  assert.equal(result.purchaseNumber,'8992');
  assert.equal(result.purchases[1].item_index,0);
  assert.equal(result.legacyWarranty,'1');
  await validateOrderLookups(db,result);
});
test('single internal purchase accepts no quantity and carries its warranty', async () => {
  const result=normal([{...internal,purchase_entries:[p('K۸۹۹۲',null,'2')]}]);
  assert.deepEqual(result.items[0].purchase_entries,[p('8992',null,'2')]);
  assert.equal(result.items[0].warranty,'2');
  await validateOrderLookups(db,result);
});
test('warehouse internal requires a purchase; non-internal rejects purchase and requires warranty', async () => {
  for(const row of [{...internal,purchase_entries:[],warranty:'1'},{...stock,purchase_entries:[p('311')]},{...stock,warranty:''}]) {
    await assert.rejects(()=>validateOrderLookups(db,normal([row])),OrderDetailsError);
  }
});
test('multi-purchase quantity and warranty are required and bounded by the specific model',()=>{
  for(const purchases of [[p('10'),p('11',1)],[p('10',0),p('11',1)],[p('10',1.5),p('11',1)],[p('10',6),p('11',1)],[p('0010',1),p('۱۰',2)],[p('',1)],[p('10',1,''),p('11',1)]]) {
    assert.throws(()=>normal([{...internal,purchase_entries:purchases},stock]),OrderDetailsError);
  }
  assert.doesNotThrow(()=>normal([{...internal,purchase_entries:[p('10',2),p('11',3)]}]));
});
test('one purchase can contain different server models, but cannot repeat within one model', async ()=>{
  const result=normal([{...internal,purchase_entries:[p('8992')]},{...internal,device_model:5,purchase_entries:[p('8992',null,'2')]}]);
  assert.equal(result.purchases.length,2);
  assert.deepEqual(result.purchases.map(p=>p.item_index),[0,1]);
  await validateOrderLookups(db,result);
});
test('stale forms and invalid row data are rejected, not silently overwritten',()=>{
  for (const order_items of [[],null,[{...internal,quantity:0}],[{...internal,quantity:1.5}],[{...internal,warehouse_id:null}],[{...internal,purchase_entries:undefined}]]) {
    assert.throws(()=>normalizeOrderDetails({order_items}),OrderDetailsError);
  }
  assert.throws(()=>normalizeOrderDetails({...stock,order_items:undefined}),OrderDetailsError);
});
test('legacy single internal purchase can be assigned; ambiguous legacy purchases need review',async()=>{
  const prior={order_items:[{device_model:3,quantity:6,config_type:'Base',warehouse_id:1},{device_model:5,quantity:4,config_type:'Config',warehouse_id:1}],purchase_entries:[p('8992',3)],warranty:'1'};
  assert.equal(hasItemPurchases(prior),false);
  await assert.rejects(()=>validateOrderLookups(db,normal([internal,stock]),prior),/ارتباط مشخصی/);
  await validateOrderLookups(db,normalizeOrderDetails({order_items:[internal,stock],legacy_purchase_ack:true}),prior);
  await validateOrderLookups(db,normal([internal,stock]),{...prior,order_items:[prior.order_items[0],{...prior.order_items[1],warehouse_id:2}]});
});
test('new warranty and lookup values must be valid; historical inactive/existing values remain editable',async()=>{
  await assert.rejects(()=>validateOrderLookups(db,normal([{...stock,warranty:'999'}])),/گارانتی/);
  await assert.rejects(()=>validateOrderLookups(db,normal([{...stock,device_model:99}])),OrderDetailsError);
  await validateOrderLookups(db,normal([{...stock,device_model:99,warranty:'999'}]),{order_items:[{...stock,device_model:99,warranty:'999'}]});
});
