// Order entire subtrees together. Each branch owns an exclusive interval.
// Wide displays use an ordered tree. Narrow displays route nested paths on
// distinct tracks to the left of the models, keeping all text on the right.
function wireLayout(list,placed,w,h,zoom){
    const byId=new Map(list.map((n,i)=>[n.id,{n,i,kids:[]}]))
    const roots=[],order=[],lines=[]
    for(const p of byId.values()){
        p.parent=byId.get(p.n.parent)
        ;(p.parent?.kids||roots).push(p)
    }
    const rank=p=>placed[p.n.id]?.[0]??p.i
    const sort=items=>items.sort((a,b)=>rank(a)-rank(b)||a.i-b.i)
    let leaf=0,depth=0
    function place(p,level){
        if(p.row!=null)return
        p.level=level;depth=Math.max(depth,level)
        p.row=order.length;order.push(p)
        for(const child of sort(p.kids))place(child,level+1)
        p.col=p.kids.length?(p.kids[0].col+p.kids.at(-1).col)/2:leaf++
    }
    for(const p of sort(roots))place(p,0)
    // A draft can temporarily contain a cycle while its role changes.
    for(const p of byId.values())if(p.row==null){p.parent=null;p.kids=[];place(p,0)}
    const compact=w<540||leaf*132>w
    const pitch=compact?Math.max(78,Math.min(103,h/order.length))*zoom:Math.max(156,Math.min(204,h/(depth+1)))*zoom
    const step=Math.max(132,Math.min(245,w/Math.max(1,leaf)))*zoom
    // Reuse tracks after each subtree. Enclosing cables stay outside all
    // shorter paths, even for a large or uneven fan-out.
    let longest=1
    for(let i=order.length-1;i>=0;i--){
        let used=0
        for(const child of order[i].kids){
            child.track=used+1
            used=Math.max(child.track,child.inside||0)
        }
        order[i].inside=used
        longest=Math.max(longest,used)
    }
    const lane=span=>18+Math.max(5,Math.min(12,84/longest))*(span-1)
    const rail=lane(longest)+10+Math.max(0,(w-lane(longest)-360*zoom)/2)
    const width=compact?Math.max(w,rail+210*zoom):Math.max(w,step*leaf)
    const height=Math.max(h,pitch*(compact?order.length:depth+1))
    const scale=compact?.63*zoom:.94*zoom
    for(const p of order){
        p.u=compact?rail+34*zoom:width/2+(p.col-(leaf-1)/2)*step
        p.v=compact?(p.row+.56)*pitch:(p.level+.43)*pitch
        p.labelWidth=compact?Math.min(330,width-p.u-46*zoom):step-12
        p.labelX=compact?p.u+38*zoom+p.labelWidth/2:p.u
        p.labelY=compact?p.v-10*zoom:p.v+49*zoom
        const q=p.parent
        if(!q)continue
        let path
        if(compact){
            const x=rail-lane(p.track)
            path=[[rail,q.v],[x,q.v+17*zoom],[x,p.v-17*zoom],[rail,p.v]]
        }else{
            const j=q.kids.indexOf(p)
            const start=q.u+Math.min(86,step*.63)*((j+.5)/q.kids.length-.5)
            // Terminate at a small socket just above the silhouette.
            const lift=[12,13,20,21,22,26,28,29].includes(p.n.asset)?30:50
            path=[[start,q.labelY+13],[p.u,p.v-lift*zoom]]
        }
        lines.push({p,q,path})
    }
    return {order,lines,scale,width,height,compact}
}
function wireDistance(x,y,path){
    let best=Infinity
    for(let i=1;i<path.length;i++){
        const [a,b]=path[i-1],u=path[i][0]-a,v=path[i][1]-b
        const t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v||1)))
        best=Math.min(best,Math.hypot(x-a-u*t,y-b-v*t))
    }
    return best
}
