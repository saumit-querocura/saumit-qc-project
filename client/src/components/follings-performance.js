const clamp = (n,min=0,max=1) => Math.min(max,Math.max(min,n));
const ease = n => { const t=clamp(n); return t*t*(3-2*t); };
const TAU = Math.PI*2;

// Step cadence, stride, lift, body mass, curiosity, and response delay.
const gaits = {
  orbit: { cadence:1.55, reach:2.7, lift:2.8, mass:.75, look:1.7, phase:.12 },
  sprig: { cadence:1.95, reach:3.6, lift:3.6, mass:.87, look:2.2, phase:.3 },
  pip:   { cadence:2.35, reach:3.7, lift:2.9, mass:.90, look:1.8, phase:.20 },
  stack: { cadence:1.42, reach:2.05,lift:1.8, mass:1.28,look:1.2, phase:.40 },
  comet: { cadence:2.12, reach:3.2, lift:5.1, mass:.67, look:2.4, phase:.00 },
};

export function naturalTravelProgress(t) {
  const x=clamp(t);
  // First look and lean; a small check halfway through; soft brake and settle.
  return .44*ease((x-.065)/.46) + .56*ease((x-.43)/.49);
}

export function follingPerformance(character,time,duration,heading,lookAhead) {
  const g=gaits[character];
  const t=clamp(time/duration), seconds=Math.max(0,time)/1000;
  const weight=ease((t-.06)/.18)*(1-ease((t-.77)/.20));
  const lean=ease(t/.12)*(1-ease((t-.83)/.17));
  const anticip=Math.sin(Math.PI*clamp(t/.19))*(t<.19?1:0);
  const settle=t>.81 ? Math.sin(Math.PI*clamp((t-.81)/.19))*(1-t)*4.1 : 0;
  // Strides don't repeat at identical intervals; biased stance spends longer on the ground.
  const pace=seconds*g.cadence+g.phase+.11*Math.sin(seconds*3.1+g.phase*7)+.05*Math.sin(seconds*7.2);
  const limb=(p, side)=>{
    const phase=((p%1)+1)%1;
    const airborne=phase<.38 ? Math.sin(Math.PI*phase/.38) : 0;
    const sweep=phase<.38 ? -1+2*ease(phase/.38) : 1-2*((phase-.38)/.62);
    return {x:sweep*g.reach*weight*heading,y:-airborne*g.lift*weight,
      arm:((side===1?1:-1)*Math.sin(TAU*pace)*10 + 2*Math.sin(TAU*pace*.57))*weight};
  };
  const left=limb(pace,1),right=limb(pace+.47,-1);
  const step=Math.abs(Math.sin(TAU*pace));
  const crouch=clamp((anticip*.04+settle*.06)*g.mass,0,.09);
  return {
    left,right, lift:-(step*g.lift*.36)*weight + (anticip+settle)*g.mass*1.25,
    tilt: heading*lean*(1.8+step*.85) + Math.sin(TAU*pace*.5)*weight*1.7,
    squash: 1-crouch, spread: 1+crouch*.60,
    gaze:clamp(lookAhead,-1,1)*g.look*lean,
    head:clamp(lookAhead,-1,1)*4.2*lean + settle*1.4,
    shadow:1+crouch*2-step*weight*.10,
  };
}
