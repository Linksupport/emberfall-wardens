// Canvas painter: board, units, overlays, motion. game.js owns state.
const C={ink:"#f5ecdf",gold:"#f3c552",ember:"#ff7a3c",red:"#d8584f",green:"#7cb98b",blue:"#74a7d6",violet:"#a07ad6",dim:"#9c8b78",bg:"#0c0a09"};
const K={blade:["#f3c552","◆"],archer:["#74a7d6","✦"],lancer:["#7cb98b","▲"],mender:["#f5ecdf","✚"],brute:["#d8584f","■"],slinger:["#ff7a3c","●"],shaman:["#a07ad6","✹"]};
const cl=(v,a,b)=>v<a?a:v>b?b:v, kd=u=>K[u&&u.kind]||[C.dim,"?"], now=()=>performance.now();
const list=v=>!v?[]:Array.isArray(v)?v:typeof v.values==="function"?[...v.values()]:[];
const rr=(c,x,y,w,h,r)=>{c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();};
const hash=(x,y)=>{let h=(x*374761393+y*668265263)^0x5bf03635;h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967295;};

export function drawUnit(c,u,cx,cy,sz,o={}){
  const k=kd(u), s=sz*0.5;
  c.save(); c.globalAlpha*=o.alpha==null?1:o.alpha;
  c.fillStyle="rgba(0,0,0,0.38)"; c.beginPath(); c.ellipse(cx,cy+s*0.72,s*0.78,s*0.3,0,0,7); c.fill();
  if(u.alive===false){
    c.fillStyle="#3b332b"; c.beginPath(); c.arc(cx,cy,s*0.62,0,7); c.fill();
    c.strokeStyle="rgba(156,139,120,0.5)"; c.lineWidth=2; c.beginPath();
    c.moveTo(cx-s*0.26,cy-s*0.26); c.lineTo(cx+s*0.26,cy+s*0.26);
    c.moveTo(cx+s*0.26,cy-s*0.26); c.lineTo(cx-s*0.26,cy+s*0.26); c.stroke(); c.restore(); return;
  }
  if(o.active){const p=0.5+0.5*Math.sin(now()/320);
    c.strokeStyle=`rgba(243,197,82,${0.35+p*0.4})`; c.lineWidth=2.5; c.beginPath(); c.arc(cx,cy,s*1.08,0,7); c.stroke();}
  const g=c.createRadialGradient(cx-s*0.35,cy-s*0.45,s*0.12,cx,cy,s);
  g.addColorStop(0,"#3b3228"); g.addColorStop(1,"#17120e");
  c.fillStyle=g; c.beginPath(); c.arc(cx,cy,s*0.9,0,7); c.fill();
  c.strokeStyle=o.selected?C.gold:k[0]; c.lineWidth=o.selected?3.5:2; c.stroke();
  c.fillStyle=k[0]; c.font=`700 ${Math.round(s*1.08)}px ui-sans-serif,system-ui,sans-serif`;
  c.textAlign="center"; c.textBaseline="middle"; c.fillText(k[1],cx,cy+s*0.04);
  const w=s*1.5,bx=cx-w/2,by=cy-s*1.08,ra=cl((u.hp||0)/(u.maxHp||1),0,1);
  c.fillStyle="rgba(8,7,6,0.82)"; rr(c,bx-1,by-1,w+2,6,3); c.fill();
  c.fillStyle=ra>0.55?C.green:ra>0.28?C.gold:C.red;
  if(ra>0){rr(c,bx,by,w*ra,4,2); c.fill();}
  const st=[]; if(u.guardTurns>0)st.push([C.gold,"◈"]); if(u.burn>0||u.burnTurns>0)st.push([C.ember,"🜂"]); if(u.curseTurns>0)st.push([C.violet,"☾"]);
  st.slice(0,3).forEach((d,i)=>{c.fillStyle=d[0]; c.font=`600 ${Math.round(s*0.34)}px ui-sans-serif,sans-serif`; c.fillText(d[1],cx+(i-(st.length-1)/2)*s*0.38,cy+s*0.88);});
  if(o.flash){c.globalAlpha=cl(o.flash,0,1)*0.7; c.fillStyle="#fff4e2"; c.beginPath(); c.arc(cx,cy,s*0.92,0,7); c.fill();}
  c.restore();
}
export function drawPortrait(c,u,size){
  const k=kd(u||{}), h=size/2;
  c.clearRect(0,0,size,size);
  const g=c.createRadialGradient(h*0.7,h*0.6,h*0.1,h,h,h); g.addColorStop(0,"#3b3228"); g.addColorStop(1,"#120f0c");
  c.fillStyle=g; c.beginPath(); c.arc(h,h,h-2,0,7); c.fill();
  c.strokeStyle=k[0]; c.lineWidth=2.5; c.stroke();
  c.fillStyle=k[0]; c.font=`700 ${Math.round(size*0.52)}px ui-sans-serif,system-ui,sans-serif`;
  c.textAlign="center"; c.textBaseline="middle"; c.fillText(k[1],h,h+2);
}
export class Renderer{
  constructor(cv){this.canvas=cv; this.ctx=cv.getContext("2d"); this.floaters=[]; this.parts=[]; this.shakeAmp=0; this.slide=null; this.lunge=null; this.bannerState=null; this.scene=null; this.L={ox:40,oy:32,ts:92};}
  start(get){this.get=get; this.on=true; const loop=()=>{if(!this.on)return; this.render(this.get&&this.get()); requestAnimationFrame(loop);}; requestAnimationFrame(loop);}
  stop(){this.on=false;}
  tileFromPixel(cx,cy){
    const r=this.canvas.getBoundingClientRect(), px=(cx-r.left)*(this.canvas.width/r.width), py=(cy-r.top)*(this.canvas.height/r.height), L=this.L, m=this.scene&&this.scene.map;
    const x=Math.floor((px-L.ox)/L.ts), y=Math.floor((py-L.oy)/L.ts);
    return !m||x<0||y<0||x>=m.width||y>=m.height?null:{x,y};
  }
  addFloater(x,y,text,kind,o={}){this.floaters.push({x,y,text,kind:kind||"info",t0:now(),dur:o.hold?1700:1050});}
  shake(p){this.shakeAmp=Math.max(this.shakeAmp,p||6);}
  banner(text,sub){this.bannerState={text,sub,t0:now(),dur:1800};}
  celebrate(){const cs=[C.gold,C.ember,C.green,C.blue,C.ink];
    for(let i=0;i<90;i++)this.parts.push({x:Math.random()*this.canvas.width,y:-20-Math.random()*160,vx:(Math.random()-0.5)*60,vy:90+Math.random()*180,life:0,ttl:2200+Math.random()*1200,color:cs[i%5],size:3+Math.random()*4,confetti:1});}
  animateMove(u,path,o={}){
    const steps=list(path).filter(p=>p.x!==u.x||p.y!==u.y);
    if(!steps.length)return Promise.resolve();
    return new Promise(done=>{
      let i=0; const step=()=>{
        const to=steps[i];
        this.slide={id:u.id,fx:u.x,fy:u.y,tx:to.x,ty:to.y,t0:now(),dur:100};
        setTimeout(()=>{u.x=to.x; u.y=to.y; this.slide=null; if(o.onStep)o.onStep(to,i); i++; i<steps.length?step():done();},100);
      }; step();
    });
  }
  animateAttack(at,dest,kind){
    const dx=(dest.x||0)-at.x, dy=(dest.y||0)-at.y, len=Math.hypot(dx,dy)||1;
    this.lunge={id:at.id,ux:dx/len*0.3,uy:dy/len*0.3,t0:now(),dur:380};
    const col=kind==="heal"?C.green:kind==="ability"?C.blue:kind==="shrine"?C.ember:C.red;
    setTimeout(()=>{const L=this.L; this.burst(L.ox+(dest.x+0.5)*L.ts,L.oy+(dest.y+0.5)*L.ts,col,14);},150);
    return new Promise(done=>setTimeout(()=>{this.lunge=null; done();},390));
  }
  burst(px,py,col,n){
    for(let i=0;i<n;i++){const a=Math.random()*7, s=30+Math.random()*130;
      this.parts.push({x:px,y:py,vx:Math.cos(a)*s,vy:Math.sin(a)*s-40,life:0,ttl:380+Math.random()*360,color:col,size:1.5+Math.random()*2.5});}
  }
  render(sc){
    if(!sc||!sc.map)return; this.scene=sc;
    const c=this.ctx, m=sc.map, t=now(), W=this.canvas.width, H=this.canvas.height;
    const ts=Math.floor(Math.min((W-80)/m.width,(H-64)/m.height)), ox=(W-ts*m.width)/2, oy=(H-ts*m.height)/2;
    this.L={ox,oy,ts};
    c.setTransform(1,0,0,1,0,0);
    const bg=c.createRadialGradient(W/2,H/2,100,W/2,H/2,W*0.62); bg.addColorStop(0,"#191410"); bg.addColorStop(1,C.bg);
    c.fillStyle=bg; c.fillRect(0,0,W,H);
    if(this.shakeAmp>0.3){c.translate((Math.random()-0.5)*this.shakeAmp,(Math.random()-0.5)*this.shakeAmp); this.shakeAmp*=0.86;}
    for(let y=0;y<m.height;y++)for(let x=0;x<m.width;x++)this.tile(m,x,y,ox,oy,ts,t);
    this.overlay(sc.moveTiles,ox,oy,ts,"rgba(124,185,139,0.13)","rgba(124,185,139,0.5)");
    this.overlay(sc.abilityTiles,ox,oy,ts,"rgba(116,167,214,0.15)","rgba(116,167,214,0.62)");
    this.overlay(sc.attackTiles,ox,oy,ts,"rgba(216,88,79,0.15)","rgba(216,88,79,0.66)");
    if(sc.pathTiles&&sc.pathTiles.length)this.path(sc.pathTiles,ox,oy,ts);
    this.shrine(sc,ox,oy,ts,t);
    const drawn=[...sc.units].sort((a,b)=>(a.alive===false?0:1)-(b.alive===false?0:1));
    for(const u of drawn)this.live(sc,u,ox,oy,ts,t);
    if(sc.hover)this.outline(sc.hover,ox,oy,ts,"rgba(245,236,223,0.3)",1.5);
    if(sc.target){const a=0.55+0.35*Math.sin(t/180);
      this.outline(sc.target,ox,oy,ts,`rgba(216,88,79,${a})`,2.5); if(sc.preview)this.badge(sc.preview,sc.target,ox,oy,ts);}
    if(sc.cursor)this.cursor(sc.cursor,ox,oy,ts,sc.mode);
    this.fx(t); this.floatersDraw(t,ox,oy,ts); this.bannerDraw(t);
  }
  tile(m,x,y,ox,oy,ts,t){
    const c=this.ctx, k=m.tiles[y*m.width+x].type, px=ox+x*ts, py=oy+y*ts, h=hash(x,y);
    if(k==="forest"){
      c.fillStyle="#20362a"; c.fillRect(px,py,ts,ts); c.fillStyle="#2b4a37"; c.beginPath();
      c.arc(px+ts*(0.3+h*0.16),py+ts*(0.42+h*0.1),ts*0.2,0,7); c.arc(px+ts*(0.66-h*0.1),py+ts*(0.62-h*0.14),ts*0.16,0,7); c.fill();
    }else if(k==="hill"){
      c.fillStyle="#453a2b"; c.fillRect(px,py,ts,ts); c.strokeStyle="rgba(243,197,82,0.22)"; c.lineWidth=1.4;
      for(let i=1;i<=3;i++){c.beginPath(); c.arc(px+ts*0.5,py+ts*0.6,ts*0.14*i,Math.PI*1.1,Math.PI*1.9); c.stroke();}
    }else if(k==="river"){
      c.fillStyle="#173344"; c.fillRect(px,py,ts,ts); c.strokeStyle="#2c5a72"; c.globalAlpha=0.55; c.lineWidth=1.6;
      for(let i=0;i<2;i++){const yy=py+ts*(0.32+i*0.34); c.beginPath();
        for(let d=0;d<=ts;d+=6){const wy=yy+Math.sin(d/ts*6.283+t/700+x+i)*2.4; d?c.lineTo(px+d,wy):c.moveTo(px+d,wy);} c.stroke();}
      c.globalAlpha=1;
    }else if(k==="bridge"){
      c.fillStyle="#4c3421"; c.fillRect(px,py,ts,ts); c.strokeStyle="rgba(0,0,0,0.32)"; c.lineWidth=1;
      for(let i=1;i<5;i++){const xx=px+ts/5*i; c.beginPath(); c.moveTo(xx,py); c.lineTo(xx,py+ts); c.stroke();}
    }else if(k==="shrine"){
      c.fillStyle="#3a2f22"; c.fillRect(px,py,ts,ts);
    }else{
      c.fillStyle=(x+y)%2?"#332b22":"#3a3127"; c.fillRect(px,py,ts,ts);
    }
    c.strokeStyle="rgba(8,7,6,0.42)"; c.strokeRect(px+0.5,py+0.5,ts-1,ts-1);
  }
  overlay(tiles,ox,oy,ts,fill,stroke){
    const l=list(tiles); if(!l.length)return; const c=this.ctx;
    c.fillStyle=fill; c.strokeStyle=stroke;
    for(const q of l){const px=ox+q.x*ts, py=oy+q.y*ts;
      c.fillRect(px+1,py+1,ts-2,ts-2); c.strokeRect(px+2.5,py+2.5,ts-5,ts-5);
      c.fillStyle=stroke; c.beginPath(); c.arc(px+ts/2,py+ts/2,2.2,0,7); c.fill(); c.fillStyle=fill;}
  }
  path(p,ox,oy,ts){
    const c=this.ctx; c.strokeStyle="rgba(243,197,82,0.6)"; c.lineWidth=3; c.setLineDash([5,5]); c.beginPath();
    p.forEach((q,i)=>{const x=ox+(q.x+0.5)*ts, y=oy+(q.y+0.5)*ts; i?c.lineTo(x,y):c.moveTo(x,y);}); c.stroke(); c.setLineDash([]);
    const e=p[p.length-1]; c.fillStyle=C.gold; c.beginPath(); c.arc(ox+(e.x+0.5)*ts,oy+(e.y+0.5)*ts,4,0,7); c.fill();
  }
  shrine(sc,ox,oy,ts,t){
    const s=sc.map.shrine; if(!s)return; const c=this.ctx, cx=ox+(s.x+0.5)*ts, cy=oy+(s.y+0.5)*ts, p=0.5+0.5*Math.sin(t/620);
    const g=c.createRadialGradient(cx,cy,2,cx,cy,ts*0.66);
    g.addColorStop(0,`rgba(243,197,82,${s.alive===false?0.06:0.26+p*0.14})`); g.addColorStop(1,"rgba(243,197,82,0)");
    c.fillStyle=g; c.fillRect(cx-ts,cy-ts,ts*2,ts*2);
    c.fillStyle=s.alive===false?"#4a4036":"#241b13"; c.strokeStyle=s.alive===false?C.dim:C.gold; c.lineWidth=2;
    const r=ts*0.22; c.beginPath(); c.moveTo(cx,cy-r); c.lineTo(cx+r,cy); c.lineTo(cx,cy+r); c.lineTo(cx-r,cy); c.closePath(); c.fill(); c.stroke();
    if(s.alive!==false){c.fillStyle=`rgba(255,196,110,${0.5+p*0.4})`; c.beginPath(); c.arc(cx,cy,ts*0.06,0,7); c.fill();}
    const w=ts*0.66, bx=cx-w/2, by=cy-ts*0.34, ra=cl(s.hp/(s.maxHp||1),0,1);
    c.fillStyle="rgba(8,7,6,0.85)"; rr(c,bx-1,by-1,w+2,6,3); c.fill();
    c.fillStyle=ra>0.5?C.gold:ra>0.25?C.ember:C.red; if(ra>0){rr(c,bx,by,w*ra,4,2); c.fill();}
  }
  live(sc,u,ox,oy,ts,t){
    let tx=u.x, ty=u.y; const s=this.slide;
    if(s&&s.id===u.id){const p=cl((t-s.t0)/s.dur,0,1), e=1-(1-p)*(1-p); tx=s.fx+(s.tx-s.fx)*e; ty=s.fy+(s.ty-s.fy)*e;}
    let cx=ox+(tx+0.5)*ts, cy=oy+(ty+0.5)*ts; const l=this.lunge;
    if(l&&l.id===u.id){const p=cl((t-l.t0)/l.dur,0,1), k=Math.sin(Math.PI*p); cx+=l.ux*ts*k; cy+=l.uy*ts*k;}
    drawUnit(this.ctx,u,cx,cy,ts,{active:sc.activeUnit&&sc.activeUnit.id===u.id,selected:sc.selected===u,alpha:u.alive===false?0.55:1});
  }
  outline(t,ox,oy,ts,col,w){const c=this.ctx; c.strokeStyle=col; c.lineWidth=w; c.strokeRect(ox+t.x*ts+3,oy+t.y*ts+3,ts-6,ts-6);}
  cursor(t,ox,oy,ts,mode){
    const c=this.ctx, px=ox+t.x*ts, py=oy+t.y*ts; c.strokeStyle=mode==="attack"?C.red:C.gold; c.lineWidth=2.5;
    for(const [sx,sy] of [[0,0],[1,0],[0,1],[1,1]]){const x=px+sx*ts, y=py+sy*ts;
      c.beginPath(); c.moveTo(x+(sx?-12:12),y); c.lineTo(x,y); c.lineTo(x,y+(sy?-12:12)); c.stroke();}
  }
  badge(p,t,ox,oy,ts){
    if(p.chance==null&&p.damage==null)return; const c=this.ctx;
    const text=`${p.chance!=null?`${Math.round(p.chance)}%`:""}${p.damage!=null?`  ${p.damage}`:""}${p.lethal?"  LETHAL":""}`;
    c.font="700 13px ui-monospace,monospace"; const w=Math.max(56,c.measureText(text).width+16);
    const x=ox+(t.x+0.5)*ts-w/2, y=oy+t.y*ts-24;
    c.fillStyle=p.lethal?"rgba(140,47,42,0.95)":"rgba(12,10,9,0.92)"; c.strokeStyle=p.lethal?C.red:"rgba(243,197,82,0.6)"; c.lineWidth=1.2;
    rr(c,x,y,w,20,5); c.fill(); c.stroke();
    c.fillStyle=p.lethal?"#ffe9df":C.gold; c.textAlign="center"; c.textBaseline="middle"; c.fillText(text,x+w/2,y+10.5);
  }
  floatersDraw(t,ox,oy,ts){
    const c=this.ctx; c.textAlign="center"; c.textBaseline="middle";
    this.floaters=this.floaters.filter(f=>t-f.t0<f.dur);
    for(const f of this.floaters){const p=cl((t-f.t0)/f.dur,0,1), x=ox+(f.x+0.5)*ts, y=oy+(f.y+0.5)*ts-16-(1-(1-p)*(1-p))*34;
      const col=f.kind==="damage"?C.red:f.kind==="heal"?C.green:f.kind==="miss"?C.dim:f.kind==="crit"?C.gold:C.ink;
      c.globalAlpha=p<0.7?1:1-(p-0.7)/0.3; c.font=`700 ${f.kind==="crit"?24:18}px ui-monospace,monospace`;
      c.lineWidth=4; c.strokeStyle="rgba(8,7,6,0.85)"; c.strokeText(f.text,x,y); c.fillStyle=col; c.fillText(f.text,x,y); c.globalAlpha=1;}
  }
  fx(t){
    const c=this.ctx, dt=this.last?Math.min(50,t-this.last)/1000:0.016; this.last=t;
    this.parts=this.parts.filter(p=>p.life<p.ttl);
    for(const p of this.parts){p.life+=dt*1000; p.x+=p.vx*dt; p.y+=p.vy*dt; if(!p.confetti)p.vy+=220*dt;
      c.globalAlpha=cl(1-p.life/p.ttl,0,1); c.fillStyle=p.color;
      if(p.confetti)c.fillRect(p.x,p.y,p.size,p.size*1.8); else{c.beginPath(); c.arc(p.x,p.y,p.size,0,7); c.fill();}}
    c.globalAlpha=1;
  }
  bannerDraw(t){
    const b=this.bannerState; if(!b)return; const p=(t-b.t0)/b.dur; if(p>=1){this.bannerState=null; return;}
    const c=this.ctx, W=this.canvas.width, H=this.canvas.height, a=p<0.15?p/0.15:p>0.78?(1-p)/0.22:1;
    c.globalAlpha=a; c.textAlign="center"; c.textBaseline="middle";
    c.fillStyle="rgba(8,7,6,0.6)"; rr(c,W/2-220,H/2-46,440,92,12); c.fill();
    c.fillStyle=C.gold; c.font="800 34px ui-sans-serif,system-ui,sans-serif"; c.fillText(b.text,W/2,H/2-(b.sub?10:0));
    if(b.sub){c.fillStyle=C.ink; c.font="600 15px ui-sans-serif,system-ui,sans-serif"; c.fillText(b.sub,W/2,H/2+24);}
    c.globalAlpha=1;
  }
}
