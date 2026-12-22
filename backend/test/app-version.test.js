const test = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp, mkdir, writeFile, rm} = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const {readVersion, createAppVersionTracker} = require('../src/app-version');

async function fixture(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'portal-auto-version-'));
  try {
    await mkdir(path.join(root, 'assets', 'js'), {recursive:true});
    await mkdir(path.join(root, 'test'), {recursive:true});
    await writeFile(path.join(root, 'index.html'), '<html>v1</html>');
    await writeFile(path.join(root, 'assets/js/app.js'), 'const version = 1;');
    await writeFile(path.join(root, 'test/check.js'), 'not published');
    return await fn(root);
  } finally { await rm(root,{recursive:true,force:true}); }
}

test('runtime version reflects published content but not ignored regression tests', async () => {
  await fixture(async root => {
    const a=await readVersion(root);
    assert.match(a,/^[a-f0-9]{64}$/);
    await writeFile(path.join(root,'test/check.js'),'updated test');
    assert.equal(await readVersion(root),a);
    await writeFile(path.join(root,'assets/js/app.js'),'const version = 2;');
    const b=await readVersion(root);
    assert.notEqual(b,a);
    await writeFile(path.join(root,'index.html'),'<html>v2</html>');
    assert.notEqual(await readVersion(root),b);
  });
});

test('tracker sends one SSE invalidation only after changed frontend is stable',async()=>{
  await fixture(async root=>{
    let now=0;
    const broadcasts=[];
    const tracker=createAppVersionTracker({
      root, now:()=>now, settleMs:1200, intervalMs:60000,
      broadcast:type=>broadcasts.push(type),logger:{warn(){}}
    });
    try {
      const initial=await tracker.getVersion();
      assert.equal(initial,await readVersion(root));
      await writeFile(path.join(root,'index.html'),'<html>first pass</html>');
      now=100;
      assert.equal(await tracker.check(),initial);
      assert.deepEqual(broadcasts,[]);
      // An interrupted deployment can change assets again before stabilizing.
      await writeFile(path.join(root,'index.html'),'<html>final release</html>');
      now=200;
      assert.equal(await tracker.check(),initial);
      now=1300;
      assert.equal(await tracker.check(),initial);
      now=1501;
      const next=await tracker.check();
      assert.notEqual(next,initial);
      assert.deepEqual(broadcasts,['app.version_changed']);
      assert.equal(await tracker.check(),next);
      assert.equal(broadcasts.length,1);
    } finally { tracker.stop(); }
  });
});

test('a missing frontend fails safe without announcing a false new release',async()=>{
  const root=path.join(os.tmpdir(),'no-portal-frontend-'+process.pid+'-missing');
  const tracker=createAppVersionTracker({root,intervalMs:60000,logger:{warn(){}}});
  try {
    await assert.rejects(tracker.getVersion());
    assert.equal(tracker.current,null);
  }finally{tracker.stop();}
});

test('project wiring mounts frontend read-only and bypasses authentication for safe version route',()=>{
  const compose=fs.readFileSync(path.join(__dirname,'../../docker-compose.yml'),'utf8');
  const app=fs.readFileSync(path.join(__dirname,'../src/app.js'),'utf8');
  assert.match(compose,/\.\/frontend:\/app\/frontend:ro/);
  assert.match(compose,/PORTAL_FRONTEND_PATH:\s*\/app\/frontend/);
  assert.match(app,/fastify\.get\('\/api\/app-version'/);
  assert.match(app,/request\.url\.split\('\?'\)\[0\] === '\/api\/app-version'/);
  assert.match(app,/Cache-Control', 'no-store, max-age=0'/);
});
