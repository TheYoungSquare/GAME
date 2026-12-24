/* 武器引擎：3D 槍枝＋雙手、換彈動畫、後座彈簧、彈殼／彈匣剛體物理。
   與遊戲規則分開，任何網頁遊戲都能接：
     const eng = createWeaponEngine({THREE, canvas, onEvent});
     eng.equip('ak'); eng.fire(now,{last:false}); eng.reload(now,empty,rl); eng.frame(now);
   座標：相機看向 -Z，X 向右，Y 向上，單位公尺。 */

/* ======== 每把槍的手感 ========
   back 後退(m) up 上揚(rad) roll 側轉(rad)：槍本身的後座
   climb 每發準心上抬、side 左右飄（佔畫面短邊比例）、cap 上抬上限 */
export const FEEL = {
  glock:  {kind:'pistol', back:.016, up:.13, roll:.03, climb:.012, side:.003, cap:.04, shell:.019},
  usp:    {kind:'pistol', back:.014, up:.11, roll:.03, climb:.011, side:.003, cap:.04, shell:.021},
  p250:   {kind:'pistol', back:.017, up:.14, roll:.03, climb:.013, side:.004, cap:.045,shell:.020},
  deagle: {kind:'pistol', back:.034, up:.36, roll:.07, climb:.034, side:.007, cap:.08, shell:.032, rack:1},
  mac10:  {kind:'smg',    back:.014, up:.052,roll:.045, climb:.0075,side:.006, cap:.075,shell:.021},
  mp9:    {kind:'smg',    back:.012, up:.042,roll:.03, climb:.0065,side:.005, cap:.065,shell:.019},
  ak:     {kind:'rifle',  back:.028, up:.055,roll:.045,climb:.0105,side:.0085,cap:.095,shell:.039},
  m4:     {kind:'rifle',  back:.020, up:.038,roll:.03,climb:.0085,side:.0065,cap:.078,shell:.045},
  awp:    {kind:'sniper', back:.055, up:.15, roll:.04, climb:.05,  side:.004, cap:.06, shell:.070}
};
/* 連射彈道的左右走向：固定圖案，練得起來 */
const PATTERN = [0,0,-.2,.15,.4,.35,-.1,-.6,-1,-1.1,-.8,-.2,.5,1,1.3,1.2,.8,.2,-.4,-.9,-1.1,-.7,0,.6,1,.8,.2,-.4,-.7,-.3];

/* 換彈時間。rl 是空倉換彈秒數；彈匣裡還有子彈時不用上膛，比較快。
   commit：彈匣卡入的時間點，過了這點就算切槍，子彈也已經補滿 */
export function reloadInfo(id, empty, rl){
  const total = empty ? rl : rl*.84, c = clipFor(id, empty);
  return {total, commit: total*c.events.find(e => e[1]==='magin')[0]};
}

/* ======== 換彈動作 ========
   時間都是 0~1。gun：[t, x,y,z, 上仰,左轉,側傾]
   L/R：[t, 手的位置, 手指彎曲]。位置代號在 buildPoses 裡定義 */
const CLIPS = {
  // AK：彈匣要先往前勾出來，再往下拔；空倉要拉右側拉柄
  ak: {
    tac: {
      gun:[[0,0,0,0,0,0,0],[.10,-.004,-.008,.004,.06,.03,-.10],[.24,-.030,.034,.015,.30,.20,-.46],[.33,-.030,.028,.018,.26,.20,-.50],[.50,-.028,.026,.015,.28,.18,-.44],[.66,-.032,.040,.012,.33,.19,-.42],[.76,-.022,.026,.010,.18,.12,-.24],[.90,-.002,-.004,.002,-.02,.01,.02],[1,0,0,0,0,0,0]],
      L:[[0,'G',.8],[.05,'G',.55],[.17,'M',.45],[.22,'M',.95],[.29,'M1',.95],[.35,'M2',.95],[.46,'P',.95],[.52,'P',.95],[.64,'M2',.95],[.70,'M1',.95],[.75,'M',.95],[.80,'M',.7],[.94,'G',.7],[1,'G',.8]],
      events:[[.03,'cloth'],[.25,'magout'],[.49,'magnew'],[.75,'magin'],[.94,'grab']]},
    emp: {
      gun:[[0,0,0,0,0,0,0],[.08,-.004,-.008,.004,.06,.03,-.10],[.17,-.030,.034,.015,.30,.20,-.46],[.25,-.030,.028,.018,.25,.21,-.50],[.38,-.028,.026,.015,.28,.18,-.44],[.50,-.032,.040,.012,.33,.19,-.42],[.58,-.030,.034,.010,.24,.16,-.20],[.68,-.040,.022,.012,.16,.12,.50],[.78,-.036,.018,.026,.12,.10,.54],[.84,-.034,.020,.004,.10,.09,.46],[.94,-.002,-.005,.002,-.02,.01,.03],[1,0,0,0,0,0,0]],
      L:[[0,'G',.8],[.04,'G',.55],[.12,'M',.45],[.155,'M',.95],[.21,'M1',.95],[.25,'M2',.95],[.29,'M3',.35],[.35,'P',.8],[.39,'P',.95],[.48,'M2',.95],[.53,'M1',.95],[.565,'M',.95],[.585,'M',.6],[.645,'V',.35],[.695,'B',.4],[.72,'B',.85],[.785,'B1',.85],[.805,'B1',.2],[.83,'B2',.3],[.885,'V',.4],[.965,'G',.7],[1,'G',.8]],
      bolt:[[0,0],[.72,0],[.785,1],[.803,1],[.822,0],[1,0]],
      events:[[.03,'cloth'],[.175,'magout'],[.262,'magdrop'],[.37,'magnew'],[.565,'magin'],[.785,'boltback'],[.82,'boltfwd'],[.96,'grab']]}
  },
  // M4：按鈕退匣，舊彈匣自己掉；空倉用掌根拍左側的槍機釋放鈕
  m4: {
    tac: {
      gun:[[0,0,0,0,0,0,0],[.10,-.004,-.007,.004,.05,.03,-.08],[.23,-.028,.036,.012,.32,.18,-.40],[.33,-.028,.030,.015,.28,.18,-.44],[.50,-.026,.028,.013,.30,.17,-.40],[.66,-.030,.042,.010,.35,.18,-.38],[.76,-.022,.028,.010,.20,.12,-.22],[.90,-.002,-.004,.002,-.02,.01,.02],[1,0,0,0,0,0,0]],
      L:[[0,'G',.8],[.05,'G',.55],[.17,'M',.45],[.22,'M',.95],[.33,'M2',.95],[.45,'P',.95],[.51,'P',.95],[.63,'M2',.95],[.72,'M',.95],[.78,'M',.7],[.93,'G',.7],[1,'G',.8]],
      events:[[.03,'cloth'],[.24,'magout'],[.48,'magnew'],[.72,'magin'],[.93,'grab']]},
    emp: {
      gun:[[0,0,0,0,0,0,0],[.07,-.004,-.008,.004,.05,.03,-.08],[.14,-.026,.030,.012,.26,.18,-.34],[.20,-.032,.040,.010,.34,.22,-.16],[.32,-.028,.030,.013,.30,.18,-.40],[.48,-.030,.042,.010,.36,.18,-.40],[.60,-.028,.034,.010,.28,.20,-.42],[.72,-.026,.030,.010,.24,.24,-.44],[.80,-.020,.022,.012,.18,.16,-.28],[.92,-.002,-.005,.002,-.02,.01,.02],[1,0,0,0,0,0,0]],
      L:[[0,'G',.8],[.05,'G',.5],[.20,'M3',.5],[.29,'P',.9],[.35,'P',.95],[.46,'M2',.95],[.55,'M',.95],[.60,'M',.5],[.66,'Bo',.15],[.715,'B',.12],[.76,'B',.12],[.92,'G',.65],[1,'G',.8]],
      bolt:[[0,1],[.715,1],[.733,0],[1,0]],
      events:[[.03,'cloth'],[.15,'magdrop'],[.33,'magnew'],[.55,'magin'],[.72,'boltfwd'],[.92,'grab']]}
  },
  // AWP：左手換匣，右手拉槍機
  awp: {
    tac: {
      gun:[[0,0,0,0,0,0,0],[.10,-.003,-.008,.005,.05,.02,-.08],[.24,-.026,.034,.015,.26,.16,-.36],[.50,-.024,.028,.015,.24,.15,-.38],[.68,-.028,.040,.012,.29,.16,-.34],[.80,-.016,.020,.008,.14,.08,-.16],[.92,-.002,-.005,.002,-.02,.01,.02],[1,0,0,0,0,0,0]],
      L:[[0,'G',.7],[.05,'G',.5],[.18,'M',.45],[.23,'M',.9],[.34,'M2',.9],[.45,'P',.9],[.52,'P',.9],[.64,'M2',.9],[.73,'M',.9],[.79,'M',.6],[.94,'G',.6],[1,'G',.7]],
      events:[[.03,'cloth'],[.25,'magout'],[.49,'magnew'],[.73,'magin'],[.94,'grab']]},
    emp: {
      gun:[[0,0,0,0,0,0,0],[.07,-.003,-.008,.005,.05,.02,-.08],[.16,-.026,.034,.015,.26,.16,-.36],[.34,-.024,.028,.015,.24,.15,-.38],[.46,-.028,.040,.012,.29,.16,-.34],[.58,-.024,.022,.010,.14,.10,.06],[.68,-.028,.016,.016,.10,.08,.24],[.78,-.028,.012,.030,.13,.08,.26],[.88,-.024,.014,.004,.06,.05,.18],[.96,-.002,-.004,.002,-.01,.01,.02],[1,0,0,0,0,0,0]],
      L:[[0,'G',.7],[.03,'G',.5],[.12,'M',.45],[.155,'M',.9],[.22,'M2',.9],[.26,'M3',.4],[.32,'P',.8],[.36,'P',.9],[.44,'M2',.9],[.51,'M',.9],[.55,'M',.6],[.65,'G',.6],[1,'G',.7]],
      R:[[0,'T',.86],[.57,'T',.86],[.65,'B',.6],[.69,'Bu',.7],[.77,'Bb',.7],[.80,'Bb',.7],[.87,'Bu',.7],[.91,'B',.7],[.98,'T',.86],[1,'T',.86]],
      bolt:[[0,0],[.69,0],[.77,1],[.80,1],[.87,0],[1,0]],
      lift:[[0,0],[.65,0],[.69,1],[.87,1],[.91,0],[1,0]],
      events:[[.02,'cloth'],[.165,'magout'],[.232,'magdrop'],[.34,'magnew'],[.51,'magin'],[.69,'boltup'],[.77,'boltback'],[.87,'boltfwd'],[.91,'boltdown']]},
    // 每槍之後拉一次槍機
    cycle: {
      gun:[[0,0,0,0,0,0,0],[.20,-.014,-.004,.008,.03,.04,.14],[.42,-.016,-.004,.020,.07,.05,.20],[.66,-.014,-.002,-.002,.02,.04,.16],[1,0,0,0,0,0,0]],
      R:[[0,'T',.86],[.16,'B',.6],[.26,'Bu',.7],[.46,'Bb',.7],[.52,'Bb',.7],[.68,'Bu',.7],[.77,'B',.7],[.96,'T',.86],[1,'T',.86]],
      bolt:[[0,0],[.26,0],[.46,1],[.52,1],[.68,0],[1,0]],
      lift:[[0,0],[.16,0],[.26,1],[.68,1],[.77,0],[1,0]],
      events:[[.26,'boltup'],[.46,'boltback'],[.68,'boltfwd'],[.77,'boltdown']]}
  },
  // 手槍：退匣鈕讓彈匣滑出，左手從下方推入；空倉用拇指放滑套
  pistol: {
    tac: {
      gun:[[0,0,0,0,0,0,0],[.09,-.002,-.008,.002,.08,.02,-.06],[.22,-.024,.036,.020,.34,.24,-.30],[.44,-.024,.032,.022,.30,.24,-.34],[.62,-.026,.040,.018,.36,.22,-.28],[.70,-.024,.050,.016,.34,.20,-.24],[.80,-.010,.016,.008,.12,.08,-.08],[.91,0,-.005,0,-.03,0,.01],[1,0,0,0,0,0,0]],
      L:[[0,'G',.75],[.05,'G',.45],[.20,'M3',.4],[.34,'P',.6],[.42,'P',.6],[.58,'M2',.6],[.69,'M',.55],[.74,'M',.3],[.90,'G',.55],[1,'G',.75]],
      events:[[.03,'cloth'],[.17,'magdrop'],[.40,'magnew'],[.69,'magin'],[.91,'grab']]},
    emp: {
      gun:[[0,0,0,0,0,0,0],[.07,-.002,-.008,.002,.08,.02,-.06],[.17,-.024,.036,.020,.34,.24,-.30],[.36,-.024,.032,.022,.30,.24,-.34],[.50,-.026,.040,.018,.36,.22,-.28],[.57,-.024,.050,.016,.34,.20,-.24],[.70,-.018,.030,.014,.22,.14,-.10],[.77,-.016,.026,.004,.10,.12,-.06],[.92,0,-.005,0,-.03,0,.01],[1,0,0,0,0,0,0]],
      L:[[0,'G',.75],[.04,'G',.45],[.16,'M3',.4],[.27,'P',.6],[.34,'P',.6],[.47,'M2',.6],[.56,'M',.55],[.61,'M',.3],[.78,'G',.5],[1,'G',.75]],
      bolt:[[0,1],[.725,1],[.742,0],[1,0]],
      events:[[.03,'cloth'],[.13,'magdrop'],[.32,'magnew'],[.56,'magin'],[.73,'boltfwd'],[.80,'grab']]}
  },
  // 大口徑手槍：左手從上方抓滑套往後拉
  deagle: {
    emp: {
      gun:[[0,0,0,0,0,0,0],[.07,-.002,-.008,.002,.08,.02,-.06],[.15,-.024,.036,.020,.34,.24,-.30],[.32,-.024,.032,.022,.30,.24,-.34],[.44,-.026,.040,.018,.36,.22,-.28],[.50,-.024,.050,.016,.34,.20,-.24],[.63,-.026,.030,.010,.16,.26,.16],[.73,-.024,.028,.034,.20,.24,.20],[.79,-.022,.026,-.006,.08,.18,.12],[.92,0,-.005,0,-.03,0,.01],[1,0,0,0,0,0,0]],
      L:[[0,'G',.75],[.04,'G',.45],[.14,'M3',.4],[.24,'P',.6],[.30,'P',.6],[.41,'M2',.6],[.49,'M',.55],[.525,'M',.3],[.585,'V',.3],[.635,'B',.35],[.66,'B',.75],[.735,'B1',.75],[.75,'B1',.2],[.785,'B2',.25],[.85,'V',.35],[.94,'G',.6],[1,'G',.75]],
      bolt:[[0,1],[.66,1],[.735,1.12],[.75,1.12],[.768,0],[1,0]],
      events:[[.03,'cloth'],[.11,'magdrop'],[.28,'magnew'],[.49,'magin'],[.735,'boltback'],[.765,'boltfwd'],[.94,'grab']]}
  }
};
CLIPS.pistolRack = CLIPS.deagle;
function clipFor(id, empty){
  const c = CLIPS[id] || CLIPS.pistol;
  return empty ? c.emp : (c.tac || CLIPS.pistol.tac);
}
CLIPS.mac10 = CLIPS.mp9 = {tac: CLIPS.pistol.tac, emp: CLIPS.deagle.emp};

/* ======== 數學 ======== */
const clamp = (v,a,b) => v<a?a:v>b?b:v;
const smooth = t => t*t*(3-2*t);
/* 保單調三次插值：動作連續滑過每個影格，不會衝過頭也不會一格一頓 */
function track(ts, vals, t, out){
  const n = ts.length;
  if(t<=ts[0]) return copy(out, vals[0]);
  if(t>=ts[n-1]) return copy(out, vals[n-1]);
  let i=0; while(t>ts[i+1]) i++;
  const h=ts[i+1]-ts[i], u=(t-ts[i])/h, k=vals[0].length;
  const h00=(1+2*u)*(1-u)*(1-u), h10=u*(1-u)*(1-u), h01=u*u*(3-2*u), h11=u*u*(u-1);
  for(let c=0;c<k;c++){
    const d=(vals[i+1][c]-vals[i][c])/h;
    out[c]=h00*vals[i][c]+h10*h*slope(ts,vals,i,c,d,-1)+h01*vals[i+1][c]+h11*h*slope(ts,vals,i+1,c,d,1);
  }
  return out;
}
function copy(o,a){for(let i=0;i<a.length;i++)o[i]=a[i];return o}
function slope(ts,vals,i,c,d,dir){
  const j = dir<0 ? i-1 : i+1;
  if(j<0||j>=ts.length) return 0;
  const e = (vals[j][c]-vals[i][c])/(ts[j]-ts[i]);
  return e*d<=0 ? 0 : 2*e*d/(e+d);
}
/* 阻尼彈簧，固定步長積分：30 幀和 120 幀的手機後座手感一樣 */
class Spring{
  constructor(freq,zeta){const w=freq*Math.PI*2;this.k=w*w;this.c=2*zeta*w;this.w=w;this.x=0;this.v=0;this.t=0}
  step(h){this.v+=(this.k*(this.t-this.x)-this.c*this.v)*h;this.x+=this.v*h}
  // 給一個衝量，讓最大位移大約等於 a
  kick(a){this.v+=a*this.w*1.75}
  zero(){this.x=this.v=this.t=0}
}
const H = 1/240;

export function createWeaponEngine({THREE, canvas, onEvent=()=>{}, pixelRatio}){
  const V3=(x,y,z)=>new THREE.Vector3(x,y,z), P=(f,u,x=0)=>V3(x,u,-f);
  const R=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  R.setPixelRatio(pixelRatio||Math.min(window.devicePixelRatio||1,2));
  R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=1.05;
  const scene=new THREE.Scene(), cam=new THREE.PerspectiveCamera(50,1,.008,12);

  /* -------- 光：環境反射＋一盞主光，亮度色溫跟著鏡頭畫面 -------- */
  const hemi=new THREE.HemisphereLight(0xffffff,0x5c5046,.55), sun=new THREE.DirectionalLight(0xffffff,1.7), fill=new THREE.DirectionalLight(0xdfe8f2,.5);
  sun.position.set(-.6,1.4,.7); fill.position.set(.1,.25,1); scene.add(hemi,sun,fill);
  const flashL=new THREE.PointLight(0xffb35a,0,3,2); scene.add(flashL);
  {const es=new THREE.Scene(), g=new THREE.BoxGeometry(1,1,1);
   const put=(c,i,x,y,z,sx,sy,sz)=>{const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:new THREE.Color(c).multiplyScalar(i),side:THREE.DoubleSide}));m.position.set(x,y,z);m.scale.set(sx,sy,sz);es.add(m)};
   put(0x767c84,.5,0,0,0,12,8,12); put(0xffffff,9,0,3.7,0,5,.1,2.2); put(0xffffff,5,-5.6,1,1,.1,2.4,4); put(0xffe6c8,3,5.6,1,-2,.1,2,3); put(0x4a4038,.5,0,-3.8,0,11,.1,11);
   const pm=new THREE.PMREMGenerator(R); scene.environment=pm.fromScene(es,.03).texture; pm.dispose();}

  /* -------- 材質 -------- */
  const M=(c,r,m,env=1)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m,envMapIntensity:env});
  const mat={steel:M(0x34383d,.38,.85),dark:M(0x1c1e21,.5,.6),poly:M(0x202225,.72,.05),black:M(0x0c0d0e,.8,.1),
    wood:M(0x4c2611,.62,.02,.55),silver:M(0xa9adb1,.28,.95),green:M(0x373f28,.7,.02,.7),tan:M(0x8d7a5c,.75,.02),
    brass:M(0xd2a043,.28,.95,1.3),glass:M(0x16304a,.08,.3,1.6),mag:M(0x26292d,.5,.5),
    glove:M(0x222425,.85,0,.8),pad:M(0x4a4334,.8,0,.8),sleeve:M(0x343a2d,.95,0,.6),cuff:M(0x20241c,.95,0,.6),white:M(0xdfe4e0,.6,0)};

  /* -------- 造型工具：f 前後、u 上下、x 左右 -------- */
  const add=(g,geo,m)=>{const o=new THREE.Mesh(geo,m);g.add(o);return o};
  const ext=(g,pts,w,m,x=0,b=.0022)=>{
    const s=new THREE.Shape(pts.map(p=>new THREE.Vector2(p[0],p[1])));
    const geo=new THREE.ExtrudeGeometry(s,{depth:w-2*b,bevelEnabled:true,bevelThickness:b,bevelSize:b,bevelOffset:-b,bevelSegments:2,curveSegments:6});
    geo.translate(0,0,-(w-2*b)/2);geo.rotateY(Math.PI/2);geo.translate(x,0,0);return add(g,geo,m)};
  const box=(g,f0,f1,u0,u1,w,m,x=0,b=.0015)=>ext(g,[[f0,u0],[f1,u0],[f1,u1],[f0,u1]],w,m,x,b);
  const cyl=(g,f0,f1,u,r,m,x=0,r1=r,n=18)=>{const geo=new THREE.CylinderGeometry(r,r1,f1-f0,n);geo.rotateX(Math.PI/2);geo.translate(x,u,-(f0+f1)/2);return add(g,geo,m)};
  const pin=(g,f,u,x0,x1,r,m)=>{const geo=new THREE.CylinderGeometry(r,r,x1-x0,10);geo.rotateZ(Math.PI/2);geo.translate((x0+x1)/2,u,-f);return add(g,geo,m)};
  const guard=(g,f0,f1,u0,u1,m)=>{ext(g,[[f0,u1],[f0+.004,u0],[f1-.006,u0],[f1,u1],[f1-.005,u1],[f1-.010,u0+.005],[f0+.009,u0+.005],[f0+.005,u1]],.009,m,0,.001);ext(g,[[f0+.022,u1],[f0+.027,u1],[f0+.030,u0+.008],[f0+.025,u0+.008]],.006,m,0,.001)};
  const slats=(g,f0,f1,n,u0,u1,w,m)=>{for(let i=0;i<n;i++){const f=f0+(f1-f0)*i/(n-1);box(g,f-.0014,f+.0014,u0,u1,w,m,0,.0004)}};

  /* 手：掌心朝 -Y、手指朝 -Z、拇指在 +X（左手）。右手鏡射 */
  function makeHand(right){
    const g=new THREE.Group(), inn=new THREE.Group(); g.add(inn); if(right) inn.scale.x=-1;
    const palm=new THREE.SphereGeometry(1,18,12);palm.scale(.042,.0175,.052);palm.translate(0,.002,-.047);add(inn,palm,mat.glove);
    const heel=new THREE.SphereGeometry(1,14,10);heel.scale(.031,.019,.032);heel.translate(0,0,-.014);add(inn,heel,mat.glove);
    const pad=new THREE.SphereGeometry(1,14,8);pad.scale(.034,.008,.017);pad.translate(0,.017,-.078);add(inn,pad,mat.pad);
    const cap=(r,l)=>{const c=new THREE.CapsuleGeometry(r,l,4,10);c.rotateX(Math.PI/2);c.translate(0,0,-l/2);return c};
    const fingers=[];
    const mk=(x,y,z,l,r)=>{const js=[];let p=new THREE.Group();p.position.set(x,y,z);inn.add(p);
      [1,.66,.5].forEach((q,i)=>{add(p,cap(r*(1-i*.07),l*q),mat.glove);if(i===0){const k=new THREE.SphereGeometry(r*.95,8,6);k.scale(1,.55,1.5);k.translate(0,r*.62,-l*.5);add(p,k,mat.pad)}js.push(p);if(i<2){const n=new THREE.Group();n.position.z=-l*q;p.add(n);p=n}});return js};
    [[.030,.040],[.010,.045],[-.010,.042],[-.029,.033]].forEach(([x,l],i)=>fingers.push(mk(x,0,-.088+(i===3?.008:0),l,.0092-(i===3?.001:0))));
    const th=new THREE.Group();th.position.set(.034,-.003,-.026);inn.add(th);
    add(th,cap(.0115,.034),mat.glove);const t2=new THREE.Group();t2.position.z=-.034;th.add(t2);add(t2,cap(.0098,.026),mat.glove);
    g.curl=(c,trig=0)=>{fingers.forEach((js,i)=>{const k=clamp(c+(i===0?trig:0)+i*.03,0,1.1);js[0].rotation.set(-k*1.15,(i-1.5)*-.05*(1-k),0);js[1].rotation.x=-k*1.45;js[2].rotation.x=-k*.95});
      th.rotation.set(-.15-c*.45,-.75+c*.45,0);t2.rotation.set(-c*.35,c*.75,0)};
    g.curl(.6);return g}
  function makeArm(){const g=new THREE.Group();
    const a=new THREE.CylinderGeometry(.0275,.041,1,20,1);a.rotateX(-Math.PI/2);a.translate(0,0,.5);add(g,a,mat.sleeve);
    const c=new THREE.Mesh(new THREE.CylinderGeometry(.0295,.0300,.026,20),mat.cuff);c.geometry.rotateX(-Math.PI/2);g.cuff=c;g.matrixAutoUpdate=false;c.matrixAutoUpdate=false;return g}
  /* 用「掌心貼著哪一點、手指朝哪、掌心朝哪」描述一個手勢 */
  function grip(pt,finger,palm){
    const z=V3(...finger).normalize().negate(), y=V3(...palm).normalize().negate();
    const x=V3().crossVectors(y,z).normalize(); y.crossVectors(z,x).normalize();
    const p=pt.clone().addScaledVector(z,.056).addScaledVector(y,.0165);
    return new THREE.Matrix4().makeBasis(x,y,z).setPosition(p)}

  /* ======== 槍 ======== */
  function build(id){
    const g=new THREE.Group(), bolt=new THREE.Group(), mag=new THREE.Group(), w={id,g,bolt,mag,travel:.04,pose:{}}; g.add(bolt);
    const F=FEEL[id], k=F.kind, S=w.pose;
    if(k==='pistol'){
      const big=id==='deagle', L=big?.158:id==='usp'?.138:.128, sm=big?mat.silver:mat.steel, fm=big?mat.silver:mat.poly, sw=big?.031:.026, top=big?.052:.046;
      ext(bolt,[[-.046,.018],[L,.018],[L,top-.004],[L-.006,top],[-.044,top],[-.048,top-.006]],sw,sm,0,.003);
      slats(bolt,-.036,-.014,7,.022,top-.005,sw+.0012,mat.dark);
      box(bolt,-.040,-.033,top,top+.006,.016,mat.black);box(bolt,L-.012,L-.007,top,top+.006,.004,mat.black);
      pin(bolt,-.036,top+.0035,-.006,-.004,.0014,mat.white);pin(bolt,-.036,top+.0035,.004,.006,.0014,mat.white);
      box(bolt,.030,.062,top-.012,top+.0006,.012,mat.black,sw/2-.0055,.0005);
      cyl(g,.03,L+.004,.033,.0072,mat.dark);
      if(id==='usp'){cyl(g,L+.004,L+.118,.033,.0155,mat.dark);cyl(g,L+.112,L+.119,.033,.013,mat.black)}
      ext(g,[[-.043,.017],[-.052,.008],[-.034,-.004],[.02,-.006],[L-.012,.001],[L-.006,.017]],sw-.003,fm,0,.002);
      ext(g,[[-.038,.004],[-.050,-.030],[-.064,-.090],[-.016,-.100],[.004,-.030],[.018,-.002]],.029,big?mat.black:mat.poly,0,.005);
      guard(g,.012,.064,-.030,-.002,fm);
      ext(mag,[[-.030,.006],[-.054,-.092],[-.020,-.100],[.006,.002]],.020,mat.mag,0,.002);ext(mag,[[-.066,-.090],[-.068,-.101],[-.014,-.112],[-.012,-.101]],.028,mat.black,0,.003);
      cyl(mag,-.020,.004,.008,.0045,mat.brass,0,.0045,10);
      w.out=P(-.024,-.098).normalize();w.outLen=.115;w.muzzle=P(id==='usp'?L+.125:L+.01,.033);w.eject=P(.045,top-.003,.012);w.travel=.036;w.sup=id==='usp';
      S.T=grip(P(-.056,-.040,.020),[-.10,-.27,-1],[-1,-.05,-.35]);
      S.G=grip(P(.012,-.048,-.022),[.12,-.42,-1],[1,.12,.18]);
      S.M=grip(P(-.040,-.114,-.002),[.75,.05,-.75],[-.12,1,.1]);
      S.B=grip(P(-.026,top+.004,-.002),[1,-.05,-.10],[.05,-1,.05]);
      w.hold=[.052,-.098,-.335,.02,.085,0];
    }else if(k==='smg'){
      const mc=id==='mac10';
      if(mc){
        box(g,-.085,.120,.004,.058,.046,mat.steel,0,.003);cyl(g,.12,.175,.036,.0085,mat.dark);cyl(g,.168,.176,.036,.0105,mat.dark);
        cyl(bolt,.030,.042,.066,.006,mat.steel);box(bolt,.030,.042,.056,.070,.012,mat.silver,0,.002);box(g,-.06,.10,.057,.0595,.018,mat.black);
        ext(g,[[-.026,.006],[-.034,-.095],[.010,-.098],[.020,.006]],.032,mat.steel,0,.003);guard(g,.018,.070,-.030,.004,mat.steel);
        box(g,.104,.110,.058,.072,.004,mat.dark);box(g,-.082,-.076,.058,.070,.020,mat.dark);
        box(g,-.175,-.085,.030,.036,.006,mat.dark,.017);box(g,-.175,-.085,.030,.036,.006,mat.dark,-.017);box(g,-.182,-.174,-.02,.045,.040,mat.dark);
        box(mag,-.026,.008,-.205,.004,.022,mat.mag,0,.002);box(mag,-.030,.012,-.212,-.203,.027,mat.black);
      }else{
        ext(g,[[-.090,.006],[-.090,.050],[-.080,.062],[.150,.062],[.165,.045],[.165,.010],[.10,-.004],[-.02,-.004]],.044,mat.poly,0,.005);
        box(g,-.05,.14,.061,.066,.020,mat.black);slats(g,-.045,.135,13,.064,.070,.020,mat.black);cyl(g,.16,.205,.034,.0125,mat.dark);
        box(g,.045,.125,.042,.050,.003,mat.black,-.0215,.0005);pin(bolt,.108,.046,-.046,-.020,.0055,mat.silver);
        ext(g,[[-.028,.004],[-.040,-.090],[.006,-.094],[.022,.004]],.034,mat.poly,0,.006);guard(g,.018,.074,-.032,.002,mat.poly);
        ext(g,[[.100,-.002],[.096,-.062],[.118,-.064],[.128,-.002]],.026,mat.poly,0,.005);
        ext(mag,[[-.026,.004],[-.050,-.175],[-.014,-.180],[.008,.004]],.021,mat.mag,0,.002);ext(mag,[[-.054,-.172],[-.056,-.184],[-.010,-.190],[-.009,-.178]],.027,mat.black);
        cyl(g,-.01,.03,.082,.013,mat.black);cyl(g,.026,.031,.082,.0115,mat.glass);cyl(g,-.0105,-.009,.082,.0115,mat.glass);box(g,-.005,.025,.066,.074,.018,mat.black);
      }
      w.out=(mc?P(-.02,-1):P(-.13,-.99)).normalize();w.outLen=.20;w.muzzle=P(mc?.185:.215,.035);w.eject=P(.05,.045,.024);w.travel=mc?.055:.050;
      S.T=grip(P(-.044,-.044,.018),[-.10,-.27,-1],[-1,-.05,-.35]);
      S.G=mc?grip(P(.142,.018,-.010),[.75,.10,-.75],[.45,1,.05]):grip(P(.110,-.034,-.014),[.15,.10,-1],[1,0,.15]);
      S.M=mc?grip(P(-.010,-.165,-.012),[.25,.12,-1],[1,.05,.1]):grip(P(-.030,-.150,-.012),[.25,.12,-1],[1,.05,.1]);
      S.B=mc?grip(P(.036,.076,-.002),[1,-.05,-.1],[.05,-1,.05]):grip(P(.092,.050,-.040),[.45,.35,-.80],[.75,-.25,.62]);
      w.hold=[.064,-.104,-.275,.02,.075,0];
    }else if(id==='ak'){
      ext(g,[[-.078,-.012],[-.082,.040],[.200,.040],[.200,-.004],[.020,-.018]],.034,mat.steel,0,.002);
      ext(g,[[-.080,.039],[-.076,.058],[-.060,.064],[.108,.064],[.118,.039]],.031,mat.steel,0,.006);
      for(let i=0;i<4;i++)box(g,-.050+i*.040,-.044+i*.040,.050,.0665,.029,mat.dark,0,.001);
      ext(g,[[.118,.036],[.122,.068],[.150,.074],[.205,.060],[.205,.036]],.024,mat.dark,0,.002);box(g,.118,.123,.070,.080,.016,mat.black);
      ext(g,[[.200,-.010],[.200,.040],[.350,.038],[.360,.004],[.300,-.006]],.044,mat.wood,0,.007);ext(g,[[.205,.044],[.208,.070],[.345,.068],[.350,.044]],.034,mat.wood,0,.007);
      cyl(g,.35,.60,.028,.0082,mat.dark);cyl(g,.35,.455,.056,.0085,mat.dark);ext(g,[[.440,.020],[.440,.064],[.462,.064],[.474,.020]],.018,mat.dark);
      ext(g,[[.548,.018],[.552,.078],[.562,.078],[.574,.018]],.014,mat.dark);cyl(g,.60,.632,.028,.0115,mat.dark);
      ext(g,[[-.034,-.012],[-.060,-.090],[-.050,-.100],[-.020,-.096],[.002,-.014]],.029,mat.wood,0,.006);guard(g,.006,.066,-.044,-.012,mat.steel);
      ext(g,[[-.080,.034],[-.300,-.050],[-.302,-.135],[-.275,-.137],[-.120,-.034],[-.080,-.012]],.034,mat.wood,0,.007);
      cyl(bolt,.050,.150,.046,.0075,mat.silver,.010);pin(bolt,.140,.044,.012,.050,.0048,mat.silver);box(g,.02,.118,.038,.052,.004,mat.black,.0165,.0005);
      box(g,-.03,.03,.008,.014,.003,mat.dark,.0185);
      const a=[],b=[];for(let i=0;i<=8;i++){const t=i/8,c=t*.62,r0=.30,r1=.236;a.push([.070+.300-Math.cos(c)*r0+.0-.0,-.006-Math.sin(c)*r0]);b.push([.134+.236-Math.cos(c)*r1,-.006-Math.sin(c)*r1])}
      ext(mag,[...a,...b.reverse()],.024,mat.mag,0,.003);for(let i=1;i<5;i++){const c=.12+i*.11,r=.268,f=.37-Math.cos(c)*r,u=-.006-Math.sin(c)*r;const m=box(mag,f-.026,f+.026,u-.0014,u+.0014,.0262,mat.dark,0,.0004)}
      for(const [f,u] of[[-.06,.0],[.0,.028],[.06,.006],[.165,.012],[.185,.028]])pin(g,f,u,-.0182,-.016,.0032,mat.dark);box(g,.075,.125,-.002,.018,.0355,mat.dark,0,.004);
      w.out=P(.10,-1).normalize();w.outLen=.13;w.rock=.36;w.rockAt=P(.134,-.004);w.muzzle=P(.64,.028);w.eject=P(.09,.050,.02);w.travel=.082;
      S.T=grip(P(-.052,-.046,.017),[-.10,-.27,-1],[-1,-.05,-.35]);
      S.G=grip(P(.285,-.010,-.004),[.80,.14,-.60],[-.25,1,.05]);
      S.M=grip(P(.122,-.105,-.014),[.18,.18,-1],[1,0,.12]);
      S.B=grip(P(.135,.062,.024),[.92,-.35,.05],[-.1,-.7,.75]);
      w.hold=[.074,-.112,-.262,.012,.060,0];
    }else if(id==='m4'){
      ext(g,[[-.060,-.004],[-.066,.046],[-.060,.058],[.170,.058],[.176,.008],[.128,-.024],[.080,-.024],[.060,-.004]],.032,mat.dark,0,.003);
      box(g,-.055,.40,.058,.064,.020,mat.black);slats(g,-.05,.395,30,.062,.068,.020,mat.black);
      ext(g,[[.176,.002],[.176,.056],[.405,.056],[.405,.008]],.044,mat.poly,0,.009);for(let i=0;i<5;i++)box(g,.200+i*.040,.226+i*.040,.024,.034,.0455,mat.black,0,.001);
      cyl(g,.40,.47,.032,.0085,mat.dark);cyl(g,.47,.625,.032,.0175,mat.dark);cyl(g,.620,.627,.032,.014,mat.black);
      ext(g,[[-.022,-.002],[-.052,-.084],[-.044,-.094],[-.012,-.092],[.012,-.004]],.029,mat.poly,0,.006);guard(g,.012,.072,-.034,-.004,mat.dark);
      cyl(g,-.200,-.060,.036,.014,mat.dark);ext(g,[[-.150,.056],[-.290,.056],[-.298,-.066],[-.275,-.070],[-.150,.012]],.036,mat.poly,0,.006);
      box(bolt,.050,.112,.026,.046,.003,mat.silver,.0162,.0006);box(g,-.072,-.058,.048,.057,.040,mat.dark);
      box(g,.050,.062,.010,.036,.006,mat.steel,-.0175,.001);pin(g,.080,.000,.015,.020,.005,mat.steel);
      // 紅點
      box(g,.040,.090,.066,.076,.026,mat.black);ext(g,[[.040,.074],[.040,.116],[.085,.116],[.092,.074]],.004,mat.black,-.017);ext(g,[[.040,.074],[.040,.116],[.085,.116],[.092,.074]],.004,mat.black,.017);box(g,.040,.085,.113,.118,.037,mat.black);box(g,.080,.083,.076,.114,.031,new THREE.MeshStandardMaterial({color:0x9fd0ff,roughness:.05,metalness:.2,transparent:true,opacity:.16}));
      ext(mag,[[.084,-.004],[.082,-.075],[.090,-.150],[.146,-.138],[.134,-.070],[.132,-.004]],.022,mat.mag,0,.003);slats(mag,.094,.124,3,-.13,-.03,.0235,mat.dark);ext(mag,[[.086,-.146],[.084,-.158],[.148,-.146],[.148,-.134]],.026,mat.black);cyl(mag,.09,.13,.000,.005,mat.brass,0,.004,10);
      w.out=P(.02,-1).normalize();w.outLen=.13;w.muzzle=P(.635,.032);w.eject=P(.08,.036,.018);w.travel=.060;w.sup=true;w.holdOpen=true;
      S.T=grip(P(-.044,-.040,.017),[-.10,-.27,-1],[-1,-.05,-.35]);
      S.G=grip(P(.300,.000,-.004),[.80,.14,-.60],[-.25,1,.05]);
      S.M=grip(P(.112,-.092,-.013),[.18,.18,-1],[1,0,.12]);
      S.B=grip(P(.052,.022,-.021),[.10,.75,-.70],[1,.05,.1]);
      w.hold=[.074,-.114,-.262,.012,.060,0];
    }else{ // awp
      ext(g,[[-.300,.030],[-.110,.028],[-.050,.034],[.330,.026],[.345,-.010],[.160,-.022],[.060,-.024],[.010,-.012],[-.020,-.020],[-.045,-.096],[-.085,-.096],[-.078,-.045],[-.110,-.036],[-.200,-.062],[-.300,-.094]],.046,mat.green,0,.009);
      box(g,-.312,-.299,-.096,.034,.044,mat.black,0,.004);box(g,-.255,-.13,.028,.050,.034,mat.green,0,.006);
      cyl(g,-.050,.200,.046,.0165,mat.dark);cyl(g,.200,.700,.046,.0115,mat.dark,0,.0145);cyl(g,.700,.765,.046,.0175,mat.dark);box(g,.715,.722,.03,.062,.037,mat.black);box(g,.738,.745,.03,.062,.037,mat.black);
      cyl(g,-.050,.200,.108,.0140,mat.dark);cyl(g,.180,.275,.108,.0240,mat.dark,0,.0170);cyl(g,.272,.277,.108,.0215,mat.glass);cyl(g,-.095,-.035,.108,.0195,mat.dark);cyl(g,-.097,-.094,.108,.0165,mat.glass);
      cyl(g,.060,.085,.126,.010,mat.dark);pin(g,.072,.108,.012,.030,.0095,mat.dark);for(const f of[.015,.135])box(g,f,f+.022,.058,.120,.020,mat.dark);
      guard(g,.010,.068,-.044,-.016,mat.dark);
      cyl(bolt,-.080,.020,.046,.0105,mat.silver);const h=new THREE.Group();h.position.set(0,.046,.040);bolt.add(h);w.handle=h;
      const rod=new THREE.CylinderGeometry(.0042,.0042,.050,10);rod.translate(0,-.025,0);const o=add(h,rod,mat.silver);o.position.x=.004;o.rotation.z=1.05;const kn=new THREE.SphereGeometry(.0105,14,10);kn.translate(.048,-.027,0);add(h,kn,mat.black);
      box(mag,.075,.150,-.075,-.004,.030,mat.mag,0,.003);box(mag,.072,.153,-.082,-.073,.034,mat.black);cyl(mag,.085,.145,.000,.006,mat.brass,0,.005,10);
      w.out=P(.02,-1).normalize();w.outLen=.12;w.muzzle=P(.775,.046);w.eject=P(.05,.056,.02);w.travel=.085;w.manual=true;
      S.T=grip(P(-.072,-.042,.018),[-.10,-.27,-1],[-1,-.05,-.35]);
      S.G=grip(P(.270,-.016,-.004),[.80,.14,-.60],[-.25,1,.05]);
      S.M=grip(P(.112,-.078,-.004),[.60,.05,-.80],[.1,1,.1]);
      const kb=lift=>{const a=1.05*1,ang=lift*.95,x=.048*Math.cos(ang)+.027*Math.sin(ang),y=.048*Math.sin(ang)-.027*Math.cos(ang);return P(-.040,.046+y,x)};
      const bg=(l,b)=>grip(kb(l).add(V3(.012,.004,b*.085+.01)),[-.15,.05-l*.1,-1],[-.95,-.35-l*.25,-.25]);
      S.B=bg(0,0);S.Bu=bg(1,0);S.Bb=bg(1,1);
      w.hold=[.082,-.132,-.310,.010,.058,0];
    }
    /* 由握匣手勢推出整條拔匣路徑：手和彈匣用同一個剛體變換，不會滑手 */
    const T=(v)=>new THREE.Matrix4().makeTranslation(v.x,v.y,v.z);
    const slide=d=>T(w.out.clone().multiplyScalar(d));
    const rock=a=>w.rock?T(w.rockAt).multiply(new THREE.Matrix4().makeRotationX(-a)).multiply(T(w.rockAt.clone().negate())):new THREE.Matrix4();
    w.path={M:new THREE.Matrix4(),M1:slide(.012).multiply(rock(w.rock||0)),M2:slide(w.outLen).multiply(rock((w.rock||0)*.55)),M3:slide(w.outLen+.09).multiply(T(V3(-.05,0,.02)))};
    for(const n of['M1','M2','M3'])S[n]=w.path[n].clone().multiply(S.M);
    if(!w.manual&&S.B){const tr=new THREE.Vector3(0,0,w.travel*(k==='pistol'?1.12:1));
      S.V=T(V3(id==='ak'?-.095:-.055,id==='ak'?.075:.034,.015)).multiply(S.B);
      if(id==='m4')S.Bo=T(V3(-.045,.012,.015)).multiply(S.B);
      else{const base=k==='pistol'?T(V3(0,0,w.travel)):new THREE.Matrix4();
        S.B1=T(tr).multiply(S.B);S.B2=T(tr.clone().add(V3(-.01,.035,.05))).multiply(S.B);S.B=base.multiply(S.B)}}
    if(!w.manual&&k!=='pistol'&&id!=='m4'&&id!=='ak')w.closedBolt=true;
    w.magInv=S.M.clone().invert();
    mag.matrixAutoUpdate=false;
    const bb=new THREE.Box3().setFromObject(mag);w.magC=bb.getCenter(V3());w.magH=bb.getSize(V3()).multiplyScalar(.5);
    return w}

  /* ======== 場景節點 ======== */
  const rig=new THREE.Group();scene.add(rig);
  const gunRoot=new THREE.Group();gunRoot.matrixAutoUpdate=false;rig.add(gunRoot);
  const hL=makeHand(false),hR=makeHand(true),aL=makeArm(),aR=makeArm();
  for(const h of[hL,hR])h.matrixAutoUpdate=false;rig.add(hL,hR,aL,aR,aL.cuff,aR.cuff);
  const pouch=grip(V3(-.080,-.330,-.200),[.35,.45,-.8],[.55,.75,.1]);
  const elbow={L:V3(-.170,-.480,-.050),R:V3(.190,-.430,.030)};
  const guns={}; let G=null,pend=null;
  const gun=id=>guns[id]||(guns[id]=build(id));

  /* 槍口火光、煙 */
  const tex=(draw,s=128)=>{const c=document.createElement('canvas');c.width=c.height=s;draw(c.getContext('2d'),s);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t};
  const fTex=tex((x,s)=>{x.translate(s/2,s/2);const g=x.createRadialGradient(0,0,0,0,0,s/2);g.addColorStop(0,'rgba(255,250,225,1)');g.addColorStop(.18,'rgba(255,214,120,.95)');g.addColorStop(.5,'rgba(255,130,40,.38)');g.addColorStop(1,'rgba(255,80,0,0)');x.fillStyle=g;x.beginPath();for(let i=0;i<14;i++){const a=i/14*6.283,r=(i%2?.17:.5)*s*(i%4===0?1:.8);x.lineTo(Math.cos(a)*r,Math.sin(a)*r)}x.closePath();x.fill();x.beginPath();x.arc(0,0,s*.2,0,7);x.fill()});
  const sTex=tex((x,s)=>{const g=x.createRadialGradient(s/2,s/2,0,s/2,s/2,s/2);g.addColorStop(0,'rgba(255,255,255,.5)');g.addColorStop(.5,'rgba(255,255,255,.18)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,s,s)});
  const flash=new THREE.Sprite(new THREE.SpriteMaterial({map:fTex,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false}));flash.visible=false;rig.add(flash);
  const smoke=[];for(let i=0;i<14;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:sTex,color:0xc9ccd0,transparent:true,depthWrite:false,opacity:0}));s.visible=false;s.life=0;s.vel=V3();rig.add(s);smoke.push(s)}
  let smokeI=0;
  function puff(p,v,size,life,op){const s=smoke[smokeI++%smoke.length];s.position.copy(p);s.vel.copy(v);s.size=size;s.life=s.max=life;s.op=op;s.material.rotation=Math.random()*6;s.visible=true}

  /* ======== 剛體：彈殼、掉落的彈匣 ========
     重力方向讀手機感測器；轉動手機時物體留在真實空間，不會黏在畫面上 */
  const grav=V3(0,-9.81,0), FLOOR=1.35, bodies=[];
  const shellGeo=(()=>{const g=new THREE.CylinderGeometry(1,1,1,12);return g})();
  function shellMesh(len){const g=new THREE.Group(),r=len*.125+.0022;const a=new THREE.Mesh(shellGeo,mat.brass);a.scale.set(r,len*.8,r);a.position.y=-len*.1;const n=new THREE.Mesh(shellGeo,mat.brass);n.scale.set(r*.72,len*.22,r*.72);n.position.y=len*.39;const h=new THREE.Mesh(shellGeo,mat.dark);h.scale.set(r*.74,.0006,r*.74);h.position.y=len*.5;g.add(a,n,h);return g}
  function spawn(mesh,pts,rad,m,I,pos,q,v,w,type){
    if(bodies.length>28){const o=bodies.shift();rig.remove(o.mesh)}
    rig.add(mesh);bodies.push({mesh,pts,rad,m,I,p:pos,q,v,w,type,age:0,hits:0,still:0})}
  const _r=V3(),_v=V3(),_n=V3(),_t=V3(),_c=V3(),_dq=new THREE.Quaternion(),_e=new THREE.Euler();
  function stepBody(b,h){
    if(b.still>.35)return;
    b.v.addScaledVector(grav,h);b.v.multiplyScalar(1-.12*h);b.w.multiplyScalar(1-.25*h);
    b.p.addScaledVector(b.v,h);
    const wl=b.w.length();if(wl>1e-4){_dq.setFromAxisAngle(_c.copy(b.w).divideScalar(wl),wl*h);b.q.premultiply(_dq).normalize()}
    _n.copy(grav).normalize().negate();
    let touch=false;
    for(const lp of b.pts){
      _r.copy(lp).applyQuaternion(b.q);
      const depth=-(FLOOR-b.rad)-(_r.dot(_n)+b.p.dot(_n));
      if(depth<=0)continue;touch=true;
      b.p.addScaledVector(_n,depth*.6);
      _r.addScaledVector(_n,-b.rad);
      _v.crossVectors(b.w,_r).add(b.v);const vn=_v.dot(_n);if(vn>=0)continue;
      const rn=_c.crossVectors(_r,_n).lengthSq(), rest=vn<-.35?(b.type==='shell'?.46:.22):0;
      const j=-(1+rest)*vn/(1/b.m+rn/b.I);
      _t.copy(_v).addScaledVector(_n,-vn);const vt=_t.length();
      _v.copy(_n).multiplyScalar(j);if(vt>1e-4)_v.addScaledVector(_t,-Math.min(.38*j,vt/(1/b.m+_r.lengthSq()/b.I))/vt);
      b.v.addScaledVector(_v,1/b.m);b.w.addScaledVector(_c.crossVectors(_r,_v),1/b.I);
      if(vn<-.5&&b.hits<4&&b.age-(b.lastHit||-1)>.05){b.hits++;b.lastHit=b.age;onEvent(b.type==='shell'?'shellhit':'maghit',{v:clamp(-vn/4,0,1)})}
    }
    if(touch){const d=Math.exp(-h*2.2);b.v.multiplyScalar(d);b.w.multiplyScalar(d)}
    b.still=touch&&b.v.lengthSq()<.004&&b.w.lengthSq()<.5?b.still+h:0}
  const toRig=(p)=>p.clone().applyMatrix4(gunRoot.matrix), dirRig=(v)=>v.clone().transformDirection(gunRoot.matrix).multiplyScalar(v.length());
  const rnd=(a,b)=>a+Math.random()*(b-a);
  function ejectShell(){
    const len=FEEL[G.id].shell,p=toRig(G.eject),q=new THREE.Quaternion().setFromRotationMatrix(gunRoot.matrix).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2,0,0)));
    const man=G.manual?.65:1,v=dirRig(V3(rnd(1.5,2.1)*man,rnd(1.3,1.9)*man,rnd(.1,.7))),h=len/2-.002,m=len*.25;
    spawn(shellMesh(len),[V3(0,h,0),V3(0,-h,0)],len*.12+.002,m,m*len*len/9,p,q,v,V3(rnd(-10,10),rnd(-26,-14),rnd(-22,-8)),'shell')}
  const magM=new THREE.Matrix4();
  const rounds=v=>G.mag.traverse(o=>{if(o.material===mat.brass)o.visible=v});
  function dropMag(toss){
    const mesh=new THREE.Group(),c=G.mag.clone(true);c.matrixAutoUpdate=true;c.visible=true;c.position.copy(G.magC).negate();c.quaternion.identity();mesh.add(c);
    const p=G.magC.clone().applyMatrix4(magM),q=new THREE.Quaternion().setFromRotationMatrix(magM),e=G.magH,pts=[];
    for(const a of[-1,1])for(const b of[-1,1])for(const d of[-1,1])pts.push(V3(a*e.x*.95,b*e.y*.95,d*e.z*.95));
    const v=dirRig(G.out.clone().multiplyScalar(toss?.5:.95));if(toss)v.add(V3(-.75,.25,-.1));
    const m=.2;spawn(mesh,pts,.001,m,m*(e.y*e.y*4+e.z*e.z*4)/9,p,q,v,V3(toss?rnd(-5,-3):rnd(-1.4,-.6),rnd(-.8,.8),toss?rnd(2,4):rnd(-.5,.5)),'mag')}

  /* ======== 狀態 ======== */
  const sp={x:new Spring(3.4,.62),y:new Spring(3.4,.6),z:new Spring(4.6,.5),rx:new Spring(4.2,.46),ry:new Spring(3.8,.5),rz:new Spring(4.0,.45)};
  const view={x:new Spring(9,.95),y:new Spring(9,.95)};
  const punch={x:0,y:0};
  let last=0,acc=0,clip=null,shotT=-1e9,shotN=0,magMode='seat',locked=false,trig=0,W=1,Hh=1,portrait=true,hidden=false,gyro=V3(),linA=V3(),lowT=-1,drawT=-1,phase=0,fl=0,cycleAt=0,blend=0;
  const ch=[0,0,0,0,0,0],one=[0],held={gun:[0,0,0,0,0,0],L:new THREE.Matrix4(),R:new THREE.Matrix4(),cL:.8,cR:.8};
  const cur={gun:[0,0,0,0,0,0],L:new THREE.Matrix4(),R:new THREE.Matrix4(),cL:.8,cR:.8};
  const play=(def,start,dur,kind)=>{prep(def);clip={def,start,dur,kind,ev:0};hold()};
  const hold=()=>{copy(held.gun,cur.gun);held.L.copy(cur.L);held.R.copy(cur.R);held.cL=cur.cL;held.cR=cur.cR;blend=1};
  function prep(d){if(d.ok)return;d.ok=1;const s=a=>a&&{t:a.map(k=>k[0]),v:a.map(k=>k.slice(1))};d.tg=s(d.gun);d.tb=s(d.bolt);d.tl=s(d.lift)}
  function setGun(id){
    if(G){gunRoot.remove(G.g);rig.remove(G.mag)}
    G=gun(id);gunRoot.add(G.g);rig.add(G.mag);G.mag.visible=true;rounds(true);magMode='seat';clip=null;cycleAt=0}

  const _p=[V3(),V3()],_q=[new THREE.Quaternion(),new THREE.Quaternion()],_s=V3(1,1,1),_m=new THREE.Matrix4();
  const poseM=(n,out)=>n==='P'?out.copy(pouch):out.multiplyMatrices(gunRoot.matrix,G.pose[n]||G.pose.G);
  /* 手的軌跡：先把每個影格換到同一個空間再插值，槍在動時手仍準確對到位置 */
  function handAt(keys,t,out){
    const ts=[],vs=[],n=keys.length;let i=0;while(i<n-2&&t>keys[i+1][0])i++;
    const a=Math.max(0,i-1),b=Math.min(n-1,i+2);
    for(let j=a;j<=b;j++){poseM(keys[j][1],_m);ts.push(keys[j][0]);vs.push([_m.elements[12],_m.elements[13],_m.elements[14]])}
    const o=track(ts,vs,t,[0,0,0]);
    // 鄰段被截掉時端點斜率要用完整資料，上面已多取一格
    const u=smooth(clamp((t-keys[i][0])/(keys[i+1][0]-keys[i][0]),0,1));
    poseM(keys[i][1],_m);_q[0].setFromRotationMatrix(_m);poseM(keys[i+1][1],_m);_q[1].setFromRotationMatrix(_m);
    _q[0].slerp(_q[1],u);out.compose(_p[0].set(o[0],o[1],o[2]),_q[0],_s);
    return keys[i][2]+(keys[i+1][2]-keys[i][2])*u}
  const mixM=(a,b,u,out)=>{a.decompose(_p[0],_q[0],_v);b.decompose(_p[1],_q[1],_v);out.compose(_p[0].lerp(_p[1],u),_q[0].slerp(_q[1],u),_s)};
  function placeArm(arm,handM,el){
    const z=V3().setFromMatrixColumn(handM,2).normalize(),w=V3().setFromMatrixPosition(handM).addScaledVector(z,.012);
    const d=el.clone().sub(w),L=d.length();d.divideScalar(L);
    const x=V3().setFromMatrixColumn(handM,0);x.addScaledVector(d,-x.dot(d)).normalize();const y=V3().crossVectors(d,x);
    arm.matrix.makeBasis(x,y,d).setPosition(w);arm.cuff.matrix.copy(arm.matrix);arm.matrix.scale(V3(1,1,L))}

  function event(name){
    switch(name){
      case'magout':magMode='hand';if(clip.empty)rounds(false);sp.y.kick(-.006);sp.rx.kick(-.035);sp.rz.kick(-.03);break;
      case'magdrop':if(clip.empty)rounds(false);G.mag.visible=false;dropMag(magMode==='hand');if(magMode!=='hand'){sp.y.kick(.003);sp.rx.kick(.015)}magMode='off';break;
      case'magnew':magMode='hand';rounds(true);G.mag.visible=true;break;
      case'magin':magMode='seat';G.mag.visible=true;sp.y.kick(.011);sp.rx.kick(.055);sp.rz.kick(.025);sp.z.kick(-.003);break;
      case'boltback':sp.z.kick(.007);sp.rx.kick(.03);if(clip.kind==='cycle')ejectShell();break;
      case'boltfwd':locked=false;sp.z.kick(-.009);sp.rx.kick(-.04);break;
      case'boltdown':sp.rz.kick(-.02);break;
      case'grab':sp.y.kick(-.003);sp.rx.kick(.012);break;
    }
    onEvent(name,{id:G.id})}

  function physics(h){
    // 手機轉動 → 槍慢半拍跟上；走路震動 → 槍跟著晃
    sp.ry.t=clamp(-gyro.y*.045,-.13,.13);sp.rx.t=clamp(-gyro.x*.040,-.11,.11);sp.rz.t=clamp(-gyro.z*.035+gyro.y*.018,-.12,.12);
    sp.x.t=clamp(gyro.y*.006,-.018,.018);sp.y.t=clamp(-gyro.x*.006,-.018,.018);
    sp.y.v-=clamp(linA.y,-8,8)*h*.055;sp.x.v-=clamp(linA.x,-8,8)*h*.045;sp.z.v-=clamp(linA.z,-8,8)*h*.03;
    for(const k in sp)sp[k].step(h);
    const idle=last-shotT;                       // 停火後準心自己回正
    if(idle>130){const d=Math.exp(-h/.16);view.x.t*=d;view.y.t*=d}
    view.x.step(h);view.y.step(h);
    for(const b of bodies)stepBody(b,h)}

  function frame(now){
    let dt=last?(now-last)/1000:0;last=now;if(dt<0)dt=0;dt=Math.min(dt,.1);
    // 世界物體隨手機反向旋轉
    const gl=gyro.length()*dt;
    if(gl>1e-5&&bodies.length){_dq.setFromAxisAngle(_c.copy(gyro).normalize(),-gl);for(const b of bodies){b.p.applyQuaternion(_dq);b.v.applyQuaternion(_dq);b.w.applyQuaternion(_dq);b.q.premultiply(_dq)}}
    acc+=dt;while(acc>=H){physics(H);acc-=H}
    punch.x=view.x.x;punch.y=view.y.x;phase+=dt;
    if(pend&&now>=lowT+110){setGun(pend.id);locked=!!pend.empty;pend=null;drawT=now;sp.rx.kick(.03)}
    if(!G){R.render(scene,cam);return}
    if(cycleAt&&now>=cycleAt&&!clip){cycleAt=0;play(CLIPS.awp.cycle,now,1100,'cycle')}

    /* 1. 槍的動畫姿勢 */
    let t=-1;
    if(clip){t=(now-clip.start)/clip.dur;if(t>=1)t=1}
    if(clip)track(clip.def.tg.t,clip.def.tg.v,t,ch);else ch.fill(0);
    if(blend>0){blend=Math.max(0,blend-dt/.14);const b=smooth(blend);for(let i=0;i<6;i++)ch[i]+=(held.gun[i]-ch[i])*b}
    copy(cur.gun,ch);
    let low=0;if(pend)low=smooth(clamp((now-lowT)/110,0,1));else if(drawT>=0){const u=clamp((now-drawT)/420,0,1);low=Math.pow(1-u,3);if(u>=1)drawT=-1}
    const hd=G.hold,br=Math.sin(phase*1.7),br2=Math.sin(phase*.83+1);
    const z=portrait?-.20:-.05,xs=portrait?-.002:.045,ys=portrait?-.050:-.012;
    _e.set(hd[3]+ch[3]+sp.rx.x+br*.0022-low*.75,hd[4]+ch[4]+sp.ry.x+br2*.0020+low*.25,hd[5]+ch[5]+sp.rz.x+low*.35,'YXZ');
    gunRoot.matrix.compose(_p[0].set(hd[0]+xs+ch[0]+sp.x.x+br2*.0006,hd[1]+ys+ch[1]+sp.y.x+br*.0011-low*.20,hd[2]+z+ch[2]+sp.z.x),_q[0].setFromEuler(_e),_s);

    /* 2. 動作事件 */
    if(clip){const ev=clip.def.events;while(clip.ev<ev.length&&t>=ev[clip.ev][0])event(ev[clip.ev++][1])}

    /* 3. 槍機／滑套 */
    let bp=0;const st=(now-shotT)/1000;
    if(clip&&clip.def.tb&&!(clip.kind==='reload'&&!clip.empty)){bp=track(clip.def.tb.t,clip.def.tb.v,t,one)[0];if(G.closedBolt&&clip.def===CLIPS.deagle.emp)bp=t<.66?0:t<.75?smooth(clamp((t-.66)/.075,0,1)):bp}
    else if(locked)bp=1;
    if(!G.manual&&st<.075){const s=st<.022?smooth(st/.022):1-smooth(clamp((st-.026)/.045,0,1));bp=locked?(st<.022?s:1):s}
    if(G.id==='ak'&&locked&&!clip&&st>=.075)bp=0;
    G.bolt.position.z=bp*G.travel;
    if(G.handle)G.handle.rotation.z=clip&&clip.def.tl?track(clip.def.tl.t,clip.def.tl.v,t,one)[0]*.95:0;

    /* 4. 雙手 */
    const Lk=clip&&clip.def.L,Rk=clip&&clip.def.R;
    if(Lk)cur.cL=handAt(Lk,t,cur.L);else{poseM('G',cur.L);cur.cL=G.id==='awp'?.7:.8}
    if(Rk)cur.cR=handAt(Rk,t,cur.R);else{poseM('T',cur.R);cur.cR=.86}
    if(blend>0){const b=smooth(blend);mixM(cur.L,held.L,b,cur.L);mixM(cur.R,held.R,b,cur.R);cur.cL+=(held.cL-cur.cL)*b}
    hL.matrix.copy(cur.L);hR.matrix.copy(cur.R);hL.curl(cur.cL);trig=Math.max(0,trig-dt*9);hR.curl(cur.cR,Rk&&t>.1&&t<.95?0:-.66+trig*.16);
    placeArm(aL,cur.L,elbow.L);placeArm(aR,cur.R,elbow.R);

    /* 5. 彈匣跟槍或跟手 */
    if(magMode==='hand')magM.multiplyMatrices(cur.L,G.magInv);else magM.copy(gunRoot.matrix);
    G.mag.matrix.copy(magM);

    /* 6. 火光、煙、剛體 */
    fl=Math.max(0,fl-dt/.045);flash.visible=fl>0&&!hidden;
    if(fl>0){flash.position.copy(toRig(G.muzzle));flash.material.opacity=fl;const s=flash.size*(1.25-fl*.3);flash.scale.set(s,s,1);flashL.position.copy(flash.position)}
    flashL.intensity=fl*(G.sup?.25:1.6);
    for(const s of smoke)if(s.life>0){s.life-=dt;const u=1-s.life/s.max;s.position.addScaledVector(s.vel,dt);s.vel.multiplyScalar(1-2.5*dt);s.vel.y+=.12*dt;const k=s.size*(1+u*3);s.scale.set(k,k,1);s.material.opacity=s.op*(1-u)*(1-u);if(s.life<=0)s.visible=false}
    for(let i=bodies.length-1;i>=0;i--){const b=bodies[i];b.age+=dt;if(b.age>(b.type==='mag'?7:5)){rig.remove(b.mesh);bodies.splice(i,1);continue}b.mesh.position.copy(b.p);b.mesh.quaternion.copy(b.q)}
    if(t>=1){const k=clip.kind;clip=null;locked=false;magMode='seat';G.mag.visible=true;onEvent('done',{kind:k})}
    gunRoot.visible=hL.visible=hR.visible=aL.visible=aR.visible=aL.cuff.visible=aR.cuff.visible=!hidden;if(hidden)G.mag.visible=false;else if(magMode!=='off')G.mag.visible=true;
    R.render(scene,cam)}

  const api={
    resize(w,h){W=w;Hh=h;portrait=w<h;R.setSize(w,h,false);cam.aspect=w/h;cam.fov=portrait?55:46;cam.updateProjectionMatrix()},
    /* 切槍：先放下再舉起，約 0.45 秒後可開火 */
    equip(id,now=last,o={}){if(!FEEL[id]||(G&&G.id===id&&!pend&&!o.force))return;if(!G||o.instant){setGun(id);locked=!!o.empty;pend=null;drawT=o.instant?-1:now}else{pend={id,empty:o.empty};lowT=now;if(clip)hold();clip=null;cycleAt=0}onEvent('draw',{id})},
    get ready(){return !!G&&!pend&&(drawT<0||last-drawT>330)},
    get reloading(){return !!clip&&clip.kind==='reload'},
    get busy(){return !!clip},
    /* 開火：回傳這一發的準心偏移量，遊戲用它算彈著點 */
    fire(now=last,o={}){
      if(!G)return punch;const F=FEEL[G.id];
      if(clip&&clip.kind==='cycle'){hold();clip=null}
      shotN=now-shotT>380?0:shotN+1;shotT=now;trig=1;
      const j=1+Math.random()*.16-.08,auto=F.kind==='rifle'||F.kind==='smg',s=Math.sign(PATTERN[shotN%PATTERN.length]||(Math.random()-.5));
      sp.z.kick(F.back*j);sp.rx.kick(F.up*j);sp.ry.kick(F.up*.22*(auto?-s*.6:rnd(-1,1)));sp.rz.kick(F.roll*rnd(-1,1));sp.y.kick(F.up*.02);
      const first=auto&&shotN===0?.6:1;
      view.y.t=Math.min(F.cap,view.y.t+F.climb*first*(1-.55*view.y.t/F.cap));view.x.t=clamp(view.x.t+F.side*(auto?PATTERN[shotN%PATTERN.length]*.8:rnd(-.6,.6)),-F.cap*.6,F.cap*.6);
      fl=1;flash.size=(G.sup?.045:F.kind==='pistol'?.13:F.kind==='smg'?.14:F.kind==='sniper'?.30:.19)*rnd(.85,1.2);flash.material.rotation=Math.random()*6.28;
      const mz=toRig(G.muzzle);puff(mz,dirRig(V3(rnd(-.1,.1),.15,-.7)),.035,.55,G.sup?.30:.2);if(F.kind==='sniper'||G.id==='deagle')for(let i=0;i<3;i++)puff(mz,dirRig(V3(rnd(-.4,.4),rnd(0,.3),-.9)),.05,.8,.3);
      if(!G.manual)ejectShell();
      locked=!!o.last;if(G.manual&&!o.last)cycleAt=now+190;
      return punch},
    dry(){trig=1;sp.rx.kick(-.008);onEvent('dry',{})},
    reload(now=last,empty,rl){if(!G)return;const i=reloadInfo(G.id,empty,rl);cycleAt=0;if(!empty)locked=false;play(clipFor(G.id,empty),now,i.total*1000,'reload');clip.empty=empty;return i},
    /* 中斷換彈：從目前姿勢平滑回到持槍，不會瞬移 */
    cancel(){if(clip&&clip.kind==='reload'){hold();clip=null;magMode='seat';rounds(true)}},
    reset(){for(const k in sp)sp[k].zero();view.x.zero();view.y.zero();clip=null;cycleAt=0;blend=0;locked=false;magMode='seat';for(const b of bodies)rig.remove(b.mesh);bodies.length=0},
    /* 手機感測器，相機座標：轉速 rad/s、線加速度、重力方向 */
    motion(gx,gy,gz,ax=0,ay=0,az=0,g){const k=.5;gyro.set(gyro.x+(gx-gyro.x)*k,gyro.y+(gy-gyro.y)*k,gyro.z+(gz-gyro.z)*k);linA.set(ax,ay,az);if(g){const l=Math.hypot(g[0],g[1],g[2]);if(l>3)grav.set(g[0],g[1],g[2]).multiplyScalar(9.81/l)}},
    light(r,g,b){const l=Math.max(.02,(r+g+b)/3),e=clamp(.32+l*1.5,.3,1.5);hemi.color.setRGB(r/l,g/l,b/l).lerp(new THREE.Color(1,1,1),.55);sun.color.copy(hemi.color);hemi.intensity=.55*e;sun.intensity=1.7*e;fill.intensity=.5*e;R.toneMappingExposure=.55+.5*e},
    set hidden(v){hidden=v}, get hidden(){return hidden},
    punch, frame, bodies, springs:sp, view, THREE,
    dispose(){R.dispose()}
  };
  return api}

/* ======== 動作音效（全部即時合成，不用音檔） ======== */
let nb=null;
export function foley(ac,name,d={},vol=1){
  if(!ac)return;const T=ac.currentTime;
  if(!nb||nb.sampleRate!==ac.sampleRate){nb=ac.createBuffer(1,ac.sampleRate*.4,ac.sampleRate);const a=nb.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=Math.random()*2-1}
  const noise=(at,f,q,len,v,type='bandpass')=>{const s=ac.createBufferSource(),b=ac.createBiquadFilter(),g=ac.createGain();s.buffer=nb;b.type=type;b.frequency.value=f;b.Q.value=q;g.gain.setValueAtTime(.0001,T+at);g.gain.linearRampToValueAtTime(v*vol,T+at+.002);g.gain.exponentialRampToValueAtTime(.0001,T+at+len);s.connect(b).connect(g).connect(ac.destination);s.start(T+at,Math.random()*.2,len+.02)};
  const ring=(at,fs,len,v)=>{for(const f of fs){const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=f*(.98+Math.random()*.04);g.gain.setValueAtTime(v*vol,T+at);g.gain.exponentialRampToValueAtTime(.0001,T+at+len);o.connect(g).connect(ac.destination);o.start(T+at);o.stop(T+at+len+.02)}};
  switch(name){
    case'cloth':noise(0,900,.6,.12,.05);break;
    case'draw':noise(0,700,.6,.14,.07);noise(.16,2600,3,.03,.12);break;
    case'magout':noise(0,2400,3,.03,.35);noise(.02,1300,1.2,.09,.16);ring(0,[1720,2650],.04,.03);break;
    case'magdrop':noise(0,3000,4,.02,.3);noise(.01,1500,1,.08,.14);break;
    case'magnew':noise(0,1000,.7,.09,.07);break;
    case'magin':noise(0,1600,1.2,.05,.16);noise(.035,2100,2.5,.035,.55);noise(.035,320,1,.06,.5);ring(.035,[1240,2230],.05,.04);break;
    case'boltup':noise(0,2800,4,.025,.3);break;
    case'boltback':noise(0,1900,1.4,.07,.26);noise(.05,2700,3,.03,.42);ring(.05,[1580,3100],.05,.03);break;
    case'boltfwd':noise(0,2300,2,.03,.6);noise(0,420,1,.06,.45);ring(0,[1330,2480,3920],.07,.04);break;
    case'boltdown':noise(0,2000,3,.03,.4);noise(0,500,1,.03,.25);break;
    case'grab':noise(0,520,.8,.05,.12);break;
    case'dry':noise(0,3200,5,.02,.35);break;
    case'shellhit':{const v=.05+.10*(d.v||.4);ring(0,[4300,6150,7900],.09+.08*(d.v||0),v*.35);noise(0,5200,3,.015,v*.8);break}
    case'maghit':noise(0,700,1,.06,.35*(d.v||.5));noise(0,2200,2,.03,.25*(d.v||.5));break}
}
