// The A380 flight deck seen from outside through its windows. A small room is
// traced behind the glass, so it has depth and moves correctly with the camera:
// two pilots at work, lit by their displays, the overhead panel, the rear wall and door.
export const FLIGHT_DECK = `
uniform vec4 uDeck; // dome light, display light, daylight, clock
uniform vec4 uCrew[9]; // see FlightCrew in cabin-people.js
uniform vec3 uAlert; uniform vec4 uBlade; // wiper: angle, shown
float deckDot(vec2 p,vec2 size){vec2 f=abs(fract(p/size)-.5);return ebb(.30,.20,max(f.x,f.y));}
vec3 deckLight(vec3 h,vec3 n){
 vec3 up=vec3(0.,-1.72,-31.3)-h,left=vec3(-.75,-3.15,-33.)-h,right=vec3(.75,-3.15,-33.)-h;
 vec3 tint=mix(vec3(.42,.66,.86),vec3(.75,.72,.58),.35)*uDeck.y+uAlert;
 float a=.35+.65*max(dot(n,normalize(left)),0.),b=.35+.65*max(dot(n,normalize(right)),0.);
 return vec3(1.,.80,.56)*uDeck.x*(.3+.7*max(dot(n,normalize(up)),0.))/(.5+dot(up,up)*.55)
  +tint*(a/(.30+dot(left,left))+b/(.30+dot(right,right)))*.22+vec3(.55,.62,.7)*uDeck.z*.045;
}
// Solid shapes: distance along the ray, or a large number.
float ballHit(vec3 p,vec3 d,vec3 c,vec3 r){
 vec3 o=(p-c)/r,v=d/r;float a=dot(v,v),b=dot(o,v),h=b*b-a*(dot(o,o)-1.);
 return h<0.?99.:max((-b-sqrt(h))/a,0.);
}
float limbHit(vec3 p,vec3 d,vec3 a,vec3 b,float r){
 vec3 ba=b-a,oa=p-a;float baba=dot(ba,ba),bard=dot(ba,d),baoa=dot(ba,oa),rdoa=dot(d,oa),oaoa=dot(oa,oa);
 float k=baba-bard*bard,m=baba*rdoa-baoa*bard,c=baba*oaoa-baoa*baoa-r*r*baba,h=m*m-k*c;
 if(h<0.)return 99.;
 float t=(-m-sqrt(h))/max(k,1e-6),y=baoa+t*bard;
 if(y>0.&&y<baba)return max(t,0.);
 vec3 oc=y<=0.?oa:p-b;m=dot(d,oc);c=dot(oc,oc)-r*r;h=m*m-c;
 return h<0.?99.:max(-m-sqrt(h),0.);
}
float boxHit(vec3 p,vec3 safe,vec3 lo,vec3 hi){
 vec3 a=(lo-p)/safe,b=(hi-p)/safe,u=min(a,b),v=max(a,b);float n=max(u.x,max(u.y,u.z)),f=min(v.x,min(v.y,v.z));
 return n>f||f<0.?99.:max(n,0.);
}
vec3 crewTone(float n){return n<.3?vec3(.16,.08,.05):n<.6?vec3(.44,.29,.21):vec3(.52,.36,.27);}
// Head with hair, face and headset. o is the point from its centre, turned to where they look.
vec3 crewHead(vec3 o,float n,bool phones){
 vec3 u=o/vec3(.085,.12,.10);
 vec3 c=crewTone(n);
 bool hair=u.y>.52-.35*u.z*step(0.,u.z)+.12*sin(u.x*9.+n*6.)||(u.z>.12&&u.y>-.55);
 if(hair)c=n>.75?vec3(.20,.19,.18):vec3(.035,.025,.02);
 else{
  vec2 e=vec2(abs(u.x)-.38,u.y-.08);
  c=mix(c,vec3(.02),1.-smoothstep(.10,.16,length(e*vec2(.8,1.6))));
  c*=1.-.30*(1.-smoothstep(.05,.12,abs(u.y+.52)))*(1.-smoothstep(.25,.35,abs(u.x)));
  if(n>.5&&n<.72)c=mix(c,vec3(.02),(1.-smoothstep(.03,.07,abs(length(e*vec2(1.,1.4))-.25)))*.45);
 }
 if(phones&&(abs(u.x)>.86||(abs(u.z-.05)<.13&&u.y>.2&&length(u.xy)>.9)))c=vec3(.018);
 return c;
}
void traceDeck(vec3 p,vec3 d,inout vec3 seen){
 vec3 safe=mix(d,vec3(1e-4),step(abs(d),vec3(1e-4)));
 vec3 far3=max((vec3(-2.2,-4.2,-36.)-p)/safe,(vec3(2.2,-1.62,-30.3)-p)/safe);
 float t=min(far3.x,min(far3.y,far3.z));
 vec3 h=p+d*t,n=vec3(0.,0.,-1.),c=vec3(.3),extra=vec3(0.);
 if(t==far3.y){
  n=vec3(0.,-sign(d.y),0.);
  c=vec3(.20,.22,.24);
  if(d.y>0.&&abs(h.x)<.48&&h.z<-31.3&&h.z>-33.2){
   // Overhead panel: rows of lit legends.
   vec2 key=floor(h.xz/vec2(.085,.07));
   float lit=fract(sin(dot(key,vec2(12.98,78.2)))*43758.5);
   vec3 hue=lit>.93?vec3(1.,.5,.12):lit>.86?vec3(.2,.9,.4):vec3(.8,.85,.8);
   c=vec3(.10);
   extra=hue*deckDot(h.xz,vec2(.085,.07))*step(.45,lit)*uDeck.y*.16;
  }
 } else if(t==far3.z){
  c=vec3(.34,.35,.36);
  // The door, which swings in, and the light of the galley behind it.
  if(abs(h.x)<.42&&h.y<-2.0){
   c*=.62+.5*step(.385,abs(h.x));
   if(h.x>.40-.80*uCrew[8].y&&abs(h.x)<.385){c=vec3(.25);extra=vec3(.75,.58,.38)*(.10+.5*uDeck.x+.10*uDeck.z)*(.6+.4*smoothstep(-3.6,-2.,h.y));}
  }
 } else {n=vec3(-sign(d.x),0.,0.);c=vec3(.30,.32,.34);}
 // Glareshield top, just inside the windscreen.
 float g=(-2.99-p.y)/min(d.y,-1e-4);
 vec3 q=p+d*g;
 if(d.y<0.&&g<t&&q.z<-33.05){
  t=g;h=q;n=vec3(0.,1.,0.);c=vec3(.07);
  extra=(vec3(.42,.62,.75)*uDeck.y+uAlert*1.4)*smoothstep(-33.35,-33.05,h.z)*.035;
 }
 for(int i=0;i<2;i++){
  vec4 at=uCrew[i*4],how=uCrew[i*4+1],in4=uCrew[i*4+2],out4=uCrew[i*4+3];
  float s=i==0?-1.:1.;
  // Seat: a tall back with a headrest.
  float k=min(boxHit(p,safe,vec3(s*.66-.25,-3.55,-32.02),vec3(s*.66+.25,-2.44,-31.90)),boxHit(p,safe,vec3(s*.66-.14,-2.44,-32.02),vec3(s*.66+.14,-2.16,-31.93)));
  if(k<t){t=k;h=p+d*t;n=vec3(0.,.1,-1.);c=mix(vec3(.05,.06,.085),vec3(.16,.16,.15),step(-2.42,h.y));extra=vec3(0.);}
  if(how.z<.02)continue;
  vec3 head=at.xyz,chest=vec3(mix(s*.66,head.x,.6),head.y-.52,head.z+.03);
  // Nothing of them lies outside this ball.
  if(ballHit(p,d,chest+vec3(0.,0.,-.2),vec3(.85))>t)continue;
  k=ballHit(p,d,chest,vec3(.215,.36,.15));
  if(k<t){
   t=k;h=p+d*t;vec3 o=h-chest;n=normalize(o/vec3(.046,.13,.0225));c=vec3(.66,.69,.73);extra=vec3(0.);
   if(abs(o.x)<.026+.02*ebb(.1,-.25,o.y)&&o.z<0.&&o.y<.27)c=vec3(.025,.03,.06);
   if(abs(abs(o.x)-.14)<.03&&o.y>.2)c=mix(vec3(.02),vec3(.75,.55,.18),step(.5,fract(o.x*70.)));
   if(abs(abs(o.x)-.095)<.022&&o.z<0.)c=vec3(.05);
  }
  k=limbHit(p,d,chest+vec3(0.,.3,-.01),head-vec3(0.,.08,0.),.052);
  if(k<t){t=k;h=p+d*t;n=normalize(h-vec3(head.x,h.y,head.z));c=crewTone(how.y);extra=vec3(0.);}
  k=ballHit(p,d,head,vec3(.092,.125,.105));
  if(k<t){
   t=k;h=p+d*t;vec3 o=h-head;n=normalize(o/vec3(.0085,.0156,.011));extra=vec3(0.);
   float cy=cos(at.w),sy=sin(at.w),cp=cos(how.x),sp=sin(how.x);
   o=vec3(cy*o.x+sy*o.z,o.y,-sy*o.x+cy*o.z);o=vec3(o.x,cp*o.y+sp*o.z,-sp*o.y+cp*o.z);
   c=crewHead(o,how.y,true);
  }
  for(int j=0;j<2;j++){
   vec3 hand=j==0?in4.xyz:out4.xyz,joint=chest+vec3((j==0?-s:s)*.21,.17,0.);
   vec3 elbow=(joint+hand)*.5+vec3((j==0?-s:s)*.07,-.13,.06);
   k=limbHit(p,d,joint,elbow,.055);
   if(k<t){t=k;h=p+d*t;n=normalize(h-(joint+elbow)*.5);c=vec3(.62,.65,.69);extra=vec3(0.);}
   k=limbHit(p,d,elbow,hand,.036);
   if(k<t){t=k;h=p+d*t;n=normalize(h-(elbow+hand)*.5);c=crewTone(how.y);extra=vec3(0.);}
   k=ballHit(p,d,hand,vec3(.045,.04,.06));
   if(k<t){t=k;h=p+d*t;n=normalize(h-hand);c=crewTone(how.y);extra=vec3(0.);}
  }
  if(how.w>.5){k=limbHit(p,d,in4.xyz+vec3(0.,-.01,-.05),in4.xyz+vec3(0.,.07,-.05),.035);if(k<t){t=k;h=p+d*t;n=normalize(h-in4.xyz);c=vec3(.75,.74,.70);extra=vec3(0.);}}
 }
 // Cabin crew looking in between the seats.
 if(uCrew[8].x>.03){
  vec3 at=vec3(uCrew[8].z,-2.03,mix(-30.2,-31.35,uCrew[8].x));
  float k=ballHit(p,d,at-vec3(0.,.62,0.),vec3(.19,.50,.13));
  if(k<t){t=k;h=p+d*t;n=normalize((h-at+vec3(0.,.62,0.))/vec3(.036,.25,.017));c=vec3(.10,.10,.22);if(abs(h.x-at.x)<.03+.12*(h.y-at.y+.36)&&h.y>at.y-.36)c=crewTone(.5);extra=vec3(0.);}
  k=ballHit(p,d,at,vec3(.092,.125,.105));
  if(k<t){t=k;h=p+d*t;n=normalize(h-at);c=crewHead(h-at,.5,false);extra=vec3(0.);}
 }
 // By day the sky comes in through the windscreen.
 seen=c*(deckLight(h,n)+vec3(.80,.90,1.)*uDeck.z*(.20+.60*max(0.,dot(n,vec3(0.,.55,-.83))))*ebb(-30.2,-33.,h.z))+extra;
}
vec3 flightDeck(vec3 p,vec3 d){vec3 seen=vec3(0.);traceDeck(p,d,seen);return seen;}
// Wiper blades lie low and sweep up over the two forward panes.
float wiperBlade(vec3 p){
 vec2 q=vec2(abs(p.x)-.16,(p.y+3.04)*1.55);
 vec2 along=vec2(sin(uBlade.x),cos(uBlade.x));
 float t=clamp(dot(q,along),0.,.92);
 return ebb(.026,.012,length(q-along*t))*step(p.z,-33.);
}`;
