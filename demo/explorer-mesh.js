// Metres in each joint's frame. Sleeves, gussets and knee guards overlap
// at the hinge so the suit keeps its volume in a deep crouch.
export function explorerMesh(){
  const pos=[],normal=[],weights=[],joints=[],colors=[],indices=[];
  const shell=0xa7a598, sun=0xd2cdbd, fabric=0x636563, dark=0x292e31,
    rubber=0x161a1e, strap=0x807669, silver=0xb59b72, ivory=0xe4dfcf, lamp=0x8cddd3;
  function sinFold(y,a,j){
    const edge=Math.max(0,1-Math.abs(y-(j===1 ? .155 : .23))/.175);
    return edge*(.028*Math.sin(62*y+3*a)+.013*Math.sin(117*y-5*a+j));
  }
  function lathe(j,color,rows,x=0,z=0,finish=0,sides=24){
    const first=pos.length/3;
    rows.forEach(([y,w,d,shift=0],k)=>{
      const a=rows[Math.max(0,k-1)],b=rows[Math.min(rows.length-1,k+1)];
      for(let i=0;i<sides;i++){
        const angle=i*Math.PI*2/sides, c=Math.cos(angle),s=Math.sin(angle);
        // Shallow radial folds bunch around the elbows and waist.
        const cloth=color===shell||color===fabric;
        const ridge=cloth ? sinFold(y,angle,j) : 0;
        // The upper hamstrings fill inward toward the centre seam.
        const inset=(j===3||j===9) && color===fabric
          ? (j===3 ? -1 : 1)*.019*Math.max(0,s)*Math.max(0,1-Math.abs(y-.056)/.106) : 0;
        pos.push(x+c*w*(1+ridge)+inset,y,z+shift+s*d*(1+ridge));
        const nx=d*c*(b[0]-a[0]),nz=w*s*(b[0]-a[0]);
        const ny=-d*c*c*(b[1]-a[1])-w*s*(s*(b[2]-a[2])+(b[3]||0)-(a[3]||0));
        const inv=1/(Math.hypot(nx,ny,nz)||1);
        normal.push(nx*inv,ny*inv,nz*inv);
        for(const shift of [16,8,0])colors.push(65535*(((color>>shift)&255)/255)**2.2);
        const material=finish || (cloth ? .941 : color===silver ? .953 : .964);
        colors.push(material*65535);
        weights.push(1,0,0,0);joints.push(j,0,0,0);
        if(!k)continue;
        const u=first+k*sides+i,v=first+k*sides+(i+1)%sides;
        indices.push(u-sides,u,v-sides,v-sides,u,v);
      }
    });
  }
  function oval(j,col,x,y,z,w,h,d,finish=0){
    const rows=[];
    for(let i=0;i<=12;i++){
      const a=Math.PI*(i/12-.5),r=Math.cos(a);
      rows.push([y+h*Math.sin(a),w*r,d*r]);
    }
    lathe(j,col,rows,x,z,finish,16);
  }
  function band(j,col,x,y,z,w,h,d,f=0){
    lathe(j,col,[[-1,0],[-.96,.85],[-.76,1],[.76,1],[.96,.85],[1,0]].map(([u,r])=>[y+u*h,w*r,d*r]),x,z,f,16);
  }
  // Swept, tapered shells with softened rectangular cross sections.
  // Rows are [height, half-width, half-depth, lateral offset, forward offset].
  function panel(j,color,rows,finish=.964){
    const start=pos.length/3;
    const curve=t=>Math.sign(t)*Math.abs(t)**.57;
    for(let k=0;k<rows.length;k++){
      const [y,w,d,x,z]=rows[k],a=rows[Math.max(0,k-1)],b=rows[Math.min(rows.length-1,k+1)];
      for(let i=0;i<24;i++){
        const angle=i*Math.PI/12,c=curve(Math.cos(angle)),s=curve(Math.sin(angle));
        pos.push(x+c*w,y,z+s*d);
        const nx=d*c**3,nz=w*s**3;
        const ny=-(nx*(b[3]-a[3]+c*(b[1]-a[1]))+nz*(b[4]-a[4]+s*(b[2]-a[2])))/(b[0]-a[0]);
        const r=1/(Math.hypot(nx,ny,nz)||1);
        normal.push(nx*r,ny*r,nz*r);weights.push(1,0,0,0);joints.push(j,0,0,0);
        for(const shift of [16,8,0])colors.push(65535*(((color>>shift)&255)/255)**2.2);
        colors.push(finish*65535);
        const u=start+k*24+i,v=start+k*24+(i+1)%24;
        if(k)indices.push(u-24,u,v-24,v-24,u,v);
      }
    }
  }
  // Tailored panels concentric with the garment. Rings specify height,
  // radii, centre depth, bearing and angular half-width. Roll back the
  // edges into the fabric, and calculate normals on the actual curved cut.
  function wrap(j,col,side,rows,finish=.964){
    const start=pos.length/3,n=20;
    for(const [y,w,d,z,angle,span] of rows){
      for(let i=0;i<=n;i++){
        const a=angle+span*(i/n*2-1),edge=(i===0||i===n) ? .003 : 0;
        pos.push(side*(w-edge)*Math.sin(a),y,z+(d-edge)*Math.cos(a));
        normal.push(0,0,0);
        weights.push(1,0,0,0);joints.push(j,0,0,0);
        for(const shift of [16,8,0])colors.push(65535*(((col>>shift)&255)/255)**2.2);
        colors.push(finish*65535);
      }
    }
    for(let k=0;k<rows.length;k++)for(let i=0;i<=n;i++){
      const p=start+k*(n+1)+i;
      const dx=(axis)=>pos[3*(i<n?p+1:p)+axis]-pos[3*(i?p-1:p)+axis];
      const dy=(axis)=>pos[3*(k<rows.length-1?p+n+1:p)+axis]-pos[3*(k?p-n-1:p)+axis];
      const x=dx(1)*dy(2)-dx(2)*dy(1),y=dx(2)*dy(0)-dx(0)*dy(2),z=dx(0)*dy(1)-dx(1)*dy(0);
      const inv=side/(Math.hypot(x,y,z)||1);
      normal[3*p]=x*inv; normal[3*p+1]=y*inv; normal[3*p+2]=z*inv;
      if(k&&i){
        const a=p-n-2,b=a+1;
        if(side>0)indices.push(a,b,p-1,b,p,p-1);
        else indices.push(a,p-1,b,b,p-1,p);
      }
    }
  }
  // Continuous graphite compression layer under the articulated plates.
  // Carry the trouser seat below the hip pivot, blending into the hamstrings.
  lathe(0,fabric,[[-.114,.035,.038,-.016],[-.107,.078,.056,-.004],
    [-.09,.119,.081,-.006],[-.067,.148,.102,-.004],[-.042,.161,.115,-.009],
    [-.016,.168,.126,-.014],[.008,.17,.126,-.014],[.04,.163,.116,-.009],
    [.085,.151,.103],[.11,.125,.088]],0,0,0,40);
  lathe(1,fabric,[[-.018,.143,.102],[.078,.15,.11],[.15,.14,.098],[.196,.146,.102],
    [.26,.16,.112],[.323,.184,.122,.003],[.383,.199,.129,.009],[.425,.194,.116,.004],
    [.46,.174,.106],[.498,.113,.086],[.513,.072,.062]],0,0,0,40);
  // Belt, recessed fastening and overlapping abdominal leaves.
  band(0,rubber,0,.053,0,.164,.028,.122);
  panel(0,silver,[[.032,.032,.008,0,.12],[.04,.042,.009,0,.12],[.068,.043,.009,0,.12],[.075,.034,.008,0,.12]]);
  band(0,dark,0,.053,.13,.025,.01,.003);
  for(let i=0;i<3;i++){
    const y=.086+.05*i,w=.15+.004*i;
    wrap(1,strap,1,[[y,w,.108,0,0,.32],[y+.021,w+.003,.114,0,0,.79],
      [y+.046,w+.005,.112,.002,0,.91],[y+.05,w,.106,0,0,.85]]);
  }
  lathe(1,dark,[[.435,.133,.109],[.471,.141,.114],[.498,.115,.096],[.523,.094,.083]]);
  band(1,silver,0,.507,0,.104,.006,.094);
  lathe(1,rubber,[[.493,.088,.079],[.523,.08,.074],[.572,.078,.071]]);
  for(let i=0;i<3;i++)band(1,strap,0,.517+i*.011,0,.082,.003,.075);
  // Occipital shell, visor, and pressure seal.
  lathe(2,ivory,[[.015,0,0],[.023,.069,.085],[.05,.093,.11],[.094,.109,.128,-.004],
    [.145,.116,.135,-.006],[.183,.112,.131,-.007],[.208,.104,.121,-.009],
    [.231,.089,.102,-.01],[.248,.068,.079,-.012],[.26,.042,.049,-.013],[.266,0,0,-.013]],0,0,0,48);
  function shield(width,height,depth,col,material){
    const first=pos.length/3;
    for(let k=0;k<=20;k++)for(let i=0;i<=48;i++){
      const t=i/24-1,a=t*width,c=Math.cos(a),s=Math.sin(a);
      const v=(k/10-1)*height*Math.sqrt(1-.32*t*t-.46*t**8);
      const b=v+.15*t*t-.045,r=Math.cos(b),h=Math.sin(b);
      const w=.12+depth,d=.156+depth;
      pos.push(w*r*s,.13+.158*h,d*r*c+.005);
      const n=[r*s/w,h/.158,r*c/d],len=Math.hypot(...n);
      normal.push(...n.map(q=>q/len));
      for(const shift of [16,8,0])colors.push(65535*(((col>>shift)&255)/255)**2.2);
      colors.push(material*65535);weights.push(1,0,0,0);joints.push(2,0,0,0);
      const u=first+k*49+i;
      if(i&&k)indices.push(u-50,u-49,u-1,u-1,u-49,u);
    }
  }
  shield(1.51,.566,0,rubber,.964);
  shield(1.46,.51,.002,silver,.953);
  shield(1.43,.486,.003,rubber,.964);
  shield(1.39,.449,.005,dark,.93);
  lathe(2,dark,[[.018,.067,.08],[.032,.088,.107],[.052,.099,.128],[.067,.091,.115]],0,.008);
  band(2,silver,0,.042,.126,.039,.009,.008);
  lathe(2,dark,[[.062,.094,.109],[.088,.108,.131],[.109,.104,.13]],0,-.009);
  band(2,lamp,0,.094,-.14,.034,.003,.004,.5);
  // A slim spine unit with inset ceramic wings and a central light pipe.
  panel(1,rubber,[[.118,.052,.014,0,-.103],[.174,.085,.028,0,-.112],
    [.3,.121,.046,0,-.13],[.408,.143,.041,0,-.128],[.462,.076,.028,0,-.115],[.47,.052,.012,0,-.107]]);
  panel(1,strap,[[.157,.036,.012,0,-.137],[.225,.055,.016,0,-.156],
    [.36,.061,.018,0,-.173],[.434,.046,.015,0,-.154],[.455,.018,.008,0,-.143]]);
  panel(1,rubber,[[.19,.013,.009,0,-.156],[.32,.03,.012,0,-.186],[.417,.02,.008,0,-.178]]);
  panel(1,lamp,[[.224,.002,.003,0,-.178],[.323,.006,.004,0,-.199],[.399,.004,.003,0,-.189]],.56);
  for(let i=0;i<3;i++)band(1,silver,0,.168+i*.014,-.154-i*.006,.029+i*.005,.003,.005);
  // Cross-body webbing follows the ribcage down to the belt.
  const harness=[[.069,.023,.013,-.134,.067],[.15,.024,.012,-.093,.095],
    [.237,.025,.012,-.046,.119],[.259,.025,.012,-.03,.133],[.314,.026,.012,.009,.147],
    [.356,.026,.011,.04,.161],[.386,.026,.011,.063,.157],[.416,.026,.011,.088,.146],[.445,.025,.013,.108,.121],[.478,.02,.014,.121,.072]];
  panel(1,dark,harness);
  panel(1,strap,harness.map(([h,w,d,x,z])=>[h,w*.59,d,x,z+.002]),.941);
  panel(1,silver,[[.266,.027,.014,-.021,.134],[.278,.033,.015,-.019,.139],
    [.311,.029,.014,.007,.151],[.319,.017,.013,.014,.153]],.953);
  panel(1,rubber,[[.273,.018,.006,-.021,.149],[.306,.019,.006,.004,.165]]);
  for(const side of [-1,1]){
    const j=side>0?3:9;
    oval(2,rubber,side*.107,.132,-.021,.016,.048,.049);
    oval(2,silver,side*.118,.132,-.021,.009,.036,.037);
    oval(2,dark,side*.124,.132,-.021,.006,.029,.03);
    band(2,lamp,side*.13,.132,-.021,.002,.002,.014,.56);
    wrap(2,strap,side,[[.062,.106,.123,-.01,2.22,.49],[.073,.111,.129,-.01,2.3,.60],
      [.078,.111,.13,-.01,2.29,.63]],.953);
    wrap(2,sun,side,[[.12,.118,.139,-.007,1.98,.06],[.195,.109,.133,-.007,1.88,.26],
      [.225,.095,.11,-.01,1.74,.36],[.25,.063,.076,-.013,1.53,.35]]);
    panel(1,shell,[[.177,.007,.009,side*.055,-.127],[.243,.025,.02,side*.078,-.147],
      [.363,.043,.023,side*.094,-.158],[.41,.044,.024,side*.088,-.15],[.455,.016,.012,side*.056,-.137]]);
    for(let i=0;i<4;i++)band(1,rubber,side*(.081+i*.003),.272+i*.016,-.174-i*.002,.016+i*.002,.003,.005);
    // Swept scapulae wrap around the ribs, separated by a soft underarm.
    wrap(1,sun,side,[[.246,.171,.126,0,2.52,.04],[.314,.193,.138,0,2.43,.31],
      [.414,.209,.137,0,2.22,.64],[.462,.189,.117,0,2.08,.72],[.494,.122,.101,0,2.03,.38]]);
    wrap(1,shell,side,[[.135,.151,.11,0,.83,.035],[.216,.162,.119,0,.94,.24],
      [.28,.18,.13,0,.92,.39],[.343,.197,.137,.004,1.01,.36],[.413,.198,.128,0,1.09,.1]]);
    wrap(1,ivory,side,[[.25,.172,.125,.008,.13,.071],[.306,.191,.136,.009,.37,.316],
      [.36,.206,.145,.01,.55,.51],[.414,.212,.14,.008,.67,.63],
      [.451,.191,.126,0,.8,.63],[.491,.125,.106,0,1.2,.29]]);
    if(side<0){
      wrap(1,dark,side,[[.362,.212,.151,.011,.55,.19],[.375,.218,.151,.011,.53,.23],
        [.394,.215,.151,.011,.52,.22],[.401,.212,.15,.011,.5,.18]]);
      wrap(1,lamp,side,[[.377,.22,.154,.011,.51,.128],[.383,.22,.154,.011,.51,.128]],.56);
    }
    // Recessed channels flank the central pack. The bottom sash covers
    // the jacket/pelvis seam without joining the independently moving thighs.
    wrap(0,strap,side,[[-.039,.174,.14,-.029,2.25,.04],[.002,.176,.134,-.016,2.55,.46],
      [.029,.174,.131,-.008,2.53,.60]],.941);
    panel(0,strap,[[.019,.031,.012,side*.071,-.12],[.029,.041,.013,side*.068,-.121],
      [.075,.039,.014,side*.066,-.113],[.083,.03,.009,side*.062,-.11]]);
    band(0,silver,side*.068,.052,-.134,.017,.003,.003);
    panel(0,dark,[[.002,.016,.033,side*.154,.012],[.027,.029,.055,side*.157,.007],
      [.083,.028,.047,side*.15,.002],[.096,.015,.04,side*.149,.005]]);
    // In the limb frames the knee and instep face -Z. Offset the thigh
    // forward, the calf backward and keep the Achilles narrow.
    lathe(j,fabric,[[-.064,.024,.044],[-.025,.071,.095,.012],[.011,.081,.116,.022],
      [.052,.087,.13,.03],[.081,.088,.127,.025],
      [.114,.086,.12,.016],[.155,.081,.102,.001],[.184,.077,.092,-.007],[.215,.073,.082,-.014],
      [.28,.064,.071,-.015],[.338,.058,.062,-.01],[.386,.054,.056,-.006],
      [.424,.05,.052],[.46,.032,.037]]);
    // Offset flexible front insert, outer thigh hardpoint and rear vent.
    wrap(j,strap,side,[[.082,.088,.102,-.006,3.08,.19],[.14,.086,.096,-.012,3.10,.39],
      [.231,.073,.085,-.015,3.05,.27],[.322,.061,.068,-.011,2.94,.06]],.941);
    wrap(j,strap,side,[[.096,.091,.13,.021,.69,.14],[.14,.086,.113,.006,.61,.43],
      [.22,.079,.087,-.014,.75,.44],[.298,.068,.077,-.012,1.1,.08]],.941);
    wrap(j,dark,side,[[.108,.093,.13,.018,.87,.5],[.138,.089,.12,.007,.72,.49]]);
    wrap(j,shell,side,[[.047,.086,.1,0,1.88,.14],[.104,.09,.101,-.006,1.98,.42],
      [.198,.082,.09,-.012,2.19,.58],[.278,.071,.078,-.014,2.35,.38],
      [.333,.06,.067,-.01,2.55,.05]]);
    wrap(j,silver,side,[[.115,.092,.105,-.007,1.75,.04],[.198,.085,.094,-.013,1.81,.09],
      [.283,.073,.08,-.013,2.09,.02]],.953);
    wrap(j,strap,side,[[.096,.086,.1,-.006,1.12,.04],[.178,.081,.092,-.013,1.2,.32],
      [.265,.069,.077,-.014,1.41,.26],[.314,.062,.067,-.012,1.76,.09]]);
    wrap(j,rubber,side,[[.097,.095,.109,-.006,1.62,.27],[.14,.092,.105,-.012,1.62,.44],
      [.196,.088,.098,-.014,1.61,.37],[.213,.084,.09,-.014,1.59,.18]]);
    wrap(j,sun,side,[[.128,.096,.109,-.012,1.65,.33],[.153,.095,.108,-.012,1.65,.31]]);
    for(let i=0;i<4;i++)band(j,dark,0,.346+i*.015,-.008+i*.002,.059-i*.001,.004,.062-i*.001);
    oval(j+1,dark,0,0,0,.055,.06,.06);
    panel(j+1,sun,[[-.049,.021,.01,0,-.044],[-.016,.048,.018,0,-.055],
      [.017,.049,.022,0,-.056],[.061,.035,.015,0,-.056],[.089,.014,.009,0,-.049]]);
    panel(j+1,strap,[[-.022,.027,.004,0,-.076],[-.012,.033,.006,0,-.079],
      [.013,.03,.006,0,-.08],[.043,.018,.008,0,-.073],[.055,.009,.005,0,-.071]]);
    wrap(j+1,shell,side,[[.098,.063,.073,.014,.78,.07],[.15,.065,.074,.018,.53,.33],
      [.224,.054,.062,.011,.37,.21],[.302,.044,.049,.005,.16,.04]]);
    lathe(j+1,fabric,[[0,.049,.054],[.051,.052,.057,.006],[.112,.059,.07,.016],
      [.158,.058,.068,.019],[.205,.05,.058,.015],[.266,.041,.047,.008],
      [.323,.036,.041,.005],[.382,.035,.04],[.436,.034,.039]]);
    wrap(j+1,shell,side,[[.079,.059,.068,.011,2.32,.07],[.132,.065,.075,.016,2.64,.54],
      [.207,.056,.066,.014,2.73,.63],[.301,.044,.051,.005,2.71,.38],[.355,.041,.047,0,2.89,.09]]);
    wrap(j+1,strap,side,[[.083,.06,.069,.012,1.01,.19],[.16,.064,.074,.019,1.31,.49],
      [.236,.051,.059,.012,1.62,.18],[.276,.043,.05,.008,1.73,.04]]);
    lathe(j+1,dark,[[.319,.04,.048],[.345,.047,.053],[.404,.045,.055],[.443,.046,.055]]);
    band(j+1,silver,0,.346,0,.048,.005,.055);
    for(let i=0;i<3;i++)band(j+1,strap,0,.368+i*.017,0,.048,.004,.056);
    wrap(j+1,shell,side,[[.343,.052,.058,0,.32,.29],[.395,.051,.062,0,.34,.38],
      [.436,.049,.061,0,.5,.29]]);
    wrap(j+1,lamp,side,[[.365,.055,.064,0,.29,.18],[.369,.055,.064,0,.29,.18]],.5);
    panel(j+2,rubber,[[-.091,.052,.121,0,.05],[-.083,.059,.138,0,.051],
      [-.064,.06,.14,0,.051],[-.058,.056,.132,0,.047]]);
    panel(j+2,strap,[[-.065,.058,.139,0,.051],[-.032,.057,.134,0,.05],
      [-.012,.054,.106,0,.033],[.029,.047,.071,0,.01],[.069,.044,.053,0,0]]);
    panel(j+2,dark,[[-.067,.059,.051,0,.14],[-.033,.056,.05,0,.137],[-.02,.046,.036,0,.134]]);
    wrap(j+2,strap,side,[[.003,.058,.093,.016,1.2,.47],[.024,.056,.084,.012,1.36,.49],
      [.062,.048,.061,0,1.71,.42],[.076,.045,.05,0,1.86,.18]]);
    panel(j+2,dark,[[-.068,.058,.025,0,-.068],[-.028,.058,.024,0,-.068],
      [.014,.047,.015,0,-.055],[.033,.033,.009,0,-.052]]);
    for(let i=0;i<3;i++)band(j+2,fabric,0,-.006+i*.014,.101-i*.016,.049,.006,.016);
    // Single domed shoulder with a bound rim over the fitted sleeve.
    lathe(j+3,fabric,[[-.025,.055,.058],[.035,.072,.073],[.084,.066,.069],
      [.125,.06,.068,-.003],[.161,.061,.071,-.007],[.19,.058,.067,-.008],
      [.226,.048,.055,-.004],[.25,.044,.047],[.265,.041,.045],[.28,.042,.044],[.306,.037,.041]]);
    lathe(j+3,sun,[[-.078,.004,.005],[-.074,.028,.03],[-.064,.047,.05],
      [-.046,.063,.065],[-.022,.073,.075],[.005,.077,.08],[.036,.076,.079],
      [.058,.073,.076],[.066,.071,.074],[.07,.068,.071]],0,0,0,36);
    lathe(j+3,strap,[[.067,.071,.074],[.071,.072,.074],[.079,.07,.073],
      [.083,.065,.068]],0,0,.941,36);
    wrap(j+3,dark,side,[[.001,.079,.082,0,1.57,.32],[.007,.08,.082,0,1.57,.43],
      [.028,.079,.082,0,1.57,.42],[.034,.078,.081,0,1.57,.28]]);
    wrap(j+3,silver,side,[[.014,.081,.084,0,1.57,.26],[.02,.081,.084,0,1.57,.26]],.953);
    wrap(j+3,strap,side,[[.084,.068,.071,0,1.54,.86],[.128,.064,.072,-.003,1.67,.73],
      [.164,.064,.074,-.007,1.79,.56],[.201,.058,.066,-.006,1.96,.32],
      [.224,.051,.058,-.004,2.08,.06]],.941);
    oval(j+4,dark,0,0,0,.042,.05,.046);
    oval(j+4,strap,0,.006,.033,.035,.044,.022);
    lathe(j+4,fabric,[[0,.036,.04],[.055,.049,.055],[.093,.047,.053],[.146,.038,.045],
      [.199,.031,.036],[.254,.029,.033]]);
    wrap(j+4,sun,side,[[.027,.041,.045,0,1.78,.15],[.062,.054,.06,0,1.56,1.14],
      [.115,.05,.055,0,1.52,1.46],[.196,.039,.043,0,1.62,1.28],[.221,.034,.039,0,1.62,.42]]);
    band(j+4,rubber,0,.231,0,.037,.024,.04);
    band(j+4,silver,0,.213,0,.038,.004,.043);
    wrap(j+4,dark,side,[[.09,.055,.06,0,1.62,.14],[.114,.053,.058,0,1.6,.42],[.179,.044,.05,0,1.49,.22]]);
    if(side<0)wrap(j+4,lamp,side,[[.109,.055,.059,0,1.59,.07],[.163,.048,.052,0,1.53,.06]],.56);
    oval(j+5,dark,0,.044,0,.03,.068,.047);
    oval(j+5,strap,-side*.023,.06,-.034,.015,.04,.017);
    for(let i=0;i<4;i++){
      const z=(i-1.5)*.021;
      oval(j+5,strap,side*.016,.078,z,.012,.018,.011);
      oval(j+5,rubber,-side*.002,.105,z,.015,.043-.005*Math.abs(i-1),.011);
      oval(j+5,dark,-side*.016,.134-.006*Math.abs(i-1),z,.016,.017,.01);
    }
  }
  // Two overlapping skinning spans let the jacket turn continuously
  // from the belt through the lumbar and ribs to the shoulder yoke.
  for(let i=0;i<pos.length/3;i++){
    const j=i*4;
    if(joints[j]!==1)continue;
    const h=pos[i*3+1],lower=h<.215;
    const chest=Math.max(0,1-Math.abs(h-.38)/.16);
    pos[i*3]*=1+.055*chest;
    if(pos[i*3+2]>0)pos[i*3+2]*=1+.05*chest;
    if(h>.38){
      const side=pos[3*i],neck=Math.abs(side)<.1 && h>.46;
      const amount=neck ? (h-.46)/.065 : (Math.abs(side)-.08)/.12*(h-.38)/.075;
      joints[j+1]=neck ? 17 : side>0 ? 18 : 19;
      weights[j+1]=Math.max(0,Math.min(1,amount));
      weights[j]=1-weights[j+1];
      continue;
    }
    const t=Math.max(0,Math.min(1,lower ? (h-.075)/.14 : (h-.215)/.165));
    joints[j]=lower ? 15 : 16;
    joints[j+1]=lower ? 16 : 1;
    weights[j]=1-t;
    weights[j+1]=t;
  }
  return {arrays:[Float32Array.from(pos),Float32Array.from(normal),Float32Array.from(weights),
    Uint8Array.from(joints),Uint16Array.from(colors)],indices:Uint16Array.from(indices)};
}
