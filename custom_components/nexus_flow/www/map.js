const $ = id => document.getElementById(id),
    cv = $('view'),
    ctx = cv.getContext('2d');
const marks = ['<path d="M9 48V16L45 48V16M19 12L55 44V12"/>', '<ellipse cx="32" cy="32" rx="29" ry="12" transform="rotate(-38 32 32)"/><circle cx="32" cy="32" r="6" fill="#60f4da"/><circle cx="50" cy="15" r="4" fill="#95aaff"/>', '<path d="M6 21Q20 7 32 21T58 21M6 33Q20 19 32 33T58 33M6 45Q20 31 32 45T58 45"/>', '<path d="M32 5L56 19V45L32 59 8 45V19Z M8 19L32 33 56 19M32 33V59M20 12L44 26V40"/>', '<path d="M13 48L13 16 51 48V16"/>' + [13, 51].map(x => [16, 48].map(y => '<circle cx="' + x + '" cy="' + y + '" r="6" fill="#102238"/>').join('')).join(''), '<path d="M6 34H18L27 12 37 52 45 30H58M11 22A24 24 0 0 1 51 16M12 47A24 24 0 0 0 54 42"/>']
$('mark').innerHTML = '<svg viewBox="0 0 64 64" stroke="url(#nodes)" stroke-width="4.7" stroke-linejoin="round" stroke-linecap="round" fill="none"><defs><linearGradient id="nodes" x2="1" y2=".8"><stop stop-color="#72ffce"/><stop offset="1" stop-color="#729aff"/></linearGradient></defs>' + marks[4] + '</svg>'
let panX = 0,
    panY = 0,
    chosen = 0,
    moving = !matchMedia('(prefers-reduced-motion: reduce)').matches,
    yaw = 0,
    pitch = .8,
    scale = 1,
    time = 0,
    W, H, F, hits = [], edges = []
let db, call, cat = [],
    nodes = [],
    labels = [],
    asset = [],
    indices = [],
    coords = [],

    tab = 'Map',
    busy = false,
    rev = 0,
    openId = '',
    refreshes = 0
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    fmt = x => x ? x.join(' ') : '—',
    stamp = x => x ? new Date(x * 1000).toLocaleString() : '—'
const tabs = ['Map','Devices','Analytics','Setup']
const keys = ['router', 'internet', 'download', 'upload', 'latency', 'loss', 'cpu', 'memory', 'temperature', 'uptime']
const titles = ['Gateway connectivity', 'Internet reachability', 'WAN download rate', 'WAN upload rate', 'Latency', 'Packet loss', 'Router CPU', 'Router memory', 'Temperature', 'Uptime']

function warn(s) {
    $('notice').textContent = s.startsWith('Updated ')?'● Live':s
    $('notice').title=s
    $('notice').style.color=s.startsWith('Updated ')?aqua:''
}

const navIcons={
    Router:"M3 12h18v8H3zM6 12V5m12 7V5M6 16h1m3 0h1",
    Links:'M2 12h5l3-8 4 16 3-8h5',
    Map:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    Devices:'M12 17H3V4h16v5 M6 21h6 M9 17v4 M15 11h7v10h-7z',
    Analytics:'M3 20V4 M3 20h18 M6 15l5-6 4 3 6-8',
    Setup:'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4',
}
function navigation(){
    $('tabs').innerHTML=tabs.map((n,i)=>'<button onclick="switchTab(tabs['+i+'])"'+(n===(tab==='Settings'?'Setup':tab)?' class="active" aria-current="page"':'')+'><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+navIcons[n]+'"/></svg>'+(n==='Map'?'Overview':n)+'</button>').join('')
}
function fullView(on=!document.body.classList.contains('big')){
    document.body.classList.toggle('big',on)
    $('expand').setAttribute('aria-label',$('expand').title=on?'Exit full view':'Full view')
    $('expand').textContent=on?'×':'⛶'
}
function toggleMotion(on=!moving){
    moving=on
    $('motion').textContent=on?'Ⅱ':'▶'
    $('motion').setAttribute('aria-label',$('motion').title=on?'Pause traffic':'Play traffic')
}
toggleMotion(moving)

function switchTab(t) {
    if(t===tab&&db){if(t==='Map'&&openId)closeCard();return}
    if(tab==='Settings'&&$('preferences')?.dataset.dirty&&!confirm('Discard unsaved settings?'))return
    if(t!==tab&&tab==='Setup'&&!departStudio())return
    if(t!==tab){clearInterval(replayTimer);replayTimer=null;lens=0}
    if(openId && tab==='Map')closeCard()
    tab = t
    window.scrollTo(0,0)
    navigation()
    if(t!=='Map') fullView(false)
    if(t==='Settings')settingsPanel='sources'
    $('overview').hidden = t !== 'Map';
    $('extra').hidden = t === 'Map'
    if (!db) return
    if (t==='Setup')setupPage()
    else if (t === 'Settings') settings()
    else if (t !== 'Map') other()
}

function parents() {
    return indices
}

function chain(i) {
    let list = [];
    while (i >= 0 && !list.includes(i)) {
        list.unshift(i);
        i = indices[i]
    }
    return list
}

let focusStart=0,savedView
function closeCard() {
    stopFocusChecks()
    tracing=false;portChoice=""
    document.body.classList.remove('focused')
    if(savedView){[scale,yaw,pitch,panX,panY]=savedView;savedView=null}
    const restore=openId && nodes[chosen]?.role==='client'&&!matches(nodes[chosen])
    openId = '';
    $('drawer').hidden = true
    if(restore)display()
}

function inspect(i) {
    tracing=false;portChoice=""
    if (!nodes[i]) return
    if(!savedView)savedView=[scale,yaw,pitch,panX,panY]
    document.body.classList.add('focused')
    scale=1;pitch=.52;yaw=-.32
    focusStart=performance.now();
    chosen = i;
    openId = nodes[i].id;
    $('drawer').hidden = false;
    showCard(true)
    $('scene').scrollIntoView({block:'nearest'})
}

function showCard(resetForm = false) {
    let n = db.nodes.find(v=>v.id===openId) || nodes[chosen];
    if (!n) return
    const ports=$('portDetails')
    ports.hidden=!['router','switch'].includes(n.role)
    if(!ports.hidden){
        const expanded=$('routerSensors')?.open
        ports.innerHTML=n.role==='router'?portDetails():'<summary>Switch connections</summary>'+portPanel(n)
        if(expanded&&$('routerSensors'))$('routerSensors').open=true
    }
    $('drawer').lastElementChild.firstElementChild.textContent=n.role==='isp'?'ISP settings':'Edit in setup'
    const opened=[...$('quick').querySelectorAll('details')].map(d=>d.open)
    focusPanel(n)
    syncFocusChecks()
    $('quick').insertAdjacentHTML('beforeend',identityPanel(n))
    if(!resetForm)$('quick').querySelectorAll('details').forEach((d,i)=>d.open=!!opened[i])
    trafficCard(n)
    $('name').textContent = n.name;
    $('subtitle').textContent = n.huawei?'Huawei 5G · Access point':n.entity || n.evidence || n.kind || ''
    let rows = {
        'Status': n.status,'Approval':n.role==='client'?n.trust:null,
        'Source': n.provider,
        'Wireless association': n.ap_conflict?'Conflicting reports':n.ap_name,
        'Association source': n.ap_source,
        'Reported locations': n.ap_reports?.join(' · '),
        'ARP reply': n.arp_reply_age!=null?n.arp_reply_age+'s ago':undefined,
        'Path evidence': n.path_reason || n.inferred || n.hive?.parent?.source,
        'Router bridge port': n.observed_port,
        'Status source': n.evidence,
        'Model': n.model,
        'Hardware': n.hardware,
        'Reserved IP': n.reserved,
        'Uplink source': n.uplink_source,
        'Backhaul': n.backhaul && fmt(n.backhaul),
        'Max backhaul': n.capacity && fmt(n.capacity),
        '2.4 GHz level': n.radio24,
        '5 GHz level': n.radio5,
        'Deco CPU': n.cpu && fmt(n.cpu),
        'Deco memory': n.memory && fmt(n.memory),
        'Reported clients': n.reported_clients && fmt(n.reported_clients),
        'Traffic source': n.rate_source,
        'Router interface': n.port,
        'Router tracker': n.router_status,
        'Router last seen': n.router_seen,
        'MikroTik signal': n.router_signal,
        'Wireless TX link': n.tx_link,
        'Wireless RX link': n.rx_link,
        'Router client RX': n.router_rates?.[0] && fmt(n.router_rates[0]),
        'Router client TX': n.router_rates?.[1] && fmt(n.router_rates[1]),
        'Firmware': n.firmware,
        'Huawei update':n.huawei?.updated?stamp(n.huawei.updated):undefined,
        'Last boot':n.huawei?.uptime_timestamp?new Date(n.huawei.uptime_timestamp).toLocaleString():undefined,
        'Uptime (seconds)':n.huawei?.uptime_timestamp?undefined:n.huawei?.uptime,
        'AP reader':n.huawei?.native?'Nexus Data Hive':undefined,
        'AP evidence':n.huawei?.coverage,
        'Readable tables':n.huawei?.tables?.join(' · '),
        'Verified Wi-Fi clients':n.huawei?.fresh && (n.huawei.stations||n.huawei.tables?.includes('wlan'))?n.huawei.stations:undefined,
        'Also seen on this bridge port':n.huawei?.shared?.join(', '),
        'LAN records':n.huawei?.total_connected,
        'Reported wired':n.huawei?.wired_connected,
        'Reported Wi-Fi':n.huawei?.wifi_users,
        '2.4 GHz radio':n.huawei?.wifi24g_status,
        '5 GHz radio':n.huawei?.wifi5g_status,
        'Network': n.ssid,
        'Download': n.rates?.[0] ? fmt(n.rates[0]) : '',
        'Upload': n.rates?.[1] ? fmt(n.rates[1]) : '',
        'IP address': n.ip,
        MAC: n.mac,
        Connection: n.link,
        Signal: n.signal,
        'Last state change': n.huawei?undefined:stamp(n.last),
        'Also reported by': n.also
    }
    if (n.role !== 'client') { rows['Local download']=rows.Download; rows['Local upload']=rows.Upload; delete rows.Download; delete rows.Upload }
    if (n.status !== 'Online') {
        delete rows['Local download']; delete rows['Local upload']
        delete rows.Download;
        delete rows['Router client RX']; delete rows['Router client TX']; delete rows.Upload
    }
    if (n.role !== 'client' && n.role!=='isp') {
        const associated=db.nodes.filter(v=>v.ap_id===n.id)
        if(associated.length)rows['Associated Wi-Fi clients']=associated.map(v=>v.name).join(', ')
        const linked=db.nodes.filter(v=>v.parent===n.id&&!v.logical_path)
        rows['Direct devices · online / total']=linked.filter(v=>v.status==='Online').length+' / '+linked.length
    }
    if(n.role==='router'&&n.provider)rows['Data source']=n.provider
    if(n.role==='router')rows['Active WAN']=db.metrics.sources?.wan;
    if (n.role === 'router') keys.slice(6).forEach((k, i) => rows[titles[i + 6]] = fmt(db.metrics[k]))
    if(n.role==='isp') rows={Internet:n.status,'WAN IP':n.ip||'Unavailable','Address source':n.evidence,'Active interface':db.metrics.sources.wan||'Unknown'}
    const h=n.direct||{},p=n.profile||{}
    const expanded=$('linkHealth').querySelector('details')?.open
    $('linkHealth').innerHTML=linkSummary(n.role==='isp'?db.nodes[0]:n)+evidenceView(n)
    if(expanded&&!resetForm&&$('linkHealth').querySelector('details'))$('linkHealth').querySelector('details').open=true
    $('profileDetails').innerHTML=profileDetails(n)
    Object.assign(rows,{
       'Wi-Fi channel':n.radio?.[0],'Channel use (%)':n.radio?.[1],'Radio signal (dBm)':n.radio?.[2],
       'Downstream devices': joinNames(insights().deps[n.id]||[]),
       'Category':n.kind,'Classification':n.confidence,'Model evidence':n.model_reason,'Vendor':n.vendor,'MAC type':n.mac_type,
       'Hostname':n.hostname,'Discovery':n.discovery,'Router tables':h.sources?.join(' · '),
       'Bridge port':h.bridge_port,'Bridge':h.bridge,'VLAN':h.vlan,'ARP':h.arp,'ARP interface':h.arp_interface,
       'DHCP server':h.dhcp_server,'Lease remaining':h.lease,'Lease last seen':h.lease_seen,
       'Wi-Fi interface':h.wifi,'Wi-Fi uptime':h.uptime,'TX quality (%)':n.ccq,
       'Recent protocol hints':n.protocols?.join(' · '),'Advertised services':n.services?.join(' · '),'First detected':p.first&&stamp(p.first),'Last online':p.seen&&stamp(p.seen),
       'Observed online':p.since&&n.status==='Online'?duration(Math.max(0,Date.now()/1000-p.since)):undefined,
       'Previous uplink':p.previous,'Last known uplink':n.status!=='Online'?p.parent:undefined,
       'Today · estimate':p.today&&usage(p.today)})
    for(const [k,v] of Object.entries(n.observations||{})){
        if(!Object.hasOwn(rows,k)&&(!Object.values(rows).includes(v)||k.startsWith('Remembered')))rows[k]=v
    }
    if(rows.Signal===rows['MikroTik signal'])delete rows['MikroTik signal']
    $('data').innerHTML = Object.entries(rows).filter(([k, v]) => v != null && v !== '').map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('')
    const hidden=n.role==='client' && !matches(n)
    const path=hidden?chain(nodes.findIndex(v=>v.id===n.parent)):chain(chosen)
    $('pathTitle').textContent = hidden ? 'Outside current filter' : nodes[path[0]]?.role==='isp' ? 'Connection path' : 'Partial path · uplink unassigned'
    const crumbs=path.map(i => '<button onclick="inspect(' + i + ')">' + esc(nodes[i].name) + '</button>')
    if(hidden) crumbs.push(esc(n.name))
    $('route').innerHTML=crumbs.join(' → ')
    $('go').hidden = !n.url;
    $('go').removeAttribute('href')
    if (n.url) $('go').href = n.url
    $('web').hidden=!n.url||n.role==='isp'
    if(resetForm) $('drawer').querySelectorAll('details').forEach(el=>el.open=false)
    if(resetForm)$('drawer').scrollTop=0
}
function communicating(n) {
    return n.status==='Online' && Boolean(n.flow?.rates?.some(rate=>rate?.[0]>0))
}

const choices=['All','Online','Active','Offline','Network equipment only']
let mediumFilter='', mode=0, parentFilter='', search='', hours=24, eventFilter='All', settingsPanel='sources'
try{
    const saved=JSON.parse(localStorage.getItem('nf.view')||'{}')
    if(choices.includes(saved.mode))mode=choices.indexOf(saved.mode)
    if(['Wi-Fi','Ethernet','Fibre','Unknown','Link issues'].includes(saved.medium))mediumFilter=saved.medium
    if(typeof saved.parent==='string')parentFilter=saved.parent
}catch{}
function matches(n){
    const parent=db.nodes.find(d=>d.id===n.parent)
    if(mediumFilter==='Link issues'?!['Down','Warning'].includes(n.health?.grade):mediumFilter && n.medium!==mediumFilter)return false
    if(parentFilter && (n.parent||'unassigned')!==parentFilter)return false
    if(mode===4 || mode===1&&n.status!=='Online'||mode===2&&!communicating(n)||mode===3&&n.status!=='Offline')return false
    return [n.name,n.ip,n.mac,n.entity,n.ap_name,n.ap_source,parent?.name].join(' ').toLowerCase().includes(search.trim().toLowerCase())
}
function visibleDevice(n){
    if(n.role==='client')return matches(n)
    if(mediumFilter==='Link issues'&&!['Down','Warning'].includes(n.health.grade))return false
    return [n.name,n.ip,n.mac,n.entity].join(' ').toLowerCase().includes(search.trim().toLowerCase())
}
function chooseFilter(next,upstream='',query='',medium=''){
    mode=next
    parentFilter=mode===4?'':upstream
    mediumFilter=mode===4?'':medium
    search=query
    try{ localStorage.setItem('nf.view',JSON.stringify({mode:choices[mode],parent:parentFilter,medium:mediumFilter})) }catch{}
    $('filters').close()
    closeCard()
    reset()
    display()
}
function openFilter(){
    const box=$('filters')
    $('statusChoice').innerHTML=choices.map((title,i)=>'<label><input type=radio name=clientMode value="'+i+'" '+(mode===i?'checked':'')+'>'+title+'</label>').join('')
    $('uplinkChoice').innerHTML=options([['','All uplinks'],...db.nodes.filter(n=>n.role!=='client').map(n=>[n.id,n.name]),['unassigned','Unassigned']],parentFilter)
    $('heat').checked=heat
    $('mediumChoice').value=mediumFilter
    $('query').value=search
    box.showModal()
    previewFilter()
}
function previewFilter(){
    const equipment=$('viewForm').elements.clientMode.value==='4'
    $('uplinkChoice').disabled=equipment
    $('mediumChoice').disabled=equipment
    $('query').disabled=equipment
}
function filterText(){
    const label=mode===4?'Equipment':choices[mode]
    return label+(mediumFilter?' · '+mediumFilter:'')+(parentFilter||search?' •':'')
}
function applyView(e){
    e.preventDefault()
    const i=Number($('viewForm').elements.clientMode.value)
    heat=$('heat').checked
    chooseFilter(i,$('uplinkChoice').value,i===4?'':$('query').value,$('mediumChoice').value)
}

function display() {
    const all=db.nodes, nets=all.filter(n=>n.role!=='client'),clients=all.filter(n=>n.role==='client')
    if(parentFilter && parentFilter!=='unassigned'&&!nets.some(n=>n.id===parentFilter))parentFilter=''
    const active=clients.filter(n=>n.id===openId||matches(n))
    const omitted=clients.length-active.length
    $('hiddenClients').hidden=!omitted
    $('hiddenReason').textContent=omitted+' hidden'+(mode===2?' · Active requires traffic':' by filters')
    $('filterValue').textContent='Filter · '+filterText()
    const isp=db.metrics.sources.isp
    nodes=nets.concat(active,[{id:'isp',name:isp.name,ip:isp.ip,role:'isp',status:db.metrics.internet,asset:9,
        evidence:isp.source,flow:all[0].flow,parent:''}])
    labels=nodes.map(n=>n.role==='client'?n.name:n.name.replace(/ +Deco$/i,''))
    asset = nodes.map(n => n.asset)
    indices = nodes.map(n => nodes.findIndex(v => v.id === n.parent))
    indices[0]=nodes.length-1
    chosen = Math.max(0, nodes.findIndex(n => n.id === openId))
    if (openId && openId!=='isp' && !all.some(n=>n.id===openId)) closeCard()
    let m = db.metrics
    $('health').textContent=m.internet
    $('health').style.color=m.internet==='Offline'?'#ff8a8a':m.internet==='Online'?'':'#b1c2cf'
    $('count').textContent=active.length+' / '+clients.length
    for(const [id,v] of [['down',m.download],['up',m.upload]]){
        $(id).innerHTML=v?String(Number(v[0].toFixed(v[0]<1?3:2)))+' <em>Mbps</em>':'—'
    }
    if (openId) showCard()
    if(tab==='Settings'&&$('sourceLive')&&!$('matchedSensors')?.open)$('sourceLive').innerHTML=sourcePanel()
    if (tab !== 'Setup' && tab !== 'Settings' && tab !== 'Map' && !(tab==='Analytics' && [5,6].includes(lens))) other()
}

function jump(j) {
    let n = db.nodes[j];
    if (!n) return
    switchTab('Map');
    openId=n.id
    display();
    reset();
    const index=nodes.findIndex(v=>v.id===n.id)
    if(index>=0) inspect(index)
    else {
        $('drawer').hidden=false
        showCard(true)
    }
}

const glyphs=[
 navIcons.Router,'M6 5a6 2 0 1 0 12 0 6 2 0 1 0-12 0M6 5v14a6 2 0 0 0 12 0V5M12 17h.1',
 'M4 5h16v12H4zM2 20h20','M7 2h10v20H7zM11 19h2','M2 4h20v13H2zM12 17v3M8 21h8',
 'M3 7h18v10H3zM6 13h2','M5 2h14v20H5zM11 19h2','M4 3h16v8H4z M4 13h16v8H4zM7 7h2m-2 10h2',
 'M3 5h13v13H3zM16 10l5-3v10l-5-3',
 'M7 6h10q3 0 4 6l1 6q-2 3-6-3H8q-4 6-6 3l1-6q1-6 4-6M6 11h4m-2-2v4m8-3h.1m2 2h.1',
 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6zM17 10h1',
 'M2 11L12 3l10 8M5 9v12h14V9M9 13q3-3 6 0m-3 3h.1','M2 7h20v10H2zM6 11v2m4-2v2m4-2v2m4-2v2','M2 8q10-9 20 0M5 12q7-6 14 0M9 16q3-3 6 0M12 20h.1'
]
function glyph(path){
    return '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>'
}
function badge(n){
    const state=communicating(n)&&n.role==='client'?'Active':n.status
    return '<span class="state '+state+'">'+esc(state)+'</span>'
}
function tile(title,value){
    return '<div class=tile><small>'+esc(title)+'</small><strong>'+esc(value)+'</strong></div>'
}
function heading(title,note,actions=''){
    return '<div class=between><div><h2>'+esc(title)+'</h2><small>'+esc(note)+'</small></div>'+actions+'</div>'
}
function ratePair(n){
    const rates=n.status==='Offline'?[]:n.flow?.rates||[]
    if(!rates.some(Boolean))return ''
    return '<span class=pair>↓ '+esc(fmt(rates[0]))+' <span>↑ '+esc(fmt(rates[1]))+'</span></span>'
}
const mediumIcon=link=>link==='Wi-Fi'?'M2 8q10-9 20 0M5 12q7-6 14 0M9 16q3-3 6 0M12 20h.1':'M4 4h16v12h-5v4H9v-4H4zM8 4v5m4-5v5m4-5v5'
function mediumBadge(n){
    const type=n.medium||'Unknown'
    return type==='Unknown'?'':'<span class="medium '+(type==='Wi-Fi'?'radio':'cable')+'">'+glyph(mediumIcon(type))+type+'</span> '
}
function linkBadge(h){
    return '<span class="quality '+h.grade+'">'+h.grade+'</span>'
}
function linkSummary(n){
    const h=n.health
    if(!h)return ''
    const hw=n.huawei
    const note=hw?(!hw.fresh?'Huawei data is stale or unavailable':hw.integration_health==='on'?'Huawei reports an integration issue. Some readings may be missing.':!hw.stations?'No active Wi-Fi associations reported. LAN totals may include other devices.':''):''
    return '<div class=linkHealth><div id=pathEvidence>'+pathEvidence(n)+'</div>'+(note?'<small class=Warning>'+esc(note)+'</small>':'')+'</div>'

}
function duration(seconds){
    if(seconds<60)return Math.floor(seconds)+'s'
    return (seconds>=3600?Math.floor(seconds/3600)+'h ':'')+Math.floor(seconds%3600/60)+'m'
}
function usage(v){
    if(!v)return 'No samples'
    const direction=i=>v[i+2]?Number(v[i].toFixed(2))+' MB':'—'
    return '↓ '+direction(0)+' · ↑ '+direction(1)
}
async function review(i,value){
    const n=db.nodes.find(x=>x.id===openId)
    if(!n?.similar?.[i])return
    const cfg=structuredClone(db.cfg)
    cfg.reviews??={}
    const key=[n.mac,n.similar[i].mac].map(m=>m.replace(/[^a-f0-9]/gi,'').toLowerCase()).sort().join('-')
    if(value)cfg.reviews[key]=value
    else delete cfg.reviews[key]
    await save(cfg)
}
function profileDetails(n){
    const p=n.profile||{}
    const similar=(n.similar||[]).map((x,i)=>{
        const key=[n.mac,x.mac].map(m=>m.replace(/[^a-f0-9]/gi,'').toLowerCase()).sort().join('-')
        const status=db.cfg.reviews?.[key]
        return '<p>'+esc(x.name)+' · '+esc(x.mac)+'</p>'+(status?(status==='same'?'Same device':'Separate device')+' <button onclick="review('+i+',null)">Undo</button>':'<button onclick="review('+i+',\'same\')">Same device</button> <button onclick="review('+i+',\'different\')">Separate</button>')
    }).join('')
    return (similar?'<h3>Similar identity</h3><small>Review matching names. Traffic stays separate.</small>'+similar:'')+
        (p.history?.length?'<h3>Device history</h3>'+p.history.slice(0,10).map(([t,label])=>'<p>'+esc(label)+'<br><small>'+esc(stamp(t))+'</small></p>').join(''):'')+
        (p.daily?'<h3>Estimated transfers</h3><small>Sampled traffic · gaps excluded</small>'+Object.entries(p.daily).reverse().map(([date,v])=>'<p>'+esc(date)+'<br>'+usage(v)+'</p>').join(''):'')
}
function portDetails(){
    const ports=Object.entries(db.metrics.ports||{})
    const sockets=portPanel(db.nodes[0])
    const sensors=cat.filter(x=>x[2]?.includes('mikrotik')&&x[0].startsWith('sensor.'))
    const raw=sensors.length?'<details id=routerSensors><summary>All MikroTik sensors</summary>'+sensors.map(r=>'<div class=sensor><span>'+esc(r[1])+'<small>'+esc(r[0])+'</small></span><strong>'+esc(r.slice(3).join(' '))+'</strong></div>').join('')+'</details>':''
    const warn=ports.filter(([k,v])=>v.issues.length).length
    return '<summary>Router ports'+(warn?' · '+warn+' flagged':'')+'</summary><small>Recent changes stay flagged for five minutes. Unused ports may be down.</small>'+sockets+raw
}
function drawMedium(ctx,n,X,Y,k){
    if(!['Wi-Fi','Ethernet'].includes(n.medium))return
    const wifi=n.medium==='Wi-Fi'
    ctx.save()
    ctx.translate(X+Math.max(10,k*23),Y-Math.max(11,k*28))
    paintDot(ctx,[0,0],9,'#081624')
    ctx.scale(.58,.58);ctx.translate(-12,-12)
    ctx.lineWidth=2.7;ctx.lineCap='round';ctx.strokeStyle=wifi?'#87bcff':'#63efc6'
    ctx.stroke(new Path2D(mediumIcon(n.medium)))
    ctx.restore()
}

function inventory(){
    const list=db.nodes.map((n,i)=>[n,i]).filter(([n])=>visibleDevice(n))
    const count=list.filter(([n])=>n.status==='Online').length
    let body=heading(tab,count+' online · '+list.length+' shown','<button onclick="openFilter()">Filter · '+filterText()+'</button>')
    const equipment=db.nodes.filter(n=>n.role!=='client').length
    const hidden=db.nodes.length-list.length
    body+='<div class=inventoryNote><span>'+equipment+' equipment · '+(db.nodes.length-equipment)+' clients · '+(db.metrics.archive||[]).length+' previously seen</span>'+
        (hidden?'<button onclick="chooseFilter(0)">Show all · '+hidden+' hidden</button>':'')+'</div>'
    body+='<div class=inventory>'
    for(const [n,i] of list){
        const parent=db.nodes.find(x=>x.id===n.parent)
        const link=n.role==='router'?'Internet':parent?.name||'Unassigned'
        const radio=n.ap_conflict?'AP conflict':n.ap_name?(n.ap_source==='MikroTik radio'?'Radio · ':'AP · ')+n.ap_name:n.role==='client'&&n.medium==='Wi-Fi'&&db.metrics.hiveAssociations?'AP unconfirmed':''
        const hint=[radio,radio&&(!parent||n.ap_id===parent.id)?'':link,n.logical_path?n.inferred:n.inferred?'Inferred':n.path_reason,n.link===n.medium?'':n.link,n.observed_port?'Router port '+n.observed_port:''].filter(Boolean).join(' · ')
        const sub=[n.role==='main'?'Main Deco':n.role==='deco'?'Satellite':n.kind,n.ip,n.mac===n.name?'':n.mac].filter(Boolean).join(' · ')
        const icon='<span class=glyph>'+glyph(glyphs[n.asset]||glyphs[({32:2,33:3,34:3,35:11,36:8,37:7,38:12,39:11})[n.asset]]||'M3 4h18v16H3zM8 12h8')+'</span>'
        const name='<span class=identity><strong>'+esc(n.name)+'</strong><small>'+esc(sub)+'</small></span>'
        body+='<button class="unit" onclick="jump('+i+')">'+icon+name+badge(n)+
          '<span class=routeLine>'+mediumBadge(n)+esc(hint)+'</span>'+ratePair(n)
        const associations=n.role==='client'?[]:db.nodes.filter(d=>d.ap_id===n.id)
        if(associations.length)body+='<span class=summaryLine>'+associations.length+' on Wi-Fi · '+esc(associations.map(d=>d.name).join(', '))+'</span>'
        if(['main','deco'].includes(n.role)){
            const attached=n.reported_clients?.[0]??db.nodes.filter(d=>d.parent===n.id&&!d.logical_path&&d.role==='client'&&d.status==='Online').length
            body+='<span class=summaryLine>'+esc(attached)+(Number(attached)===1?' client':' clients')+esc(n.backhaul?' · '+fmt(n.backhaul)+' link':n.radio5?' · 5 GHz signal '+n.radio5:'')+'</span>'
        }
        if(['Down','Warning'].includes(n.health.grade))body+='<span class="issue '+n.health.grade+'">'+esc(n.health.issues.join(' · ')||n.health.grade)+'</span>'
        body+='</button>'
    }
    const archive=db.metrics.archive||[]
    const old= archive.length && mode===0 && !parentFilter && !mediumFilter?'<details><summary>Previously seen · '+archive.length+'</summary>'+archive.filter(n=>[n.name,n.mac,n.ip].join(' ').toLowerCase().includes(search.trim().toLowerCase())).map(n=>'<div class=sensor><span>'+esc(n.name)+'<small>'+esc(n.mac)+'</small></span><small>'+esc(n.seen?stamp(n.seen):'Registered only')+'</small></div>').join('')+'</details>':''
    return body+'</div>'+old+(list.length?'':'<p>No matching devices.</p>')
}
function chart(samples,index,key){
    const values=samples.map(s=>s[index+2]).filter(Number.isFinite)
    const current=db.metrics[key],unit=current?.[1]||['Mbps','Mbps','ms','%'][index]
    const color=['#54e9c5','#88b5ff','#c59aff','#ffad7e'][index]
    const label=['Download','Upload','Latency','Packet loss'][index]
    let html='<section class=plot style="--line:'+color+'"><small>'+label+'</small><strong>'+esc(fmt(current))+'</strong>'
    if(!values.length)return current?html+'</section>':''
    const peak=Math.max(...values),mean=values.reduce((a,b)=>a+b,0)/values.length
    const start=Date.now()/1000-hours*3600
    let path='',last=null
    for(const row of samples){
        const v=row[index+2]
        if(!Number.isFinite(v)){last=null;continue}
        const x=400*(row[0]-start)/(hours*3600),y=91-v*84/(peak||1)
        path+=(last&&row[0]-last<115?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)+'h.4'
        last=row[0]
    }
    return html+'<svg width="100%" height="94" viewBox="0 0 400 96" preserveAspectRatio="none" role="img" aria-label="'+label+' over '+hours+' hours"><path d="M0 8H400M0 50H400M0 92H400" stroke="#264058" stroke-dasharray="3 4"/><path d="'+path+'" fill="none" stroke="'+color+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class=between><small>'+hours+'h ago</small><small>Now</small></div><div class=summaryLine>Average '+Number(mean.toFixed(3))+' · Peak '+peak+' '+esc(unit)+'</div></section>'
}
function classicCharts(){
    const ss=db.samples.filter(s=>s[0]>=Date.now()/1000-hours*3600)
    const known=ss.filter(s=>s[1]!=='Unknown')
    const availability=known.length?(known.filter(s=>s[1]==='Online').length*100/known.length).toFixed(1)+'%':'—'
    const charts=keys.slice(2,6).map((k,i)=>chart(ss,i,k)).join('')
    return heading('Recent readings',known.length?availability+' internet availability':'Waiting for internet samples','<div class=pills>'+[1,6,24].map(h=>'<button class="'+(h===hours?'active':'')+'" onclick="hours='+h+';other()">'+h+'h</button>').join('')+'</div>')+
      '<div class=cards>'+(charts||'<p>Choose sensors in Setup → Settings → Data sources → Sensor overrides.</p>')+'</div><details><summary>How these readings work</summary><p>Availability excludes unknown internet samples. Gaps indicate missing data.</p></details>'
}
function timeline(){
    const events=db.events.filter(e=>eventFilter==='All'||e[2].startsWith(eventFilter))
    let day='',html=heading('Events',events.length+' matching changes','<select aria-label="Event type" onchange="eventFilter=this.value;other()">'+options(['All','Link','Online','Offline','Moved','New device','Configuration','Unknown'].map(x=>[x,x]),eventFilter)+'</select>')
    for(const [time,name,reason] of events){
        const date=new Date(time*1000),d=date.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'})
        if(d!==day) html+='<h3>'+esc(day=d)+'</h3>'
        html+='<div class=event><small>'+esc(date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))+'</small><span class="pin '+(reason==='Offline'?'Offline':reason==='Online'?'Online':'')+'"></span><span><strong>'+esc(name)+'</strong><small>'+esc(reason)+'</small></span></div>'
    }
    return html+(events.length?'':'<p>No events in this view yet.</p>')
}
function other(){
    const scroll=document.querySelector('.flowBox')?.scrollTop||0
    const opened=[...$('extra').querySelectorAll('details')].filter(el=>el.open).map(el=>el.dataset.case??el.querySelector('summary')?.textContent)
    $('extra').innerHTML=tab==='Devices'?inventory():analytics()
    if(document.querySelector('.flowBox'))document.querySelector('.flowBox').scrollTop=scroll
    for(const el of $('extra').querySelectorAll('details'))if(opened.includes(el.dataset.case??el.querySelector('summary')?.textContent))el.open=true
}
function options(list, v) {
    return list.map(([id, label]) => '<option value="' + esc(id) + '" ' + (v === id ? 'selected' : '') + '>' + esc(label) + '</option>').join('')
}

function sourcePanel(){
    const m=db.metrics,r=m.direct||{},counts=m.sources?.counts||{},d=m.discovery||{}
    const cards=[['Monitoring',r.monitoring||'Nexus Flow'],['RouterOS',r.status==='Connected'?(r.tables?.length||0)+' tables':r.status||'Off'],['Traffic Flow',m.exports?.state||'Off']]
    if(r.hive?.length){
        const clients=db.nodes.filter(n=>n.role==='client'&&n.status==='Online')
        const missing=clients.filter(n=>!n.parent).length
        const inferred=clients.filter(n=>n.parent&&n.inferred).length
        cards.push(['Online client paths',(clients.length-inferred-missing)+' reported or assigned · '+inferred+' inferred · '+missing+' unlinked'])
    }
    if(r.hive?.length)cards.push(['MikroTik / Deco data received',(r.cached_clients||0)+' trackers · '+(r.cached_readings||0)+' readings'])
    for(const source of r.hive||[]){
        const age=source.age==null?'No readings':(source.current?'Updated ':'Stale · ')+source.age+'s ago'
        cards.push([source.title,[age,source.stations==null?'':source.stations+' records',source.coverage].filter(Boolean).join(' · ')])
    }
    for(const [label,count] of [['Deco',counts.tplink_deco],['MikroTik',counts.mikrotik_extended],['Huawei',db.nodes.filter(n=>n.huawei?.fresh&&!n.huawei.native).length]])
        if(count)cards.push([label,count+(label==='Huawei'?' AP':' entities')])
    if(d['SNMP targets'])cards.push(['SNMP',d.SNMP+' / '+d['SNMP targets']+' responding'])
    for(const n of db.nodes.filter(n=>n.huawei?.native))cards.push([n.name,n.huawei.fresh?n.huawei.coverage:'Nexus Data Hive · stale'])
    const active=Object.entries(m.auto_settings||{}).map(([k,v])=>[k, Object.values(v).flatMap(x=>typeof x==='object'?Object.values(x):[x])])
    const mapped=Object.entries(m.sources?.automatic||{}).filter(([k])=>!db.cfg.map?.[k])
    const summary=[...mapped.map(([k,id])=>[titles[keys.indexOf(k)]||k,id]),...active.map(([k,ids])=>[({radio:'Radio',streams:'Camera links',targets:'Reachability'})[k]||k,ids.join(', ')])]
    const list=summary.length?'<details id=matchedSensors><summary>Automatic matches · '+summary.length+'</summary>'+summary.map(([k,id])=>'<p><b>'+esc(k)+'</b><br><small>'+esc(id)+'</small></p>').join('')+'</details>':''
    return list+'<div class="sources">'+cards.map(([k,v])=>'<div><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></div>').join('')+'</div>'+
      '<p class=chips>'+Object.entries(d).filter(([k,v])=>v&&!k.startsWith('SNMP')).map(([k,v])=>'<span>'+esc(k)+' · '+esc(v)+'</span>').join('')+'</p>'
}
function autoHint(key){
    const detected=db.metrics.sources?.automatic?.[key] || (key==='router' && db.nodes[0]?.evidence ? db.nodes[0].entity : '')
    const label=cat.find(x=>x[0]===detected&&x[2]==='hive_gateway')?.[1]
    return detected?'Auto · '+(label||detected):'Choose entity'
}
function settings() {
    rev=db.revision
    const c=db.cfg,isp=db.metrics.sources.isp
    const a=c.intel||{}
    const section=(id,label,hint,body)=>'<details name="networkPrefs" id="'+id+'" '+(id===settingsPanel?'open':'')+'><summary>'+label+'<small>'+esc(hint)+'</small></summary><div class=prefBody>'+body+'</div></details>'
    const provider='<small>Leave blank for automatic WAN detection. Plan speeds are optional and only needed for plan comparisons.</small><div class=fields><label>ISP name<input id=ispName maxlength=64 placeholder="Automatic" value="'+esc(c.isp_name)+'"></label><label>WAN IP override<input id=wanIp maxlength=64 placeholder="'+esc(isp.ip||'Automatic')+'" value="'+esc(c.wan_ip)+'"></label>'+
      ['download','upload'].map(k=>'<label>Plan '+k+' · Mbps<input type=number min=0.01 max=1000000 step=any name="'+k+'" value="'+esc(a[k])+'" placeholder="Optional"></label>').join('')+'</div><details><summary>Internet checks and schedules</summary>'+extraSources(a)+'</details>'
    const monitor='<label class=checkLine><input type=checkbox name=auto_ping '+(a.auto_ping!==false?'checked':'')+'> Automatic link health</label><small>Test known equipment and online clients from Home Assistant about once a minute. Only unique private IPv4 addresses qualify. Fixed device checks run separately.</small>'+
      '<label class=checkLine><input type=checkbox id=alerts '+(c.alerts?'checked':'')+'> Equipment or critical device offline for 2 minutes</label>'+
      '<label class=checkLine><input type=checkbox name=fresh '+(a.new?'checked':'')+'> New client detected</label>'+sourceView()
    const gateways=cat.filter(x=>x[2]==='hive_gateway')
    const selected=c.map.router||''
    const choices=[['','Automatic gateway'],...gateways.map(x=>[x[0],x[1]+' · '+x[3]])]
    if(selected&&!choices.some(x=>x[0]===selected))choices.push([selected,'Current override · '+selected])
    const picker=gateways.length?'<label>Data Hive gateway<select id=hiveGateway>'+options(choices,selected)+'</select></label>':''
    const sources=picker+'<label class=checkLine><input type=checkbox name=auto '+(a.auto!==false?'checked':'')+'> Automatically match available sensors</label><small>Manual assignments take priority. Clear a field to resume matching.</small><div id=sourceLive>'+sourcePanel()+'</div><a href="/config/integrations/integration/nexus_flow" target="_blank" rel="noopener">Configure RouterOS and SNMP ↗</a>'+
      '<label class=checkLine><input type=checkbox name=reverse_dns '+(a.reverse_dns?'checked':'')+'> Look up local hostnames via reverse DNS</label><small>Uses the Home Assistant resolver for online private addresses.</small>'+
      '<details><summary>Sensor overrides · '+keys.filter(k=>c.map[k]).length+'</summary><div class=fields>'+keys.map((k,j)=>'<label>'+titles[j]+'<input list=intelIds id=m'+j+' value="'+esc(c.map[k])+'" placeholder="'+esc(autoHint(k))+'"></label>').join('')+'</div></details>'
    $('extra').innerHTML=heading('Settings','Shared in Home Assistant','<button onclick="switchTab(tabs[3])">Back to setup</button>')+
      '<form id=preferences data-revision="'+rev+'" onsubmit="saveIntel(event)"><datalist id=intelIds>'+cat.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('')+'</datalist>'+
      section('sources','Data sources',a.auto===false?'Manual overrides':'Automatic matching on',sources)+
      section('provider','Internet',[c.isp_name||isp.source,db.metrics.sources.wan].filter(Boolean).join(' · '),provider)+
      section('monitor','Monitoring',(a.auto_ping===false?'Automatic checks off':'Automatic checks on')+' · '+[c.alerts,a.new].filter(Boolean).length+' alerts',monitor)+
      backupSection()+
      '<div class=prefSave><span role=status>Saved</span><button type=submit class=accent disabled>Save changes</button></div></form>'
    const form=$('preferences')
    form._nodes=db.nodes.slice()
    if($('hiveGateway'))$('hiveGateway').onchange=e=>{
        $('m0').value=e.target.value
        $('m0').dispatchEvent(new Event('input',{bubbles:true}))
    }
    form.oninput=()=>{form.dataset.dirty=1;form.querySelector('button[type=submit]').disabled=false;form.querySelector('[role=status]').textContent='Unsaved changes'}
    const update=()=>form.elements.speed_hour.closest('label').hidden=!form.elements.speed_entity.value
    form.elements.speed_entity.onchange=update
    update()
    form.addEventListener('invalid',e=>{for(let el=e.target;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true},true)
    form.querySelectorAll(':scope > details').forEach(d=>d.ontoggle=()=>{if(d.open)settingsPanel=d.id})
}

function valid(id) {
    return cat.some(x => x[0] === id)
}

function saveMetrics(intel) {
    let c = structuredClone(db.cfg)
    for (let [j, k] of keys.entries()) {
        let v = $('m' + j).value.trim();
        if (v && !valid(v) && v !== c.map[k]) return alert('Unknown entity ' + v);
        c.map[k] = v
    }
    c.isp_name=$('ispName').value.trim()
    c.wan_ip=$('wanIp').value.trim()
    c.alerts = $('alerts').checked;
    c.intel=intel
    return save(c, rev)
}

async function save(cfg, revision = db.revision, restore=false) {
    if (busy) return alert('Refreshing data. Please retry in a moment.')
    busy = true
    try {
        let r = await call({
            type: 'nexus_flow/save',
            cfg,restore,
            revision
        });
        cat = r.catalog;
        db = r;
        rev = r.revision;
        display();
        if(tab==='Settings')settings()
        warn('Saved in Home Assistant');
        return true
    } catch (e) {
        if(tab==="Setup"&&$("buildMsg"))$("buildMsg").textContent=e.message||String(e);else alert(e.message || String(e));
        return false
    } finally {
        busy = false
    }
}
async function update() {
    if (busy) return
    busy = true
    try {
        let r = await call({
            type: 'nexus_flow/read',
            catalog: refreshes++ % 6 === 0 || !db
        })
        if (r.catalog) cat = r.catalog
        let firstLoad = !db;
        db = r;
        display();
        if(firstLoad && tab==='Setup')setupPage()
        if (firstLoad && tab === 'Settings') settings();
        warn('Updated ' + new Date().toLocaleTimeString())
    } catch (e) {
        warn('Data unavailable · ' + (e.message || String(e)) + ' · Retrying…')
    } finally {
        busy = false
    }
}
window.startNexus = (fn, menu) => {
    call = fn;
    $('menu').onclick = menu;
    switchTab('Map');
    update();
    setInterval(() => {
        if (!document.hidden) update()
    }, 10000)
}

let rowSpace=100, colSpace=100, tracks=[]
function positions(){
    const out=[], rows=[], slots=[], columns=W<480?2:W<620?3:W<960?5:7
    const nets=[], clients=new Map(), children=new Map()
    indices.forEach((p,i)=>{
        const table=nodes[i].role==='client'?clients:children
        if(!table.has(p))table.set(p,[])
        table.get(p).push(i)
    })
    // Keep complete subtrees contiguous so the outer paths nest.
    const stack=[...(children.get(-1)||[])].sort((a,b)=>a-b)
    while(stack.length){
        const i=stack.pop()
        nets.push(i)
        stack.push(...(children.get(i)||[]).slice().reverse())
    }
    for(const i of [...nets,-1]){
        const kids=clients.get(i)||[]
        if(i<0&&!kids.length)continue
        if(i>=0)slots[i]=[0,rows.length]
        for(let j=0;j<Math.max(1,kids.length);j+=columns)rows.push(kids.slice(j,j+columns))
    }
    const cols=Math.max(1,...rows.map(r=>r.length))
    const hasClients=clients.size>0
    const margin=hasClients?Math.min(52,W*.105):0
    colSpace=(W-margin)/(cols+1)
    rowSpace=(H-145)/Math.max(1,rows.length-1)
    rows.forEach((row,r)=>row.forEach((i,j)=>slots[i]=[1+(j+.5)*cols/row.length-.5,r]))
    const base=Math.max(.16,Math.min(1.12,colSpace/135,rowSpace/137))
    F=base*scale
    const coords=slots.map(([col,row])=>[
        hasClients?margin+(col+.5)*colSpace-W/2:Math.min(60,W*.08),
        41+row*rowSpace-H*.49])
    function floor(x,y){
        const depth=y/(base*sin(.79)+y*cos(.79)/1800)
        return [x*(1-depth*cos(.79)/1800)/base,23,depth]
    }
    tracks=[]
    const lanes=[]
    const ordered=nets.filter(i=>indices[i]>=0).sort((a,b)=>
        (slots[a][1]-slots[indices[a]][1])-(slots[b][1]-slots[indices[b]][1]))
    for(const i of ordered){
        const start=slots[indices[i]][1],end=slots[i][1]
        let lane=0
        while(lanes[lane]?.some(([a,b])=>a<end&&start<b))lane++
        ;(lanes[lane]??=[]).push([start,end])
        slots[i][2]=lane
    }
    for(let i=0;i<nodes.length;i++){
        const [x,y]=coords[i], p=indices[i]
        out[i]=floor(x,y)
        if(p<0)continue
        const [a,b]=coords[p]
        let points
        if(nodes[i].role!=='client'){
            const distance=Math.min(128,a+W/2-9)
            const inner=Math.min(distance*.64,Math.max(34,colSpace*.55))
            const lane=slots[i][2]
            const left=a-inner-(distance-inner)*lane/Math.max(1,lanes.length-1)
            const offset=Math.min(rowSpace*.26,30)*(1-lane/Math.max(1,lanes.length-1))
            points=[[a,b],[left,b+offset],[left,y-Math.min(rowSpace*.2,22)],[x,y]]
        }else{
            const group=rows[slots[i][1]], j=group.indexOf(i)
            const lift=(.28+.24*j/Math.max(1,group.length-1))*Math.min(140,rowSpace)
            const gap=Math.min(46,colSpace*.45)
            const elbow=a+gap*(1-.55*j/Math.max(1,group.length-1))
            if(b===y){
                points=[[a,b],[elbow,y-lift],[x-12,y-lift],[x,y]]
            }else{
                const overflow=slots[i][1]-slots[p][1]-1
                const rank=overflow*columns+columns-1-j
                const depth=Math.ceil(clients.get(p).length/columns)-1
                const ratio=rank/Math.max(1,depth*columns-1)
                const pass=a+colSpace*(.64-.37*ratio)
                points=[[a,b],[pass,b+Math.min(32,rowSpace*.4)*(.28+.72*ratio)],[pass,y-lift],[x-12,y-lift],[x,y]]
            }
        }
        // Project the same lane geometry for drawing, hit testing and traffic.
        const pts=points.map(([x,y])=>proj(floor(x,y)).slice(0,2))
        const path=[pts[0]], along=(a,b,t)=>a.map((v,j)=>v+(b[j]-v)*t)
        for(let j=1;j<pts.length-1;j++){
            const corner=pts[j]
            const inset=v=>along(corner,v,Math.min(.38,10/(Math.hypot(v[0]-corner[0],v[1]-corner[1])||1)))
            const from=inset(pts[j-1]),to=inset(pts[j+1])
            for(let s=0;s<=5;s++){
                const t=s/5
                path.push(along(along(from,corner,t),along(corner,to,t),t))
            }
        }
        path.push(pts.at(-1))
        tracks[i]=path
    }
    return out
}
function travelAlong(path){
    const distances=[0]
    for(let i=1;i<path.length;i++) distances.push(distances[i-1]+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]))
    return (t,side)=>{
        const d=t*distances.at(-1)
        let i=1
        while(i<path.length-1&&distances[i]<d)i++
        const len=distances[i]-distances[i-1]||1, [x,y]=path[i-1]
        const dx=(path[i][0]-x)/len,dy=(path[i][1]-y)/len
        return [x+dx*(d-distances[i-1])-dy*side,y+dy*(d-distances[i-1])+dx*side]
    }
}
let prevWidth = innerWidth;
addEventListener('resize', () => {
    if (db && prevWidth !== innerWidth) {
        prevWidth = innerWidth;
        display()
    }
})

function reset() {
    panX = panY = 0;
    yaw = 0;
    pitch = .79;
    scale = 1
}
reset()
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    zoom = r => scale = clamp(scale * r, .55, 3),
    pi = Math.PI,
    cos = Math.cos,
    sin = Math.sin

function resize() {
    W = cv.clientWidth;
    H = cv.clientHeight;
    let d = Math.min(2, devicePixelRatio);
    cv.width = W * d;
    cv.height = H * d;
    ctx.setTransform(d, 0, 0, d, 0, 0)
}
new ResizeObserver(resize).observe(cv);
resize()

function proj([x, y, z]) {
    let a = x * cos(yaw) - z * sin(yaw),
        b = z * cos(yaw) + x * sin(yaw),
        depth = b * cos(pitch) + (y - 23) * sin(pitch),
        k = F * 1800 / (1800 - depth);
    return [panX + W / 2 + a * k, panY + H * .49 + (b * sin(pitch) - (y - 23) * cos(pitch)) * k, depth, k]
}

function path(P, fill, stroke, w = 1){paintPath(ctx,P,fill,stroke,w)}
function paintPath(ctx,P,fill,stroke,w=1){
    ctx.beginPath();
    P.forEach(([x, y], j) => j ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill()
    }
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = w;
        ctx.stroke()
    }
}

function dot(p,r,c){paintDot(ctx,p,r,c)}
function paintDot(ctx,[x,y],r,c){
    ctx.beginPath();
    ctx.arc(x, y, r, 0, pi * 2);
    ctx.fillStyle = c;
    ctx.fill()
}
const aqua = '#54f3d1',
    blue = '#83a8ff',
    red = '#ff8075'

function renderNode(o,i,offline){
    paintModel(o,i,offline,ctx,proj,nodes,asset,chosen,yaw,pitch,hits)
}
function paintModel(o,i,offline,ctx,proj,nodes,asset,chosen,yaw,pitch,hits){
    const path=(p,f,s,w)=>paintPath(ctx,p,f,s,w),dot=(p,r,c)=>paintDot(ctx,p,r,c)
    let [X, Y, Z, k] = proj(o), c = offline ? red : aqua, r = i === 0 ? 40 : 33
    if(nodes[i].role==='isp'){
        const radius=Math.max(12,Math.min(26,k*30))
        ctx.save()
        ctx.translate(X,Y-6)
        const g=ctx.createRadialGradient(-radius*.4,-radius*.5,1,0,0,radius)
        g.addColorStop(0,'#528aea');g.addColorStop(1,'#102e61')
        dot([0,0],radius,g)
        ctx.strokeStyle=offline?red:'#92d6ff';ctx.lineWidth=1.3
        for(const width of [1,.5]){
            ctx.beginPath();ctx.ellipse(0,0,radius*width,radius,0,0,2*pi);ctx.stroke()
        }
        for(const t of [-.42,0,.42])path([[-radius*.87,t*radius],[radius*.87,t*radius]],null,'#98ddff',1)
        ctx.restore()
        hits.push({i,X,Y,k,Z})
        return
    }
    let faces = []

    function face(points, color, edge, width = 1, bias = 0) {
        let Q = points.map(([x, y, z]) => proj([o[0] + x, o[1] + y, o[2] + z]));
        faces.push([Q.reduce((a, p) => a + p[2], 0) / Q.length + bias, Q, color, edge, width])
    }

    function flush() {
        faces.sort((a, b) => a[0] - b[0]);
        for (let [, p, f, e, w] of faces) path(p, f, e, w);
        faces = []
    }

    function solid(x, y, z, w, h, d, col, edge) {
        let vs = [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1]
            ].map(([a, b]) => [x + a * w / 2, y, z + b * d / 2]),
            top = vs.map(([a, b, c]) => [a, b + h, c]);
        for (let j = 0; j < 4; j++) {
            let n = (j + 1) % 4;
            face([vs[j], vs[n], top[n], top[j]], col[j % 2 + 1], edge, .55)
        }
        face(top, col[0], edge, .75)
    }
    let metal = ['#bdd0dc', '#637c95', '#435872'],
        dark = ['#485767', '#202d40', '#111c2e'],
        white = ['#f5faff', '#b8cbe0', '#dae5ef']
    solid(0, -9, 0, r * 1.7, 8, r * 1.7, ['#344861', '#162536', '#101b2d'], '#435970');
    flush()
    let rim = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [-1, -1]
    ].map(([x, z]) => proj([o[0] + x * r * .85, o[1], o[2] + z * r * .85]))
    ctx.shadowBlur = chosen === i ? 14 : 5;
    ctx.shadowColor = c;
    path(rim, '#253a50', chosen === i ? '#ffffff' : c, chosen === i ? 2.4 : 1.1);
    ctx.shadowBlur = 0
    if (offline) ctx.globalAlpha = .48
    let a = asset[i]
    if (a === 1) {
        let circle = (y, r) => Array.from({
                length: 33
            }, (_, j) => proj([o[0] + r * cos(j * pi / 16), o[1] + y, o[2] + r * sin(j * pi / 16)])),
            base = circle(0, 14),
            top = circle(43, 14),
            g = ctx.createLinearGradient(X - 15 * k, 0, X + 15 * k, 0);
        ['#7d94ac', '#f7feff', '#d5e3ed', '#879cb2'].forEach((v, j) => g.addColorStop(j / 3, v))
        for (let j = 0; j < 32; j++) path([base[j], base[j + 1], top[j + 1], top[j]], g, g, .65)
        path(top, '#f5faff');
        path(circle(43.3, 12), '#243040');
        for (let j = 3; j < 12; j += 2) path(circle(43.5, j), null, '#526474', .55)
        if (cos(yaw) > 0) dot(proj([o[0], o[1] + 7, o[2] + 14]), 1.6, '#16e389')
    } else {
        const led=offline?'#944858':'#52f5c7',glow=[led,led,led]
        if(a===32){
            solid(0,0,0,52,3,32,metal);solid(0,3,-4,46,1,15,dark)
            for(let z=-9;z<4;z+=4)for(let x=-20;x<=20;x+=4)solid(x,4,z,3,1,3,['#31405c','#131c29','#111925'])
            solid(0,3,9,18,.5,10,white);solid(0,3,-15,52,33,2,metal)
            solid(0,5,-13,49,29,1,['#886deb','#105fac','#204782'])
            solid(0,32,-12,7,2,1,dark)
        }
        if(a===33||a===34){
            const apple=a===33,w=apple?22:23,h=apple?42:46
            solid(0,0,0,w,h,4,apple?metal:dark,'#98b9d1')
            solid(0,1,2,w-2,h-2,1,apple?['#8573e4','#4354bb','#403579']:['#33caaa','#156681','#279ac0'])
            solid(0,h-4,3,apple?8:2,2,1,dark)
            for(let x=-6;x<=6;x+=4)solid(x,4,3,2.7,2.7,.6,white)
            for(let y=0;y<3;y++)solid(apple?-6:-7,h-6-y*5,-3,4,4,1,dark,'#859bb1')
        }
        if(a===35){
            solid(0,4,0,28,3,46,['#1d3741','#19323d','#0e1722'])
            for(const x of [-12,12])for(let z=-20;z<=20;z+=3)solid(x,0,z,1,10,1,['#f6d496','#9a6c38','#81501e'])
            solid(0,7,-6,17,4,17,metal);solid(0,7,20,9,5,7,white)
            for(let x=-6;x<9;x+=3)solid(x,7,-18,1,1,6,metal)
            solid(7,8,9,2,2,2,glow)
        }
        if(a===36){
            solid(0,0,-9,21,4,21,metal);solid(0,3,-9,6,15,6,white)
            solid(0,15,0,23,18,38,white);solid(0,33,3,26,2,44,white)
            solid(0,16,20,21,16,2,dark);solid(0,19,22,10,10,2,['#516a86','#122a41','#0c1927'])
            for(const x of [-8,8])solid(x,22,22,2,2,1,metal)
        }
        if(a===37||a===38){
            solid(0,1,0,64,13,34,a===38?white:metal)
            for(let x=-27;x<30;x+=6){
                solid(x,4,18,5,7,2,dark)
                solid(x,10,20,2,1,1,glow)
                if(a===37)for(let y=5;y<=8;y+=2)solid(x,y,20,4,.5,1,metal)
            }
            if(a===38)for(let x=-11;x<13;x+=2)solid(x,14,0,.6,1,14,metal)
        }
        if(a===39){
            solid(0,4,0,37,47,17,white);solid(0,16,9,38,19,2,dark)
            solid(0,19,11,18,12,1,['#2fd1d7','#0c6674','#146a85'])
            for(const x of [-13,-7,7,13])solid(x,0,0,4,5,5,metal)
            solid(0,13,9,9,1,1,glow)
        }
        if(a===17){ // hAP ax3
            solid(0,0,0,56,11,35,dark,'#556780')
            for(const x of [-25,25]){solid(x,5,-14,5,11,5,metal);solid(x,14,-14,4,34,4,dark,'#556887')}
            for(let x=-19;x<=19;x+=9){solid(x,2,18,7,5,1,dark,'#8596ac');solid(x,8,18,2,1,1,glow)}
            for(let x=-18;x<19;x+=4)solid(x,11,0,1,1,21,metal)
        }
        if(a===18||a===19){ // pole AP or 5G CPE
            if(a===18){solid(0,0,-8,4,51,4,metal);solid(0,13,-3,8,22,7,dark)}
            const y=a===18?8:0
            solid(0,y,0,25,39,16,white,'#9eb9cc')
            solid(0,y+5,9,4,14,1,dark)
            for(const v of [7,11,15])solid(0,y+v,10,2,2,1,glow)
            solid(0,y+37,0,26,1,17,metal)
        }
        if(a===20||a===21||a===22){ // PoE, NVR, fibre terminal
            const shell=a===22?white:dark,w=a===22?40:62
            solid(0,0,0,w,13,32,shell,'#637993')
            if(a===20)for(let x=-26;x<=26;x+=7){
                solid(x,3,17,5,6,1,dark,'#f9bd60');solid(x,10,17,2,1,1,glow)
            }
            if(a===21)for(const y of [3,8]){solid(-5,y,17,43,3,1,metal);solid(22,y,17,3,2,1,glow)}
            if(a===22){solid(0,13,5,31,1,5,metal);for(let x=-12;x<=12;x+=6)solid(x,14,5,2,1,2,glow);solid(0,3,17,11,5,3,['#3493df','#2268bb','#14519c'])}
        }
        if(a===23||a===24||a===25){ // NAS, UPS, inverter
            const shell=a===25?white:dark
            solid(0,0,0,33,42,28,shell,'#7089a2')
            if(a===23)for(let x=-11;x<=11;x+=7){solid(x,4,15,6,32,2,dark,'#869bae');solid(x,30,16,2,3,1,glow)}
            else{solid(0,22,15,23,12,2,dark);solid(0,25,16,14,6,2,['#51c5fb','#1684c8','#1a668f'])
                for(let x=-12;x<=12;x+=4)solid(x,4,15,2,11,1,metal)}
        }
        if(a===26||a===27){ // dome camera and doorbell
            if(a===26){solid(0,0,0,32,16,30,white);solid(0,16,0,41,5,35,white);solid(0,2,11,21,14,14,dark)}
            else{solid(0,0,0,18,44,9,dark);solid(0,4,5,13,13,2,metal);solid(0,6,7,9,9,1,glow)}
            const y=a===26?5:29,z=a===26?19:6
            solid(0,y,z,10,10,2,metal);solid(0,y+1,z+2,8,8,2,['#12355e','#2872b8','#133665'])
        }
        if(a===28||a===29){ // mini PC and IoT board
            solid(0,0,0,36,5,30,a===28?metal:['#217a60','#114535','#103127'])
            if(a===28){solid(0,5,0,36,6,30,dark);solid(9,6,16,7,2,1,glow)}
            else{solid(2,5,0,15,3,15,metal);solid(-13,5,5,8,7,15,metal);for(let x=-12;x<15;x+=4)solid(x,5,-12,2,4,2,['#f6bf73','#92652c','#bd953e'])}
        }
        if(a===30||a===31){ // rack or wireless bridge
            if(a===30){solid(0,0,0,41,47,30,dark);for(let y=3;y<43;y+=7){solid(0,y,15,38,5,2,metal);solid(11,y+2,17,7,1,1,glow)}}
            else{solid(0,0,0,30,3,23,metal);solid(0,3,0,4,25,4,metal);solid(0,15,0,38,29,5,white);solid(0,25,8,4,4,14,dark)}
        }
        if (a===12){
            solid(0,0,0,67,12,34,dark,'#87a6bf')
            for(let x=-25;x<=25;x+=7){
                solid(x,3,17,5,5,1,'#030b14','#54708d')
                solid(x,9,17,2,1,1,offline?red:aqua)
            }
        }
        if(a===13){
            solid(0,0,0,43,7,43,'#cedeeb','#8ba5b1')
            solid(0,7,0,35,2,35,'#eef6ff')
            solid(0,9,0,10,1,2,offline?red:aqua)
        }
        if (a === 0) {
            solid(0, 0, 0, 53, 11, 35, dark, '#627689');
            for (let x of [-23, 23]) solid(x, 8, -15, 3, 39, 3, dark, '#657a8c');
            for (let x = -16; x <= 16; x += 4) solid(x, 11, -5, 1, 1, 12, dark)
        }
        if ([2, 3, 4, 6].includes(a)) {
            let w = [0, 0, 48, 21, 55, 0, 40][a],
                h = a === 3 ? 42 : a === 6 ? 27 : 30,
                y = a === 4 ? 8 : 3,
                z = a === 2 ? -13 : 0
            if (a === 2) solid(0, 0, 0, 49, 3, 31, metal)
            if (a === 4) {
                solid(0, 0, 0, 24, 2, 10, dark);
                solid(0, 2, 0, 5, 7, 4, dark)
            }
            if (a === 2 && pitch > .35) {
                solid(0, 3, -3, 41, .5, 13, dark);
                solid(0, 3, 9, 14, .5, 7, metal)
            }
            solid(0, y, z, w, h, 2.4, dark, '#a1b6c9');
            flush()
            if (cos(yaw) * 1150 > o[2] + z + 2) {
                let g = ctx.createLinearGradient(X - w * k / 2, Y - h * k, X + w * k / 2, Y);
                g.addColorStop(0, a === 3 ? '#ffbd68' : '#09418b');
                g.addColorStop(.48, a === 4 ? '#ff907c' : '#27befa');
                g.addColorStop(.55, '#5934b9');
                g.addColorStop(1, '#141447')
                let l = w / 2 - 1.5;
                face([
                    [-l, y + 1, z + 1.3],
                    [l, y + 1, z + 1.3],
                    [l, y + h - 1, z + 1.3],
                    [-l, y + h - 1, z + 1.3]
                ], g)
            }
        }
        if (a === 5) {
            solid(-5, 0, 0, 32, 7, 29, dark, '#516578');
            solid(19, 0, 0, 7, 4, 33, dark, '#667689')
        }
        if (a === 7) {
            solid(0, 0, 0, 37, 34, 30, dark, '#8296aa');
            flush();
            if (cos(yaw) > 0)
                for (let x = -12; x < 16; x += 8) {
                    solid(x, 3, 16, 6, 27, 2, ['#748a9e', '#101925', '#314257']);
                    solid(x, 25, 17.2, 2, 2, .5, [aqua, aqua, aqua])
                }
        }
        if(a===14){
            solid(-8,0,0,21,38,28,dark,'#587189')
            solid(-8,3,14,17,31,1,['#182432','#243748','#121c27'])
            for(let y of [12,26])solid(-8,y,15,9,2,1,[aqua,aqua,aqua])
            solid(13,0,0,17,3,12,metal)
            solid(13,3,0,3,11,4,metal)
            solid(13,13,0,30,20,3,dark)
            solid(13,14,2,27,17,1,['#247a90','#175986','#196379'])
        }
        if(a===15){
            solid(0,0,0,25,39,22,dark,'#708498')
            for(const y of [11,27]){
                solid(0,y-6,12,14,13,2,metal)
                solid(0,y-4,13,10,9,2,dark)
            }
            solid(0,38,11,11,1,1,[aqua,aqua,aqua])
        }
        if(a===16){
            solid(0,0,0,30,25,30,metal,'#8398af')
            solid(0,9,15,16,6,1,dark)
            solid(0,11,16,8,2,1,[aqua,aqua,aqua])
        }
        if(a===9){
            solid(-6,0,0,18,39,27,white)
            solid(-6,0,0,11,42,28,dark)
            solid(15,0,5,17,8,12,white)
            solid(15,8,5,6,2,5,dark)
        }
        if(a===10){
            solid(0,0,0,43,20,32,white)
            solid(0,12,0,44,10,34,dark)
            solid(0,22,-10,30,15,2,white)
            solid(0,5,17,34,7,2,dark)
            solid(0,5,22,26,1,13,white)
        }
        if(a===11){
            solid(0,0,0,27,27,27,white)
            solid(0,7,14,16,14,2,dark)
            solid(0,12,16,6,5,2,[aqua,aqua,aqua])
        }
        if (a === 8) {
            solid(0, 0, 0, 24, 3, 22, metal);
            solid(0, 3, 0, 6, 12, 6, white);
            solid(0, 14, 0, 22, 21, 34, white);
            solid(0, 15, 18, 19, 18, 2, dark);
            solid(0, 19, 20, 10, 10, 2, ['#648dab', '#133356', '#17243a'])
        }
        flush()
    }
    ctx.globalAlpha = 1;
    drawMedium(ctx,nodes[i],X,Y,k)
    hits.push({
        i,
        X,
        Y,
        k,
        Z
    })
}
let prev = 0

function frame(now) {
    if (now - prev < 32) {
        requestAnimationFrame(frame);
        return
    }
    let dt = Math.min(.08, (now - prev) / 1000);
    prev = now;
    if (moving) time += dt
    if (!db || tab !== 'Map' || !W || !H) {
        requestAnimationFrame(frame);
        return
    }
    if(openId && !$('drawer').hidden && !tracing && focusFrame()){requestAnimationFrame(frame);return}
    F = Math.min(W / 640, H / 460) * scale
    let P = positions(),
        route = $('drawer').hidden || nodes[chosen]?.id!==openId ? [] : chain(chosen)
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'
        for (let j = -480; j <= 480; j += 40)
            for (let t of [0, 1]) path([-480, 480].map(q => proj(t ? [j, -42, q] : [q, -42, j])), null, '#49739738', .7)

    const dim=i=>route.length&&!route.includes(i)
    let off = i => nodes[i].status === 'Offline';
    edges = []
    parents().forEach((u, i) => {
        if (u < 0) return
        let Q=tracks[i],at=travelAlong(Q),
            rates = nodes[i].flow?.rates || [],
            strength = Math.log2(1+Math.max(0,...rates.map(v=>v?.[0]||0)))
        edges.push({i,Q})
        const focus=route.includes(i),grade=assessed(nodes[i],nodes[u]),col=healthColors[grade]
        let load=nodes[i].flow?.load
        if(i===0&&db.metrics.intel.load!=null)load=db.metrics.intel.load
        ctx.globalAlpha=dim(i)?.21:1
        path(Q, null, '#081421', focus ? 7 : 5);
        ctx.lineDashOffset=moving&&nodes[i].medium==='Wi-Fi'&&strength>0?-time*11:0
        if (i===0) ctx.setLineDash([]);
        else if (nodes[i].inferred) ctx.setLineDash([4, 5]);
        else if (nodes[i].medium==='Wi-Fi') ctx.setLineDash([8, 5]);
        else if (!['Ethernet','Fibre'].includes(nodes[i].medium)) ctx.setLineDash([2, 5]);
        path(Q, null, col, focus ? 3 : heat&&load!=null ? 1.5+Math.min(5,load/20) : 1.6+Math.min(3.6,strength*.48));
        ctx.setLineDash([])
        ctx.lineDashOffset=0
        if(grade==='Down'||grade==='Warning'){
            const pulse=1+Math.sin(time*3+i)
            const color=col
            const mid=at(.5,0)
            dot(mid,6+pulse*3,color+'45');dot(mid,3.5,color)
        }
        if (grade==='Down'||(nodes[i].role==='client'  && nodes[i].status !== 'Online') || off(i) || off(u)) return
        for (let j = 0; j < 2; j++) {
            let rate = rates[j]?.[0];
            if (!(rate > 0)) continue;
            let count = Math.min(6, 1 + Math.floor(Math.log2(1 + rate)));
            for (let z = 0; z < count; z++) {
                let t = (time / (Math.max(1,3.9-Math.log2(1+rate)*.48)+j*.2) + z / count + i * .19) % 1,
                    p = at(j ? 1 - t : t,j ? -2.4 : 2.4),
                    c = j ? blue : aqua;
                if(moving&&count<=4)for(let step=3;step;step--){
                    const prior=Math.max(0,t-step*.015)
                    dot(at(j?1-prior:prior,j?-2.4:2.4),2.5-step*.35,c+['','99','66','33'][step])
                }
                dot(p, 5, c + '44');
                dot(p, 2.25, c)
            }
        }
    })
    ctx.globalAlpha=1
    hits = [];
    P.map((o, i) => [o, i]).sort(([a], [b]) => proj(a)[2] - proj(b)[2]).forEach(([o, i]) => {ctx.save();ctx.globalAlpha=dim(i)?.24:1;renderNode(o,i,off(i));ctx.restore()})
    let used = [];
    ctx.font = '600 ' + (W < 610 ? 10 : W < 920 ? 12 : 14) + 'px system-ui';
    ctx.textAlign = 'center'
    for (let h of [...hits].reverse().sort((a, b) => (b.i === chosen) - (a.i === chosen))) {
        let {
            i,
            X,
            Y,
            k
        } = h, limit = Math.max(6,Math.min(scale>1.3?34:19,Math.floor((colSpace*Math.max(1,scale)-19)/(W<610?5.9:8)))), shortName = labels[i].length > limit ? labels[i].slice(0, limit - 4) + '…'+labels[i].slice(-3) : labels[i], w = Math.min(Math.max(48,colSpace*scale-3),ctx.measureText(shortName).width + (W < 610 ? 20 : 30)), x = clamp(X, w / 2 + 2, W - w / 2 - 2), base = Y + Math.max(12, k * 12) + 17, y = base
        if (X < 0 || X > W || Y < -10 || Y > H) continue
        let best = 1e6
        if((yaw===0 && pitch===.79) && rowSpace*scale<32 && i!==chosen && nodes[i].role==='client') continue
        for (let dy of (yaw===0 && pitch===.79)?[0]:[0, 31, -31, 62, -62, 93, -93, -124, 124])
            for (let dx of (yaw===0 && pitch===.79)?[0]:[0, -w * .6, w * .6, -w, w]) {
                let l = clamp(X + dx, w / 2 + 2, W - w / 2 - 2),
                    t = base + dy
                if (t < 14 || t > H - 15) continue
                let cost = Math.abs(l - X)*1.6 + Math.abs(dy) * 1.5 + (used.some(([a, b, d]) => Math.abs(l - a) < (w + d) / 2 + 3 && Math.abs(t - b) < 30) ? 5000 : 0) + (hits.some(v => Math.abs(l - v.X) < w / 2 + v.k * 24 && t > v.Y - v.k * 48 - 12 && t < v.Y + v.k * 8 + 11) ? 300 : 0) + (t > H - 60 && l > W - 195 ? 600 : 0)
                if (cost < best) {
                    best = cost;
                    x = l;
                    y = t
                }
            }
        if (Math.abs(y - base) > 10 || Math.abs(x - X) > w * .4) path([
            [X, Y + 10],
            [x, y]
        ], null, '#b5ccde55', 1)
        ctx.globalAlpha=dim(i)?.34:1
        h.label = [x, y, w];
        used.push(h.label);
        ctx.fillStyle = '#081423fa';
        ctx.strokeStyle = route.includes(i) ? '#ffe59a' : i === chosen ? aqua : '#476079';
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - 14, w, 28, 10);
        ctx.fill();
        ctx.stroke();
        dot([x - w / 2 + 9, y], 3, off(i) ? red : nodes[i].status === 'Online' ? aqua : '#a6b2c3');
        ctx.fillStyle = off(i) ? '#ffb5ac' : '#edf6ff';
        ctx.fillText(shortName, x + 5, y + 4,w-18)
        ctx.globalAlpha=1
    }
    requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
let pts = new Map(),
    travel = 0
const distance = () => {
    let [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y)
}
cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, e);
    travel = pts.size > 1 ? 100 : 0
}
cv.onpointermove = e => {
    let old = pts.get(e.pointerId);
    if (!old) return;
    let d = pts.size === 2 ? distance() : 0;
    pts.set(e.pointerId, e);
    if (d) {
        panX += (e.x - old.x) / 2;
        panY += (e.y - old.y) / 2;
        zoom(distance() / d);
        return
    }
    let dx = e.x - old.x,
        dy = e.y - old.y;
    travel += Math.hypot(dx, dy);
    if (e.shiftKey) {
        panX += dx;
        panY += dy;
        return
    }
    yaw -= dx * .009;
    pitch = clamp(pitch + dy * .007, .16, 1.37)
}
cv.onpointercancel = e => pts.delete(e.pointerId)
cv.onpointerup = e => {
    pts.delete(e.pointerId);
    if (travel > 6) return;
    let rect = cv.getBoundingClientRect(),
        x = e.x - rect.left,
        y = e.y - rect.top
    let list = [...hits].reverse(),
        h = list.find(({
            label: l
        }) => l && Math.abs(x - l[0]) <= l[2] / 2 && Math.abs(y - l[1]) < 15) || list.find(({
            X,
            Y,
            k
        }) => Math.hypot(x - X, y - Y + 15 * k) < Math.max(22, k * 38));
    if (h) inspect(h.i);
    else {
        let nearest=13, target=-1
        for(const {i,Q} of edges) for(let j=1;j<Q.length;j++){
            const [a,b]=Q[j-1], dx=Q[j][0]-a, dy=Q[j][1]-b
            const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)))
            const distance=Math.hypot(x-a-t*dx,y-b-t*dy)
            if(distance<nearest){ nearest=distance;target=i }
        }
        if(target>=0) inspect(target)
        else closeCard()
    }
}
document.addEventListener("keydown", e => {
    if ($('filters').open) return
    if (e.key === "Escape") {
        closeCard();
        fullView(false)
    }
});
cv.onwheel = e => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * .001))
};
cv.onkeydown = e => {
    let f = {
        ArrowLeft: () => yaw -= .15,
        ArrowRight: () => yaw += .15,
        ArrowUp: () => pitch = clamp(pitch + .1, .16, 1.37),
        ArrowDown: () => pitch = clamp(pitch - .1, .16, 1.37),
        '+': () => zoom(1.15),
        '-': () => zoom(.87)
    } [e.key];
    if (f) {
        e.preventDefault();
        f()
    }
}
function trafficCard(n) {
    const f=n.flow, el=$('traffic')
    if (!f) { el.innerHTML=''; return }
    const history=f.history || [], colors=['#64f5d3','#8db5ff']
    const ceiling=Math.max(.001,...history.flatMap(p=>p.slice(1)))
    const end=Math.max(Date.now()/1000,history.at(-1)?.[0]||0)
    const parent=db.nodes.find(x=>x.id===n.parent)
    const title=['isp','router'].includes(n.role)?'Internet · WAN':parent?parent.name+' → '+n.name:'Local traffic · no uplink'
    let graph='', stats=''
    for(let i=0;i<2;i++){
        let last, peak=null
        for(const p of history){
            const v=p[i+1]
            if(v==null){last=null;continue}
            peak=Math.max(peak,v)
            const x=258-(end-p[0])*256/3600,y=64-v*60/ceiling
            if(last && p[0]-last.t<105) graph+='<line x1="'+last.x+'" y1="'+last.y+'" x2="'+x+'" y2="'+y+'" stroke="'+colors[i]+'" stroke-width="2"/>'
            graph+='<circle cx="'+x+'" cy="'+y+'" r="1.6" fill="'+colors[i]+'"><title>'+stamp(p[0])+' · '+v+' Mbps</title></circle>'
            last={x,y,t:p[0]}
        }
        stats+='<div style="color:'+colors[i]+'"><small>'+(i?'↑ Upload':'↓ Download')+'</small><br><b>'+esc(fmt(f.rates[i]))+'</b><br><small>'+esc(f.sources[i])+'<br>Peak '+(peak===null?'—':peak+' Mbps')+'</small></div>'
    }
    const note=n.inferred?'<p style="color:#baabff">'+esc(n.inferred)+'</p>':''
    const idle=!f.rates.some(v=>v?.[0]>0)?'<p>'+(f.rates.every(Boolean)?'Idle · both rates are zero':'No positive rate · check traffic sensors')+'</p>':''
    const top=f.top.map(id=>db.nodes.findIndex(x=>x.id===id)).filter(i=>i>=0).map(i=>{
        const x=db.nodes[i],r=x.flow.rates
        return '<button style="width:100%;text-align:left;margin-top:4px" onclick="jump('+i+')">'+esc(x.name)+'<br><small>↓ '+esc(fmt(r[0]))+' · ↑ '+esc(fmt(r[1]))+'</small></button>'
    }).join('')
    el.innerHTML='<b>'+esc(title)+'</b>'+note+idle+'<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:10px 0">'+stats+'</div>'+
        (graph?'<svg viewBox="0 0 260 68" width="100%" style="background:#071421;border-radius:8px" aria-label="Sampled Mbps over the last hour">'+graph+'</svg><small>60 min ago <span style="float:right">Now</span></small>':'<small>Waiting for traffic samples</small>')+
        (f.load!=null?'<p style="color:'+(f.load>=80?'#ffbb76':'inherit')+'">'+f.load+(n.cable?.speed?'% of configured capacity':'% of negotiated rate')+(f.load>=80?' · High load':'')+'</p>':'')+
        (n.role==='client'?'':'<p>'+f.tracked+' tracked downstream client'+(f.tracked===1?'':'s')+'</p>')+
        (top?'<small>Most active tracked clients · both directions</small>'+top:'')
}
