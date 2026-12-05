import { naturalTravelProgress } from './follings-performance.js';

const box = (x,y,w,h) => ({ left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2 });
const inside = (r,b) => r.left>=b.left && r.right<=b.right && r.top>=b.top && r.bottom<=b.bottom;
const overlaps = (a,b) => a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
const clear = (r, p) => inside(r,p.area) && !p.blockers.some(b=>overlaps(r,b));
const clampDirection = n => Math.max(-1,Math.min(1,n));
const mix = (a,b,t) => a+(b-a)*t;

export function journeyFrame(p,time) {
  const t=Math.max(0,Math.min(1,time/p.duration)), u=naturalTravelProgress(t);
  const curve=(a,b,c) => mix(mix(a,b,u),mix(b,c,u),u);
  const x=curve(p.from.x,p.control.x,p.to.x), y=curve(p.from.y,p.control.y,p.to.y);
  const size=mix(p.from.size,p.to.size,u);
  const visible=clear(box(x,y,size,size),p);
  const bx=Math.max(p.area.left+63,Math.min(p.area.right-63,x)), by=y-size/2-16;
  const dx=(1-u)*(p.control.x-p.from.x)+u*(p.to.x-p.control.x);
  const ahead=Math.min(1,u+.15);
  const look=clampDirection(((1-ahead)*(p.control.x-p.from.x)+ahead*(p.to.x-p.control.x))/28);
  return {x,y,size,visible,bx,by,heading:clampDirection(dx/28),look,bubble:visible && clear(box(bx,by,126,28),p),done:t===1};
}

export function planFollingJourney(from,to,area,blockers) {
  const dist=Math.hypot(to.x-from.x,to.y-from.y);
  if (dist<14) return null;
  const duration=Math.min(2900,Math.max(1550,dist*5));
  const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));
  const choices=[-38,38,0,-84,84,-130,130].map(dx=>{
    const p={from,to,area,blockers,duration,control:{x:clamp((from.x+to.x)/2+dx,area.left+14,area.right-14),y:(from.y+to.y)/2-16}};
    const samples=Array.from({length:25},(_,i)=>journeyFrame(p,duration*i/24));
    const seen=samples.filter(f=>f.visible).length;
    return {p,seen,score:seen*3+samples.filter(f=>f.bubble).length};
  }).filter(option=>option.seen>=8).sort((a,b)=>b.score-a.score);
  return choices[0]?.p || null;
}
