const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildTechnicianReport,addedSerials,readAddedSerials,registerTechnicianReport,validDate}=require('../src/technician-report');
const {USER_ROLES,normalizePermissions}=require('../src/security/permissions');
const users=[{id:1,full_name:'A',is_active:true},{id:2,full_name:'B',is_active:false},{id:3,full_name:'C',is_active:true}];
const log=(user_id,entity_id,action_type,details={})=>({user_id,entity_id,action_type,details});
test('structured serial additions ignore reordered and removed serials',()=>{
  assert.deepEqual(addedSerials('a,b','B,A,C,C'),['C']);
  assert.deepEqual(addedSerials('a,b','b'),[]);
  assert.deepEqual(readAddedSerials({lines:['سریال ثبت‌شده: A','سریال حذف‌شده: B','بعد: C']}),['A']);
});
test('technicians retain configured display order even when activity counts differ',()=>{
  const orderedUsers=[users[2],users[1],users[0]];
  const result=buildTechnicianReport(orderedUsers,[
    log(1,'10','order.serials_updated',{serials_added:['A','B','C']}),
    log(1,'11','order.status_changed'),
    log(1,'12','order.technical_note_created')
  ]);
  assert.deepEqual(result.technicians.map(r=>r.id),[3,2,1]);
  assert.deepEqual(result.technicians.map(r=>r.serial_count),[0,0,3]);
});
test('actual actor, unique order IDs, assigned technicians, zero rows and historical logs',()=>{
  const result=buildTechnicianReport(users,[
    log(1,'10','order.serials_updated',{serials_added:['A','B']}),
    log(1,'10','order.serials_updated',{lines:['سریال ثبت‌شده: A']}),
    log(1,'10','order.technical_note_created'),
    log(1,'11','order.status_changed'),
    log(99,'10','order.technicians_updated',{technicians_after:['A','B']}),
    log(99,'12','order.technicians_updated',{lines:['قبل: A','بعد: B']}),
    log(3,'13','order.serial_copied'),
    log(99,'14','order.serials_updated',{serials_added:['Z']}),
    log(99,'15','order.technicians_updated',{technicians_after:['Unknown']})
  ]);
  assert.deepEqual(result.technicians.map(r=>[r.id,r.serial_count,r.invoice_count]),[[1,2,2],[2,0,2],[3,0,0]]);
  assert.equal(result.summary.unique_serials,2);assert.equal(result.summary.unique_invoices,3);
  assert.equal(result.summary.active_technicians,2);
  assert.equal(result.coverage.legacy_serial_events,1);assert.equal(result.coverage.unresolved_assignments,1);
});
test('ambiguous names do not grant attribution',()=>{
  const result=buildTechnicianReport([...users,{id:4,full_name:'B'}],[log(99,'10','order.technicians_updated',{technicians_after:['B']})]);
  assert.equal(result.summary.unique_invoices,0);assert.equal(result.coverage.unresolved_assignments,1);
});
test('API gates access and filters inclusive date range with bound parameters',async()=>{
  let handler;const queries=[];
  registerTechnicianReport({get:(path,fn)=>{handler=fn;}},{pool:{query:async(sql,args)=>{queries.push({sql,args});return {rows:[]};}},requirePermission:(req,reply,code)=>{assert.equal(code,'reports.technicians');if(!req.allowed){reply.code(403).send({});return false;}return true;}});
  const reply=()=>({status:200,code(n){this.status=n;return this;},send(v){return v;}});
  const denied=reply();await handler({allowed:false},denied);assert.equal(denied.status,403);assert.equal(queries.length,0);
  const invalid=reply();await handler({allowed:true,query:{start:'1405/09/20',end:'1405/09/01'}},invalid);assert.equal(invalid.status,400);
  const result=await handler({allowed:true,query:{start:'1405/09/01',end:'1405/09/30'}},reply());
  assert.equal(result.summary.unique_invoices,0);
  assert.match(queries[0].sql,/display_order ASC, full_name ASC, id ASC/);
  assert.deepEqual(queries[1].args.slice(1),['1405/09/01','1405/09/30~']);
  assert.equal(validDate('1405/07/31'),false);
});

test('technician activity menu and report permissions default on for admins only',()=>{
  for(const {code} of USER_ROLES){
    const permissions=normalizePermissions(code,{});
    const expected=code==='admin';
    assert.equal(permissions['menus.technician_reports'],expected,code+' menu permission');
    assert.equal(permissions['reports.technicians'],expected,code+' report permission');
  }
  const explicitlyDisabled=normalizePermissions('admin',{
    'menus.technician_reports':false,
    'reports.technicians':false
  });
  assert.equal(explicitlyDisabled['menus.technician_reports'],false);
  assert.equal(explicitlyDisabled['reports.technicians'],false);
});
