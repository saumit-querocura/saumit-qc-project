const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { installationStats } = require('../installation-stats');

test('reports a stable random ID only for packaged Windows and survives app updates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'agram-install-stats-'));
  const stub = { isPackaged:true, getPath:()=>dir, getVersion:()=> '2.17.0' };
  try {
    assert.equal(installationStats(stub,'linux'),null);
    assert.equal(installationStats({...stub,isPackaged:false},'win32'),null);
    assert.equal(fs.readdirSync(dir).length,0);
    const a = installationStats(stub,'win32');
    const b = installationStats({...stub,getVersion:()=> '2.18.0'},'win32');
    assert.match(a.installation_id,/^[a-z0-9_-]{32}$/i);
    assert.equal(a.installation_id,b.installation_id);
    assert.notEqual(a.version,b.version);
    assert.deepEqual(Object.keys(b),['installation_id','version']);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
