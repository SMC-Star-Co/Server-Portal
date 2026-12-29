const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const slice=(name,next)=>js.slice(js.indexOf('        function '+name+'('),js.indexOf('        function '+next+'('));
const context=vm.createContext({lookupMetadataName:(_,v)=>String(v),highlightSearchText:x=>x,escapeAttr:x=>String(x),escapeHtml:x=>String(x)});
vm.runInContext(slice('orderItemRows','selectOrderValue')+slice('renderOrderModelCell','showOrderModels')+slice('orderItemSummary','showExtraInfo'),context);
const legacy={id:9,model_name:'DL380',device_model:1,quantity:4,warehouse_name:'داخلی',purchase_number:'K8992'};
const multi={...legacy,order_item_details:[{device_model:1,model_name:'DL380',quantity:2,warehouse_name:'داخلی'},{device_model:2,model_name:'DL360',quantity:2}]};
test('legacy model plain, multiple models show clickable first name only',()=>{
  assert.equal(context.renderOrderModelCell(legacy),'DL380');
  const result=context.renderOrderModelCell(multi);
  assert.match(result,/showOrderModels/);
  assert.match(result,/>DL380<\/button>/);
  assert.doesNotMatch(result,/DL360/);
});
test('legacy and structured purchase references keep invoice clickable',()=>{
  assert.equal(context.orderPurchaseRows(legacy)[0].number,'8992');
  assert.equal(context.orderHasExtraInfo({warehouse_name:'other',purchase_entries:[{number:'8992',quantity:2}]}),true);
});
test('create and edit forms offer multiple rows, purchase quantity starts disabled',()=>{
  for(const prefix of ['','edit_']) {
    assert.ok(html.includes('id="'+prefix+'extra_order_items"'));
    assert.ok(html.includes('id="'+prefix+'extra_purchase_entries"'));
    assert.match(html,new RegExp('id="'+prefix+'purchase_quantity"[^>]*disabled'));
  }
  assert.equal((js.match(/\$\{renderOrderModelCell\(order\)\}/g)||[]).length,2);
});
