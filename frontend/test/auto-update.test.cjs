const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const root=join(__dirname,'..','..');
const read=p=>readFileSync(join(root,p),'utf8');
const source=read('frontend/assets/js/auto-update.js');
const html=read('frontend/index.html');
const nginx=read('nginx/default.conf');
const app=read('frontend/assets/js/app.js');

function browser() {
  let serverVersion='a'.repeat(64),now=10000,reloads=0,modalOpen=false;
  const listeners={};
  let notice;
  const form={hidden:false,isConnected:true,getClientRects:()=>[{x:0}]};
  const doc={
    readyState:'complete',visibilityState:'visible',activeElement:null,
    body:{appendChild(node){node.isConnected=true;notice=node;}},
    createElement(){return {hidden:false,isConnected:false,setAttribute(){}};},
    addEventListener(name,fn){listeners[name]=fn;},
    querySelectorAll(selector){
      if(selector==='.modal-overlay')return modalOpen?[{isConnected:true,hidden:false,getClientRects:()=>[{}]}]:[];
      if(selector==='form')return [form];
      return [];
    },
    querySelector(){return null;}
  };
  const win={
    document:doc,
    fetch:async()=>({ok:true,json:async()=>({version:serverVersion})}),
    location:{reload(){reloads++;}},
    setInterval(){},
    addEventListener(){},
    getComputedStyle(){return {display:'block',visibility:'visible'};}
  };
  vm.runInNewContext(source,{window:win,Date:{now:()=>now},console,setTimeout,clearTimeout});
  return {
    win,doc,form,listeners,
    setVersion(x){serverVersion=x;},
    setClock(x){now=x;},
    setModal(open){modalOpen=open;},
    get reloads(){return reloads;},
    get notice(){return notice;}
  };
}

test('update is automatically applied to an idle browser tab',async()=>{
  const b=browser();
  await b.win.PortalAutoUpdate.checkNow(); // wait for baseline fetch
  b.setVersion('b'.repeat(64));
  await b.win.PortalAutoUpdate.checkNow();
  assert.equal(b.reloads,1);
  assert.equal(b.notice.hidden,true);
});

test('editing a modal defers refresh until the modal is closed',async()=>{
  const b=browser();
  await b.win.PortalAutoUpdate.checkNow();
  b.setModal(true);
  b.setVersion('c'.repeat(64));
  await b.win.PortalAutoUpdate.checkNow();
  assert.equal(b.reloads,0);
  assert.equal(b.notice.hidden,false);
  b.setModal(false);
  assert.equal(b.win.PortalAutoUpdate.applyUpdateIfSafe(),true);
  assert.equal(b.reloads,1);
});

test('an unsaved form prevents refresh even after focus moves elsewhere',async()=>{
  const b=browser();
  await b.win.PortalAutoUpdate.checkNow();
  const field={
    id:'invoice_number',matches:()=>true,closest:selector=>selector==='form'?b.form:null
  };
  b.listeners.input({target:field});
  b.doc.activeElement=null;
  b.setVersion('d'.repeat(64));
  await b.win.PortalAutoUpdate.checkNow();
  assert.equal(b.reloads,0);
  b.setClock(15000); // idle time is not enough if the form still contains a draft
  assert.equal(b.win.PortalAutoUpdate.applyUpdateIfSafe(),false);
  b.form.hidden=true;
  assert.equal(b.win.PortalAutoUpdate.applyUpdateIfSafe(),true);
  assert.equal(b.reloads,1);
});

test('trial box has been removed and automatic refresh remains enabled',()=>{
  assert.doesNotMatch(html,/id="developTestToast"/);
  assert.doesNotMatch(html,/توست Develop/);
  assert.match(html,/assets\/js\/auto-update\.js/);
  assert.ok(html.indexOf('assets/js/app.js') < html.indexOf('assets/js/auto-update.js'));
  assert.match(app,/event\.type === 'app\.version_changed'/);
  assert.match(app,/PortalAutoUpdate\?\.checkNow\(\)/);
  assert.doesNotMatch(read('frontend/assets/css/app.css'),/\.develop-test-toast/);
});

test('nginx reload does not replay old CSS, JS or HTML from browser cache',()=>{
  assert.match(nginx,/location = \/index\.html/);
  assert.match(nginx,/location \^~ \/assets\//);
  assert.match(nginx,/no-store, max-age=0/);
  assert.match(nginx,/no-cache, max-age=0, must-revalidate/);
});
