const {chromium}=require('playwright');
const {existsSync,readFileSync}=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {}),headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://portal.test/**',async route=>{
   const p=decodeURIComponent(new URL(route.request().url()).pathname);
   if(p.startsWith('/api/')) return route.fulfill({json:p==='/api/server-time'?{formatted_date:'1405/10/09 - 09:40'}:{}});
   const file=path.join(root,p==='/'?'index.html':p);
   if(!existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({path:file});
 });
 await page.goto('http://portal.test/');
 await page.evaluate(async()=>{
   currentUser={role:'admin',roles:['admin'],permissions:DEFAULT_ALL_PERMISSIONS};
   metadataStore={models:[{id:1,name:'DL380 Gen10 8SFF (Used)'},{id:2,name:'DL360 Gen10 8SFF (Used)'}],warehouses:[{id:1,name:'داخلی'},{id:2,name:'رودسر'}],config_types:[{name:'Base'},{name:'Config'}],warranties:[{id:1,name:'12 ماه'},{id:2,name:'18 ماه'},{id:3,name:'بدون گارانتی'}],sellers:[{id:1,name:'کمال برجیان'}],cities:[{id:1,name:'تهران'}]};
   warrantyLookup={'1':'12 ماه','2':'18 ماه','3':'بدون گارانتی'};
   for(const id of ['seller_id','edit_seller_id','city_id','edit_city_id']){
      const isSeller=id.includes('seller');
      updateLiveSelect(document.getElementById(id),[{value:'',label:'انتخاب...'}, {value:'1',label:isSeller?'کمال برجیان':'تهران'}]);
   }
   await openOrderModal();
 });
 const c=page.locator('#extra_order_items > .invoice-server-card');
 assert.equal(await c.count(),1);
 assert.equal(await c.first().locator('[data-purchases-panel]').isVisible(),false);
 await page.locator('#seller_id').selectOption('1');
 await page.locator('#invoice_number').fill('50437');
 await page.locator('#buyer_name').fill('نمونه مشتری');
 await page.locator('#city_id').selectOption('1');
 async function fillCard(card,model,quantity,warehouse,config='Base'){
   await card.locator('[data-item-field="device_model"]').selectOption(String(model));
   await card.locator('[data-item-field="quantity"]').fill(String(quantity));
   await card.locator('[data-item-field="config_type"]').selectOption(config);
   await card.locator('[data-item-field="warehouse_id"]').selectOption(String(warehouse));
 }
 await fillCard(c.first(),1,6,1);
 assert.equal(await c.first().locator('[data-purchases-panel]').isVisible(),true);
 assert.equal(await c.first().locator('[data-purchase-number]').getAttribute('required'),'');
 assert.equal(await c.first().locator('[data-purchase-quantity]').isVisible(),false);
 await c.first().locator('[data-purchase-number]').fill('۸۹۹۲');
 assert.equal(await c.first().locator('[data-purchase-number]').inputValue(),'8992');
 await c.first().locator('[data-purchase-warranty]').selectOption('1');
 await c.first().locator('[data-add-purchase]').click();
 assert.equal(await c.first().locator('[data-purchase-quantity]').first().isVisible(),true);
 assert.equal(await c.first().locator('[data-purchase-quantity]').first().getAttribute('required'),'');
 await c.first().locator('[data-purchase-quantity]').nth(0).fill('3');
 await c.first().locator('[data-purchase-quantity]').nth(1).fill('3');
 await c.first().locator('[data-purchase-number]').nth(1).fill('8993');
 await c.first().locator('[data-purchase-warranty]').nth(1).selectOption('2');
 await page.locator('#orderModal .invoice-add-server').click();
 await fillCard(c.nth(1),2,4,2,'Config');
 assert.equal(await c.nth(1).locator('[data-purchases-panel]').isVisible(),false);
 assert.equal(await c.nth(1).locator('[data-purchase-number]').isDisabled(),true);
 await c.nth(1).locator('[data-item-warranty]').selectOption('3');
 assert.equal(await page.evaluate(()=>document.getElementById('orderForm').checkValidity()),true);
 const payload=await page.evaluate(()=>readOrderDetails(''));
 assert.equal(payload.quantity,10);
 assert.equal(payload.order_items[0].purchase_entries[1].warranty,'2');
 assert.deepEqual(payload.order_items[1].purchase_entries,[]);
 assert.equal(payload.order_items[1].warranty,'3');
 // Verify scroller and fixed footer at desktop and mobile screen sizes.
 const body=page.locator('#orderModal .portal-modal-body');
 const dims=await body.evaluate(el=>({client:el.clientHeight,scroll:el.scrollHeight,overflow:getComputedStyle(el).overflowY}));
 assert.equal(dims.overflow,'auto'); assert.ok(dims.scroll>dims.client);
 const cardBounds=await c.first().boundingBox();
 for (const field of await c.first().locator('input:visible, select:visible').all()) {
   const bounds=await field.boundingBox();
   assert.ok(bounds.x>=cardBounds.x && bounds.x+bounds.width<=cardBounds.x+cardBounds.width+1);
 }
 await body.evaluate(el=>el.scrollTop=0);
 if (process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'portal-editor-desktop.png')});
 await page.locator('#seller_description').fill('توضیحات نمونه');
 assert.ok(await body.evaluate(el=>el.scrollTop>0));
 const footer=page.locator('#orderModal .invoice-form-footer');
 const f=await footer.boundingBox(); assert.ok(f.y+f.height<=900);
 await page.setViewportSize({width:390,height:740});
 await body.evaluate(el=>el.scrollTop=0);
 if (process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'portal-editor-mobile.png')});
 const mobile=await body.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight}));
 assert.ok(mobile.scroll<=mobile.client+1,JSON.stringify(mobile));
 assert.ok(mobile.scrollHeight>mobile.height);
 // Edit existing structured invoice, preserving purchase association.
 await page.evaluate(p=>{
   document.getElementById('orderModal').style.display='none';
   allOrdersData=[{id:9,invoice_number:'50437',seller_id:1,city_id:1,buyer_name:'نمونه مشتری',...p}];
   document.getElementById('edit_order_id').value='9';
   openEditOrderModal();
 },payload);
 assert.equal(await page.locator('#edit_extra_order_items .invoice-server-card').count(),2);
 const edited=await page.evaluate(()=>readOrderDetails('edit_'));
 assert.deepEqual(edited.order_items,payload.order_items);
 await page.locator('#edit_extra_order_items [data-item-field="warehouse_id"]').first().selectOption('2');
 assert.equal(await page.locator('#edit_extra_order_items [data-purchases-panel]').first().isVisible(),false);
 assert.equal(await page.locator('#edit_extra_order_items [data-purchase-number]').first().isDisabled(),true);
 assert.deepEqual((await page.evaluate(()=>readOrderDetails('edit_'))).order_items[0].purchase_entries,[]);
 // Legacy: two internal rows are deliberately not guessed.
 await page.evaluate(()=>{
   closeEditOrderModal();
   allOrdersData=[{id:9,invoice_number:'50437',seller_id:1,city_id:1,buyer_name:'نمونه',warranty:'1',order_item_details:[
     {device_model:1,model_name:'DL380',quantity:3,config_type:'Base',warehouse_id:1,warehouse_name:'داخلی'},
     {device_model:2,model_name:'DL360',quantity:3,config_type:'Base',warehouse_id:1,warehouse_name:'داخلی'}],
      purchase_entries:[{number:'8992',quantity:3},{number:'8993',quantity:3}]}];
   document.getElementById('edit_order_id').value='9'; openEditOrderModal();
 });
 assert.equal(await page.locator('#edit_legacy_purchase_notice').isVisible(),true);
 assert.equal(await page.locator('#edit_extra_order_items [data-purchase-number]').first().inputValue(),'');
 assert.equal(await page.evaluate(()=>document.getElementById('editOrderForm').checkValidity()),false);
 assert.deepEqual(errors,[]);
 console.log('PASS browser: desktop/mobile scrolling, purchase visibility, quantities and per-purchase warranty, round-trip edit, ambiguous legacy notice. No page JS errors.');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
