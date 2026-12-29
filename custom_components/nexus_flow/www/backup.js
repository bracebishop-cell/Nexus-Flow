// Portable settings only. HA connection credentials and observed history stay on the server.
function backupSection(){
    return '<details id=backups><summary>Backup &amp; restore<small>Devices, links, layout, sensors and preferences</small></summary>'+
      '<p>Exports saved settings including private addresses. Keep this file private. Connection credentials, history and this browser’s floor plan stay here.</p>'+
      '<button type=button onclick="downloadConfig()">Download backup</button> '+
      '<button type=button onclick="document.getElementById(\'restoreFile\').click()">Choose backup</button>'+
      '<input id=restoreFile hidden type=file accept=".json,application/json" oninput="event.stopPropagation()" onchange="previewFile(this)">'+
      (db.before_restore?'<p><button type=button onclick="previewConfig(db.before_restore,\'Before previous restore\')">Undo last restore…</button></p>':'')+
      '<div id=restoreReview role=status></div></details>'
}
function downloadConfig(){
    const stamp=new Date().toISOString()
    const file=new Blob([JSON.stringify({format:'nexus_flow',version:1,created:stamp,cfg:db.cfg},null,2)],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(file)
    link.download='Nexus-Flow-'+stamp.replace(/[:.]/g,'-')+'.json'
    document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
function parseBackup(s){
    const b=JSON.parse(s,(key,value)=>{
        if(['__proto__','constructor','prototype'].includes(key))throw Error('Invalid setting')
        return value
    })
    const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)
    if(b?.format!=='nexus_flow'||b.version!==1||!obj(b.cfg)||!obj(b.cfg.devices)||!obj(b.cfg.map)||
        Object.values(b.cfg.devices).some(v=>!obj(v))||Object.keys(b.cfg).some(k=>!['map','devices','positions','alerts','intel','reviews','isp_name','wan_ip'].includes(k)))throw Error('Invalid backup')
    return b
}
async function previewFile(input){
    const file=input.files[0]
    input.value=''
    const output=$('restoreReview')
    output.textContent=''
    if(!file)return
    try{
        if(file.size>8*1024*1024)throw Error('File too large')
        const b=parseBackup(await file.text())
        if(output===$('restoreReview'))previewConfig(b.cfg,'Backup · '+new Date(b.created).toLocaleString())
    }catch{output.textContent='Choose a valid Nexus Flow JSON backup up to 8 MB. Nothing changed.'}
}
function previewConfig(cfg,title){
    const box=$('restoreReview'),form=$('preferences'),revision=db.revision
    box.replaceChildren()
    const line=text=>{const el=document.createElement('p');el.textContent=text;box.append(el)}
    if(form.dataset.dirty||Number(form.dataset.revision)!==revision)return line('Save or discard edits and reopen Settings before restoring.')
    const before=Object.keys(db.cfg.devices),after=Object.keys(cfg.devices)
    line(title)
    line(after.length+' configured devices · '+after.filter(id=>!before.includes(id)).length+' added · '+before.filter(id=>!after.includes(id)).length+' removed · '+Object.keys(cfg.positions||{}).length+' layout positions')
    const a=cfg.intel||{}
    const active=[a.auto_ping!==false&&'automatic link checks',cfg.alerts&&'offline alerts',a.new&&'new client alerts',a.watchdog&&'internet checks',a.reverse_dns&&'reverse DNS',a.dns&&'DNS checks',a.speed_entity&&'scheduled speed tests',Object.values(cfg.devices).some(d=>d.ping)&&'device pings'].filter(Boolean)
    line('Enabled checks and alerts · '+(active.join(', ')||'none'))
    line('This replaces shared settings for all users. Only restore a file you trust. The previous settings will be saved for undo.')
    const apply=document.createElement('button')
    apply.type='button';apply.className='accent';apply.textContent='Restore shared settings'
    apply.onclick=async()=>{
        if(form.dataset.dirty||revision!==db.revision)return line('Settings changed. Reopen Settings and preview again.')
        if(!confirm('Replace the current Nexus Flow configuration?'))return
        settingsPanel='backups'
        if(await save(cfg,revision,true)){
            $('backups').open=true
            $('restoreReview').textContent='Restored. Your previous settings are available above.'
        }
    }
    box.append(apply)
}
