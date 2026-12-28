// Exercise the actual setup projection with coincident legacy positions.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const layout=vm.runInNewContext(fs.readFileSync(__dirname+'/../custom_components/nexus_flow/www/wiring.js','utf8')+';wireLayout')
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
let tested=0
for(const w of [320,390,540,1000,1400])for(const z of [.92,1,1.6]){
 for(const count of [2,9,17,70])for(const mode of [0,1,2,3]){
    const nodes=Array.from({length:count},(_,i)=>({id:String(i),parent:i?String([0,i-1,Math.floor((i-1)/3),(i*31+13)%i][mode]):null}))
    const {order,lines,compact}=layout(nodes,Object.fromEntries(nodes.map(n=>[n.id,[0,0]])),w,410,z)
    assert.equal(lines.length,count-1)
    order.forEach((p,i)=>order.slice(i+1).forEach(q=>{
        assert(Math.abs(p.v-q.v)>65||Math.abs(p.labelX-q.labelX)>(p.labelWidth+q.labelWidth)/2)
    }))
    lines.forEach(({path:a},i)=>lines.slice(i+1).forEach(({path:b})=>{
        for(let u=1;u<a.length;u++)for(let v=1;v<b.length;v++){
            const A=a[u-1],B=a[u],C=b[v-1],D=b[v]
            assert(!(cross(A,B,C)*cross(A,B,D)<-1e-6&&cross(C,D,A)*cross(C,D,B)<-1e-6))
            if(Math.abs(cross(A,B,C))+Math.abs(cross(A,B,D))<1e-6){
                const k=A[0]===B[0]?1:0
                assert(Math.max(Math.min(A[k],B[k]),Math.min(C[k],D[k]))>=Math.min(Math.max(A[k],B[k]),Math.max(C[k],D[k])))
            }
        }
    }))
    if(compact)for(const {path} of lines)for(const [x] of path)assert(x<order[0].u)
    tested++
 }
}
console.log(tested,'setup routing scenarios passed')
