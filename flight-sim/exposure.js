// One GPU texel stores adapted exposure and solar visibility. Meter logarithmic
// luminance after the cockpit has been drawn, so pillars and instrument panels
// can shield the lens. There is no synchronous readback to the CPU.
export const meterShader = `
uniform sampler2D source,previous;
uniform vec2 solarUV,pixel;
uniform float adaptationDelta,daylight,solarPower;
uniform bool resetMeter,automatic;
void main(){
 float sum=0.,total=0.;
 for(int y=0;y<9;y++)for(int x=0;x<15;x++){
  vec2 uv=(vec2(float(x),float(y))+.5)/vec2(15.,9.);
  vec2 q=uv-.5;
  float weight=exp(-dot(q,q)*7.);
  vec3 colour=texture2D(source,uv).rgb;
  float lum=dot(colour,vec3(.2126,.7152,.0722));
  sum+=log2(clamp(lum,.003,2.2))*weight;
  total+=weight;
 }
 float mean=exp2(sum/total);
 float goal=clamp(pow(.205/max(mean,.002),.38),.65,1.62);
 goal=mix(1.,goal,smoothstep(.035,.43,daylight));
 vec2 last=texture2D(previous,vec2(.5)).rg;
 float speed=goal<last.r?3.2:1.17;
 float exposure=resetMeter?goal:mix(last.r,goal,1.-exp(-speed*adaptationDelta));
 float glare=0.;
 if(solarPower>0. && all(greaterThan(solarUV,vec2(0.)))&&all(lessThan(solarUV,vec2(1.)))){
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
   vec3 c=texture2D(source,solarUV+vec2(i,j)*pixel*1.5).rgb;
   glare+=smoothstep(3.,14.,dot(c,vec3(.2126,.7152,.0722)))/9.;
  }
 }
 gl_FragColor=vec4(automatic?exposure:1.,glare*solarPower,0.,1.);
}`;

export const lensShader = `
uniform sampler2D meter;
uniform vec2 solarUV;
vec3 lens(vec3 colour){
 vec2 reading=texture2D(meter,vec2(.5)).rg;
 if(reading.g>.001){
  vec2 p=(uv0-.5)*fov,axis=(solarUV-.5)*fov;
  float r=length(p-axis);
  // Forward scatter, a restrained aperture ring and two internal reflections.
  vec3 haze=vec3(1.,.77,.51)*(.057/(1.+140.*r*r)+.19*exp(-40.*r));
  float a=length(p+axis*.48);
  float b=length(p+axis*1.13);
  vec3 ghost=vec3(.28,.72,.62)*(.012*(1.-smoothstep(.018,.033,a))+.016*exp(-abs(a-.035)*510.))
            +vec3(.88,.44,.26)*.012*(1.-smoothstep(.03,.077,b));
  colour+=reading.g*(haze+ghost*smoothstep(.02,.15,length(axis)));
 }
 return colour*reading.r;
}`;
