/* LHH SCANNER - xử lý ảnh bằng GPU (WebGL2). Cùng kết quả với core.js nhưng nhanh hơn nhiều trên điện thoại.
   Quy ước: hàng 0 của mọi texture là hàng trên cùng của ảnh. */
function LHHGpu(core) {
  'use strict';
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !window.LHH_FORCE_GL });
  if (!gl) return null;
  { const x = gl.getExtension('WEBGL_debug_renderer_info'), n = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; if (!window.LHH_FORCE_GL && /swiftshader|llvmpipe|software|basic render/i.test(n)) return null; } // GPU giả lập chậm hơn CPU
  const MAX = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 8192);
  const VS = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
  const HD = '#version 300 es\nprecision highp float;precision highp sampler2D;out vec4 o;';
  const WARP = HD + `uniform sampler2D s;uniform vec3 a,b,c;uniform vec2 sz;uniform float cubic,bias;
void main(){vec2 p=gl_FragCoord.xy;vec3 q=vec3(p,1.);float z=1./dot(c,q);vec2 u=vec2(dot(a,q),dot(b,q))*z;
if(cubic<.5){o=vec4(texture(s,u/sz,bias).rgb,1.);return;}
vec2 t1=floor(u-.5)+.5,f=u-t1;
vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;
vec2 A=(t1-1.)/sz,B=(t1+w2/w12)/sz,C=(t1+2.)/sz;
#define T(x,y) textureLod(s,vec2(x,y),0.).rgb
vec3 r=(T(A.x,A.y)*w0.x+T(B.x,A.y)*w12.x+T(C.x,A.y)*w3.x)*w0.y+(T(A.x,B.y)*w0.x+T(B.x,B.y)*w12.x+T(C.x,B.y)*w3.x)*w12.y+(T(A.x,C.y)*w0.x+T(B.x,C.y)*w12.x+T(C.x,C.y)*w3.x)*w3.y;
o=vec4(clamp(r,0.,1.),1.);}`;
  const FIL = HD + `uniform sampler2D s,g;uniform vec2 sz,gs;uniform float H,sh,rad,nen,lo,hi,gam,C,br,sat;uniform int rot;uniform vec2 os;
const vec3 L=vec3(.3008,.5859,.1133);float l(vec2 p){return dot(texelFetch(s,ivec2(clamp(p,vec2(0),sz-1.)),0).rgb,L);}
void main(){vec2 p=floor(vec2(gl_FragCoord.x,H>0.?H-gl_FragCoord.y:gl_FragCoord.y));
if(rot==90)p=vec2(p.y,sz.y-1.-p.x);else if(rot==180)p=sz-1.-p;else if(rot==270)p=vec2(sz.x-1.-p.y,p.x);
vec3 v=texelFetch(s,ivec2(p),0).rgb;
if(sh>0.){vec2 r=vec2(rad,0),t=vec2(0,rad);float c=dot(v,L);
float b=(4.*c+2.*(l(p-r)+l(p+r)+l(p-t)+l(p+t))+l(p-r-t)+l(p+r-t)+l(p-r+t)+l(p+r+t))/16.,d=c-b;v+=sign(d)*max(abs(d)-.00784,0.)*sh;}
if(nen>0.){vec3 k=texture(g,(p+.5)/sz*gs).rgb;if(nen>1.5)k=vec3(dot(k,L));v/=max(k,.05);}
if(sat!=1.){float y=dot(v,vec3(.3,.587,.113));v=y+(v-y)*sat;}
v=clamp((v-lo)/(hi-lo),0.,1.);v=pow(v,vec3(gam));o=vec4(clamp((v-.5)*C+.5+br*.6,0.,1.),1.);}`;
  const COPY = HD + 'uniform sampler2D s;uniform vec4 r;uniform vec2 sz;void main(){o=vec4(texture(s,r.xy+gl_FragCoord.xy/sz*r.zw).rgb,1.);}';
  function prog(fs) {
    const p = gl.createProgram(); for (const [t, c] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(t); gl.shaderSource(s, c); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) || 'shader');
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u };
  }
  let W, F, K; try { W = prog(WARP); F = prog(FIL); K = prog(COPY); } catch (e) { return null; }
  gl.bindVertexArray(gl.createVertexArray()); gl.disable(gl.DITHER); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  const tex = (min) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  function target(old, w, h) { // khung vẽ tạm, dùng lại khi cùng cỡ
    if (old && old.w === w && old.h === h) return old; if (old) { gl.deleteTexture(old.t); gl.deleteFramebuffer(old.f); }
    const t = tex(); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h };
  }
  const draw = (f, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const bind = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); };
  let small = null, vidT = null, vw = 0, vh = 0;
  const lost = () => gl.isContextLost(), check = () => { if (lost()) throw Error('gpu'); };

  /* Nạp ảnh lên GPU một lần, dùng cho mọi bước */
  function upload(src) {
    check(); let w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, tmp = null; const s = Math.min(1, MAX / Math.max(w, h), Math.sqrt(17e6 / (w * h)));
    if (s < 1) { w = Math.floor(w * s); h = Math.floor(h * s); tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; const x = tmp.getContext('2d'); x.imageSmoothingQuality = 'medium'; x.drawImage(src, 0, 0, w, h); src = tmp; }
    gl.activeTexture(gl.TEXTURE0); const t = tex(gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); if (tmp) tmp.width = tmp.height = 0;
    const e = gl.getError(); if (e) { gl.deleteTexture(t); throw Error('gpu ' + e); }
    return { t, w, h, key: '', bg: null, free() { gl.deleteTexture(this.t); if (this.bg) gl.deleteTexture(this.bg.t); if (this.wp) { gl.deleteTexture(this.wp.t); gl.deleteFramebuffer(this.wp.f); } this.t = this.bg = this.wp = null; } };
  }
  function read(t, r, w, h) { small = target(small, w, h); gl.useProgram(K.p); bind(0, t); gl.uniform1i(K.u.s, 0); gl.uniform4f(K.u.r, ...r); gl.uniform2f(K.u.sz, w, h); draw(small.f, w, h); const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); check(); return b; }
  /* Bản thu nhỏ để nhận diện góc */
  function shrink(im, max) { const s = Math.min(1, max / Math.max(im.w, im.h)), w = Math.max(1, Math.round(im.w * s)), h = Math.max(1, Math.round(im.h * s)); return { width: w, height: h, data: read(im.t, [0, 0, 1, 1], w, h) }; }
  function warp(im, q, w, h, f) {
    const m = core.homography(q, w, h), d = Math.max(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / w;
    gl.useProgram(W.p); bind(0, im.t); gl.uniform1i(W.u.s, 0); gl.uniform3f(W.u.a, m[0], m[1], m[2]); gl.uniform3f(W.u.b, m[3], m[4], m[5]); gl.uniform3f(W.u.c, m[6], m[7], 1); gl.uniform2f(W.u.sz, im.w, im.h); gl.uniform1f(W.u.cubic, d < 1.35 ? 1 : 0); gl.uniform1f(W.u.bias, -0.45); draw(f, w, h);
  }
  /* Vẽ trang hoàn chỉnh lên canvas chung; phải sao chép hoặc toBlob ngay sau khi gọi */
  function render(im, o) {
    check(); const q = o.quad.map(p => [p[0] * im.w, p[1] * im.h]), [w, h] = core.outSize(q, im.w, im.h, o.paper, Math.min(o.max || 4000, MAX)), rot = ((o.rot || 0) % 360 + 360) % 360, key = JSON.stringify([o.quad, o.paper]);
    if (im.key !== key) { // nền sáng chỉ phụ thuộc vùng cắt, tính một lần trên bản nhỏ
      const s = Math.min(1, 560 / Math.max(w, h)), sw = Math.max(8, Math.round(w * s)), sh = Math.max(8, Math.round(h * s)); small = target(small, sw, sh); warp(im, q, sw, sh, small.f); const px = new Uint8Array(sw * sh * 4); gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const bg = core.background(px, sw, sh), n = bg.gw * bg.gh, b = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) b[i * 4 + c] = Math.min(255, bg.G[c][i] + 0.5); b[i * 4 + 3] = 255; }
      if (im.bg) gl.deleteTexture(im.bg.t); gl.activeTexture(gl.TEXTURE1); const t = tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bg.gw, bg.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, b); im.bg = { t, bg, px, sw, sh, sx: sw / (bg.cell * bg.gw), sy: sh / (bg.cell * bg.gh) }; im.key = key; im.wk = '';
    }
    const wk = w + 'x' + h; if (im.wk !== wk) { im.wp = target(im.wp, w, h); warp(im, q, w, h, im.wp.f); im.wk = wk; }
    const B = im.bg, P = core.params(o, B.px, B.sw, B.sh, B.bg), ow = rot % 180 ? h : w, oh = rot % 180 ? w : h; if (cv.width !== ow || cv.height !== oh) { cv.width = ow; cv.height = oh; }
    if (gl.drawingBufferWidth !== ow || gl.drawingBufferHeight !== oh) throw Error('gpu size');
    gl.useProgram(F.p); bind(0, im.wp.t); bind(1, B.t); const u = F.u; gl.uniform1i(u.s, 0); gl.uniform1i(u.g, 1); gl.uniform2f(u.sz, w, h); gl.uniform2f(u.gs, B.sx, B.sy); gl.uniform1f(u.H, oh); gl.uniform1f(u.sh, P.sh); gl.uniform1f(u.rad, Math.max(1, Math.round(Math.max(w, h) / 2000))); gl.uniform1f(u.nen, P.nen); gl.uniform1f(u.lo, P.lo); gl.uniform1f(u.hi, P.hi); gl.uniform1f(u.gam, P.gam); gl.uniform1f(u.C, P.C); gl.uniform1f(u.br, P.br); gl.uniform1f(u.sat, P.sat); gl.uniform1i(u.rot, rot);
    draw(null, ow, oh); check(); return cv;
  }
  /* Khung hình camera: thu nhỏ trên GPU, không kéo cả khung 4K về CPU */
  function video(v) { check(); vw = v.videoWidth; vh = v.videoHeight; gl.activeTexture(gl.TEXTURE0); if (!vidT) vidT = tex(gl.LINEAR_MIPMAP_LINEAR); else gl.bindTexture(gl.TEXTURE_2D, vidT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.generateMipmap(gl.TEXTURE_2D); return { t: vidT, w: vw, h: vh }; }
  function crop(cx, cy, s, n) { const x = Math.max(0, Math.min(vw - s, cx * vw - s / 2)), y = Math.max(0, Math.min(vh - s, cy * vh - s / 2)); return read(vidT, [x / vw, y / vh, s / vw, s / vh], n, n); }
  function endVideo() { if (vidT) { gl.deleteTexture(vidT); vidT = null; } }
  return { upload, shrink, render, video, crop, endVideo, lost, canvas: cv };
}
