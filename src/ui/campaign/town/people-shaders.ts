import { LIGHT, NOISE, TALK, TILE } from "./shaders";
import { BONES } from "./skeleton";

/** Skin, cloth and hair for the people, painted in the same strokes as the town. */

export const PERSON_VERTEX = /* glsl */ `
precision highp float;
in vec3 position;in vec4 normal,soft,color,joint,weight;in vec2 wrap;
uniform mat4 uVP;uniform mat4 uBones[${BONES.length}];uniform vec3 uLegs[6];uniform vec3 uDrag,uEye;uniform float uContour,uScale,uLap;
out vec3 vQ,vP;out vec2 vWrap;out float vOpen;out vec3 vC,vN;flat out int vPaint;
// A leg pushes cloth outward along way. p is a point of the innermost layer; the others move with it. Below the leg the cloth hangs straight down.
float push(vec3 p,vec3 a,vec3 b,float r1,float r2,vec2 way){
  p.y=max(p.y,min(a.y,b.y));vec3 ab=b-a;float l=dot(ab,ab),h=dot(p-a,ab)/l,t=clamp(h,0.,1.);vec3 d=p-a-ab*t,n=vec3(way.x,0.,way.y);n-=ab*(dot(n,ab)/l)*(1.-smoothstep(0.,.05*uScale,abs(h-t)*sqrt(l)));
  float r=(mix(r1,r2,t)+.021)*uScale,m=.03*uScale,w=max(length(n),.5),along=dot(d,n)/w,off=sqrt(max(0.,dot(d,d)-along*along)),rim=sqrt(max(0.,r*r-off*off));
  if(along>rim+m||off>r+m)return 0.;
  return (rim+m*exp((along-rim-m)/m)-along)/w*smoothstep(r+m,r,off)*smoothstep(-r-.34*uScale,-r-.20*uScale,along);}
// How far both legs push it.
float pushed(vec3 q,vec2 way,float k){float at=0.;
  for(int i=0;i<2;i++){vec3 s=q;s.xz+=way*at;at+=push(s,uLegs[i*3],uLegs[i*3+1],.092,.080,way)*k;s=q;s.xz+=way*at;at+=push(s,uLegs[i*3+1],uLegs[i*3+2],.080,.100,way)*k;}
  return at;}
void main(){
  mat4 m=uBones[int(joint.x)]*weight.x+uBones[int(joint.y)]*weight.y+uBones[int(joint.z)]*weight.z+uBones[int(joint.w)]*weight.w;
  vec3 p=(m*vec4(position,1.)).xyz,away=vec3(0.),bent=vec3(0.);
  if(soft.w>.4&&uLap>0.){ // sitting down: the skirts lie along the thighs, bend at the knees and are sat on
    float t=smoothstep(1.,.86,position.y),knee=smoothstep(.56,.44,position.y),left=smoothstep(-.07,.07,position.x);
    m=m*(1.-t)+((uBones[3]*(1.-knee)+uBones[4]*knee)*left+(uBones[9]*(1.-knee)+uBones[10]*knee)*(1.-left))*t;
    p=(m*vec4(position.xy,mix(position.z,max(position.z,-.10),t),1.)).xyz+normalize(mat3(m)*soft.xyz)*.016*uScale*t;}
  else if(soft.w>.4){ // a coat hangs from the hips, trails a little, and the legs push it
    float low=clamp((1.0-position.y)/.56,0.,1.),k=min(1.,low*3.);p+=uDrag*low*low;vec3 out_=mat3(m)*vec3(position.x*.3,0.,position.z+.008);vec2 way=normalize(out_.xz); // mostly fore and aft, so the cloth lies over a leading leg instead of parting round it
    vec3 q=p;q.xz-=way*(soft.w*127.-64.)*.0006*uScale;float at=pushed(q,way,k);away=vec3(way.x,0.,way.y);
    // Where the push grows along the cloth, the cloth turns: how fast is found by asking a little to the side and a little lower.
    if(uContour<=0.&&at>0.){float e=.02*uScale;vec3 side=vec3(way.y,0.,-way.x);bent=((pushed(q+side*e,way,k)-at)*side+vec3(0.,at-pushed(q-vec3(0.,e,0.),way,k),0.))/e;}
    p+=away*at;}
  if(uContour>0.){float a=color.a*255.;p+=normalize(mat3(m)*soft.xyz)*uContour*length(p-uEye)*(a<.5?.6:abs(a-8.)<.5?.3:1.);} // finer round the face and the glasses
  vQ=position;vP=p;vec3 n=normalize(mat3(m)*normal.xyz);vN=normalize(n-bent*dot(n,away));vOpen=normal.w;vC=color.rgb*color.rgb;vWrap=wrap;vPaint=int(color.a*255.+.5);gl_Position=uVP*vec4(p,1.);}
`;

/** A dark, wavering line around the figure, as Van Gogh drew his sitters. On a speaker it catches the light from above and behind. */
export const CONTOUR_FRAGMENT = /* glsl */ `
precision highp float;precision highp int;
${NOISE}${TALK}
in vec3 vQ,vP,vN;uniform vec3 uRight,uUp;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){float n=vn(vQ.xy*38.+vQ.z*20.);if(n<.16)discard;
  vec3 c=vec3(.010,.016,.052)*(.8+.9*n);
  if(uTalk.w>0.)c=mix(c,vec3(1.05,.72,.42)*(.7+.5*n),uTalk.w*(1.-smoothstep(.5,.9,length(vP-uTalk.xyz)))*smoothstep(.15,.6,dot(vN,normalize(uUp*.8+uRight*.6))));o0=vec4(c,1.);o1=vec4(.5,.5,1.,.35+.5*n);}
`;

export const FACE_PAINT = /* glsl */ `
/** Where a beard grows: along the jaw, over the lip and on the chin. */
float beard(vec3 p){float ax=abs(p.x);if(p.z<.004)return 0.;
  float line=1.566+(.112-p.z)*.50;float m=S(line+.006,line-.014,p.y)*S(1.505,1.520,p.y)*S(.012,.034,ax+S(1.545,1.530,p.y)*.03);
  float lip=S(.036,.028,ax)*S(1.5905,1.5870,p.y+ax*.22)*S(1.5735,1.5775,p.y+ax*.12);
  return max(m,max(lip*.9,.7*G(p.x/.013,(p.y-1.538)/.010)))*step(.02,p.z);}
/** Broad tones of the face: what a loaded brush would block in. */
vec3 faceTones(vec3 p){float ax=abs(p.x);vec3 c=uSkin;
  c=mix(c,uBlush,.34*G((ax-.050)/.022,(p.y-1.614)/.018)*step(0.,p.z));
  c=mix(c,uBlush,.26*G(p.x/.014,(p.y-1.600)/.010)*step(.09,p.z));
  c=mix(c,uSkin*1.10,.5*G(p.x/.030,(p.y-1.698)/.020)*step(.05,p.z));
  c=mix(c,uShadow,.62*S(1.520,1.506,p.y+max(0.,.06-p.z)*.25));
  if(p.z>.03){c=mix(c,uShadow,.50*G((ax-.030)/.026,(p.y-1.6545)/.0062));
    c=mix(c,mix(uShadow,vec3(.12,.07,.16),.5),uFace.w*.6*G((ax-.037)/.016,(p.y-1.6325)/.0046));
    c=mix(c,uShadow,.30*G((ax-.033)/.005,(p.y-1.588)/.013));}
  return mix(c,uStubble,beard(p)*uFace.x*(.8+.4*vn(vec2(p.x*900.+p.z*500.,p.y*330.))));}
/** Eyes, brows and mouth: drawn last with a fine brush, so they stay sharp. */
vec3 features(vec3 p,vec3 c,out float fine){float ax=abs(p.x),side=p.x>0.?1.:-1.;fine=0.;if(p.z<.04)return c;
  float aw=max(fwidth(p.y),fwidth(p.x))*.8+.0002;
  // The eye: an almond from .0205 to .0535, its outer corner a little higher.
  float open=1.-uBlink,glad=max(0.,uFace.z-.004)*170.,ex=(ax-.0370)/(uWho==1?.0188:.0165),e1=clamp(ex,-1.,1.);
  float mid=1.6434+.0011*ex,low=-(uWho==1?.0064:.0050)*pow(max(0.,1.-e1*e1),.8)*(1.-.5*min(glad,1.)),up=mix((uWho==1?.0084:.0047+.0004*float(uWho))+.0016*uWide-.0008*uFace.w,0.,uBlink)*pow(max(0.,1.-e1*e1),.62)*(1.+.10*uBrowLift);up=mix(up,low+.0003,uBlink);
  float ey=p.y-mid,eye=S(aw,-aw,ey-up)*S(-aw,aw,ey-low)*S(1.01,.97,abs(ex));
  if(eye>0.){vec3 w=vec3(.52,.52,.50)*mix(.50,1.,S(.0062,-.001,ey-up+.0062));w=mix(w,uBlush,.28*S(.55,1.,abs(ex)));
    vec2 i=vec2(p.x-side*.0370-uGaze.x*.0045,ey-.0006-uGaze.y*.003);float r=length(i)*(uWho==1?.86:1.);
    w=mix(w,uIris*1.5+vec3(.02,.015,.01),S(.0063+aw,.0063-aw,r));w=mix(w,uIris*.45,S(.0063+aw,.0052,r)*S(.0042,.0056,r));
    w=mix(w,vec3(.012,.008,.010),S(.0030+aw,.0030-aw,r));
    w=mix(w,vec3(1.15,1.15,1.05),S(.0015+aw,.0015-aw,length(i-vec2(-.0021,.0026))));
    w*=mix(1.,.55,S(-.0028,.0004,ey-up));
    c=mix(c,w,eye);fine=eye;}
  float wing=uWho==1?max(0.,ex-.8)*.0065:0.,lid=abs(ey-up-.0005-wing)-(uWho==1?.0014:.0011)-.0008*S(-.4,.9,ex)*S(1.4,1.,ex);float line=S(aw,-aw,lid)*S(uWho==1&&ex>0.?1.36:1.16,uWho==1&&ex>0.?1.2:1.04,abs(ex));
  line=max(line,.45*S(aw,-aw,abs(ey-low)-.0004)*S(1.03,.85,abs(ex)));
  c=mix(c,uLine,line);
  float fold=abs(p.y-mid-.0060*open-.0026-.0030*(1.-ex*ex)*open)-.0004;c=mix(c,uShadow*.75,.55*S(aw,-aw,fold)*S(1.1,.8,abs(ex)));
  // Brows: a bar that climbs to its peak, then falls to a point.
  float by=1.6634+(uWho==2?.0055:uWho==1?.0015:0.)+uBrowLift*.004+(min(ax,.050)-.033)*uFace.y-max(0.,ax-.050)*.80;
  float bw=uBrows*(uWho==1?.0044:uWho==2?.0054:.0048)*(1.-(uWho==1?.45:.12)*S(.012,.05,ax))*(1.-S(.050,.0655,ax)*.92);float hair=vn(vec2(ax*900.,p.y*260.))*.0009;
  float brow=S(aw+.0004,-aw-.0004,abs(p.y-by)-bw+hair)*S(.0120,.0132,ax)*S(.0655,.0640,ax);c=mix(c,uBrow,brow);
  // Lips: two peaks above, a fuller curve below, the corners at .030.
  float bend=pow(ax/.030,2.)*(uFace.z+.0022),gape=uMouth*.0066*(1.-pow(min(ax/.024,1.),2.)),my=p.y-(uWho==2?1.5610:1.5680)-bend,lx=ax/.030,lush=uWho==1?1.28:uWho==2?.72:1.;
  float top=lush*(.0078*(1.-lx*lx*.95)-.0018*S(.006,0.,ax))*(1.-.25*min(glad,1.)),bot=-lush*.0086*pow(max(0.,1.-lx*lx),.7)-gape;
  float lips=S(aw,-aw,my-top)*S(-aw,aw,my-bot)*S(1.,.93,lx);
  c=mix(c,uLip*(my>-gape*.5?.70:1.10),lips*(my>-gape*.5?.85:uWho==1?.95:.45));
  c=mix(c,uShadow,.45*G(p.x/.014,(my+.0125+gape)/.0032));
  float mouth=S(aw,-aw,abs(my+gape*.5)-.0008-max(gape,0.)*.5)*S(1.04,.97,lx);c=mix(c,mix(uLine,vec3(.10,.015,.02),uMouth),mouth);
  float nostril=G((ax-.0115)/.0032,(p.y-1.5908)/.0014)*step(.112,p.z);c=mix(c,uShadow*.35,nostril*.8);
  float years=0.;
  if(uAge>0.){ // three lines across the forehead and one from nose to mouth
    for(int i=0;i<3;i++){float y0=1.690+.0125*float(i)+.0022*sin(ax*90.+float(i)*2.)-.0016*uBrowLift;years=max(years,S(aw+.0005,-aw,abs(p.y-y0)-.0009)*S(.050-.006*float(i),.030,ax));}
    years=.9*uAge*max(years,S(.0032,.0004,abs(ax-.026-(1.600-p.y)*.42))*S(1.560,1.575,p.y)*S(1.604,1.596,p.y));c=mix(c,uShadow,years);}
  fine=max(fine,max(max(years,max(line,brow)),max(mouth,lips)));return c;}
`;

/** Patterns the clothes carry on top of each plane's own colour; numbers follow PAINTS in skeleton.ts. */
export const CLOTH_PAINT = /* glsl */ `
float spark(vec2 p,float cell,float size){vec2 i=floor(p/cell),f=p/cell-i-.5,o=(h2(i+7.)-.5)*.62;float k=h1(i+3.);
  vec2 d=abs(f-o)*cell;float r=size*(.45+.85*k);return k<.28?0.:S(r,r*.55,d.x+d.y+min(d.x,d.y)*2.);}
vec3 dress(vec3 p,vec3 c){
  if(vPaint==2||vPaint==11){ // soft folds that slant down shirts, trousers and wool; in wool they are deep, from brown to ochre
    float fold=S(.22,.80,vn(vec2((p.x+p.z*.8)*15.+p.y*11.,p.y*8.-p.x*5.)));c*=vPaint==11?mix(vec3(.66,.58,.62),vec3(1.28,1.32,1.22),fold):vec3(.78+.44*fold);}
  if(vPaint==3){ // gabardine: soft folds below the belt, a seam down the back and a stitched hem, all in its own blue
    float a=atan(p.x,p.z+.008),low=S(1.0,.55,p.y),w=.0011+fwidth(p.y);c*=1.+(vn(vec2(a*13.,p.y*2.2))-.5)*(.16+.34*low);
    float seam=S(w,w*.3,abs(p.x))*step(p.z,0.)*S(.80,.83,p.y)*S(1.33,1.31,p.y),hem=S(w,w*.3,abs(p.y-.462))*step(p.y,.6);c*=1.-.42*max(seam,hem);}
  else if(vPaint==9)c=mix(c,lin(206.,164.,78.),spark(p.xy+vec2(.004,0.),.021,.0052)); // stars on the tie
  else if(vPaint==14){ // a white coat: washes of cool colour, and a night sky along its hem
    float a=atan(p.x,p.z),st=vn(vec2(a*16.,p.y*3.4));c*=.86;c=mix(c,c*vec3(.66,.76,1.04),.65*S(.55,.85,st)*S(1.25,.62,p.y));c=mix(c,c*vec3(1.05,1.04,.86),.6*S(.62,.9,vn(vec2(a*9.+4.,p.y*5.))));
    if(p.y<.56&&length(p.xz)>.12){float w=.012*sin(a*7.)+.006*sin(a*17.+1.),y=p.y-.492-w,band=S(.040,.026,abs(y));
      float cell=floor(a/.42+.5),k=h1(vec2(cell,3.));vec2 d=vec2((a-cell*.42)*.21,p.y-.486-w-.014*(k-.5));float r=length(d);
      float flow=sin((y+.026*vn(vec2(a*5.,p.y*22.)))*400.);c=mix(c,mix(lin(74.,116.,176.),lin(140.,184.,220.),S(-.3,.6,flow)),band*.85*S(.18,.42,vn(vec2(a*17.,p.y*80.))));
      float ring=S(.030,.006,r)*(.5+.5*sin(r*560.));if(k>.35){c=mix(c,lin(238.,220.,140.),S(.026,.010,r)*.55*S(-.4,.5,ring));c=mix(c,lin(236.,186.,74.),S(.0095,.0065,r));}
      c=mix(c,lin(240.,214.,120.),spark(vec2(a*.21,p.y)+3.,.034,.0072)*band);}}
  else if(vPaint==10){ // a scarf: strokes along the folds, a few gold flecks
    float f=vn(vec2(p.y*26.+p.z*34.,(p.z-p.y)*150.));c=mix(c,lin(36.,66.,120.),.55*S(.62,.86,f));c=mix(c,lin(110.,190.,180.),.40*S(.30,.12,f));
    c=mix(c,lin(214.,176.,70.),spark(vec2(atan(p.x,p.z+.02)*.11,p.y),.034,.0060)*step(.5,h1(floor(vec2(atan(p.x,p.z+.02)*.11,p.y)/.034)+9.)));}
  else if(vPaint==11){ // wool with the contour lines of a map, clearest on his back
    vec2 q=vec2(p.x+p.z*.35,p.y);float h=vn(q*vec2(6.,7.)+7.)+.40*vn(q*13.+3.)+.10*vn(q*41.),b=h*6.,back=S(.03,-.05,p.z);
    c=mix(c,lin(166.,118.,54.),.42*S(.8,1.15,h));c=mix(c,lin(122.,50.,22.),.45*S(.62,.38,h));
    float g=abs(fract(b)-.5)*2.;c=mix(c,lin(58.,22.,14.),(.25+.6*back)*S(1.-max(.14,fwidth(b)*3.),1.,g));}
  else if(vPaint==12){vec2 d=p.xz-vWrap;c*=.62+.5*S(-.5,.5,sin(atan(d.x,d.y)*mix(18.,62.,S(.08,.14,length(d)))));} // ribbing
  else if(vPaint==15){ // a printed scarf: big pale flowers with an ochre eye, dark leaves between them; six fit round the head, so the ends meet
    vec2 q=vec2(atan(p.x,p.z+.02)*6./6.2831853,(p.y+p.z*.35)/.115),i=floor(q);float bloom=0.,eye=0.,leaf=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=i+vec2(x,y),e=vec2(mod(g.x+.5,6.)-.5,g.y);float k=h1(e+5.);vec2 d=q-g-.5-(h2(e+2.)-.5)*.55;float r=length(d),a=atan(d.y,d.x)+k*6.;
      if(k>.16){float petal=.33+.09*k+.055*cos(a*5.);bloom=max(bloom,S(petal,petal-.07,r)*(.82+.18*cos(a*5.)));eye=max(eye,S(.11,.06,r));}
      else leaf=max(leaf,S(.17,.11,abs(d.x*cos(k*9.)+d.y*sin(k*9.))*2.2+abs(d.y*cos(k*9.)-d.x*sin(k*9.))*.75));}
    c=mix(c,lin(70.,78.,60.),leaf*.75);c=mix(c,lin(238.,208.,166.),bloom*.9);c=mix(c,lin(206.,146.,58.),eye);}
  else if(vPaint==16){ // cotton with fine white stripes that run down the robe; the sleeves have rings of their own
    float a=atan(p.x,p.z+.008)*.17,w=fwidth(a),line=S(.0032+w,.0016,abs(fract(a/.050+.5)-.5)*.050)*S(.016,.005,w)*step(p.y>.9?abs(p.x):0.,.215);
    c*=1.+(vn(vec2(a*70.,p.y*2.4))-.5)*.30*S(1.15,.5,p.y);c=mix(c,lin(236.,240.,244.),line*.6);}
  return c;}
`;

/** Faces and clothes are separate programs, so neither takes long to compile. */
const personFragment = (face: boolean): string => /* glsl */ `
precision highp float;precision highp int;precision highp sampler2D;
${NOISE}${LIGHT}${TILE}${TALK}
in vec3 vQ,vP;in vec2 vWrap;in float vOpen;in vec3 vC,vN;flat in int vPaint;
uniform sampler2D tRound;uniform float uStroke;uniform vec3 uRight,uUp;
uniform int uWho;uniform float uAge,uWide,uBrows,uBlink,uMouth,uBrowLift;uniform vec2 uGaze;
uniform vec3 uSkin,uBlush,uShadow,uIris,uLine,uBrow,uLip,uStubble;uniform vec4 uFace; // stubble, brow tilt, smile, tired
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
float S(float a,float b,float x){return smoothstep(a,b,x);}
float G(float a,float b){return exp(-a*a-b*b);}
vec3 lin(float r,float g,float b){return pow(vec3(r,g,b)/255.,vec3(2.2));}
${face ? FACE_PAINT : CLOTH_PAINT}
void main(){
  vec3 V=normalize(uEye-vP),N=normalize(vN);
  float dist=length(uEye-vP);
  // Strokes wrap around each limb and stay glued to it as it moves.
  vec3 A=vec3(vQ.x-vWrap.x,vQ.y,vQ.z-vWrap.y);float rad=max(length(A.xz),.022),R0=exp2(floor(log2(rad)*2.+.5)*.5),th=atan(A.z,A.x);
  vec2 q=vec2(th*R0,A.y);float ideal=uStroke*dist*${face ? ".72" : "(vPaint==4?.8:1.)"};
  Stroke s=strokeAt(tRound,q,ideal,float(vPaint)*7.+float(uWho)*3.+13.);
  float t2=s.centre.x/R0;vec3 C=mix(vQ,vec3(vWrap.x+cos(t2)*rad,s.centre.y,vWrap.y+sin(t2)*rad),${face ? ".5" : ".8"});
  vec3 alb=vC;float fine=0.,calm=${face ? ".45" : "(vPaint==3?.55:vPaint==1?.5:1.)"};
  ${face ? "alb=faceTones(C)*vC;" : `if(vPaint==4)alb*=.75+1.1*pow(vn(vec2(vQ.x*170.,vQ.y*22.+vQ.z*40.)),2.);
  else alb=dress(vQ,alb);`}
  float r=s.rnd;vec3 k=h3(r)-.5;
  // Light follows the rounded cloth; strokes only stir its colour.
  float shut=mix(.42,1.,vOpen);
  vec3 c=shade(alb,N,vP)*feet(vP+vec3(0.,.35,0.))*shut;
  // A soft studio light from the painter's side keeps people readable at night.
  vec3 key=normalize(uUp*.75-uRight*.55+V*.65);
  float told=uTalk.w>0.?uTalk.w*(1.-smoothstep(.45,1.1,length(vP-uTalk.xyz))):0.; // the speaker gets more of it
  vec3 studio=vec3(.215,.220,.262)*(1.+${face ? ".7" : ".35"}*told);c+=alb*studio*pow(.5+.5*dot(N,key),1.6)*shut;
  c+=vec3(.085,.150,.330)*pow(1.-max(dot(N,V),0.),3.)*(.35+.65*max(N.y+.3,0.))*(.4+.6*vOpen);
  c+=vec3(.62,.42,.25)*told*pow(1.-max(dot(N,V),0.),${face ? "4." : "vPaint==8?1.5:4."})*smoothstep(0.,.7,dot(N,normalize(uUp*.8+uRight*.6))); // and a warm edge from behind
  ${face ? "" : "if(vPaint==3||vPaint==16)c=mix(c,alb*lum(c)/max(lum(alb),.001),.62); // yellow lamps would turn blue cloth grey"}
  c*=1.+(r-.5)*.46*calm;${face ? "" : "if(vPaint==3)c*=1.+k*vec3(.10,.26,.34);else "}c+=k*vec3(.30,.22,.42)*lum(c)*.9*calm;
  ${face ? `vec3 lit=features(vQ,alb,fine);
  if(fine>0.){vec3 f=(shade(lit,N,vP)+lit*studio*pow(.5+.5*dot(N,key),1.6))*shut;c=mix(c,f,min(1.,fine*1.4));}`
    : `float gloss=vPaint==6?.9:vPaint==8?.8:vPaint==7?.35:vPaint==4?.12:0.;
  if(gloss>0.)c+=mix(vec3(.10,.13,.22),alb*1.6,vPaint==6?.8:.2)*gloss*pow(max(dot(N,normalize(key+V)),0.),18.);`}
  // Bright shops would bleach the cloth: strong light is taken back, so colours stay themselves.
  float bright=lum(c)/max(lum(alb),.02);c/=1.+.42*(1.-${face ? ".55" : ".1"}*told)*max(0.,bright-.62);
  c=mix(max(c,0.),HORIZON,air(vP)*.6)*dim(vP); // people fade less than walls, so they can be told apart down the street
  o0=vec4(squash(c),1.);o1=vec4(octE(N),1.,mix(s.height,.5,fine));}
`;

export const FACE_FRAGMENT = personFragment(true);
export const BODY_FRAGMENT = personFragment(false);
