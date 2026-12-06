const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { createChatNotifications } = require('../chat-notifications.js');

const scope = 'signed-in-session-one';
const alert = {scope,team_id:17,team_name:'Design team',conversation_id:22,message_id:31,sender:'Jamie',preview:'First line\nsecond line'};
function fixture() {
  let now=0;
  const shown=[],actions=[];
  let focuses=0;
  class Native extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options=options; }
    show() { shown.push(this); }
    close() { this.closed=true; }
  }
  const controller=createChatNotifications({Notification:Native,icon:'icon.png',clock:()=>now,
    deliver: action => { actions.push(action); return true; },focus:()=>focuses++});
  controller.reset(scope);
  return {controller,shown,actions,focused:()=>focuses,advance:(n)=>{now+=n;}};
}
test('Windows toast offers inline Reply and Open chat, with no focus change on send',()=>{
  const {controller,shown,actions,focused}=fixture();
  assert.equal(controller.show(alert),true);
  assert.equal(shown[0].options.title,'Jamie · Design team');
  assert.equal(shown[0].options.hasReply,true);
  assert.deepEqual(shown[0].options.actions,[{type:'button',text:'Open chat'}]);
  shown[0].emit('reply',{reply:'  Reply text  '});
  shown[0].emit('reply',{reply:'Duplicate callback'});
  assert.equal(actions.length,1);
  assert.match(actions[0].id,/^[0-9a-f-]{36}$/);
  assert.deepEqual({...actions[0],id:null},{kind:'reply',scope,team_id:17,conversation_id:22,message_id:31,id:null,body:'Reply text'});
  assert.equal(focused(),0);
  controller.finish({scope,id:actions[0].id,ok:true});
  assert.equal(shown.length,1);
  controller.show({...alert,message_id:32});
  shown[1].emit('action',{actionIndex:0});
  assert.deepEqual(actions[1],{kind:'open',scope,team_id:17,conversation_id:22});
  assert.equal(focused(),1);
});
test('each thread keeps one card; expired or previous sign-in actions cannot send replies',()=>{
  const {controller,shown,actions,advance}=fixture();
  controller.show(alert);
  controller.show(alert);
  assert.equal(shown.length,1);
  controller.show({...alert,message_id:32});
  assert.equal(shown[0].closed,true);
  shown[0].emit('reply',{reply:'Stale'});
  advance(2*60*60*1000+1);
  shown[1].emit('reply',{reply:'Expired'});
  controller.show({...alert,message_id:33});
  controller.reset('signed-in-session-two');
  shown[2].emit('action',{actionIndex:0});
  assert.equal(shown[2].closed,true);
  assert.equal(actions.length,0);
});
test('a failed reply shows a Windows status with an explicit Open chat action',()=>{
  const {controller,shown,actions}=fixture();
  controller.show(alert);
  shown[0].emit('reply',{reply:'Lost'});
  controller.finish({scope,id:actions[0].id,ok:false});
  assert.match(shown[1].options.title,/couldn’t confirm/);
  assert.equal(shown[1].options.hasReply,undefined);
  shown[1].emit('click');
  assert.deepEqual(actions[1],{kind:'open',scope,team_id:17,conversation_id:22});
});

test('Windows shows group context without changing the message or its native actions',()=>{
  const {controller,shown}=fixture();
  controller.show({...alert,conversation:'  Launch\nteam  '});
  assert.equal(shown[0].options.body,'First line second line\nIn Launch team');
  assert.equal(shown[0].options.hasReply,true);
  assert.equal(shown[0].options.actions[0].text,'Open chat');
});
