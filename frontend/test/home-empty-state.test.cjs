const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');

const root=join(__dirname,'..','..');
const app=readFileSync(join(root,'frontend/assets/js/app.js'),'utf8');
const css=readFileSync(join(root,'frontend/assets/css/app.css'),'utf8');

const begin=app.indexOf('function getHomeEmptyState(');
const end=app.indexOf('\n        function renderOrders()',begin);
assert.ok(begin>=0 && end>begin,'Home empty state logic is missing');
const getHomeEmptyState=new Function(app.slice(begin,end)+'\nreturn getHomeEmptyState;')();

test('new month with no invoices shows a reassuring message and archive reference',()=>{
  const result=getHomeEmptyState(false,false,false);
  assert.match(result.title,/ماه جاری ثبت نشده/);
  assert.match(result.description,/بایگانی/);
  assert.equal(result.icon,'calendar');
  assert.notEqual(result.title,'موردی برای نمایش پیدا نشد');
});
test('no-result search message appears only when an actual search is active',()=>{
  const searched=getHomeEmptyState(true,false,false);
  assert.equal(searched.title,'موردی برای نمایش پیدا نشد');
  assert.match(searched.description,/جستجو/);
  assert.equal(getHomeEmptyState(true,true,true).title,searched.title);
  for(const args of [[false,false,false],[false,false,true],[false,true,true],[false,true,false]]){
    assert.notEqual(getHomeEmptyState(...args).title,searched.title);
  }
});
test('status filter with no results is clearly differentiated',()=>{
  const result=getHomeEmptyState(false,true,true);
  assert.match(result.title,/وضعیت انتخاب‌شده/);
  assert.match(result.description,/فیلتر وضعیت/);
});
test('new-month message takes precedence over a selected status filter',()=>{
  const result=getHomeEmptyState(false,false,true);
  assert.match(result.title,/ماه جاری/);
  assert.match(result.description,/بایگانی/);
});
test('current-month filtering remains intact; historical invoices stay in archive',()=>{
  assert.ok(app.includes('const monthOk = currentMonth && getOrderDatePart(order).startsWith('));
  assert.ok(app.includes('return monthOk && statusOk && searchOk;'));
  assert.ok(app.includes('const hasMonthOrders = allOrdersData.some(order =>'));
  assert.ok(app.includes('Boolean(normalizeText(searchQuery).trim())'));
  assert.ok(app.includes("if (activePage === 'archive') renderArchive();"));
});
test('home message panels use the full invoice card width',()=>{
  const rule=css.match(/#homePage #groupedTableContainer > \.empty-state\s*\{([^}]+)\}/);
  assert.ok(rule,'home full-width empty-state rule must exist');
  assert.match(rule[1],/width:\s*100%/);
  assert.match(rule[1],/max-width:\s*none/);
  assert.match(rule[1],/box-sizing:\s*border-box/);
  assert.match(css,/\.date-group-card\s*\{[^}]*width:\s*100%/);
});
