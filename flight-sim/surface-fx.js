// Screen-space local lighting. All reconstructed points are relative to the
// eye, in metres and aligned to the world axes, so the large geographic
// origin and log-depth buffer never enter the contact or intersection tests.
// This snippet uses the terrain/depth textures and camera uniforms of compose.
export const surfaceFx = `
vec3 surfaceRay(vec2 uv) {
 return normalize(orientation*vec3(((uv+jitterUV)*2.-1.)*fov,-1.));
}
bool surfaceInside(vec2 uv) {
 return all(greaterThan(uv,texel*1.5))&&all(lessThan(uv,1.-texel*1.5));
}
vec3 surfacePosition(vec2 uv) {
 return surfaceRay(uv)*depthRange(uv);
}
vec2 surfaceProject(vec3 p) {
 vec3 v=transpose(orientation)*p;
 if(v.z>=-.05)return vec2(-1.);
 return .5*(v.xy/(-v.z)/fov+1.)-jitterUV;
}
// Prefer the neighbour belonging to the current surface when one side of a
// depth derivative crosses an object's silhouette. Keep the normal facing
// the eye; the cross product is in world coordinates.
vec3 surfaceNormal(vec3 p,vec3 d,out float confidence) {
 vec3 right=surfacePosition(uv0+vec2(texel.x,0.))-p;
 vec3 left=p-surfacePosition(uv0-vec2(texel.x,0.));
 vec3 up=surfacePosition(uv0+vec2(0.,texel.y))-p;
 vec3 down=p-surfacePosition(uv0-vec2(0.,texel.y));
 vec3 dx=dot(right,right)<dot(left,left)?right:left;
 vec3 dy=dot(up,up)<dot(down,down)?up:down;
 vec3 cross0=cross(dx,dy);
 float area=length(cross0);
 float pixel=length(p)*2.*max(fov.x*texel.x,fov.y*texel.y);
 confidence=(1.-smoothstep(15.,48.,max(length(dx),length(dy))/max(pixel,.0001)))
   *smoothstep(.02,.2,area/max(pixel*pixel,.0000001));
 vec3 n=cross0/max(area,.00000001);
 return dot(n,d)>0.?-n:n;
}
// Contact occlusion and one small diffuse bounce use the same depth taps.
// Reject samples which are behind the tangent plane or physically distant,
// preventing shadows around the silhouettes of distant buildings or terrain.
vec3 surfaceContact(vec3 rgb,vec3 p,vec3 n,float r,float confidence) {
 float pixel=r*2.*fov.y*texel.y;
 float fade=confidence*(1.-smoothstep(100.,320.,r));
 if(fade<.01)return rgb;
 vec3 bounce=vec3(0.);
 float obscured=0.;
 int count=surfaceQuality==0?4:8;
 for(int i=0;i<8;i++) {
  if(i>=count)break;
  float angle=float(i%4)*1.5707963+(i<4?.42:1.2054);
  float radius=i<4?1.5:5.5;
  float span=clamp(radius/max(pixel,.0001),2.,40.);
  vec2 q=uv0+vec2(cos(angle),sin(angle))*texel*span;
  if(!surfaceInside(q))continue;
  vec3 offset=surfacePosition(q)-p;
  float distance=length(offset);
  float height=dot(offset,n);
  float bias=max(.06,pixel*.6);
  float w=smoothstep(bias,bias+max(.12,distance*.35),height)
    *(1.-smoothstep(radius*.65,radius*1.7,distance));
  if(w<=.001)continue;
  vec4 sample0=texture2D(terrain,q);
  if(sample0.a<.995)continue;
  obscured+=w;
  vec3 incoming=min(sample0.rgb,vec3(.7));
  float neutral=min(incoming.r,min(incoming.g,incoming.b));
  bounce+=(incoming-vec3(neutral))*w;
 }
 float ao=clamp(obscured/float(count)*1.65,0.,.65);
 // Direct emissions should stay bright and the bounce is reflected by the
 // receiver's own diffuse colour rather than making dark asphalt glow.
 float diffuse=1.-smoothstep(.55,2.5,max(rgb.r,max(rgb.g,rgb.b)));
 vec3 albedo=clamp(rgb/(.17+rgb),0.,1.);
 return rgb*(1.-ao*.65*fade*diffuse)+bounce/float(count)*albedo*.36*fade*diffuse;
}
// Stable metre-scale pooling changes reflectivity without introducing frame
// noise, temporal accumulation or a new texture allocation.
float surfacePool(vec2 p) {
 vec2 cell=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 float a=fract(sin(dot(cell,vec2(127.1,311.7)))*43758.5453);
 float b=fract(sin(dot(cell+vec2(1.,0.),vec2(127.1,311.7)))*43758.5453);
 float c=fract(sin(dot(cell+vec2(0.,1.),vec2(127.1,311.7)))*43758.5453);
 float e=fract(sin(dot(cell+1.,vec2(127.1,311.7)))*43758.5453);
 return mix(mix(a,b,f.x),mix(c,e,f.x),f.y);
}
// The view-dependent contribution is evaluated only on low, nearly planar,
// neutral ground. A miss preserves the pavement material's environmental
// reflection; sky pixels and partial coverage can never be reflection hits.
vec3 surfaceReflection(vec3 rgb,vec3 p,vec3 d,vec3 n,float r,float mask) {
 if(mask<.01)return rgb;
 vec3 ray=reflect(d,n);
 if(ray.y<.015)return rgb;
 vec3 origin=p+n*.08;
 float reach=mix(95.,175.,smoothstep(12.,95.,r));
 int steps=surfaceQuality==1?20:32;
 float previous=0.,previousGap=-.08;
 for(int i=1;i<=32;i++) {
  if(i>steps)break;
  float f=float(i)/float(steps);
  float t=.22+reach*f*f;
  vec3 point=origin+ray*t;
  vec2 q=surfaceProject(point);
  if(!surfaceInside(q))break;
  float gap=length(point)-depthRange(q);
  if(gap>0.&&previousGap<=0.) {
   // Refine the first crossing. A large residual means the ray crossed the
   // projected silhouette of geometry far in front of it, not its surface.
   float lo=previous,hi=t;
   for(int j=0;j<5;j++) {
    float mid=(lo+hi)*.5;
    vec3 test=origin+ray*mid;
    vec2 u=surfaceProject(test);
    if(length(test)>depthRange(u))hi=mid;
    else lo=mid;
   }
   point=origin+ray*hi;
   q=surfaceProject(point);
   float sceneR=depthRange(q);
   float error=length(point)-sceneR;
   vec3 hit=surfaceRay(q)*sceneR;
   float elevation=hit.y-p.y;
   float thickness=clamp(.19+sceneR*.005,.19,1.5);
   if(error>=0.&&error<thickness&&elevation>.12&&hi>.3) {
    vec4 reflected=texture2D(terrain,q);
    if(reflected.a>.995) {
     float edge=min(min(q.x,1.-q.x),min(q.y,1.-q.y));
     float weight=smoothstep(.006,.065,edge)*(1.-smoothstep(reach*.5,reach,hi))
       *smoothstep(.12,.5,elevation)*(1.-smoothstep(thickness*.35,thickness,error));
     float fresnel=.055+.945*pow(1.-clamp(dot(n,-d),0.,1.),5.);
     float pool=surfacePool((p+eye).xz/9.);
     return mix(rgb,min(reflected.rgb,vec3(10.)),mask*weight*fresnel*mix(.42,.85,pool));
    }
   }
  }
  previous=t;
  previousGap=gap;
 }
 return rgb;
}
vec3 shadeSurface(vec3 rgb,vec3 d,float r) {
 if(preview||r<.35||r>320.||!surfaceInside(uv0)||texture2D(terrain,uv0).a<.995)return rgb;
 vec3 p=d*r;
 float confidence;
 vec3 n=surfaceNormal(p,d,confidence);
 if(confidence<.01)return rgb;
 vec3 c=surfaceContact(rgb,p,n,r,confidence);
 if(surfaceQuality==0||surfaceWetness<.05||r<3.||d.y>=-.005||n.y<.94)return c;
 float height=abs(eye.y+p.y-groundMSL);
 float top=max(rgb.r,max(rgb.g,rgb.b)),bottom=min(rgb.r,min(rgb.g,rgb.b));
 float neutral=1.-smoothstep(.20,.58,(top-bottom)/(top+.025));
 float vegetation=1.-smoothstep(.07,.22,(rgb.g-max(rgb.r,rgb.b))/(top+.015));
 float pavement=neutral*vegetation*(1.-smoothstep(.38,.9,top));
 float low=1.-smoothstep(.65+min(r*.005,.7),1.6+min(r*.012,2.1),height);
 float mask=surfaceWetness*pavement*low*confidence*smoothstep(.94,.992,n.y)*(1.-smoothstep(90.,230.,r));
 return surfaceReflection(c,p,d,n,r,mask);
}
`;
