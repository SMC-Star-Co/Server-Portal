const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../assets/css/app.css'),'utf8');
const slice=(name,next)=>js.slice(js.indexOf('        function '+name+'('),js.indexOf('        function '+next+'('));
const context=vm.createContext({lookupMetadataName:(_,v)=>String(v),highlightSearchText:x=>x,escapeAttr:x=>String(x),escapeHtml:x=>String(x),formatWarrantyValue:x=>String(x||'-'),formatPurchaseNumber:x=>'K'+String(x)});
vm.runInContext(slice('orderItemRows','selectOrderValue')+slice('renderOrderModelCell','showOrderModels')+slice('orderItemSummary','showExtraInfo'),context);
const legacy={id:9,model_name:'DL380',device_model:1,quantity:4,warehouse_name:'داخلی',purchase_number:'K8992',warranty:'1'};
const multi={...legacy,order_item_details:[{device_model:1,model_name:'DL380',quantity:2,warehouse_name:'داخلی'},{device_model:2,model_name:'DL360',quantity:2,warehouse_name:'رودسر'}]};
test('legacy model plain, multiple models show clickable first name only',()=>{
  assert.equal(context.renderOrderModelCell(legacy),'DL380');
  const result=context.renderOrderModelCell(multi);
  assert.match(result,/showOrderModels/);
  assert.match(result,/>DL380<\/button>/);
  assert.doesNotMatch(result,/DL360/);
});
test('legacy purchases only mapped when one internal model is unambiguous',()=>{
  assert.equal(context.orderPurchaseRows(legacy)[0].number,'8992');
  assert.equal(context.prepareOrderItemEdit(legacy).rows[0].purchase_entries[0].warranty,'1');
  assert.equal(context.prepareOrderItemEdit(multi).rows[0].purchase_entries[0].number,'8992');
  const ambiguous={...multi,order_item_details:multi.order_item_details.map(row=>({...row,warehouse_name:'داخلی'}))};
  const prepared=context.prepareOrderItemEdit(ambiguous);
  assert.equal(prepared.unassigned[0].number,'8992');
  assert.ok(prepared.rows.every(row=>row.purchase_entries.length===0));
});
test('structured information shows individual server purchase and warranty data',()=>{
  const order={...multi,warranty:'1',order_item_details:[
    {...multi.order_item_details[0],purchase_entries:[{number:'8992',quantity:1,warranty:'1'},{number:'8993',quantity:1,warranty:'2'}]},
    {...multi.order_item_details[1],warranty:'3',purchase_entries:[]}
  ]};
  assert.equal(context.orderPurchaseRows(order)[1].model_name,'DL380');
  assert.equal(context.orderHasExtraInfo(order),true);
  assert.match(context.renderServerPurchaseInfo(order),/K8993/);
  assert.match(context.renderServerPurchaseInfo(order),/گارانتی: 2/);
});
test('both forms use the same card renderer after city, with scrollable body and independent footer',()=>{
  for(const prefix of ['','edit_']) {
    const city=html.indexOf('id="'+prefix+'city_id"');
    const cards=html.indexOf('id="'+prefix+'extra_order_items"',city);
    assert.ok(city>=0 && cards>city);
    assert.ok(html.slice(city,cards).includes('invoice-servers-section'));
    assert.ok(html.includes('id="'+prefix+'legacy_purchase_notice"'));
  }
  assert.equal((html.match(/class="portal-modal-footer invoice-form-footer"/g)||[]).length,2);
  assert.match(css,/#orderModal \.portal-modal-body, #editOrderModal \.portal-modal-body\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto;/s);
  assert.match(js,/panel\.hidden = !internal/);
  assert.match(js,/qty\.required = internal && multi/);
  assert.equal((js.match(/\$\{renderOrderModelCell\(order\)\}/g)||[]).length,2);
});
