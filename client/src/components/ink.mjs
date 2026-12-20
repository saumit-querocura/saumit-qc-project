// Original pencil character and diagram ink. Only static artwork is embedded.
export const pencil = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 94" fill="none" stroke="#283c40" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
<path d="M8 82q23-8 62 0t18 4" stroke="#eb9b75"/>
<g transform="rotate(12 48 44)">
<path d="M30 65 28 19Q27 8 38 8L56 7Q66 7 66 18L67 65 49 86Z" fill="#ffda76"/>
<path d="M28 20Q25 7 38 8L55 7Q67 6 66 20Z" fill="#ff9b87"/>
<path d="M28 20H66V28H28Z" fill="#b1ddd2"/>
<path d="M30 65Q35 58 42 65Q50 58 55 65Q62 58 67 65L49 86Z" fill="#fff2d6"/>
<path d="M43 79H55L49 86Z" fill="#283c40"/>
<path d="M39 40v3m16-3v3m-12 6q5 7 10 0M29 46Q13 51 18 62m49-14q19-3 17-18m-4 0 3 5 6-6"/>
<path d="M35 49h3m20-1h3" stroke="#f68361"/></g>
<path d="M78 9v10m-5-5h10M10 25l4 6m-7 1 9-6" stroke="#4d977b"/></svg>`
const arrow = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 44"><path d="M4 30Q42 1 81 22M64 7Q74 17 83 22L62 33" stroke="#c35b36" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const art = (svg) => 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'
export const paper = `
.agram-flow{display:block;position:relative;padding:22px 18px 20px!important;border:1px solid #dfd9c9;border-radius:18px 12px 20px 11px;background:radial-gradient(#dedccb 0.85px,transparent 1px) 0 0/14px 14px,#fffdf5;color:#213e41;margin:26px 0 20px!important;break-inside:avoid;container-type:inline-size}
.agram-flow::before{content:"";position:absolute;right:12px;top:-21px;width:49px;height:49px;background:${art(pencil)} center/contain no-repeat;transform:rotate(9deg)}
.agram-flow>div{display:grid;grid-template-columns:1fr 76px 1fr;align-items:center;gap:6px}
.agram-flow>div::after{content:"";grid-column:2;grid-row:1;background:${art(arrow)} center/contain no-repeat;height:42px}
.agram-flow>div>p{margin:0!important;padding:14px!important;border-radius:8px 13px 6px 11px;background:#ffedb7;box-shadow:0 2px 0 #ddc584;color:#213e41!important;font-weight:600;line-height:1.5;text-align:center;overflow-wrap:anywhere}
.agram-flow>div>p:last-child{grid-column:3;background:#d7f2e7;box-shadow:0 2px 0 #96cdb9}
@container(max-width:415px){.agram-flow>div{display:flex;flex-direction:column}.agram-flow>div::after{width:45px;transform:rotate(90deg);order:1}.agram-flow>div>p:last-child{order:2}}
@media(prefers-reduced-motion:no-preference) and (min-width:620px){.agram-flow::before,.agram-pencil{animation:agram-nod 2.6s ease-in-out 2;transform-origin:50% 90%}.agram-flow>div::after{animation:agram-draw .72s ease-out both}}
@keyframes agram-nod{50%{transform:rotate(-8deg) translateY(-3px)}}
@keyframes agram-draw{from{translate:-6px 0}to{translate:0 0}}
`
