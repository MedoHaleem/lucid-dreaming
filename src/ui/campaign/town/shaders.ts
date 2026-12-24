/** GLSL for the painted town. Colour is linear until the last pass. */

import { SHADOW_CELL, SHADOW_TOP } from "./contact";
import { FLOOR, SHOP_FLOOR } from "./layout";
import { Skin, WIND } from "./mesh";

export const NOISE = /* glsl */ `
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
vec3 h3(float r){return vec3(h1(vec2(r*97.,1.)),h1(vec2(r*97.,2.)),h1(vec2(r*97.,3.)));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec2 octE(vec3 n){n/=abs(n.x)+abs(n.y)+abs(n.z);
  vec2 e=n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.);return e*.5+.5;}
vec3 octD(vec2 e){e=e*2.-1.;vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));float t=max(-n.z,0.);
  n.xy+=vec2(n.x>=0.?-t:t,n.y>=0.?-t:t);return normalize(n);}
`;

/**
 * Night air between the eye and a place. Over the town it starts a few steps away, lies thick on the ground
 * and is thin above the roofs; over the river it is even and light. It never hides anything altogether, and
 * whatever shines is seen through it too.
 */
export const AIR = /* glsl */ `
uniform vec3 uEye;
const vec3 HORIZON=vec3(.050,.135,.300);
float air(vec3 P){float far=length(P-uEye),town=P.x<-40.?far*clamp((uEye.x+40.)/(uEye.x-P.x),0.,1.):far;
  // How much of the ground mist lies along the way, whose thickness halves every 3 m up; close to the exact sum, and cheaper.
  float eye=(uEye.y+1.)/4.5,rise=(P.y-uEye.y)/4.5,low=1./((1.+eye+.5*eye*eye)*(1.+rise*(.5+.1*rise)));
  return .82*(1.-exp(-max(town-9.,0.)*(.0015+.046*low)-(far-town)*.0075));}
vec3 distant(vec3 c,vec3 P){return mix(c,HORIZON,air(P));}
`;

/** During a talk the light leaves the town for whoever speaks: 0 is as always, 1 is out of the light. */
export const TALK = /* glsl */ `
uniform vec4 uTalk; // the speaker's face, and how far the light has moved there
const float DIM=.66;
float hush(vec3 P){return uTalk.w>0.?uTalk.w*smoothstep(.6,2.4,length(P-uTalk.xyz)):0.;}
float dim(vec3 P){return 1.-DIM*hush(P);}
`;

/** Lamp light is looked up from a map of the town, so any number of lamps costs the same. */
export const LIGHT = /* glsl */ `
${AIR}
uniform sampler2D tLamp,tLampDir;
uniform vec4 uField;
uniform vec4 uFeet[8];
const vec3 MOON=vec3(-.50,.74,.45);
vec3 squash(vec3 c){return c/(1.+.35*c);}
vec3 lamps(vec3 alb,vec3 N,vec3 P,float wrap){
  vec2 uv=(P.xz+N.xz*.45-uField.xy)*uField.zw;
  vec4 L=texture(tLamp,uv);vec3 D=texture(tLampDir,uv).xyz;
  vec3 to=vec3(D.x*2.-1.,0.,D.y*2.-1.)*12.;to.y=L.a*8.-P.y;
  float up=1./(1.+.055*to.y*to.y);
  float face=max(dot(N,normalize(to+vec3(0.,.001,0.))),0.);
  return alb*L.rgb*4.*up*(wrap+(1.-wrap)*face)*2.5;}
vec3 shade(vec3 alb,vec3 N,vec3 P){
  float open=texture(tLampDir,(P.xz+N.xz*.45-uField.xy)*uField.zw).z;
  float ao=mix(open,1.,smoothstep(0.,3.4,P.y));
  vec3 sky=mix(vec3(.044,.060,.150),vec3(.070,.120,.285),.5+.5*N.y)*ao;
  vec3 c=alb*(sky+vec3(.23,.31,.56)*max(dot(N,MOON),0.)*ao);
  return c+lamps(alb,N,P,.32);}
float feet(vec3 P){float k=1.;for(int i=0;i<8;i++){vec4 s=uFeet[i];vec2 d=P.xz-s.xy;float r=dot(d,d),z=s.z*s.z;
  if(r<3.*z)k*=1.-.62*exp(-r/z*2.2)*smoothstep(.5,0.,P.y-s.w);}return k;} // further out it could not be seen
`;

export const TILE = /* glsl */ `
struct Stroke{vec2 centre;float rnd,height;bool hit;};
Stroke fetchStroke(sampler2D tile,vec2 q,float cell,float seed){
  vec2 off=vec2(floor(h1(vec2(seed,3.))*64.),floor(h1(vec2(seed,9.))*64.));
  vec2 t=(q/cell+off)/64.;vec4 a=texelFetch(tile,ivec2(fract(t)*1024.),0);
  return Stroke(q+(a.rg-.50196)*4.*cell,(a.b*255.-1.)/254.,textureLod(tile,t,0.).a,a.b>0.);}
/** Keeps strokes one size on screen: picks between two cell sizes, stroke by stroke. */
Stroke strokeAt(sampler2D tile,vec2 q,float ideal,float seed){
  float lv=log2(max(ideal,1e-4)),k0=floor(lv),f=smoothstep(.35,.65,lv-k0);
  Stroke a=fetchStroke(tile,q,exp2(k0),seed);
  if(f>.01){Stroke b=fetchStroke(tile,q,exp2(k0+1.),seed+5.);if(b.hit&&(b.rnd<f||a.rnd<f))a=b;}
  return a;}
`;

export const FULLSCREEN = /* glsl */ `
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}
`;

/** Paints 64x64 cells of strokes into a tile: offset to the stroke's centre, its random number, paint height. */
export const BAKE_TILE = /* glsl */ `
precision highp float;precision highp int;
${NOISE}
uniform int uKind;layout(location=0) out vec4 o;
void main(){const float NC=64.;vec2 q=gl_FragCoord.xy/16.;vec2 cell=floor(q-2.5);
  float bz=-1.,bh=0.,bk=0.;vec2 bc=q;
  for(int j=0;j<6;j++)for(int i=0;i<6;i++){
    vec2 c=cell+vec2(i,j),k=mod(c,NC)+float(uKind)*7.3;float z=h1(k+31.7);if(z<=bz)continue;
    vec2 ctr=c+h2(k),d=q-ctr;float ang,T=6.28318/NC,jit=h1(k+5.3)-.5;
    if(uKind==1)ang=1.2*sin(ctr.x*T*2.)+1.1*sin(ctr.y*T*3.+1.)+.8*cos(ctr.x*T*5.+ctr.y*T*2.)+jit*.45;
    else if(uKind==2)ang=jit*.7+.35*sin(ctr.y*T*4.);
    else if(uKind==3)ang=jit*.16+.10*sin(ctr.x*T*3.);
    else ang=1.45+.35*sin(ctr.x*T*3.+ctr.y*T*2.)+jit*.8;
    vec2 D=vec2(cos(ang),sin(ang));float u=dot(d,D),v=dot(d,vec2(-D.y,D.x));u+=v*v*.25;
    float L=1.3+.9*h1(k+9.1),B=.36+.16*h1(k+2.9);if(uKind==3){L*=1.12;B*=.8;}
    float br=vn(vec2(u*1.1,v*9.)+k*17.);float e=u*u/(L*L)+v*v/(B*B)+(br-.5)*.4;
    if(e<1.){bz=z;bc=ctr;bk=h1(k+7.7);float edge=abs(v)/B;
      bh=(.45+.55*br)*(1.-smoothstep(.75,1.,e))+.25*smoothstep(.5,.85,edge)*(1.-smoothstep(.85,1.,e));}}
  o=vec4((bc-q)/4.+.50196,bz<0.?0.:(1.+floor(bk*254.))/255.,bh);}
`;

/**
 * The night sky as two maps over azimuth and elevation: which way paint flows,
 * and what colour it has. The sky strokes read both.
 */
export const BAKE_SKY = /* glsl */ `
precision highp float;precision highp int;
${NOISE}
uniform vec2 uSize;uniform int uWhat;layout(location=0) out vec4 o;
const float PI=3.14159265;
const int NS=14;
const vec4 SW[NS]=vec4[NS](
  vec4(1.50,.345,.185,1.),vec4(1.86,.250,.115,-1.),vec4(2.42,.400,.150,-1.),vec4(3.10,.350,.190,1.),
  vec4(3.70,.300,.125,-1.),vec4(4.42,.330,.200,1.),vec4(4.86,.225,.120,-1.),vec4(5.45,.380,.160,1.),
  vec4(6.12,.330,.180,-1.),vec4(.62,.340,.150,1.),vec4(1.05,.820,.260,-1.),vec4(2.75,.860,.280,1.),
  vec4(4.60,.840,.280,-1.),vec4(5.95,.860,.260,1.));
const vec3 MOONAT=vec3(1.02,.400,.075);
float daz(float a,float b){return mod(a-b+PI,2.*PI)-PI;}
vec3 star(int i){vec2 r=h2(vec2(float(i)*1.7+3.,8.1));float s=h1(vec2(float(i),44.));
  return vec3((float(i)+.15+.7*r.x)/34.*2.*PI,.13+pow(r.y,1.15)*.95,.026+.030*s*s+.012*s);}
vec2 flow(vec2 q){
  vec2 v=vec2(1.,.26*sin(q.x*3.+1.)+.16*sin(q.x*7.+q.y*5.));
  for(int i=0;i<NS;i++){vec2 d=vec2(daz(q.x,SW[i].x),q.y-SW[i].y);
    v+=SW[i].w*vec2(-d.y,d.x)/SW[i].z*4.4*exp(-dot(d,d)/(SW[i].z*SW[i].z));}
  for(int i=0;i<34;i++){vec3 s=star(i);vec2 d=vec2(daz(q.x,s.x),q.y-s.y);float r=s.z*2.6;
    v+=vec2(-d.y,d.x)/r*5.5*exp(-dot(d,d)/(r*r));}
  vec2 m=vec2(daz(q.x,MOONAT.x),q.y-MOONAT.y);float r=MOONAT.z*2.5;v+=vec2(-m.y,m.x)/r*6.*exp(-dot(m,m)/(r*r));
  return normalize(v);}
vec3 colour(vec2 q){
  float e=clamp(q.y/1.15,0.,1.);
  vec3 c=mix(vec3(.050,.150,.330),vec3(.016,.045,.190),smoothstep(0.,.75,e));
  c=mix(c,vec3(.105,.250,.330),exp(-q.y*q.y*55.)*.85);
  vec2 f=flow(q);float along=dot(q,vec2(-f.y,f.x));
  float band=vn(vec2(q.x*2.2,q.y*26.+f.y*3.)+7.);
  c=mix(c,vec3(.070,.200,.470),smoothstep(.45,.9,band)*.75);
  c=mix(c,vec3(.010,.022,.115),smoothstep(.62,.95,vn(vec2(q.x*3.1,q.y*21.-f.y*2.)+31.))*.7);
  float wave=q.y-(.205+.045*sin(q.x*2.+.8)+.02*sin(q.x*5.+2.));
  c=mix(c,vec3(.300,.470,.560),exp(-wave*wave*900.)*.60);
  c=mix(c,vec3(.180,.330,.520),exp(-(wave-.045)*(wave-.045)*1600.)*.45);
  for(int i=0;i<NS;i++){vec2 d=vec2(daz(q.x,SW[i].x),q.y-SW[i].y);float r=length(d)/SW[i].z;
    float ring=.5+.5*sin(r*10.5-atan(d.y,d.x)*SW[i].w*1.-.6);
    vec3 pale=mix(vec3(.330,.520,.640),vec3(.620,.690,.560),smoothstep(.55,0.,r)*.8);
    c=mix(c,mix(vec3(.022,.070,.300),pale,ring*ring),exp(-r*r*1.25)*.88);}
  for(int i=0;i<34;i++){vec3 s=star(i);vec2 d=vec2(daz(q.x,s.x),q.y-s.y);float r=length(d)/s.z;
    float ring=.5+.5*cos(r*5.2);
    c=mix(c,mix(vec3(.170,.340,.420),vec3(.780,.700,.300),ring),exp(-r*r*.34)*.92);
    c=mix(c,vec3(1.500,1.180,.480),exp(-r*r*2.6));}
  vec2 m=vec2(daz(q.x,MOONAT.x),q.y-MOONAT.y);float r=length(m)/MOONAT.z;
  float ring=.5+.5*cos(r*4.4+.5);
  c=mix(c,mix(vec3(.230,.380,.360),vec3(.900,.720,.260),ring),exp(-r*r*.20)*.94);
  float disc=smoothstep(.62,.52,r);float bite=smoothstep(.50,.60,length(m-vec2(.30,.12)*MOONAT.z)/MOONAT.z);
  c=mix(c,vec3(1.700,1.120,.300),disc*bite);
  return c;}
void main(){vec2 q=gl_FragCoord.xy/uSize*vec2(2.*PI,1.5)-vec2(0.,.12);
  if(uWhat==0)o=vec4(flow(q)*.5+.5,0.,1.);else o=vec4(colour(q),1.);}
`;

export const SKY = /* glsl */ `
uniform sampler2D tFlow,tSky;uniform float uTime;
const float TAU=6.2831853;
vec2 skyAt(vec3 r){float a=atan(r.x,r.z);return vec2(a<0.?a+TAU:a,asin(clamp(r.y,-1.,1.)));}
vec2 skyUv(vec2 q){return vec2(q.x/TAU,(q.y+.12)/1.5);}
`;

const WINDWARD = `const vec3 WIND=vec3(${WIND.join()});
`;

/** How far along the wind something is blown that a strong breeze pushes by `sway`. */
export const BREEZE = /* glsl */ `
uniform float uTime;
${WINDWARD}float blown(float sway,vec3 p){
  // Two swings that differ from one cloth to the next, in gusts that travel down the street.
  float at=p.x*2.+p.z*1.2;
  return sway*(.5+.32*sin(uTime*1.5-at)+.18*sin(uTime*2.7-at*.6))*(.7+.3*sin(uTime*.45-p.x*.12));}
`;

/** Every surface of the town: colour, then lamp and sky light. What sways is painted as it hangs in still air, so its colours stay put. */
export const TOWN_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec3 position;layout(location=1) in vec4 normal;layout(location=2) in vec3 color;layout(location=3) in vec4 info;
uniform mat4 uVP;uniform vec3 uEye;out vec3 vP,vN,vC;out float vBlown;flat out vec4 vI;
${BREEZE}
// An awning lifts out of the way of a camera that backs in under it.
vec3 lift(vec3 p){float k=1.-smoothstep(1.6,3.2,distance(p.xz,uEye.xz));return vec3(p.x,mix(p.y,max(p.y,2.85),k),p.z);}
void main(){vP=int(info.w+.5)==${Skin.awning}?lift(position):position;vN=normal.xyz;vC=color*color;vI=info;vI.z/=50.;
  vBlown=0.;if(normal.w!=0.)vBlown=blown(normal.w*.127,position); // stored in millimetres
  gl_Position=uVP*vec4(vP+WIND*vBlown,1.);}
`;

/** A home behind a lit window: what a look past the pane into a box of a room would meet. See `homeBehind` for the note. */
const ROOM = /* glsl */ `
vec3 home(vec3 P,vec3 N,vec3 note){
  note=floor(sqrt(note)*255.+.5)/255.;note*=note;
  vec3 v=P-uEye;vec2 on=abs(N.x)>.6?vec2(P.z,v.z):vec2(P.x,v.x);
  float mid=note.x*8.,y0=float(${SHOP_FLOOR}),high=float(${FLOOR});mid+=8.*floor((on.x-mid)/8.+.5);
  vec3 r=h3(note.y*3.+note.z),p=vec3(on.x-mid,mod(P.y-y0,high),0.),d=vec3(on.y,v.y,0.)/max(-dot(v,N),.02);d.z=1.;
  vec3 end=vec3(1.45,3.3,2.2+r.x),t=vec3((end.x-p.x*sign(d.x))/max(abs(d.x),1e-4),(d.y>0.?end.y-p.y:p.y)/max(abs(d.y),1e-4),end.z);
  float far=min(t.x,min(t.y,t.z));vec3 X=p+d*far;bool cool=note.z>.8,tv=note.z>.95;
  vec3 wall=mix(vec3(.86,.70,.52),.54+.34*cos(TAU*(note.y+vec3(0.,.30,.55))),.62),hue=cool?vec3(.50,.74,1.):vec3(1.,.60+.12*note.z,.22+.2*note.z);
  vec3 L=tv?vec3(r.y>.5?.9:-.9,1.,end.z-.5):vec3(cool?0.:r.y*.9-.45,cool?3.2:2.75+.2*r.z,end.z*.5),c;
  if(far==t.y)c=d.y>0.?vec3(.50,.46,.42):vec3(.30,.16,.09);
  else{
    c=wall*(far==t.x?.62:1.);if(X.y>3.08)c=wall*.34; // a moulding under the ceiling
    if(far==t.z){
      vec2 w=vec2(X.x*(r.z>.5?1.:-1.),X.y);
      if(w.x>.45&&w.x<1.25&&w.y<2.15)c=w.y>2.08||abs(w.x-.85)<.02?vec3(.10,.05,.04):vec3(.34,.18,.10); // a wardrobe
      vec2 f=abs(w-vec2(-.42,1.95))-vec2(.30,.22);float e=max(f.x,f.y);if(e<0.)c=e>-.05?vec3(.12,.07,.05):wall.zxy*.8; // a picture
    }
  }
  vec3 to=X-L;c*=hue*(.72+(tv?1.8:2.6)/(1.+1.1*dot(to,to)));
  if(cool&&!tv&&far==t.y&&d.y>0.&&abs(X.x)<.62&&abs(X.z-L.z)<.07)c=vec3(1.7,1.9,2.);
  if(!cool){float k=dot(L-p,d)/dot(d,d);if(k>0.&&k<far&&length(p+d*k-L)<.19)c=vec3(2.,1.45,.62);} // a lamp
  float hang=(p.x+d.x*.22)*(r.x>.5?1.:-1.),open=.12+.34*r.y; // curtains, a hand's breadth behind the glass
  if(hang>open||(r.z>.35&&hang<-open-.06)){float fold=.5+.5*sin(hang*38.+r.y*9.);
    c=mix(wall.yzx,vec3(.92,.84,.70),r.z)*hue*(.86+.60*fold);}
  return c;}
`;

export const TOWN_FRAGMENT = /* glsl */ `
precision highp float;precision highp int;precision highp sampler2D;
${NOISE}${LIGHT}${SKY}${ROOM}
in vec3 vP,vN,vC;in float vBlown;flat in vec4 vI;
uniform vec4 uGlint[24],uStands;uniform sampler2D tContact;uniform float uStroke;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
// What stands here takes the lamps' warmth from the ground first, so the dark turns blue and not black.
// A stroke takes one colour, so it gets the average over its length, which far away is more than a small shadow.
vec3 contact(vec3 P){float far=length(P-uEye),stroke=2.*uStroke*far/sqrt(clamp((uEye.y-P.y)/far,.12,1.));
  float d=dot(textureLod(tContact,(P.xz-uField.xy)*uField.zw,log2(stroke/${SHADOW_CELL})),uStands);
  if(d>0.)return exp2(-d*vec3(4.8,4.3,3.1));return vec3(1.);}
vec3 nile(vec3 P){
  // Night sky and lamps, pulled into broken streaks by small waves.
  vec3 v=normalize(P-uEye);float d=length(P.xz-uEye.xz);
  float wob=(vn(vec2(P.z*.9+uTime*.35,P.x*1.7-uTime*.5))-.5)*.5+(vn(vec2(P.z*.25-uTime*.1,P.x*.45+uTime*.22))-.5)*.4;
  vec3 r=normalize(vec3(v.x,abs(v.y)+.05+abs(wob)*.24,v.z+wob*.2));
  vec3 c=textureLod(tSky,skyUv(skyAt(r)),0.).rgb*.36+vec3(.006,.030,.095);
  c*=.62+.7*vn(vec2(P.z*.55,P.x*1.5-uTime*.4)+3.);
  for(int i=0;i<24;i++){vec4 g=uGlint[i];if(g.w<=0.)continue;
    // Along the line from the eye to the lamp's mirror image.
    vec2 to=g.xy-uEye.xz;float far=length(to);vec2 dir=to/far;vec2 rel=P.xz-uEye.xz;
    float a=dot(rel,dir),b=dot(rel,vec2(-dir.y,dir.x))+wob*(.25+a*.03);
    float mid=far*(uEye.y+1.7)/(uEye.y+3.4+g.z);
    float w=.14+a*.0085;float k=(a-mid)/(mid*.62);float s=exp(-b*b/(w*w)-k*k);
    float broken=smoothstep(.30,.62,vn(vec2(P.x*2.1-uTime*.7+P.z*.3,P.z*.35+float(i)*9.)));
    vec3 hue=mix(vec3(1.75,1.02,.26),vec3(.36,.46,.20),smoothstep(0.,1.,abs(a-mid)/(mid*.8)));
    c+=hue*s*broken*g.w*1.7;}
  return c;}
void main(){
  vec3 N=normalize(vN),alb=vC;int skin=int(vI.w+.5);
  vec2 f=abs(N.y)>.6?vP.xz:abs(N.x)>.6?vP.zy:vP.xy;
  if(skin==7){o0=vec4(squash(nile(vP)),0.);o1=vec4(octE(N),vI.x/255.,vI.y/255.);return;}
  if(skin==10){o0=vec4(squash(distant(home(vP,N,vC)*vI.z,vP)),0.);o1=vec4(octE(N),vI.x/255.,vI.y/255.);return;}
  float big=vn(f*.55+vI.x),mid=vn(f*2.3+vI.x*3.);
  if(skin==1){ // brick: warm and cold bricks, damp near the ground
    alb*=mix(vec3(.72,.78,1.02),vec3(1.24,1.06,.86),vn(f*vec2(2.6,7.)+vI.x));alb*=.80+.36*big;}
  else if(skin==2){alb*=mix(vec3(.80,.86,1.06),vec3(1.16,1.05,.90),big);alb*=.86+.26*mid;
    alb=mix(alb,alb*vec3(.55,.56,.72),smoothstep(.62,.9,vn(f*vec2(1.6,.45)+9.))*.7);}
  else if(skin==3){alb*=mix(vec3(.66,.80,1.16),vec3(1.30,1.06,.90),mid);alb*=.86+.50*big;} // no patch so dark that the coat is lost against it
  else if(skin==4){vec2 t=floor(f*vec2(1.6,1.6)+vec2(floor(f.y*1.6)*.5,0.));alb*=mix(vec3(.58,.72,1.08),vec3(1.38,1.12,.88),h1(t));alb*=.74+.5*big;}
  else if(skin==5)alb*=.7+.7*mid;
  else if(skin==6)alb*=mix(vec3(.74,.78,.96),vec3(1.2,1.06,.9),vn(f*vec2(7.,1.6)+vI.x));
  else if(skin==8)alb*=mix(vec3(.80,.86,1.08),vec3(1.16,1.06,.94),vn(f*vec2(1.5,3.)+vI.x));
  else alb*=.92+.18*mid;
  vec3 c;
  if(vI.z>0.)c=alb*vI.z*(skin==2?.72+.5*vn(f*1.9+vI.x):1.);
  else{if(N.y>.6){alb*=feet(vP);if(vP.y<${SHADOW_TOP})alb*=contact(vP);}c=shade(alb,N,vP);}
  c=distant(c,vP);
  o0=vec4(squash(c),vBlown);o1=vec4(octE(N),vI.x/255.,vI.y/255.);}
`;

/** Lettering paints itself, so the stroke pass cannot smear it. */
export const SIGN_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec3 position;layout(location=1) in vec3 normal;layout(location=2) in vec3 uvGlow;
uniform mat4 uVP;out vec3 vP,vN,vU;void main(){vP=position;vN=normal;vU=uvGlow;gl_Position=uVP*vec4(position,1.);}
`;
export const SIGN_FRAGMENT = /* glsl */ `
precision highp float;precision highp int;precision highp sampler2D;
${NOISE}${LIGHT}${TILE}${TALK}
in vec3 vP,vN,vU;uniform sampler2D tSigns,tWall;uniform float uStroke;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){vec3 N=normalize(vN);vec2 q=abs(N.x)>.6?vP.zy:vP.xy;
  Stroke s=strokeAt(tWall,q,uStroke*.55*length(vP-uEye),7.);
  vec3 ink=pow(texture(tSigns,vU.xy).rgb,vec3(2.2));ink*=.80+.36*s.rnd;
  vec3 c=distant(shade(ink,N,vP)+ink*vU.z,vP)*dim(vP);
  o0=vec4(squash(c),1.);o1=vec4(octE(N),1.,.25+.5*s.height);}
`;

/** How many rings of dabs a halo of this size has. */
const RINGS = `float ringsOf(float size){return size>.6?9.:size>.4?6.:3.5;}
`;
/** Once its rings are this many strokes wide in the picture, a halo shrinks as the camera comes closer, or its dabs would float about like petals. */
const HALO_DAB = "1.9";

/** Rings of loose strokes around each light, as in the café and river paintings. */
export const HALO_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec2 corner;layout(location=1) in vec4 centre;layout(location=2) in vec3 tint;layout(location=3) in float sway;
${AIR}${TALK}${RINGS}uniform mat4 uVP;uniform vec3 uRight,uUp;uniform float uStroke;out vec2 vQ;flat out vec3 vT;flat out vec2 vS;flat out float vAir,vDim;
${BREEZE}
void main(){vec3 at=centre.xyz;if(sway!=0.)at+=WIND*blown(sway,at);vec3 to=uEye-at;float gap=length(to),far=min(1.,${HALO_DAB}*uStroke*gap*ringsOf(centre.w)/centre.w),size=centre.w*far*far*smoothstep(centre.w*1.5,centre.w*1.5+1.2,gap);to/=gap;vQ=corner; // a light right beside the camera would paint over whoever is in the picture
  vT=tint;vS=vec2(centre.w,h_(centre.xyz));vAir=air(centre.xyz);vDim=dim(centre.xyz);
  vec3 p=at+to*min(.35,size*.5)+(uRight*corner.x+uUp*corner.y)*size;gl_Position=uVP*vec4(p,1.);}
`.replace("precision highp float;", "precision highp float;\nfloat h_(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}");
export const HALO_FRAGMENT = /* glsl */ `
precision highp float;precision highp int;
${NOISE}${RINGS}${AIR}in vec2 vQ;flat in vec3 vT;flat in vec2 vS;flat in float vAir,vDim;uniform float uTime;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){float r=length(vQ);if(r>=1.)discard;
  float rings=ringsOf(vS.x),n0=r*rings+(vn(vQ*2.5+vS.y*40.)-.5)*.5,ring=floor(n0);
  float n=4.+floor(ring*2.7),turn=atan(vQ.y,vQ.x)/6.2831853+vS.y+h1(vec2(ring,vS.y*9.))+(mod(ring,2.)*2.-1.)*uTime*.008;
  float a=fract(turn)*n,cell=floor(a);vec2 id=vec2(cell+ring*31.,vS.y*91.);float k=h1(id+17.),out_=ring/rings;
  if(k>1.25-out_*1.05)discard;
  float along=(fract(a)-.5)*2.*(1.+.35*h1(id+2.)),across=(fract(n0)-.5+(h1(id+3.)-.5)*.35+along*along*.12)*2.;
  float bristle=vn(vec2(a*2.2,n0*7.)+id);
  float e=along*along*(1.05+.5*out_)+across*across*(1.3+1.6*out_)+(bristle-.5)*.55;
  if(e>(ring<1.?1.7:.95))discard;
  vec3 c=mix(vec3(2.1,1.72,.86),vT*vec3(1.75,1.35,.42),smoothstep(0.,.34,r));
  c=mix(c,vec3(.42,.44,.16),smoothstep(.45,.95,r)*(.35+.6*h1(id+8.)));c*=(.70+.55*h1(id+5.))*(1.15-.55*r);
  c=mix(c,HORIZON,vAir)*vDim;c=c/(1.+.35*c);o0=vec4(c,1.);o1=vec4(.5,.5,1.,(.35+.6*bristle)*(1.-smoothstep(.62,.95,e)));}
`;

/** The painter: repaints every visible surface from the stroke tiles, and the sky live. */
export const PAINT = /* glsl */ `
precision highp float;precision highp int;precision highp sampler2D;
${NOISE}${TILE}${SKY}${TALK}
uniform sampler2D tColor,tInfo,tDepth,tWall,tGround,tRound,tLong,tRounds;
uniform vec2 uSize;uniform float uStroke,uDawn;uniform mat4 uInvVP,uVP;uniform vec3 uEye;
layout(location=0) out vec4 o;
${WINDWARD}// Dawn comes up behind the square, at the east end of the street. At uDawn 0 none of this runs.
vec3 dawnSky(vec3 c,vec2 q){float y=max(q.y,0.),east=.5+.5*cos(q.x-1.45),near=east*east*east,form=min(.5+1.7*lum(c),1.7); // form keeps the swirls and stars
  c=mix(c,c*vec3(1.12,1.20,1.26)+vec3(.016,.040,.060),uDawn*(.4+.4*east));
  c=mix(c,vec3(.46,.27,.42)*form,uDawn*.55*(1.-near)*exp(-pow((y-.12)/.13,2.)));
  c=mix(c,vec3(.12,.44,.66)*form,uDawn*uDawn*.62*near*exp(-pow((y-.45)/.13,2.)));
  c=mix(c,vec3(1.08,.70,.22)*form,uDawn*.82*near*exp(-pow((y-.09-.13*uDawn)/(.05+.045*uDawn),2.)));
  return mix(c,vec3(1.20,.38,.20)*form,min(1.,uDawn*1.3)*.90*near*exp(-pow(y/(.07+.10*uDawn),2.)));}
vec3 dawnLight(vec3 c,vec3 N){return c*(1.+uDawn*(vec3(.24,.20,.17)+vec3(.30,.13,.03)*max(N.x,0.)))+uDawn*vec3(.010,.009,.012);}
vec3 world(vec2 px,float d){vec4 v=uInvVP*vec4(px/uSize*2.-1.,d*2.-1.,1.);return v.xyz/v.w;}
vec3 vary(vec3 c,float r,float amount){
  // Broken colour: each stroke leans warm or cold and light or dark.
  float L=lum(c);c*=1.+(r-.5)*.52*amount;vec3 k=h3(r)-.5;
  c+=k*vec3(.34,.26,.46)*amount*(.02+.62*L);
  return max(c,0.);}
vec4 sky(vec3 ray){
  vec2 q=skyAt(ray);float cells=floor(TAU/(uStroke*1.15));float C=TAU/cells;
  vec2 cell=floor(q/C-1.5);float bz=-1.,bh=0.,bk=.5;vec2 bc=q;
  // Each step first asks whether the stroke can still matter here, because the next one costs more.
  for(int j=0;j<4;j++)for(int i=0;i<4;i++){
    vec2 c=cell+vec2(i,j),k=vec2(mod(c.x,cells),c.y);float z=h1(k+31.7);
    if(z>bz){vec2 ctr=(c+h2(k))*C,d=q-ctr;if(dot(d,d)<=4.4*C*C){
      vec2 f=textureLod(tFlow,skyUv(ctr),0.).rg*2.-1.;f=normalize(f+1e-4);
      float life=fract(uTime*.09+h1(k+3.3));ctr+=f*(life-.5)*C*1.3;d=q-ctr;
      float g=smoothstep(0.,.2,life)*smoothstep(1.,.8,life);d/=max(g,.05);
      if(dot(d,d)<5.*C*C){
        f=normalize(textureLod(tFlow,skyUv(ctr),0.).rg*2.-1.+1e-4);
        float t=(h1(k+5.3)-.5)*.22;vec2 D=mat2(cos(t),sin(t),-sin(t),cos(t))*f;
        float u=dot(d,D),v=dot(d,vec2(-D.y,D.x));u+=v*v*.25/C;
        float L=C*(1.15+.8*h1(k+9.1)),B=C*(.34+.16*h1(k+2.9)),e=u*u/(L*L)+v*v/(B*B)-.225;
        if(e<1.){float br=vn(vec2(u/C*1.6,v/C*13.)+k*17.);e+=br*.45;
          if(e<1.){bz=z;bc=ctr;bk=h1(k+7.7);float edge=abs(v)/B;
            bh=(.35+.65*br)*(1.-smoothstep(.75,1.,e))+.25*smoothstep(.5,.85,edge)*(1.-smoothstep(.85,1.,e));}}}}}}
  if(bz<0.)bc=q;vec3 c=textureLod(tSky,skyUv(bc),0.).rgb;if(uDawn>0.)c=dawnSky(c,bc);
  return vec4(vary(c/(1.+.35*c),bk,.62),bh);}
void main(){
  vec2 px=gl_FragCoord.xy;ivec2 ip=ivec2(px);vec4 g=texelFetch(tInfo,ip,0);
  vec4 own=texelFetch(tColor,ip,0);vec3 c0=own.rgb;
  if(g.z>.998){o=vec4(uDawn>0.?dawnLight(c0,vec3(0.)):c0,g.w);return;}
  float d=texelFetch(tDepth,ip,0).x;vec3 X=world(px,d);
  if(d>=1.){o=sky(normalize(X-uEye));o.rgb*=1.-.4*uTalk.w;return;}
  // Strokes are laid on cloth and leaves as they hang in still air, so they travel with them.
  vec3 blown=WIND*own.a;X-=blown;
  vec3 N=octD(g.xy);int map=int(g.w*255.+.5);float id=g.z*255.,away=hush(X),broad=uStroke*length(X-uEye)*(1.+away),ideal=broad,seed=id*3.17;
  float facing=abs(dot(N,normalize(X-uEye)));ideal/=sqrt(clamp(facing,.12,1.));vec2 q;vec3 e0,e1;Stroke s;
  if(map>0&&map<200){
    vec4 rd=texelFetch(tRounds,ivec2(map,0),0);vec3 A=X-rd.xyz;float rad=max(length(A.xz),.05);
    float R0=exp2(floor(log2(rad)*2.+.5)*.5),th=atan(A.z,A.x);q=vec2(th*R0,A.y);
    vec3 t=vec3(-sin(th),0.,cos(th));e0=t*rad/R0;e1=normalize(cross(N,t));e1*=sign(e1.y+1e-4);
    s=strokeAt(tRound,q,ideal,seed);
  }else{
    vec3 an=abs(N);bool floor_=an.y>an.x&&an.y>an.z;
    if(floor_){q=X.xz;e0=vec3(1,0,0);e1=vec3(0,0,1);}
    else if(an.x>an.z){q=X.zy;e0=vec3(0,0,1);e1=vec3(0,1,0);}
    else{q=X.xy;e0=vec3(1,0,0);e1=vec3(0,1,0);}
    if(map==201)ideal*=.5;
    if(map==202){if(floor_){q=X.zx;e0=vec3(0,0,1);e1=vec3(1,0,0);ideal*=.8;}else ideal*=.62;s=strokeAt(tLong,q,ideal,seed);}
    else if(floor_)s=strokeAt(tGround,q,ideal,seed);
    else if(map==203&&facing<.3){
      // Seen almost edge-on: strokes grow along the surface, stroke by stroke, until they look whole again.
      float lv=log2(.3/max(facing,.01)),f=smoothstep(.35,.65,fract(lv)),k=exp2(floor(lv)),z=q.x;ideal=broad/sqrt(.3);
      s=strokeAt(tWall,vec2(z/k,q.y),ideal,seed);
      if(f>.01){Stroke b=strokeAt(tWall,vec2(z/k*.5,q.y),ideal,seed+7.);if(b.hit&&(b.rnd<f||s.rnd<f)){s=b;k*=2.;}}
      q.x=z/k;e0*=k;
    }
    else s=strokeAt(tWall,q,ideal,seed);
  }
  vec3 Y=X+e0*(s.centre.x-q.x)+e1*(s.centre.y-q.y);vec4 cp=uVP*vec4(Y+blown,1.);
  // Never carry colour in from another object, nor what a smooth lookup would blend in at its edge.
  // Flat things take none from their own other sides either.
  vec2 uv=clamp(cp.xy/cp.w*.5+.5,vec2(.002),vec2(.998));vec3 c=c0;vec4 there=texelFetch(tInfo,ivec2(uv*uSize),0);
  if(abs(there.z-g.z)<=.002&&((map>0&&map<200)||dot(octD(there.xy),N)>=.9))c=texelFetch(tColor,ivec2(uv*uSize),0).rgb;
  c=vary(c,s.rnd,map==202&&N.y>.9?.8:1.)*(1.-DIM*away);
  if(uDawn>0.){c=dawnLight(c,N);
    if(X.y<-1.6&&N.y>.9){vec3 r=normalize(X-uEye);r.y=abs(r.y);c=mix(c,dawnSky(c,skyAt(r)),.6);}} // the river mirrors the sky
  o=vec4(c,s.height);}
`;

/** Light rakes across the paint ridges, then the picture is graded. */
export const VARNISH = /* glsl */ `
precision highp float;precision highp sampler2D;
${NOISE}
uniform sampler2D tPaint;uniform vec2 uSize;uniform float uRelief,uFade,uFall;uniform vec3 uFadeTo;
layout(location=0) out vec4 o;
void main(){vec2 at=gl_FragCoord.xy;
  if(uFall>0.){ // falling asleep winds the picture up around its middle, like the night sky
    vec2 q=at-uSize*.5;float r=length(q)/uSize.y,a=uFall*uFall*6.*exp(-r*r*3.2);q=mat2(cos(a),sin(a),-sin(a),cos(a))*q*(1.-.35*uFall);at=q+uSize*.5;}
  ivec2 m=ivec2(uSize)-1,p=m-abs(m-abs(ivec2(at))); // past the edge the picture is mirrored
  #define H(x,y) texelFetch(tPaint,clamp(p+ivec2(x,y),ivec2(0),m),0).a
  vec3 c=texelFetch(tPaint,p,0).rgb;
  vec3 n=normalize(vec3(-(H(1,0)-H(-1,0))*uRelief,-(H(0,1)-H(0,-1))*uRelief,1.));
  vec3 L=normalize(vec3(-.5,.62,.6));float df=dot(n,L)/L.z;
  c*=mix(1.,df,.55);
  c+=vec3(.80,.84,.95)*pow(max(dot(n,normalize(L+vec3(0.,0.,1.))),0.),42.)*.050*(.25+lum(c));
  c=c/(1.-.35*min(c,vec3(2.2)));           // undo the storage curve
  float l=lum(c);c=mix(vec3(l),c,1.12);
  c=mix(c,c*vec3(.74,.88,1.34)+vec3(.0015,.0035,.0140),pow(1.-clamp(l*2.2,0.,1.),2.)*.75);
  c*=1.62;c=c*(1.+c*.12)/(1.+c*.62);       // soft shoulder for lamps
  vec2 v=gl_FragCoord.xy/uSize-.5;c*=1.-.42*dot(v,v);
  c=pow(max(c,0.),vec3(1./2.2));c=mix(c,uFadeTo,uFade);
  o=vec4(c,dot(c,vec3(.299,.587,.114)));}
`;

/** Smooths stair-stepped silhouettes and scales the picture to the screen. */
export const EDGES = /* glsl */ `
precision highp float;precision highp sampler2D;
uniform sampler2D tPicture;uniform vec2 uOut,uSize;layout(location=0) out vec4 o;
// The picture may fill only a corner of its texture; what lies beyond is left over from a larger one.
vec4 at(vec2 u){return textureLod(tPicture,min(u*uSize,uSize-.5)/vec2(textureSize(tPicture,0)),0.);}
void main(){vec2 u=gl_FragCoord.xy/uOut,s=1./uSize;
  vec4 m=at(u);
  float nw=at(u+vec2(-.5,.5)*s).a,ne=at(u+vec2(.5,.5)*s).a;
  float sw=at(u+vec2(-.5,-.5)*s).a,se=at(u+vec2(.5,-.5)*s).a;
  float lo=min(m.a,min(min(nw,ne),min(sw,se))),hi=max(m.a,max(max(nw,ne),max(sw,se)));
  if(hi-lo<max(.045,hi*.14)){o=vec4(m.rgb,1.);return;}
  vec2 d=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));d.x=(sw+se)-(nw+ne);d.y=(nw+sw)-(ne+se);
  float k=max((nw+ne+sw+se)*.03125,.0078);d=clamp(d/(min(abs(d.x),abs(d.y))+k),-6.,6.)*s;
  vec3 a=.5*(at(u-d*.16667).rgb+at(u+d*.16667).rgb);
  vec3 b=a*.5+.25*(at(u-d*.5).rgb+at(u+d*.5).rgb);
  float lb=dot(b,vec3(.299,.587,.114));o=vec4(lb<lo||lb>hi?a:b,1.);}
`;
