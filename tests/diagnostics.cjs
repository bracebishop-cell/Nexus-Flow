const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const source=fs.readFileSync(__dirname+'/../custom_components/nexus_flow/www/diagnostics.js','utf8')
const ctx=vm.createContext({Date:{now:()=>100000}})
vm.runInContext(source,ctx)
const n={id:'a',ip:'10.0.0.2',mac:'a',status:'Online',health:{grade:'Unknown',issues:[],data:[]}}
const observe=samples=>ctx.recordPath({...n,samples},n)
assert.equal(ctx.assessed(n),'Unknown')
observe([1,2])
assert.equal(ctx.assessed(n),'Unknown')
observe([1,2,3])
assert.equal(ctx.healthColor(n),'#52e5a4')
assert.equal(ctx.assessed(n,{status:'Offline'}),'Down')
assert.equal(ctx.assessed({...n,parent:'moved'}),'Unknown')
assert.equal(ctx.assessed({...n,mac:'changed'}),'Unknown')
assert.equal(ctx.assessed({...n,ip:'10.0.0.3'}),'Unknown')
assert.equal(ctx.assessed({...n,health:{grade:'Warning'}}),'Warning')
assert.equal(ctx.assessed({...n,health:{grade:'Down'}}),'Down')
for(const samples of [[null,null,null],[1,null,3],[110,111,112]]){
    observe(samples)
    assert.equal(ctx.assessed(n),'Warning')
}
ctx.Date.now=()=>190001
assert.equal(ctx.assessed(n),'Unknown')
console.log('Link evidence passed')
observe([null,null,null])
assert.equal(ctx.assessed(n),'Warning')
const fresh={...n,probe:{automatic:true,ts:191},health:{grade:'OK',data:['HA path loss 0 %']}}
assert.equal(ctx.assessed(fresh),'OK')
assert.equal(ctx.healthColor(fresh),'#52e5a4')
