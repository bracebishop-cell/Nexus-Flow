// A short-lived path observation belongs to one IP, identity and route.
const pathChecks=new Map()
function samePath(s,n){
    return s.id===n.id&&s.ip===n.ip&&s.mac===n.mac&&s.parent===n.parent&&s.port===n.observed_port&&!n.address_conflict
}
function livePath(n){
    const s=pathChecks.get(n.id)
    if(!s||!samePath(s,n)||Date.now()-s.at>90000||n.probe?.ts*1000>s.at)return null
    return s
}
function recordPath(s,n){
    if(!samePath(s,n)||s.error||!s.samples.length){pathChecks.delete(n.id);return}
    const ok=s.samples.filter(Number.isFinite),count=s.samples.length
    const mean=ok.reduce((a,b)=>a+b,0)/(ok.length||1)
    const state=count<3?'Checking':!ok.length?'No replies':ok.length<count?'Packet loss':mean>100?'High latency':'Healthy path'
    pathChecks.set(n.id,{id:n.id,ip:n.ip,mac:n.mac,parent:n.parent,port:n.observed_port,
        at:Date.now(),state,detail:ok.length+'/'+count+' replies · '+Math.round(100*(count-ok.length)/count)+'% loss'+(ok.length?' · '+mean.toFixed(1)+' ms mean':'')})
    if(pathChecks.size>256)pathChecks.delete(pathChecks.keys().next().value)
}
function assessed(n,parent){
    const h=n.health||{},live=livePath(n)
    if(h.grade==='Down'||parent?.status==='Offline')return 'Down'
    if(n.address_conflict)return 'Warning'
    if(n.status==='Offline'||h.grade==='Offline')return live?.state==='Healthy path'||n.arp_match?'Warning':'Down'
    if(h.grade==='Warning'||(live&& !['Checking','Healthy path'].includes(live.state)))return 'Warning'
    if(live?.state==='Healthy path'||h.grade==='OK'&&h.data?.some(x=>x!=='Error counters'))return 'OK'
    return 'Unknown'
}
const healthColors={OK:'#52e5a4',Warning:'#ffb461',Down:'#ff707d',Unknown:'#899bb2'}
function healthColor(n,parent){return healthColors[assessed(n,parent)]}
function pathEvidence(n){
    const h=n.health||{},live=livePath(n),port=n.observed_port,p=db.metrics.ports?.[port]
    const grade=assessed(n,db.nodes.find(x=>x.id===n.parent))
    const title={OK:live?.state==='Healthy path'?'Healthy path':'Checks OK',Warning:'Check link',Down:'Down / offline',Unknown:n.arp_match?'Reachable via ARP':live?.state||'Unmeasured'}[grade]
    const lines=[h.port,...(h.issues||[]),...(h.data||[])]
    if(n.probe?.ts){
        const q=n.probe
        const source=q.focused?'Focus check':q.automatic?'Background check':'Scheduled check'
        lines.push(source+' · '+stamp(q.ts)+(q.error?' · '+q.error:''))
        if(q.attempts>1)lines.push(q.attempts+' attempts')
        if(q.last_reply)lines.push('Last reply · '+stamp(q.last_reply))
    }
    if(n.address_conflict)lines.push('IP and MAC disagree in MikroTik ARP. Check the DHCP lease and saved IP before testing.')
    else if(n.arp_match)lines.push('MikroTik confirms the IP and MAC via ARP')
    if(port&&port!==h.port)lines.push('MAC learned on '+port+(p?.up!=null?(p.up?' · up':' · down'):'')+(p?.speed?' · '+p.speed:'')+' · may be shared')
    if(live){
        lines.push(live.state+' · '+live.detail)
        if(live.state==='No replies')lines.push(n.arp_match?'Router sees the device. Check ICMP filtering or sleep mode.':'Check power, IP assignment and ICMP filtering.')
        if(live.state==='Healthy path'&&grade!=='OK')lines.push('IP replies are healthy. Check the separate port or tracker warning.')
    }
    if(grade==='Unknown'&&!live&&!n.probe?.automatic)lines.push(n.ip?'Checking requires a unique private IPv4 address. See Settings → Monitoring.':'Add a private IP or verify the DHCP lease in Setup.')
    return '<div class=between><strong>Link health</strong><b style="color:'+healthColors[grade]+'">'+title+'</b></div><small>'+mediumBadge(n)+esc(lines.filter(Boolean).join(' · '))+'</small>'
}
function guidance(n){
    const reasons=n.health.issues.join(' ').toLowerCase()
    const checks=[]
    if(n.address_conflict)checks.push('Compare the saved IP with the router’s DHCP lease for this MAC.')
    if(/port down|flapping|state changed|errors|speed dropped/.test(reasons))checks.push('Check both port LEDs and negotiated speed. Reseat the cable, then try a known-good cable and check whether errors keep rising.')
    if(n.status==='Offline'||n.health.grade==='Offline')checks.push(n.role==='client'?'Wake the device and check whether it roamed to another AP. Recheck its tracker before testing the uplink.':'Check power and the upstream port, then open this device to test its IP.')
    if(/signal|tx quality|channel/.test(reasons))checks.push('Compare signal near the AP with the usual location. Check channel use if nearby clients are also slow.')
    if(/load|drops/.test(reasons))checks.push('Compare traffic with port capacity. Pause a large transfer and see whether drops or delay fall.')
    if(/icmp|loss|delay|latency/.test(reasons))checks.push('Run a live check here and on the parent. If only this device struggles, check its local connection and ICMP filtering.')
    if(n.role==='router'&&db.metrics.internet==='Offline')checks.push('Compare a local gateway ping with the WAN state in Analytics → Internet. If local replies are clean, check the modem and ISP.')
    return checks
}
function incidentCard(row,lookup){
    const [id,cause,,count,ids]=row,n=lookup.get(id)
    if(!n)return ''
    const bad=(ids||insights().deps[id]?.filter(k=>['Warning','Down','Offline'].includes(lookup.get(k)?.health?.grade))||[]).map(k=>lookup.get(k)).filter(Boolean)
    const direct=cause!=='Multiple affected paths'||n.health.grade==='Down'
    const route=d=>{
        const seen=new Set(),parts=[]
        while(d&&!seen.has(d.id)){
            seen.add(d.id)
            parts.unshift(d.name+(d.cable?.port_in?' ('+d.cable.port_in+')':''))
            if(d.id===id&&parts.length>1)break
            if(d.cable?.port_out)parts.unshift(d.cable.port_out)
            d=lookup.get(d.parent)
        }
        return parts.join(' → ')
    }
    const render=d=>{
        const h=d.health, facts=[...h.issues,...h.data]
        if(d.flow?.load!=null)facts.push('Load '+Math.round(d.flow.load)+'%')
        if(d.radio?.[1]!=null)facts.push('Channel use '+d.radio[1]+'%')
        if(/Weak Wi-Fi signal/.test(h.issues.join()))facts.push('Warning at −75 dBm or weaker')
        if(h.issues.includes('Low TX quality'))facts.push('Below 60% TX quality')
        if(h.issues.includes('High estimated load'))facts.push('At least 80% load')
        if(h.issues.some(x=>/^High .*loss/.test(x)))facts.push('Loss above 2%')
        if(h.issues.some(x=>/^High .*latency/.test(x)))facts.push('Latency above 100 ms')
        if(h.issues.includes('Busy channel'))facts.push('Channel use at least 75%')
        if(d.arp_match)facts.push('IP and MAC confirmed by MikroTik')
        const label=[d.ip,h.port||d.observed_port&&'Seen via '+d.observed_port,d.medium].filter(Boolean)
        const why=facts.join(' · ')||(h.grade==='Offline'?'Tracker reports offline':h.grade==='Down'?'Check upstream and WAN state':'No direct measurements')
        return '<div class=caseRow><strong>'+esc(d.name)+'</strong> · '+esc(h.grade)+'<small>'+esc(route(d))+' · '+esc(d.quality?.path||'Unknown')+' path</small><small>'+esc(label.join(' · '))+'</small><p>'+esc(why)+'</p>'+guidance(d).map(t=>'<p>'+t+'</p>').join('')+'<button onclick="jump('+db.nodes.indexOf(d)+')">Inspect device ↗</button></div>'
    }
    const offline=bad.filter(d=>d.health.grade==='Offline').length
    const first=bad.find(d=>d.health.grade==='Down')||bad.find(d=>d.health.grade==='Warning')||bad[0]
    const brief=direct?(cause==='Multiple affected paths'?'Link down':cause):[offline&&offline+' offline',bad.length-offline&&(bad.length-offline)+' with link alerts'].filter(Boolean).join(' · ')
    const start=direct?'Check '+n.name+' first.':first?'Start with '+first.name+'. These devices share a mapped path through '+n.name+'. The count alone does not establish an uplink fault.':'Review the latest device readings.'
    return '<details class="intelCard risk incident" data-case="'+esc(id)+'"><summary><span class=between><strong>'+esc(n.name)+'</strong><b>'+(count?count+' affected':'Local alert')+'</b></span><small>'+esc(brief)+'</small><span class=caseHint>Evidence and next steps</span></summary><p>'+esc(start)+'</p>'+render(n)+(bad.length?'<h4>Affected devices · '+bad.length+'</h4>':'')+bad.sort((a,b)=>Number(a.health.grade==='Offline')-Number(b.health.grade==='Offline')).map(render).join('')+'</details>'
}
