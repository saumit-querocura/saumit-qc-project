import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import OrbitBuddy from './OrbitBuddy.jsx';
import { FOLDLING_CAST } from './foldling-cast.js';

import { follingPerformance } from './follings-performance.js';
import { journeyFrame, planFollingJourney } from './follings-journey.js';

export function journeyGeometry(root,from,to) {
  const find=id=>root.querySelector(`[data-folling-nook="${id}"] button`);
  const a=find(from),b=find(to);
  if (!a || !b) return null;
  const marker=node=>{
    const r=node.getBoundingClientRect();
    return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2,size:Math.min(54,r.width)};
  };
  const bounds=root.getBoundingClientRect();
  const header=document.querySelector('.workspace-shell .topbar')?.getBoundingClientRect();
  const nav=document.querySelector('.workspace-shell .tabbar')?.getBoundingClientRect();
  const area={left:Math.max(0,bounds.left),right:Math.min(window.visualViewport?.width??innerWidth,bounds.right),
    top:Math.max(0,header?.bottom??0),bottom:Math.min(window.visualViewport?.height??innerHeight,nav?.height?nav.top:Infinity)};
  const blockers=[...root.querySelectorAll('button,a,input,select,textarea,p,h1,h2,small,.home-folling-label,.welcome-count,.glance-copy,[role=progressbar]')]
    .filter(node=>node!==a && node!==b)
    .map(node=>{
      if (node.matches('p,h1,h2,small') && !node.closest('button,a')) {
        const range=document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      }
      return node.getBoundingClientRect();
    }).filter(r=>r.width>0 && r.height>0 && r.top<area.bottom && r.bottom>area.top)
    .map(r=>({left:r.left-3,right:r.right+3,top:r.top-3,bottom:r.bottom+3}));
  const origin=marker(a), destination=marker(b);
  if (from!==to) return planFollingJourney(origin,destination,area,blockers);
  // A small out-and-back outing when the phone only shows one available edge.
  return [-72,72,-48,48].map(dx=>({from:origin,to:origin,area,blockers,duration:1800,
    control:{x:origin.x+dx,y:origin.y-32}}))
    .find(p=>[.2,.35,.5,.65,.8].every(t=>journeyFrame(p,p.duration*t).visible)) || null;
}

const asides={orbit:'A little orbit.',sprig:'Follow the sun.',pip:'Coming through!',stack:'A change of page.',comet:'This way!'};
export default function FoldlingJourney({ journey, onFinish, onCancel }) {
  const actor=useRef(null),quote=useRef(null);
  useEffect(()=>{
    let id;
    const start=performance.now();
    function tick(now) {
      const elapsed=now-start;
      const {x,y,size,visible,bubble,bx,by,done,heading,look}=journeyFrame(journey.path,elapsed);
      const pose=follingPerformance(journey.character,elapsed,journey.path.duration,heading,look);
      Object.assign(actor.current.style,{transform:`translate3d(${x}px,${y}px,0)`,visibility:visible?'visible':'hidden'});
      const props={
        '--traveler-size':size+'px','--foot-l-x':pose.left.x+'px','--foot-l-y':pose.left.y+'px',
        '--foot-r-x':pose.right.x+'px','--foot-r-y':pose.right.y+'px','--arm-l':pose.left.arm+'deg',
        '--arm-r':pose.right.arm+'deg','--weight-lift':pose.lift+'px','--weight-tilt':pose.tilt+'deg',
        '--weight-squash':pose.squash,'--weight-spread':pose.spread,'--head-look':pose.head+'deg',
        '--gaze-look':pose.gaze+'px','--shadow-spread':pose.shadow,
      };
      for (const [key,value] of Object.entries(props)) actor.current.style.setProperty(key,value);
      Object.assign(quote.current.style,{transform:`translate3d(${bx}px,${by}px,0)`,visibility:bubble?'visible':'hidden'});
      if (done) onFinish(journey); else id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    window.addEventListener('scroll',onCancel,true);
    window.addEventListener('resize',onCancel);
    window.visualViewport?.addEventListener('resize',onCancel);
    return ()=>{
      cancelAnimationFrame(id);
      window.removeEventListener('scroll',onCancel,true);
      window.removeEventListener('resize',onCancel);
      window.visualViewport?.removeEventListener('resize',onCancel);
    };
  },[journey,onFinish,onCancel]);
  return createPortal(<div className="folling-travel-layer" aria-hidden="true">
    <div className="folling-traveler" ref={actor} data-traveler={journey.character}>
      <div className="folling-stride"><OrbitBuddy kind={FOLDLING_CAST[journey.character].kind} still /></div>
    </div>
    <div className="folling-travel-quote" ref={quote}><span>{asides[journey.character]}</span></div>
  </div>,document.body);
}
