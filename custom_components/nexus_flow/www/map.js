const $ = id => document.getElementById(id),
    cv = $('view'),
    ctx = cv.getContext('2d'),
    pic = new Image;
pic.src = 'devices.png'
const marks = ['<path d="M9 48V16L45 48V16M19 12L55 44V12"/>', '<ellipse cx="32" cy="32" rx="29" ry="12" transform="rotate(-38 32 32)"/><circle cx="32" cy="32" r="6" fill="#60f4da"/><circle cx="50" cy="15" r="4" fill="#95aaff"/>', '<path d="M6 21Q20 7 32 21T58 21M6 33Q20 19 32 33T58 33M6 45Q20 31 32 45T58 45"/>', '<path d="M32 5L56 19V45L32 59 8 45V19Z M8 19L32 33 56 19M32 33V59M20 12L44 26V40"/>', '<path d="M13 48L13 16 51 48V16"/>' + [13, 51].map(x => [16, 48].map(y => '<circle cx="' + x + '" cy="' + y + '" r="6" fill="#102238"/>').join('')).join(''), '<path d="M6 34H18L27 12 37 52 45 30H58M11 22A24 24 0 0 1 51 16M12 47A24 24 0 0 0 54 42"/>']
$('mark').innerHTML = '<svg viewBox="0 0 64 64" stroke="url(#nodes)" stroke-width="4.7" stroke-linejoin="round" stroke-linecap="round" fill="none"><defs><linearGradient id="nodes" x2="1" y2=".8"><stop stop-color="#72ffce"/><stop offset="1" stop-color="#729aff"/></linearGradient></defs>' + marks[4] + '</svg>'
let panX = 0,
    panY = 0,
    flat = false,
    chosen = 0,
    turn = false,
    moving = !matchMedia('(prefers-reduced-motion: reduce)').matches,
    yaw = 0,
    pitch = .8,
    scale = 1,
    mode = 0,
    mix = 0,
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
const tabs = ['Map', 'Devices', 'Mesh', 'Router', 'Analytics', 'Events', 'Settings']
const keys = ['router', 'internet', 'download', 'upload', 'latency', 'loss', 'cpu', 'memory', 'temperature', 'uptime']
const titles = ['Gateway connectivity', 'Internet reachability', 'WAN download rate', 'WAN upload rate', 'Latency', 'Packet loss', 'Router CPU', 'Router memory', 'Temperature', 'Uptime']

function warn(s) {
    $('notice').textContent = s
}

function switchTab(t) {
    tab = t
    $('tabs').innerHTML = tabs.map((n, j) => '<button class="' + (n === tab ? 'active' : '') + '" onclick="switchTab(tabs[' + j + '])">' + n + '</button>').join('')
    $('overview').hidden = t !== 'Map';
    $('extra').hidden = t === 'Map'
    if (!db) return
    if (t === 'Settings') settings()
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

function closeCard() {
    openId = '';
    $('drawer').hidden = true
}

function inspect(i) {
    if (!nodes[i]) return
    spin(false);
    chosen = i;
    openId = nodes[i].id;
    $('picker').selectedIndex = i;
    $('drawer').hidden = false;
    showCard(true)
}

function showCard(resetForm = false) {
    let n = db.nodes.find(v=>v.id===openId) || nodes[chosen];
    if (!n) return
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
    $('data').innerHTML = Object.entries(rows).filter(([k, v]) => v !== undefined && v !== '').map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('')
    const hidden=n.role==='client' && !communicating(n)
    const path=hidden?chain(nodes.findIndex(v=>v.id===n.parent)):chain(chosen)
    $('pathTitle').textContent = hidden ? 'Hidden on map · no current traffic' : path[0] === 0 ? 'Connection path' : 'Partial path · uplink unassigned'
    const crumbs=path.map(i => '<button onclick="inspect(' + i + ')">' + esc(nodes[i].name) + '</button>')
    if(hidden) crumbs.push(esc(n.name))
    $('route').innerHTML=crumbs.join(' → ')
    $('go').hidden = !n.url;
    $('go').removeAttribute('href')
    if (n.url) $('go').href = n.url
    $('target').textContent = n.url || 'No management URL configured'
    if (resetForm) {
        $('edit').open = false;
        $('url').value = n.url || '';
        $('drawer').scrollTop = 0
    }
    $('info').textContent = n.name + ' · ' + n.status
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

function display() {
    const all=db.nodes, nets=all.filter(n=>n.role!=='client'),clients=all.filter(n=>n.role==='client')
    const active=clients.filter(communicating)
    nodes=nets.concat(active)
    labels=nodes.map(n=>n.role==='client'?n.name:n.name.replace(/ +Deco$/i,''))
    asset = nodes.map(n => n.asset)
    indices = nodes.map(n => nodes.findIndex(v => v.id === n.parent))
    chosen = Math.max(0, nodes.findIndex(n => n.id === openId))
    if (openId && !all.some(n=>n.id===openId)) closeCard()
    $('picker').innerHTML = nodes.map(n => '<option>' + esc(n.name) + '</option>').join('');
    $('picker').selectedIndex = chosen
    let m = db.metrics
    let checks = all.filter(n => n.role !== 'client' || n.critical).map(n => n.status)
    if (db.cfg.map.internet || m.sources?.automatic?.internet) checks.push(m.internet)
    if (m.loss && m.loss[1] === '%') checks.push(m.loss[0] <= 2 ? 'Online' : 'Offline')
    if (m.latency && m.latency[1] === 'ms') checks.push(m.latency[0] <= 100 ? 'Online' : 'Offline')
    let known = checks.filter(v => v !== 'Unknown'),
        score = known.length ? Math.round(100 * known.filter(v => v === 'Online').length / known.length) : null
    $('score').textContent = 'Health ' + (score === null ? '—' : score + '%') + ' · ' + known.length + '/' + checks.length + ' checks available'
    $('health').textContent = 'Internet · ' + m.internet + '   /   Router · ' + all[0].status
    const online=clients.filter(n=>n.status==='Online').length
    $('stats').textContent = nets.slice(1).filter(n => n.status === 'Online').length + '/' + (nets.length - 1) + ' Decos online · ' + active.length+' active clients · '+online+' online · WAN ↓ '+fmt(m.download)+'  ↑ '+fmt(m.upload)
    $('info').textContent = clients.length ? (clients.length-active.length)+' hidden · View all '+clients.length+' in Devices' : 'No clients detected'
    if (openId) showCard()
    if (tab !== 'Settings' && tab !== 'Map') other()
}

function jump(j) {
    let n = db.nodes[j];
    if (!n) return
    openId=n.id
    switchTab('Map');
    display();
    reset();
    const index=nodes.findIndex(v=>v.id===n.id)
    if(index>=0) inspect(index)
    else {
        spin(false)
        $('drawer').hidden=false
        showCard(true)
    }
}

function other() {
    let body = '',
        m = db.metrics
    if (tab === 'Devices' || tab === 'Mesh') {
        let list = db.nodes.map((v, i) => [v, i]).filter(([v]) => tab === 'Devices' || ['main', 'deco'].includes(v.role))
        body = (tab==='Mesh'?sourcePanel():'')+'<input id=filter placeholder="Search device, IP, entity or MAC" oninput="filterList()">' + (list.map(([n, i]) => '<button class=row onclick="jump(' + i + ')"><strong>' + esc(n.name) + '</strong><span>' + esc([n.ip, n.mac, n.entity].filter(Boolean).join(' · ')) + '</span><span>' + esc(db.nodes.find(v => v.id === n.parent)?.name || n.hint || '—') + ' · ' + esc(n.link) + ' ' + esc(n.signal)+(n.backhaul?' · '+esc(fmt(n.backhaul)):'')+(n.reported_clients?' · '+esc(n.reported_clients[0])+' clients':'') + '</span><b>' + esc(n.role==='client' && communicating(n)?'Active':n.status) + '</b></button>').join('') || '<p>Assign Deco roles in Settings.</p>')
    } else if (tab === 'Router') {
        body = sourcePanel()+'<button onclick="jump(0)">Inspect gateway ↗</button>' + keys.slice(2).map((k, i) => '<div class=row>' + titles[i + 2] + '<b>' + esc(fmt(m[k])) + '</b></div>').join('') + '<h2>Interface and router entities</h2>' + cat.filter(x => x[2].includes('mikrotik') && x[0].startsWith('sensor.')).map(r => '<div class=row>' + esc(r[1]) + '<span>' + esc(r[0]) + '</span><b>' + esc(r.slice(3).join(' ')) + '</b></div>').join('')
    } else if (tab === 'Events') {
        body = db.events.map(([t, n, v]) => '<div class=row><small>' + stamp(t) + '</small><strong>' + esc(n) + '</strong>' + esc(v) + '</div>').join('') || '<p>Waiting for network state changes.</p>'
    } else if (tab === 'Analytics') {
        let ss = db.samples,
            known = ss.filter(r => r[1] !== 'Unknown')
        body = '<p>Health is the percentage of passing checks with known readings. Checks include gateway, Decos, critical clients, mapped internet status, latency up to 100 ms and loss up to 2% when supplied in these units. Unknown readings are excluded.</p><p>Last 24 hours · ' + ss.length + ' samples · Internet availability ' + (known.length ? (100 * known.filter(r => r[1] === 'Online').length / known.length).toFixed(1) + '% of known samples' : 'unavailable') + '</p>'
        keys.slice(2, 6).forEach((k, i) => {
            let vals = ss.map(r => r[i + 2]),
                max = Math.max(0.01, ...vals.filter(v => v != null))
            body += '<h2>' + titles[i + 2] + ' · ' + esc(fmt(m[k])) + '</h2>'
            if (!vals.some(v => v !== null)) {
                body += '<p>No readings yet. Check the mapping in Settings.</p>';
                return
            }
            body += '<svg width="100%" height="115" viewBox="0 0 800 110" preserveAspectRatio="none">' + vals.map((v, j) => v == null ? '' : '<rect x="' + j * 800 / vals.length + '" y="' + (107 - v / max * 104) + '" height="' + (v / max * 104 + 2) + '" width="' + Math.max(.6, 799 / vals.length) + '" fill="' + (i % 2 ? '#89acff' : '#54f3d1') + '"><title>' + stamp(ss[j][0]) + ' · ' + v + '</title></rect>').join('') + '</svg>'
        })
    }
    let q = $('filter')?.value,
        focused = document.activeElement === $('filter')
    $('extra').innerHTML = '<h2>' + tab + '</h2>' + body
    if ($('filter') && q) {
        $('filter').value = q;
        filterList();
        if (focused) $('filter').focus()
    }
}

function filterList() {
    let q = $('filter').value.toLowerCase();
    document.querySelectorAll('#extra .row').forEach(x => x.hidden = !x.textContent.toLowerCase().includes(q))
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
    editDevice($('existing').value)
}

function editDevice(id) {
    let n = db.nodes.find(d => d.id === id),
        d = db.cfg.devices[id] || {}
    $('form').innerHTML = '<div class=fields><label>Source<input list=entities id=source ' + (id ? 'readonly' : '') + ' value="' + esc(id) + '"></label><label>Display name<input id=alias maxlength=90 value="' + esc(d.name) + '" placeholder="' + esc(n?.name || 'Automatic') + '"></label>' + (id === 'gateway' ? '' : '<label>Role<select id=role>' + options([
        ['', 'Automatic'],
        ['main', 'Main Deco'],
        ['deco', 'Satellite Deco'],
        ['client', 'Client'],
        ['ignore', 'Hide']
    ], d.role) + '</select></label><label>Uplink<select id=parentId>' + options([
        ['', 'Automatic'],
        ['none', 'Unassigned'], ...db.nodes.filter(x => x.id !== id && x.role !== 'client').map(x => [x.id, x.name])
    ], d.parent) + '</select></label>') + '<label>Icon<select id=icon>' + options([
        ['', 'Automatic'], ...['Router', 'Deco', 'Laptop', 'Phone', 'TV', 'TV box', 'Tablet', 'Server', 'Camera'].map((n, i) => [String(i), n])
    ], String(d.asset ?? '')) + '</select></label><label>Management URL<input id=address type=url value="' + esc(d.url ?? n?.url) + '"></label></div>' + (id==='gateway'?'':'<p>Optional dedicated link sensors · For a router LAN port use TX for download and RX for upload. Leave blank for automatic estimates.</p><div class=fields><label>↓ Download<input list=entities id=downSensor value="'+esc(d.down_sensor)+'"></label><label>↑ Upload<input list=entities id=upSensor value="'+esc(d.up_sensor)+'"></label></div>') + '<p><label><input type=checkbox id=critical ' + (d.critical ? 'checked' : '') + '> Critical device</label></p><button onclick="saveDevice(false)">Save device</button> <button onclick="saveDevice(true)">Reset override</button>'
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
    c.alerts = $('alerts').checked;
    save(c, rev)
}

function saveDevice(remove) {
    let c = structuredClone(db.cfg),
        id = $('source').value.trim()
    if (id !== 'gateway' && !valid(id) && !c.devices[id]) return alert('Choose an entity from the list.')
    if (remove) delete c.devices[id]
    else {
        let opt = {
            name: $('alias').value.trim(),
            critical: $('critical').checked,
            url: $('address').value.trim(),
            role: $('role')?.value || '',
            parent: $('parentId')?.value || ''
        }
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
        alert(e.message || String(e));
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

let rowSpace=100, colSpace=100
function positions() {
    const out=[], rows=[], slots=[], columns=W<620?3:W<960?5:7
    const nets=nodes.map((n,i)=>i).filter(i=>nodes[i].role!=='client')
        .sort((a,b)=>chain(a).length-chain(b).length)
    const clients=nodes.map((n,i)=>i).filter(i=>nodes[i].role==='client')
    for(const i of [...nets,-1]){
        const kids=clients.filter(j=>indices[j]===i)
        if(i<0&&!kids.length)continue
        const start=rows.length
        for(let j=0;j<Math.max(1,kids.length);j+=columns) rows.push(kids.slice(j,j+columns))
        if(i>=0)slots[i]=[0,start]
    }
    const cols=Math.max(1,...rows.map(row=>row.length))
    colSpace=W/(cols+1)
    rowSpace=(H-174)/Math.max(1,rows.length-1)
    rows.forEach((row,r)=>row.forEach((i,j)=>slots[i]=[1+(j+.5)*cols/row.length-.5,r]))
    const base=Math.min(1.12,colSpace/145,rowSpace/145)
    F=base*scale
    const orbitOrder=rows.flat()
    const radius=Math.min(W,H-130)*.39/base
    for(let i=0;i<nodes.length;i++){
        const [col,row]=slots[i]
        let x=(col+.5)*colSpace-W/2, y=rows.length===1?0:70+row*rowSpace-H*.49
        if(!clients.length)x=(row%2?-.19:.19)*W
        if(flat){
            out[i]=[panX+W/2+x*scale,panY+H*.49+y*scale]
            continue
        }
        const depth=y/(base*sin(.79)+y*cos(.79)/1800)
        const lateral=x*(1-depth*cos(.79)/1800)/base
        const client=nodes[i].role==='client'
        const angle=2*pi*(client?orbitOrder.indexOf(i)/clients.length:(nets.indexOf(i)-1)/Math.max(1,nets.length-1))
        const r=i===0?0:radius*(client?1:.48)
        out[i]=[lateral*(1-mix)+r*sin(angle)*mix,23,depth*(1-mix)-r*cos(angle)*mix]
    }
    return out
}

function linkPoint(A,B,t,client){
    const [x,y]=flat?A:proj(A), [u,v]=flat?B:proj(B)
    const weight=flat?1:1-mix
    let px=x+(u-x)*t,py=y+(v-y)*t
    if(client){
        const bend=Math.min(54,rowSpace*.48)*Math.min(1,Math.abs(u-x)/(colSpace*2.1*scale))*scale*weight
        py-=bend*Math.sin(pi*t)
    }else{
        px-=Math.min(42,colSpace*.39)*scale*weight*Math.sin(pi*t)
    }
    return [px,py]
}
let prevWidth = innerWidth;
addEventListener('resize', () => {
    if (db && prevWidth !== innerWidth) {
        prevWidth = innerWidth;
        display()
    }
})

function spin(v) {
    turn = v;
    $('auto').classList.toggle('active', v);
    $('auto').textContent = v ? 'Ⅱ Stop orbit' : '↻ Auto orbit'
}

function layout(i) {
    flat = i === 2;
    mode = i === 1 ? 1 : 0;
    reset();
    ['sky', 'rad', 'flat'].forEach((id, j) => $(id).classList.toggle('active', j === i));
    $('auto').disabled = flat;
    $('styleSelect').disabled = flat;
    $('maphelp').textContent = flat ? 'Drag to pan · Pinch or scroll to zoom · Tap a link or device · Mint ↓ Blue ↑' : 'Tap a link for traffic · Mint ↓ Blue ↑ · Drag to orbit · Shift-drag or use two fingers to pan · Pinch or scroll to zoom · Select a device for details.'
}

function reset() {
    spin(false);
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

function path(P, fill, stroke, w = 1) {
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

function dot([x, y], r, c) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, pi * 2);
    ctx.fillStyle = c;
    ctx.fill()
}
const aqua = '#54f3d1',
    blue = '#83a8ff',
    red = '#ff8075'

function renderNode(o, i, offline) {
    let [X, Y, Z, k] = proj(o), c = offline ? red : aqua, r = i === 0 ? 40 : 33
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
    if ($('styleSelect').selectedIndex && pic.naturalWidth) {
        let size = k * (i === 0 ? 81 : 65);
        ctx.drawImage(pic, a % 3 * 418, Math.floor(a / 3) * 418, 418, 418, X - size / 2, Y - size * .83, size, size)
    } else if (a === 1) {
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
    if (turn) yaw += dt * .19;
    if (moving) time += dt
    mix += (mode - mix) * Math.min(1, dt * 6)
    if(Math.abs(mode-mix)<.005) mix=mode
    if (!db || tab !== 'Map' || !W || !H) {
        requestAnimationFrame(frame);
        return
    }
    F = Math.min(W / 640, H / 460) * scale
    let P = positions(),
        route = $('drawer').hidden || nodes[chosen]?.id!==openId ? [] : chain(chosen)
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'
    if (!flat)
        for (let j = -480; j <= 480; j += 40)
            for (let t of [0, 1]) path([-480, 480].map(q => proj(t ? [j, -42, q] : [q, -42, j])), null, '#49739738', .7)
    if (!flat && mix > .02)
        for (let r of [115, 220]) path(Array.from({
            length: 101
        }, (_, j) => proj([r * cos(j * pi / 50), -16, r * sin(j * pi / 50)])), null, 'rgba(102,218,255,' + mix * .35 + ')', 1)
    let off = i => nodes[i].status === 'Offline';
    edges = []
    parents().forEach((u, i) => {
        if (u < 0) return
        let A = P[u],
            B = P[i],
            at = t => linkPoint(A,B,t,nodes[i].role==='client'),
            Q = Array.from({
                length: 21
            }, (_, m) => at(m / 20)),
            rates = nodes[i].flow?.rates || [],
            hot = rates.some(v => v && v[0] > 10)
        edges.push({i,Q})
        let focus = route.includes(i),
            col = off(i) ? red : nodes[i].flow?.load >= 80 ? '#ffad68' : focus ? '#ffe59a' : nodes[i].inferred ? '#baabff' : hot ? aqua : '#64c9d0'
        path(Q, null, col + '30', focus ? 12 : 8);
        if (nodes[i].inferred) ctx.setLineDash([4, 5]);
        else if (/wifi|wireless|ghz|2[._]4g|5g|wlan/i.test(nodes[i].link)) ctx.setLineDash([8, 5]);
        else if (!/ether|wired|lan/i.test(nodes[i].link)) ctx.setLineDash([2, 5]);
        path(Q, null, col, focus ? 4 : hot ? 3.4 : 3);
        ctx.setLineDash([])
        if (nodes[i].status !== 'Online' || nodes[u].status === 'Offline') return
        for (let j = 0; j < 2; j++) {
            let rate = rates[j]?.[0];
            if (!(rate > 0)) continue;
            let count = Math.min(6, 1 + Math.floor(Math.log2(1 + rate)));
            for (let z = 0; z < count; z++) {
                let t = (time / (rate > 10 ? 1.5 : 3.2 + j) + z / count + i * .19) % 1,
                    p = at(j ? 1 - t : t),
                    c = j ? blue : aqua;
                dot(p, 8, c + '55');
                dot(p, 3.8, c)
            }
        }
    })
    hits = [];
    if (flat) {
        P.forEach(([X, Y], i) => {
            let r = Math.min(W < 610 ? 17 : 28, rowSpace*.20,colSpace*.22) * scale
            ctx.globalAlpha = off(i) ? .52 : 1;
            dot([X, Y], r + 2, off(i) ? red : route.includes(i) ? '#ffe59a' : '#548b9f');
            dot([X, Y], r, '#182c42')
            let a = asset[i];
            if (pic.naturalWidth) ctx.drawImage(pic, a % 3 * 418, Math.floor(a / 3) * 418, 418, 418, X - r * .88, Y - r * .88, r * 1.76, r * 1.76);
            ctx.globalAlpha = 1;
            hits.push({
                i,
                X,
                Y,
                k: r / 31,
                Z: 0
            })
        })
    } else P.map((o, i) => [o, i]).sort(([a], [b]) => proj(a)[2] - proj(b)[2]).forEach(([o, i]) => renderNode(o, i, off(i)))
    let used = [];
    ctx.font = '600 ' + (W < 610 ? 10 : W < 920 ? 12 : 14) + 'px system-ui';
    ctx.textAlign = 'center'
    for (let h of [...hits].reverse().sort((a, b) => (b.i === chosen) - (a.i === chosen))) {
        let {
            i,
            X,
            Y,
            k
        } = h, limit = Math.max(6,Math.min(19,Math.floor((colSpace-19)/(W<610?5.9:8)))), shortName = labels[i].length > limit ? labels[i].slice(0, limit - 4) + '…'+labels[i].slice(-3) : labels[i], w = Math.min(Math.max(48,colSpace*scale-3),ctx.measureText(shortName).width + (W < 610 ? 20 : 30)), x = clamp(X, w / 2 + 2, W - w / 2 - 2), base = Y + Math.max(12, k * (flat ? 31 : 12)) + 17, y = base
        if (X < 0 || X > W || Y < -10 || Y > H) continue
        let best = 1e6
        if((flat || (yaw===0 && pitch===.79 && mix<.01)) && rowSpace*scale<48 && i!==chosen && nodes[i].role==='client') continue
        for (let dy of (flat || (yaw===0 && pitch===.79 && mix<.01))?[0]:[0, 31, -31, 62, -62, 93, -93, -124, 124])
            for (let dx of (flat || (yaw===0 && pitch===.79 && mix<.01))?[0]:[0, -w * .6, w * .6, -w, w]) {
                let l = clamp(X + dx, w / 2 + 2, W - w / 2 - 2),
                    t = base + dy
                if (t < 14 || t > H - 15) continue
                let cost = Math.abs(l - X)*1.6 + Math.abs(dy) * 1.5 + (used.some(([a, b, d]) => Math.abs(l - a) < (w + d) / 2 + 3 && Math.abs(t - b) < 30) ? 5000 : 0) + (hits.some(v => Math.abs(l - v.X) < w / 2 + v.k * 24 && t > v.Y - v.k * 48 - 12 && t < v.Y + v.k * (flat ? 30 : 8) + 11) ? 300 : 0) + (t > H - 60 && l > W - 195 ? 600 : 0)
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
    spin(false);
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
    if (flat || e.shiftKey) {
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
        }) => Math.hypot(x - X, y - Y + (flat ? 0 : 15 * k)) < Math.max(22, k * 38));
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
    if (e.key === "Escape") {
        closeCard();
        document.body.classList.remove("big");
        $("expand").textContent = "Full view ⛶"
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
        spin(false);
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
    const title=n.role==='router'?'Internet · WAN':parent?parent.name+' → '+n.name:'Local traffic · no uplink'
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
        (f.load!=null?'<p style="color:'+(f.load>=80?'#ffbb76':'inherit')+'">'+f.load+'% of negotiated rate'+(f.load>=80?' · High load':'')+'</p>':'')+
        (n.role==='client'?'':'<p>'+f.tracked+' tracked downstream clients</p>')+
        (top?'<small>Most active tracked clients · both directions</small>'+top:'')
}
