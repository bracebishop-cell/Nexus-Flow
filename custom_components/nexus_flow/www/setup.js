// Network editor. Never send a draft or an unconfirmed ping target to the backend.
const equipmentNames={switch:'Switch / PoE',ap:'Access point / bridge',equipment:'Other equipment / appliance',ignore:'Hide device',main:'Main Deco',deco:'Satellite Deco',router:'Gateway',client:'Client'}
let editKey='',setupRev=0,setupList=[],draftCfg,filterSetup=''
function setupPage(key=''){
    editKey=key
    setupRev=db.revision
    draftCfg=structuredClone(db.cfg)
    setupList=[...db.nodes].sort((a,b)=>Number(a.role==='client')-Number(b.role==='client'))
    mountStudio()
    if(!key)return
    const fresh=key==='new',n=db.nodes.find(d=>d.id===key)||{},d=draftCfg.devices[key]||{},manual=fresh||d.static,gateway=key==='gateway'
    const field=(k,label,example='',type='text',extra='')=>'<label>'+label+'<input name="'+k+'" type="'+type+'" '+extra+' value="'+esc(d[k])+'" placeholder="'+esc(example)+'"></label>'
    const sensor=(k,label)=>field(k,label,'Optional entity ID','text','list="sensorNames"')
    const parents=db.nodes.filter(t=>t.role!=='client'&&t.id!==key&&!db.metrics.intel.deps[key]?.includes(t.id))
    const upstream=[['','Automatic'],['none','Unassigned'],...parents.map(t=>[t.id,t.name])]
    if(d.parent&&!upstream.some(([id])=>id===d.parent))upstream.push([d.parent,'Unavailable · '+d.parent])
    const allowed=Object.entries(equipmentNames).filter(([role])=>manual?['switch','ap','equipment'].includes(role):role!=='router')
    const selector=(k,label,items,v)=>'<label>'+label+'<select name="'+k+'">'+options(items,v??d[k])+'</select></label>'
    $('editor').innerHTML='<div class=between><h2>'+esc(fresh?'New equipment':n.name||key)+'</h2><button onclick="setupPage()">Cancel</button></div><form id=buildForm onsubmit="storeBuild(event)"><div class=fields>'+
      field('name','Display name',n.name||'Office switch','text','maxlength=90 '+(manual?'required':''))+
      (gateway?'':selector('role','Network role',manual?allowed:[['','Automatic'],...allowed],d.role||(manual?'switch':'')))+
      (n.role==='client'?selector('trust','Device approval',[['unknown','Unreviewed'],['trusted','Trusted'],['guest','Guest']],d.trust||'unknown'):'')+
      '</div>'+(n.id?monitorSnapshot(n):'')+'<details id=addresses '+(fresh?'open':'')+'><summary>Address and management</summary><div class=fields>'+
      field('ip','Fixed IPv4 override',n.ip||'Optional')+field('mac','MAC override',n.mac||'Optional')+
      field('url','Management URL',n.url||'https://…','url')+sensor('tracker','Presence entity')+'</div></details>'+
      (gateway?'':'<h3>Incoming connection</h3><div class=fields>'+selector('parent','Connected to',upstream,d.parent??(fresh?'gateway':''))+selector('link','Medium',[['','Automatic'],['Ethernet','Ethernet'],['Fibre','Fibre'],['Wi-Fi','Wi-Fi']],d.link??(fresh?'Ethernet':''))+
       field('port_out','Port on upstream device',n.observed_port||'e.g. ether3','text','list="routerPorts"')+'<datalist id=routerPorts></datalist>'+field('port_in','Port on this device','e.g. LAN 1')+field('cable','Cable ID or description','e.g. C12 · Cat6')+field('speed','Capacity in Mbps','Auto','number','min=1 max=1000000')+'</div><p id=occupied></p>')+
      '<label class=checkLine><input type=checkbox name=ping '+(d.ping?'checked':'')+'><span id=pingText></span></label><small>Only for a fixed or reserved address. Saving pins this IP. Home Assistant sends three pings per minute.</small>'+
      '<details id=overrides><summary>Manual sensor overrides</summary><div class=fields>'+sensor('latency_sensor','Latency · ms')+sensor('loss_sensor','Packet loss · %')+selector('health_port','Dedicated router interface',[['','Automatic'],...Array.from(new Set([...Object.keys(db.metrics.ports||{}),d.health_port].filter(Boolean))).map(x=>[x,x])])+sensor('down_sensor','Download rate')+sensor('up_sensor','Upload rate')+'</div><label><input type=checkbox name=critical '+(d.critical?'checked':'')+'> Critical device</label></details>'+
      '<datalist id=sensorNames>'+cat.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('')+'</datalist><div id=buildMsg role=alert></div><div class=between><button class=accent>Save network</button>'+(fresh?'':'<button type=button onclick="storeBuild(event,true)">'+(manual?'Remove equipment':'Reset overrides')+'</button>')+'</div></form>'
    if(!gateway){
        const parent=$('buildForm').elements.parent
        parent.onchange=()=>{
            $('routerPorts').innerHTML=parent.value==='gateway'?Object.keys(db.metrics.ports||{}).map(k=>'<option value="'+esc(k)+'"></option>').join(''):''
            const occupied=Object.entries(draftCfg.devices).filter(([id,v])=>id!==key&&parent.value&&v.parent===parent.value&&v.port_out).map(([,v])=>v.port_out)
            $('occupied').textContent=occupied.length?'Ports already assigned · '+occupied.join(', '):'For a physical port, select a specific upstream device.'
        }
        parent.onchange()
    }
    populateForm(n,d,fresh)
    const f=$('buildForm').elements
    const pingLabel=()=>$('pingText').textContent='Ping '+(f.ip.value.trim()||n.ip||'a fixed private IP')+' every minute'
    f.ip.oninput=pingLabel
    pingLabel()
    f.ping.onchange=()=>{
        if(!f.ping.checked)return
        if(!f.ip.value.trim()&&n.ip){f.ip.value=n.ip;f.ip.dataset.pinned='1'}
        if(!f.ip.value.trim()){$('addresses').open=true;f.ip.focus()}
    }
    f.ping.addEventListener('change',()=>{
        if(!f.ping.checked&&f.ip.dataset.pinned&&f.ip.value===n.ip)f.ip.value=''
        pingLabel()
    })
    hookStudioForm(n,d,fresh,gateway)
}
function listSetup(){
    $('equipmentList').innerHTML=setupList.map((n,i)=>{
        if(![n.name,n.ip,n.mac,n.kind,n.role].join(' ').toLowerCase().includes(filterSetup.toLowerCase()))return ''
        return '<button class="connection '+(editKey===n.id?'active':'')+'" onclick="studioSelect(setupList['+i+'].id)"><strong>'+esc(n.name)+'</strong><small>'+esc([n.kind||equipmentNames[n.role],n.ip,n.status].filter(Boolean).join(' · '))+'</small></button>'
    }).join('')||'<p>No devices match.</p>'
}
async function storeBuild(event,remove=false){
    event.preventDefault()
    const c=structuredClone(draftCfg),key=editKey==='new'?'static.'+Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'):editKey
    const d=c.devices[key]||{},form=$('buildForm'),fields=new FormData(form)
    c.positions={...studio.placed}
    delete c.positions.new
    if(remove){
        if(d.static&&Object.values(c.devices).some(v=>v.parent===key))return $('buildMsg').textContent='Reassign downstream connections before removing this device.'
        if(!confirm(d.static?'Remove this equipment from the saved network?':'Reset this device to automatic settings?'))return
        delete c.devices[key]
    }else{
        if(editKey==='new')d.static=true
        for(const [field,value] of fields){
            if(field==='snmp')continue
            const input=form.elements.namedItem(field)
            if(input?.dataset?.detected===value&&!(field==='ip'&&fields.has('ping')))continue
            if(value.trim())d[field]=['speed','asset'].includes(field)?Number(value):value.trim()
            else delete d[field]
        }
        if(form.querySelector('[name=snmp]'))d.snmp=fields.getAll('snmp')
        if(d.snmp?.length>12)return $('buildMsg').textContent='Select up to 12 SNMP readings.'
        for(const k of ['critical','ping'])d[k]=fields.has(k)
        if(d.port_out&&!d.parent&&nexusParent(key))d.parent=nexusParent(key)
        if(d.link==='Wi-Fi'&&(d.port_in||d.port_out||d.cable))return $('buildMsg').textContent='Clear physical ports and cable details for Wi-Fi.'
        c.devices[key]=d
    }
    if(remove&&c.positions)delete c.positions[key]
    if(editKey==='new'&&studio.placed.new)c.positions[key]=studio.placed.new
    if(await save(c,setupRev)){filterSetup='';studioReset();setupPage()}
}
function focusPanel(n){
    const p=n.probe||{},c=n.cable||{}
    const parent=db.nodes.find(x=>x.id===n.parent)
    const path=[parent?.name,c.port_out?' · '+c.port_out:'','→',n.name,c.port_in?' · '+c.port_in:''].filter(Boolean).join(' ')
    const details=Object.entries(n.hive||{}).map(([field,r])=>'<div class=sourceRow><b>'+esc(field)+' · '+esc(r.value)+'</b><small>'+esc(r.source)+(r.ts?' · '+stamp(r.ts):'')+'</small>'+r.other.map(([id,value,t])=>'<small>Alternative · '+esc(id)+' · '+esc(value)+(t?' · '+stamp(t):'')+'</small>').join('')+'</div>').join('')
    const r=n.role==='isp'?db.metrics.latency:p.latency==null?null:[p.latency,'ms']
    const l=n.role==='isp'?db.metrics.loss:p.loss==null?null:[p.loss,'%']
    $('quick').innerHTML='<div id=focusChecks><div class=tiles>'+tile('Latency',fmt(r))+tile('Packet loss',fmt(l))+'</div><small>'+esc(n.role==='isp'?'WAN sensors':p.error||[p.latency_source,p.loss_source].filter(Boolean).join(' · ')||'No private IPv4 address for a live check')+(p.ts?' · '+stamp(p.ts):'')+'</small></div>'+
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

function monitorSnapshot(n){
    const probe=n.probe||{},flow=n.flow||{},rates=flow.rates||[]
    const sources=[...new Set([...(flow.sources||[]),probe.latency_source,probe.loss_source].filter(x=>x&&x!=='Unavailable'))]
    const port=n.observed_port,stats=db.metrics.ports?.[port]
    const info=port?'Router sees this MAC on '+port+'. This path may be shared.':''
    const totals=stats&&(stats.tx_rate||stats.rx_rate)?' Port total · TX '+fmt(stats.tx_rate||null)+' · RX '+fmt(stats.rx_rate||null):''
    return '<section class=linkHealth id=monitorSnapshot style="overflow-wrap:anywhere"><b>Current readings</b><small>'+esc([n.ip,n.mac,n.health?.port].filter(Boolean).join(' · '))+'</small><div class=tiles>'+
        tile('Download',fmt(rates[0]||null))+tile('Upload',fmt(rates[1]||null))+
        tile('Latency',probe.latency==null?'—':probe.latency+' ms')+tile('Packet loss',probe.loss==null?'—':probe.loss+'%')+
        '</div><small>'+esc(sources.join(' · ')||'Waiting for measurements')+'</small>'+
        (info?'<small>'+esc(info+totals)+'</small>':'')+
        (probe.error||probe.latency==null||probe.loss==null?'<small>'+esc(probe.error||'For missing path readings, enable ping below or use Home Assistant Ping sensors.')+'</small>':'')+'</section>'
}
function readerSummary(){
    const r=db.metrics.direct||{}
    return '<details class=linkHealth><summary>Automatic data · RouterOS '+esc([r.status||'Disabled',r.status==='Connected'?r.transport:''].filter(Boolean).join(' · '))+'</summary><small>Home Assistant entities are read automatically. '+esc(r.tables?.length?'Router tables available · '+r.tables.join(', '):'For extra data, open Settings → Devices & services → Nexus Flow → Configure → Read RouterOS directly. Choose API-SSL or standard API on a trusted LAN.')+'</small></details>'
}

function nexusParent(key){return setupList.find(x=>x.id===key)?.parent}
function populateForm(n,d,fresh){
    const f=$('buildForm').elements, parent=db.nodes.find(x=>x.id===n.parent)
    if(n.id){
        const sensor=name=>cat.some(r=>r[0]===name)?name:''
        const port=db.metrics.ports?.[n.dedicated]||{}
        const wan=k=>n.role==='router'?sensor(db.cfg.map?.[k]||db.metrics.sources.automatic?.[k]):''
        const defaults={name:n.name,mac:n.mac,ip:n.ip,url:n.url,tracker:[n.entity,n.also,n.id].find(id=>sensor(id)&&/^(device_tracker|binary_sensor)\./.test(id)),
            latency_sensor:sensor(n.probe?.latency_source),loss_sensor:sensor(n.probe?.loss_source),
            down_sensor:sensor(n.hive?.down?.source)||sensor(port.tx_entity)||wan("download"),up_sensor:sensor(n.hive?.up?.source)||sensor(port.rx_entity)||wan("upload"),
            speed:n.backhaul?.[1]==='Mbps'&&Number.isInteger(n.backhaul[0])?n.backhaul[0]:null}
        for(const [key,value] of Object.entries(defaults)){
            if(!value||d[key]||!f[key]||key==='url'&&!/^https?:\/\//i.test(value))continue
            const input=f[key]
            input.value=value
            input.dataset.detected=input.value
            input.parentElement.insertAdjacentHTML('beforeend','<small class=automatic>Detected · follows updates</small>')
            input.addEventListener('input',()=>{input.nextElementSibling.hidden=input.value!==input.dataset.detected})
        }
        for(const [key,label] of Object.entries({role:equipmentNames[n.role],parent:parent?.name,link:n.medium,health_port:n.health?.port})){
            if(f[key]?.options[0]?.value===''&&label)f[key].options[0].textContent='Auto · '+label
        }
        if(f.port_out&&n.observed_port&&!d.port_out){
            const btn=document.createElement('button')
            btn.type='button';btn.textContent='Confirm direct cable to '+db.nodes[0].name+' · '+n.observed_port
            btn.onclick=()=>{
                f.parent.value='gateway';f.parent.onchange()
                f.link.value='Ethernet';f.port_out.value=n.observed_port
                f.port_out.dispatchEvent(new Event('input',{bubbles:true}))
            }
            $('occupied').after(btn)
        }
    }
    if(n.role==='router'){
        for(const k of ['down_sensor','up_sensor']){
            f[k].readOnly=true
            f[k].disabled=true
            f[k].placeholder='Set WAN sensors in Settings'
        }
    }
    const optionsList=cat.filter(r=>r[2]==='snmp').map(r=>[r[0],r[1]])
    if(optionsList.length||d.snmp?.length){
        const set=new Map([...(d.snmp||[]).map(x=>[x,x]),...optionsList])
        $('overrides').insertAdjacentHTML('beforeend','<details><summary>SNMP readings</summary>'+[...set].map(([id,name])=>'<label class=checkLine><input type=checkbox name=snmp value="'+esc(id)+'" '+(d.snmp?.includes(id)?'checked':'')+'>'+esc(name)+'</label>').join('')+'</details>')
    }
}
