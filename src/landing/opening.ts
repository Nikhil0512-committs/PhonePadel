import * as T from 'three';

// Analytic perforations in staggered latitude bands. Back faces shade the hollow interior.
function pickle(){
  return new T.Mesh(new T.SphereGeometry(1,80,48),new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`varying vec3 local,n;
      void main(){local=position;n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 local,n;
      void main(){
        vec3 p=normalize(local),v=normalize(n);
        float row=floor(acos(clamp(p.y,-1.,1.))*1.90986+.5);
        float count=row==0.||row==6.?1.:row==1.||row==5.?5.:row==3.?10.:9.;
        float stepA=6.283185/count;
        float lon=atan(p.z,p.x)/stepA;
        float a=(floor(lon+.5+mod(row,2.)*.5)-mod(row,2.)*.5)*stepA;
        float lat=row*.523599;
        vec3 center=vec3(cos(a)*sin(lat),cos(lat),sin(a)*sin(lat));
        float d=length(p-center);
        if(d<.144)discard;
        vec3 light=normalize(vec3(-.55,.82,.48));
        float diffuse=dot(v,light);
        float shine=pow(max(0.,dot(v,normalize(light+vec3(0.,0.,1.)))),38.);
        vec3 c=mix(vec3(.018,.12,.015),vec3(.72,1.,.016),smoothstep(-.72,.57,diffuse));
        c+=vec3(.33,.4,.16)*shine;
        c+=vec3(.32,.75,.25)*pow(1.-abs(v.z),2.8);
        c+=vec3(.2,.4,.06)*smoothstep(.42,.99,diffuse);
        c*=.72+.28*smoothstep(.144,.161,d);
        c+=.018*fract(sin(dot(floor(p*390.),vec3(12.98,78.23,54.7)))*43758.54);
        if(!gl_FrontFacing)c=vec3(.006,.013,.001)+vec3(.045,.079,.002)*max(0.,-diffuse);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
}

const {smoothstep,lerp}=T.MathUtils;
export const duration=3.38;

// Opening is in camera space. Project the actual court contact into the same
// space before handing the moving ball to the server at the end of the shot.
export function createOpening(camera:T.PerspectiveCamera,phone:T.Group,paddle:T.Group){
  const rig=new T.Group(),grip=new T.Group(),screen=phone.clone(),bat=paddle.clone();
  camera.add(rig);rig.position.z=-10;
  grip.add(screen,bat);
  const ball=pickle(),target=new T.Vector3();
  rig.add(grip,ball);
  // Tapered motion streaks share one geometry and one draw call.
  const ribbon=new T.BufferGeometry();
  const vertices=[],colors=[],indices=[];
  for(let row=0;row<14;row++){
    const color=new T.Color(row%3?0x637bff:0xc9ff47);
    for(let i=0;i<=48;i++){
      const u=i/48, x=12*u-6;
      const y=.43*x+.045*x*x-.7+row*.14;
      const width=(row%4===0?.048:.009)*Math.sin(Math.PI*u);
      const id=vertices.length/3;
      for(const edge of [-1,1]){
        vertices.push(x,y+edge*width,-1.8+row*.05);
        const fade=Math.sin(Math.PI*u)**2;
        colors.push(color.r*fade,color.g*fade,color.b*fade);
      }
      if(i)indices.push(id-2,id-1,id,id-1,id+1,id);
    }
  }
  ribbon.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  ribbon.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  ribbon.setIndex(indices);
  const lines=new T.Mesh(ribbon,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  rig.add(lines);
  const burst=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({color:0xe6ff91}),20);
  burst.frustumCulled=false;rig.add(burst);
  const stamp=new T.Object3D();
  return function pose(t:number,point:T.Vector3,turn:number){
    rig.visible=t<duration;
    if(!rig.visible)return;
    const sweep=smoothstep(t,.84,1.58),wind=smoothstep(t,1.42,1.88);
    const hit=smoothstep(t,1.88,2.26),exit=smoothstep(t,2.12,2.69);
    const approach=smoothstep(t,0,.81);
    const contact=2.07;
    const flip=smoothstep(t,1.205,1.248);
    screen.visible=flip<1;bat.visible=flip>0;
    screen.scale.set(1-.98*flip,1,1);bat.scale.set(.02+.98*flip,1,1);
    grip.position.set(.12+.54*approach+.64*wind-2.49*hit-3.3*exit,
      .23+.13*approach-.29*wind+.23*hit-3.4*exit,.22+.48*(1-approach));
    grip.rotation.set(.11+.12*Math.sin(t*3),-.54+.32*approach+
      (Math.PI+.22)*sweep+.62*wind-1.24*hit+turn*.36*(1-sweep),
      -.46+.26*approach-.39*sweep+.91*wind-1.17*hit-.8*exit,'ZXY');
    grip.scale.setScalar(1.03-.16*sweep+.04*Math.sin(t*3));
    grip.visible=exit<1;
    lines.position.x=-1.8+3.6*sweep-3*hit;
    lines.material.opacity=(.36+.63*Math.sin(Math.PI*sweep))*(1-exit);
    lines.visible=exit<1;
    const inBall=smoothstep(t,1.04,contact);
    const flight=Math.max(0,(t-contact)/(duration-contact));
    const arc=Math.sin(Math.PI*flight);
    ball.position.set(-2.06+2.25*inBall, .36+1.13*Math.sin(Math.PI*inBall)+.35*inBall,.79);
    camera.updateMatrixWorld();
    target.copy(point);camera.worldToLocal(target);target.z+=10;
    // Advance the bat through contact, behind the departing ball. Without
    // follow-through the ball passes through the visible face for a few frames.
    ball.position.z+=1.16*(1-smoothstep(t,1.4,contact));
    ball.position.lerp(target,flight);
    grip.position.z+=Math.min(0,ball.position.z-.79)-1.65*smoothstep(t,contact,contact+.24);
    ball.position.y+=1.87*arc;
    ball.position.x+=1.4*arc;
    ball.scale.setScalar(lerp(.48,.195,flight));
    ball.rotation.set(t*2.8,1.3*t+flight*9,.26);
    const spark=(t-contact)/.39;
    burst.visible=spark>0&&spark<1;
    if(burst.visible){
      for(let i=0;i<20;i++){
        const a=i*2.4,r=.43+(1-(1-spark)**2)*(i%2?.9:1.55);
        stamp.position.set(.19+r*Math.cos(a),.71+r*Math.sin(a),1);
        stamp.rotation.z=a;stamp.scale.set(.34,.029,.024).multiplyScalar(1-spark);
        stamp.updateMatrix();burst.setMatrixAt(i,stamp.matrix);
      }
      burst.instanceMatrix.needsUpdate=true;
    }
  };
}
