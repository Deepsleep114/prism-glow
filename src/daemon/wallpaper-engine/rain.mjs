/* Prism Glow · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
// Source Wallpapers 1.0.1 · 2026-12-27. Independent rain-on-glass adapter.
// Serialized as a self-contained function. The only texture is the authorized
// HTMLVideoElement. No project scripts, remote URLs, eval or per-frame readback.
export function rainGlass(video, stats, initial) {
  const canvas = document.createElement('canvas');
  canvas.className = 'cp-wp-media we-glass-rain';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.pointerEvents = 'none';
  const width = video.videoWidth, height = video.videoHeight;
  const scale = Math.min(1, 3840 / width, 2160 / height);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const W = 1080 * width / height, H = 1080;
  // A movie can finish loading while the user has selected "Video only".
  // Keep the layout placeholder but defer shader, buffer and GPU allocation.
  const context = () => canvas.getContext('webgl2', {
    alpha: true, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance',
  });
  let gl;
  if (initial.rain && initial.amount) {
    gl = context();
    if (!gl) { stats.effect = 'unavailable'; return; }
  }
  let active = true, raf = 0, vfc = 0, prior = 0, due=0, stamp = -1, configured = false, visible = false;
  let options = initial, program, buffer, texture, bend, region, sizeUniform;
  const MAX = 12000;
  let data;
  const vs = `#version 300 es
    precision highp float;
    layout(location=0) in vec4 shape;
    layout(location=1) in vec2 detail;
    uniform vec2 region;
    out vec2 q;
    out vec2 uv;
    flat out vec4 lens;
    void main() {
      vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0,
                       (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
      q = corner;
      uv = (shape.xy + corner * shape.zw) / region;
      gl_Position = vec4(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y, 0.0, 1.0);
      lens = vec4(shape.zw, detail);
    }`;
  const fs = `#version 300 es
    precision highp float;
    in vec2 q;
    in vec2 uv;
    flat in vec4 lens;
    uniform sampler2D frame;
    uniform vec2 region;
    uniform vec2 texel;
    uniform float bend;
    out vec4 frag;
    void main(){
      // A sliding droplet bulges downwards and leaves a thinner neck.
      vec2 p = q;
      float vertical = clamp(lens.y / max(0.1,lens.x) - 1.0, 0.0, 1.8);
      p.x *= 1.04 - 0.06 * q.y + vertical * 0.24 * max(-q.y,0.0);
      p.x += lens.w * 0.072 * (1.0-q.y*q.y);
      float d = dot(p,p);
      float aa = max(fwidth(d),0.02);
      if (d >= 1.0) discard;
      float depth = sqrt(max(0.001,1.0-d));
      vec2 n = p + vec2(0.0, -0.055 * vertical);
      float radius = max(lens.x, 1.0);
      float power = smoothstep(0.0, 18.0, radius);
      // Even tiny drops can refract distant neon across a dark patch of glass.
      float travel = 15.0 + 4.1 * radius + (1.5 * radius + 18.0) * depth;
      vec2 delta = -n * travel * bend / region;
      vec2 at = clamp(uv + delta, texel, 1.0-texel);
      // Disperse the light very slightly at the outer rim.
      vec3 light = texture(frame,at).rgb;
      light.r = texture(frame,clamp(at+delta*0.012*d,texel,1.0-texel)).r;
      light.b = texture(frame,clamp(at-delta*0.012*d,texel,1.0-texel)).b;
      float rim = smoothstep(0.52,1.0,d);
      float sparkle = pow(max(dot(normalize(vec3(n,depth)),
          normalize(vec3(-0.33,-0.61,0.72))),0.0),44.0);
      float glow = max(0.0,p.y) * rim;
      light = light * (1.045 - rim * 0.30) + vec3(0.77,0.89,1.0) *
        (sparkle * (0.13 + 0.06 * power) + glow * 0.13);
      float a = lens.z * (1.0 - smoothstep(max(0.0,1.0-aa),1.0,d));
      frag = vec4(light*a,a);
    }`;
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s,source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      throw Error('Rain shader unavailable');
    }
    gl.attachShader(program,s);
    gl.deleteShader(s);
  }
  function init() {
    data ??= new Float32Array(MAX * 6);
    program = gl.createProgram();
    shader(gl.VERTEX_SHADER,vs);
    shader(gl.FRAGMENT_SHADER,fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('Rain program unavailable');
    gl.useProgram(program);
    bindUniforms();
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
    for (let i=0;i<2;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,i ? 2 : 4,gl.FLOAT,false,24,i*16);
      gl.vertexAttribDivisor(i,1);
    }
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0,0,canvas.width,canvas.height);
    configured = false;
    stamp = -1;
    stats.effect = 'webgl2';
  }
  function bindUniforms() {
    region = gl.getUniformLocation(program,'region');
    sizeUniform = gl.getUniformLocation(program,'texel');
    bend = gl.getUniformLocation(program,'bend');
    gl.uniform1i(gl.getUniformLocation(program,'frame'),0);
    gl.uniform2f(region,W,H);
    gl.uniform2f(sizeUniform,1/width,1/height);
  }
  // Surface-tension model in a 1080-unit plane. Large beads accelerate,
  // collect smaller beads and shed a tapered wake. Condensation is persistent.
  const rand = Math.random;
  const drops = [], trails = [], mist = [];
  let credit = 0, density = -1;
  function bead(warm=false) {
    const u = rand() ** 2;
    const r = (20 + 30*u) * 0.47;
    return {
      x: rand()*W, y: warm ? rand()*H : rand() < 0.45 ? -r : rand()*H*0.96,
      r, vy: (u>0.61 ? 125 : 0) + rand()*18, seed: rand()*6.28,
      age: warm ? 2 : 0, wake: 0, hold: rand()*2.9, dead: false,
    };
  }
  function seed() {
    density = options.amount;
    drops.length = mist.length = trails.length = 0;
    credit = 0;
    const volume = Math.min(2.5,density/50) * Math.min(1.6,W/1920);
    for (let i=0;i<Math.min(142,Math.floor(47*volume));i++) drops.push(bead(true));
    for (let i=0;i<Math.min(9800,Math.floor(6100*volume));i++)
      mist.push({x:rand()*W,y:rand()*H,r:0.68+rand()**2.5*2.45,t:rand()*6,life:6+rand()*8});
  }
  let count = 0;
  function emit(x,y,rx,ry,a,lean) {
    if (count>=MAX || rx<0.32 || a<=0.01) return;
    let i = (count++)*6;
    data[i++]=x; data[i++]=y; data[i++]=rx; data[i++]=ry;
    data[i++]=a; data[i]=lean;
  }
  const grid = new Map();
  function simulate(dt) {
    if (density !== options.amount) seed();
    count = 0;
    const size = options.size/100;
    credit = Math.min(8,credit + dt * 60 * 0.35 * (density/50) * Math.min(1.6, W/1920));
    while (credit>=1) { if (drops.length<152) drops.push(bead()); credit--; }
    grid.clear();
    const cell = 48;
    for (const d of drops) {
      if (d.dead) continue;
      d.age += dt;
      const moving = d.age > d.hold || d.r > 18;
      const speed = moving ? Math.min(950, Math.max(5, (d.r-8)**2 * 2.4)) : 0;
      d.vy += (speed-d.vy)*(1-Math.exp(-dt*(moving ? 2.9 : 5)));
      const dy = dt*d.vy;
      d.x += Math.sin(d.seed+d.y*0.026)*dy*0.095;
      d.y += dy;
      d.wake += dy;
      d.r -= dt*(0.55+d.vy*0.006);
      if (d.wake>Math.max(6,d.r*0.76) && d.vy>42) {
        if (trails.length<1500) trails.push({x:d.x+rand()*2-1,y:d.y-d.r*size,
          r:d.r*size*(0.09+rand()*0.23),a:1, decay:0.36+rand()*0.75});
        d.wake=0;
      }
      if (d.y>H+100 || d.r<4 || d.age>13) {d.dead=true;continue;}
      const x = Math.floor(d.x/cell), y = Math.floor(d.y/cell);
      for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) {
        const other = grid.get((y+j)*2048+x+i);
        if (!other || other.dead) continue;
        if ((other.x-d.x)**2+(other.y-d.y)**2 < (0.62*size*(d.r+other.r))**2) {
          const w=other.r**2/(d.r**2+other.r**2);
          d.x+=w*(other.x-d.x);
          d.y+=w*(other.y-d.y);
          d.r=Math.min(31,Math.sqrt(d.r*d.r+other.r*other.r*0.86));
          d.vy=Math.max(other.vy,d.vy)+28;
          d.hold=0;
          other.dead=true;
        }
      }
      grid.set(y*2048+x,d);
    }
    for (const m of mist) {
      m.t+=dt;
      const d=grid.get(Math.floor(m.y/cell)*2048+Math.floor(m.x/cell));
      if (d && d.vy>80 && Math.abs(m.x-d.x)<d.r*size*0.75 && Math.abs(m.y-d.y)<d.r*size)
        m.t=m.life;
      if (m.t>=m.life) {m.t=0; m.x=rand()*W; m.y=rand()*H;}
      const r=m.r*size*Math.min(1,m.t*2,(m.life-m.t)*0.9);
      emit(m.x,m.y,r,r*1.1,0.82,0);
    }
    for (let i=trails.length-1;i>=0;i--) {
      const t=trails[i];
      t.a-=dt*t.decay;
      if (t.a<=0) {trails.splice(i,1);continue;}
      emit(t.x,t.y,t.r*t.a,t.r*t.a*1.35,t.a,0);
    }
    for (let i=drops.length-1;i>=0;i--) {
      const d=drops[i];
      if(d.dead){drops.splice(i,1);continue;}
      const r=d.r*size*Math.min(1,d.age*4);
      const stretch=Math.min(0.94,d.vy/920);
      emit(d.x,d.y,r*(1-stretch*0.19),r*(1.06+stretch),0.97,Math.sin(d.seed+d.y*0.01));
    }
  }
  function schedule() {
    if (!active || !gl || gl.isContextLost() || !options.rain || !options.amount || document.hidden || video.paused || vfc || raf) return;
    if (video.requestVideoFrameCallback) vfc=video.requestVideoFrameCallback(render);
    else raf=requestAnimationFrame(render);
  }
  function render(time, meta) {
    vfc=raf=0;
    if (!active || gl.isContextLost() || !options.rain || !options.amount || document.hidden) return;
    const t = meta?.mediaTime ?? video.currentTime;
    // Even a 60 FPS effect may receive 120+ callbacks per second. Keep the
    // deadline tied to the effect clock, independently of video playback.
    if (video.readyState<2 || t===stamp || time<due-2) {
      schedule(); return;
    }
    const dt=Math.min(0.06,Math.max(0.001,(time-prior)/1000 || 1/60));
    const interval=1000/options.fps;
    due=(!due || time-due>=interval ? time : due)+interval;
    prior=time; stamp=t;
    try {
      if (!configured) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
        configured=true;
      } else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,video);
      simulate(dt);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(bend,options.refraction/100);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,count*6);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
      if (!visible) {
        if (gl.getError()!==gl.NO_ERROR) throw Error('Texture upload failed');
        canvas.hidden=false;
        visible=true;
      }
      stats.drops=count;
      stats.rainFrames=(stats.rainFrames||0)+1;
    } catch {
      stats.effect='unavailable';
      dispose();
      return;
    }
    schedule();
  }
  function cancel() {
    if (vfc) video.cancelVideoFrameCallback(vfc);
    if (raf) cancelAnimationFrame(raf);
    vfc=raf=0;
    prior=due=0;
  }
  function lost(event) {
    event.preventDefault();
    cancel();
    stats.effect='lost';
    canvas.hidden=true; visible=false;
  }
  function restored() {
    if (!active) return;
    try { init(); update(options); } catch { stats.effect='unavailable'; dispose(); }
  }
  function update(next) {
    if (!active) return;
    if (due && next.fps!==options.fps) due=prior+1000/next.fps;
    options=next;
    if (!options.rain || !options.amount) {
      cancel(); canvas.hidden=true; visible=false; stats.effect='off'; stats.drops=0;
    } else {
      if (!gl) {
        try {
          gl = context();
          if (!gl) throw Error('WebGL unavailable');
          init();
        } catch { stats.effect='unavailable'; dispose(); return; }
      }
      if (gl.isContextLost()) return;
      stats.effect='webgl2';
      if (!visible) stamp=-1;
      schedule();
    }
  }
  function dispose() {
    if (!active) return;
    active=false;
    cancel();
    video.removeEventListener('playing',schedule);
    video.removeEventListener('pause',cancel);
    document.removeEventListener('visibilitychange',schedule);
    canvas.removeEventListener('webglcontextlost',lost);
    canvas.removeEventListener('webglcontextrestored',restored);
    canvas.remove();
    if (texture) gl.deleteTexture(texture);
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  try {
    if (gl) init();
    canvas.hidden=true;
    video.after(canvas);
    video.addEventListener('playing',schedule);
    video.addEventListener('pause',cancel);
    document.addEventListener('visibilitychange',schedule);
    canvas.addEventListener('webglcontextlost',lost);
    canvas.addEventListener('webglcontextrestored',restored);
    update(options);
    return { update, dispose, canvas };
  } catch { stats.effect='unavailable'; dispose(); }
}
