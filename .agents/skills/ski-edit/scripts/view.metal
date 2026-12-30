#include <metal_stdlib>
using namespace metal;
// Per-frame parameters, 20 floats.
//  r0.xyz r1.xyz r2.xyz : rows of the rotation taking a view ray (x right, y down, z forward) to the camera frame
//  r0.w  : tan(half horizontal field of view)   (equirect: half horizontal span in radians)
//  r1.w  : projection blend, 0 rectilinear .. 1 stereographic   (equirect: half vertical span in radians)
//  r2.w  : mode, 0 perspective, 1 equirectangular
//  g.x   : mid-tone lift, g.y : contrast around mid grey, g.z : saturation, g.w : overall gain (fades)
//  h.xy  : minimap marker position in overlay pixels (h.x <= 0 hides the overlay), h.z : overlay opacity,
//  h.w   : route progress 0..1 (equirect: centre latitude)
struct Params { float4 r0; float4 r1; float4 r2; float4 g; float4 h; };
struct Globals { float4 size; float4 hud; };   // size: W,H,quality,stitched   hud: x,y,w,h in output pixels

static float3 ray(float2 px, constant Params &m, float W, float H) {
 float2 uv=(px-float2(W,H)*.5)/(W*.5);
 float3 p;
 if(m.r2.w>.5){
  float lon=uv.x*m.r0.w, lat=m.h.w-uv.y*(W/H)*m.r1.w;
  p=float3(sin(lon)*cos(lat),-sin(lat),cos(lon)*cos(lat));
 } else {
  float R=max(length(uv),1.e-6f);
  float half_fov=atan(m.r0.w);
  float ang=mix(atan(R*m.r0.w),2.f*atan(R*tan(half_fov*.5f)),m.r1.w);
  p=float3(uv*(sin(ang)/R),cos(ang));
 }
 return normalize(float3(dot(m.r0.xyz,p),dot(m.r1.xyz,p),dot(m.r2.xyz,p)));
}
// Catmull-Rom reconstruction of luma from 9 bilinear taps (sharp when magnifying, no ringing boost beyond the kernel)
static float luma(texture2d<float> t, float2 uv) {
 constexpr sampler s(coord::normalized,address::clamp_to_edge,filter::linear);
 float2 size=float2(t.get_width(),t.get_height());
 float2 pos=uv*size;
 float2 c=floor(pos-.5)+.5;
 float2 f=pos-c;
 float2 w0=f*(-.5+f*(1.-.5*f));
 float2 w1=1.+f*f*(-2.5+1.5*f);
 float2 w2=f*(.5+f*(2.-1.5*f));
 float2 w3=f*f*(-.5+.5*f);
 float2 w12=w1+w2;
 float2 o12=w2/w12;
 float2 p0=(c-1.)/size, p3=(c+2.)/size, p12=(c+o12)/size;
 float r=0;
 r+=t.sample(s,float2(p0.x,p0.y)).r*w0.x*w0.y;
 r+=t.sample(s,float2(p12.x,p0.y)).r*w12.x*w0.y;
 r+=t.sample(s,float2(p3.x,p0.y)).r*w3.x*w0.y;
 r+=t.sample(s,float2(p0.x,p12.y)).r*w0.x*w12.y;
 r+=t.sample(s,float2(p12.x,p12.y)).r*w12.x*w12.y;
 r+=t.sample(s,float2(p3.x,p12.y)).r*w3.x*w12.y;
 r+=t.sample(s,float2(p0.x,p3.y)).r*w0.x*w3.y;
 r+=t.sample(s,float2(p12.x,p3.y)).r*w12.x*w3.y;
 r+=t.sample(s,float2(p3.x,p3.y)).r*w3.x*w3.y;
 return r;
}
// dual fisheye lookup; lens centres, scale and near-seam parallax terms carried over from the project renderer
static float3 lookup(float3 v, texture2d<float> y0, texture2d<float> c0, texture2d<float> y1, texture2d<float> c1, bool fine, bool stitched) {
 constexpr sampler s(coord::normalized,address::clamp_to_edge,filter::linear);
 if(stitched) {
  constexpr sampler eq(coord::normalized,s_address::repeat,t_address::clamp_to_edge,filter::linear);
  float2 uv=float2(atan2(v.x,v.z)/(2.f*M_PI_F)+.5f,asin(clamp(v.y,-1.f,1.f))/M_PI_F+.5f);
  return float3(y0.sample(eq,uv).r,c0.sample(eq,uv).rg);
 }
 float angle=acos(clamp(v.z,-1.f,1.f));
 float2 dir=v.xy/max(length(v.xy),.000001f);
 float2 a=float2(.5004,.5009)+dir*(angle/3.49);
 float2 b=float2(.5009,.5013)+float2(-dir.x,dir.y)*((M_PI_F-angle)/3.49);
 float nearLeft=smoothstep(.5f,.85f,-dir.x)*(1.f-smoothstep(.06f,.45f,abs(v.z)));
 float2 tangent=float2(dir.y,-dir.x);
 a+=nearLeft*(.0108f*dir-.00225f*tangent)/3.49;
 b+=nearLeft*float2(-1,1)*(.0108f*dir+.00225f*tangent)/3.49;
 float3 col=float3(0);
 if(v.z>-.036) col=float3(fine?luma(y0,a):y0.sample(s,a).r,c0.sample(s,a).rg);
 if(v.z<.036) {
  float3 d=float3(fine?luma(y1,b):y1.sample(s,b).r,c1.sample(s,b).rg);
  col=v.z<=-.036?d:mix(d,col,smoothstep(-.036f,.036f,v.z));
 }
 return col;
}
kernel void view(texture2d<float> y0 [[texture(0)]],texture2d<float> c0 [[texture(1)]],texture2d<float> y1 [[texture(2)]],texture2d<float> c1 [[texture(3)]],texture2d<float,access::write> out [[texture(4)]], texture2d<float,access::read> hud [[texture(5)]], texture2d<float,access::read> route [[texture(6)]], constant Params &m [[buffer(0)]], constant Globals &gl [[buffer(1)]], uint2 id [[thread_position_in_grid]]) {
 float W=gl.size.x,H=gl.size.y;
 float2 px=float2(id)+.5;
 float3 col;
 if(gl.size.z>.5){
  // 4 rotated-grid samples per output pixel: clean edges where a wide view minifies the source
  col =lookup(ray(px+float2(-.125,-.375),m,W,H),y0,c0,y1,c1,true,gl.size.w>.5);
  col+=lookup(ray(px+float2(.375,-.125),m,W,H),y0,c0,y1,c1,true,gl.size.w>.5);
  col+=lookup(ray(px+float2(-.375,.125),m,W,H),y0,c0,y1,c1,true,gl.size.w>.5);
  col+=lookup(ray(px+float2(.125,.375),m,W,H),y0,c0,y1,c1,true,gl.size.w>.5);
  col*=.25;
 } else col=lookup(ray(px,m,W,H),y0,c0,y1,c1,false,gl.size.w>.5);
 float l=col.x;float2 c=(col.yz-128./255.)*m.g.z+float2(-.015,.013)*l*(1.-gl.size.w);
 l=l+.012*(1.-gl.size.w)+m.g.x*l*(1.-l);
 l=(l-.5)*m.g.y+.5;
 float3 rgb=l+float3(1.5748*c.y,-.1873*c.x-.4681*c.y,1.8556*c.x);
 rgb*=m.g.w;
 if(m.h.x>0 && m.r2.w<.5){
  float2 q=px-gl.hud.xy;
  if(q.x>=0 && q.y>=0 && q.x<gl.hud.z && q.y<gl.hud.w){
   float4 ov=hud.read(uint2(q));
   rgb=mix(rgb,ov.rgb,ov.a*m.h.z);
   float4 rt=route.read(uint2(q));               // r: progress along the route, g: line coverage
   float3 done=float3(1.,.42,.16), todo=float3(.78,.85,.88);
   rgb=mix(rgb,rt.r<=m.h.w?done:todo,rt.g*m.h.z*(rt.r<=m.h.w?1.:.62));
   float r=distance(q,m.h.xy);
   rgb=mix(rgb,float3(.05,.09,.12),(1.-smoothstep(8.6,9.6,r))*m.h.z*.9);
   rgb=mix(rgb,float3(1),(1.-smoothstep(7.,8.,r))*m.h.z);
   rgb=mix(rgb,float3(1.,.36,.10),(1.-smoothstep(4.4,5.4,r))*m.h.z);
  }
 }
 out.write(float4(saturate(rgb),1.),id);
}
