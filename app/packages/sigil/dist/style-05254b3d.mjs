import{t as at}from"./diagnostic-80f6590e.mjs";import{c as st,l as dt,s as en,u as i}from"./style-e4808d13.mjs";import{t as a}from"./escape-controls-08377acf.mjs";import{a as o,i as s,n as c,r as l,t as u}from"./quantize-46797717.mjs";import{i as d}from"./codes-b0b73b1d.mjs";import{n as f,t as p}from"./color-support-82d64ef4.mjs";import{r as m}from"./strip-aa14f570.mjs";import{i as h,n as g,r as _}from"./width-331e53f6.mjs";import{t as ee}from"./extent-c89c206f.mjs";import{t as v}from"./attach-count-f82f6c35.mjs";const y=Object.freeze({type:`auto`}),b=Object.freeze({type:`none`});function x(e){return Object.freeze({type:`cells`,value:Math.trunc(e)})}function S(e){return Object.freeze({type:`percent`,value:e})}function C(e){return e.trim()===``}const w=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;function T(e){let t=e.trim();if(!w.test(t))return;let n=Number(t);if(Number.isFinite(n)&&(!Number.isInteger(n)||Number.isSafeInteger(n)))return n+0}const te=/^(?:true|t|yes|y|on|1)$/i,ne=/^(?:false|f|no|n|off|0|)$/i;var re=class extends Error{constructor(e){super(e),this.name=`StyleError`,Object.defineProperty(this,"sentence",{configurable:!0,value:e})}};function E(e,t){let n=at(re,e,t);return Object.defineProperty(n,"sentence",{value:t})}function D(e){return E(`SIGIL_STYLE_VALUE`,e)}function ie(e){return E(`SIGIL_STYLE_UNKNOWN_PROPERTY`,`Unknown property "${a(e)}"`)}const ae={__proto__:null,black:0,red:1,green:2,yellow:3,blue:4,magenta:5,cyan:6,white:7,gray:8,grey:8,brightblack:8,brightred:9,brightgreen:10,brightyellow:11,brightblue:12,brightmagenta:13,brightcyan:14,brightwhite:15},oe=/^rgb\(\s*(-?\d+)[\s,]+(-?\d+)[\s,]+(-?\d+)\s*\)$/i,se=/^(?:ansi|palette)\(\s*(\d+)\s*\)$/i;function O(e){let t=e.trim(),n=t.toLowerCase();if(n==="default"||n===`transparent`||n===`none`)return-1;if(Object.hasOwn(ae,n))return st(ae[n]);let r=t.startsWith(`#`)?o(t.slice(1)):void 0;if(r)return dt(...r);let i=oe.exec(t);if(i){let e=[i[1],i[2],i[3]].map(Number);if(e.some(e=>e<0||e>255))throw D(`Colour channel out of range in "${a(t)}": each must be 0-255`);return dt(e[0],e[1],e[2])}let s=se.exec(t);if(s){let e=Number(s[1]);if(e>255)throw D(`Palette index out of range in "${a(t)}": must be 0-255`);return st(e)}throw D(`Invalid colour "${a(t)}"`)}function k(e,t={}){let n=e.trim().toLowerCase();if(n===`auto`)return y;if(n===`none`&&t.none)return b;if(n.endsWith(`%`)){let t=n.slice(0,-1);if(t!==t.trimEnd())throw D(`Invalid percentage "${a(e)}"`);let r=C(t)?void 0:T(t);if(r===void 0)throw D(`Invalid percentage "${a(e)}"`);return S(r)}let r=n.endsWith(`ch`)?n.slice(0,-2):n,i=C(r)?void 0:T(r);if(i===void 0)throw D(`Invalid length "${a(e)}"`);if(!Number.isInteger(i))throw D(`Length "${a(e)}" is not a whole number of cells`);return x(i)}function A(e,t){let n=C(e)?void 0:T(e);if(n===void 0||!Number.isInteger(n)||n<0)throw D(`Invalid ${a(t)} "${a(e)}": expected a whole number of 0 or more`);return n}function ce(e,t){let n=C(e)?void 0:T(e);if(n===void 0||n<0)throw D(`Invalid ${a(t)} "${a(e)}": expected a number of 0 or more`);return n}function le(e,t){let n=C(e)?void 0:T(e);if(n===void 0||!Number.isInteger(n))throw D(`Invalid ${a(t)} "${a(e)}": expected a whole number`);return n}function j(e,t,n={}){let r=e.trim().toLowerCase(),i=r.endsWith(`ms`)?r.slice(0,-2):r.endsWith(`s`)?r.slice(0,-1):r,o=!r.endsWith(`ms`)&&r.endsWith(`s`)?1e3:1,s=C(i)?void 0:T(i);if(s===void 0)throw D(`Invalid ${a(t)} "${a(e)}": expected a time in ms or s`);if(s<0&&!n.negative)throw D(`Invalid ${a(t)} "${a(e)}": a duration cannot be negative`);return s*o}const ue={__proto__:null,ease:[.25,.1,.25,1],"ease-in":[.42,0,1,1],"ease-in-out":[.42,0,.58,1],"ease-out":[0,0,.58,1]},de={__proto__:null,end:`jump-end`,"jump-both":`jump-both`,"jump-end":`jump-end`,"jump-none":`jump-none`,"jump-start":`jump-start`,start:`jump-start`},et=/* @__PURE__ */ new Map;function M(e){let t=function(e){switch(e.kind){case`linear`:return`linear`;case`steps`:return`steps:${String(e.count)}:${e.position}`;default:return`cubic:${e.source}`}}(e),n=et.get(t);if(n)return n;let r=Object.freeze(e);return et.set(t,r),tt.set(e.source,r),r}const tt=/* @__PURE__ */ new Map,nt=M({kind:`linear`,source:`linear`}),rt=/^steps\(\s*([^,)]+?)\s*(?:,\s*([a-z-]+)\s*)?\)$/i,it=/^cubic-bezier\(([^)]*)\)$/i;function e(e){let t=e.trim().toLowerCase(),n=tt.get(t);if(n)return n;if(t===`linear`)return nt;if(t===`step-start`||t===`step-end`)return M({count:1,kind:`steps`,position:t===`step-start`?`jump-start`:`jump-end`,source:t});if(Object.hasOwn(ue,t))return M({kind:`cubic`,points:Object.freeze([...ue[t]]),source:t});let r=rt.exec(t);if(r){let e=A(r[1],`steps() count`);if(e<1)throw D(`Invalid steps() count "${a(r[1].trim())}": expected a whole number of 1 or more`);let n=r[2]??`jump-end`;if(!Object.hasOwn(de,n))throw D(`Invalid steps() position "${a(n)}": expected start, end, jump-start, jump-end, jump-none or jump-both`);let i=de[n];if(ot(e,i)<=0)throw D(`Invalid steps(${String(e)}, ${i}): that is a timing function with nothing to step to`);return M({count:e,kind:`steps`,position:i,source:t})}let i=it.exec(t);if(i){let n=i[1].split(`,`),r=n.map(e=>T(e)).filter(e=>e!==void 0);if(n.length!==4||r.length!==4)throw D(`Invalid cubic-bezier "${a(e)}": expected four numbers`);if(r[0]<0||r[0]>1||r[2]<0||r[2]>1)throw D(`Invalid cubic-bezier "${a(e)}": the first and third numbers are x coordinates and must be 0-1`);if(r[1]<0||r[1]>1||r[3]<0||r[3]>1)throw D(`Invalid cubic-bezier "${a(e)}": an overshoot is refused here -- the y coordinates must be 0-1, because a value outside the range a property accepts is not one a declaration could have written`);return M({kind:`cubic`,points:Object.freeze([r[0],r[1],r[2],r[3]]),source:t})}throw D(`Invalid timing function "${a(e)}": expected linear, ease, ease-in, ease-out, ease-in-out, step-start, step-end, steps(...) or cubic-bezier(...)`)}function ot(e,t){switch(t){case`jump-none`:return e-1;case`jump-both`:return e+1;default:return e}}function t(e,t){let n=t<=0?0:t>=1?1:t;switch(e.kind){case`linear`:return n;case`steps`:{let t=ot(e.count,e.position),r=Math.floor(n*e.count);return(e.position===`jump-start`||e.position===`jump-both`)&&(r+=1),r>t&&(r=t),r<0&&(r=0),r/t}default:return ct(e.points,n)}}function ct(e,t){let[n,r,i,a]=e;if(t<=0||t>=1)return t;let o=t;for(let e=0;e<8;e++){let e=N(o,n,i)-t;if(Math.abs(e)<1e-7)return N(o,r,a);let s=lt(o,n,i);if(Math.abs(s)<1e-7)break;o-=e/s}let s=0,c=1;o=t;for(let e=0;e<32;e++){let e=N(o,n,i);if(Math.abs(e-t)<1e-7)break;e<t?s=o:c=o,o=(s+c)/2}return N(o,r,a)}function N(e,t,n){let r=3*t,i=3*(n-t)-r;return(((1-r-i)*e+i)*e+r)*e}function lt(e,t,n){let r=3*t,i=3*(n-t)-r;return(3*(1-r-i)*e+2*i)*e+r}const ut=/* @__PURE__ */ new Set,n=e=>(ut.add(e),t=>function(e,t){let n=e.trim();if(te.test(n))return!0;if(ne.test(n))return!1;throw D(`Invalid ${a(t)} "${a(e)}": expected true or false`)}(t,e));function r(e,t,n,r=!1){let i=Object.freeze([...e]);return{inherits:r,initial:t,keywords:i,parse:e=>function(e,t,n){let r=e.trim().toLowerCase();if(t.includes(r))return r;throw D(`Invalid ${a(n)} "${a(e)}": expected one of ${t.join(`, `)}`)}(e,i,n)}}const tn=Object.freeze([`static`,`relative`,`absolute`,`fixed`]),nn=Object.freeze([]),rn=/* @__PURE__ */ new Map([[``,nn]]);let an=()=>void 0;const on=/^[A-Za-z_][\w-]*$/,P={display:r([`flex`,`none`],`flex`,`display`,!1),flexDirection:r([`row`,`row-reverse`,`column`,`column-reverse`],`row`,`flex-direction`,!1),flexGrow:{inherits:!1,initial:0,parse:e=>ce(e,`flex-grow`)},flexShrink:{inherits:!1,initial:1,parse:e=>ce(e,`flex-shrink`)},flexBasis:{inherits:!1,initial:y,parse:k},flexWrap:r([`nowrap`,`wrap`,`wrap-reverse`],`nowrap`,`flex-wrap`,!1),justifyContent:r([`flex-start`,`flex-end`,`center`,`space-between`,`space-around`,`space-evenly`],`flex-start`,`justify-content`,!1),alignItems:r([`flex-start`,`flex-end`,`center`,`stretch`],`stretch`,`align-items`,!1),alignSelf:r([`auto`,`flex-start`,`flex-end`,`center`,`stretch`],`auto`,`align-self`,!1),alignContent:r([`flex-start`,`flex-end`,`center`,`stretch`,`space-between`,`space-around`],`stretch`,`align-content`,!1),order:{inherits:!1,initial:0,parse:e=>le(e,`order`)},rowGap:{inherits:!1,initial:0,parse:e=>A(e,`row-gap`)},columnGap:{inherits:!1,initial:0,parse:e=>A(e,`column-gap`)},boxSizing:r([`border-box`,`content-box`],`border-box`,`box-sizing`,!1),width:{inherits:!1,initial:y,parse:k},height:{inherits:!1,initial:y,parse:k},minWidth:{inherits:!1,initial:y,parse:k},minHeight:{inherits:!1,initial:y,parse:k},maxWidth:{inherits:!1,initial:b,parse:e=>k(e,{none:!0})},maxHeight:{inherits:!1,initial:b,parse:e=>k(e,{none:!0})},paddingTop:{inherits:!1,initial:0,parse:e=>A(e,`padding-top`)},paddingRight:{inherits:!1,initial:0,parse:e=>A(e,`padding-right`)},paddingBottom:{inherits:!1,initial:0,parse:e=>A(e,`padding-bottom`)},paddingLeft:{inherits:!1,initial:0,parse:e=>A(e,`padding-left`)},marginTop:{inherits:!1,initial:x(0),parse:k},marginRight:{inherits:!1,initial:x(0),parse:k},marginBottom:{inherits:!1,initial:x(0),parse:k},marginLeft:{inherits:!1,initial:x(0),parse:k},borderStyle:r([`none`,`single`,`double`,`round`,`bold`,`ascii`],`none`,`border-style`,!1),borderColor:{inherits:!1,initial:-1,parse:O},position:r(tn,`static`,`position`,!1),top:{inherits:!1,initial:y,parse:k},right:{inherits:!1,initial:y,parse:k},bottom:{inherits:!1,initial:y,parse:k},left:{inherits:!1,initial:y,parse:k},zIndex:{inherits:!1,initial:0,parse:e=>le(e,`z-index`)},overflow:r([`visible`,`hidden`,`scroll`,`auto`],`visible`,`overflow`,!1),visibility:r([`visible`,`hidden`],`visible`,`visibility`,!0),color:{inherits:!0,initial:-1,parse:O},backgroundColor:{inherits:!1,initial:-1,parse:O},bold:{inherits:!0,initial:!1,parse:n(`bold`)},dim:{inherits:!0,initial:!1,parse:n(`dim`)},italic:{inherits:!0,initial:!1,parse:n(`italic`)},underline:{inherits:!0,initial:!1,parse:n(`underline`)},strikethrough:{inherits:!0,initial:!1,parse:n(`strikethrough`)},overline:{inherits:!0,initial:!1,parse:n(`overline`)},inverse:{inherits:!0,initial:!1,parse:n(`inverse`)},textAlign:r([`left`,`center`,`right`],`left`,`text-align`,!0),textTransform:r([`none`,`uppercase`,`lowercase`,`capitalize`],`none`,`text-transform`,!0),textOverflow:r([`clip`,`ellipsis`,`ellipsis-start`,`ellipsis-middle`],`clip`,`text-overflow`,!1),whiteSpace:r([`normal`,`pre`,`nowrap`],`normal`,`white-space`,!0),transitionProperty:{inherits:!1,initial:nn,parse:function(e){let t=e.trim();if(t.toLowerCase()===`all`)return`all`;if(t.toLowerCase()===`none`)return nn;let n=[];for(let r of t.split(`,`)){let t=r.trim();if(t===``)throw D(`Invalid transition-property "${a(e)}": an empty name in the list`);let i=ti(t)??an(t);if(!i)throw D(`Invalid transition-property "${a(t)}": no such property`);for(let e of i){if(er.get(e)===`none`)throw D(`Invalid transition-property "${a(t)}": "${I(e)}" is not a property that animates`);n.includes(e)||n.push(e)}}let r=n.join(`,`),i=rn.get(r);if(i)return i;let o=Object.freeze(n);return rn.set(r,o),o}},transitionDuration:{inherits:!1,initial:0,parse:e=>j(e,`transition-duration`)},transitionTimingFunction:{inherits:!1,initial:nt,parse:e},transitionDelay:{inherits:!1,initial:0,parse:e=>j(e,`transition-delay`,{negative:!0})},animationName:{inherits:!1,initial:`none`,parse:function(e){let t=e.trim();if(t===`none`)return`none`;if(!on.test(t))throw D(`Invalid animation-name "${a(e)}": expected an identifier, or none for no animation`);return t}},animationDuration:{inherits:!1,initial:0,parse:e=>j(e,`animation-duration`)},animationTimingFunction:{inherits:!1,initial:nt,parse:e},animationDelay:{inherits:!1,initial:0,parse:e=>j(e,`animation-delay`,{negative:!0})},animationIterationCount:{inherits:!1,initial:1,parse:e=>function(e,t){let n=e.trim().toLowerCase();if(n===`infinite`)return 1/0;let r=C(n)?void 0:T(n);if(r===void 0||r<0)throw D(`Invalid ${a(t)} "${a(e)}": expected a number of 0 or more, or infinite`);return r}(e,`animation-iteration-count`)},animationDirection:r([`normal`,`reverse`,`alternate`,`alternate-reverse`],`normal`,`animation-direction`,!1),animationFillMode:r([`none`,`forwards`,`backwards`,`both`],`none`,`animation-fill-mode`,!1)};for(let e of Object.values(P))Object.freeze(e);Object.freeze(P);const F=Object.keys(P),sn=F.filter(e=>P[e].inherits),cn=/* @__PURE__ */ new Set(/* @__PURE__ */ `display.flexDirection.flexGrow.flexShrink.flexBasis.flexWrap.justifyContent.alignItems.alignSelf.alignContent.order.rowGap.columnGap.boxSizing.width.height.minWidth.minHeight.maxWidth.maxHeight.paddingTop.paddingRight.paddingBottom.paddingLeft.marginTop.marginRight.marginBottom.marginLeft.borderStyle.position.top.right.bottom.left.textTransform.whiteSpace`.split(`.`)),ln=F.filter(e=>P[e].parse===O),un=F.filter(e=>ut.has(e)),dn={flexGrow:`number`,flexShrink:`number`,animationDelay:`none`,animationDirection:`none`,animationDuration:`none`,animationFillMode:`none`,animationIterationCount:`none`,animationName:`none`,animationTimingFunction:`none`,transitionDelay:`none`,transitionDuration:`none`,transitionProperty:`none`,transitionTimingFunction:`none`},er=new Map(F.map(e=>{let t=dn[e];if(t)return[e,t];if(ln.includes(e))return[e,`color`];let n=P[e].initial;return typeof n==`object`&&n&&`type`in n?[e,`length`]:[e,typeof n==`number`?`integer`:`discrete`]})),tr=F.filter(e=>er.get(e)!==`none`),nr={__proto__:null,bold:`bold`,dim:`dim`};function rr(e,t){return{expand:t,longhands:e}}const ir={"font-weight":rr([`bold`,`dim`],e=>{let t=e.trim().toLowerCase();if(t===`normal`)return[[`bold`,`false`],[`dim`,`false`]];let n=Object.hasOwn(nr,t)?nr[t]:void 0;if(!n)throw D(`Invalid font-weight "${a(e)}": a terminal has bold, dim, and normal, and no axis between them`);return n===`bold`?[[`bold`,`true`],[`dim`,`false`]]:[[`bold`,`false`],[`dim`,`true`]]}),"font-style":rr([`italic`],e=>{let t=e.trim().toLowerCase();if(t===`normal`)return[[`italic`,`false`]];if(t===`italic`||t===`oblique`)return[[`italic`,`true`]];throw D(`Invalid font-style "${a(e)}": expected normal or italic`)}),"text-decoration":rr([`underline`,`strikethrough`,`overline`],e=>{let t=new Set(e.trim().toLowerCase().split(/\s+/)),n=[[`underline`,String(t.has(`underline`))],[`strikethrough`,String(t.has(`line-through`)||t.has(`strikethrough`))],[`overline`,String(t.has(`overline`))]];for(let n of t)if(![`none`,`underline`,`line-through`,`strikethrough`,`overline`].includes(n))throw D(`Invalid text-decoration "${a(e)}"`);return n})};Object.setPrototypeOf(ir,null);function ar(e){return or(e)!==void 0||sr(e)!==void 0}function or(e){let t=e.trim();for(let e of[t.toLowerCase(),I(t).toLowerCase()])if(Object.hasOwn(ir,e))return ir[e]}function sr(e){let t=cr.get(e);if(t!==void 0||cr.has(e))return t;let n=function(e){let t=e.trim();for(let e of[lr(t),lr(t.toLowerCase())])if(Object.hasOwn(P,e))return e}(e);return cr.set(e,n),n}const cr=/* @__PURE__ */ new Map;function lr(e){return e.replace(/-([a-z])/g,(e,t)=>t.toUpperCase())}function I(e){return e.replace(/[A-Z]/g,e=>`-${e.toLowerCase()}`)}let ur;function dr(){if(ur===void 0){let e={};for(let t of F)e[t]=P[t].initial;ur={...e}}return{...ur}}function ei(e){let t=dr();for(let n of sn)t[n]=e[n];return t}function ti(e){let t=or(e);if(t!==void 0)return typeof t==`string`?[t]:t.longhands;let n=sr(e);return n===void 0?void 0:[n]}function ni(e,t,n){let[r,i,o,s]=t;switch(e.length){case 1:return[[r,e[0]],[i,e[0]],[o,e[0]],[s,e[0]]];case 2:return[[r,e[0]],[i,e[1]],[o,e[0]],[s,e[1]]];case 3:return[[r,e[0]],[i,e[1]],[o,e[2]],[s,e[1]]];case 4:return[[r,e[0]],[i,e[1]],[o,e[2]],[s,e[3]]];default:throw D(`Invalid ${a(n)}: expected one to four values`)}}const ri=[`paddingTop`,`paddingRight`,`paddingBottom`,`paddingLeft`],ii=[`marginTop`,`marginRight`,`marginBottom`,`marginLeft`],ai=[`top`,`right`,`bottom`,`left`];function L(e,t){return{expand:t,longhands:e}}const R={padding:L(ri,e=>ni(e,ri,`padding`)),margin:L(ii,e=>ni(e,ii,`margin`)),inset:L(ai,e=>ni(e,ai,`inset`)),gap:L([`rowGap`,`columnGap`],e=>{if(e.length===1)return[[`rowGap`,e[0]],[`columnGap`,e[0]]];if(e.length===2)return[[`rowGap`,e[0]],[`columnGap`,e[1]]];throw D(`Invalid gap: expected one or two values`)}),border:L([`borderStyle`,`borderColor`],e=>{if(e.length===0||e.length>2)throw D(`Invalid border: expected a style, a colour, or both`);let t=[],n=!1,r=!1;for(let i of e){let o=!1;try{P.borderStyle.parse(i),o=!0}catch{o=!1}if(o&&!n)n=!0,t.push([`borderStyle`,i]);else{if(r)throw D(`Invalid border "${a(e.join(` `))}": two colours`);r=!0,t.push([`borderColor`,i])}}return n||t.unshift([`borderStyle`,`single`]),r||t.push([`borderColor`,`default`]),t}),flex:L([`flexGrow`,`flexShrink`,`flexBasis`],e=>{if(e.length===0||e.length>3)throw D(`Invalid flex: expected one to three values`);if(e.length===1){let t=e[0].toLowerCase();if(t===`none`)return[[`flexGrow`,`0`],[`flexShrink`,`0`],[`flexBasis`,`auto`]];if(t===`initial`)return[[`flexGrow`,`0`],[`flexShrink`,`1`],[`flexBasis`,`auto`]]}let t=[],n;for(let[r,i]of e.entries())if((t.length===0||t.length===1&&ui.test(e[r-1]))&&ui.test(i))t.push(i);else if(n===void 0&&z(`flexBasis`,i))n=i;else throw D(`Invalid flex "${a(e.join(` `))}"`);return[[`flexGrow`,t[0]??`1`],[`flexShrink`,t[1]??`1`],[`flexBasis`,n??(t.length>0?`0`:`auto`)]]}),"flex-flow":L([`flexDirection`,`flexWrap`],e=>{if(e.length===0||e.length>2)throw D(`Invalid flex-flow: expected a direction, a wrap, or both`);let t,n;for(let r of e)if(t===void 0&&z(`flexDirection`,r))t=r;else if(n===void 0&&z(`flexWrap`,r))n=r;else throw D(`Invalid flex-flow "${a(e.join(` `))}"`);return[[`flexDirection`,t??`row`],[`flexWrap`,n??`nowrap`]]}),transition:L([`transitionProperty`,`transitionDuration`,`transitionTimingFunction`,`transitionDelay`],e=>{li(e,`transition`);let t,n,r,i;for(let o of e)if(oi.test(o)){if(n===void 0)n=o;else if(r===void 0)r=o;else throw D(`Invalid transition "${a(e.join(` `))}": a transition has a duration and a delay, and no third time`)}else if(i===void 0&&z(`transitionTimingFunction`,o))i=o;else if(t===void 0&&z(`transitionProperty`,o))t=o;else throw ci(o,`Invalid transition "${a(e.join(` `))}"`);return[[`transitionProperty`,t??`all`],[`transitionDuration`,n??`0s`],[`transitionTimingFunction`,i??`linear`],[`transitionDelay`,r??`0s`]]}),animation:L([`animationName`,`animationDuration`,`animationTimingFunction`,`animationDelay`,`animationIterationCount`,`animationDirection`,`animationFillMode`],e=>{li(e,`animation`);let t,n,r,i,o,s,c;for(let l of e)if(oi.test(l)){if(n===void 0)n=l;else if(r===void 0)r=l;else throw D(`Invalid animation "${a(e.join(` `))}": an animation has a duration and a delay, and no third time`)}else if(o===void 0&&si.test(l))o=l;else if(i===void 0&&z(`animationTimingFunction`,l))i=l;else if(s===void 0&&z(`animationDirection`,l))s=l;else if(c===void 0&&z(`animationFillMode`,l))c=l;else if(t===void 0&&z(`animationName`,l))t=l;else throw ci(l,`Invalid animation "${a(e.join(` `))}"`);return[[`animationName`,t??`none`],[`animationDuration`,n??`0s`],[`animationTimingFunction`,i??`linear`],[`animationDelay`,r??`0s`],[`animationIterationCount`,o??`1`],[`animationDirection`,s??`normal`],[`animationFillMode`,c??`none`]]})},oi=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?m?s$/i,si=/^(?:infinite|\d+(?:\.\d+)?|\.\d+)$/i;function ci(e,t){let n=a(e);return/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(e)?D(`${t}: "${n}" needs a unit here -- write ${n}ms or ${n}s, because a bare number in a shorthand is an iteration count`):D(`${t}: "${n}" is not part of it`)}function li(e,t){let n=0;for(let r of e)for(let i of r)if(i===`(`)n++;else if(i===`)`)n--;else if(i===`,`&&n===0)throw D(`Invalid ${a(t)} "${a(e.join(` `))}": one ${a(t)} at a time -- a comma-separated list is not read here, and several properties at one duration is "${a(t)}-property: a, b"`)}const ui=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;function z(e,t){try{return P[e].parse(t),!0}catch{return!1}}function di(e){let t=e.trim();for(let e of[t.toLowerCase(),I(t).toLowerCase()])if(Object.hasOwn(R,e))return R[e]}function ea(e){return di(e)!==void 0}function ta(e){return di(e)?.longhands}Object.setPrototypeOf(R,null),Object.keys(R),function(e){an=e}(ta);const na=[`inherit`,`initial`,`unset`];function B(e,t){let n=function(e){let t=e.trim().toLowerCase();return na.includes(t)?t:void 0}(t);return n?function(e){let t=ta(e)??ti(e);if(!t)throw ie(e);return t}(e).map(e=>({keyword:n,property:e})):ea(e)?function(e,t){let n=di(e);if(!n)throw D(`"${a(e)}" is not a shorthand`);return n.expand(function(e){let t=[],n=0,r=``;for(let i of e.trim())i===`(`?n++:i===`)`&&n--,n===0&&/\s/.test(i)?r&&=(t.push(r),``):r+=i;return r&&t.push(r),t}(t))}(e,t).map(([e,t])=>({property:e,value:P[e].parse(t)})):function(e,t){let n=or(e);if(n)return(typeof n==`string`?[[n,t]]:n.expand(t)).map(([e,t])=>[e,P[e].parse(t)]);let r=sr(e);if(!r)throw ie(e);return[[r,P[r].parse(t)]]}(e,t).map(([e,t])=>({property:e,value:t}))}const ra=/* @__PURE__ */ new Map;let ia=0;function aa(e,t){if(typeof t!=`string`&&typeof t!=`number`&&typeof t!=`boolean`)return B(e,String(t));let n=ra.get(e),r=n?.get(t);if(r)return r;let i=B(e,String(t));for(let e of i)Object.freeze(e);return Object.freeze(i),ia>=1024&&(ra.clear(),ia=0,n=void 0),n||(n=/* @__PURE__ */ new Map,ra.set(e,n)),n.set(t,i),ia++,i}function V(e,t,n){return(e===`inherit`||e===`unset`&&sn.includes(t))&&n?n[t]:P[t].initial}function oa(e){let t={};for(let[n,r]of Object.entries(e))for(let e of B(n,r)){if(e.keyword)throw D(`"${a(e.keyword)}" is a cascade keyword: it means nothing without a cascade to resolve it against`);t[e.property]=e.value}return t}function sa(e={},t){let n=t?ei(t):dr();for(let[r,i]of Object.entries(e))for(let e of B(r,i))n[e.property]=e.keyword?V(e.keyword,e.property,t):e.value;return n}function ca(e){return ea(e)||ar(e)}var H=class extends Set{add(e){throw TypeError(`Cannot add to the shared empty set that an answer of nothing is`)}};function U(e){return i(e)??l(e)}function la(e,t,n){if(e<256||t<256)return;if(e===t)return e;let r=c(U(e)),i=c(U(t)),[a,o,l]=s([r[0]+(i[0]-r[0])*n,r[1]+(i[1]-r[1])*n,r[2]+(i[2]-r[2])*n]);return dt(a,o,l)}const ua=[/* @__PURE__ */ new Map,/* @__PURE__ */ new Map,/* @__PURE__ */ new Map,/* @__PURE__ */ new Map];function W(e,t){if(e===-1||t<=0||t>=3)return da(e,t);let n=ua[t],r=n.get(e);if(r!==void 0)return r;let i=da(e,t);return n.set(e,i),i}function da(e,t){if(e===-1||t>=3)return e;if(t<=0)return-1;if(t===2?e<256:e<16)return e;let[n,r,i]=U(e);return st(u(n,r,i,t===2?2:1))}function eo(e,t){if(t>=3)return e;for(let n of ln)e[n]=W(e[n],t);if(t===0){let t=e;for(let e of un)t[e]=!1}return e}const to=[`checked`,`disabled`,`focus`,`focus-within`,`hover`],no=/[-_a-zA-Z]/,ro=/[-_a-zA-Z0-9]/;function G(e){return E(`SIGIL_SELECTOR_SYNTAX`,e)}var io=class{at=0;text;constructor(e){this.text=e}get done(){return this.at>=this.text.length}get peek(){return this.text[this.at]??``}ident(e){let t=``;for(;!this.done;){let e=this.peek;if(e===`\\`){let e=this.text[this.at+1];if(e===void 0)throw this.fail(`a trailing backslash escapes nothing`);t+=e,this.at+=2}else if(t===``?no.test(e):ro.test(e))t+=e,this.at++;else break}if(t===``)throw this.fail(`expected ${e}`);return t}space(){let e=this.at;for(;!this.done&&/\s/.test(this.peek);)this.at++;return this.at>e}fail(e){let t=this.done?`end of selector`:`"${a(this.text.slice(this.at,this.at+12))}"`;return G(`Invalid selector "${a(this.text.trim())}": ${e} at ${t}`)}};function ao(e){e.space();let t=e.at,n=[],r;for(;;){n.push({combinator:r,compound:oo(e)});let i=e.space(),a=e.peek;if(a===`>`||a===`+`||a===`~`)e.at++,e.space(),r=a===`>`?`child`:a===`+`?`next-sibling`:`later-sibling`;else{if(e.done||a===`,`){let r=e.text.slice(t,e.at).trim();return{key:uo(n[n.length-1].compound),source:r,specificity:rs(n),steps:n}}if(!i)throw e.fail(`expected a combinator`);r=`descendant`}}}function oo(e){let t=[];for(;;){let n=e.peek;if(n===`*`)e.at++,t.push({kind:`universal`});else if(n===`#`)e.at++,t.push({kind:`id`,name:e.ident(`an id`)});else if(n===`.`)e.at++,t.push({kind:`class`,name:e.ident(`a class name`)});else if(n===`:`)t.push(co(e));else if(n===`[`)throw e.fail(`attribute selectors are deliberately out -- a rule that can match on a prop makes a prop write restyle other elements; use a class or a state pseudo-class`);else if(no.test(n))t.push({kind:`type`,name:e.ident(`an element type`)});else if(t.length===0)throw e.fail(`expected an element type, a class, an id, or *`);else break;if(e.done)break}return{simples:t}}const so=/^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/i;function co(e){if(e.at++,e.peek===`:`)throw e.fail(`pseudo-elements do not exist here -- there is no box to generate content into`);let t=e.ident(`a pseudo-class`).toLowerCase();if(to.includes(t))return{kind:`state`,name:t};if(t===`first-child`)return{kind:`first-child`};if(t===`last-child`)return{kind:`last-child`};if(t===`nth-child`)return function(e){let t=lo(e,`nth-child`).trim().toLowerCase();if(t===`odd`)return{kind:`nth-child`,a:2,b:1};if(t===`even`)return{kind:`nth-child`,a:2,b:0};if(/^[+-]?\d+$/.test(t))return{kind:`nth-child`,a:0,b:Number(t)};let n=so.exec(t);if(!n)throw G(`Invalid :nth-child("${a(t)}"): expected odd, even, or an+b`);let r=n[1];return{kind:`nth-child`,a:r===``||r===`+`?1:r===`-`?-1:Number(r),b:n[3]===void 0?0:Number(`${n[2]}${n[3]}`)}}(e);if(t===`not`)return function(e){let t=lo(e,`not`);return{kind:`not`,selectors:t.split(`,`).map(e=>{let n=new io(e.trim());if(n.done)throw G(`Invalid :not("${a(t)}"): empty`);let r=oo(n);if(n.space(),!n.done)throw G(`Invalid :not("${a(t)}"): combinators are not allowed inside :not()`);return r})}}(e);throw G(`Unknown pseudo-class ":${a(t)}" in "${a(e.text.trim())}": there is ${[...to].map(e=>`:${e}`).join(`, `)}, :first-child, :last-child, :nth-child(), and :not()`)}function lo(e,t){if(e.peek!==`(`)throw e.fail(`expected an argument for :${a(t)}()`);e.at++;let n=e.at,r=1;for(;!e.done;){let t=e.peek;if(t===`(`)r++;else if(t===`)`&&--r===0){let t=e.text.slice(n,e.at);return e.at++,t}e.at++}throw e.fail(`expected a closing parenthesis for :${a(t)}()`)}function uo(e){let t,n;for(let r of e.simples){if(r.kind===`id`)return`#${r.name}`;r.kind===`class`?t=r.name:r.kind===`type`&&(n=r.name)}return t===void 0?n??`*`:`.${t}`}function es(e,t){return[e[0]+t[0],e[1]+t[1],e[2]+t[2]]}function ts(e,t){return e[0]-t[0]||e[1]-t[1]||e[2]-t[2]}const K=[0,0,0];function ns(e){return e.simples.reduce((e,t)=>es(e,function(e){switch(e.kind){case`id`:return[1,0,0];case`type`:return[0,0,1];case`universal`:return K;case`not`:return e.selectors.reduce((e,t)=>{let n=ns(t);return ts(n,e)>0?n:e},K);default:return[0,1,0]}}(t)),K)}function rs(e){return e.reduce((e,t)=>es(e,ns(t.compound)),K)}function is(e){let t=/* @__PURE__ */ new Set,n=e=>{for(let r of e.simples)r.kind===`state`?t.add(r.name):r.kind===`not`&&r.selectors.forEach(n)};for(let t=0;t<e.steps.length-1;t++)n(e.steps[t].compound);return t}function as(e){let t=e=>e.simples.some(e=>e.kind===`first-child`||e.kind===`last-child`||e.kind===`nth-child`||e.kind===`not`&&e.selectors.some(t));return e.steps.some(e=>t(e.compound))}function os(e){return e.parent?.children??[]}function q(e){if(!e.parent)return{count:1,index:1};let t=os(e);return{count:t.length,index:t.indexOf(e)+1}}function ss(e){let{index:t}=q(e);return t>1?os(e)[t-2]:void 0}function cs(e,t,n){if(t===0)return e===n;let r=(e-n)/t;return Number.isInteger(r)&&r>=0}function ls(e,t){switch(e.kind){case`universal`:return!0;case`type`:return t.type===e.name;case`id`:return t.id===e.name;case`class`:return t.classes?.includes(e.name)??!1;case`state`:return t.states?.includes(e.name)??!1;case`first-child`:{let{index:e}=q(t);return e===1}case`last-child`:{let{count:e,index:n}=q(t);return n>0&&n===e}case`nth-child`:{let{index:n}=q(t);return n>0&&cs(n,e.a,e.b)}case`not`:for(let n of e.selectors)if(us(n,t))return!1;return!0}}function us(e,t){for(let n of e.simples)if(!ls(n,t))return!1;return!0}function ds(e,t){return J(e.steps,e.steps.length-1,t)}function J(e,t,n){if(!us(e[t].compound,n))return!1;if(t===0)return!0;switch(e[t].combinator){case`child`:return n.parent?J(e,t-1,n.parent):!1;case`next-sibling`:{let r=ss(n);return r?J(e,t-1,r):!1}case`later-sibling`:{let r=os(n);for(let i=r.indexOf(n)-1;i>=0;i--)if(J(e,t-1,r[i]))return!0;return!1}default:for(let r=n.parent;r;r=r.parent)if(J(e,t-1,r))return!0;return!1}}const Y=[`base`,`components`,`utilities`],ec=[`framework`,`theme`,`app`],X={__proto__:null,"prefers-color-scheme":{field:`colorScheme`,values:[`light`,`dark`]},"prefers-reduced-motion":{field:`reducedMotion`,values:[`no-preference`,`reduce`]}},tc=Object.freeze({colorLevel:3,colorScheme:`dark`,height:24,reducedMotion:`no-preference`,width:80});function nc(e,t){for(let n of e)if(!rc(n,t))return!1;return!0}function rc(e,t){for(let n of e)if(ic(n,t))return!0;return!1}function ic(e,t){for(let n of e)if(!ac(n,t))return!1;return!0}function ac(e,t){if(e.keyword!==void 0){let n=X[e.feature];return n!==void 0&&t[n.field]===e.keyword}let n=e.feature===`width`?t.width:e.feature===`height`?t.height:t.colorLevel;switch(e.kind){case`boolean`:return n!==0;case`min`:return n>=e.value;case`max`:return n<=e.value;default:return n===e.value}}const oc=[`color-level`,`height`,`prefers-color-scheme`,`prefers-reduced-motion`,`width`];function sc(e,t={}){let n=new cc(e),r=n.read(t.layer??`components`,[],!1);return Object.freeze({keyframes:n.keyframes,origin:t.origin??`app`,rules:Object.freeze(r)})}var cc=class{#e=0;#t=0;keyframes=/* @__PURE__ */ new Map;#n;constructor(e){this.#n=e}read(e,t,n){let r=[];for(;;){if(this.#a(),this.#r){if(n)throw this.#h(`unclosed block`);return r}if(this.#i===`}`){if(!n)throw this.#h(`unexpected "}"`);return this.#e++,r}this.#i===`@`?r.push(...this.#c(e,t)):r.push(this.#s(e,t))}}get#r(){return this.#e>=this.#n.length}get#i(){return this.#n[this.#e]??``}#a(){for(;;){for(;!this.#r&&/\s/.test(this.#i);)this.#e++;if(this.#n.startsWith(`/*`,this.#e)){let e=this.#n.indexOf(`*/`,this.#e+2);if(e===-1)throw this.#h(`unterminated comment`);this.#e=e+2}else return}}#o(e){let t=this.#e,n=0;for(;!this.#r;){let r=this.#i;if(this.#n.startsWith(`/*`,this.#e)){let e=this.#n.indexOf(`*/`,this.#e+2);if(e===-1)throw this.#h(`unterminated comment`);this.#e=e+2}else{if(r===`(`||r===`[`)n++;else if(r===`)`||r===`]`)n--;else if(n===0&&e.includes(r)){let e=nl(this.#n.slice(t,this.#e));return this.#e++,{stopped:r,text:e}}this.#e++}}return{stopped:``,text:nl(this.#n.slice(t,this.#e))}}#s(e,t){let n=this.#e,r=this.#o(`{};`);if(r.stopped!==`{`)throw this.#h(`expected "{" after a selector`,n);let i=this.#m(n,()=>function(e){let t=new io(e),n=[];for(;;){if(n.push(ao(t)),t.space(),t.done)return n;if(t.peek!==`,`)throw t.fail(`expected a comma or the end of the selector`);t.at++}}(r.text)),a=this.#o(`}`);if(a.stopped!==`}`)throw this.#h(`unclosed rule`,n);return Object.freeze({declarations:Object.freeze(this.#p(a.text,n)),layer:e,media:t,order:this.#t++,selectors:Object.freeze(i)})}#c(e,t){let n=this.#e;this.#e++,lc.lastIndex=this.#e;let r=lc.exec(this.#n);if(!r)throw this.#h(`expected the name of an at-rule after "@"`,n);this.#e=lc.lastIndex;let i=r[0].toLowerCase(),o=this.#o(`{;`),s=o.text,c=o.stopped===`{`;if(!c&&o.stopped!==`;`)throw this.#h(`unclosed @${a(i)}`,n);if(i===`layer`){if(!c)throw this.#h(`the layer order is fixed -- base, then components, then utilities -- so there is nothing for a bare "@layer" to declare`,n);return this.read(this.#f(s,n),t,!0)}if(i===`media`){if(!c)throw this.#h(`expected "{" after a media query`,n);let r=this.#m(n,()=>function(e){let t=e.split(`,`).map(e=>il(e)).filter(e=>e.length>0);if(t.length===0)throw Z(`Invalid media query "${a(e.trim())}": it asks nothing`);return Object.freeze(t)}(s));return this.read(e,[...t,r],!0)}if(i===`keyframes`){if(!c)throw this.#h(`expected "{" after a @keyframes name`,n);if(t.length>0)throw this.#h(`@keyframes cannot sit inside @media: an animation is resolved by name with no media context, so there is nothing to choose between two blocks of one name`,n);return this.#l(s,n),[]}throw this.#h(`unknown at-rule "@${a(i)}": there is @layer, @media and @keyframes`,n)}#l(e,t){let n=e.trim();if(!uc.test(n))throw this.#h(`invalid @keyframes name "${a(n)}": expected an identifier`,t);let r=[];for(;;){if(this.#a(),this.#r)throw this.#h(`unclosed @keyframes ${a(n)}`,t);if(this.#i===`}`){this.#e++;break}let e=this.#e,i=this.#o(`{};`);if(i.stopped!==`{`)throw this.#h(`expected "{" after a keyframe selector in @keyframes ${a(n)}`,e);let o=this.#o(`}`);if(o.stopped!==`}`)throw this.#h(`unclosed keyframe in @keyframes ${a(n)}`,e);let s=Object.freeze(this.#d(o.text,e));for(let t of this.#u(i.text,e))r.push(Object.freeze({declarations:s,offset:t}))}r.sort((e,t)=>e.offset-t.offset),this.keyframes.set(n,Object.freeze(r))}#u(e,t){let n=[];for(let r of e.split(`,`)){let e=r.trim().toLowerCase();if(e===`from`){n.push(0);continue}if(e===`to`){n.push(1);continue}let i=/^(\d+(?:\.\d+)?|\.\d+)%$/.exec(e);if(!i)throw this.#h(`invalid keyframe selector "${a(r.trim())}": expected from, to, or a percentage`,t);let o=Number(i[1]);if(o>100)throw this.#h(`invalid keyframe selector "${a(r.trim())}": a percentage past 100% is past the end of the animation`,t);n.push(o/100)}if(n.length===0)throw this.#h(`a keyframe needs a selector: from, to, or a percentage`,t);return n}#d(e,t){let n=[];for(let r of el(e)){let e=r.trim();if(e===``)continue;let i=tl(e,`:`);if(i===-1)throw this.#h(`expected "property: value" in "${a(e)}"`,t);let o=e.slice(0,i).trim(),s=e.slice(i+1).trim();if(dc.test(s))throw this.#h(`"!important" means nothing inside @keyframes: there is no cascade here for it to invert`,t);if(s===``)throw this.#h(`no value for "${a(o)}"`,t);for(let e of this.#m(t,()=>B(o,s))){if(e.keyword)throw this.#h(`"${a(e.keyword)}" means nothing inside @keyframes: there is no parent here to inherit from and no cascade to resolve it against`,t);n.push([e.property,e.value])}}return n}#f(e,t){let n=e.trim().toLowerCase();if(Y.includes(n))return n;throw this.#h(`unknown layer "${a(e.trim())}": the layers are fixed, and they are ${Y.join(`, `)}`,t)}#p(e,t){let n=[];for(let r of el(e)){let e=r.trim();if(e===``)continue;let i=tl(e,`:`);if(i===-1)throw this.#h(`expected "property: value" in "${a(e)}"`,t);let o=e.slice(0,i).trim(),s=e.slice(i+1).trim(),c=dc.test(s);if(c&&(s=s.replace(dc,``).trim()),s===``)throw this.#h(`no value for "${a(o)}"`,t);for(let e of this.#m(t,()=>B(o,s)))n.push({...e,important:c})}return n}#m(e,t){try{return t()}catch(t){if(t instanceof re){let n=t.code;throw this.#h(t.sentence,e,n)}throw t}}#h(e,t=this.#e,n){let r=`Invalid stylesheet (line ${function(e,t){let n=1;for(let r=0;r<t&&r<e.length;r++)e[r]===`
`&&n++;return n}(this.#n,t)}): ${e}`;return E(n===void 0?`SIGIL_STYLESHEET_SYNTAX`:n,r)}};const lc=/[-a-zA-Z]+/y,uc=/^[A-Za-z_][\w-]*$/,dc=/!\s*important\s*$/i;function el(e){let t=[],n=0,r=0;for(let i=0;i<e.length;i++){let a=e[i];a===`(`||a===`[`?n++:a===`)`||a===`]`?n--:a===`;`&&n===0&&(t.push(e.slice(r,i)),r=i+1)}return t.push(e.slice(r)),t}function tl(e,t){let n=0;for(let r=0;r<e.length;r++){let i=e[r];if(i===`(`||i===`[`)n++;else if(i===`)`||i===`]`)n--;else if(i===t&&n===0)return r}return-1}function nl(e){return e.replace(/\/\*[\s\S]*?\*\//g,` `)}const rl=/^(min-|max-)?([-a-z]+)(?:\s*:\s*(.+))?$/i;function Z(e){return E(`SIGIL_STYLESHEET_SYNTAX`,e)}function il(e){let t=e.trim();if(t===``)return[];let n=[],r=0;for(;;){for(;r<t.length&&/\s/.test(t[r]);)r++;if(r>=t.length)break;if(t[r]!==`(`)throw Z(`Invalid media query "${a(t)}": expected a parenthesised feature test at "${a(t.slice(r,r+12))}"`);let e=t.indexOf(`)`,r);if(e===-1)throw Z(`Invalid media query "${a(t)}": unclosed feature test`);for(n.push(al(t.slice(r+1,e),t)),r=e+1;r<t.length&&/\s/.test(t[r]);)r++;if(r>=t.length)break;if(!/^and\b/i.test(t.slice(r)))throw Z(`Invalid media query "${a(t)}": expected "and" at "${a(t.slice(r,r+12))}"`);r+=3}return Object.freeze(n)}function al(e,t){let n=rl.exec(e.trim());if(!n)throw Z(`Invalid media feature "${a(e.trim())}" in "${a(t)}"`);let r=n[1]?.toLowerCase(),i=n[2].toLowerCase(),o=n[3];if(!oc.includes(i))throw Z(`Unknown media feature "${a(i)}" in "${a(t)}": there is ${oc.join(`, `)}`);if(o===void 0){if(r)throw Z(`Media feature "${a(r)}${a(i)}" in "${a(t)}" needs a value`);if(Object.hasOwn(X,i))throw Z(`Media feature "${a(i)}" in "${a(t)}" needs a value: it is always set, so asking whether it is would say nothing`);return Object.freeze({feature:i,kind:`boolean`,value:0})}if(Object.hasOwn(X,i)){if(r)throw Z(`Media feature "${a(r)}${a(i)}" in "${a(t)}" takes no range: "${a(i)}" has values rather than an order`);let e=X[i].values,n=o.trim().toLowerCase();if(!e.includes(n))throw Z(`Invalid value "${a(o.trim())}" for media feature "${a(i)}": expected ${e.join(` or `)}`);return Object.freeze({feature:i,keyword:n,kind:`exact`,value:0})}let s=Number(o.trim());if(!/^\d+$/.test(o.trim())||!Number.isSafeInteger(s))throw Z(`Invalid value "${a(o.trim())}" for media feature "${a(i)}": expected a whole number of 0 or more`);return Object.freeze({feature:i,kind:r===`min-`?`min`:r===`max-`?`max`:`exact`,value:s})}function ol(e,t,n,r){if(t!==r)return t?1:-1;let i=t?-1:1;return i*(ec.indexOf(e.origin)-ec.indexOf(n.origin))||i*(Y.indexOf(e.rule.layer)-Y.indexOf(n.rule.layer))||ts(e.specificity,n.specificity)||e.order-n.order}const sl=new Map(F.map((e,t)=>[e,t]));let cl;const ll=/* @__PURE__ */ new Set,ul=[];function Q(e,t,n,r,i,a){if(e===void 0)return a;let{generation:o,seen:s,stamp:c}=r;for(let r of e){let e=r.matched,l=e.order,u=c[l]===o?s[l]:-1;u>=0&&ts(i[u].specificity,e.specificity)>=0||nc(e.rule.media,n)&&ds(r.selector,t)&&(u>=0?i[u]=e:(c[l]=o,s[l]=a,i[a++]=e))}return a}const dl={facts:void 0,next:/* @__PURE__ */ new WeakMap};function eu(){return{buckets:void 0,importants:void 0,positional:void 0,reaching:void 0,sibling:void 0}}var tu=class{media;#e;#t;#n=/* @__PURE__ */ new Set;#r=[];constructor(e=[],t=tc){this.media=t;for(let t of e)this.add(t)}get sheets(){return this.#r}add(e){return this.#r.push(e),this.#i(),this}remove(e){let t=!1;for(let n=this.#r.length-1;n>=0;n--)this.#r[n]===e&&(this.#r.splice(n,1),t=!0);return t&&this.#i(),t}replace(e,t){let n=!1;for(let r=0;r<this.#r.length;r++)this.#r[r]===e&&(this.#r[r]=t,n=!0);if(!n)throw at(Error,`SIGIL_CASCADE_SHEET_MISSING`,`Cannot replace a stylesheet that is not in the cascade`);return this.#i(),this}onChange(e){return this.#n.add(e),()=>{this.#n.delete(e)}}#i(){this.#t=void 0,this.#e=void 0;let e=[...this.#n];for(let t of e)this.#n.has(t)&&t()}keyframes(e){if(!this.#e){let e=/* @__PURE__ */ new Map;for(let t of ec)for(let n of this.#r)if(n.origin===t)for(let[t,r]of n.keyframes)e.set(t,r);this.#e=e}return this.#e.get(e)}reaches(e){let t=this.#o();if(!t.reaching){let e=/* @__PURE__ */ new Set;for(let t of this.#r)for(let n of t.rules)for(let t of n.selectors)for(let n of is(t))e.add(n);t.reaching=e}return t.reaching.has(e)}readsSiblings(){let e=this.#o();if(e.sibling===void 0){let t=!1;e:for(let e of this.#r)for(let n of e.rules)for(let e of n.selectors)for(let n of e.steps)if(n.combinator===`next-sibling`||n.combinator===`later-sibling`){t=!0;break e}e.sibling=t}return e.sibling}readsPosition(){let e=this.#o();return e.positional===void 0&&(e.positional=this.readsSiblings()||this.#r.some(e=>e.rules.some(e=>e.selectors.some(e=>as(e))))),e.positional}important(e,t,n){let r=this.#o();if(!r.importants){let e=/* @__PURE__ */ new Set;for(let t of this.#r)for(let n of t.rules)for(let t of n.declarations)t.important&&e.add(t.property);r.importants=e}if(!r.importants.has(t))return;let i,a,o=[],s=this.#a(e,o);for(let e=0;e<s;e++){let n=o[e];for(let e of n.rule.declarations)e.property!==t||!e.important||i!==void 0&&ol(n,!0,i,!0)<0||(i=n,a=e)}if(a!==void 0)return a.keyword?V(a.keyword,t,n):a.value}match(e){let t=[];return this.#a(e,t),t}#a(e,t){let n=this.#s(),r=n.spare??{generation:0,seen:new Int32Array(n.rules),stamp:new Float64Array(n.rules)};n.spare=void 0,r.generation++;let{type:i,id:a,classes:o}=e,s=this.media,c=Q(n.universal,e,s,r,t,0);c=Q(n.types.get(i),e,s,r,t,c),a!==void 0&&(c=Q(n.ids.get(a),e,s,r,t,c));for(let i of o??ul)c=Q(n.classes.get(i),e,s,r,t,c);return n.spare=r,c}resolveSheets(e,t){let n=t?ei(t):dr(),r=cl??{generation:0,matched:[],stamp:new Float64Array(F.length),winner:new Int32Array(F.length)};cl=void 0;let{matched:i,stamp:a,winner:o}=r,s=this.#a(e,i),c=++r.generation,l,u;for(let e=0;e<s;e++){let r=i[e],s=r.rule.declarations;for(let d=0;d<s.length;d++){let f=s[d],p=f.property,m=f.important,h=sl.get(p),g=h===void 0?u?.get(p):a[h]===c?o[h]:void 0;if(g!==void 0&&ol(r,m,i[g>>1],(g&1)==1)<0)continue;let _=e<<1|!!m;h===void 0?(u??=/* @__PURE__ */ new Map).set(p,_):(a[h]=c,o[h]=_),n[p]=f.keyword?V(f.keyword,p,t):f.value,m&&(l??=/* @__PURE__ */ new Set).add(p)}}i.fill(void 0,0,s),cl=r;let d=this.media.colorLevel;return{colorLevel:d,locked:l??ll,style:eo(n,d)}}resolve(e,t={}){let n=this.resolveSheets(e,t.parent);return t.props?nu(n,t.props,t.parent,n.style):n.style}#o(){return this.#t??=function(e){let t=dl;for(let n of e){if(!Object.isFrozen(n)||!Object.isFrozen(n.rules))return eu();let e=t.next.get(n);e===void 0&&(e={facts:void 0,next:/* @__PURE__ */ new WeakMap},t.next.set(n,e)),t=e}return t.facts??=eu()}(this.#r)}#s(){let e=this.#o();if(e.buckets)return e.buckets;let t=/* @__PURE__ */ new Map,n=/* @__PURE__ */ new Map,r=/* @__PURE__ */ new Map,i=[],a=0;for(let e of this.#r)for(let o of e.rules){let s=a++;for(let a of o.selectors){let c={matched:Object.freeze({order:s,origin:e.origin,rule:o,specificity:a.specificity}),selector:a},l=a.key;if(l===`*`){i.push(c);continue}let u=l[0]===`#`?n:l[0]===`.`?t:r,d=u===r?l:l.slice(1),f=u.get(d);f?f.push(c):u.set(d,[c])}}return e.buckets={classes:t,ids:n,rules:a,spare:void 0,types:r,universal:i},e.buckets}};function $(e,t,n){return nu(e,t,n,{...e.style})}function nu(e,t,n,r){let{colorLevel:i,locked:a}=e;for(let[e,i]of Object.entries(t))if(i!==void 0)for(let t of aa(e,i))a.has(t.property)||(r[t.property]=t.keyword?V(t.keyword,t.property,n):t.value);return eo(r,i)}const ru={ascii:[`+`,`-`,`+`,`|`,`+`,`-`,`+`,`|`],bold:[`┏`,`━`,`┓`,`┃`,`┛`,`━`,`┗`,`┃`],double:[`╔`,`═`,`╗`,`║`,`╝`,`═`,`╚`,`║`],round:[`╭`,`─`,`╮`,`│`,`╯`,`─`,`╰`,`│`],single:[`┌`,`─`,`┐`,`│`,`┘`,`─`,`└`,`│`]},iu=d(39);function au(e){if(e.length===0)throw TypeError(`A gradient needs at least one colour stop`);return e.map(e=>{let t=typeof e==`string`?O(e):e;if(!Number.isInteger(t)||t<256)throw TypeError(`Invalid gradient stop ${a(String(e))}: a stop must be a 24-bit colour such as '#ff8800', because a palette colour has no channels of its own to blend`);return t})}function ou(e,t){if(t<=0)return()=>-1;if(t===1){let t=W(e[0],1);return()=>t}return n=>W(function(e,t){if(e.length===1)return e[0];let n=t*(e.length-1),r=Math.min(Math.floor(n),e.length-2),i=n-r;return i===0?e[r]:la(e[r],e[r+1],i)}(e,n),t)}function su(e){return p(e.level),e.level??f()}function cu(e,t,n={}){if(!Number.isInteger(t)||t<0)throw TypeError(`Invalid gradient length ${a(String(t))}: expected a whole number`);let r=ou(au(e),su(n));return Array.from({length:t},(e,n)=>r(t>1?n/(t-1):0))}function lu(e){let t=[],n=0;for(let r of e.matchAll(m()))r.index>n&&t.push({sequence:!1,value:e.slice(n,r.index)}),t.push({sequence:!0,value:r[0]}),n=r.index+r[0].length;return n<e.length&&t.push({sequence:!1,value:e.slice(n)}),t}function uu(e,t,n={}){let r=au(t),i=su(n);if(i===0||e===``)return e;let a=e.split(`
`),o=ee(a.map(e=>h(e))),s=ou(r,i);return a.map(e=>function(e,t,n){let r=``,i=0,a,o=!1;for(let s of lu(e))if(s.sequence)r+=s.value,a=void 0;else for(let e of _(s.value)){let s=g(e);if(s===0){r+=e;continue}let c=n(t>1?(i+(s-1)/2)/(t-1):0);c!==a&&(r+=d(en(c,!1)),a=c,o=!0),r+=e,i+=s}return o?r+iu:r}(e,o,s)).join(`
`)}function du(e,t,n={}){let r=au(t),i=su(n),o=n.padding??1,s=ru[n.border??`round`];if(s===void 0)throw TypeError(`Unknown border "${a(String(n.border))}"`);if(!Number.isInteger(o)||o<0)throw TypeError(`Invalid padding ${a(String(o))}: expected a whole number`);let[c,l,u,f,p,m,g,_]=s,v=e.split(`
`),y=ee(v.map(e=>h(e)))+o*2,b=y+2,x=ou(r,i),S=(e,t)=>{if(i===0)return e;let n=x(b>1?t/(b-1):0);return d(en(n,!1))+e+iu},C=(e,t)=>{let n=S(e[0],0);for(let e=1;e<=y;e++)n+=S(t,e);return n+S(e[1],b-1)},w=` `.repeat(o),T=v.map(e=>{let t=` `.repeat(y-o*2-h(e));return S(_,0)+w+e+t+w+S(f,b-1)});return[C([c,u],l),...T,C([g,p],m)].join(`
`)}const ed=Object.freeze({layout:new H,paint:new H,restyled:0,settled:new H});var td=class{#e;#t=/* @__PURE__ */ new Map;#n=/* @__PURE__ */ new Map;#r=/* @__PURE__ */ new Map;#i=/* @__PURE__ */ new Map;#a=/* @__PURE__ */ new Set;#o=/* @__PURE__ */ new Set;#s=/* @__PURE__ */ new Set;#c=!0;#l;constructor(e,t={}){this.#e=e,this.#l=t.incremental===!0}get incremental(){return this.#l}styleOf(e){return this.#n.get(e)}levelOf(e){return this.#t.get(e)?.colorLevel}touchProps(e){this.#o.add(e)}touchClasses(e){this.#p(e),this.#e.readsSiblings()&&this.#m(e)}touchState(e,t){this.#e.reaches(t)?this.touchClasses(e):this.#s.add(e)}touchChildren(e){if(this.#e.readsPosition())this.#p(e);else for(let t of e.children??[])(this.#r.get(t)!==e||this.#i.get(t)!==v(t))&&this.#p(t)}touchSheets(){this.#c=!0}touchMedia(){this.#c=!0}update(e){if(this.#l&&!this.#c&&this.#a.size===0&&this.#o.size===0&&this.#s.size===0&&this.#n.has(e))return ed;let t=/* @__PURE__ */ new Set,n=/* @__PURE__ */ new Set,r=/* @__PURE__ */ new Set,i=this.#c?void 0:this.#a,a=this.#s,o=i===void 0||!this.#l?void 0:this.#u(e),s=0,c=[{forced:!1,node:e,parent:void 0}];for(let e=c.pop();e!==void 0;e=c.pop()){let{forced:l,node:u,parent:d}=e,f=l||i===void 0||i.has(u)||a.has(u),p=this.#n.get(u),m=p,h=[];f||m===void 0?(m=this.#f(u,d),s++,h=p===void 0?rd:id(p,m),p!==void 0&&h.length===0&&(m=this.#d(u,p,m)),r.add(u)):this.#o.has(u)&&(m=$(this.#t.get(u),u.props??{},d),this.#n.set(u,m),h=id(p,m),h.length===0&&(m=this.#d(u,p,m)),r.add(u)),h.length>0&&(n.add(u),h.some(e=>cn.has(e))&&t.add(u));let g=!(i===void 0||i.has(u))&&h.length>0,_=g||o===void 0?u.children:o.get(u);if(_!==void 0)for(let e=_.length-1;e>=0;e--)c.push({forced:g,node:_[e],parent:m})}return this.#a=/* @__PURE__ */ new Set,this.#o=/* @__PURE__ */ new Set,this.#s=/* @__PURE__ */ new Set,this.#c=!1,{layout:t,paint:n,restyled:s,settled:r}}#u(e){let t=/* @__PURE__ */ new Map,n=/* @__PURE__ */ new Set,r=r=>{let i=r;for(;i!==e&&!n.has(i);){let e=i.parent;if(e===void 0)return!1;n.add(i);let r=t.get(e);r?r.push(i):t.set(e,[i]),i=e}return!0};for(let e of[this.#a,this.#o,this.#s])for(let t of e)if(!r(t))return;return t}forget(e){let t=[e];for(let e=t.pop();e!==void 0;e=t.pop()){this.#t.delete(e),this.#n.delete(e),this.#r.delete(e),this.#i.delete(e),this.#a.delete(e),this.#o.delete(e),this.#s.delete(e);for(let n of e.children??[])t.push(n)}}#d(e,t,n){return t!==n&&function(e,t){for(let n of F)if(!nd(e[n],t[n]))return!1;return!0}(t,n)?(this.#n.set(e,t),t):n}#f(e,t){let n=this.#e.resolveSheets(e,t);this.#t.set(e,n),this.#r.set(e,e.parent),this.#i.set(e,v(e));let r=e.props?$(n,e.props,t):n.style;return this.#n.set(e,r),r}#p(e){let t=[e];for(let e=t.pop();e!==void 0;e=t.pop()){this.#a.add(e);let n=e.children??[];for(let e=n.length-1;e>=0;e--)t.push(n[e])}}#m(e){for(let t of e.parent?.children??[])t!==e&&this.#p(t)}};function nd(e,t){if(e===t)return!0;if(typeof e!=`object`||typeof t!=`object`||e===null||t===null||Array.isArray(e)!==Array.isArray(t))return!1;let n=Object.keys(e);if(n.length!==Object.keys(t).length)return!1;for(let r of n)if(!Object.hasOwn(t,r)||!nd(e[r],t[r]))return!1;return!0}const rd=F;function id(e,t){let n=[];for(let r of F){let i=e[r],a=t[r];i!==a&&(typeof i!=`object`||typeof a!=`object`||i===null||a===null||i.type!==a.type||i.value!==a.value)&&n.push(r)}return n}const ad=`@layer utilities {
  .flex-row { flex-direction: row }
  .flex-row-reverse { flex-direction: row-reverse }
  .flex-col { flex-direction: column }
  .flex-col-reverse { flex-direction: column-reverse }
  .nowrap { flex-wrap: nowrap }
  .wrap { flex-wrap: wrap }
  .wrap-reverse { flex-wrap: wrap-reverse }
  .justify-start { justify-content: flex-start }
  .justify-end { justify-content: flex-end }
  .justify-center { justify-content: center }
  .justify-between { justify-content: space-between }
  .justify-around { justify-content: space-around }
  .justify-evenly { justify-content: space-evenly }
  .items-start { align-items: flex-start }
  .items-end { align-items: flex-end }
  .items-center { align-items: center }
  .items-stretch { align-items: stretch }
  .self-auto { align-self: auto }
  .self-start { align-self: flex-start }
  .self-end { align-self: flex-end }
  .self-center { align-self: center }
  .self-stretch { align-self: stretch }
  .content-start { align-content: flex-start }
  .content-end { align-content: flex-end }
  .content-center { align-content: center }
  .content-stretch { align-content: stretch }
  .content-between { align-content: space-between }
  .content-around { align-content: space-around }
  .box-border { box-sizing: border-box }
  .box-content { box-sizing: content-box }
  .border-none { border-style: none }
  .border-single { border-style: single }
  .border-double { border-style: double }
  .border-round { border-style: round }
  .border-bold { border-style: bold }
  .border-ascii { border-style: ascii }
  .static { position: static }
  .relative { position: relative }
  .absolute { position: absolute }
  .fixed { position: fixed }
  .overflow-visible { overflow: visible }
  .overflow-hidden { overflow: hidden }
  .overflow-scroll { overflow: scroll }
  .overflow-auto { overflow: auto }
  .visible { visibility: visible }
  .invisible { visibility: hidden }
  .text-left { text-align: left }
  .text-center { text-align: center }
  .text-right { text-align: right }
  .case-none { text-transform: none }
  .case-uppercase { text-transform: uppercase }
  .case-lowercase { text-transform: lowercase }
  .case-capitalize { text-transform: capitalize }
  .truncate-clip { text-overflow: clip }
  .truncate-ellipsis { text-overflow: ellipsis }
  .truncate-ellipsis-start { text-overflow: ellipsis-start }
  .truncate-ellipsis-middle { text-overflow: ellipsis-middle }
  .whitespace-normal { white-space: normal }
  .whitespace-pre { white-space: pre }
  .whitespace-nowrap { white-space: nowrap }
  .display-flex { display: flex }
  .display-none { display: none }
  .flex { display: flex }
  .hidden { display: none }
  .bold { bold: true }
  .not-bold { bold: false }
  .dim { dim: true }
  .not-dim { dim: false }
  .italic { italic: true }
  .not-italic { italic: false }
  .underline { underline: true }
  .not-underline { underline: false }
  .strike { strikethrough: true }
  .not-strike { strikethrough: false }
  .overline { overline: true }
  .not-overline { overline: false }
  .inverse { inverse: true }
  .not-inverse { inverse: false }
  .p-0 { padding-top: 0; padding-right: 0; padding-bottom: 0; padding-left: 0 }
  .m-0 { margin-top: 0; margin-right: 0; margin-bottom: 0; margin-left: 0 }
  .p-1 { padding-top: 1; padding-right: 1; padding-bottom: 1; padding-left: 1 }
  .m-1 { margin-top: 1; margin-right: 1; margin-bottom: 1; margin-left: 1 }
  .p-2 { padding-top: 2; padding-right: 2; padding-bottom: 2; padding-left: 2 }
  .m-2 { margin-top: 2; margin-right: 2; margin-bottom: 2; margin-left: 2 }
  .p-3 { padding-top: 3; padding-right: 3; padding-bottom: 3; padding-left: 3 }
  .m-3 { margin-top: 3; margin-right: 3; margin-bottom: 3; margin-left: 3 }
  .p-4 { padding-top: 4; padding-right: 4; padding-bottom: 4; padding-left: 4 }
  .m-4 { margin-top: 4; margin-right: 4; margin-bottom: 4; margin-left: 4 }
  .p-5 { padding-top: 5; padding-right: 5; padding-bottom: 5; padding-left: 5 }
  .m-5 { margin-top: 5; margin-right: 5; margin-bottom: 5; margin-left: 5 }
  .p-6 { padding-top: 6; padding-right: 6; padding-bottom: 6; padding-left: 6 }
  .m-6 { margin-top: 6; margin-right: 6; margin-bottom: 6; margin-left: 6 }
  .p-7 { padding-top: 7; padding-right: 7; padding-bottom: 7; padding-left: 7 }
  .m-7 { margin-top: 7; margin-right: 7; margin-bottom: 7; margin-left: 7 }
  .p-8 { padding-top: 8; padding-right: 8; padding-bottom: 8; padding-left: 8 }
  .m-8 { margin-top: 8; margin-right: 8; margin-bottom: 8; margin-left: 8 }
  .m-auto { margin-top: auto; margin-right: auto; margin-bottom: auto; margin-left: auto }
  .px-0 { padding-left: 0; padding-right: 0 }
  .mx-0 { margin-left: 0; margin-right: 0 }
  .px-1 { padding-left: 1; padding-right: 1 }
  .mx-1 { margin-left: 1; margin-right: 1 }
  .px-2 { padding-left: 2; padding-right: 2 }
  .mx-2 { margin-left: 2; margin-right: 2 }
  .px-3 { padding-left: 3; padding-right: 3 }
  .mx-3 { margin-left: 3; margin-right: 3 }
  .px-4 { padding-left: 4; padding-right: 4 }
  .mx-4 { margin-left: 4; margin-right: 4 }
  .px-5 { padding-left: 5; padding-right: 5 }
  .mx-5 { margin-left: 5; margin-right: 5 }
  .px-6 { padding-left: 6; padding-right: 6 }
  .mx-6 { margin-left: 6; margin-right: 6 }
  .px-7 { padding-left: 7; padding-right: 7 }
  .mx-7 { margin-left: 7; margin-right: 7 }
  .px-8 { padding-left: 8; padding-right: 8 }
  .mx-8 { margin-left: 8; margin-right: 8 }
  .mx-auto { margin-left: auto; margin-right: auto }
  .py-0 { padding-top: 0; padding-bottom: 0 }
  .my-0 { margin-top: 0; margin-bottom: 0 }
  .py-1 { padding-top: 1; padding-bottom: 1 }
  .my-1 { margin-top: 1; margin-bottom: 1 }
  .py-2 { padding-top: 2; padding-bottom: 2 }
  .my-2 { margin-top: 2; margin-bottom: 2 }
  .py-3 { padding-top: 3; padding-bottom: 3 }
  .my-3 { margin-top: 3; margin-bottom: 3 }
  .py-4 { padding-top: 4; padding-bottom: 4 }
  .my-4 { margin-top: 4; margin-bottom: 4 }
  .py-5 { padding-top: 5; padding-bottom: 5 }
  .my-5 { margin-top: 5; margin-bottom: 5 }
  .py-6 { padding-top: 6; padding-bottom: 6 }
  .my-6 { margin-top: 6; margin-bottom: 6 }
  .py-7 { padding-top: 7; padding-bottom: 7 }
  .my-7 { margin-top: 7; margin-bottom: 7 }
  .py-8 { padding-top: 8; padding-bottom: 8 }
  .my-8 { margin-top: 8; margin-bottom: 8 }
  .my-auto { margin-top: auto; margin-bottom: auto }
  .pt-0 { padding-top: 0 }
  .mt-0 { margin-top: 0 }
  .pt-1 { padding-top: 1 }
  .mt-1 { margin-top: 1 }
  .pt-2 { padding-top: 2 }
  .mt-2 { margin-top: 2 }
  .pt-3 { padding-top: 3 }
  .mt-3 { margin-top: 3 }
  .pt-4 { padding-top: 4 }
  .mt-4 { margin-top: 4 }
  .pt-5 { padding-top: 5 }
  .mt-5 { margin-top: 5 }
  .pt-6 { padding-top: 6 }
  .mt-6 { margin-top: 6 }
  .pt-7 { padding-top: 7 }
  .mt-7 { margin-top: 7 }
  .pt-8 { padding-top: 8 }
  .mt-8 { margin-top: 8 }
  .mt-auto { margin-top: auto }
  .pr-0 { padding-right: 0 }
  .mr-0 { margin-right: 0 }
  .pr-1 { padding-right: 1 }
  .mr-1 { margin-right: 1 }
  .pr-2 { padding-right: 2 }
  .mr-2 { margin-right: 2 }
  .pr-3 { padding-right: 3 }
  .mr-3 { margin-right: 3 }
  .pr-4 { padding-right: 4 }
  .mr-4 { margin-right: 4 }
  .pr-5 { padding-right: 5 }
  .mr-5 { margin-right: 5 }
  .pr-6 { padding-right: 6 }
  .mr-6 { margin-right: 6 }
  .pr-7 { padding-right: 7 }
  .mr-7 { margin-right: 7 }
  .pr-8 { padding-right: 8 }
  .mr-8 { margin-right: 8 }
  .mr-auto { margin-right: auto }
  .pb-0 { padding-bottom: 0 }
  .mb-0 { margin-bottom: 0 }
  .pb-1 { padding-bottom: 1 }
  .mb-1 { margin-bottom: 1 }
  .pb-2 { padding-bottom: 2 }
  .mb-2 { margin-bottom: 2 }
  .pb-3 { padding-bottom: 3 }
  .mb-3 { margin-bottom: 3 }
  .pb-4 { padding-bottom: 4 }
  .mb-4 { margin-bottom: 4 }
  .pb-5 { padding-bottom: 5 }
  .mb-5 { margin-bottom: 5 }
  .pb-6 { padding-bottom: 6 }
  .mb-6 { margin-bottom: 6 }
  .pb-7 { padding-bottom: 7 }
  .mb-7 { margin-bottom: 7 }
  .pb-8 { padding-bottom: 8 }
  .mb-8 { margin-bottom: 8 }
  .mb-auto { margin-bottom: auto }
  .pl-0 { padding-left: 0 }
  .ml-0 { margin-left: 0 }
  .pl-1 { padding-left: 1 }
  .ml-1 { margin-left: 1 }
  .pl-2 { padding-left: 2 }
  .ml-2 { margin-left: 2 }
  .pl-3 { padding-left: 3 }
  .ml-3 { margin-left: 3 }
  .pl-4 { padding-left: 4 }
  .ml-4 { margin-left: 4 }
  .pl-5 { padding-left: 5 }
  .ml-5 { margin-left: 5 }
  .pl-6 { padding-left: 6 }
  .ml-6 { margin-left: 6 }
  .pl-7 { padding-left: 7 }
  .ml-7 { margin-left: 7 }
  .pl-8 { padding-left: 8 }
  .ml-8 { margin-left: 8 }
  .ml-auto { margin-left: auto }
  .gap-0 { row-gap: 0; column-gap: 0 }
  .gap-x-0 { column-gap: 0 }
  .gap-y-0 { row-gap: 0 }
  .gap-1 { row-gap: 1; column-gap: 1 }
  .gap-x-1 { column-gap: 1 }
  .gap-y-1 { row-gap: 1 }
  .gap-2 { row-gap: 2; column-gap: 2 }
  .gap-x-2 { column-gap: 2 }
  .gap-y-2 { row-gap: 2 }
  .gap-3 { row-gap: 3; column-gap: 3 }
  .gap-x-3 { column-gap: 3 }
  .gap-y-3 { row-gap: 3 }
  .gap-4 { row-gap: 4; column-gap: 4 }
  .gap-x-4 { column-gap: 4 }
  .gap-y-4 { row-gap: 4 }
  .gap-5 { row-gap: 5; column-gap: 5 }
  .gap-x-5 { column-gap: 5 }
  .gap-y-5 { row-gap: 5 }
  .gap-6 { row-gap: 6; column-gap: 6 }
  .gap-x-6 { column-gap: 6 }
  .gap-y-6 { row-gap: 6 }
  .gap-7 { row-gap: 7; column-gap: 7 }
  .gap-x-7 { column-gap: 7 }
  .gap-y-7 { row-gap: 7 }
  .gap-8 { row-gap: 8; column-gap: 8 }
  .gap-x-8 { column-gap: 8 }
  .gap-y-8 { row-gap: 8 }
  .w-0 { width: 0 }
  .w-1 { width: 1 }
  .w-2 { width: 2 }
  .w-3 { width: 3 }
  .w-4 { width: 4 }
  .w-5 { width: 5 }
  .w-6 { width: 6 }
  .w-7 { width: 7 }
  .w-8 { width: 8 }
  .w-9 { width: 9 }
  .w-10 { width: 10 }
  .w-11 { width: 11 }
  .w-12 { width: 12 }
  .w-auto { width: auto }
  .w-1\\/2 { width: 50% }
  .w-1\\/3 { width: 33% }
  .w-2\\/3 { width: 67% }
  .w-1\\/4 { width: 25% }
  .w-3\\/4 { width: 75% }
  .w-full { width: 100% }
  .min-w-0 { min-width: 0 }
  .max-w-none { max-width: none }
  .h-0 { height: 0 }
  .h-1 { height: 1 }
  .h-2 { height: 2 }
  .h-3 { height: 3 }
  .h-4 { height: 4 }
  .h-5 { height: 5 }
  .h-6 { height: 6 }
  .h-7 { height: 7 }
  .h-8 { height: 8 }
  .h-9 { height: 9 }
  .h-10 { height: 10 }
  .h-11 { height: 11 }
  .h-12 { height: 12 }
  .h-auto { height: auto }
  .h-1\\/2 { height: 50% }
  .h-1\\/3 { height: 33% }
  .h-2\\/3 { height: 67% }
  .h-1\\/4 { height: 25% }
  .h-3\\/4 { height: 75% }
  .h-full { height: 100% }
  .min-h-0 { min-height: 0 }
  .max-h-none { max-height: none }
  .grow { flex-grow: 1 }
  .grow-0 { flex-grow: 0 }
  .shrink { flex-shrink: 1 }
  .shrink-0 { flex-shrink: 0 }
  .basis-0 { flex-basis: 0 }
  .basis-auto { flex-basis: auto }
  .top-0 { top: 0 }
  .top-1 { top: 1 }
  .top-2 { top: 2 }
  .top-3 { top: 3 }
  .top-4 { top: 4 }
  .top-5 { top: 5 }
  .top-6 { top: 6 }
  .top-7 { top: 7 }
  .top-8 { top: 8 }
  .right-0 { right: 0 }
  .right-1 { right: 1 }
  .right-2 { right: 2 }
  .right-3 { right: 3 }
  .right-4 { right: 4 }
  .right-5 { right: 5 }
  .right-6 { right: 6 }
  .right-7 { right: 7 }
  .right-8 { right: 8 }
  .bottom-0 { bottom: 0 }
  .bottom-1 { bottom: 1 }
  .bottom-2 { bottom: 2 }
  .bottom-3 { bottom: 3 }
  .bottom-4 { bottom: 4 }
  .bottom-5 { bottom: 5 }
  .bottom-6 { bottom: 6 }
  .bottom-7 { bottom: 7 }
  .bottom-8 { bottom: 8 }
  .left-0 { left: 0 }
  .left-1 { left: 1 }
  .left-2 { left: 2 }
  .left-3 { left: 3 }
  .left-4 { left: 4 }
  .left-5 { left: 5 }
  .left-6 { left: 6 }
  .left-7 { left: 7 }
  .left-8 { left: 8 }
  .inset-0 { top: 0; right: 0; bottom: 0; left: 0 }
  .z-0 { z-index: 0 }
  .z-1 { z-index: 1 }
  .z-2 { z-index: 2 }
  .z-3 { z-index: 3 }
  .z-4 { z-index: 4 }
  .z-5 { z-index: 5 }
  .z-6 { z-index: 6 }
  .z-7 { z-index: 7 }
  .z-8 { z-index: 8 }
  .text-black { color: black }
  .bg-black { background-color: black }
  .border-black { border-color: black }
  .text-red { color: red }
  .bg-red { background-color: red }
  .border-red { border-color: red }
  .text-green { color: green }
  .bg-green { background-color: green }
  .border-green { border-color: green }
  .text-yellow { color: yellow }
  .bg-yellow { background-color: yellow }
  .border-yellow { border-color: yellow }
  .text-blue { color: blue }
  .bg-blue { background-color: blue }
  .border-blue { border-color: blue }
  .text-magenta { color: magenta }
  .bg-magenta { background-color: magenta }
  .border-magenta { border-color: magenta }
  .text-cyan { color: cyan }
  .bg-cyan { background-color: cyan }
  .border-cyan { border-color: cyan }
  .text-white { color: white }
  .bg-white { background-color: white }
  .border-white { border-color: white }
  .text-bright-black { color: brightblack }
  .bg-bright-black { background-color: brightblack }
  .border-bright-black { border-color: brightblack }
  .text-bright-red { color: brightred }
  .bg-bright-red { background-color: brightred }
  .border-bright-red { border-color: brightred }
  .text-bright-green { color: brightgreen }
  .bg-bright-green { background-color: brightgreen }
  .border-bright-green { border-color: brightgreen }
  .text-bright-yellow { color: brightyellow }
  .bg-bright-yellow { background-color: brightyellow }
  .border-bright-yellow { border-color: brightyellow }
  .text-bright-blue { color: brightblue }
  .bg-bright-blue { background-color: brightblue }
  .border-bright-blue { border-color: brightblue }
  .text-bright-magenta { color: brightmagenta }
  .bg-bright-magenta { background-color: brightmagenta }
  .border-bright-magenta { border-color: brightmagenta }
  .text-bright-cyan { color: brightcyan }
  .bg-bright-cyan { background-color: brightcyan }
  .border-bright-cyan { border-color: brightcyan }
  .text-bright-white { color: brightwhite }
  .bg-bright-white { background-color: brightwhite }
  .border-bright-white { border-color: brightwhite }
  .border { border-style: single }
}
`;let od;function sd(){return od??=sc(ad)}export{S as A,P as C,t as D,I as E,re as O,cn as S,ar as T,sa as _,uu as a,tr as b,tu as c,sc as d,U as f,H as g,da as h,id as i,x as k,$ as l,la as m,ad as n,du as o,W as p,td as r,cu as s,sd as t,tc as u,ca as v,F as w,er as x,oa as y};