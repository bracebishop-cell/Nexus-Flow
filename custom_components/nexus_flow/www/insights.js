// Analytics workspace. Historical views are isolated from the live map.
let lens=0, heat=false, historyFrames=[], replayTimer, plan
const lenses=['Health','Internet','Traffic','Events','Services','Replay','Floor plan','Inventory']
function analytics(){
    const body=[nowView,ispView,trafficView,timeline,serviceView,replayView,planView,auditView][lens]()
    return '<label class=reports>Report<select id=report onchange="selectLens(Number(this.value))">'+options(lenses.map((x,i)=>[i,x]),lens)+'</select></label>'+body
}
async function selectLens(i){
    clearInterval(replayTimer)
    replayTimer=null; lens=i
    if(i===5){
        try{historyFrames=await call({type:'nexus_flow/read',history:true})}
        catch{warn('Cannot load history');return}
    }
    if(tab==='Analytics')other()
}
const insights=()=>db.metrics.intel
const joinNames=ids=>ids.map(id=>db.nodes.find(n=>n.id===id)?.name).filter(Boolean).join(' · ')
const groupCards=html=>'<div class=cards>'+html+'</div>'
function insightCard(title,detail,id,value='',tone=''){
    const i=db.nodes.findIndex(n=>n.id===id)
    const el=i>=0?'button':'article'
    return '<'+el+' class="intelCard '+tone+'" '+(i>=0?'onclick="jump('+i+')"':'')+'><div class=between><strong>'+esc(title)+'</strong><b>'+esc(value)+'</b></div><small>'+esc(detail)+'</small></'+el+'>'
}
function nowView(){
    const d=insights()
    const findings=d.findings.map(([id,title,note])=>insightCard(db.nodes.find(n=>n.id===id)?.name||'Network',title+' · '+note,id,'↗','risk')).join('')
    const checks=d.checks.map(([k,s,w])=>'<div class=sensor>'+esc(k)+'<small>'+s*w+' / '+w+'</small></div>').join('')
    const impact=Object.entries(d.faults).filter(([,ids])=>ids.length).map(([id,ids])=>insightCard(db.nodes.find(n=>n.id===id)?.name,joinNames(ids),id,ids.length+' downstream','risk')).join('')
    return networkWarnings()+'<section class=pulse><div class=dial style="--score:'+(d.score||0)+'%"><strong>'+(d.score??'—')+'</strong></div><div><h2>Network health</h2><small>'+d.checks.length+' weighted checks · '+d.findings.length+' findings</small></div></section>'+
    '<details><summary>Score breakdown</summary>'+checks+'<p>Traffic patterns need 30 samples per hourly time slot. Unknown checks are excluded. Warnings earn half credit on monitored equipment.</p></details>'+
    incidentView()+(impact?'<h3>Possible downstream impact</h3>'+groupCards(impact):'')+
    (findings?'<h3>Diagnostics</h3>'+groupCards(findings):'')+classicCharts()
}
const decimal=x=>x==null?'—':Math.round(x*10)/10
function ispView(printing=false){
    const d=insights(),days=Object.entries(d.days).reverse()
    const sum=k=>days.reduce((s,[,day])=>s+day[k],0)
    function avg(k){let a=0,b=0;for(const [,day] of days){a+=day[k][0];b+=day[k][1]}return b?decimal(a/b)+' ms':'—'}
    const known=sum('up')+sum('down')
    return heading('ISP report',days.length+' days with data · last 30 days')+commitments()+(printing?'':internetTools())+'<div class=tiles>'+tile('Sampled uptime',known?(100*sum('up')/known).toFixed(2)+'%':'—')+tile('Outages',d.outages.length)+tile('Latency',avg('latency'))+tile('Mean jitter',avg('jitter'))+'</div>'+
    '<h3>Latency under load</h3><div class=tiles>'+tile('Idle · ms',decimal(d.idle))+tile('Busy · ms',decimal(d.busy))+'</div><p><small>Set both WAN speeds in Setup → Settings → Internet. Five samples per load band required. Jitter uses the change between consecutive minute readings.</small></p>'+
    '<h3>Outage log</h3>'+groupCards(d.outages.map(o=>insightCard(stamp(o.start),o.cause+' · '+o.affected+' online clients at onset'+(printing?'':' · '+o.power.map(x=>x.join(' ')).join(' · ')),undefined,o.end?duration(o.end-o.start)+(o.gap?' · gap':''):'Ongoing','risk')).join('')||insightCard('No recorded outages','Unknown periods are excluded.'))+
    '<h3>Daily coverage</h3>'+days.map(([day,v])=>'<div class=sensor><span>'+esc(day)+'<small>'+(v.up+v.down)+' known minutes · '+v.unknown+' unknown</small></span><span>'+v.down+' down<small>'+(v.loss[1]?decimal(v.loss[0]/v.loss[1])+'% loss':'Loss unavailable')+'</small></span></div>').join('')
}
function trafficView(){
    const f=db.metrics.exports, t=f.totals
    const ranked=db.nodes.filter(n=>n.role==='client'&&n.status==='Online'&&n.flow.rates.some(Boolean)).map(n=>[n,n.flow.rates.reduce((sum,r)=>sum+(r?.[0]||0),0)]).sort((a,b)=>b[1]-a[1])
    const mb=x=>x==null?'—':decimal(x/1e6)+' MB'
    return flowExplorer()+heading('Traffic leaders',insights().load==null?'Set WAN speeds in Setup → Settings → Internet':decimal(insights().load)+'% peak direction · WAN')+
    ranked.map(([n,v])=>'<button class=rank onclick="jump('+db.nodes.indexOf(n)+')"><div class=between><strong>'+esc(n.name)+'</strong><small>'+decimal(v)+' Mbps</small></div><div class=track><div style="width:'+100*v/(ranked[0][1]||1)+'%"></div></div><small>↓ '+esc(fmt(n.flow.rates[0]))+' &nbsp; ↑ '+esc(fmt(n.flow.rates[1]))+'</small></button>').join('')+
    (ranked.length?'':'<p>Waiting for individual client rates</p>')+
    (t.LAN!=null||t.External!=null?'<h3>Last five minutes</h3><div class=tiles>'+tile('Local',mb(t.LAN))+tile('External',mb(t.External))+'</div><p><small>External covers addresses outside your configured networks.</small></p>':'')
}
function monitorSettings(){
    switchTab('Settings')
    $('monitor').open=true
}
function serviceView(){
    const d=insights(),critical=db.nodes.filter(n=>n.critical)
    const groups=['VPN','Camera','Power'].map((k,i)=>{
        const rows=d.watch.filter(x=>x[0]===k)
        if(!rows.length)return ''
        return '<h3>'+['VPN sessions & rates','Frigate streams','Power & grid'][i]+'</h3>'+groupCards(rows.map(([,label,v,u,last])=>insightCard(label,'Changed '+stamp(last),undefined,v+' '+u,['unavailable','unknown'].includes(v)?'risk':'')).join(''))
    }).join('')
    return heading('Service monitors',d.watch.length+' readings · '+critical.length+' critical devices','<button onclick="monitorSettings()">Configure</button>')+
        (critical.length?'<h3>Critical devices</h3>'+groupCards(critical.map(n=>insightCard(n.name,n.health.grade,n.id,n.status)).join('')):'')+
        (groups||'<p>Choose the VPN, camera or power sensors you want to follow.</p>')+
        (d.changes.length?'<h3>Power changes</h3>'+d.changes.map(([ts,k,v])=>'<div class=sensor>'+esc(k)+' · '+esc(v)+'<small>'+stamp(ts)+'</small></div>').join(''):'')
}
function replayView(){
    if(!historyFrames.length)return '<p>Waiting for the first recorded topology.</p>'
    const max=historyFrames.length-1
    return heading('Topology playback','Last 96 observations within 24 hours. Select a client to follow roaming.')+
    '<select id=follow onchange="paintHistory()">'+options([['','Entire network'],...new Map(historyFrames.flatMap(([,frame])=>frame.map(([id,name])=>[id,name])))],'')+'</select>'+
    '<div class=between><button id=play onclick="playHistory()">Play</button><input aria-label="Observation" style="width:75%" type=range id=cursor min=0 max='+max+' value='+max+' oninput="paintHistory()"></div><div id=past>'+historical(max,'')+'</div>'
}
function historical(j,selected){
    const [ts,frame]=historyFrames[j],map=new Map(frame.map(r=>[r[0],r]))
    let rows=frame
    if(selected){
        rows=[]
        let r=map.get(selected)
        while(r&&!rows.includes(r)){rows.unshift(r);r=map.get(r[2])}
    }
    const points=new Map()
    const roots=rows.filter(r=>!map.has(r[2]))
    let y=0
    function place(row,depth){
        if(points.has(row[0]))return
        points.set(row[0],[10+Math.min(5,depth)*24,18+y++*34])
        for(const child of rows)if(child[2]===row[0])place(child,depth+1)
    }
    roots.forEach(r=>place(r,0))
    const graph='<svg width="100%" viewBox="0 0 340 '+Math.max(1,y*34)+'" role="img" aria-label="Historical connections">'+[...points].map(([id,[x,y]])=>{
        const [,name,parent,status,type,grade,guess]=map.get(id),from=points.get(parent)
        const color=status==='Offline'||grade==='Down'?'#ff807f':grade==='Warning'?'#ffba68':guess?'#b29bf9':type==='Wi-Fi'?'#87bcff':'#65edcb'
        return (from?'<path d="M'+from[0]+' '+(from[1]+6)+'V'+y+'H'+x+'" stroke="'+color+'" fill="none" stroke-dasharray="'+(guess?'2 4':type==='Wi-Fi'?'5 3':'none')+'"/>':'')+'<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+color+'"/><text x="'+(x+12)+'" y="'+(y+4)+'" font-size="12" fill="#def">'+esc(name.slice(0,26))+'</text>'
    }).join('')+'</svg>'
    return '<h3>'+stamp(ts)+'</h3>'+graph+ (rows.map(([id,name,parent,status,type,grade,guess])=>{
        const before=historyFrames[j-1]?.[1].find(r=>r[0]===id)
        const moved=before&&before[2]!==parent
        return '<div class="trace '+(moved?'moved':'')+'"><small>'+esc(map.get(parent)?.[1]||(id==='gateway'?'ISP':'Unassigned'))+(guess?' · inferred':'')+'</small><strong> ↳ '+esc(name)+'</strong><small>'+esc([moved?'Moved':'',type,status,grade].filter(Boolean).join(' · '))+'</small></div>'
    }).join('')||'Absent from this observation')
}
function paintHistory(){$('past').innerHTML=historical(+$('cursor').value,$('follow').value)}
function playHistory(){
    if(replayTimer){clearInterval(replayTimer);replayTimer=null;$('play').textContent='Play';return}
    if($('cursor').value===$('cursor').max)$('cursor').value=0
    paintHistory();$('play').textContent='Pause'
    replayTimer=setInterval(()=>{
        if(!$('cursor')||$('cursor').value===$('cursor').max){clearInterval(replayTimer);replayTimer=null;if($('play'))$('play').textContent='Play';return}
        $('cursor').stepUp();paintHistory()
    },1300)
}
function planView(){
    if(!plan){try{plan=JSON.parse(localStorage.getItem('nf.plan'))}catch{}plan??={pins:{}}}
    return heading('Floor plan','Stored in this browser. Choose equipment, then tap the image to place or move it.')+
    '<input type=file accept="image/png,image/jpeg,image/webp" onchange="loadPlan(this)"><select id=pinChoice>'+options(db.nodes.map(n=>[n.id,n.name]),'')+'</select><div id=blueprint onclick="pinDevice(event)">'+pins()+'</div><button onclick="deletePin()">Remove pin</button> <button onclick="clearPlan()">Clear plan</button>'
}
function pins(){
    if(!plan.image)return '<p>Choose a JPG, PNG or WebP image.</p>'
    return '<img alt="Floor plan" src="'+esc(plan.image)+'">'+db.nodes.map((n,i)=>{
        const p=plan.pins[n.id]
        return p?'<button onclick="event.stopPropagation();jump('+i+')" style="left:'+Number(p[0])+'%;top:'+Number(p[1])+'%">'+esc(n.name)+'</button>':''
    }).join('')
}
function savePlan(){
    try{localStorage.setItem('nf.plan',JSON.stringify(plan))}catch{warn('Storage full · plan available for this session')}
    $('blueprint').innerHTML=pins()
}
async function loadPlan(input){
    const f=input.files[0];if(!f)return
    if(f.size>12000000||!['image/png','image/jpeg','image/webp'].includes(f.type))return alert('Choose a supported image under 12 MB.')
    try{
        const img=await createImageBitmap(f),canvas=document.createElement('canvas'),s=Math.min(1,1600/Math.max(img.width,img.height))
        canvas.width=img.width*s;canvas.height=img.height*s;canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
        img.close();plan.image=canvas.toDataURL('image/jpeg',.82);savePlan()
    }catch{warn('Cannot open that image')}
}
function pinDevice(e){
    if(!plan.image)return
    const r=$('blueprint').getBoundingClientRect()
    plan.pins[$('pinChoice').value]=[(e.clientX-r.left)*100/r.width,(e.clientY-r.top)*100/r.height];savePlan()
}
function deletePin(){delete plan.pins[$('pinChoice').value];savePlan()}
function clearPlan(){if(confirm('Delete this browser’s floor plan and pins?')){plan={pins:{}};savePlan()}}
function filterAssignments(el){
    const q=el.value.trim().toLowerCase()
    for(const label of el.parentElement.querySelectorAll('label'))label.hidden=!label.textContent.toLowerCase().includes(q)
}
function sourceView(){
    const c=db.cfg.intel||{}
    return '<details><summary>Optional monitoring sensors</summary><small>Separate entity IDs with commas.</small>'+
    ['VPN','Camera','Power'].map((k,i)=>'<label>'+['VPN status, handshake or speeds','Frigate camera FPS or availability','Grid status or inverter mode'][i]+'<input placeholder="'+esc(db.metrics.auto_settings?.[k]?.join(', ')||'Automatic')+'" multiple list=intelIds name="'+k+'" value="'+esc((c[k]||[]).join(', '))+'"></label>').join('')+
    '</details><details><summary>Link Frigate streams to devices</summary><input type=search placeholder="Find a camera or client" oninput="filterAssignments(this)">'+db.nodes.map((n,i)=>n.role!=='client'?'':'<label>'+esc(n.name)+'<input placeholder="'+esc(db.metrics.auto_settings?.streams?.[n.id]||'Automatic')+'" list=intelIds name="stream'+i+'" value="'+esc(c.streams?.[n.id])+'"></label>').join('')+'</details>'+
    '<details><summary>Wi-Fi channel sensors</summary>'+db.nodes.map((n,i)=>n.role==='client'?'':'<h3>'+esc(n.name)+'</h3><div class=fields>'+['channel','channel_utilization'].map(k=>'<label>'+k.replace('_',' ')+'<input placeholder="'+esc(db.metrics.auto_settings?.radio?.[n.id]?.[k]||'Automatic')+'" list=intelIds name="'+k+i+'" value="'+esc(c.radio?.[n.id]?.[k])+'"></label>').join('')+'</div>').join('')+'</details>'
}
async function saveIntel(e){
    e.preventDefault()
    if(Number(e.target.dataset.revision)!==db.revision)return alert('Settings changed elsewhere. Reopen Settings before saving.')
    const f=new FormData(e.target),c={auto_ping:f.has('auto_ping'),auto:f.has('auto'),reverse_dns:f.has('reverse_dns'),new:f.has('fresh'),streams:{...db.cfg.intel?.streams},radio:{...db.cfg.intel?.radio}}
    const targets=[...new Set(f.get('targets').split(',').map(x=>x.trim()).filter(Boolean))]
    if(targets.length>8||targets.some(x=>!x.startsWith('binary_sensor.')))return alert('Choose up to eight binary sensor entities.')
    c.targets=targets
    c.watchdog=f.has('watchdog');c.uptime_goal=Number(f.get('uptime_goal')||99.9)
    if(f.get('dns').trim())c.dns=f.get('dns').trim()
    if(f.get('speed_entity')){c.speed_entity=f.get('speed_entity');c.speed_hour=Number(f.get('speed_hour'))}
    for(const k of ['download','upload'])if(f.get(k))c[k]=Number(f.get(k))
    for(const k of ['VPN','Camera','Power'])c[k]=[...new Set(f.get(k).split(',').map(x=>x.trim()).filter(Boolean))]
    e.target._nodes.forEach((n,i)=>{if(n.role!=='client')c.radio[n.id]=Object.fromEntries(['channel','channel_utilization'].map(k=>[k,f.get(k+i)?.trim()]).filter(x=>x[1]))})
    e.target._nodes.forEach((n,i)=>{if(n.role==='client'){const value=f.get('stream'+i)?.trim();if(value)c.streams[n.id]=value;else delete c.streams[n.id]}})
    const inputs=[...e.target.querySelectorAll("input[list]:not([id^=m])")]
    const missing=inputs.flatMap(x=>x.value.split(",")).map(x=>x.trim()).filter(x=>x&&!cat.some(row=>row[0]===x))
    if(missing.length&&!confirm("These entities are currently unavailable. Save anyway? "+missing.join(", ")))return
    await saveMetrics(c)
}
