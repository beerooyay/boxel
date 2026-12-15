// Metres in each joint's frame. Sleeves, gussets and knee guards overlap
// at the hinge so the suit keeps its volume in a deep crouch.
export function explorerMesh(){
  const pos=[],normal=[],weights=[],joints=[],colors=[],indices=[];
  const shell=0x918f83, sun=0xbeb9aa, fabric=0x44494a, dark=0x292e31,
    rubber=0x161a1e, strap=0x554f47, silver=0x898780, ivory=0xd6d0bf, lamp=0x8cddd3;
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
        pos.push(x+c*w*(1+ridge),y,z+shift+s*d*(1+ridge));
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
  oval(0,fabric,0,0,-.012,.176,.126,.14);
  lathe(1,shell,[[-.04,0,0],[0,.165,.132],[.08,.156,.118],[.132,.162,.115],[.15,.151,.119],
    [.24,.172,.129],[.31,.19,.146],[.42,.209,.139],[.46,.205,.115],[.512,.103,.092],[.52,0,0]]);
  // Storm flap, neck seal and the two halves of the chest buckle.
  lathe(1,dark,[[.075,.009,.006,.119],[.15,.009,.007,.12],[.24,.009,.008,.13],
    [.31,.009,.007,.146],[.42,.009,.006,.14],[.49,.009,.006,.10]]);
  // Soft high collar, folded at the nape. Stepped seams leave the
  // helmet free to turn and tuck when the chest is flat in the water.
  lathe(1,strap,[[.414,.17,.118,-.012],[.452,.177,.123,-.014],[.485,.15,.126,-.016],
    [.504,.125,.116,-.017],[.512,.105,.096,-.012]]);
  band(1,silver,0,.514,0,.106,.009,.102);
  band(1,dark,0,.066,0,.169,.035,.133);
  band(1,silver,0,.066,.13,.044,.022,.01);
  band(1,rubber,0,.506,0,.099,.057,.097);
  // Domed ceramic shell. The faceplate follows the shell around to
  // the temples, tapering upward from the chin to the hinge on each side.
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
  // Tapered hydration shell with a recessed central channel and vented fins.
  panel(1,rubber,[[.102,.075,.025,0,-.111],[.148,.129,.05,0,-.135],[.32,.164,.061,0,-.149],
    [.428,.149,.057,0,-.147],[.482,.083,.024,0,-.142]]);
  panel(1,fabric,[[.122,.054,.023,0,-.139],[.188,.104,.048,0,-.166],
    [.37,.139,.051,0,-.181],[.439,.101,.039,0,-.177],[.468,.046,.016,0,-.169]]);
  for(let i=0;i<4;i++)band(1,strap,0,.171+i*.029,-.21-i*.003,.065+i*.003,.009,.012);
  band(1,lamp,0,.359,-.232,.006,.046,.005,.56);
  for(const side of [-1,1]){
    const j=side>0?3:9;
    oval(2,dark,side*.109,.134,-.018,.019,.054,.052);
    oval(2,silver,side*.122,.134,-.018,.009,.041,.04);
    oval(2,strap,side*.128,.134,-.018,.005,.033,.032);
    band(2,lamp,side*.133,.134,-.018,.002,.003,.015,.56);
    panel(1,sun,[[.194,.008,.012,side*.071,-.196],[.282,.044,.022,side*.076,-.21],
      [.367,.049,.023,side*.066,-.213],[.421,.039,.019,side*.052,-.199],[.447,.011,.012,side*.037,-.192]]);
    for(let i=0;i<3;i++)band(1,dark,side*(.078-i*.004),.33+i*.018,-.236,.027,.0035,.006);
    panel(1,dark,[[.068,.017,.016,side*.109,.091],[.242,.023,.017,side*.122,.099],
      [.39,.029,.02,side*.119,.105],[.465,.034,.032,side*.127,.078]]);
    panel(1,sun,[[.304,.037,.02,side*.072,.123],[.383,.082,.027,side*.091,.125],
      [.427,.086,.018,side*.097,.123],[.458,.044,.014,side*.098,.108]]);
    band(1,dark,side*.17,.08,0,.038,.052,.07);
    if(side===1){
      band(1,rubber,.087,.388,.151,.046,.023,.008);
      band(1,lamp,.088,.39,.16,.027,.005,.003,.56);
    }else{
      panel(1,strap,[[.103,.024,.018,-.09,.114],[.124,.059,.031,-.099,.111],
        [.221,.054,.031,-.106,.11],[.24,.046,.021,-.113,.104]]);
      band(1,silver,-.097,.191,.143,.013,.023,.005);
    }
    // Thigh and calf profiles taper into flexible boots.
    lathe(j,fabric,[[-.06,0,0],[-.033,.067,.083],[.045,.088,.10],[.145,.089,.102],
      [.236,.08,.095],[.33,.065,.079],[.39,.066,.074],[.44,.056,.06],[.465,0,0]]);
    band(j,strap,0,.21,0,.092,.016,.108);
    band(j,dark,side*.079,.205,0,.028,.077,.068);
    oval(j+1,dark,0,0,0,.068,.075,.077);
    panel(j+1,silver,[[-.05,.027,.012,0,-.064],[.005,.057,.023,0,-.074],
      [.067,.046,.021,0,-.071],[.112,.026,.009,0,-.069]]);
    panel(j+1,strap,[[.12,.047,.019,0,-.065],[.19,.043,.018,0,-.059],[.29,.02,.012,0,-.048]]);
    lathe(j+1,fabric,[[0,.058,.064],[.098,.067,.083,.015],[.164,.066,.081,.018],
      [.28,.048,.058],[.32,.052,.061],[.395,.044,.049],[.44,.04,.044]]);
    band(j+1,dark,0,.362,0,.061,.087,.073);
    for(let i=0;i<3;i++)band(j+1,strap,0,.338+.038*i,0,.062,.006,.075);
    band(j+1,sun,0,.303,0,.062,.011,.073);
    band(j+2,rubber,0,-.075,.051,.064,.016,.141);
    lathe(j+2,strap,[[-.064,.063,.139,.051],[-.028,.066,.14,.052],[.008,.062,.113,.029],
      [.046,.059,.078],[.095,.053,.06],[.1,0,0]]);
    oval(j+2,rubber,0,-.041,.145,.058,.032,.055);
    // Shoulder yoke, upper arm, cuff, gloves and fingers.
    oval(j+3,dark,0,.012,0,.073,.078,.077);
    lathe(j+3,shell,[[0,.071,.073],[.063,.07,.075],[.108,.066,.07],[.16,.066,.072,-.005],
      [.2,.06,.066,-.003],[.234,.052,.055],[.25,.055,.056],[.266,.047,.05],[.301,.044,.048]]);
    lathe(j+3,side===1?ivory:sun,[[-.079,0,0],[-.073,.035,.039],[-.054,.058,.064],
      [-.025,.071,.079],[.008,.074,.081],[.048,.068,.076],[.084,.055,.066],[.101,.035,.05]],side*.009);
    for(let i=0;i<3;i++)band(j+3,dark,side*(.083-i*.0015),.004+.012*i,0,.002,.002,.032-.006*i);
    band(j+3,strap,0,.118,0,.069,.009,.074);
    oval(j+4,dark,0,0,0,.053,.067,.055);
    for(let i=-1;i<=1;i++)band(j+4,fabric,0,.015*i,0,.053,.005,.056);
    oval(j+4,strap,0,.008,.039,.044,.056,.025);
    lathe(j+4,shell,[[.026,.046,.048],[.052,.053,.057],[.086,.055,.06],[.137,.05,.054],
      [.18,.042,.046],[.211,.039,.041],[.248,.036,.037]]);
    band(j+4,dark,0,.23,0,.043,.032,.047);
    band(j+4,silver,0,.21,0,.045,.005,.049);
    panel(j+4,side>0?sun:dark,[[.041,.009,.019,side*.042,0],[.077,.026,.048,side*.035,0],
      [.111,.024,.05,side*.035,0],[.173,.016,.036,side*.034,0],[.193,.01,.022,side*.031,0]]);
    if(side<0)band(j+4,lamp,-.055,.13,0,.005,.022,.006,.5);
    oval(j+5,dark,0,.048,0,.035,.077,.051);
    oval(j+5,strap,-side*.026,.055,-.042,.017,.044,.019);
    for(let i=0;i<4;i++)oval(j+5,rubber,-side*.009,.113,(i-1.5)*.022,.018,.046-.004*Math.abs(i-1),.012);
  }
  // Two overlapping skinning spans let the jacket turn continuously
  // from the belt through the lumbar and ribs to the shoulder yoke.
  for(let i=0;i<pos.length/3;i++){
    const j=i*4;
    if(joints[j]!==1)continue;
    const h=pos[i*3+1],lower=h<.215;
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
