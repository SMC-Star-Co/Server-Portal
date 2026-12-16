const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const root=join(__dirname,'..','..');
const app=readFileSync(join(root,'frontend/assets/js/app.js'),'utf8');
const permissions=readFileSync(join(root,'backend/src/security/permissions.js'),'utf8');

test('technician report no longer renders methodology or coverage note',()=>{
  assert.equal(app.includes('مبنای گزارش تاریخ فعالیت ثبت‌شده است.'),false);
  assert.equal(app.includes('سوابق فاقد ثبت‌کننده یا رویداد قابل انتساب'),false);
  assert.equal(app.includes('technician-report-note'),false);
});
test('technician report no longer advertises metric-based sorting',()=>{
  assert.equal(app.includes('مرتب‌شده بر اساس تعداد سریال، سپس تعداد فاکتور'),false);
});
test('report renderer uses the API technician sequence without client-side sorting',()=>{
  assert.match(app,/const rows=data\.technicians, summary=data\.summary\|\|\{\};/);
  assert.match(app,/const rowHtml=rows\.map\(/);
  assert.equal(app.includes('rows.sort('),false);
});
test('admin defaults enable both technician report menu and report access',()=>{
  assert.match(permissions,/admin:\s*\{\s*\.\.\.ALL_PERMISSIONS\s*\}/);
  assert.equal(app.includes("DEFAULT_ALL_PERMISSIONS['menus.technician_reports'] = false"),false);
  assert.equal(app.includes("DEFAULT_ALL_PERMISSIONS['reports.technicians'] = false"),false);
});
