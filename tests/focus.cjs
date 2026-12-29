const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const source=fs.readFileSync(__dirname+'/../custom_components/nexus_flow/www/focus.js','utf8')
const handlers={},pending=[],timers=new Map(),box={}
let id=0
const events={addEventListener:(k,fn)=>handlers[k]=fn}
const ctx=vm.createContext({
    window:events,document:{...events,hidden:false},tab:'Map',tracing:false,openId:'a',
    db:{nodes:[{id:'a',ip:'10.0.0.2'},{id:'b',ip:'192.168.0.4'}]},
    $:()=>box,esc:x=>x,tile:(k,v)=>k+' '+v,
    call:req=>new Promise(resolve=>pending.push({req,resolve})),
    setTimeout:fn=>{timers.set(++id,fn);return id},clearTimeout:i=>timers.delete(i)
})
vm.runInContext(source,ctx)
async function test(){
    ctx.syncFocusChecks()
    ctx.syncFocusChecks()
    assert.equal(pending.length,1)
    ctx.openId='b'
    ctx.syncFocusChecks()
    pending.shift().resolve({latency:22})
    await new Promise(setImmediate)
    assert.equal(timers.size,0)
    assert.equal(pending[0].req.device,'b')
    pending.shift().resolve({latency:4})
    await new Promise(setImmediate)
    assert.match(box.innerHTML,/4.0 ms/)
    const fn=timers.get(id);timers.delete(id);fn()
    pending.shift().resolve({latency:null})
    await new Promise(setImmediate)
    assert.match(box.innerHTML,/50%/)
    ctx.document.hidden=true
    handlers.visibilitychange()
    assert.equal(timers.size,0)
    ctx.document.hidden=false
    handlers.visibilitychange()
    ctx.stopFocusChecks()
    pending.shift().resolve({latency:1})
    await new Promise(setImmediate)
    assert.equal(timers.size,0)
    console.log('Focus lifecycle passed')
}
test().catch(e=>{console.error(e);process.exitCode=1})
