// Setup has its own camera and hit testing. It shares the Overview model renderer.
const studio={clients:false,observer:null}
function studioReset(){
    studio.observer?.disconnect()
    Object.assign(studio,{mode:'Select',placed:{},dirty:false,changed:false,drag:null,turn:-.24,tilt:.73,zoom:1,dx:0,dy:0,points:[],lines:[],undo:[]})
}
studioReset()
function departStudio(){
    if((studio.dirty||studio.changed)&&!confirm('Discard unsaved setup changes?'))return false
    studioReset()
    return true
}
function studioSelect(id,wire=false){
    if(id===editKey&&!wire)return
    if(studio.changed&&!confirm('Discard the current device edits?'))return
    if(studio.dirty){studioHint('Save or undo the layout before selecting another device.');return}
    if(setupList.find(n=>n.id===id)?.role==='client')studio.clients=true
    if(wire&&id==='gateway'){studioHint('Start with the downstream device, then choose its uplink.');return}
    studio.mode=wire?'Connect':'Select'
    setupPage(id)
}
function studioHint(text){$('studioHint').textContent=text}
function setTool(mode){
    studio.mode=mode
    document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===mode))
    studioHint(({Select:'Tap a device or cable to edit. Drag empty space to orbit.',Move:'Drag a device to reposition it. Drag empty space to pan.',Connect:editKey?'Choose the upstream device for the highlighted node.':'Tap a device, then its uplink. Or drag between them.'})[mode])
    drawStudio()
}
function mountStudio(){
    studio.observer?.disconnect()
    studio.changed=false
    studio.drag=null
    studio.placed=structuredClone(draftCfg.positions||{})
    studio.undo=[]
    studio.dirty=false
    $('extra').innerHTML=heading('Network setup','3D workspace · '+setupList.filter(n=>n.role!=='client').length+' network devices','<div class=studioTools><button onclick="switchTab(&quot;Settings&quot;)">Settings</button><button class=accent onclick="studioSelect(\'new\')">+ Equipment</button></div>')+
      '<div id=work3><div id=stageBox><div class=studioTools>'+['Select','Move','Connect'].map(m=>'<button data-tool="'+m+'" onclick="setTool(this.dataset.tool)">'+m+'</button>').join('')+
      '<button id=clientLayer onclick="studioClients()">Clients</button></div><div id=stage><canvas id=world aria-label="Interactive network editor. Use the device list for keyboard editing."></canvas><div id=cam><button aria-label="Zoom out" onclick="magnify(.8)">−</button><button onclick="homeStudio()">Fit</button><button aria-label="Zoom in" onclick="magnify(1.25)">+</button></div></div>'+
      '<div id=studioHint role=status></div><div class=studioTools><button id=undoPos onclick="undoPosition()">Undo</button><button onclick="clearPositions()">Auto layout</button><button id=commitPos class=accent onclick="commitPosition()">Save layout</button></div></div>'+
      '<section id=editor></section></div>'
    if(!editKey){
        $('editor').innerHTML=readerSummary()+'<h3>Find a device</h3><input id=findNode type=search placeholder="Name, IP or MAC" oninput="filterSetup=this.value;listSetup()"><div id=equipmentList></div>'+entityChooser()
        $('findNode').value=filterSetup;listSetup()
    }
    const canvas=$('world')
    canvas.onpointerdown=beginStudio
    canvas.onpointermove=dragStudio
    canvas.onpointerup=endStudio
    canvas.onpointercancel=()=>{studio.drag=null;drawStudio()}
    canvas.onwheel=e=>{e.preventDefault();magnify(e.deltaY>0?.89:1.12)}
    studio.observer=new ResizeObserver(drawStudio)
    studio.observer.observe(canvas)
    setTool(studio.mode)
}
function hookStudioForm(n,d,fresh,gateway){
    const form=$('buildForm'),fields=form.elements
    if(!fresh&&!d.static){
        form.querySelector('.fields').insertAdjacentHTML('beforeend','<label>3D model<select name=asset>'+options([['','Automatic'],...['Router','Deco','Computer','Phone','TV','Streaming box','Tablet','Server','Camera','Console','Printer','Smart home','Switch','Access point','Desktop','Speaker','Generic'].map((x,i)=>[String(i),x])],String(d.asset??''))+'</select><small>'+esc([n.kind,n.confidence,n.model_reason].filter(Boolean).join(' · '))+'</small></label>')
    }
    if(fresh)studioHint('Name the new device, then choose its uplink. Drag in Move mode to place it.')
    if(!gateway){
        fields.parent.closest('.fields').insertAdjacentHTML('beforebegin','<button type=button id=chooseParent onclick="setTool(\'Connect\');$(\'stageBox\').scrollIntoView({block:\'nearest\'})">Pick uplink on map</button>')
        fields.parent.onchange()
    }
    form.oninput=()=>{studio.changed=true;drawStudio()}
    form.onchange=()=>{studio.changed=true;drawStudio()}
    if(fresh)studio.changed=true
    drawStudio()
}
function studioClients(){
    if(editKey&&setupList.find(n=>n.id===editKey)?.role==='client')return studioHint('Finish editing this client before hiding clients.')
    studio.clients=!studio.clients;homeStudio()
}
function magnify(m){studio.zoom=clamp(studio.zoom*m,.3,6);drawStudio()}
function homeStudio(){Object.assign(studio,{turn:-.24,tilt:.73,zoom:1,dx:0,dy:0});drawStudio()}
function rememberPosition(){
    studio.undo.push(structuredClone(studio.placed))
    if(studio.undo.length>25)studio.undo.shift()
    studio.dirty=true
}
function clearPositions(){rememberPosition();studio.placed={};homeStudio()}
function undoPosition(){
    if(!studio.undo.length)return
    studio.placed=studio.undo.pop()
    studio.dirty=JSON.stringify(studio.placed)!==JSON.stringify(draftCfg.positions||{})
    drawStudio()
}
async function commitPosition(){
    if(editKey)return studioHint('Use Save network to save the connection and positions together.')
    if(await save({...draftCfg,positions:studio.placed},setupRev)){
        studioReset();setupPage();studioHint('Layout saved. Overview arranges the connected paths automatically.')
    }
}
function sceneNodes(){
    const list=setupList.filter(n=>studio.clients||n.role!=='client').map(n=>({...n}))
    if(editKey==='new')list.push({id:'new',role:'switch',name:'New switch',asset:12,status:'Unknown'})
    const active=list.find(n=>n.id===editKey),f=$('buildForm')?.elements
    if(active&&f){
        const role=f.role?.value||active.role
        active.name=f.name.value.trim()||active.name
        active.asset=f.asset?.value?Number(f.asset.value):({switch:12,ap:13,equipment:0,main:1,deco:1})[role]??active.asset
        active.parent=f.parent?.value==='none'?'':f.parent?.value||active.parent
        active.medium=f.link?.value||active.medium
        active.cable={port_out:f.port_out?.value,port_in:f.port_in?.value,cable:f.cable?.value}
    }
    return list
}
function layoutStudio(list){
    const lookup=new Map(list.map(n=>[n.id,n])),levels=new Map(),layout={}
    for(const n of list){
        let parent=lookup.get(n.parent),depth=0
        while(parent&&depth<=list.length){depth++;parent=lookup.get(parent.parent)}
        const level=n.role==='client'?10000+depth:depth
        if(!levels.has(level))levels.set(level,[])
        levels.get(level).push(n)
    }
    let z=0
    const cols=$('world').clientWidth<560?3:5
    for(const [,group] of [...levels].sort((a,b)=>a[0]-b[0])){
        for(let i=0;i<group.length;i+=cols){
            const row=group.slice(i,i+cols)
            row.forEach((n,j)=>{layout[n.id]=[(j-(row.length-1)/2)*158,z]})
            z+=178
        }
    }
    return Object.fromEntries(list.map(n=>[n.id,studio.placed[n.id]||layout[n.id]]))
}
function drawStudio(){
    const cv=$('world')
    if(!cv||tab!=='Setup')return
    const w=cv.clientWidth,h=cv.clientHeight,d=Math.min(2,devicePixelRatio),s=studio
    if(!w||!h)return
    const g=cv.getContext('2d')
    if(cv.width!==Math.round(w*d)||cv.height!==Math.round(h*d)){cv.width=Math.round(w*d);cv.height=Math.round(h*d)}
    g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h)
    const list=sceneNodes(),positions=layoutStudio(list),icons=list.map(n=>n.asset)
    const c=cos(s.turn),a=sin(s.turn),b=sin(s.tilt),e=cos(s.tilt)
    const rotate=([x,z])=>[x*c-z*a,(x*a+z*c)*b]
    const xy=Object.values(positions).map(rotate),xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1])
    const minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys)
    if(!s.drag?.camera||!s.camera)s.camera={scale:Math.min(1.85,(w-35)/(maxX-minX+112),(h-64)/(maxY-minY+115))*s.zoom,x:(maxX+minX)/2,y:(maxY+minY)/2}
    const {scale:k,x:ox,y:oy}=s.camera
    const project=([x,y,z])=>[w/2+s.dx+k*(x*c-z*a-ox),h/2-10+s.dy+k*((x*a+z*c)*b-y*e-oy),(x*a+z*c)*e+y*b,k]
    s.points=list.map((n,i)=>{const [x,z]=positions[n.id];const [u,v,t]=project([x,0,z]);return {n,i,x,z,u,v,t}})
    s.lines=[]
    const points=new Map(s.points.map(p=>[p.n.id,p]))
    const r=60*Math.ceil((Math.max(w,h)+Math.abs(s.dx)+Math.abs(s.dy))/k/60)
    const mx=Math.round((ox*c+oy*a/b)/60)*60,mz=Math.round((oy*c/b-ox*a)/60)*60
    for(let j=-r;j<=r;j+=60*Math.max(1,Math.ceil(r/4200))){
        paintPath(g,[project([mx+j,-10,mz-r]),project([mx+j,-10,mz+r])],null,'#25466388',.7)
        paintPath(g,[project([mx-r,-10,mz+j]),project([mx+r,-10,mz+j])],null,'#25466388',.7)
    }
    for(const p of s.points){
        const q=points.get(p.n.parent)
        if(!q)continue
        const active=p.n.id===editKey,col=active?'#ffd889':p.n.medium==='Wi-Fi'?'#83b8ff':p.n.inferred?'#ac98ed':aqua
        const line=[[p.u,p.v],[q.u,q.v]]
        paintPath(g,line,null,col+'23',active?10:6)
        g.setLineDash(p.n.medium==='Wi-Fi'?[6,5]:p.n.inferred?[2,5]:[])
        paintPath(g,line,null,col,active?3:1.8);g.setLineDash([])
        s.lines.push({p,q})
        if(active){
            const cable=p.n.cable||{}
            const label=[cable.port_out,cable.port_in].filter(Boolean).join(' → ')||p.n.medium||'Uplink'
            studioLabel(g,label,(p.u+q.u)/2,(p.v+q.v)/2,col,120)
        }
    }
    const target=list.findIndex(n=>n.id===editKey)
    const sorted=[...s.points].sort((p,q)=>p.t-q.t)
    for(const p of sorted){
        g.save()
        paintModel([p.x,0,p.z],p.i,p.n.status==='Offline',g,project,list,icons,target,s.turn,s.tilt,[])
        g.restore()
    }
    const active=points.get(editKey)
    for(const p of sorted){
        const width=Math.min(w-8,Math.max(70,Math.min(152,k*145)))
        const y=p.v+Math.max(22,k*32+10)
        p.label=studioLabel(g,p.n.name,clamp(p.u,width/2+3,w-width/2-3),y,p===active?'#ffdb89':p.n.status==='Offline'?red:'#bbd9ee',width)
    }
    if(s.mode==='Connect'&&s.drag?.node&&s.drag.cursor){
        const p=s.drag.node
        g.setLineDash([5,4]);paintPath(g,[[p.u,p.v],s.drag.cursor],null,'#ffdc88',3);g.setLineDash([])
    }
    $('clientLayer').classList.toggle('active',s.clients)
    $('undoPos').disabled=!s.undo.length
    $('commitPos').hidden=!!editKey
    $('commitPos').disabled=!s.dirty
    $('studioHint').title=active?.n.name||''
}
function studioLabel(g,text,x,y,color,width){
    g.font='600 12px system-ui';g.textAlign='center';g.textBaseline='middle'
    let str=String(text)
    while(str.length>2&&g.measureText(str).width>width-15)str=str.slice(0,-2)+'…'
    const w=Math.min(width,g.measureText(str).width+15)
    g.fillStyle='#081729f5';g.strokeStyle=color+'88';g.lineWidth=1
    g.beginPath();g.roundRect(x-w/2,y-12,w,24,9);g.fill();g.stroke()
    g.fillStyle=color;g.fillText(str,x,y)
    return [x,y,w]
}
function underPointer(x,y){
    return studio.points.filter(p=>Math.hypot(x-p.u,y-p.v+12*studio.camera.scale)<Math.max(20,33*studio.camera.scale)||Math.abs(x-p.label[0])<p.label[2]/2&&Math.abs(y-p.label[1])<14).sort((p,q)=>Math.hypot(p.u-x,p.v-y)-Math.hypot(q.u-x,q.v-y))[0]
}
function beginStudio(ev){
    if(studio.drag)return
    ev.currentTarget.setPointerCapture(ev.pointerId)
    const x=ev.offsetX,y=ev.offsetY,node=underPointer(x,y)
    studio.drag={id:ev.pointerId,x,y,node,turn:studio.turn,tilt:studio.tilt,dx:studio.dx,dy:studio.dy,camera:studio.mode==='Move'}
}
function dragStudio(ev){
    const s=studio,t=s.drag
    if(!t||ev.pointerId!==t.id)return
    const x=ev.offsetX-t.x,y=ev.offsetY-t.y
    if(!t.moved&&Math.hypot(x,y)<5)return
    t.moved=true
    if(s.mode==='Move'&&t.node){
        if(!t.saved){rememberPosition();t.saved=true}
        const c=cos(s.turn),a=sin(s.turn),v=y/sin(s.tilt)
        s.placed[t.node.n.id]=[t.node.x+(x*c+v*a)/s.camera.scale,t.node.z+(v*c-x*a)/s.camera.scale].map(n=>clamp(Math.round(n/5)*5,-20000,20000))
    }else if(s.mode==='Move'){s.dx=t.dx+x;s.dy=t.dy+y}
    else if(s.mode==='Connect'&&t.node)t.cursor=[ev.offsetX,ev.offsetY]
    else{s.turn=t.turn+x*.008;s.tilt=clamp(t.tilt+y*.007,.26,1.39)}
    drawStudio()
}
function endStudio(ev){
    const s=studio,t=s.drag
    if(!t||t.id!==ev.pointerId)return
    s.drag=null
    const x=ev.offsetX,y=ev.offsetY,p=underPointer(x,y)
    if(s.mode==='Connect'){
        if(t.node&&t.moved&&p&&p.n.id!==t.node.n.id){
            if(t.node.n.id!==editKey)studioSelect(t.node.n.id,true)
            if(editKey===t.node.n.id)attachParent(p.n)
        }else if(p&&!t.moved){
            if(!editKey)studioSelect(p.n.id,true)
            else attachParent(p.n)
        }
    }else if(!t.moved){
        if(p)studioSelect(p.n.id)
        else for(const {p,q} of s.lines){
            const u=q.u-p.u,v=q.v-p.v,j=clamp(((x-p.u)*u+(y-p.v)*v)/(u*u+v*v||1),0,1)
            if(Math.hypot(x-p.u-u*j,y-p.v-v*j)<11){studioSelect(p.n.id);break}
        }
    }
    drawStudio()
}
function attachParent(n){
    const f=$('buildForm')?.elements
    if(!f?.parent||![...f.parent.options].some(o=>o.value===n.id)){
        studioHint('Choose an upstream device outside this branch.')
        return
    }
    if(f.parent.value!==n.id)f.port_out.value=''
    f.parent.value=n.id;f.parent.onchange()
    studio.changed=true
    setTool('Select')
    studioHint('Uplink selected · '+n.name+'. Check the ports and save the network.')
}

function entityChooser(){
    const missing=Object.keys(db.cfg.devices).filter(id=>!db.nodes.some(n=>n.id===id))
    const ids=[...new Set([...missing,...cat.map(r=>r[0]).filter(id=>!db.nodes.some(n=>n.id===id))])]
    return '<details><summary>Link or restore an entity</summary><input id=source list=unlinked placeholder="Home Assistant entity ID"><datalist id=unlinked>'+ids.map(id=>'<option value="'+esc(id)+'"></option>').join('')+'</datalist><button onclick="linkEntity()">Edit in setup</button></details>'
}
function linkEntity(){
    const id=$('source').value.trim()
    if(!valid(id)&&!Object.hasOwn(db.cfg.devices,id))return alert('Choose an entity from the list.')
    studioSelect(id)
}
