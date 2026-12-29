// Optional sources use existing HA entities. No credentials in panel state.
function extraSources(c){
    const tests=cat.filter(r=>r[2]==='speedtestdotnet'&&r[0].startsWith('sensor.'))
    const ids=new Map([[c.speed_entity,c.speed_entity],...tests.map(r=>[r[0],r[1]])])
    ids.delete(undefined);ids.delete('')
    return '<label class=checkLine><input type=checkbox name=watchdog '+(c.watchdog?'checked':'')+'> Independent internet watchdog</label><small>Open a TCP connection to Cloudflare, Google and Quad9 on port 443 every minute. Failed checks can also mean filtering.</small><label>Uptime goal · %<input name=uptime_goal type=number min=1 max=100 step=any value="'+esc(c.uptime_goal??99.9)+'"></label><label>Reachability sensors · up to 8, comma separated<input list=intelIds name=targets value="'+esc((c.targets||[]).join(', '))+'" placeholder="'+esc(db.metrics.auto_settings?.targets?.join(', ')||'Automatic')+'"></label>'+
        '<label>DNS lookup every minute<input name=dns placeholder="Optional hostname" value="'+esc(c.dns)+'"></label><small>Uses the Home Assistant resolver. Cached responses can be faster.</small>'+
        '<label>Daily speed test<select name=speed_entity>'+options([['','Off'],...ids],c.speed_entity||'')+'</select></label><label>Local time<select name=speed_hour>'+options(Array.from({length:24},(_,i)=>[i,String(i).padStart(2,'0')+':00']),c.speed_hour??4)+'</select></label>'+
        '<small>Requires the Home Assistant Speedtest.net integration. Tests use bandwidth. Pick one sensor to refresh the integration.</small>'
}
function evidenceView(n){
    const q=n.quality
    if(!q)return ''
    const spark=(i,label,unit)=>{
        const rows=q.series.map(r=>[r[0],r[i]]).filter(r=>Number.isFinite(r[1]))
        if(rows.length<2)return ''
        const values=rows.map(r=>r[1]),low=Math.min(...values),high=Math.max(...values)
        let path=''
        rows.forEach(([t,v],j)=>{path+=(j&&t-rows[j-1][0]<120?'L':'M')+(2+252*(t-rows[0][0])/(rows.at(-1)[0]-rows[0][0]||1))+' '+(40-34*(v-low)/(high-low||1))})
        return '<div class=spark><small>'+label+' · '+low+'–'+high+' '+unit+'</small><svg viewBox="0 0 258 46"><path d="'+path+'" stroke="#60dfc0" stroke-width="2" fill="none"/></svg></div>'
    }
    return '<details><summary>Link quality · '+(q.score==null?'No data':q.score+'/100')+'</summary><small>'+esc(q.path)+' path · '+q.signals+' measured indicators'+(q.jitter==null?'':' · '+q.jitter+' ms mean delay change')+'</small><p>Score reflects available signal, delay, loss, load and warnings. End-to-end checks include upstream links.</p>'+
        spark(1,'Signal','dBm')+spark(2,'Delay','ms')+spark(3,'Loss','%')+spark(4,'Load','%')+
        (n.management||[]).map(([k,v,u])=>'<p>'+esc(k)+' · '+esc(v)+' '+esc(u)+'</p>').join('')+'</details>'
}
function incidentView(){
    const o=db.metrics.operations
    if(!o)return ''
    const lookup=new Map(db.nodes.map(n=>[n.id,n]))
    const incidents=o.incidents.map(row=>incidentCard(row,lookup)).join('')
    return (incidents?'<h3>Check first</h3><small>Counts include devices on nested paths. The same device can appear under more than one uplink.</small><div class=cases>'+incidents+'</div>':'')+o.baseline.map(msg=>insightCard('Above baseline',msg,'gateway')).join('')
}
function internetTools(){
    const o=db.metrics.operations
    if(!o)return ''
    const down=o.targets.filter(r=>r[1]==='off').length,up=o.targets.filter(r=>r[1]==='on').length
    const finding=o.dns?.failed&&up?'DNS failed while a target remained reachable':down>=2&&!up?'Multiple targets unreachable · check gateway and provider':down&&up?'Only some targets failed · check destination availability':''
    return '<button class=accent onclick="printReport()">Print / save PDF</button>'+
    (finding?'<p class=Warning>'+finding+'</p>':'')+
    (o.targets.length||o.dns?'<h3>Internet checks</h3><div class=tiles>'+o.targets.map(([k,v])=>tile(k,v==='on'?'Reachable':v==='off'?'Failed':v)).join('')+(o.dns?tile('DNS · '+o.dns.host,o.dns.failed?'Failed':o.dns.ms+' ms'):'')+'</div>':'')+
    (o.tests.length?'<h3>Speedtest.net</h3><div class=tiles>'+o.tests.map(([k,v,u,t])=>tile(k,v+' '+u)+'<small>'+stamp(t)+'</small>').join('')+'</div>':'')+
    (o.speed_status?'<small>'+esc(o.speed_status[1])+' · '+stamp(o.speed_status[0])+'</small>':'')+
    '<details><summary>WAN address history</summary>'+o.addresses.map(([t,v])=>'<p>'+stamp(t)+' · '+esc(v)+'</p>').join('')+'</details>'+
    '<details><summary>Typical speeds by hour</summary><small>Local time · median observed throughput in Mbps</small>'+Object.entries(o.hours).map(([h,v])=>'<div class=sensor>'+h.padStart(2,'0')+':00<span>↓ '+esc(v.download??'—')+' · ↑ '+esc(v.upload??'—')+'</span></div>').join('')+'</details>'
}
function printReport(){
    const sheet=document.createElement('section')
    sheet.id='printReport'
    sheet.innerHTML='<h1>'+esc(db.metrics.sources.isp.name)+' · Network report</h1><p>'+esc(new Date().toLocaleString())+' · Home Assistant observations. Local equipment or failed probes can affect results.</p>'+ispView(true)+classicCharts()
    sheet.querySelectorAll('button,details,.pills').forEach(el=>el.remove())
    document.body.append(sheet)
    const done=()=>sheet.remove()
    window.addEventListener('afterprint',done,{once:true})
    setTimeout(done,120000)
    window.print()
}
function auditView(){
    const nodes=db.nodes
    const clients=nodes.filter(n=>n.role==='client'&&n.status==='Online'&&n.trust==='unknown')
    return heading('Review devices',clients.length+' online and unreviewed')+groupCards(clients.map(n=>insightCard(n.name,[n.vendor,n.ip,n.mac].filter(Boolean).join(' · '),n.id,'Review')).join(''))+
      '<h3>Hardware & firmware</h3>'+nodes.filter(n=>n.role!=='client'||n.firmware).map(n=>'<button class=connection onclick="jump('+nodes.indexOf(n)+')">'+esc(n.name)+'<small>'+esc([n.model||n.kind,n.firmware||'Version unavailable'].join(' · '))+'</small></button>').join('')
}
