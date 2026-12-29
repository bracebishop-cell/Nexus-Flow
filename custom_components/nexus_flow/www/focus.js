// The visible device card owns the timer. A stale reply cannot restart it.
let focusSession=null, panelVisible=true
function stopFocusChecks(){
    clearTimeout(focusSession?.timer)
    focusSession=null
}
function currentTarget(){
    if(!panelVisible||document.hidden||tab!=='Map'||!openId||tracing||$('drawer').hidden)return null
    return db?.nodes.find(n=>n.id===openId)
}
function paintFocus(s){
    const box=$('focusChecks')
    if(!box||focusSession!==s)return
    const sent=s.samples.length,received=s.samples.filter(ms=>ms!=null)
    const ping=received.length?(received.reduce((a,b)=>a+b,0)/received.length).toFixed(1)+' ms':'—'
    const loss=sent?Number((100*(sent-received.length)/sent).toFixed(1))+'%':'—'
    const status=s.error||(!sent?'Checking…':received.length?received.length+' of '+sent+' replies':'No replies · ICMP may be blocked')
    box.innerHTML='<div class=tiles>'+tile('Mean ping',ping)+tile('Packet loss',loss)+'</div><small>Live · '+esc(s.ip)+' · '+esc(status)+'</small>'
}
async function sampleFocus(s){
    const start=Date.now()
    try{
        const r=await call({type:'nexus_flow/focus_ping',device:s.id,expected:s.ip})
        if(s!==focusSession)return
        if(r.busy){s.timer=setTimeout(()=>{if(s===focusSession&&currentTarget()?.id===s.id)sampleFocus(s)},1500);return}
        if(r.error){s.error=r.error;s.samples=[]}
        else{
            s.error=''
            s.samples.push(r.latency)
            if(s.samples.length>10)s.samples.shift()
        }
    }catch{
        s.samples=[]
        s.error='Check unavailable · retrying'
    }
    if(s!==focusSession)return
    const n=currentTarget()
    if(!n||s.id!==n.id||s.ip!==n.ip){stopFocusChecks();return}
    if(typeof recordPath==='function'){
        recordPath(s,n)
        const detail=$('pathEvidence')
        if(detail)detail.innerHTML=pathEvidence(n)
    }
    paintFocus(s)
    s.timer=setTimeout(()=>{
        if(s!==focusSession)return
        const next=currentTarget()
        if(next?.id===s.id&&next.ip===s.ip)sampleFocus(s)
        else stopFocusChecks()
    },Math.max(500,(s.error?5000:2000)-(Date.now()-start)))
}
function syncFocusChecks(){
    const n=currentTarget()
    if(n?.address_conflict||!n?.ip||!/^((10|192\.168|172\.(1[6-9]|2\d|3[01]))\.)/.test(n.ip)){
        stopFocusChecks()
        return
    }
    if(focusSession?.id!==n.id||focusSession.ip!==n.ip||focusSession.mac!==n.mac||focusSession.parent!==n.parent||focusSession.port!==n.observed_port){
        stopFocusChecks()
        focusSession={id:n.id,ip:n.ip,mac:n.mac,parent:n.parent,port:n.observed_port,samples:[]}
        sampleFocus(focusSession)
    }
    paintFocus(focusSession)
}
document.addEventListener('visibilitychange',syncFocusChecks)
window.addEventListener('pagehide',stopFocusChecks)
window.addEventListener('pageshow',syncFocusChecks)
window.nexusVisibility=visible=>{
    panelVisible=visible
    syncFocusChecks()
}
