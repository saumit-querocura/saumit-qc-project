const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAlarmWindowController}=require('../alarm-window.js');
function fake({full=false,top=false,min=false}={}) {
  return {full,top,min,visible:false,focuses:0,destroyed:false,flashing:false,
    isDestroyed(){return this.destroyed},isFullScreen(){return this.full},isAlwaysOnTop(){return this.top},isMinimized(){return this.min},
    restore(){this.min=false},show(){this.visible=true},focus(){this.focuses++},setAlwaysOnTop(v){this.top=v},setFullScreen(v){this.full=v},flashFrame(v){this.flashing=v}};
}
test('tray or minimized window comes forward in native full screen and returns to normal',()=>{
  const w=fake({min:true}), c=createAlarmWindowController();c.enter(w);
  assert.equal(w.min,false);assert.equal(w.visible,true);assert.equal(w.full,true);assert.equal(w.top,true);assert.equal(w.focuses,1);
  c.enter(w);assert.equal(w.focuses,1);c.exit(w);
  assert.equal(w.full,false);assert.equal(w.top,false);assert.equal(w.flashing,false);assert.equal(c.active(w),false);
});
test('existing full screen and always-on-top preferences are preserved',()=>{
  const w=fake({full:true,top:true}), c=createAlarmWindowController();c.enter(w);c.exit(w);assert.equal(w.full,true);assert.equal(w.top,true);
});
test('stale exit cannot clear another window; destroyed renderer can be cleaned up',()=>{
  const w=fake(),other=fake(), c=createAlarmWindowController();c.enter(w);c.exit(other);assert.equal(c.active(w),true);w.destroyed=true;c.exit(w);assert.equal(c.active(w),false);c.enter(other);assert.equal(c.active(other),true);
});
