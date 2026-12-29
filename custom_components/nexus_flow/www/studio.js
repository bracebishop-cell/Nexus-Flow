const modelNames=["Router", "Deco S4 / E4", "Laptop", "Phone", "TV", "Streaming box", "Tablet", "Server", "Camera", "Console", "Printer", "Smart home", "Switch", "Access point", "Desktop", "Speaker", "Generic", "MikroTik hAP ax\u00b3", "Outdoor AP", "Huawei 5G CPE", "PoE switch", "NVR / DVR", "Fibre ONT", "NAS", "UPS", "Solar inverter", "Dome camera", "Video doorbell", "Mini PC", "IoT board", "Server rack", "Wireless bridge", "MacBook Pro", "iPhone", "Galaxy phone", "ESP32 DevKit", "Bullet camera", "1U rack server", "MikroTik CRS", "Wall inverter"]
// Setup has its own camera and hit testing. It shares the Overview model renderer.
const studio={clients:false,observer:null}
function studioReset(){
    studio.observer?.disconnect()
    Object.assign(studio,{mode:'Select',placed:{},dirty:false,changed:false,drag:null,lastWidth:null,turn:-.24,tilt:.73,zoom:1,dx:0,dy:0,points:[],lines:[],undo:[]})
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
    studio.reveal=id
    setupPage(id)
}
function studioHint(text){$('studioHint').textContent=text}
function setTool(mode){
    studio.mode=mode
    document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===mode))
    studioHint(({Select:'Tap a device or cable. Swipe up to browse, sideways to rotate models.',Move:'Drag to reorder siblings. Branches stay together to prevent crossings.',Connect:editKey?'Choose the upstream device for the highlighted node.':'Tap a device, then its uplink. Or drag between them.'})[mode])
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
      '<button id=clientLayer onclick="studioClients()">Clients</button></div><div id=stage><canvas id=world aria-label="Interactive network editor. Use the device list for keyboard editing."></canvas><div id=cam><button aria-label="Zoom out" onclick="magnify(.8)">−</button><button onclick="homeStudio()">Reset</button><button aria-label="Zoom in" onclick="magnify(1.25)">+</button></div></div>'+
      '<div id=studioHint role=status></div><div class=studioTools><button id=undoPos onclick="undoPosition()">Undo</button><button onclick="clearPositions()">Auto layout</button><button id=commitPos class=accent onclick="commitPosition()">Save layout</button></div></div>'+
      '<section id=editor></section></div>'
    if(!editKey){
        $('editor').innerHTML='<h3>Find a device</h3><input id=findNode type=search placeholder="Name, IP or MAC" oninput="filterSetup=this.value;listSetup()"><div id=equipmentList></div>'+entityChooser()
        $('findNode').value=filterSetup;listSetup()
    }
    const canvas=$('world')
    canvas.onpointerdown=beginStudio
    canvas.onpointermove=dragStudio
    canvas.onpointerup=endStudio
    canvas.onpointercancel=()=>{studio.drag=null;drawStudio()}
    canvas.onwheel=e=>{
        if(e.ctrlKey){e.preventDefault();magnify(e.deltaY>0?.89:1.12);return}
        const before=studio.dy
        studio.dy-=e.deltaY;drawStudio()
        if(before!==studio.dy)e.preventDefault()
    }
    studio.observer=new ResizeObserver(drawStudio)
    studio.observer.observe(canvas)
    setTool(studio.mode)
}
function hookStudioForm(n,d,fresh,gateway){
    const form=$('buildForm'),fields=form.elements
    const automatic=()=>fields.role?.value===n.role&&d.asset==null?n.asset:({switch:12,ap:13,equipment:16,main:1,deco:1,client:16}[fields.role?.value]??n.asset??16)
    const model=()=>Number(fields.asset.value||automatic())
    form.querySelector('.fields').insertAdjacentHTML('beforeend','<label>Device type &amp; 3D model<select name=asset>'+options([['','Auto · '+(modelNames[n.asset]||(fresh?'Switch':'Generic'))],...modelNames.map((x,i)=>[String(i),x])],String(d.asset??''))+'</select><small>'+esc([n.confidence,n.model_reason].filter(Boolean).join(' · '))+'</small></label><canvas id=preview width=280 height=160 style="height:100px;width:175px;justify-self:center"></canvas>')
    function preview(){
        const g=$('preview').getContext('2d')
        g.clearRect(0,0,280,160)
        paintModel([0,0,0],0,false,g,([x,y,z])=>[140+1.6*x+.72*z,107-.4*x+.89*z-y*1.45,z-.45*x+y*.6,1.8],[{}],[model()],-1,-0.42,.6,[])
        fields.asset.options[0].textContent='Auto · '+(modelNames[automatic()])
    }
    preview()
    if(fresh){
        let autoRole=true
        fields.role.addEventListener('change',()=>{autoRole=false})
        fields.asset.addEventListener('change',()=>{
            if(!fields.asset.value||!autoRole)return
            const type=Number(fields.asset.value)
            fields.role.value=[12,20,38].includes(type)?'switch':[1,13,18,19,31].includes(type)?'ap':'equipment'
            drawStudio()
        })
    }
    form.addEventListener('change',preview)
    if(fresh)studioHint('Name the new device, then choose its uplink. Move reorders sibling devices.')
    if(!gateway){
        fields.parent.closest('.fields').insertAdjacentHTML('beforebegin','<button type=button id=chooseParent onclick="setTool(\'Connect\');$(\'stageBox\').scrollIntoView({block:\'nearest\'})">Pick uplink on map</button>')
        fields.parent.onchange()
    }
    form.oninput=()=>{studio.changed=true;drawStudio()}
    form.onchange=()=>{studio.changed=true;drawStudio()}
    if(fresh){studio.changed=true;studio.reveal='new'}
    drawStudio()
}
function studioClients(){
    if(editKey&&setupList.find(n=>n.id===editKey)?.role==='client')return studioHint('Finish editing this client before hiding clients.')
    studio.clients=!studio.clients;homeStudio()
}
function magnify(m){studio.zoom=clamp(studio.zoom*m,.92,1.6);drawStudio()}
function homeStudio(){Object.assign(studio,{lastWidth:null,turn:-.24,tilt:.73,zoom:1,dx:0,dy:0});drawStudio()}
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
        active.asset=f.asset?.value?Number(f.asset.value):role===active.role?active.asset:({switch:12,ap:13,equipment:16,main:1,deco:1})[role]??active.asset
        active.parent=f.parent?.value==='none'?'':f.parent?.value||active.parent
        active.medium=f.link?.value||active.medium
        active.cable={port_out:f.port_out?.value,port_in:f.port_in?.value,cable:f.cable?.value}
    }
    return list
}
function drawStudio(){
    const cv=$('world')
    if(!cv||tab!=='Setup')return
    const w=cv.clientWidth,h=cv.clientHeight,d=Math.min(2,devicePixelRatio),s=studio
    if(!w||!h)return
    const g=cv.getContext('2d')
    if(cv.width!==Math.round(w*d)||cv.height!==Math.round(h*d)){cv.width=Math.round(w*d);cv.height=Math.round(h*d)}
    g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h)
    const list=sceneNodes(),icons=list.map(n=>n.asset)
    const plan=wireLayout(list,s.placed,w,h,s.zoom),k=plan.scale
    s.camera=plan
    if(plan.compact&&s.lastWidth!==plan.width)s.dx=w-plan.width
    s.lastWidth=plan.width
    if(s.reveal){
        const p=plan.order.find(p=>p.n.id===s.reveal)
        if(p){s.dy=h/2-p.v;s.dx=w/2-p.u}
        s.reveal=''
    }
    s.dx=clamp(s.dx,w-plan.width,0);s.dy=clamp(s.dy,h-plan.height,0)
    const c=cos(s.turn),a=sin(s.turn),b=sin(s.tilt),e=cos(s.tilt)
    const grid=34*s.zoom
    for(let y=s.dy%grid;y<h;y+=grid)paintPath(g,[[0,y],[w,y]],null,'#21405a88',.7)
    for(let x=s.dx%grid-h;x<w+h;x+=grid)paintPath(g,[[x,0],[x-h*a,h]],null,'#21405a88',.7)
    s.points=plan.order
    for(const p of s.points){
        p.u+=s.dx;p.v+=s.dy;p.labelX+=s.dx;p.labelY+=s.dy
        p.label=[p.labelX,p.labelY,p.labelWidth]
    }
    s.lines=plan.lines
    for(const edge of s.lines){
        const p=edge.p,n=p.n
        edge.path=edge.path.map(([x,y])=>[x+s.dx,y+s.dy])
        const active=n.id===editKey,col=active?'#ffd889':n.health?.grade==='Down'?red:n.inferred?'#ac98ed':n.medium==='Wi-Fi'?'#83b8ff':aqua
        g.setLineDash(n.inferred?[3,4]:n.medium==='Wi-Fi'?[6,4]:[])
        paintPath(g,edge.path,null,col,active?3:1.7)
        g.setLineDash([])
        for(const end of [edge.path[0],edge.path.at(-1)])paintDot(g,end,2.6,col)
    }
    const target=list.findIndex(n=>n.id===editKey)
    for(const p of s.points){
        if(p.v<-110||p.v>h+110)continue
        const project=([x,y,z])=>[p.u+k*(x*c-z*a),p.v+k*((x*a+z*c)*b-y*e),(x*a+z*c)*e+y*b,k]
        g.save()
        paintModel([0,0,0],p.i,p.n.status==='Offline',g,project,list,icons,target,s.turn,s.tilt,[])
        g.restore()
        const color=p.i===target?'#ffdb89':p.n.status==='Offline'?red:'#bbd9ee'
        if(plan.compact){
            const left=p.labelX-p.labelWidth/2
            g.textAlign='left';g.textBaseline='middle';g.fillStyle=color;g.font='600 13px system-ui'
            g.fillText(p.n.name,left,p.labelY,p.labelWidth)
            const cable=p.n.cable||{}
            g.font='11px system-ui';g.fillStyle='#91abc2'
            g.fillText([p.n.kind||equipmentNames[p.n.role],cable.port_out,cable.port_in,p.n.inferred?'Inferred':p.n.medium].filter(Boolean).join(' · '),left,p.labelY+19,p.labelWidth)
        }else p.label=studioLabel(g,p.n.name,p.labelX,p.labelY,color,p.labelWidth)
    }
    if(s.mode==='Connect'&&s.drag?.node&&s.drag.cursor){
        const p=s.drag.node
        g.setLineDash([5,4]);paintPath(g,[[p.u,p.v],s.drag.cursor],null,'#ffdc88',3);g.setLineDash([])
    }
    if(plan.height>h){
        const len=Math.max(14,h*h/plan.height)
        g.fillStyle='#67d9c8';g.fillRect(w-4,-s.dy*(h-len)/(plan.height-h),3,len)
    }
    $('clientLayer').classList.toggle('active',s.clients)
    $('undoPos').disabled=!s.undo.length
    $('commitPos').hidden=!!editKey
    $('commitPos').disabled=!s.dirty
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
    return studio.points.filter(p=>Math.hypot(x-p.u,y-p.v+12*studio.camera.scale)<Math.max(20,33*studio.camera.scale)||Math.abs(x-p.label[0])<p.label[2]/2&&Math.abs(y-p.label[1])<(studio.camera.compact?26:14)).sort((p,q)=>Math.hypot(p.u-x,p.v-y)-Math.hypot(q.u-x,q.v-y))[0]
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

        const p=s.points.find(p=>p.n.id===t.node.n.id)
        const siblings=s.points.filter(q=>q.parent===p.parent)
        const axis=s.camera.compact?'v':'u',at=axis==='v'?ev.offsetY:ev.offsetX
        const nearest=siblings.reduce((a,b)=>Math.abs(a[axis]-at)<Math.abs(b[axis]-at)?a:b)
        if(nearest!==p){
            if(!t.saved){rememberPosition();t.saved=true}
            const to=siblings.indexOf(nearest)
            siblings.splice(siblings.indexOf(p),1);siblings.splice(to,0,p)
            siblings.forEach((q,i)=>s.placed[q.n.id]=[i,0])
        }
    }else if(s.mode==='Connect'&&t.node)t.cursor=[ev.offsetX,ev.offsetY]
    else{
        s.dy=t.dy+y
        if(s.camera.width>ev.currentTarget.clientWidth)s.dx=t.dx+x
        else s.turn=t.turn+x*.008
    }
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
        else{
            let best=10,hit
            for(const edge of s.lines){
                const distance=wireDistance(x,y,edge.path)
                if(distance<best){hit=edge.p;best=distance}
            }
            if(hit)studioSelect(hit.n.id)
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
