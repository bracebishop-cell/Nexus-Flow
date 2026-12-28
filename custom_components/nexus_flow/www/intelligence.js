// Optional reports share the current admin snapshot. No browser network calls.
let tracing=false,portChoice='',trafficMode='Waterfall',longitude=24,filterPeer=''
const nodeName=id=>db.nodes.find(n=>n.id===id)?.name||id
const amount=v=>v>=1e9?(v/1e9).toFixed(2)+' GB':v>=1e6?(v/1e6).toFixed(2)+' MB':(v/1e3).toFixed(1)+' kB'
function tracePath(){
    tracing=!tracing
    reset()
    showCard()
}
function identityPanel(n){
    const path=chain(chosen).map(i=>nodes[i])
    const moves=n.roams||[]
    return (n.role==='isp'?'':'<button class="trace '+(tracing?'active':'')+'" onclick="tracePath()">'+(tracing?'Return to focus':'Trace uplink')+'</button>')+
        (tracing?'<p>'+esc(path.map(x=>x.name).join(' → '))+'</p><small>'+(!path.some(x=>x.role==='isp')?'Incomplete path · check uplink in Setup':'Dotted sections may be inferred. Check Sources for evidence.')+'</small>':'')+
        (n.fingerprint?.length?'<details><summary>Fingerprint · '+esc(n.kind)+'</summary>'+n.fingerprint.map(([k,v,match])=>'<p><small>'+esc(k)+' · '+esc(match)+'</small><br>'+esc(v)+'</p>').join('')+'</details>':'')+
        (n.neighbor?'<p>Neighbour · '+esc([n.neighbor.identity,n.neighbor.interface,n.neighbor['interface-name'],n.neighbor['discovered-by']].filter(Boolean).join(' · '))+'</p>':'')+
        (n.role==='client'&&(moves.length||n.medium==='Wi-Fi')?'<details><summary>Wi-Fi roams · '+moves.length+'</summary>'+(moves.map(([t,a,b,s])=>'<p>'+esc(nodeName(a))+' → '+esc(nodeName(b))+'<br><small>'+stamp(t)+(s!=null?' · '+s+' dBm':'')+'</small></p>').join('')||'<p>Waiting for a reported AP change.</p>')+'</details>':'')+
        (n.learned!=null?'<small>IoT baseline · '+n.learned+' samples · minimum 12</small>':'')
}
function portPanel(n){
    const router=n.role==='router'
    const links=db.nodes.filter(x=>x.parent===n.id)
    const keys=[...new Set([...Object.keys(router?db.metrics.ports||{}:{}),...links.map(x=>x.cable?.port_out).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
    const pick=keys.includes(portChoice)?portChoice:keys[0]
    const get=k=>router?db.metrics.ports?.[k]||{}:{}
    const attached=k=>db.nodes.filter(x=>x.id!==n.id&&((x.parent===n.id&&x.cable?.port_out===k)||router&&[x.neighbor_port,x.observed_port,x.health?.port].includes(k)))
    const ports='<div class=sockets>'+keys.map((key,i)=>{
        const p=get(key)
        return '<button class="socket '+(pick===key?'active ':'')+(p.up===false?'Offline':p.up?'OK':'')+'" onclick="portChoice=portKeys['+i+'];showCard()"><b>'+esc(key)+'</b><small>'+esc(p.up==null?'Unknown':p.up?'Up':'Down')+' · '+attached(key).length+' seen</small></button>'
    }).join('')+'</div>'
    portKeys=keys
    if(!pick)return '<p>No reported ports. Check RouterOS or assign cables in Setup.</p>'
    const p=get(pick)
    return ports+'<section class=portRead><b>'+esc(pick)+'</b> · '+esc(p.type||'Assigned port')+
        '<p>'+esc([p.speed,p.duplex!=null?'Full duplex · '+p.duplex:''].filter(Boolean).join(' · '))+'</p><p>RX '+esc(fmt(p.rx_rate))+' · TX '+esc(fmt(p.tx_rate))+'</p><small>Errors RX / TX '+esc(p['rx-error']??'—')+' / '+esc(p['tx-error']??'—')+' · Drops '+esc(p['rx-drop']??'—')+' / '+esc(p['tx-drop']??'—')+'</small><p>'+esc((p.issues||[]).join(' · '))+'</p>'+
        attached(pick).map(x=>'<button class=connection onclick="jump('+db.nodes.indexOf(x)+')">'+esc(x.name)+'<small>'+esc(x.cable?.port_out===pick?'Assigned cable':x.neighbor_port===pick?'LLDP':'Observed path')+' · '+esc(fmt(x.backhaul))+'</small></button>').join('')+'</section>'
}
let portKeys=[]
function networkWarnings(){
    const a=db.metrics.analysis
    if(!a)return ''
    return groupCards(a.alerts.map(([id,title,note])=>insightCard(nodeName(id),note,id,title,'risk')).join('')+
        a.saturation.map(([direction,load,clients])=>insightCard(direction[0].toUpperCase()+direction.slice(1)+' near capacity',clients.length?'Recent external traffic · '+clients.map(([id,v])=>nodeName(id)+' '+amount(v)).join(' · '):'No matching external flow records','gateway',load+'%','risk')).join('')+
        (a.reach&&a.reach!=='Reachable'?insightCard('Internet watchdog',a.reach+' · compare under Internet','gateway','Check','risk'):''))
}
function commitments(){
    const a=db.metrics.analysis
    if(!a)return ''
    return '<h3>Independent checks · '+esc(a.reach||'Off or waiting')+'</h3><div class=tiles>'+a.checks.map(([target,ms])=>tile(target,ms==null?'Failed':ms+' ms')).join('')+'</div>'+
        '<h3>Plan comparison · 30 days</h3>'+a.sla.map(([label,v,goal,unit,count])=>'<div class=portRead><div class=between><b>'+esc(label)+'</b><strong style="color:'+(v==null?'#93a5bb':v>=goal?'#5fdfc0':'#ffa769')+'">'+(v==null?'No samples':v.toFixed(2)+' '+unit)+'</strong></div><small>Target '+goal+' '+unit+' · '+count+(unit==='%'?' known minutes':' reported readings · median')+'</small></div>').join('')+'<small>Unknown intervals excluded. Set plan speeds and select Speedtest.net under Advanced sources. Local conditions affect results.</small>'
}
function flowExplorer(){
    const f=db.metrics.exports, pairs=f.pairs||[]
    const names=new Map()
    for(const n of db.nodes)if(n.ip&&n.status==='Online')names.set(n.ip,names.has(n.ip)?null:n)
    const peer=k=>k.startsWith('@')?k.slice(1):names.get(k)?.name||k
    const tabs=['Waterfall','Conversations','Classes','Globe']
    const toolbar='<div class=flowTabs>'+tabs.map(x=>'<button class="'+(x===trafficMode?'active':'')+'" onclick="trafficMode=this.textContent;other();resetFlowScroll()">'+x+'</button>').join('')+'</div>'
    let body=''
    const rows=pairs.filter(([a,b])=>!filterPeer||a===filterPeer||b===filterPeer)
    const choices=[...new Set(pairs.flatMap(([a,b])=>[a,b]).filter(x=>!x.startsWith('@')))]
    if(filterPeer&&!choices.includes(filterPeer)){filterPeer='';return flowExplorer()}
    if(trafficMode==='Globe')body=globe(f)
    else if(!pairs.length)body='<p>Waiting for NetFlow v5 exports. Enable the optional receiver under Nexus Flow → Configure and send exports from MikroTik.</p>'
    else if(trafficMode==='Conversations'){
        body='<select aria-label="Conversation device" onchange="filterPeer=this.value;other()">'+options([['','All endpoints'],...choices.map(ip=>[ip,peer(ip)])],filterPeer)+'</select>'+
        conversationGraph(rows,peer)+rows.map(([a,b,c,size])=>{
            const i=db.nodes.indexOf(names.get(a)||names.get(b))
            return '<button class=conversation '+(i<0?'disabled':'onclick="jump('+i+')"')+'><b>'+esc(peer(a))+'</b><span>→</span><b>'+esc(peer(b))+'</b><small>'+esc(c)+' · '+amount(size)+'</small></button>'
        }).join('')
    }else{
        const classes=trafficMode==='Classes'
        const chart=(title,entries)=>{
            const total=entries.reduce((s,r)=>s+r[1],0)
            return '<h3>'+title+' · '+amount(total)+'</h3>'+entries.sort((a,b)=>b[1]-a[1]).map(([key,v])=>{
                const share=100*v/(total||1)
                const i=db.nodes.indexOf(names.get(key))
                return '<button class=rank '+(i<0?'disabled':'onclick="jump('+i+')"')+'><div class=between><b>'+esc(peer(key))+'</b><small>'+amount(v)+' · '+share.toFixed(1)+'%</small></div><div class=track><div style="width:'+share+'%"></div></div></button>'
            }).join('')
        }
        if(classes)body=chart('Protocol estimates',Object.entries(f.totals).filter(([k])=>!['LAN','External','Omitted detail'].includes(k)&&!/^\d+\./.test(k)))
        else body=['Download','Upload'].map((dir,j)=>{
            const values=new Map()
            for(const pair of pairs)if(pair[j].startsWith('@')){
                const ip=pair[1-j]
                values.set(ip,(values.get(ip)||0)+pair[3])
            }
            return waterfall(dir,[...values],peer)+chart(dir,[...values])
        }).join('')
    }
    return toolbar+networkWarnings()+'<section class=flowBox>'+body+'</section><small>Last five minutes of received exports · external peers grouped by country when known. Traffic classes are port estimates. '+(f.partial?'Partial coverage · busiest flows only.':'')+'</small>'
}
// Orthographic projection. Coarse coastline outlines are drawn locally.
function globe(f){
    const project=(lat,lon)=>{
        const a=lat*pi/180,b=(lon-longitude)*pi/180
        return [160+138*cos(a)*sin(b),150-138*sin(a),cos(a)*cos(b)]
    }
    function line(points,color){
        let path='',visible=false
        for(const [a,b] of points){
            const [x,y,z]=project(a,b)
            if(z>=0)path+=(visible?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
            visible=z>=0
        }
        return '<path d="'+path+'" fill="none" stroke="'+color+'"/>'
    }
    let svg='<svg viewBox="0 0 320 300" role=img aria-label="Approximate outbound destinations"><circle cx="160" cy="150" r="138" fill="#102b43" stroke="#458eb4"/>'
    for(let x=-180;x<180;x+=30)svg+=line(Array.from({length:61},(_,i)=>[i*3-90,x]),'#20415b')
    for(let y=-75;y<=75;y+=15)svg+=line(Array.from({length:121},(_,i)=>[y,i*3-180]),'#20415b')
    for(const shape of [
        [[36,-6],[36,10],[31,32],[12,43],[11,51],[-3,42],[-12,40],[-25,35],[-35,19],[-18,12],[-5,12],[4,10],[5,-7],[15,-17],[28,-13],[36,-6]],
        [[36,-6],[43,-9],[48,-4],[53,9],[59,5],[71,24],[66,40],[73,67],[77,108],[70,145],[66,179],[53,160],[45,136],[37,128],[31,122],[22,113],[9,106],[15,100],[5,103],[21,88],[8,77],[25,65],[26,56],[13,44],[30,34],[41,36],[40,22],[37,15],[44,10],[36,-6]],
        [[69,-166],[71,-141],[69,-105],[72,-83],[53,-56],[45,-66],[35,-76],[25,-81],[30,-90],[20,-97],[9,-81],[16,-95],[31,-116],[50,-125],[59,-140],[54,-163],[69,-166]],
        [[11,-76],[10,-62],[-5,-35],[-22,-41],[-36,-57],[-55,-68],[-45,-75],[-20,-70],[-5,-81],[11,-76]],
        [[-11,142],[-23,153],[-38,145],[-32,131],[-35,115],[-23,113],[-14,130],[-18,139],[-11,142]]
    ])svg+=line(shape,'#50949c')
    const places=f.places||[]
    for(const [country,lat,lon,v] of places){
        const [x,y,z]=project(lat,lon)
        if(z>=0)svg+='<circle cx="'+x+'" cy="'+y+'" r="'+(3+7*Math.sqrt(v/(places[0][3]||1)))+'" fill="#50f0c5" opacity=".82"><title>'+esc(country)+' · '+amount(v)+'</title></circle>'
    }
    const countries=new Map()
    for(const [cc,lat,lon,v] of places){
        if(!countries.has(cc))countries.set(cc,{lon,size:0})
        countries.get(cc).size+=v
    }
    return '<div class=earth>'+svg+'</svg><div><div class=between><button aria-label="Rotate west" onclick="longitude-=40;other()">←</button><b>Outbound</b><button aria-label="Rotate east" onclick="longitude+=40;other()">→</button></div><p><small>'+esc(f.geo_status||'Waiting for exports')+' · up to 100 mapped locations</small></p>'+[...countries].map(([cc,r])=>'<button class=rank onclick="longitude='+Number(r.lon)+';other()">'+esc(cc)+' · '+amount(r.size)+'</button>').join('')+'</div></div>'
}
function conversationGraph(rows,peer){
    const edges=rows.slice(0,6)
    if(!edges.length)return ''
    const left=[...new Set(edges.map(r=>r[0]))],right=[...new Set(edges.map(r=>r[1]))]
    const h=Math.max(left.length,right.length)*36+8
    const y=(keys,key)=>(keys.indexOf(key)+.5)*h/keys.length
    const label=(x,align,keys)=>keys.map(k=>'<text x="'+x+'" y="'+(y(keys,k)+4)+'" text-anchor="'+align+'">'+esc(peer(k).slice(0,14))+'</text>').join('')
    return '<svg class=river viewBox="0 0 330 '+h+'">'+edges.map(([a,b,c,v])=>{
        const u=y(left,a),w=y(right,b)
        return '<path d="M111 '+u+' C160 '+u+' 170 '+w+' 219 '+w+'" stroke="#5ce7c6" stroke-opacity=".65" fill="none" stroke-width="'+(1+8*Math.sqrt(v/(edges[0][3]||1)))+'"><title>'+esc(c)+' · '+amount(v)+'</title></path><circle cx="219" cy="'+w+'" r="3" fill="#98b0fc"/>'
    }).join('')+label(106,'end',left)+label(224,'start',right)+'</svg><small>Top paths · sender → receiver</small>'
}
function waterfall(dir,entries,peer){
    if(entries.length<2)return ''
    const parts=entries.sort((a,b)=>b[1]-a[1]).slice(0,5)
    if(entries.length>5)parts.push(['Remaining',entries.slice(5).reduce((s,r)=>s+r[1],0)])
    const sum=parts.reduce((s,r)=>s+r[1],0)||1
    let x=0
    const bars=parts.map(([name,v],i)=>{
        const start=x
        x+=v/sum*190
        return '<text x="2" y="'+(i*24+15)+'">'+esc(peer(name).slice(0,13))+'</text><rect x="'+(112+start)+'" y="'+(i*24+4)+'" width="'+Math.max(.5,x-start)+'" height="13" rx="2" fill="'+(dir==='Download'?'#59e8c5':'#91a9ff')+'"/><path d="M'+(112+x)+' '+(i*24+17)+' v11" stroke="#738da7"/>'
    })
    return '<h3>'+dir+' distribution</h3><svg class=river viewBox="0 0 310 '+(24*parts.length+10)+'">'+bars.join('')+'</svg>'
}
function resetFlowScroll(){document.querySelector('.flowBox').scrollTop=0}
