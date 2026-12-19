// The game rig's joint layout: each bone's parent and its offset from it,
// in metres, turns all identity — the layout the crowd's characters and
// the swing bridge's synthetic shadow both build from.
export const tree={root:[null,0,0,0],hip:['root',0,.95,0],spine_01:['hip',0,.1,0],spine_02:['spine_01',0,.12,0],
  spine_03:['spine_02',0,.12,0],neck:['spine_03',0,.15,0],head:['neck',0,.08,0],head_end:['head',0,.2,0],
  jaw:['head',0,.02,.03],jaw_end:['jaw',0,-.05,.06]}
for(const [side,x] of [['l',1],['r',-1]]){
  const on=(name,parent,dx,dy,dz)=>{tree[name+'_'+side]=[tree[parent]?parent:parent+'_'+side,dx*x,dy,dz]}
  on('eye','head',.03,.08,.08);on('eye_end','eye',0,0,.02)
  on('mouth','head',.02,.02,.09)
  on('eyelid','head',.03,.09,.085);on('eyelid_end','eyelid',0,0,.01)
  on('eyebrow','head',.03,.11,.09)
  on('shoulder','spine_03',.03,.1,0);on('upperarm','shoulder',.13,0,0);on('lowerarm','upperarm',.27,0,0)
  on('hand','lowerarm',.25,0,0)
  ;['thumb','index','middle','ring','pinky'].forEach((finger,i)=>{
    on(finger+'_01','hand',.08,0,.04-.02*i);on(finger+'_02',finger+'_01',.03,0,0)
    on(finger+'_03',finger+'_02',.025,0,0);on(finger+'_end',finger+'_03',.02,0,0)
  })
  on('lowerarm_twist','lowerarm',.12,0,0);on('upperarm_twist','upperarm',.13,0,0)
  on('upperleg','hip',.09,-.05,0);on('lowerleg','upperleg',0,-.42,0);on('foot','lowerleg',0,-.42,0)
  on('ball','foot',0,-.06,.13);on('foot_end','ball',0,0,.07)
  on('lowerleg_twist','lowerleg',0,-.2,0);on('upperleg_twist','upperleg',0,-.2,0)
}

export const names=Object.keys(tree)
