import { expect,test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base='http://127.0.0.1:4174';
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
test.use({viewport:{width:320,height:720},isMobile:true,hasTouch:true});
test('student intake stays closed by default and camera flow asks for consent before photos',async({page,request})=>{
  const created=await request.post(base+'/api/auth/register',{data:{name:'Synthetic Student',email:`fixture-${randomUUID()}@example.test`,password:'marigold maple copper'}});
  expect(created.status()).toBe(201);
  const {token,user}=await created.json();
  const t=await request.post(base+'/api/teams',{headers:{Authorization:'Bearer '+token},data:{name:'Student pilot test'}});
  const {team}=await t.json();
  await page.addInitScript(({token,user,team,version})=>{
    localStorage.setItem('qc.token',token);localStorage.setItem('qc.team',String(team.id));
    localStorage.setItem('qc.welcomed.'+user.id,'1');localStorage.setItem('qc.seenVersion.'+user.id,version);
    localStorage.setItem('qc.launchDone.'+team.id,'1');
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      const c=document.createElement('canvas'); c.width=480;c.height=360;
      const x=c.getContext('2d');
      const source=c.captureStream(15);
      const t=setInterval(()=>{
        x.fillStyle='#f0d8be';x.fillRect(0,0,480,360);
        x.fillStyle='#233e57';x.fillRect(43,30,301,236);
        x.fillStyle='white';x.font='42px serif';x.fillText('ABC123',70,160);
      },50);
      const track=source.getVideoTracks()[0], original=track.stop.bind(track);
      track.stop=()=>{clearInterval(t);original();};
      return source;
    }});
  },{token,user,team,version});
  await page.goto(base+'/app');
  await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeVisible();
  const open=()=>page.evaluate(()=>window.dispatchEvent(new Event('qc:verify-student')));
  await open();
  const modal=page.getByRole('dialog',{name:'Agram for students'});
  await expect(modal).toContainText('isn’t open yet');
  await expect(modal.locator('input[type=file]')).toHaveCount(0);
  await modal.getByRole('button',{name:'Close',exact:true}).click();

  const stages=[];
  await page.route('**/api/student/**',async(route)=>{
    const p=new URL(route.request().url()).pathname;
    if (p.endsWith('/verification')) return route.fulfill({json:{enabled:true,reviewer:false,status:'none',evidence_days:2}});
    if (p.endsWith('/challenge')) {
      expect(route.request().postDataJSON()).toEqual({adult:true,consent:true});
      return route.fulfill({json:{id:'synthetic-session',code:'ABC123'}});
    }
    if (p.includes('/evidence/')) {
      expect(route.request().headers()['content-type']).toBe('image/jpeg');
      expect(route.request().postDataBuffer()?.readUInt16BE(0)).toBe(0xffd8);
      stages.push(p.split('/').at(-1));return route.fulfill({json:{ok:true}});
    }
    if (p.endsWith('/submit')) {
      expect(stages).toEqual(['id-card','live-photo']);
      return route.fulfill({json:{status:'pending',verified_until:null}});
    }
    return route.abort();
  });
  await open();
  const start=modal.getByRole('button',{name:'Start verification'});
  await expect(start).toBeDisabled();
  await modal.getByRole('checkbox',{name:'I’m at least 18.'}).check();
  await expect(start).toBeDisabled();
  await modal.getByRole('checkbox',{name:/I agree/}).check();
  await start.click();
  await expect(modal).toContainText('ABC123');
  await modal.getByRole('textbox',{name:'School, college, or university'}).fill('Synthetic College');
  await modal.locator('input[type=file]').setInputFiles({
    name:'student-id.jpg',mimeType:'image/jpeg',
    buffer:readFileSync(new URL('../../server/test/fixtures/student-proof-0.jpg',import.meta.url)),
  });
  await expect(modal.getByAltText('Student ID preview')).toBeVisible();
  await modal.getByRole('button',{name:'Open camera'}).click();
  await modal.locator('video').evaluate(video=>video.readyState>=2 ? null : new Promise(r=>video.addEventListener('loadeddata',r,{once:true})));
  await modal.getByRole('button',{name:'Take photo'}).click();
  await expect(modal.getByAltText('Live photo preview')).toBeVisible();
  await modal.getByRole('button',{name:'Submit for review'}).click();
  await expect(modal).toContainText('waiting for review');
  await expect(modal.locator('input[type=file]')).toHaveCount(0);
});
