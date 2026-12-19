const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

test('local model warms once without synthesizing, reuses clips and ignores cancelled responses',async () => {
  const messages = [];
  let worker;
  const ctx = vm.createContext({
    Worker:class {
      constructor() { worker = this; }
      postMessage(data) { messages.push(data); }
    },
    document:{getElementById:()=>null},URL:{createObjectURL:()=> 'blob:test'},
    Blob,clearTimeout,setTimeout
  });
  const studio = vm.runInContext(fs.readFileSync('speech.js','utf8')+'\nstudio',ctx);
  assert.equal(messages.length,0);
  studio.warm();
  studio.warm();
  assert.equal(messages.length,1);
  assert.equal(messages[0].warm,true);
  assert.equal(studio.ready(),false);
  worker.onmessage({data:{ready:true}});
  assert.equal(studio.ready(),true);
  const speak = text => studio.synthesize(text,'fr','male',0,1);
  const first = speak('one');
  studio.cancel();
  await assert.rejects(first,/cancelled/);
  const second = speak('two');
  worker.onmessage({data:{id:messages[1].id,error:'late'}});
  worker.onmessage({data:{id:messages[2].id,buffer:new ArrayBuffer(1)}});
  assert.equal(await second,'blob:test');
  assert.equal(await speak('two'),'blob:test');
  assert.equal(messages.length,3);
});
