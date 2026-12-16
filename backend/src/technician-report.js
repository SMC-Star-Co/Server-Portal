// Technician reporting uses recorded activity dates, never invoice creation dates.
const TECH_ACTIONS=['order.serials_updated','order.status_changed','order.technical_note_created','order.technical_note_updated','order.technical_note_deleted','order.technicians_updated'];
const ACTOR_ACTIONS=new Set(TECH_ACTIONS.filter(a=>a!=='order.technicians_updated'));
function serialValues(value){
  return [...new Set(String(value||'').split(',').map(s=>s.trim().toUpperCase()).filter(Boolean))];
}
function addedSerials(before,after){
  const previous=new Set(serialValues(before));
  return serialValues(after).filter(s=>!previous.has(s));
}
function readAddedSerials(details={}){
  if(Array.isArray(details.serials_added))return serialValues(details.serials_added.join(','));
  return serialValues((Array.isArray(details.lines)?details.lines:[]).filter(s=>typeof s==='string'&&s.startsWith('سریال ثبت‌شده: ')).map(s=>s.slice('سریال ثبت‌شده: '.length)).join(','));
}
function readAssignedNames(details={}){
  if(Array.isArray(details.technicians_after))return details.technicians_after.filter(s=>typeof s==='string').map(s=>s.trim()).filter(Boolean);
  const line=(Array.isArray(details.lines)?details.lines:[]).find(s=>typeof s==='string'&&s.startsWith('بعد: '));
  const names=line?line.slice('بعد: '.length):'';
  return names==='بدون تکنسین فعال'?[]:names.split('،').map(s=>s.trim()).filter(Boolean);
}
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}\/\d{2}\/\d{2}$/.test(value))return false;
  const [year,month,day]=value.split('/').map(Number);
  return year>=1200&&year<=1600&&month>=1&&month<=12&&day>=1&&day<=(month<=6?31:30);
}
function buildTechnicianReport(users,logs){
  const rows=new Map(),names=new Map();
  for(const u of users){
    const id=String(u.id),name=String(u.full_name||u.username||id);
    rows.set(id,{id:u.id,full_name:name,is_active:Boolean(u.is_active),serials:new Set(),invoices:new Set()});
    if(!names.has(name))names.set(name,[]);
    names.get(name).push(id);
  }
  const globalSerials=new Set(),globalInvoices=new Set();
  let legacySerialEvents=0,unresolvedAssignments=0;
  for(const log of logs){
    if(!log.entity_id)continue; // Stable order ID prevents collisions between years.
    const key=String(log.entity_id),details=log.details&&typeof log.details==='object'?log.details:{};
    const actor=rows.get(String(log.user_id));
    if(actor&&ACTOR_ACTIONS.has(log.action_type)){
      actor.invoices.add(key);globalInvoices.add(key);
      if(log.action_type==='order.serials_updated'){
        if(!Array.isArray(details.serials_added))legacySerialEvents++;
        for(const serial of readAddedSerials(details)){
          const pair=JSON.stringify([key,serial]);actor.serials.add(pair);globalSerials.add(pair);
        }
      }
    }
    if(log.action_type==='order.technicians_updated'){
      for(const name of new Set(readAssignedNames(details))){
        const ids=names.get(name)||[];
        if(ids.length!==1){unresolvedAssignments++;continue;}
        rows.get(ids[0]).invoices.add(key);globalInvoices.add(key);
      }
    }
  }
  // Preserve the display_order supplied by the technician list query.
  const technicians=[...rows.values()].map(r=>({id:r.id,full_name:r.full_name,is_active:r.is_active,serial_count:r.serials.size,invoice_count:r.invoices.size}));
  return {technicians,summary:{active_technicians:technicians.filter(r=>r.serial_count||r.invoice_count).length,
    unique_serials:globalSerials.size,unique_invoices:globalInvoices.size,technician_count:technicians.length},
    coverage:{legacy_serial_events:legacySerialEvents,unresolved_assignments:unresolvedAssignments}};
}
function registerTechnicianReport(fastify,{pool,requirePermission}){
  fastify.get('/api/reports/technicians',async(request,reply)=>{
    if(!requirePermission(request,reply,'reports.technicians'))return;
    const {start,end}=request.query||{};
    if(!validDate(start)||!validDate(end)||start>end)return reply.code(400).send({error:'بازه تاریخ گزارش معتبر نیست.'});
    try{
      const result=await pool.query("SELECT id,username,full_name,is_active,display_order FROM app_users WHERE role='technician' OR COALESCE(roles,jsonb_build_array(role)) ? 'technician' ORDER BY display_order ASC, full_name ASC, id ASC");
      const logs=await pool.query("SELECT user_id,entity_id,action_type,details FROM activity_logs WHERE entity_type='order' AND action_type=ANY($1::text[]) AND created_at_jalali >= $2 AND created_at_jalali < $3 ORDER BY id",[TECH_ACTIONS,start,end+'~']);
      return buildTechnicianReport(result.rows,logs.rows);
    }catch(err){
      request.log?.error?.(err);
      return reply.code(500).send({error:'دریافت گزارش فعالیت تکنسین‌ها ناموفق بود.'});
    }
  });
}
module.exports={registerTechnicianReport,buildTechnicianReport,addedSerials,readAddedSerials,validDate};
