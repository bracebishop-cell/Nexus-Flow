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
const tabs = ['Map', 'Devices', 'Mesh', 'Router', 'Links', 'Analytics', 'Events', 'Settings','Setup']
const keys = ['router', 'internet', 'download', 'upload', 'latency', 'loss', 'cpu', 'memory', 'temperature', 'uptime']
const titles = ['Gateway connectivity', 'Internet reachability', 'WAN download rate', 'WAN upload rate', 'Latency', 'Packet loss', 'Router CPU', 'Router memory', 'Temperature', 'Uptime']

function warn(s) {
    $('notice').textContent = s.startsWith('Updated ')?'● Live':s
    $('notice').title=s
    $('notice').style.color=s.startsWith('Updated ')?aqua:''
}

const navIcons={
    Links:'M2 12h5l3-8 4 16 3-8h5',
    Map:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    Devices:'M12 17H3V4h16v5 M6 21h6 M9 17v4 M15 11h7v10h-7z',
    Analytics:'M3 20V4 M3 20h18 M6 15l5-6 4 3 6-8',
    Setup:'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4',
    Settings:'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h3m4 0h9 M8 4h4v4H8zM14 10h4v4h-4zM7 16h4v4H7z',
    More:'M4 12h1m6 0h1m6 0h1',
    Router:'M3 12h18v8H3zM6 12V5m12 7V5M6 16h1m3 0h1',
    Mesh:'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM12 8v4m-7 4v-4h14v4',
    Events:'M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9'
}
function navigation(){
    const secondary=['Links','Router','Mesh','Events','Settings']
    const button=n=>{
        const more=n==='More',active=more?secondary.includes(tab):n===tab
        const action=more?'id="moreBtn" aria-expanded="false" aria-controls="moreList" onclick="menuMore()"':'onclick="switchTab(tabs['+tabs.indexOf(n)+'])"'
        return '<button '+action+(active?' class="active" aria-current="page"':'')+'><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(more?3:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+navIcons[n]+'"/></svg>'+(n==='Map'?'Overview':more&&active?tab:n)+'</button>'
    }
    $('tabs').innerHTML=['Map','Devices','Analytics'].map(button).join('')+'<div class=more>'+button('More')+'<div hidden id=moreList>'+secondary.map(button).join('')+'</div></div>'+button('Setup')
}
function menuMore(open=$('moreList').hidden){
    $('moreList').hidden=!open
    $('moreBtn').setAttribute('aria-expanded',String(open))
}
document.addEventListener('click',e=>{if($('moreList')&&!e.target.closest('.more'))menuMore(false)})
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
    if(t!==tab&&tab==='Setup'&&!departStudio())return
    if(t!==tab){clearInterval(replayTimer);replayTimer=null;lens=0}
    if(openId && tab==='Map')closeCard()
    tab = t
    navigation()
    if(t!=='Map') fullView(false)
    if(t==='Settings') settingsPanel=openId && openId!=='isp'?'mapping':'provider'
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

let savedView
function closeCard() {
    document.body.classList.remove('focused')
    if(savedView){[scale,yaw,pitch,panX,panY]=savedView;savedView=null}
    const restore=openId && nodes[chosen]?.role==='client'&&!matches(nodes[chosen])
    openId = '';
    $('drawer').hidden = true
    if(restore)display()
}

function inspect(i) {
    if (!nodes[i]) return
    if(!savedView)savedView=[scale,yaw,pitch,panX,panY]
    document.body.classList.add('focused')
    scale=1;pitch=.52;yaw=-.32
    chosen = i;
    openId = nodes[i].id;
    $('drawer').hidden = false;
    showCard(true)
    $('scene').scrollIntoView({block:'nearest'})
}

function showCard(resetForm = false) {
    let n = db.nodes.find(v=>v.id===openId) || nodes[chosen];
    if (!n) return
    $('web').hidden=n.role==='isp'
    $('drawer').lastElementChild.firstElementChild.textContent=n.role==='isp'?'ISP settings':'Edit device mapping'
    focusPanel(n)
    trafficCard(n)
    $('name').textContent = n.name;
    $('subtitle').textContent = n.entity || n.evidence || 'Assign gateway connectivity in Settings'
    let rows = {
        'Status': n.status,
        'Source': n.provider,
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
        'Network': n.ssid,
        'Download': n.rates?.[0] ? fmt(n.rates[0]) : '',
        'Upload': n.rates?.[1] ? fmt(n.rates[1]) : '',
        'IP address': n.ip,
        MAC: n.mac,
        Connection: n.link,
        Signal: n.signal,
        'Last state change': stamp(n.last),
        'Also reported by': n.also
    }
    if (n.role !== 'client') { rows['Local download']=rows.Download; rows['Local upload']=rows.Upload; delete rows.Download; delete rows.Upload }
    if (n.status !== 'Online') {
        delete rows['Local download']; delete rows['Local upload']
        delete rows.Download;
        delete rows['Router client RX']; delete rows['Router client TX']; delete rows.Upload
    }
    if (n.role !== 'client') rows['Online clients'] = db.nodes.filter(v => v.parent === n.id && v.role === 'client' && v.status === 'Online').length
    if(n.role==='router')rows['Active WAN']=db.metrics.sources?.wan;
    if (n.role === 'router') keys.slice(2).forEach((k, i) => rows[titles[i + 2]] = fmt(db.metrics[k]))
    if(n.role==='isp') rows={Internet:n.status,'WAN IP':n.ip||'Unavailable','Address source':n.evidence,'Active interface':db.metrics.sources.wan||'Unknown'}
    const h=n.direct||{},p=n.profile||{}
    $('linkHealth').innerHTML=linkSummary(n.role==='isp'?db.nodes[0]:n)
    $('profileDetails').innerHTML=profileDetails(n)
    Object.assign(rows,{
       'Category':n.kind,'Classification':n.confidence,'Model evidence':n.model_reason,'Vendor':n.vendor,'MAC type':n.mac_type,
       'Hostname':n.hostname,'Discovery':n.discovery,'Router tables':h.sources?.join(' · '),
       'Bridge port':h.bridge_port,'Bridge':h.bridge,'VLAN':h.vlan,'ARP':h.arp,'ARP interface':h.arp_interface,
       'DHCP server':h.dhcp_server,'Lease remaining':h.lease,'Lease last seen':h.lease_seen,
       'Wi-Fi interface':h.wifi,'Wi-Fi uptime':h.uptime,'TX quality (%)':n.ccq,
       'Recent protocol hints':n.protocols?.join(' · '),'Advertised services':n.services?.join(' · '),'First detected':p.first&&stamp(p.first),'Last online':p.seen&&stamp(p.seen),
       'Observed online':p.since&&n.status==='Online'?duration(Math.max(0,Date.now()/1000-p.since)):undefined,
       'Previous uplink':p.previous,'Last known uplink':n.status!=='Online'?p.parent:undefined,
       'Today · estimate':p.today&&usage(p.today)})
    $('data').innerHTML = Object.entries(rows).filter(([k, v]) => v != null && v !== '').map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('')
    const hidden=n.role==='client' && !matches(n)
    const path=hidden?chain(nodes.findIndex(v=>v.id===n.parent)):chain(chosen)
    $('pathTitle').textContent = hidden ? 'Outside current filter' : nodes[path[0]]?.role==='isp' ? 'Connection path' : 'Partial path · uplink unassigned'
    const crumbs=path.map(i => '<button onclick="inspect(' + i + ')">' + esc(nodes[i].name) + '</button>')
    if(hidden) crumbs.push(esc(n.name))
    $('route').innerHTML=crumbs.join(' → ')
    $('go').hidden = !n.url;
    $('go').removeAttribute('href')
    if (n.url) $('go').href = n.url
    $('target').textContent = n.url || 'No management URL configured'
    if(resetForm) $('drawer').querySelectorAll('details').forEach(el=>el.open=false)
    if (resetForm) {
        $('edit').open = false;
        $('url').value = n.url || '';
        $('drawer').scrollTop = 0
    }
}
async function changeUrl(value) {
    let cfg = structuredClone(db.cfg),
        id = openId || nodes[chosen].id
    cfg.devices[id] = {
        ...cfg.devices[id],
        url: value
    }
    if (await save(cfg)) showCard(true)
}
$('urlForm').onsubmit = e => {
    e.preventDefault();
    changeUrl($('url').value.trim())
}
$('clear').onclick = () => changeUrl('')

function communicating(n) {
    return n.status==='Online' && Boolean(n.flow?.rates?.some(rate=>rate?.[0]>0))
}

const choices=['All','Online','Active','Offline','Network equipment only']
let mediumFilter='', mode=0, parentFilter='', search='', hours=24, eventFilter='All', settingsPanel='provider'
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
    return [n.name,n.ip,n.mac,n.entity,parent?.name].join(' ').toLowerCase().includes(search.trim().toLowerCase())
}
function visibleDevice(n){
    if(n.role==='client')return matches(n)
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
    let checks = all.filter(n => n.role !== 'client' || n.critical).map(n => n.status)
    if (db.cfg.map.internet || m.sources?.automatic?.internet) checks.push(m.internet)
    if (m.loss && m.loss[1] === '%') checks.push(m.loss[0] <= 2 ? 'Online' : 'Offline')
    if (m.latency && m.latency[1] === 'ms') checks.push(m.latency[0] <= 100 ? 'Online' : 'Offline')
    let known = checks.filter(v => v !== 'Unknown'),
        score = known.length ? Math.round(100 * known.filter(v => v === 'Online').length / known.length) : null
    $('health').textContent=m.internet
    $('health').style.color=m.internet==='Offline'?'#ff8a8a':m.internet==='Online'?'':'#b1c2cf'
    $('count').textContent=active.length+' / '+clients.length
    for(const [id,v] of [['down',m.download],['up',m.upload]]){
        $(id).innerHTML=v?String(Number(v[0].toFixed(v[0]<1?3:2)))+' <em>Mbps</em>':'—'
    }
    db.healthScore=score
    if (openId) showCard()
    if (tab !== 'Setup' && tab !== 'Settings' && tab !== 'Map' && !(tab==='Analytics' && lens>=5)) other()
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
    return '<div class=linkHealth><div class=between><strong>Link health</strong>'+linkBadge(h)+'</div><small>'+mediumBadge(n)+esc([h.port,...h.issues,...h.data].filter(Boolean).join(' · ')||'No link measurements')+'</small></div>'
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
function linkPage(){
    const list=db.nodes.map((n,i)=>[n,i])
    const priority=['Down','Warning','Offline','Unknown','OK']
    list.sort(([a],[b])=>priority.indexOf(a.health.grade)-priority.indexOf(b.health.grade))
    const ports=Object.entries(db.metrics.ports||{})
    const warn=ports.filter(([k,v])=>v.issues.length).length
    return heading('Link health','Port changes and new counter increases stay flagged for 5 minutes.')+
      '<div class=tiles>'+tile('Links to check',list.filter(([n])=>['Down','Warning'].includes(n.health.grade)).length)+tile('Ports flagged',warn)+'</div>'+
      '<details><summary>How to read the map</summary><p>Blue dashed lines indicate Wi-Fi. Mint solid lines indicate Ethernet. Violet paths are inferred. Amber means check this link. Red means offline or down. OK covers available measurements only. Unknown means no usable measurements.</p><p>Signal at or below −75 dBm, TX quality below 60%, or load at 80% can trigger a warning. Port errors and drops refer to the entire interface. Unused ports may be down.</p></details>'+
      '<div class=cards>'+list.map(([n,i])=>'<button class="unit healthUnit" onclick="jump('+i+')"><strong>'+esc(n.name)+'</strong><small>'+esc(n.role==='router'?'ISP':db.nodes.find(d=>d.id===n.parent)?.name||'Unassigned')+'</small>'+linkSummary(n)+'</button>').join('')+'</div>'+
      '<h2>Router interfaces</h2>'+(ports.map(([k,v])=>'<div class=sensor><span><strong>'+esc(k)+'</strong><small>'+esc(v.issues.join(' · ')||(v.up?'Up':'Monitoring'))+'</small></span><span>Errors ↓ '+esc(v['rx-error']??'—')+' ↑ '+esc(v['tx-error']??'—')+'<br>Drops ↓ '+esc(v['rx-drop']??'—')+' ↑ '+esc(v['tx-drop']??'—')+'</span></div>').join('')||'<p>Enable MikroTik Extended port trackers and error counters or configure the optional RouterOS connection.</p>')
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

function inventory(mesh){
    const list=db.nodes.map((n,i)=>[n,i]).filter(([n])=>mesh?['main','deco'].includes(n.role):visibleDevice(n))
    const count=list.filter(([n])=>n.status==='Online').length
    let body=heading(tab,count+' online · '+list.length+' shown',mesh?'':'<button onclick="openFilter()">Filter · '+filterText()+'</button>')
    body+='<div class="'+(mesh?'cards':'inventory')+'">'
    for(const [n,i] of list){
        const parent=db.nodes.find(x=>x.id===n.parent)
        const link=n.role==='router'?'Internet':parent?.name||'Unassigned'
        const hint=[link,n.inferred?'Inferred':n.link].filter(Boolean).join(' · ')
        const sub=[n.kind,n.ip||n.mac,n.role==='router'?'Gateway':n.role==='main'?'Main Deco':n.role==='deco'?'Satellite':''].filter(Boolean).join(' · ')
        const icon='<span class=glyph>'+glyph(glyphs[n.asset]||'M3 4h18v16H3zM8 12h8')+'</span>'
        const name='<span class=identity><strong>'+esc(n.name)+'</strong><small>'+esc(sub)+'</small></span>'
        body+='<button class="unit '+(mesh?'mesh':'')+'" onclick="jump('+i+')">'+icon+name+badge(n)+
          '<span class=routeLine>'+mediumBadge(n)+esc(hint)+'</span>'+ratePair(n)
        if(mesh){
            const attached=n.reported_clients?.[0]??db.nodes.filter(d=>d.parent===n.id&&d.role==='client'&&d.status==='Online').length
            body+='<span class=summaryLine>'+esc(attached)+' clients · '+esc(n.backhaul?fmt(n.backhaul)+' link':n.radio5?'5 GHz signal '+n.radio5:'Link speed unknown')+'</span>'
        }
        body+='</button>'
    }
    const archive=db.metrics.archive||[]
    const old=!mesh && archive.length && mode===0 && !search && !parentFilter && !mediumFilter?'<details><summary>Previously seen · '+archive.length+'</summary>'+archive.map(n=>'<div class=sensor><span>'+esc(n.name)+'<small>'+esc(n.mac)+'</small></span><small>'+esc(stamp(n.seen))+'</small></div>').join('')+'</details>':''
    return body+'</div>'+old+(list.length?'':'<p>No matching devices.</p>')
}
function chart(samples,index,key){
    const values=samples.map(s=>s[index+2]).filter(Number.isFinite)
    const current=db.metrics[key],unit=current?.[1]||['Mbps','Mbps','ms','%'][index]
    const color=['#54e9c5','#88b5ff','#c59aff','#ffad7e'][index]
    const label=['Download','Upload','Latency','Packet loss'][index]
    let html='<section class=plot style="--line:'+color+'"><small>'+label+'</small><strong>'+esc(fmt(current))+'</strong>'
    if(!values.length)return html+'<p>'+(current?'Waiting for the next sample.':'Select a sensor in Settings → Monitoring.')+'</p></section>'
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
    return heading('Recent readings',ss.length+' minute samples','<div class=pills>'+[1,6,24].map(h=>'<button class="'+(h===hours?'active':'')+'" onclick="hours='+h+';other()">'+h+'h</button>').join('')+'</div>')+
      '<div class=tiles>'+tile('Availability checks',db.healthScore==null?'—':db.healthScore+'%')+tile('Internet availability',availability)+'</div><div class=cards>'+keys.slice(2,6).map((k,i)=>chart(ss,i,k)).join('')+'</div><details><summary>How these readings work</summary><p>Health uses known infrastructure and critical device states, internet status, latency up to 100 ms and loss up to 2%. Availability excludes unknown internet samples. Gaps indicate missing data.</p></details>'
}
function routerView(){
    const m=db.metrics
    return heading(db.nodes[0].name,m.sources.wan||'WAN interface unknown','<button onclick="jump(0)">Inspect ↗</button>')+
        '<div class=tiles>'+keys.slice(2).map((key,i)=>tile(titles[i+2],fmt(m[key]))).join('')+'</div>'+
        '<details id=diagnostics><summary>Interface and router sensors</summary>'+cat.filter(x=>x[2].includes('mikrotik')&&x[0].startsWith('sensor.')).map(r=>'<div class=sensor><span>'+esc(r[1])+'<small>'+esc(r[0])+'</small></span><strong>'+esc(r.slice(3).join(' '))+'</strong></div>').join('')+'</details>'
}
function timeline(){
    const events=db.events.filter(e=>eventFilter==='All'||e[2].startsWith(eventFilter))
    let day='',html=heading('Events',events.length+' matching changes','<select aria-label="Event type" onchange="eventFilter=this.value;other()">'+options(['All','Link','Online','Offline','Moved','New device','Unknown'].map(x=>[x,x]),eventFilter)+'</select>')
    for(const [time,name,reason] of events){
        const date=new Date(time*1000),d=date.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'})
        if(d!==day) html+='<h3>'+esc(day=d)+'</h3>'
        html+='<div class=event><small>'+esc(date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))+'</small><span class="pin '+(reason==='Offline'?'Offline':reason==='Online'?'Online':'')+'"></span><span><strong>'+esc(name)+'</strong><small>'+esc(reason)+'</small></span></div>'
    }
    return html+(events.length?'':'<p>No events in this view yet.</p>')
}
function other(){
    const opened=[...$('extra').querySelectorAll('details')].filter(el=>el.open).map(el=>el.querySelector('summary')?.textContent)
    $('extra').innerHTML=tab==='Devices'||tab==='Mesh'?inventory(tab==='Mesh'):tab==='Links'?linkPage():tab==='Router'?routerView():tab==='Analytics'?analytics():timeline()
    for(const el of $('extra').querySelectorAll('details'))if(opened.includes(el.querySelector('summary')?.textContent))el.open=true
}
function options(list, v) {
    return list.map(([id, label]) => '<option value="' + esc(id) + '" ' + (v === id ? 'selected' : '') + '>' + esc(label) + '</option>').join('')
}

function sourcePanel(){
    const src=db.metrics.sources||{}, counts=src.counts||{}
    const cards=[['TP-Link Deco',counts.tplink_deco],['MikroTik Extended',counts.mikrotik_extended],['Active WAN',src.wan||'Not reported']]
    return '<div class="sources">'+cards.map(([k,v],j)=>'<div><small>'+k+'</small><strong>'+esc(j===2?v:(v?v+' entities':'Not detected'))+'</strong></div>').join('')+'</div>'
}
function autoHint(key){
    const detected=db.metrics.sources?.automatic?.[key] || (key==='router' && db.nodes[0]?.evidence ? db.nodes[0].entity : '')
    return detected?'Auto · '+detected:'Choose entity'
}
function settings() {
    rev = db.revision
    let config = db.cfg
    $('extra').innerHTML = sourcePanel()+'<h2>Source mappings</h2><p>Leave a field empty for automatic selection. Your selections take priority. Select an external reachability sensor for an independent internet check.</p><datalist id=entities>' + cat.map(r => '<option value="' + esc(r[0]) + '">' + esc(r[1] + ' · ' + r[2] + ' · ' + r[4]) + '</option>').join('') + '</datalist><div class=fields>' + keys.map((k, j) => '<label>' + titles[j] + '<input list=entities id=m' + j + ' value="' + esc(config.map[k]) + '" placeholder="' + esc(autoHint(k)) + '"><small>'+esc(config.map[k]?'Manual override':autoHint(k))+'</small></label>').join('') + '</div><p><label><input type=checkbox id=alerts ' + (config.alerts ? 'checked' : '') + '> Home Assistant notifications for infrastructure and critical devices offline for two minutes</label></p><button onclick="saveMetrics()">Save monitoring</button><h2>Device mapping</h2><p>Choose a tracker below or enter a connectivity entity. Assign the main Deco first, then satellites and clients. Dotted violet lines show inferred paths. Select Unassigned to hide a link.</p><select id=existing onchange="editDevice(this.value)">' + options([...db.nodes.map(n => [n.id, n.name + ' · ' + n.role]), ...Object.keys(config.devices).filter(k => !db.nodes.some(n => n.id === k)).map(k => [k, k + ' · override']), ['', 'Add another entity…']], openId || 'gateway') + '</select><div id=form></div>'
    const isp=db.metrics.sources.isp
    $('extra').insertAdjacentHTML('afterbegin','<h2>Internet provider</h2><div class=fields><label>ISP name<input id=ispName maxlength=64 placeholder="ISP" value="'+esc(config.isp_name)+'"></label><label>WAN IP address<input id=wanIp maxlength=64 placeholder="Automatic" value="'+esc(config.wan_ip)+'"></label></div><p>'+esc(isp.source)+' · '+esc(isp.ip||'No address')+'. Leave the address blank for automatic detection. A WAN address may be private.</p><button onclick="saveMetrics()">Save settings</button>')
    editDevice($('existing').value)
    const sections=[['provider','Internet provider'],['monitor','Monitoring'],['mapping','Device mapping']]
    const root=$('extra'),elements=[...root.children]
    root.innerHTML=heading('Settings','Saved in Home Assistant')+'<div id=preferences></div>'
    const direct=db.metrics.direct
    const routerInfo=document.createElement('details')
    routerInfo.innerHTML='<summary>RouterOS · '+esc(direct.status)+'</summary><p>Optional read-only connection. Open Home Assistant → Settings → Devices & services → Nexus Flow → Configure. Use a dedicated read-only account. '+esc(direct.transport||'')+'</p><small>'+esc(direct.tables.join(' · '))+'</small>'
    root.append(routerInfo)
    let current
    for(const el of elements){
        if(el.tagName==='H2'){
            const i=el.textContent==='Internet provider'?0:el.textContent==='Device mapping'?2:1
            current=document.createElement('details')
            current.id=sections[i][0]
            current.open=current.id===settingsPanel
            current.innerHTML='<summary>'+sections[i][1]+'</summary>'
            current.ontoggle=e=>{if(e.target.open)settingsPanel=e.target.id}
            $('preferences').append(current)
        }else if(el.classList.contains('sources'))root.append(el)
        else current.append(el)
    }
}

function editDevice(id) {
    let n = db.nodes.find(d => d.id === id),
        d = db.cfg.devices[id] || {}
    $('form').innerHTML = '<div class=fields><label>Source<input list=entities id=source ' + (id ? 'readonly' : '') + ' value="' + esc(id) + '"></label><label>Display name<input id=alias maxlength=90 value="' + esc(d.name) + '" placeholder="' + esc(n?.name || 'Automatic') + '"></label>' + (id === 'gateway' ? '' : '<label>Role<select id=role>' + options([
        ['', 'Automatic'],
        ['main', 'Main Deco'],
        ['deco', 'Satellite Deco'],
        ['client', 'Client'],
        ['switch','Switch'],['ap','Access point'],['equipment','Other equipment'],['ignore', 'Hide']
    ], d.role) + '</select></label><label>Uplink<select id=parentId>' + options([
        ['', 'Automatic'],
        ['none', 'Unassigned'], ...db.nodes.filter(x => x.id !== id && x.role !== 'client').map(x => [x.id, x.name])
    ], d.parent) + '</select></label>') + '<label>Icon<select id=icon>' + options([
        ['', 'Automatic'], ...['Router', 'Deco', 'Laptop', 'Phone', 'TV', 'TV box', 'Tablet', 'Server', 'Camera','Console','Printer','Smart home','Switch','Access point','Desktop','Speaker','Generic'].map((n, i) => [String(i), n])
    ], String(d.asset ?? '')) + '</select></label><label>Management URL<input id=address type=url value="' + esc(d.url ?? n?.url) + '"></label></div>' + (id==='gateway'?'':'<p>Optional dedicated link sensors · For a router LAN port use TX for download and RX for upload. Leave blank for automatic estimates.</p><div class=fields><label>↓ Download<input list=entities id=downSensor value="'+esc(d.down_sensor)+'"></label><label>↑ Upload<input list=entities id=upSensor value="'+esc(d.up_sensor)+'"></label></div>') + '<p><label><input type=checkbox id=critical ' + (d.critical ? 'checked' : '') + '> Critical device</label></p><button onclick="saveDevice(false)">Save device</button> <button onclick="saveDevice(true)">Reset override</button>'
    if(id!=='gateway')$('form').insertAdjacentHTML('afterbegin','<label>Link health interface<select id=healthPort>'+options([['','Automatic'],...Array.from(new Set([...Object.keys(db.metrics.ports||{}),d.health_port].filter(Boolean))).map(k=>[k,k])],d.health_port)+'</select></label><small>Only map a dedicated interface. Shared port faults affect the whole branch.</small>')

}

function valid(id) {
    return cat.some(x => x[0] === id)
}

function saveMetrics() {
    let c = structuredClone(db.cfg)
    for (let [j, k] of keys.entries()) {
        let v = $('m' + j).value.trim();
        if (v && !valid(v) && v !== c.map[k]) return alert('Unknown entity ' + v);
        c.map[k] = v
    }
    c.isp_name=$('ispName').value.trim()
    c.wan_ip=$('wanIp').value.trim()
    c.alerts = $('alerts').checked;
    save(c, rev)
}

function saveDevice(remove) {
    let c = structuredClone(db.cfg),
        id = $('source').value.trim()
    if (id !== 'gateway' && !valid(id) && !c.devices[id]) return alert('Choose an entity from the list.')
    if(c.devices[id]?.static){switchTab('Setup');setupPage(id);return}
    if (remove) delete c.devices[id]
    else {
        let opt = {...c.devices[id],
            name: $('alias').value.trim(),
            critical: $('critical').checked,health_port:$('healthPort')?.value||'',
            url: $('address').value.trim(),
            role: $('role')?.value || '',
            parent: $('parentId')?.value || ''
        }
        for(const k of ['asset','up_sensor','down_sensor'])delete opt[k]
        if ($('icon').value !== '') opt.asset = Number($('icon').value)
        for(const [field,input] of [['down_sensor','downSensor'],['up_sensor','upSensor']]){
            const v=$(input)?.value.trim()
            if(!v) continue
            if(!valid(v) && v!==c.devices[id]?.[field]) return alert('Unknown entity '+v)
            opt[field]=v
        }
        c.devices[id] = opt
    }
    save(c, rev)
}
async function save(cfg, revision = db.revision) {
    if (busy) return alert('Refreshing data. Please retry in a moment.')
    busy = true
    try {
        let r = await call({
            type: 'nexus_flow/save',
            cfg,
            revision
        });
        cat = r.catalog;
        db = r;
        rev = r.revision;
        display();
        if (tab === 'Settings') {
            let id = $('source').value;
            settings();
            if ([...$('existing').options].some(o => o.value === id)) {
                $('existing').value = id;
                editDevice(id)
            }
        }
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
    const out=[], rows=[], slots=[], columns=W<620?3:W<960?5:7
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
    if(openId && !$('drawer').hidden && focusFrame()){requestAnimationFrame(frame);return}
    F = Math.min(W / 640, H / 460) * scale
    let P = positions(),
        route = $('drawer').hidden || nodes[chosen]?.id!==openId ? [] : chain(chosen)
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'
        for (let j = -480; j <= 480; j += 40)
            for (let t of [0, 1]) path([-480, 480].map(q => proj(t ? [j, -42, q] : [q, -42, j])), null, '#49739738', .7)
    const impacted=new Set(Object.values(db.metrics.intel.faults).flat())
    const dim=i=>route.length&&!route.includes(i)&&!db.metrics.intel.deps[openId]?.includes(nodes[i].id)
    let off = i => nodes[i].status === 'Offline';
    edges = []
    parents().forEach((u, i) => {
        if (u < 0) return
        let Q=tracks[i],at=travelAlong(Q),
            rates = nodes[i].flow?.rates || [],
            hot = rates.some(v => v && v[0] > 10)
        edges.push({i,Q})
        let focus = route.includes(i),
            col = off(i)||off(u)||nodes[i].health?.grade==='Down' ? red : nodes[i].health?.grade==='Warning' ? '#ffad68' : focus ? '#ffe59a' : nodes[i].inferred ? '#baabff' : nodes[i].medium==='Wi-Fi'?'#87bcff':nodes[i].medium==='Fibre'?'#ffca78':nodes[i].medium==='Ethernet'?aqua:'#8ba2b8'
        let load=nodes[i].flow?.load
        if(i===0&&db.metrics.intel.load!=null)load=db.metrics.intel.load
        if(heat&&!focus&&!off(i)&&!off(u)&&!['Warning','Down'].includes(nodes[i].health?.grade))col=load==null?'#8294ab':load>=95?'#ff746a':load>=80?'#ffad68':load>=50?'#ffdc76':'#57e4ca'
        if(impacted.has(nodes[i].id)&&!focus&&!off(i))col='#ffad68'
        ctx.globalAlpha=dim(i)?.21:1
        path(Q, null, '#081421', focus ? 7 : 5);
        if (i===0) ctx.setLineDash([]);
        else if (nodes[i].inferred) ctx.setLineDash([4, 5]);
        else if (nodes[i].medium==='Wi-Fi') ctx.setLineDash([8, 5]);
        else if (!['Ethernet','Fibre'].includes(nodes[i].medium)) ctx.setLineDash([2, 5]);
        path(Q, null, col, focus ? 3 : heat&&load!=null ? 1.5+Math.min(5,load/20) : hot ? 2.4 : 1.8);
        ctx.setLineDash([])
        if ((nodes[i].role==='client' && nodes[i].status !== 'Online') || off(i) || off(u)) return
        for (let j = 0; j < 2; j++) {
            let rate = rates[j]?.[0];
            if (!(rate > 0)) continue;
            let count = Math.min(6, 1 + Math.floor(Math.log2(1 + rate)));
            for (let z = 0; z < count; z++) {
                let t = (time / (rate > 10 ? 1.5 : 3.2 + j) + z / count + i * .19) % 1,
                    p = at(j ? 1 - t : t,j ? -2.4 : 2.4),
                    c = j ? blue : aqua;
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
        } = h, limit = Math.max(6,Math.min(19,Math.floor((colSpace-19)/(W<610?5.9:8)))), shortName = labels[i].length > limit ? labels[i].slice(0, limit - 4) + '…'+labels[i].slice(-3) : labels[i], w = Math.min(Math.max(48,colSpace*scale-3),ctx.measureText(shortName).width + (W < 610 ? 20 : 30)), x = clamp(X, w / 2 + 2, W - w / 2 - 2), base = Y + Math.max(12, k * 12) + 17, y = base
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
        menuMore(false)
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
