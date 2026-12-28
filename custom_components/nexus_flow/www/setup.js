// Network editor. Never send a draft or an unconfirmed ping target to the backend.
const equipmentNames={switch:'Switch',ap:'Access point',equipment:'Other equipment',main:'Main Deco',deco:'Satellite Deco',router:'Gateway',client:'Client'}
let editKey='',setupRev=0,setupList=[],draftCfg,filterSetup=''
function setupPage(key=''){
    editKey=key
    setupRev=db.revision
    draftCfg=structuredClone(db.cfg)
    setupList=[...db.nodes].sort((a,b)=>Number(a.role==='client')-Number(b.role==='client'))
    const root=$('extra')
    root.innerHTML=heading('Network setup','Build the connections shown in Overview. Changes are shared across Home Assistant.', '<button class=accent onclick="setupPage(\'new\')">+ Equipment</button>')+
      '<div id=workspace><section id=rack><input id=findNode type=search aria-label="Find equipment or clients" placeholder="Find a name, IP or MAC" oninput="filterSetup=this.value;listSetup()"><div id=equipmentList></div></section><section id=editor></section></div>'
    $('findNode').value=filterSetup
    listSetup()
    if(!key){
        const links=db.nodes.filter(n=>n.parent)
        $('editor').innerHTML='<div class=tiles>'+tile('Equipment',db.nodes.filter(n=>n.role!=='client').length)+tile('Assigned ports',links.filter(n=>n.cable?.port_out).length)+'</div><h3>Connection schedule</h3><p>Choose a device to edit its incoming connection. For a client on port 4 of a switch, edit the client and select the switch as its uplink.</p>'+links.map(n=>{
            const parent=db.nodes.find(p=>p.id===n.parent),c=n.cable||{}
            return '<button class=connection onclick="setupPage(setupList['+setupList.indexOf(n)+'].id)"><strong>'+esc(parent?.name)+' '+esc(c.port_out)+' → '+esc(n.name)+' '+esc(c.port_in)+'</strong><small>'+esc([c.cable,n.medium,c.speed?c.speed+' Mbps':'',n.inferred?'Inferred':''].filter(Boolean).join(' · '))+'</small></button>'
        }).join('')
        return
    }
    const fresh=key==='new',n=db.nodes.find(d=>d.id===key)||{},d=draftCfg.devices[key]||{},manual=fresh||d.static,gateway=key==='gateway'
    const field=(k,label,example='',type='text',extra='')=>'<label>'+label+'<input name="'+k+'" type="'+type+'" '+extra+' value="'+esc(d[k])+'" placeholder="'+esc(example)+'"></label>'
    const sensor=(k,label)=>field(k,label,'Automatic','text','list="sensorNames"')
    const parents=db.nodes.filter(t=>t.role!=='client'&&t.id!==key&&!db.metrics.intel.deps[key]?.includes(t.id))
    const upstream=[['','Automatic'],['none','Unassigned'],...parents.map(t=>[t.id,t.name])]
    if(d.parent&&!upstream.some(([id])=>id===d.parent))upstream.push([d.parent,'Unavailable · '+d.parent])
    const allowed=Object.entries(equipmentNames).filter(([role])=>manual?['switch','ap','equipment'].includes(role):role!=='router')
    const selector=(k,label,items,v)=>'<label>'+label+'<select name="'+k+'">'+options(items,v??d[k])+'</select></label>'
    $('editor').innerHTML='<div class=between><h2>'+esc(fresh?'New equipment':n.name)+'</h2><button onclick="setupPage()">Cancel</button></div><form id=buildForm onsubmit="storeBuild(event)"><div class=fields>'+
      field('name','Display name',n.name||'Office switch','text','maxlength=90 '+(manual?'required':''))+
      (gateway?'':selector('role','Device type',manual?allowed:[['','Automatic'],...allowed],d.role||(manual?'switch':'')))+
      field('ip','Fixed IPv4 override',n.ip||'Optional')+field('mac','MAC override',n.mac||'Optional')+
      field('url','Management URL',n.url||'https://…','url')+sensor('tracker','Presence entity')+'</div>'+
      (gateway?'':'<h3>Incoming connection</h3><div class=fields>'+selector('parent','Connected to',upstream,d.parent??(fresh?'gateway':''))+selector('link','Medium',[['','Automatic'],['Ethernet','Ethernet'],['Fibre','Fibre'],['Wi-Fi','Wi-Fi']],d.link??(fresh?'Ethernet':''))+
       field('port_out','Port on upstream device','e.g. ether3')+field('port_in','Port on this device','e.g. LAN 1')+field('cable','Cable ID or description','e.g. C12 · Cat6')+field('speed','Capacity in Mbps','Auto','number','min=1 max=1000000')+'</div><p id=occupied></p>')+
      '<h3>Path monitoring</h3><label class=checkLine><input type=checkbox name=ping '+(d.ping?'checked':'')+'> Ping this fixed private IP every minute</label><small>Three ICMP requests from Home Assistant. A silent device may block ping. Leave off for changing addresses.</small><div class=fields>'+sensor('latency_sensor','Latency sensor · ms')+sensor('loss_sensor','Loss sensor · %')+'</div>'+
      '<details><summary>Port health and traffic</summary><div class=fields>'+selector('health_port','Dedicated router interface',[['','Automatic'],...Array.from(new Set([...Object.keys(db.metrics.ports||{}),d.health_port].filter(Boolean))).map(x=>[x,x])])+sensor('down_sensor','Download rate')+sensor('up_sensor','Upload rate')+'</div><label><input type=checkbox name=critical '+(d.critical?'checked':'')+'> Critical device</label></details>'+
      '<datalist id=sensorNames>'+cat.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('')+'</datalist><div id=buildMsg role=alert></div><div class=between><button class=accent>Save network</button>'+(fresh?'':'<button type=button onclick="storeBuild(event,true)">'+(manual?'Remove equipment':'Reset overrides')+'</button>')+'</div></form>'
    if(!gateway){
        const parent=$('buildForm').elements.parent
        parent.onchange=()=>{
            const occupied=Object.entries(draftCfg.devices).filter(([id,v])=>id!==key&&parent.value&&v.parent===parent.value&&v.port_out).map(([,v])=>v.port_out)
            $('occupied').textContent=occupied.length?'Ports already assigned · '+occupied.join(', '):'For a physical port, select a specific upstream device.'
        }
        parent.onchange()
    }
    if(innerWidth<740)$('editor').scrollIntoView({block:'start'})
}
function listSetup(){
    $('equipmentList').innerHTML=setupList.map((n,i)=>{
        if(![n.name,n.ip,n.mac,n.kind,n.role].join(' ').toLowerCase().includes(filterSetup.toLowerCase()))return ''
        return '<button class="connection '+(editKey===n.id?'active':'')+'" onclick="setupPage(setupList['+i+'].id)"><strong>'+esc(n.name)+'</strong><small>'+esc([n.kind||equipmentNames[n.role],n.ip,n.status].filter(Boolean).join(' · '))+'</small></button>'
    }).join('')||'<p>No devices match.</p>'
}
async function storeBuild(event,remove=false){
    event.preventDefault()
    const c=structuredClone(draftCfg),key=editKey==='new'?'static.'+Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'):editKey
    const d=c.devices[key]||{},form=$('buildForm'),fields=new FormData(form)
    if(remove){
        if(d.static&&Object.values(c.devices).some(v=>v.parent===key))return $('buildMsg').textContent='Reassign downstream connections before removing this device.'
        if(!confirm(d.static?'Remove this equipment from the saved network?':'Reset this device to automatic settings?'))return
        delete c.devices[key]
    }else{
        if(editKey==='new')d.static=true
        for(const [field,value] of fields){
            if(value.trim())d[field]=field==='speed'?Number(value):value.trim()
            else delete d[field]
        }
        for(const k of ['critical','ping'])d[k]=fields.has(k)
        if(d.link==='Wi-Fi'&&(d.port_in||d.port_out||d.cable))return $('buildMsg').textContent='Clear physical ports and cable details for Wi-Fi.'
        c.devices[key]=d
    }
    if(await save(c,setupRev)){filterSetup='';setupPage();$('extra').scrollIntoView({block:'start'})}
}
function focusPanel(n){
    const p=n.probe||{},c=n.cable||{}
    const parent=db.nodes.find(x=>x.id===n.parent)
    const path=[parent?.name,c.port_out?' · '+c.port_out:'','→',n.name,c.port_in?' · '+c.port_in:''].filter(Boolean).join(' ')
    const details=Object.entries(n.hive||{}).map(([field,r])=>'<div class=sourceRow><b>'+esc(field)+' · '+esc(r.value)+'</b><small>'+esc(r.source)+(r.ts?' · '+stamp(r.ts):'')+'</small>'+r.other.map(([id,value,t])=>'<small>Alternative · '+esc(id)+' · '+esc(value)+(t?' · '+stamp(t):'')+'</small>').join('')+'</div>').join('')
    const r=n.role==='isp'?db.metrics.latency:p.latency==null?null:[p.latency,'ms']
    const l=n.role==='isp'?db.metrics.loss:p.loss==null?null:[p.loss,'%']
    $('quick').innerHTML='<div class=tiles>'+tile('Latency',fmt(r))+tile('Packet loss',fmt(l))+'</div><small>'+esc(n.role==='isp'?'WAN sensors':p.error||[p.latency_source,p.loss_source].filter(Boolean).join(' · ')||'Enable ping or map sensors in Setup')+(p.ts?' · '+stamp(p.ts):'')+'</small>'+
      (parent?'<p>'+esc(path)+'<br><small>'+esc([n.link,c.cable,c.speed?c.speed+' Mbps':''].filter(Boolean).join(' · '))+'</small></p>':'')
    $('sourceInfo').innerHTML=details||'<p>No competing readings available.</p>'
}
function focusFrame(){
    const n=nodes[chosen]
    if(!n||n.id!==openId)return false
    const old=[F,panX,panY]
    F=Math.min(W/108,H/110)*clamp(scale,.65,1.65)
    panX=0;panY=-H*(n.asset===12?.15:.075)
    ctx.clearRect(0,0,W,H);hits=[];edges=[]
    renderNode([0,0,0],chosen,n.status==='Offline')
    ctx.fillStyle='#ddf7ff';ctx.textAlign='center';ctx.font='600 17px system-ui'
    ctx.fillText(n.name,W/2,H-32,W-24)
    ctx.font='13px system-ui';ctx.fillStyle='#9fb6d0'
    ctx.fillText([n.status,n.medium,n.ip].filter(Boolean).join('   ·   '),W/2,H-10,W-16)
    ;[F,panX,panY]=old
    return true
}
