// The A380 flight deck seen from outside through its windows. A small room is
// traced behind the glass, so it has depth and moves correctly with the camera:
// two pilots lit by their displays, the overhead panel, the rear wall and door.
export const FLIGHT_DECK = `
uniform vec4 uDeck; // dome light, display light, daylight, clock
uniform vec3 uAlert; uniform vec4 uBlade; // wiper: angle, shown
float deckDot(vec2 p,vec2 size){vec2 f=abs(fract(p/size)-.5);return ebb(.30,.20,max(f.x,f.y));}
vec3 deckLight(vec3 h,vec3 n){
 vec3 up=vec3(0.,-1.72,-31.3)-h,left=vec3(-.75,-3.15,-33.)-h,right=vec3(.75,-3.15,-33.)-h;
 vec3 tint=mix(vec3(.42,.66,.86),vec3(.75,.72,.58),.35)*uDeck.y+uAlert;
 float a=.35+.65*max(dot(n,normalize(left)),0.),b=.35+.65*max(dot(n,normalize(right)),0.);
 return vec3(1.,.80,.56)*uDeck.x*(.3+.7*max(dot(n,normalize(up)),0.))/(.5+dot(up,up)*.55)
  +tint*(a/(.30+dot(left,left))+b/(.30+dot(right,right)))*.22+vec3(.55,.62,.7)*uDeck.z*.045;
}
void traceDeck(vec3 p,vec3 d,inout vec3 seen){
 vec3 safe=mix(d,vec3(1e-4),step(abs(d),vec3(1e-4)));
 vec3 far3=max((vec3(-2.2,-4.2,-36.)-p)/safe,(vec3(2.2,-1.62,-30.3)-p)/safe);
 float t=min(far3.x,min(far3.y,far3.z));
 vec3 h=p+d*t,n=vec3(0.,0.,-1.),c=vec3(.3);
 if(t==far3.y){
  n=vec3(0.,-sign(d.y),0.);
  c=vec3(.20,.22,.24);
  if(d.y>0.&&abs(h.x)<.48&&h.z<-31.3&&h.z>-33.2){
   // Overhead panel: rows of lit legends.
   vec2 key=floor(h.xz/vec2(.085,.07));
   float lit=fract(sin(dot(key,vec2(12.98,78.2)))*43758.5);
   vec3 hue=lit>.93?vec3(1.,.5,.12):lit>.86?vec3(.2,.9,.4):vec3(.8,.85,.8);
   c=vec3(.10);
   vec3 keys=hue*deckDot(h.xz,vec2(.085,.07))*step(.45,lit)*uDeck.y*.16;
   {seen=c*deckLight(h,n)+keys;return;}
  }
 } else if(t==far3.z){
  n=vec3(0.,0.,-1.);
  c=vec3(.34,.35,.36);
  if(abs(h.x)<.42&&h.y<-2.0)c*=.62+.5*step(.385,abs(h.x));
 } else {n=vec3(-sign(d.x),0.,0.);c=vec3(.30,.32,.34);}
 // Glareshield top, just inside the windscreen.
 float g=(-2.99-p.y)/min(d.y,-1e-4);
 vec3 q=p+d*g;
 if(d.y<0.&&g<t&&q.z<-33.05){
  t=g;h=q;n=vec3(0.,1.,0.);
  vec3 edge=(vec3(.42,.62,.75)*uDeck.y+uAlert*1.4)*smoothstep(-33.35,-33.05,h.z)*.035;
  {seen=vec3(.035)*deckLight(h,n)*2.+edge;return;}
 }
 // Seats and crew.
 float s=(-32.2-p.z)/safe.z;
 vec3 m=p+d*s;
 if(s>0.&&s<t){
  for(int i=0;i<2;i++){
   float side=i==0?-1.:1.;
   float look=sin(uDeck.w*(.21+.05*side)+side*2.)*sin(uDeck.w*.13+side);
   vec2 o=m.xy-vec2(side*.66,0.);
   vec2 head=(o-vec2(look*.035,-2.27+.006*sin(uDeck.w*.9+side)))/vec2(.098,.132);
   vec2 body=(o-vec2(0.,-2.86))/vec2(.27,.40);
   vec2 seat=(o-vec2(0.,-2.80))/vec2(.31,.58);
   if(dot(head,head)<1.){
    n=normalize(vec3(head.x*.7+look*.5,head.y*.5,-1.));
    c=head.y>.55?vec3(.05,.04,.035):vec3(.42,.28,.21);
    if(abs(head.x)>.82)c=vec3(.03);
    {seen=c*deckLight(m,n)*1.5;return;}
   }
   if(dot(body,body)<1.){
    n=normalize(vec3(body.x*.7,.25,-1.));
    c=vec3(.62,.65,.70);
    if(abs(o.x)<.028&&o.y<-2.46)c=vec3(.03,.035,.06);
    if(abs(abs(o.x)-.17)<.035&&abs(o.y+2.54)<.03)c=vec3(.10,.09,.05);
    {seen=c*deckLight(m,n)*1.3;return;}
   }
   if(dot(seat*seat,seat*seat)<1.){seen=vec3(.05,.06,.075)*deckLight(m,vec3(0.,0.,-1.));return;}
  }
 }
 {seen=c*deckLight(h,n);return;}
}
vec3 flightDeck(vec3 p,vec3 d){vec3 seen=vec3(0.);traceDeck(p,d,seen);return seen;}
// Wiper blades lie low and sweep up over the two forward panes.
float wiperBlade(vec3 p){
 vec2 q=vec2(abs(p.x)-.16,(p.y+3.04)*1.55);
 vec2 along=vec2(sin(uBlade.x),cos(uBlade.x));
 float t=clamp(dot(q,along),0.,.92);
 return ebb(.026,.012,length(q-along*t))*step(p.z,-33.);
}`;
