/* Khaad premium satellite map engine (three.js r149 + GSAP, HyperFrames-safe: everything is a function of t).
   Reads window.MAPDATA (built by tools/mapkit.py). Times in MAPDATA are FRACTIONS of the scene duration (0..1),
   so a scene re-times itself when DUR changes. World units = Web-Mercator px at zoom D.z / 100. */
(function(){
const D=window.MAPDATA, DUR=D.dur;
const $=id=>document.getElementById(id);
const cl=(v,a,b)=>Math.max(a,Math.min(b,v)), fade=(t,a,b)=>cl((t-a)/(b-a),0,1);
const io=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2, oc=x=>1-Math.pow(1-x,3), sio=x=>.5-.5*Math.cos(Math.PI*x);
const back=x=>{const c1=2.0,c3=c1+1;return 1+c3*Math.pow(x-1,3)+c1*Math.pow(x-1,2)};
const lerp=(a,b,u)=>a+(b-a)*u;
const F=f=>f*DUR;                      // fraction -> seconds
const loads=[];const TL=new THREE.TextureLoader();
const R=new THREE.WebGLRenderer({canvas:$('gl'),antialias:true,preserveDrawingBuffer:true,alpha:true});
R.setPixelRatio(1);R.setSize(1920,1080,false);R.outputEncoding=THREE.sRGBEncoding;R.setClearColor(0x000000,0);
function tex(src){let t;loads.push(new Promise(res=>{t=TL.load(src,res,undefined,res)}));t.encoding=THREE.sRGBEncoding;t.anisotropy=R.capabilities.getMaxAnisotropy();t.minFilter=THREE.LinearMipmapLinearFilter;return t}
const S=new THREE.Scene();
const C=new THREE.PerspectiveCamera(34,1920/1080,0.02,4000);

/* ---------- globe intro: whole Earth in space, then dive into the flat satellite map ---------- */
const G=D.globe;let RG=null,SG,CG,earth;
if(G){
  RG=new THREE.WebGLRenderer({canvas:$('glG'),antialias:true,preserveDrawingBuffer:true,alpha:true});RG.setPixelRatio(1);RG.setSize(1920,1080,false);RG.outputEncoding=THREE.sRGBEncoding;
  SG=new THREE.Scene();SG.background=new THREE.Color(0x03050a);CG=new THREE.PerspectiveCamera(34,1920/1080,0.001,200);
  const gt=new THREE.TextureLoader().load('assets/map/globe.jpg');loads.push(new Promise(res=>{const i=new Image();i.onload=res;i.onerror=res;i.src='assets/map/globe.jpg'}));
  gt.encoding=THREE.sRGBEncoding;gt.anisotropy=RG.capabilities.getMaxAnisotropy();
  earth=new THREE.Mesh(new THREE.SphereGeometry(1,192,128),new THREE.MeshBasicMaterial({map:gt}));SG.add(earth);
  SG.add(new THREE.Mesh(new THREE.SphereGeometry(1.035,96,64),new THREE.ShaderMaterial({transparent:true,side:THREE.BackSide,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:'varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
    fragmentShader:'varying vec3 vN;varying vec3 vV;void main(){float f=pow(1.-abs(dot(vN,vV)),2.2);gl_FragColor=vec4(vec3(.35,.6,1.)*f*1.5,f);}'})));
  let s=11;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;const p=[],c=[];
  for(let i=0;i<2600;i++){const u=rnd()*2-1,a=rnd()*Math.PI*2,r=60+rnd()*10,q=Math.sqrt(1-u*u);p.push(r*q*Math.cos(a),r*u,r*q*Math.sin(a));const b=.35+rnd()*.65;c.push(b,b,b*1.05)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));
  SG.add(new THREE.Points(g,new THREE.PointsMaterial({size:1.6,sizeAttenuation:false,vertexColors:true})));
}
function sph(lon,lat,r){const ph=(lon+180)/360*Math.PI*2,th=(90-lat)/180*Math.PI;return new THREE.Vector3(-Math.cos(ph)*Math.sin(th)*r,Math.cos(th)*r,Math.sin(ph)*Math.sin(th)*r)}
function globeFrame(t){
  if(!G)return;const end=F(G.f);const a=1-fade(t,end-.35,end);$('glG').style.opacity=a;if(a<=0)return;
  const u=sio(cl(t/end,0,1)),u2=1-Math.pow(1-cl(t/end,0,1),2.4);
  const lon=lerp(G.from[0],G.to[0],u),lat=lerp(G.from[1],G.to[1],u),r=lerp(1+G.alt0,1+G.alt1,u2);
  earth.rotation.y=0;CG.position.copy(sph(lon,lat,r));CG.up.copy(sph(lon,lat+.5,1).sub(sph(lon,lat,1)).normalize());CG.lookAt(0,0,0);CG.updateMatrixWorld(true);RG.render(SG,CG);
}

/* ---------- satellite planes with grade + distance haze ---------- */
const U={hz0:{value:10},hz1:{value:40},haze:{value:new THREE.Color(D.haze||0x8fa6c2)},sep:{value:D.sepia||0}};
const satVS='varying vec2 vU;varying float vD;void main(){vU=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vD=-mv.z;gl_Position=projectionMatrix*mv;}';
const satFS='uniform sampler2D map;uniform float fe;uniform float po;uniform float sep;uniform float hz0;uniform float hz1;uniform vec3 haze;varying vec2 vU;varying float vD;'+
 'void main(){vec4 c=texture2D(map,vU);vec3 col=c.rgb;'+
 'float l=dot(col,vec3(.299,.587,.114));col=mix(vec3(l),col,1.08);col=col*vec3(1.02,1.0,.97);vec3 sp=vec3(l*1.07+.05,l*.95+.03,l*.74);col=mix(col,sp,sep);'+   // gentle warm grade
 'float e=min(min(vU.x,1.-vU.x),min(vU.y,1.-vU.y));float h=smoothstep(hz0,hz1,vD);'+
 'gl_FragColor=vec4(mix(col,haze,h*.85),smoothstep(0.,fe,e)*po);\n#include <encodings_fragment>\n}';
function plane(p,src,fe,y,ro){
  const m=new THREE.ShaderMaterial({uniforms:Object.assign({map:{value:tex(src)},fe:{value:fe},po:{value:1}},U),transparent:true,depthWrite:false,vertexShader:satVS,fragmentShader:satFS});
  const me=new THREE.Mesh(new THREE.PlaneGeometry(p.w,p.h),m);me.rotation.x=-Math.PI/2;me.position.set(p.x+p.w/2,y,p.z+p.h/2);me.renderOrder=ro;S.add(me);return me}
plane(D.outer,'assets/map/outer.jpg',.04,0,-2);
plane(D.base,'assets/map/base.jpg',.025,0,0);
const PM=(D.patches||[]).map((p,i)=>({p,m:plane(p,'assets/map/'+p.name+'.'+(p.ext||'jpg'),p.fe||.1,0,1+i).material}));

/* ---------- drifting clouds + their shadows (procedural, seeded by world position) ---------- */
const nz='float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}'+
 'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}'+
 'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}';
function cloudMat(shadow){return new THREE.ShaderMaterial({transparent:true,depthWrite:false,
  uniforms:Object.assign({tm:{value:0},sc:{value:D.cloud.sc},op:{value:0},sh:{value:shadow?1:0}},U),
  vertexShader:'varying vec2 vW;varying float vD;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xz;vec4 mv=viewMatrix*w;vD=-mv.z;gl_Position=projectionMatrix*mv;}',
  fragmentShader:'uniform float tm;uniform float sc;uniform float op;uniform float sh;uniform float hz0;uniform float hz1;uniform vec3 haze;varying vec2 vW;varying float vD;'+nz+
  'void main(){vec2 p=vW*sc+vec2(tm*.035,tm*.012)+(sh>.5?vec2(.06,.05):vec2(0.));float c=fbm(p);float m=smoothstep(.56,.82,c)*smoothstep(.0,.35,fbm(p*.35+3.1));'+
  'vec3 col=sh>.5?vec3(0.):mix(vec3(1.),haze,smoothstep(hz0,hz1,vD)*.6);float a=m*op*(sh>.5?.32:.78);gl_FragColor=vec4(col,a);\n#include <encodings_fragment>\n}'})}
const CS=new THREE.Mesh(new THREE.PlaneGeometry(D.outer.w,D.outer.h),cloudMat(true));CS.rotation.x=-Math.PI/2;CS.position.set(D.outer.x+D.outer.w/2,0,D.outer.z+D.outer.h/2);CS.renderOrder=20;S.add(CS);
const CC=new THREE.Mesh(new THREE.PlaneGeometry(D.outer.w,D.outer.h),cloudMat(false));CC.rotation.x=-Math.PI/2;CC.position.set(D.outer.x+D.outer.w/2,D.cloud.h,D.outer.z+D.outer.h/2);CC.renderOrder=60;S.add(CC);

/* ---------- fills (country highlight PNGs in base space) ---------- */
const fills=(D.fills||[]).map(f=>{const m=new THREE.MeshBasicMaterial({map:tex('assets/map/'+f.img),transparent:true,depthWrite:false,opacity:0});
  const me=new THREE.Mesh(new THREE.PlaneGeometry(D.base.w,D.base.h),m);me.rotation.x=-Math.PI/2;me.position.set(D.base.x+D.base.w/2,0,D.base.z+D.base.h/2);me.renderOrder=25;S.add(me);return{f,m}});

/* ---------- screen-steady ribbons ---------- */
const ribVS='attribute vec3 nrm;attribute float al;attribute float sd;uniform float w;varying float vA;varying float vS;void main(){vA=al;vS=sd;gl_Position=projectionMatrix*modelViewMatrix*vec4(position+nrm*sd*w,1.);}';
const ribFS='uniform float p0;uniform float prog;uniform vec3 col;uniform vec3 col2;uniform float split;uniform float op;uniform float dash;uniform float dn;uniform float glow;varying float vA;varying float vS;'+
 'void main(){if(vA>prog||vA<p0)discard;float e=glow>.5?pow(1.-abs(vS),2.):1.-smoothstep(.55,1.,abs(vS));float d=mix(1.,step(.45,fract(vA*dn)),dash);'+
 'vec3 c=vA>split?col2:col;float tip=glow>.5?0.:smoothstep(.0,.004,prog-vA);gl_FragColor=vec4(c,e*op*d);\n#include <encodings_fragment>\n}';
function ribbon(polys,col,ro,y,o){o=o||{};
  const pos=[],nor=[],al=[],sd=[],idx=[];let base=0;
  for(const P of polys){const n=P.length;let L=[0];for(let i=1;i<n;i++)L.push(L[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));const T=L[n-1]||1;
    for(let i=0;i<n;i++){const a=P[Math.max(i-1,0)],b=P[Math.min(i+1,n-1)];const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1;
      for(const s of[-1,1]){pos.push(P[i][0],y,P[i][1]);nor.push(-dz/l,0,dx/l);al.push(L[i]/T);sd.push(s)}
      if(i<n-1){const k=base+i*2;idx.push(k,k+1,k+2,k+1,k+3,k+2)}}
    base+=n*2}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('nrm',new THREE.Float32BufferAttribute(nor,3));
  g.setAttribute('al',new THREE.Float32BufferAttribute(al,1));g.setAttribute('sd',new THREE.Float32BufferAttribute(sd,1));g.setIndex(idx);
  const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:o.add?THREE.AdditiveBlending:THREE.NormalBlending,vertexShader:ribVS,fragmentShader:ribFS,
    uniforms:{p0:{value:0},prog:{value:0},w:{value:.01},col:{value:new THREE.Color(col)},col2:{value:new THREE.Color(o.col2||col)},split:{value:2},op:{value:1},dash:{value:o.dash?1:0},dn:{value:o.dn||60},glow:{value:o.glow?1:0}}});
  const me=new THREE.Mesh(g,m);me.renderOrder=ro;me.frustumCulled=false;S.add(me);return m}

const borders=(D.borders||[]).map((b,i)=>({b,sh:ribbon(b.polys,0x000000,30+i*2,0,{}),ln:ribbon(b.polys,b.color,31+i*2,0,{dash:b.dash,dn:b.dn||400})}));

const routes=(D.routes||[]).map((r,i)=>{
  const crv=new THREE.CatmullRomCurve3(r.pts.map(p=>new THREE.Vector3(p[0],0,p[1])),false,'centripetal');
  const P=crv.getSpacedPoints(1200).map(v=>[v.x,v.z]);
  return{r,crv,gl:ribbon([P],r.color,50+i*4,0,{glow:1,add:1,col2:0xff2a2a}),sh:ribbon([P],0x000000,51+i*4,0,{}),
         ln:ribbon([P],r.color,52+i*4,0,{dash:r.dash,dn:r.dn||90,col2:r.stopColor||0xff2a2a})}});

/* glow sprites + rings */
const gc=document.createElement('canvas');gc.width=gc.height=128;{const g=gc.getContext('2d'),q=g.createRadialGradient(64,64,0,64,64,64);
  q.addColorStop(0,'rgba(255,255,255,1)');q.addColorStop(.25,'rgba(255,255,255,.75)');q.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=q;g.fillRect(0,0,128,128)}
const GT=new THREE.CanvasTexture(gc);
function spr(col,ro){const m=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:GT,color:col,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0}));m.rotation.x=-Math.PI/2;m.renderOrder=ro||70;S.add(m);return m}
function ring(col){const m=new THREE.Mesh(new THREE.RingGeometry(.82,1,96),new THREE.MeshBasicMaterial({color:col,transparent:true,depthWrite:false,opacity:0,side:THREE.DoubleSide}));m.rotation.x=-Math.PI/2;m.renderOrder=65;S.add(m);return m}
const heads=routes.map(o=>({o,core:spr(0xffffff,72),halo:spr(o.r.color,71)}));
const dots=(D.dots||[]).map(d=>{const c=spr(d.color||0xffd23f,73),h=spr(d.color||0xffd23f,72);c.position.set(d.at[0],0,d.at[1]);h.position.set(d.at[0],0,d.at[1]);return{d,c,h}});
const pulses=(D.pulses||[]).map(p=>({p,rs:[0,1,2].map(()=>{const r=ring(p.color);r.position.set(p.at[0],0,p.at[1]);return r})}));

/* ---------- camera ---------- */
const K=D.keys;
function camAt(t){const f=t/DUR;let i=0;while(i<K.length-2&&f>K[i+1][0])i++;
  const a=K[i],b=K[i+1],u=sio(cl((f-a[0])/(b[0]-a[0]),0,1));const c=a.map((v,j)=>lerp(v,b[j],u));
  const dr=D.drift||0;  // slow living drift
  return{x:c[1],z:c[2],d:c[3]*(1-.012*Math.sin(t*.35)),p:(c[4]+dr*.6*Math.sin(t*.27))*Math.PI/180,b:(c[5]+dr*Math.sin(t*.21))*Math.PI/180}}

/* ---------- HTML anchors ---------- */
const v3=new THREE.Vector3();
function put(id,x,z,a,sc){const el=$(id);if(!el)return;v3.set(x,0,z).project(C);const on=v3.z<1&&Math.abs(v3.x)<1.35&&Math.abs(v3.y)<1.35;
  el.style.transform='translate('+((v3.x+1)/2*1920).toFixed(1)+'px,'+((1-v3.y)/2*1080).toFixed(1)+'px)';el.style.opacity=on?a:0;
  const p=$(id+'P');if(p)p.style.transform='scale('+(sc===undefined?1:sc).toFixed(3)+')';}
const win=(t,o)=>fade(t,F(o.t0),F(o.t0)+.25)*(o.t1!=null?1-fade(t,F(o.t1)-.25,F(o.t1)):1);

/* ---------- film grain (deterministic: seed from frame index) ---------- */
const gr=$('grainT');

function frame(t){
  globeFrame(t);
  const c=camAt(t),sp=Math.sin(c.p),cp=Math.cos(c.p);
  C.position.set(c.x-Math.sin(c.b)*sp*c.d,cp*c.d,c.z+Math.cos(c.b)*sp*c.d);C.up.set(0,1,0);C.lookAt(c.x,0,c.z);C.updateMatrixWorld(true);
  C.near=Math.max(c.d*.004,1e-6);C.far=c.d*80;C.updateProjectionMatrix();
  const nearK=fade(c.d,K[0][3]*.03,K[0][3]*.3);U.hz0.value=c.d*(1.05+2.5*(1-nearK));U.hz1.value=c.d*(3.2+8*(1-nearK));
  PM.forEach(({p,m})=>{m.uniforms.po.value=1-fade(c.d,Math.max(p.w,p.h)*2.2,Math.max(p.w,p.h)*4.5)});
  const px=c.d*.0011;
  CC.material.uniforms.tm.value=CS.material.uniforms.tm.value=t;
  const cop=(D.cloud.op||.5)*(1-.6*fade(c.d,D.cloud.dHi||1e9,D.cloud.dHi*1.6||1e9));
  const cz=fade(c.d,K[0][3]*.05,K[0][3]*.2);CC.material.uniforms.op.value=cop*cz;CS.material.uniforms.op.value=cop*cz;
  fills.forEach(({f,m})=>{m.opacity=(f.op||.3)*win(t,f)*(f.pulse?(.8+.2*Math.sin(t*3)):1)});
  borders.forEach(({b,sh,ln})=>{const pr=io(fade(t,F(b.t0),F(b.t1)));const wm=b.w||1;
    ln.uniforms.prog.value=sh.uniforms.prog.value=pr;ln.uniforms.w.value=px*2.1*wm;sh.uniforms.w.value=px*3.8*wm;sh.uniforms.op.value=.5;
    const o=b.out!=null?1-fade(t,F(b.out)-.3,F(b.out)):1;ln.uniforms.op.value=o;sh.uniforms.op.value=.5*o});
  routes.forEach(({r,crv,gl,sh,ln},i)=>{
    const pr=io(fade(t,F(r.t0),F(r.t1)))*(r.stopAt!=null?r.stopAt:1);
    const all=r.ghost?1:pr;
    ln.uniforms.prog.value=r.ghost?Math.max(pr,fade(t,F(r.t0),F(r.t0)+.4)):pr;sh.uniforms.prog.value=ln.uniforms.prog.value;gl.uniforms.prog.value=pr;
    ln.uniforms.w.value=px*2.4;sh.uniforms.w.value=px*4.2;sh.uniforms.op.value=.55;gl.uniforms.w.value=px*11;gl.uniforms.op.value=.35;
    if(r.stopAt!=null){const red=fade(t,F(r.stopT),F(r.stopT)+.35);ln.uniforms.split.value=r.stopAt;gl.uniforms.split.value=r.stopAt;
      ln.uniforms.col2.value.setRGB(lerp(.62,1,red),lerp(.66,.16,red),lerp(.7,.16,red));gl.uniforms.col2.value.setRGB(1,.16,.16)}
    const h=heads[i];const hp=crv.getPointAt(Math.max(pr,.0001));h.core.position.set(hp.x,0,hp.z);h.halo.position.set(hp.x,0,hp.z);
    const vis=(r.nohead?0:1)*fade(t,F(r.t0),F(r.t0)+.2)*(r.headOut!=null?1-fade(t,F(r.headOut),F(r.headOut)+.3):1);
    const stopped=r.stopAt!=null&&t>F(r.stopT);
    const blink=stopped?(.55+.45*Math.sin(t*9)):1;
    const s1=px*16,s2=px*(70+(stopped?20*Math.sin(t*9):0));h.core.scale.set(s1,s1,1);h.halo.scale.set(s2,s2,1);
    h.core.material.opacity=vis;h.halo.material.opacity=vis*.9*blink;
    if(stopped)h.halo.material.color.set(0xff2a2a);else h.halo.material.color.set(r.color)});
  pulses.forEach(({p,rs})=>{rs.forEach((r,k)=>{const ph=((t-F(p.t0))/1.5+k/3)%1;const a=t>F(p.t0)?win(t,p):0;r.material.opacity=a*(1-ph)*.9;const s=px*((p.r0||14)+ph*(p.r1||150));r.scale.set(s,s,1)})});
  dots.forEach(({d,c:cc,h})=>{const a=fade(t,F(d.t0),F(d.t0)+.2);const s1=px*(d.s||12),s2=px*(d.s||12)*4.2;cc.scale.set(s1,s1,1);h.scale.set(s2,s2,1);cc.material.opacity=a;h.material.opacity=a*.55*(1+.25*Math.sin(t*4+d.at[0]))});
  R.render(S,C);
  // anchors
  (D.pins||[]).forEach(p=>{const a=win(t,p);put(p.id,p.at[0],p.at[1],a,back(fade(t,F(p.t0),F(p.t0)+.35)));const L=$(p.id+'L');if(L)L.style.opacity=fade(t,F(p.t0)+.2,F(p.t0)+.5)});
  (D.tags||[]).forEach(g=>{put(g.id,g.at[0],g.at[1],win(t,g));const el=$(g.id+'I');if(el){const k=oc(fade(t,F(g.t0),F(g.t0)+.35));
    el.style.transform=(g.stamp?'translate(-50%,-50%) rotate(-6deg) scale('+(1.6-.6*k).toFixed(3)+')':'translateY('+((1-k)*14).toFixed(1)+'px)')}});
  if(gr)gr.setAttribute('seed',String(Math.floor(t*24)%97));
  const ttl=$('ttl');if(ttl&&D.title){ttl.style.opacity=win(t,D.title);}
}
window.__hf=window.__hf||{};window.__hf.buildReady=window.__hf.buildReady||{};
window.__hf.buildReady.map=Promise.all(loads).then(()=>frame(0));
const st={t:0};const tl=gsap.timeline({paused:true});
tl.to(st,{t:DUR,duration:DUR,ease:'none',onUpdate:()=>frame(st.t)},0);
window.__timelines=window.__timelines||{};window.__timelines["main"]=tl;
})();
