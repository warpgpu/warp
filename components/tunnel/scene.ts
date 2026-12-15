// The warp tunnel. Port of design/opt-1-tunnel/index.html (makeScene).
// "home" is the full scene with the GPU card, stations and post effects.
// "backdrop" is the tunnel and star field only, slow, for other pages.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { cardShape, subscribeTunnel, tunnel, type TunnelCard } from "./store";

export interface SceneOptions {
  mode: "home" | "backdrop";
  setupNames: string[];
  perHour: string; // "an hour"
  freeOf: (free: number, total: number) => string; // "26 of 112 free"
  font: string; // CSS font family for canvas text
}

export interface SceneHandle {
  dispose: () => void;
}

const STEP = 40;
const D = 14;
const zc = (i: number) => -(i + 0.5) * STEP - D;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ss = (a: number, b: number, v: number) => {
  const t = cl((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const TUNNEL_FRAG = `
precision highp float;varying vec3 vW;
uniform float uTime,uTravel,uLen,uSpeed,uCamZ,uPulse,uPulseZ,uExit,uCalm,uDensity;
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h2(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 OR=vec3(0.973,0.078,0.0), BO=vec3(0.888,0.880,0.846), FG=vec3(0.72,0.72,0.72);
vec4 layer(float th,float z,float cols,float seed,float off){
  float x=th*cols; float id=floor(x); float fx=fract(x)-.5;
  float r1=h1(id+seed),r2=h1(id*1.73+seed*3.1),r3=h1(id*3.37+seed*.7);
  if(r1>uDensity*.62+.12) return vec4(0.);
  float w=mix(.07,.2,r3);
  float lane=smoothstep(w,0.,abs(fx));
  float k=mix(.018,.045,r2);
  float zz=(z+off)*k - uTravel*mix(.55,1.45,r1) + r3*37.;
  float seg=fract(zz);
  float L=clamp(uLen*mix(.6,1.3,r2),.02,.97);
  float s=smoothstep(0.,.012,1.-seg)*smoothstep(1.-L,1.,seg);
  s=pow(s,1.6);
  vec3 c=mix(OR,BO,step(.62,r2)); c=mix(c,FG,step(.9,r3)*.6);
  return vec4(c, lane*s);
}
void main(){
  float th=atan(vW.y,vW.x)/6.2831853+.5;
  float z=vW.z;
  float dist=uCamZ-z;
  float ca=.25+uSpeed*.45;
  vec3 col=vec3(0.);
  for(int l=0;l<3;l++){
    float cols=l==0?96.:(l==1?160.:240.); float sd=float(l)*11.3;
    vec4 r=layer(th,z,cols,sd,ca); vec4 g=layer(th,z,cols,sd,0.); vec4 b=layer(th,z,cols,sd,-ca);
    float gain=l==0?1.6:(l==1?1.0:.6);
    col+=vec3(r.r*r.a,g.g*g.a,b.b*b.a)*gain;
  }
  float rib=smoothstep(.04,0.,abs(fract(z/7.)-.5)-.46);
  vec3 base=vec3(.016,.014,.013)+vec3(.05,.03,.025)*rib;
  float fade=exp(-max(dist,0.)*.018);
  float near=smoothstep(0.,6.,dist);
  vec3 haze=mix(vec3(.26,.05,.005),vec3(.95,.55,.3),uExit);
  col=col*(.35+.65*fade)*near*(1.-uCalm*.55);
  col=base+col+haze*(1.-fade)*(.22+uExit*2.4);
  float pr=exp(-abs(z-uPulseZ)*1.2)*uPulse; col+=vec3(1.,.45,.15)*pr*1.4;
  float g2=h2(gl_FragCoord.xy+fract(uTime*7.)*100.)-.5; col+=g2*.03;
  gl_FragColor=vec4(col,1.);
}`;

const STAR_VERT = `attribute vec4 aStar;uniform float uTravel,uLen,uCamZ,uSpeed;varying float vA;varying float vT;varying float vR;
void main(){float d=mod(aStar.z+uTravel*(6.+aStar.w*8.),240.);float dist=240.-d;
  vec3 p=vec3(aStar.xy,uCamZ-dist-1.);
  float len=.3+uLen*(6.+aStar.w*10.)*(.4+uSpeed*.6);
  vec2 rad=normalize(aStar.xy+1e-4); vec2 perp=vec2(-rad.y,rad.x);
  float w=.018+aStar.w*.02;
  vec3 pos=p+vec3(perp*position.x*w,0.)+vec3(0.,0.,-position.z*len);
  vT=-position.z; vR=aStar.w;
  vA=smoothstep(0.,40.,240.-dist)*smoothstep(1.,8.,dist);
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`;
const STAR_FRAG = `varying float vA,vT,vR;uniform float uCalm;void main(){vec3 c=mix(vec3(1.,.42,.12),vec3(1.,.98,.94),step(.5,vR));float a=(1.-vT)*vA*(1.-uCalm*.6);gl_FragColor=vec4(c*a*1.6,a);}`;

export function createScene(canvas: HTMLCanvasElement, opts: SceneOptions): SceneHandle {
  const home = opts.mode === "home";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mobile = matchMedia("(max-width: 760px)").matches;
  const lite = mobile || !home;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: home ? "high-performance" : "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : home ? 1.5 : 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070707);
  const camera = new THREE.PerspectiveCamera(mobile ? 62 : 48, 1, 0.1, 420);
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

  const COL = { orange: new THREE.Color(0xfc4f00), bone: new THREE.Color(0xf2f1ed) };

  /* tunnel */
  const tunnelU = {
    uTime: { value: 0 }, uTravel: { value: 0 }, uLen: { value: 0.3 }, uSpeed: { value: 1 }, uCamZ: { value: 0 },
    uPulse: { value: 0 }, uPulseZ: { value: 0 }, uExit: { value: 0 }, uCalm: { value: 0 }, uDensity: { value: lite ? 0.6 : 1 },
  };
  const tunnelMat = track(new THREE.ShaderMaterial({
    uniforms: tunnelU, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: TUNNEL_FRAG,
  }));
  const tunnelMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(7, 7, 340, lite ? 48 : 96, 1, true)), tunnelMat);
  tunnelMesh.rotation.x = Math.PI / 2;
  scene.add(tunnelMesh);

  /* stretched star field */
  const NS = mobile ? 260 : home ? 900 : 420;
  const starGeo = track(new THREE.InstancedBufferGeometry());
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, -1, -0.5, 0, 0, 0.5, 0, -1, -0.5, 0, -1], 3));
  const sp = new Float32Array(NS * 4);
  for (let i = 0; i < NS; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.pow(Math.random(), 0.6) * 5.8;
    sp[i * 4] = Math.cos(a) * r; sp[i * 4 + 1] = Math.sin(a) * r; sp[i * 4 + 2] = Math.random() * 240; sp[i * 4 + 3] = Math.random();
  }
  starGeo.setAttribute("aStar", new THREE.InstancedBufferAttribute(sp, 4));
  starGeo.instanceCount = NS;
  const starU = { uTravel: { value: 0 }, uLen: { value: 0.3 }, uCamZ: { value: 0 }, uSpeed: { value: 1 }, uCalm: { value: 0 } };
  const stars = new THREE.Mesh(starGeo, track(new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
  })));
  stars.frustumCulled = false;
  scene.add(stars);

  const S = { speed: 1, len: 0.3, travel: 0, boost: 0, calm: 0, credit: 0, pulse: 0, pulseZ: 0, exit: 0, camZ: home ? zc(0) + D : 0 };
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const timer = { t: 0 };

  let homeDraw: ((dt: number, t: number) => void) | null = null;
  let composer: EffectComposer | null = null;
  let resizeExtra: ((w: number, h: number) => void) | null = null;
  let unsubMarket: (() => void) | null = null;

  if (home) {
    const H = buildHome();
    homeDraw = H.draw;
    composer = H.composer;
    resizeExtra = H.resize;
    unsubMarket = H.unsub;
  }

  function buildHome() {
    /* PBR environment: dark room with orange and bone light strips */
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0a0a0a, side: THREE.BackSide })));
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 30), new THREE.MeshBasicMaterial({ color: k % 3 ? COL.orange.clone().multiplyScalar(3) : COL.bone.clone().multiplyScalar(4) }));
      m.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0);
      envScene.add(m);
    }
    const topL = new THREE.Mesh(new THREE.PlaneGeometry(14, 4), new THREE.MeshBasicMaterial({ color: COL.bone.clone().multiplyScalar(2.5) }));
    topL.position.set(0, 12, 4); topL.lookAt(0, 0, 0); envScene.add(topL);
    const pm = new THREE.PMREMGenerator(renderer);
    const envRT = track(pm.fromScene(envScene, 0.02));
    scene.environment = envRT.texture;
    pm.dispose();
    envScene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if (m.material) (m.material as THREE.Material).dispose(); });

    /* station rings */
    const ringGeo = track(new THREE.TorusGeometry(6.7, 0.05, 8, 128));
    const ringMat = track(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(1.6) }));
    for (let i = 1; i < 10; i++) { const r = new THREE.Mesh(ringGeo, ringMat); r.position.z = zc(i) + 6; scene.add(r); }

    /* canvas textures */
    function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void) {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      draw(c.getContext("2d")!, w, h);
      const t = track(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return t;
    }
    function setFont(x: CanvasRenderingContext2D, wt: number, px: number, stretch?: CanvasFontStretch) {
      x.font = `${wt} ${px}px ${opts.font}`;
      try { x.fontStretch = stretch ?? "normal"; } catch { /* old browsers */ }
    }
    const brushed = canvasTex(512, 256, (x, w, h) => {
      x.fillStyle = "#8a8a8a"; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { const v = (110 + Math.random() * 90) | 0; x.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.35})`; x.fillRect(Math.random() * w - 100, Math.random() * h, 60 + Math.random() * 300, 1); }
    });
    brushed.wrapS = brushed.wrapT = THREE.RepeatWrapping; brushed.colorSpace = THREE.NoColorSpace;

    /* GPU card */
    const cardRoot = new THREE.Group(); scene.add(cardRoot);
    const cardTilt = new THREE.Group(); cardRoot.add(cardTilt);
    let card: THREE.Group | null = null;
    let cardDisposables: { dispose: () => void }[] = [];
    let fans: THREE.Group[] = [];
    let clockMat: THREE.ShaderMaterial | null = null;
    let creditBar: THREE.Mesh | null = null;
    let cardL = 3.4;
    const dieU = { uTime: { value: 0 }, uOn: { value: 1 }, uHeat: { value: 0.5 } };
    const dieMat = track(new THREE.ShaderMaterial({
      uniforms: dieU, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 vUv;uniform float uTime,uOn,uHeat;void main(){vec2 p=vUv-.5;float r=length(p*vec2(1.,1.4));
 float core=smoothstep(.16,.0,max(abs(p.x)-.06,abs(p.y)-.08));float glow=exp(-r*7.);
 float flick=.85+.15*sin(uTime*23.)*sin(uTime*7.3);
 vec3 c=mix(vec3(1.,.28,.02),vec3(1.,.9,.75),core)*(core*1.1+glow*.75)*(.35+uHeat*.8)*uOn*flick;gl_FragColor=vec4(c,1.);}`,
    }));

    function buildCard(c: TunnelCard | null) {
      if (card) { cardTilt.remove(card); cardDisposables.forEach((d) => d.dispose()); }
      cardDisposables = [];
      const own = <T extends { dispose: () => void }>(x: T) => (cardDisposables.push(x), x);
      fans = [];
      const shape = cardShape(c?.model ?? "a100", c?.name ?? "A100 80GB");
      const g = new THREE.Group();
      const L = shape.len, Hh = shape.h, T = shape.thick, alu = shape.alu;
      cardL = L;
      const shroudMat = own(new THREE.MeshPhysicalMaterial({
        color: alu ? 0xd4d2cb : 0x3a3936, metalness: 1, roughness: alu ? 0.32 : 0.42, roughnessMap: brushed,
        anisotropy: 0.85, anisotropyRotation: 0, clearcoat: alu ? 0 : 0.4, clearcoatRoughness: 0.3, envMapIntensity: 1.3,
      }));
      g.add(new THREE.Mesh(own(new RoundedBoxGeometry(L, Hh, T, 4, 0.08)), shroudMat));
      const pcb = new THREE.Mesh(own(new THREE.BoxGeometry(L * 0.96, 0.12, T * 0.5)), own(new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7, metalness: 0.2 })));
      pcb.position.set(0, -Hh / 2 - 0.04, -T * 0.15); g.add(pcb);
      const fing = new THREE.Mesh(own(new THREE.BoxGeometry(L * 0.42, 0.08, T * 0.52)), own(new THREE.MeshStandardMaterial({ color: 0xb08d4a, metalness: 1, roughness: 0.3 })));
      fing.position.set(-L * 0.12, -Hh / 2 - 0.1, -T * 0.15); g.add(fing);
      const bracket = new THREE.Mesh(own(new THREE.BoxGeometry(0.06, Hh * 1.18, T * 1.1)), own(new THREE.MeshPhysicalMaterial({ color: 0x9a9890, metalness: 1, roughness: 0.25 })));
      bracket.position.set(-L / 2 - 0.04, 0.04, 0); g.add(bracket);
      const front = T / 2 + 0.001;
      const recessMat = own(new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.9, metalness: 0 }));
      if (shape.passive) {
        const ww = L * 0.74, wh = Hh * 0.6;
        const rec = new THREE.Mesh(own(new THREE.PlaneGeometry(ww, wh)), recessMat); rec.position.set(L * 0.05, 0.08, front); g.add(rec);
        const die = new THREE.Mesh(own(new THREE.PlaneGeometry(ww * 0.9, wh * 1.6)), dieMat); die.position.set(L * 0.05, 0.08, front + 0.005); g.add(die);
        const nF = Math.round(ww / (mobile ? 0.12 : 0.075));
        const fins = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.018, wh * 0.98, 0.16)), own(new THREE.MeshPhysicalMaterial({ color: alu ? 0xe8e6df : 0x8c8a85, metalness: 1, roughness: 0.22 })), nF);
        const m4 = new THREE.Matrix4();
        for (let i = 0; i < nF; i++) { m4.makeTranslation(L * 0.05 - ww / 2 + ((i + 0.5) * ww) / nF, 0.08, front + 0.06); fins.setMatrixAt(i, m4); }
        g.add(fins);
        const st = new THREE.Mesh(own(new THREE.BoxGeometry(L * 0.98, 0.05, 0.02)), own(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(2.2) })));
        st.position.set(0, Hh / 2 - 0.12, front + 0.01); g.add(st);
      } else {
        const n = shape.fans, R = Math.min(Hh * 0.4, (L / (2 * n)) * 0.86), span = L * 0.86;
        const bladeMat = own(new THREE.MeshPhysicalMaterial({ color: 0x1e1e1e, metalness: 0.3, roughness: 0.45, transparent: true, opacity: 0.92 }));
        const hubMat = own(new THREE.MeshPhysicalMaterial({ color: 0x1b1b1b, metalness: 0.6, roughness: 0.35, clearcoat: 1 }));
        for (let k = 0; k < n; k++) {
          const fx = shape.blower ? L * 0.28 : -span / 2 + ((k + 0.5) * span) / n + L * 0.03;
          const rec = new THREE.Mesh(own(new THREE.CircleGeometry(R * 1.02, 48)), recessMat); rec.position.set(fx, 0.02, front); g.add(rec);
          const die = new THREE.Mesh(own(new THREE.PlaneGeometry(R * 2.4, R * 2.4)), dieMat); die.position.set(fx, 0.02, front + 0.004); g.add(die);
          const fan = new THREE.Group(); fan.position.set(fx, 0.02, front + 0.03);
          fan.add(new THREE.Mesh(own(new THREE.TorusGeometry(R, 0.035, 8, 48)), shroudMat));
          const hub = new THREE.Mesh(own(new THREE.CylinderGeometry(R * 0.28, R * 0.28, 0.06, 32)), hubMat); hub.rotation.x = Math.PI / 2; fan.add(hub);
          const bg = own(new THREE.BoxGeometry(R * 0.68, R * 0.2, 0.012)); bg.translate(R * 0.55, 0, 0);
          for (let b = 0; b < 11; b++) { const bl = new THREE.Mesh(bg, bladeMat); bl.rotation.z = (b / 11) * Math.PI * 2; bl.rotation.x = 0.45; fan.add(bl); }
          g.add(fan); fans.push(fan);
        }
        if (shape.blower) {
          const ww = L * 0.42, wh = Hh * 0.55;
          const rec = new THREE.Mesh(own(new THREE.PlaneGeometry(ww, wh)), recessMat); rec.position.set(-L * 0.2, 0.02, front); g.add(rec);
          const fins = new THREE.InstancedMesh(own(new THREE.BoxGeometry(ww * 0.98, 0.02, 0.12)), own(new THREE.MeshPhysicalMaterial({ color: 0x8c8a85, metalness: 1, roughness: 0.25 })), 14);
          const m4 = new THREE.Matrix4();
          for (let i = 0; i < 14; i++) { m4.makeTranslation(-L * 0.2, 0.02 - wh / 2 + ((i + 0.5) * wh) / 14, front + 0.05); fins.setMatrixAt(i, m4); }
          g.add(fins);
          const die = new THREE.Mesh(own(new THREE.PlaneGeometry(ww, wh * 1.4)), dieMat); die.position.set(-L * 0.2, 0.02, front + 0.004); g.add(die);
        }
      }
      // name plate on the top edge
      const name = c?.name ?? "";
      const pt = canvasTex(1024, 128, (x, w, h) => { x.clearRect(0, 0, w, h); setFont(x, 800, 74, "expanded"); x.fillStyle = "#F2F1ED"; x.textBaseline = "middle"; x.fillText(name, 24, h / 2 + 4); });
      own(pt);
      const plate = new THREE.Mesh(own(new THREE.PlaneGeometry(L * 0.8, (L * 0.8) / 8)), own(new THREE.MeshBasicMaterial({ map: pt, transparent: true, toneMapped: false })));
      plate.rotation.x = -Math.PI / 2; plate.position.set(0, Hh / 2 + 0.002, 0); g.add(plate);
      // credit bar under the card
      creditBar = new THREE.Mesh(own(new THREE.BoxGeometry(L, 0.05, 0.05)), own(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(3), toneMapped: false })));
      creditBar.position.set(0, -Hh / 2 - 0.34, T / 2); creditBar.scale.x = 0.001; g.add(creditBar);
      const cbBack = new THREE.Mesh(own(new THREE.BoxGeometry(L, 0.03, 0.03)), own(new THREE.MeshBasicMaterial({ color: 0x2a2a2a })));
      cbBack.position.copy(creditBar.position); cbBack.position.z -= 0.02; g.add(cbBack);
      // clock ring (start station)
      clockMat = own(new THREE.ShaderMaterial({
        uniforms: { uP: { value: 0 }, uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vP;void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 vP;uniform float uP,uA;void main(){float a=atan(vP.x,vP.y)/6.2831853+.5;a=fract(a+.5);
      float on=step(a,uP);vec3 c=mix(vec3(.2,.2,.2)*.6,vec3(1.,.35,.05)*2.,on);gl_FragColor=vec4(c*uA,1.);}`,
      }));
      const clock = new THREE.Mesh(own(new THREE.RingGeometry(L * 0.66, L * 0.66 + 0.06, 128, 1)), clockMat); clock.position.z = -0.2; g.add(clock);
      card = g; cardTilt.add(g);
    }
    let builtKey: string | null = tunnel.card?.key ?? null;
    buildCard(tunnel.card);
    let swapT = 1, swapping = false;

    /* lights */
    scene.add(new THREE.HemisphereLight(0xffe6d6, 0x120804, 0.25));
    const key = new THREE.DirectionalLight(0xfff2e6, 1.6); key.position.set(-3, 5, 6); scene.add(key); scene.add(key.target);
    const glow = new THREE.PointLight(0xff5a10, 40, 30, 1.6); scene.add(glow);

    /* wallet gate: iris + signature */
    const gate = new THREE.Group(); gate.position.z = zc(1); scene.add(gate);
    const IR = 3.2, NB = 9; const blades: THREE.Mesh[] = [];
    const bladeShape = new THREE.Shape(); const ba = ((Math.PI * 2) / NB) * 1.35;
    bladeShape.moveTo(0, 0); bladeShape.absarc(0, 0, IR, -ba / 2, ba / 2, false); bladeShape.lineTo(0, 0);
    const bladeGeo = track(new THREE.ShapeGeometry(bladeShape, 24));
    const bladeMat = track(new THREE.MeshPhysicalMaterial({ color: 0x1c1b1a, metalness: 0.85, roughness: 0.5, roughnessMap: brushed, side: THREE.DoubleSide, envMapIntensity: 0.35 }));
    for (let k = 0; k < NB; k++) { const b = new THREE.Mesh(bladeGeo, bladeMat); const piv = new THREE.Group(); piv.rotation.z = (k / NB) * Math.PI * 2; b.position.z = k * 0.004; piv.add(b); gate.add(piv); blades.push(b); }
    const gRingMat = track(new THREE.MeshPhysicalMaterial({ color: 0x8a8780, metalness: 1, roughness: 0.3, envMapIntensity: 0.6 }));
    const gRing = new THREE.Mesh(track(new THREE.TorusGeometry(IR + 0.1, 0.16, 16, 128)), gRingMat); gate.add(gRing);
    const sigPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 60; i++) { const t = i / 60; sigPts.push(new THREE.Vector3(-2.3 + 4.6 * t + 0.32 * Math.sin(t * 48), 0.45 * Math.sin(t * 23) + 0.2 * Math.cos(t * 9) - 0.1 + 0.25 * Math.cos(t * 48), 0.25)); }
    const sigGeo = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sigPts), 500, 0.035, 6, false));
    const sigMat = track(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(3), toneMapped: false, transparent: true }));
    gate.add(new THREE.Mesh(sigGeo, sigMat));
    const sigTotal = sigGeo.index!.count;

    /* top-up coins */
    const solTex = canvasTex(256, 256, (x) => {
      x.fillStyle = "#1b1b1b"; x.beginPath(); x.arc(128, 128, 128, 0, 7); x.fill();
      x.strokeStyle = "#F2F1ED"; x.lineWidth = 8; x.beginPath(); x.arc(128, 128, 112, 0, 7); x.stroke();
      x.fillStyle = "#F2F1ED";
      for (let k = 0; k < 3; k++) { x.save(); x.translate(128, 84 + k * 34); x.transform(1, 0, -0.35, 1, 0, 0); x.fillRect(-58, -10, 116, 20); x.restore(); }
      setFont(x, 800, 34, "expanded"); x.textAlign = "center"; x.fillText("SOL", 128, 214);
    });
    const usdcTex = canvasTex(256, 256, (x) => {
      x.fillStyle = "#F2F1ED"; x.beginPath(); x.arc(128, 128, 128, 0, 7); x.fill();
      x.strokeStyle = "#2775CA"; x.lineWidth = 14; x.beginPath(); x.arc(128, 128, 100, 0, 7); x.stroke();
      x.fillStyle = "#2775CA"; setFont(x, 850, 46, "expanded"); x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("USDC", 128, 130);
    });
    const coinSide = track(new THREE.MeshPhysicalMaterial({ color: 0xbab8b0, metalness: 1, roughness: 0.3 }));
    const solFace = track(new THREE.MeshStandardMaterial({ map: solTex, metalness: 0.5, roughness: 0.35 }));
    const usdcFace = track(new THREE.MeshStandardMaterial({ map: usdcTex, metalness: 0.5, roughness: 0.35 }));
    const coins: THREE.Mesh[] = []; const NC = 14;
    const coinGeo = track(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 48));
    for (let k = 0; k < NC; k++) {
      const face = k % 2 === 0 ? solFace : usdcFace;
      const m = new THREE.Mesh(coinGeo, [coinSide, face, face]);
      const a = Math.random() * Math.PI * 2;
      m.userData = { s: new THREE.Vector3(Math.cos(a) * 4.6, Math.sin(a) * 4.6, zc(2) + 14 - Math.random() * 10), spin: (Math.random() - 0.5) * 14, delay: k * 0.032 };
      m.visible = false; scene.add(m); coins.push(m);
    }

    /* market signs, rebuilt when live prices change */
    interface Sign { g: THREE.Group; mat: THREE.MeshStandardMaterial; base: number; key: string; own: { dispose: () => void }[] }
    let signs: Sign[] = [];
    let builtMarket = -1;
    const wireM = track(new THREE.LineBasicMaterial({ color: 0x777777 }));
    const signSide = track(new THREE.MeshStandardMaterial({ color: 0x222222 }));
    const signBack = track(new THREE.MeshStandardMaterial({ color: 0x1a1a1a }));
    const signGeo = track(new THREE.BoxGeometry(2.6, 1.38, 0.05));
    function buildSigns() {
      signs.forEach((s) => { scene.remove(s.g); s.own.forEach((d) => d.dispose()); });
      signs = [];
      builtMarket = tunnel.marketVersion;
      tunnel.market.slice(0, 8).forEach((c, i) => {
        const own: { dispose: () => void }[] = [];
        const tex = canvasTex(640, 340, (x, w, h) => {
          x.fillStyle = "#121212"; x.fillRect(0, 0, w, h); x.strokeStyle = "rgba(242,241,237,.25)"; x.lineWidth = 3; x.strokeRect(6, 6, w - 12, h - 12);
          x.fillStyle = "#F2F1ED"; setFont(x, 800, c.name.length > 12 ? 46 : 62, "expanded"); x.fillText(c.name, 34, 92);
          const price = "$" + c.usdPerHour.toFixed(2);
          x.fillStyle = "#FC4F00"; setFont(x, 850, 108, "expanded"); x.fillText(price, 34, 226);
          const tw = x.measureText(price).width; x.fillStyle = "#B9B7AF"; setFont(x, 600, 38); x.fillText(opts.perHour, 48 + tw, 222);
          x.fillStyle = "#DDDDDD"; setFont(x, 500, 32); x.fillText(opts.freeOf(c.available, c.total), 34, 296);
          x.fillStyle = "#333"; x.fillRect(330, 284, 270, 10); x.fillStyle = "#F2F1ED"; x.fillRect(330, 284, (270 * c.available) / Math.max(1, c.total), 10);
        });
        own.push(tex);
        const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.6, metalness: 0.1 });
        own.push(mat);
        const g = new THREE.Group();
        g.position.set(i % 2 ? 3.3 : 0.2, i % 2 ? 1.15 : 2.75, zc(4) + 14 - i * 4.6);
        g.add(new THREE.Mesh(signGeo, [signSide, signSide, signSide, signSide, mat, signBack]));
        for (const wx of [-1.1, 1.1]) {
          const yTop = Math.sqrt(Math.max(0, 49 - Math.pow(g.position.x + wx, 2))) - g.position.y;
          const wg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(wx, 0.69, 0), new THREE.Vector3(wx, yTop, 0)]);
          own.push(wg); g.add(new THREE.Line(wg, wireM));
        }
        const base = i % 2 ? -0.38 : -0.12;
        g.rotation.y = base; scene.add(g);
        signs.push({ g, mat, base, key: c.key, own });
      });
    }
    buildSigns();

    /* setups ring */
    interface Frame { g: THREE.Group; fill: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }
    const frames: Frame[] = [];
    const frGeo = track(new THREE.TorusGeometry(1, 0.04, 6, 4));
    const frMat = track(new THREE.MeshBasicMaterial({ color: COL.bone.clone(), toneMapped: false }));
    const labGeo = track(new THREE.PlaneGeometry(1.9, 0.6));
    const fillGeo = track(new THREE.PlaneGeometry(2, 0.82));
    opts.setupNames.forEach((s, i) => {
      const tex = canvasTex(512, 160, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = "#F2F1ED"; setFont(x, 750, s.length > 12 ? 46 : 56, "expanded"); x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(s, w / 2, h / 2 + 4); });
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const g = new THREE.Group(); g.position.set(Math.cos(a) * 4.2, Math.sin(a) * 4.2, zc(5) + 3);
      const fr = new THREE.Mesh(frGeo, frMat); fr.rotation.z = Math.PI / 4; fr.scale.set(1.45, 0.6, 1); g.add(fr);
      g.add(new THREE.Mesh(labGeo, track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }))));
      const fill = new THREE.Mesh(fillGeo, track(new THREE.MeshBasicMaterial({ color: COL.orange, transparent: true, opacity: 0, toneMapped: false }))); fill.position.z = -0.02; g.add(fill);
      scene.add(g); frames.push({ g, fill });
    });

    /* agent probes */
    const probes: THREE.Group[] = [];
    const probeGeo = track(new THREE.OctahedronGeometry(0.22, 0));
    const probeMat = track(new THREE.MeshPhysicalMaterial({ color: 0xe8e6df, metalness: 1, roughness: 0.2 }));
    const lampGeo = track(new THREE.SphereGeometry(0.09, 12, 8));
    const lampMat = track(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(4), toneMapped: false }));
    const trailGeo = track(new THREE.PlaneGeometry(0.04, 1.6));
    const trailMat = track(new THREE.MeshBasicMaterial({ color: COL.orange.clone().multiplyScalar(2), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    for (let k = 0; k < 6; k++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(probeGeo, probeMat); b.scale.set(1, 1, 1.8); g.add(b);
      const l = new THREE.Mesh(lampGeo, lampMat); l.position.z = 0.22; g.add(l);
      const trail = new THREE.Mesh(trailGeo, trailMat); trail.rotation.x = Math.PI / 2; trail.position.z = 1.0; g.add(trail);
      g.userData = { ph: (k / 6) * Math.PI * 2, r: 2.2 + (k % 3) * 0.5, sp: 0.45 + k * 0.06 };
      g.scale.setScalar(0); scene.add(g); probes.push(g);
    }

    /* $WARP ghost coin (not launched) */
    const ghost = new THREE.Group(); ghost.position.set(0, 0, zc(7) - 2); scene.add(ghost);
    const gtex = canvasTex(512, 512, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = "rgba(242,241,237,.9)"; setFont(x, 850, 92, "expanded"); x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("$WARP", 256, 256); });
    ghost.add(new THREE.Mesh(track(new THREE.TorusGeometry(2.2, 0.05, 8, 160)), track(new THREE.MeshBasicMaterial({ color: COL.bone.clone().multiplyScalar(1.4), toneMapped: false }))));
    const gface = new THREE.Mesh(track(new THREE.CircleGeometry(2.1, 96)), track(new THREE.MeshBasicMaterial({ map: gtex, transparent: true, opacity: 0.85, toneMapped: false })));
    ghost.add(gface); const gback = gface.clone(); gback.rotation.y = Math.PI; ghost.add(gback);
    const dashG = track(new THREE.BufferGeometry().setFromPoints(new THREE.EllipseCurve(0, 0, 2.5, 2.5).getPoints(180)));
    const dash = new THREE.Line(dashG, track(new THREE.LineDashedMaterial({ color: 0xfc4f00, dashSize: 0.18, gapSize: 0.14 }))); dash.computeLineDistances(); ghost.add(dash);
    const edge = new THREE.Mesh(track(new THREE.CylinderGeometry(2.2, 2.2, 0.18, 96, 1, true)), track(new THREE.MeshBasicMaterial({ color: 0xdddddd, wireframe: true, transparent: true, opacity: 0.12 })));
    edge.rotation.x = Math.PI / 2; ghost.add(edge);

    /* exit light */
    const exitMat = track(new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 vUv;uniform float uA;void main(){float r=length(vUv-.5)*2.;vec3 c=mix(vec3(1.,.97,.92),vec3(1.,.45,.12),smoothstep(.2,1.,r));gl_FragColor=vec4(c*2.2,smoothstep(1.,.6,r)*uA);}`,
    }));
    const exitDisk = new THREE.Mesh(track(new THREE.CircleGeometry(7.2, 96)), exitMat); exitDisk.position.z = zc(9) - 18; scene.add(exitDisk);

    /* post: bloom + chromatic aberration + grain + radial zoom */
    const comp = new EffectComposer(renderer);
    comp.addPass(new RenderPass(scene, camera));
    let bloom: UnrealBloomPass | null = null;
    if (!mobile) { bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.6, 0.5, 0.4); comp.addPass(bloom); }
    const fin = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uCA: { value: 0.004 }, uZoom: { value: 0 }, uTime: { value: 0 }, uC: { value: new THREE.Vector2(0.68, 0.58) }, uAsp: { value: 1 } },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D tDiffuse;uniform float uCA,uZoom,uTime,uAsp;uniform vec2 uC;varying vec2 vUv;
 float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
 void main(){vec2 d=vUv-uC;float r=length(d*vec2(uAsp,1.));vec2 o=d*uCA*(.4+r*2.);
  vec3 c;c.r=texture2D(tDiffuse,vUv+o).r;c.g=texture2D(tDiffuse,vUv).g;c.b=texture2D(tDiffuse,vUv-o).b;
  if(uZoom>.001){vec3 acc=c;for(int i=1;i<8;i++){float k=float(i)/8.*uZoom*.12;acc+=texture2D(tDiffuse,vUv-d*k).rgb;}c=acc/8.;}
  c*=1.-smoothstep(.55,1.25,r)*.55;
  c+=(h(vUv*1000.+fract(uTime)*91.)-.5)*.045;
  gl_FragColor=vec4(c,1.);}`,
    });
    comp.addPass(fin);
    comp.addPass(new OutputPass());

    const cardOff = [[0, 0, -11, 1], [0, 0, -25, 1], [0, 0.35, -12, 0.95], [0, 0, -10.5, 1], [0, 0.5, -70, 0.7], [0, 0, -14, 0.85], [0, 0.2, -11, 0.9], [0, 0, -90, 0.4], [0, 0, -28, 0.7], [0, 0, -90, 0.4]];
    const secSpeed = [1, 0.55, 0.8, 0.7, 0.95, 1, 1.05, 0.6, 0.3, 1.8];
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

    function targets() {
      const price = tunnel.card?.usdPerHour ?? 2.09;
      const tk = Math.log(tunnel.minutes / 5) / Math.log(96);
      const ck = Math.min(1.2, Math.sqrt(price / 3.1875));
      return { speed: 0.3 + tk * 1.05 + ck * 0.75, len: 0.07 + tk * 0.55 + ck * 0.2, tk, ck };
    }

    function draw(dt: number, t: number) {
      const T = targets();
      const i = Math.min(9, tunnel.sec), st = tunnel.secT;
      if (tunnel.marketVersion !== builtMarket) buildSigns();
      // boost from "Rent a GPU": full warp 0.8 s, then settle
      let bTarget = 0;
      if (tunnel.boostAt && !reduced) {
        const e = (performance.now() - tunnel.boostAt) / 1000;
        bTarget = e < 0.8 ? 1 : Math.max(0, 1 - (e - 0.8) / 1.1);
        if (e > 2) tunnel.boostAt = 0;
      }
      S.boost = bTarget > S.boost ? lerp(S.boost, bTarget, cl(dt * 18)) : bTarget;
      const sf = lerp(secSpeed[i], secSpeed[Math.min(9, i + 1)], ss(0.7, 1, st));
      const spT = T.speed * sf + S.boost * 5;
      const lnT = Math.min(0.97, T.len + S.boost * 0.6 + (i === 9 ? 0.25 * st : 0));
      const k = reduced ? 1 : cl(dt * 4);
      S.speed = lerp(S.speed, spT, k); S.len = lerp(S.len, lnT, k);
      S.travel += S.speed * dt * 0.55;
      S.calm = reduced ? (i === 8 ? 0.6 : 0) : lerp(S.calm, i === 8 ? 0.6 : 0, cl(dt * 2));
      const camZ = -(i + st) * STEP;
      S.camZ = reduced ? camZ : lerp(S.camZ, camZ, cl(dt * 6));
      ptr.x = lerp(ptr.x, ptr.tx, cl(dt * 3)); ptr.y = lerp(ptr.y, ptr.ty, cl(dt * 3));
      camera.position.set(ptr.x * 0.6 + Math.sin(t * 0.3) * 0.08, -ptr.y * 0.4 + Math.cos(t * 0.37) * 0.06, S.camZ);
      camera.rotation.set(ptr.y * 0.03, -ptr.x * 0.05, Math.sin(t * 0.2) * 0.01 + S.boost * Math.sin(t * 40) * 0.004);
      tunnelMesh.position.z = S.camZ - 150;
      tunnelU.uTime.value = t; tunnelU.uTravel.value = S.travel; tunnelU.uLen.value = S.len; tunnelU.uSpeed.value = S.speed; tunnelU.uCamZ.value = S.camZ; tunnelU.uCalm.value = S.calm;
      starU.uTravel.value = S.travel; starU.uLen.value = S.len; starU.uCamZ.value = S.camZ; starU.uSpeed.value = S.speed; starU.uCalm.value = S.calm;
      // setup pulse ring runs toward the camera
      if (tunnel.pulse) { S.pulse = 1; S.pulseZ = S.camZ - 40; tunnel.pulse = 0; }
      S.pulse = Math.max(0, S.pulse - dt * 0.9); S.pulseZ += dt * 45;
      tunnelU.uPulse.value = S.pulse; tunnelU.uPulseZ.value = S.pulseZ;
      // exit
      S.exit = i === 9 ? ss(0.05, 0.7, st) : i === 8 ? ss(0.8, 1, st) * 0.15 : 0;
      tunnelU.uExit.value = S.exit;
      exitMat.uniforms.uA.value = i >= 8 ? (i === 9 ? 1 : ss(0.5, 1, st)) : 0;
      // card swap with squash and spin
      const want = tunnel.card?.key ?? null;
      if (builtKey !== want && !swapping) { swapping = true; swapT = 0; }
      if (swapping) {
        swapT += dt * (reduced ? 99 : 3.2);
        if (swapT >= 0.5 && builtKey !== want) { buildCard(tunnel.card); builtKey = want; }
        if (swapT >= 1) { swapT = 1; swapping = false; }
      }
      const sw = swapping ? Math.sin(swapT * Math.PI) : 0;
      const a = cardOff[i], b = cardOff[Math.min(9, i + 1)], bl = ss(0.62, 1, st);
      const ox = lerp(a[0], b[0], bl), oy = lerp(a[1], b[1], bl), oz = lerp(a[2], b[2], bl), os = lerp(a[3], b[3], bl);
      cardRoot.position.set(ox, oy + Math.sin(t * 1.1) * 0.06, S.camZ + oz + sw * -3 - S.boost * 1.2);
      const sc = os * (mobile ? 0.8 : 1);
      cardRoot.scale.set(sc * (1 + sw * 0.25), sc * (1 - sw * 0.35), sc);
      cardTilt.rotation.set(0.22 + ptr.y * 0.18 + Math.sin(t * 0.7) * 0.03, -0.42 + ptr.x * 0.35 + Math.sin(t * 0.45) * 0.08 + sw * 2.2, -0.04 + S.boost * Math.sin(t * 50) * 0.01);
      fans.forEach((f, j) => { f.rotation.z -= dt * (4 + S.speed * 9) * (j % 2 ? 1 : 1.1); });
      dieU.uTime.value = t;
      dieU.uHeat.value = lerp(dieU.uHeat.value, 0.25 + T.tk * 0.6 + T.ck * 0.4 + S.boost, reduced ? 1 : cl(dt * 3));
      // start station: die off, flicker, then on; clock runs
      let dieOn = 1;
      if (i === 3) dieOn = st < 0.32 ? 0.08 : st < 0.42 ? (Math.sin(t * 60) > 0 ? 1 : 0.1) : 1;
      dieU.uOn.value = reduced ? 1 : dieOn;
      if (clockMat) {
        clockMat.uniforms.uA.value = i === 3 ? ss(0.1, 0.3, st) * (1 - ss(0.85, 1, st)) : 0;
        clockMat.uniforms.uP.value = i === 3 ? cl((st - 0.42) / 0.4) : 0;
      }
      glow.position.set(cardRoot.position.x, cardRoot.position.y, cardRoot.position.z - 3);
      glow.intensity = 14 + S.speed * 12 + S.boost * 70;
      key.position.set(camera.position.x - 3, 5, S.camZ + 4); key.target.position.copy(cardRoot.position);
      // wallet gate
      if (i <= 2) {
        const p = i === 1 ? st : i > 1 ? 1 : 0;
        const spp = ss(0.12, 0.48, p), op = ss(0.5, 0.78, p);
        sigGeo.setDrawRange(0, Math.floor((sigTotal * spp) / 36) * 36);
        sigMat.opacity = 1 - ss(0.6, 0.85, p);
        blades.forEach((bd) => { bd.position.x = op * IR * 1.06; bd.rotation.z = op * 0.5; });
        gRingMat.emissive.setRGB(op * 0.8, op * 0.25, 0);
        gate.rotation.z = op * 0.6;
      }
      gate.visible = i <= 2;
      // coins fly in on arcs and land as the credit bar
      const cp = i === 2 ? st : i > 2 ? 1 : 0;
      cardRoot.updateMatrixWorld();
      let landed = 0;
      coins.forEach((m, kk) => {
        const u = m.userData as { s: THREE.Vector3; spin: number; delay: number };
        const p = cl((cp - 0.12 - u.delay) / 0.34);
        m.visible = p > 0 && p < 1 && i >= 1 && i <= 3;
        if (p >= 1) landed++;
        if (!m.visible) return;
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        tmp.set((kk - NC / 2) * 0.16, -0.95, 0.3); cardRoot.localToWorld(tmp);
        tmp2.copy(u.s).lerp(tmp, 0.5); tmp2.y += 2.2; tmp2.z += 2;
        const q = 1 - e;
        m.position.set(q * q * u.s.x + 2 * q * e * tmp2.x + e * e * tmp.x, q * q * u.s.y + 2 * q * e * tmp2.y + e * e * tmp.y, q * q * u.s.z + 2 * q * e * tmp2.z + e * e * tmp.z);
        m.rotation.set(Math.PI / 2 + u.spin * (1 - e) * 0.3, u.spin * (1 - e), 0);
        m.scale.setScalar(p > 0.9 ? 1 - (p - 0.9) * 10 : 1);
      });
      S.credit = lerp(S.credit, i < 2 ? 0 : i === 2 ? landed / NC : 1, reduced ? 1 : cl(dt * 6));
      if (creditBar) { creditBar.scale.x = Math.max(0.001, S.credit); creditBar.position.x = (-(1 - S.credit) * cardL) / 2; }
      // signs
      signs.forEach((s, kk) => {
        const hv = tunnel.hover === s.key || (tunnel.card?.key === s.key && i === 4);
        s.mat.emissiveIntensity = lerp(s.mat.emissiveIntensity, hv ? 0.9 : 0.28, reduced ? 1 : cl(dt * 8));
        s.g.rotation.z = Math.sin(t * 1.3 + kk) * 0.025 + (hv ? Math.sin(t * 6) * 0.02 : 0);
        s.g.rotation.y = s.base + Math.sin(t * 0.8 + kk * 2) * 0.05;
        s.g.visible = i >= 3 && i <= 5;
      });
      // setups
      frames.forEach((f, kk) => {
        const on = tunnel.setup === kk, hv = tunnel.hoverSetup === kk;
        f.fill.material.opacity = lerp(f.fill.material.opacity, on ? 0.85 : hv ? 0.35 : 0, reduced ? 1 : cl(dt * 8));
        f.g.rotation.z = Math.sin(t * 0.5 + kk) * 0.04;
        f.g.scale.setScalar(lerp(f.g.scale.x, on ? 1.15 : 1, reduced ? 1 : cl(dt * 6)));
        f.g.visible = i >= 4 && i <= 6;
      });
      // probes orbit from the agents station on
      const pv = i >= 6 ? ss(0, 0.4, i === 6 ? st : 1) : 0;
      probes.forEach((g, kk) => {
        const u = g.userData as { ph: number; r: number; sp: number };
        const ang = u.ph + t * u.sp;
        g.position.set(cardRoot.position.x + Math.cos(ang) * u.r, cardRoot.position.y + Math.sin(ang) * u.r * 0.62, cardRoot.position.z + Math.sin(ang * 1.3) * 1.4 + 1);
        g.lookAt(g.position.x, g.position.y, g.position.z - 5);
        g.scale.setScalar(pv * (1 + Math.sin(t * 4 + kk) * 0.06));
      });
      ghost.rotation.y = t * 0.5; ghost.visible = i >= 6 && i <= 8; dash.rotation.z = -t * 0.3;
      // post
      fin.uniforms.uTime.value = t;
      fin.uniforms.uCA.value = 0.0025 + S.speed * 0.0028 + S.boost * 0.012;
      fin.uniforms.uZoom.value = S.boost * 0.9 + Math.max(0, S.speed - 1.8) * 0.15;
      if (bloom) bloom.strength = 0.55 + S.boost * 0.6 + S.exit * 0.4;
    }

    function resize(w: number, h: number) {
      comp.setSize(w, h);
      const vx = mobile ? 0.5 : 0.68, vy = mobile ? 0.62 : 0.4;
      camera.setViewOffset(w, h, -(vx - 0.5) * w, -(vy - 0.5) * h, w, h);
      fin.uniforms.uC.value.set(vx, 1 - vy);
      fin.uniforms.uAsp.value = w / h;
      if (bloom) bloom.resolution.set(w / 2, h / 2);
    }

    const unsub = () => {
      signs.forEach((s) => s.own.forEach((d) => d.dispose()));
      cardDisposables.forEach((d) => d.dispose());
      comp.dispose();
      bloom?.dispose();
      fin.dispose();
    };
    return { draw, composer: comp, resize, unsub };
  }

  /* backdrop: slow drift, no card */
  function drawBackdrop(dt: number, t: number) {
    let bTarget = 0;
    if (tunnel.boostAt && !reduced) {
      const e = (performance.now() - tunnel.boostAt) / 1000;
      bTarget = e < 0.8 ? 1 : Math.max(0, 1 - (e - 0.8) / 1.1);
    }
    S.boost = bTarget > S.boost ? lerp(S.boost, bTarget, cl(dt * 18)) : bTarget;
    const k = reduced ? 1 : cl(dt * 3);
    S.speed = lerp(S.speed, 0.28 + S.boost * 3, k);
    S.len = lerp(S.len, 0.12 + S.boost * 0.5, k);
    S.travel += S.speed * dt * 0.55;
    ptr.x = lerp(ptr.x, ptr.tx, cl(dt * 2)); ptr.y = lerp(ptr.y, ptr.ty, cl(dt * 2));
    camera.position.set(ptr.x * 0.4 + Math.sin(t * 0.2) * 0.1, -ptr.y * 0.3, 0);
    camera.rotation.set(ptr.y * 0.02, -ptr.x * 0.03, Math.sin(t * 0.15) * 0.01);
    tunnelMesh.position.z = -150;
    tunnelU.uTime.value = t; tunnelU.uTravel.value = S.travel; tunnelU.uLen.value = S.len; tunnelU.uSpeed.value = S.speed; tunnelU.uCamZ.value = 0; tunnelU.uCalm.value = 0.35;
    starU.uTravel.value = S.travel; starU.uLen.value = S.len; starU.uCamZ.value = 0; starU.uSpeed.value = S.speed; starU.uCalm.value = 0.35;
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (resizeExtra) resizeExtra(w, h);
    else {
      const vx = mobile ? 0.5 : 0.68, vy = mobile ? 0.55 : 0.42;
      camera.setViewOffset(w, h, -(vx - 0.5) * w, -(vy - 0.5) * h, w, h);
    }
    camera.updateProjectionMatrix();
  }
  resize();

  function frame(dt: number) {
    timer.t += dt;
    if (homeDraw) homeDraw(dt, timer.t);
    else drawBackdrop(dt, timer.t);
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  const onResize = () => resize();
  const onPtr = (e: PointerEvent) => { ptr.tx = e.clientX / innerWidth - 0.5; ptr.ty = e.clientY / innerHeight - 0.5; };
  addEventListener("resize", onResize);
  addEventListener("pointermove", onPtr, { passive: true });

  frame(0.016);
  let raf = 0;
  let unsubStore: (() => void) | null = null;
  let hidden = false;
  const onVis = () => { hidden = document.hidden; };
  document.addEventListener("visibilitychange", onVis);
  if (!reduced) {
    let last = performance.now();
    // the backdrop runs at about 30 fps to stay light
    const minGap = home ? 0 : 1000 / 32;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (hidden) { last = now; return; }
      if (now - last < minGap) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      frame(dt);
    };
    raf = requestAnimationFrame(loop);
  } else {
    // one still frame, drawn again when the page or the rent box changes
    let queued = false;
    const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; frame(0); }); };
    unsubStore = subscribeTunnel(redraw);
    addEventListener("scroll", redraw, { passive: true });
    disposables.push({ dispose: () => removeEventListener("scroll", redraw) });
  }

  return {
    dispose() {
      cancelAnimationFrame(raf);
      removeEventListener("resize", onResize);
      removeEventListener("pointermove", onPtr);
      document.removeEventListener("visibilitychange", onVis);
      unsubStore?.();
      unsubMarket?.();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}
