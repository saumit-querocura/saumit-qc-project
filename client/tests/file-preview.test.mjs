import test from 'node:test';
import assert from 'node:assert/strict';
import { previewKind, previewCells, readPreview } from '../src/components/file-preview.js';

test('previews choose inert handlers, not documents that can run scripts', () => {
  assert.equal(previewKind({name:'active.html',mime:'text/html'}),null);
  assert.equal(previewKind({name:'vector.svg',mime:'image/svg+xml'}),null);
  assert.equal(previewKind({name:'data.xlsx',mime:'application/octet-stream'}),null);
  assert.deepEqual(previewKind({name:'REPORT.PDF',mime:'application/octet-stream'}), {type:'pdf',mime:'application/octet-stream'});
  assert.deepEqual(previewKind({name:'export.tsv',mime:'text/plain'}),{type:'table',delimiter:'\t'});
});
test('table previews keep quoted commas, newlines and formula-looking strings literal', () => {
  assert.deepEqual(previewCells('A,B\r\n"a, one","two\n""quoted"""\r\n=SUM(A1),last', ','),{
    rows:[['A','B'],['a, one','two\n"quoted"'],['=SUM(A1)','last']],limited:false,
  });
  assert.deepEqual(previewCells('A,B,C\nD,E,F', ',',1,2),{rows:[['A','B']],limited:true});
});
test('a large preview cancels the stream and returns only the allowed prefix', async () => {
  let cancelled=false;
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode('sample')); },
    cancel() { cancelled=true; },
  });
  const result = await readPreview(new Response(stream),3);
  assert.equal(cancelled,true);
  assert.equal(result.limited,true);
  assert.equal(await result.blob.text(),'sam');
});
