// Exercise the exact default projection and polyline geometry used by the map.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const source=fs.readFileSync(__dirname+'/../custom_components/nexus_flow/www/map.js','utf8')
const code=source.slice(source.indexOf('let rowSpace'),source.indexOf('let prevWidth'))+
  source.slice(source.indexOf('function proj('),source.indexOf('function path('))+
  '\npositions();tracks'
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
for(const [W,H] of [[360,560],[390,720],[820,700],[1400,850]]){
 for(const counts of [[0,0,0,0,0],[0,3,3,3,3],[2,3,2,3,4],[6,4,2,6,4],[10,0,0,0,0]]){
  const nodes=['router','main','deco','deco','deco','isp'].map(role=>({role}))
  const indices=[5,0,1,1,1,-1]
  counts.forEach((count,parent)=>{for(let j=0;j<count;j++){nodes.push({role:'client'});indices.push(parent)}})
  const tracks=vm.runInNewContext(code,{W,H,nodes,indices,scale:1,yaw:0,pitch:.79,panX:0,panY:0,sin:Math.sin,cos:Math.cos})
  assert.equal(tracks.filter(Boolean).length,nodes.length-1)
  tracks.forEach((a,i)=>tracks.slice(i+1).forEach((b,k)=>{
   for(let u=1;u<a.length;u++)for(let v=1;v<b.length;v++){
    const A=a[u-1],B=a[u],C=b[v-1],D=b[v]
    assert.ok(!(cross(A,B,C)*cross(A,B,D)<-1e-6&&cross(C,D,A)*cross(C,D,B)<-1e-6),
        [W,counts,i,i+1+k].join(' / '))
   }
  }))
 }
}
console.log('20 routing scenarios passed')
