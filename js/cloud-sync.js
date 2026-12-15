/* Milk private cloud snapshots. No service-role key in the browser. */
(() => {
  'use strict';
  const CFG='milkCloudConfig_v1', META='milkCloudMeta_v1', BUCKET='milk-private';
  const lfKey=k=>k.startsWith('CHAT_APP_V3_')||k.startsWith('gca_')||k==='callBgImageData';
  const lsKey=k=>lfKey(k)||/^(customWeather_|dailyFortuneNotes_|pokeSym_|dg_|tiSettings_|splashPledgeSigned)/.test(k)||['disabledReplyItems','disabledStickerItems','groupChatSettings','immersive_mode','notifEnabled','headerAlwaysClear','keepaliveAudioEnabled','_dgUserSalt','dailyGreetingShown','diviHistory_v1','callFeatureEnabled','callWindowPos','callWindowSize','callPillPos'].includes(k);
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
  const write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  let client=null, busy=false, sdk=null;
  const config=()=>read(CFG);
  const meta=()=>read(META)||{};
  function setConfig(url,key){
    if(busy)throw Error('同步正在执行，请稍后再配置');
    const u=new URL(url.trim());
    if(u.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/.test(u.hostname)||u.pathname!=='/'||u.search||u.hash||u.username||u.password||u.port) throw Error('请输入官方 Supabase Project URL（https://xxx.supabase.co）');
    key=key.trim();
    if(!key.startsWith('sb_publishable_')) {
      let payload;try{payload=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))}catch{}
      if(payload?.role!=='anon') throw Error('只允许 Publishable key 或旧版 anon key；禁止 secret / service_role key');
    }
    const old=config();if(old?.url!==u.origin||old?.key!==key){localStorage.removeItem(META);client=null;}
    write(CFG,{url:u.origin,key});
  }
  async function getClient(){
    if(client)return client;
    const c=config();if(!c)throw Error('请先配置 Supabase');
    if(!sdk)sdk=import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm').catch(e=>{sdk=null;throw e});
    const {createClient}=await sdk;
    client=createClient(c.url,c.key,{auth:{detectSessionInUrl:false}});return client;
  }
  function checked(result){if(result.error)throw Error(result.error.message);return result.data;}
  async function context(){const c=await getClient();const session=checked(await c.auth.getSession()).session;if(!session)throw Error('请先登录云端账户');return {c,uid:session.user.id};}
  async function signIn(email,password){if(busy)throw Error('同步正在执行，请稍后再登录');const c=await getClient();const data=checked(await c.auth.signInWithPassword({email,password}));const m=meta();if(m.uid!==data.user.id)write(META,{uid:data.user.id,auto:true});return data.user;}
  async function signOut(){if(busy)throw Error('同步正在执行，请稍后再退出');const c=await getClient();checked(await c.auth.signOut());localStorage.removeItem(META);}
  async function capture(){
    if(!window.localforage)throw Error('本地数据库未加载');
    const lf=[],ls=[];
    for(const k of (await localforage.keys()).filter(lfKey).sort()){
      const v=await localforage.getItem(k);if(v!==null&&v!==undefined)lf.push([k,v]);
    }
    for(const k of Object.keys(localStorage).filter(lsKey).sort())ls.push([k,localStorage.getItem(k)]);
    return {format:'milk-cloud-v1',lf,ls};
  }
  function validate(p){
    if(p?.format!=='milk-cloud-v1'||!Array.isArray(p.lf)||!Array.isArray(p.ls))throw Error('存档格式无效');
    for(const [arr,fn,isLS] of [[p.lf,lfKey,false],[p.ls,lsKey,true]]){
      const keys=new Set();for(const e of arr){if(!Array.isArray(e)||e.length!==2||typeof e[0]!=='string'||!fn(e[0])||keys.has(e[0])||(isLS&&typeof e[1]!=='string'))throw Error('存档包含无效数据键');keys.add(e[0]);}
    }return p;
  }
  const sessionKey='CHAT_APP_V3_sessionList';
  function requireSessions(p){
    validate(p);
    const sessions=p.lf.find(([k])=>k===sessionKey)?.[1];
    if(!Array.isArray(sessions)||!sessions.length||sessions.some(s=>!s||typeof s.id!=='string'||!s.id))
      throw Error('存档没有有效角色列表，可能是旧版云页面误导出的空存档。为保护现有数据，未执行恢复。');
    if(new Set(sessions.map(s=>s.id)).size!==sessions.length)throw Error('角色列表包含重复 ID');
    return p;
  }
  const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  function decodeImport(raw){
    if(!isRecord(raw))throw Error('不是有效的 JSON 存档对象');
    if(raw.format==='milk-cloud-v1')return {p:requireSessions(raw),legacy:false,ignored:0};
    if(raw.type!=='full'&&raw.type!=='full-backup-lite'&&!isRecord(raw.indexedDB)&&!isRecord(raw.localforage)){
      if(Array.isArray(raw.messages)||raw.settings||Array.isArray(raw.customReplies))throw Error('这是单会话或字卡备份，请回聊天页面使用对应的导入功能。');
      throw Error('不支持的存档格式');
    }
    const lf=[],ls=[];let ignored=0;
    for(const [k,v] of Object.entries(raw.indexedDB||raw.localforage||{})){
      if(lfKey(k)&&v!==null&&v!==undefined)lf.push([k,v]);else ignored++;
    }
    for(const [k,v] of Object.entries(raw.localStorage||{})){
      if(lsKey(k)&&typeof v==='string')ls.push([k,v]);else ignored++;
    }
    const p={format:'milk-cloud-v1',lf,ls};
    return {p:requireSessions(p),legacy:true,ignored};
  }
  function mergeLegacy(previous,incoming){
    const lf=new Map(previous.lf),ls=new Map(previous.ls);
    for(const [k,v] of incoming.lf){
      if(k===sessionKey){const sessions=new Map((Array.isArray(lf.get(k))?lf.get(k):[]).map(s=>[s.id,s]));for(const s of v)sessions.set(s.id,s);lf.set(k,[...sessions.values()]);}
      else lf.set(k,v);
    }
    for(const [k,v] of incoming.ls)ls.set(k,v);
    return requireSessions({format:'milk-cloud-v1',lf:[...lf],ls:[...ls]});
  }
  const blobOf=p=>new Blob([JSON.stringify(p)],{type:'application/json'});
  async function hash(blob){if(!crypto.subtle)throw Error('请通过 HTTPS 或 localhost 运行');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');}
  // Compare the actual shared content, not navigation history or device-local UI flags.
  const localOnly=k=>['lastSessionId','tour_seen','notifEnabled','callWindowPos','callWindowSize','callPillPos','dailyGreetingShown','splashPledgeSigned','headerAlwaysClear','keepaliveAudioEnabled','immersive_mode'].some(x=>k===x||k==='CHAT_APP_V3_'+x);
  function sharedValue(k,v){
    if(k===sessionKey&&Array.isArray(v))return v.map(({lastOpenedAt,...rest})=>rest);
    if(k.endsWith('_chatSettings')&&isRecord(v)){const {lastStatusChange,nextStatusChange,partnerStatus,...rest}=v;return rest;}
    return v;
  }
  function ordered(v){if(Object.prototype.toString.call(v)==='[object Date]')return v.toJSON();if(Array.isArray(v))return v.map(ordered);if(isRecord(v))return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])]));return v;}
  async function sharedHash(p){
    const clean=arr=>arr.filter(([k])=>!localOnly(k)).map(([k,v])=>[k,ordered(sharedValue(k,v))]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
    return hash(blobOf({format:p.format,lf:clean(p.lf),ls:clean(p.ls)}));
  }
  function keepDeviceState(remote,local){
    const old=new Map(local.lf), target=new Map(remote.lf.filter(([k])=>!localOnly(k))), ls=new Map(remote.ls.filter(([k])=>!localOnly(k)));
    for(const [k,v] of local.lf)if(localOnly(k))target.set(k,v);
    for(const [k,v] of local.ls)if(localOnly(k))ls.set(k,v);
    const opened=new Map((old.get(sessionKey)||[]).map(s=>[s.id,s.lastOpenedAt]));
    target.set(sessionKey,target.get(sessionKey).map(({lastOpenedAt,...s})=>opened.has(s.id)&&opened.get(s.id)!==undefined?{...s,lastOpenedAt:opened.get(s.id)}:s));
    const current=old.get('CHAT_APP_V3_lastSessionId');if(!target.get(sessionKey).some(s=>s.id===current))target.delete('CHAT_APP_V3_lastSessionId');
    return {format:'milk-cloud-v1',lf:[...target],ls:[...ls]};
  }
  async function list(ctx){const {c,uid}=ctx||await context();return checked(await c.from('milk_backups').select('*').eq('user_id',uid).order('created_at',{ascending:false}).order('id',{ascending:false}));}
  const path=(uid,id)=>`${uid}/${id}.json`;
  async function exclusive(fn){if(busy)throw Error('另一项云端操作正在执行');busy=true;try{return await fn()}finally{busy=false;}}
  async function flush(force=true){if(typeof saveData==='function'&&await saveData(force)!==true)throw Error('本地保存失败，未同步');}
  async function pushSnapshot(ctx,rows,p,m){
    const {c,uid}=ctx,head=rows[0]||null,blob=blobOf(p);
    if(blob.size>45000000)throw Error('存档超过45 MB，请使用离线导出；本版本不支持更大的云存档。');
    const sha256=await hash(blob),base=await sharedHash(p);
    if(head?.sha256===sha256){write(META,{...m,uid,head:head.id,base,last:Date.now()});return '内容未变化，无需重复上传';}
    if(rows.reduce((n,r)=>n+r.bytes,0)+blob.size>700000000)throw Error('云存档达到700 MB保护上限，请先删除旧版本');
    const id=crypto.randomUUID(),file=path(uid,id),bucket=c.storage.from(BUCKET);
    checked(await bucket.upload(file,blob,{upsert:false,contentType:'application/json',cacheControl:'0'}));
    try{checked(await c.from('milk_backups').insert({id,user_id:uid,parent_id:head?.id||null,sha256,bytes:blob.size}));}
    catch(e){
      let existing;try{existing=checked(await c.from('milk_backups').select('id').eq('id',id).maybeSingle())}catch{throw Error('提交状态未知，请刷新历史记录确认；本地数据未删除。');}
      if(!existing){await bucket.remove([file]);throw e;}
    }
    write(META,{...m,uid,head:id,base,auto:m.uid===uid&&m.auto===true,last:Date.now()});return '云端备份成功';
  }
  async function backup({automatic=false,allowBranch=false}={}){return exclusive(async()=>{
    const ctx=await context(),rows=await list(ctx),head=rows[0]||null,m=meta();
    if(head&&(m.uid!==ctx.uid||m.head!==head.id)&&!allowBranch)throw Error('云端存在其他版本。请先恢复最新存档，或手动确认另存本地版本。');
    if(automatic&&(!m.auto||m.uid!==ctx.uid||m.head!==head?.id))return '未启用自动备份';
    await flush();return pushSnapshot(ctx,rows,requireSessions(await capture()),m);
  });}
  async function download(row,ctx){const {c,uid}=ctx||await context();if(row.user_id!==uid)throw Error('账户不匹配');const blob=checked(await c.storage.from(BUCKET).download(path(uid,row.id)));if(blob.size!==row.bytes||await hash(blob)!==row.sha256)throw Error('校验失败，未修改本地数据');return requireSessions(JSON.parse(await blob.text()));}
  function exportFile(p,name){const url=URL.createObjectURL(blobOf(p));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  async function apply(p){
    validate(p);const lk=new Set(p.lf.map(e=>e[0])),sk=new Set(p.ls.map(e=>e[0]));
    for(const [k,v] of p.lf)await localforage.setItem(k,v);
    for(const k of (await localforage.keys()).filter(lfKey))if(!lk.has(k))await localforage.removeItem(k);
    for(const k of Object.keys(localStorage).filter(lsKey))if(!sk.has(k))localStorage.removeItem(k);
    for(const [k,v] of p.ls)localStorage.setItem(k,v);
    localStorage.removeItem('BACKUP_V1_critical');localStorage.removeItem('BACKUP_V1_timestamp');
  }
  async function restore(row,{backupBefore=false}={}){return exclusive(async()=>{
    if(!document.body.classList.contains('milk-cloud-page'))throw Error('请在独立云存档页面恢复');
    const ctx=await context(), rows=await list(ctx), target=rows.find(r=>r.id===row.id);if(!target)throw Error('版本已不存在');
    const p=await download(target,ctx), previous=await capture();
    if(backupBefore)exportFile(previous,'milk-before-restore-'+Date.now()+'.json');
    try{await apply(p);}catch(e){try{await apply(previous)}catch{throw Error('恢复和回滚均失败，请使用已有的离线备份或云端历史版本恢复。')}throw Error('恢复失败，已回滚：'+e.message);}
    write(META,{uid:ctx.uid,head:target.id,base:await sharedHash(p),auto:false,last:Date.now()});return '已恢复。请返回聊天页面；自动同步已关闭，确认版本后可重新启用。';
  });}
  // Add sessions without replacing any existing session or shared configuration.
  async function appendSessions(incoming, previous){
    const prefix='CHAT_APP_V3_';
    const migrationKey=prefix+'MIGRATION_V2_DONE';
    const oldList=await localforage.getItem(sessionKey);
    const existing=oldList===null?[]:oldList;
    if(!Array.isArray(existing)||existing.some(s=>!s||typeof s.id!=='string'||!s.id))throw Error('本地会话列表异常，请先检查原有存档');
    const migration=await localforage.getItem(migrationKey);
    if(!migration&&previous.ls.some(([k])=>k.startsWith(prefix)))throw Error('请先打开聊天首页完成旧数据迁移，再关闭其他聊天页面后导入');
    const source=incoming.lf.find(([k])=>k===sessionKey)[1];
    const taken=new Set(existing.map(s=>s.id));
    const keys=[...await localforage.keys(),...Object.keys(localStorage)];
    const mapping=new Map();
    for(const session of source){
      let id;do{id=crypto.randomUUID().replace(/-/g,'')}while(taken.has(id)||keys.some(k=>k.startsWith(prefix+id+'_')));
      taken.add(id);mapping.set(session.id,id);
    }
    // Role identity is separate from archive identity. Remap each imported role once,
    // so all of its imported archives stay together but never join an existing role.
    const roleMapping=new Map();
    const usedRoles=new Set(existing.map(s=>s.roleId||s.id));
    for(const session of source){
      const oldRole=typeof session.roleId==='string'&&session.roleId?session.roleId:session.id;
      if(!roleMapping.has(oldRole)){
        let id=mapping.get(oldRole);
        if(!id||usedRoles.has(id)){do{id=crypto.randomUUID().replace(/-/g,'')}while(usedRoles.has(id)||taken.has(id));}
        usedRoles.add(id);roleMapping.set(oldRole,id);
      }
    }
    // Longest prefix first also handles legacy IDs that contain underscores.
    const pairs=[...mapping].sort((a,b)=>b[0].length-a[0].length);
    const remap=k=>{for(const [old,id] of pairs){const start=prefix+old+'_';if(k.startsWith(start)&&k.length>start.length)return prefix+id+'_'+k.slice(start.length);}return null;};
    const lf=incoming.lf.map(([k,v])=>[remap(k),v]).filter(([k])=>k);
    const ls=incoming.ls.map(([k,v])=>[remap(k),v]).filter(([k])=>k);
    for(const entry of lf)if(entry[0].endsWith('_groupChatSettings')&&Array.isArray(entry[1]?.members))entry[1]={...entry[1],members:entry[1].members.map(m=>({...m,sourceSessionId:mapping.get(m.sourceSessionId)||undefined,sourceRoleId:roleMapping.get(m.sourceRoleId)||undefined}))};
    // Legacy backups have a single global group config; associate it with the source's last active session.
    const legacyOwner=incoming.lf.find(([k])=>k===prefix+'lastSessionId')?.[1] || source[0].id;
    const legacyGroup=incoming.ls.find(([k])=>k==='groupChatSettings')?.[1];
    const targetGroupKey=prefix+mapping.get(legacyOwner)+'_groupChatSettings';
    if(mapping.has(legacyOwner)&&legacyGroup&&!incoming.lf.some(([k])=>k===prefix+'groupSessionMigrationV1')&&!lf.some(([k])=>k===targetGroupKey)){
      let g;try{g=JSON.parse(legacyGroup)}catch{}
      if(g&&Array.isArray(g.members)){
        const srcLF=new Map(incoming.lf);
        lf.push([targetGroupKey,{...g,members:g.members.map((m,i)=>({...m,avatar:m.avatar||srcLF.get(m.avatarRef||(m.id?'gca_'+m.id:'gca_'+i))||null}))}]);
      }
    }
    for(const old of source)for(const key of ['disabledReplyItems','disabledStickerItems']){
      const scoped=prefix+mapping.get(old.id)+'_'+key;
      const val=incoming.ls.find(([k])=>k===key)?.[1];
      if(val!==undefined&&!incoming.lf.some(([k])=>k===prefix+'disabledCardsMigrationV1')&&!ls.some(([k])=>k===scoped))ls.push([scoped,val]);
    }
    const added=source.map(s=>({id:mapping.get(s.id),name:(typeof s.name==='string'&&s.name.trim()?s.name.trim():'会话')+'（导入）',roleId:roleMapping.get(typeof s.roleId==='string'&&s.roleId?s.roleId:s.id),...(typeof s.roleName==='string'&&s.roleName.trim()?{roleName:s.roleName}:{}),...(['private','group'].includes(s.roleKind)?{roleKind:s.roleKind}:{}),createdAt:Number.isFinite(s.createdAt)?s.createdAt:Date.now(),...(Number.isFinite(s.lastOpenedAt)?{lastOpenedAt:s.lastOpenedAt}:{})}));
    const writtenLF=[],writtenLS=[];
    let listAttempted=false,migrationAttempted=false;
    try{
      for(const [k,v] of lf){writtenLF.push(k);await localforage.setItem(k,v);}
      for(const [k,v] of ls){writtenLS.push(k);localStorage.setItem(k,v);}
      if(!migration){migrationAttempted=true;await localforage.setItem(migrationKey,'true');}
      listAttempted=true;await localforage.setItem(sessionKey,[...existing,...added]);
    }catch(e){
      const rollback=[];
      if(listAttempted)rollback.push(oldList===null?localforage.removeItem(sessionKey):localforage.setItem(sessionKey,oldList));
      if(migrationAttempted)rollback.push(migration===null?localforage.removeItem(migrationKey):localforage.setItem(migrationKey,migration));
      for(const k of writtenLF)rollback.push(localforage.removeItem(k));
      for(const k of writtenLS)try{localStorage.removeItem(k)}catch(err){rollback.push(Promise.reject(err));}
      const results=await Promise.allSettled(rollback);
      if(results.some(r=>r.status==='rejected'))throw Error('新增导入失败，部分新增数据清理失败；请勿继续导入，先检查本地存档。');
      throw Error('新增导入失败，已回滚：'+e.message);
    }
    return added;
  }
  async function importLocal(p,{mode='new'}={}){return exclusive(async()=>{
    if(!document.body.classList.contains('milk-cloud-page'))throw Error('请在独立云存档页面恢复');
    const decoded=decodeImport(p),previous=await capture();
    if(mode==='new'){
      // Pause automatic backup before modifying local data; preserve the known cloud head.
      const m=meta();if(m.auto)write(META,{...m,auto:false});
      const added=await appendSessions(decoded.p,previous);
      return `已新增 ${added.length} 个会话，原有会话和全局设置未覆盖。请返回传讯，在存档管理中切换到新存档。自动云同步已关闭，可确认后重新开启。`;
    }
    if(mode!=='replace')throw Error('不支持的导入模式');
    const target=decoded.legacy?mergeLegacy(previous,decoded.p):decoded.p;
    exportFile(previous,'milk-before-import-'+Date.now()+'.json');
    try{await apply(target)}catch(e){try{await apply(previous)}catch{throw Error('导入和回滚均失败，请保留恢复前备份。')}throw Error('导入失败，已回滚：'+e.message);}
    localStorage.removeItem(META);return decoded.legacy?'旧版存档已合并恢复（同名数据以导入文件为准）；自动同步已关闭。':'离线存档已恢复；自动同步已关闭。';
  });}
  async function remove(row){return exclusive(async()=>{
    const ctx=await context(),rows=await list(ctx);if(rows[0]?.id===row.id)throw Error('不能删除最新版本');if(!rows.some(r=>r.id===row.id))throw Error('版本不存在');
    checked(await ctx.c.from('milk_backups').delete().eq('id',row.id).eq('user_id',ctx.uid));
    checked(await ctx.c.storage.from(BUCKET).remove([path(ctx.uid,row.id)]));return '已删除旧版本';
  });}
  async function setAuto(on){if(busy)throw Error('同步正在执行，请稍后再设置');const ctx=await context(),m=meta();write(META,{...(m.uid===ctx.uid?m:{}),uid:ctx.uid,auto:!!on});status(on?'自动同步已启用':'自动同步已关闭');}
  let latestStatus='', started=false, lastCheck=0, lastInteraction=0, interaction=0;
  function getStatus(){return latestStatus||(!config()?'尚未配置云存档':meta().auto?'自动同步已启用':'自动同步已关闭');}
  function status(s){latestStatus=s;for(const id of ['milk-cloud-status','sync-status']){const el=document.getElementById(id);if(el)el.textContent=s;}}
  function canReload(manual=false){
    if(window._milkDataLeaving||window._milkDataPreparing||document.hidden)return false;
    if(typeof DOMElements!=='undefined'&&(DOMElements.messageInput?.value?.trim()||DOMElements.imageInput?.files?.length))return false;
    if(typeof batchMessages!=='undefined'&&batchMessages.length)return false;
    if(window._pendingReplyTimer||Date.now()<(window._milkReplyUntil||0))return false;
    const typing=document.getElementById('typing-indicator-wrapper');if(typing&&typing.style.display&&typing.style.display!=='none')return false;
    if(!manual&&Date.now()-lastInteraction<5000)return false;
    if(document.querySelector('#call-window.visible,#call-incoming-overlay.visible,#call-mini-pill.visible'))return false;
    if(typeof getComputedStyle==='function'&&[...document.querySelectorAll('dialog[open],.modal,#daily-greeting-modal,#tour-overlay')].some(el=>(!manual||el.id!=='data-modal')&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden'&&!el.classList.contains('hidden')))return false;
    return true;
  }
  async function autoApply(remote,previous,ctx,head,m){
    const next=keepDeviceState(remote,previous),base=await sharedHash(next);
    try{await apply(next);}catch(e){try{await apply(previous)}catch{throw Error('同步与回滚均失败，请保留云端历史版本并检查本地数据。')}throw Error('同步失败，已回滚：'+e.message);}
    write(META,{...m,uid:ctx.uid,head:head.id,base,auto:!!m.auto,last:Date.now()});
  }
  // Three-way comparison against the last confirmed common snapshot. No silent merge.
  async function sync({startup=false,manual=false,pushOnly=false,token=null}={}){return exclusive(async()=>{
    if(!config())throw Error('请先配置 Supabase');
    if(!manual&&!meta().auto)return '自动同步已关闭';
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return '离线，等待网络恢复';
    const ctx=await context(),m=meta(),rows=await list(ctx),head=rows[0]||null;
    if(m.uid&&m.uid!==ctx.uid)throw Error('云端账号发生变化，请重新登录后确认存档');
    if(!startup)await flush(false);
    const local=await capture(),localHash=await sharedHash(local);
    const checkCancelled=()=>{if(token?.cancelled)throw Error('启动同步超时，将在后台重试');};checkCancelled();
    const sessions=local.lf.find(([k])=>k===sessionKey)?.[1];
    const empty=!local.lf.some(([k])=>!localOnly(k))&&!local.ls.some(([k])=>!localOnly(k));
    let base=m.uid===ctx.uid?m.base:null;
    const known=m.uid===ctx.uid&&m.head?rows.find(r=>r.id===m.head):null;
    let remote=null,remoteHash=null;
    const getRemote=async()=>{if(!remote){remote=await download(head,ctx);remoteHash=await sharedHash(remote);}return remote;};
    if(!head){
      if(m.head)throw Error('云端历史已清空；请确认后点击立即备份重新建立版本');
      if(!Array.isArray(sessions)||!sessions.length||startup)return '等待本地存档初始化';
      return pushSnapshot(ctx,rows,requireSessions(local),m);
    }
    if(!base&&known){if(known.id===head.id){await getRemote();base=remoteHash;}else base=await sharedHash(await download(known,ctx));}checkCancelled();
    if(m.head===head.id&&base===localHash){write(META,{...m,uid:ctx.uid,head:head.id,base,last:Date.now()});return '已同步至最新版本';}
    // If the server head is unchanged, only the local side has changed.
    if(m.head===head.id&&base&&!empty){if(startup)return '本地有待上传修改';return pushSnapshot(ctx,rows,requireSessions(local),m);}
    await getRemote();checkCancelled();
    if(remoteHash===localHash){write(META,{...m,uid:ctx.uid,head:head.id,base:localHash,last:Date.now()});return '已同步至最新版本';}
    // Missing baseline is not permission to replace an existing local archive.
    if(!empty&&(!base||localHash!==base))throw Error('同步冲突：本地与云端存在不同数据。双方均保留；请离线导出本地后，选择恢复云端或手动备份本地。');
    if(pushOnly)return '云端有更新，返回前台后同步';
    if(startup||document.body.classList.contains('milk-cloud-page')){
      const fresh=await capture();if(await sharedHash(fresh)!==localHash)throw Error('本地存档正在变化，未覆盖数据');checkCancelled();
      const critical=read('BACKUP_V1_critical');
      if(critical?.sessionId&&Array.isArray(critical.messages)&&critical.messages.length&&(!m.last||critical.ts>m.last)){
        const stored=fresh.lf.find(([k])=>k==='CHAT_APP_V3_'+critical.sessionId+'_chatMessages')?.[1];
        const ids=new Set((Array.isArray(stored)?stored:[]).map(x=>x.id));
        if(critical.messages.some(x=>!ids.has(x.id)))throw Error('本地安全备份可能有未写入的消息，未自动覆盖，请先检查本地存档');
      }
      if(token)token.applying=true;await autoApply(remote,fresh,ctx,head,m);return '已自动获取最新云端存档';
    }
    // Never replace IndexedDB under the live chat engine. Reload only after a fresh
    // flush, and re-run the conflict checks before the next initialization.
    const mark=interaction;
    if(!canReload(manual))return manual&&!m.auto?'云端有更新，请完成输入或关闭其他弹窗后再次点击立即同步':'云端有更新，空闲后自动同步';
    await flush(false);const fresh=await capture();
    if(await sharedHash(fresh)!==localHash||mark!==interaction||!canReload(manual))return '本地正在变化，稍后重新检查同步';
    sessionStorage.setItem('milkSyncReload_v1',manual?'manual':'auto');
    window._milkDataLeaving=true;window._skipBackup=true;
    location.reload();return '正在获取最新云端存档';
  });}
  async function performSync(options={}){try{const msg=await sync(options);status(msg);return msg;}catch(e){const message='同步未完成：'+e.message,changed=message!==latestStatus;status(message);if(changed&&!options.startup&&!document.hidden&&e.message.includes('同步冲突')&&typeof showNotification==='function')showNotification('手机和电脑存在不同修改，请在数据管理中处理同步冲突。','warning',6000);if(options.manual)throw e;return getStatus();}}
  async function beforeStart(){
    const requested=sessionStorage.getItem('milkSyncReload_v1');sessionStorage.removeItem('milkSyncReload_v1');
    if(!config()||(!meta().auto&&requested!=='manual'))return false;
    // Do not upload during initialization. Time out only before any mutation;
    // a slow network response must never apply a snapshot after the UI starts.
    const token={cancelled:false,applying:false};let timer;
    const work=performSync({startup:true,manual:requested==='manual',token}).catch(e=>getStatus());
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>{if(!token.applying){token.cancelled=true;status('启动同步超时，稍后自动检查');resolve(getStatus());}},10000);});
    const result=await Promise.race([work,timeout]);clearTimeout(timer);lastCheck=Date.now();
    if(result==='已自动获取最新云端存档'){
      // Some legacy modules read preferences when their script loads, so restart
      // once before initialization to make their in-memory state consistent.
      window._milkDataLeaving=true;window._skipBackup=true;location.reload();return true;
    }
    return false;
  }
  async function autoTick({force=false,pushOnly=false}={}){
    if(!config()||!meta().auto||busy||window._milkDataLeaving||window._milkDataPreparing||(!pushOnly&&document.hidden))return;
    if(!force&&Date.now()-lastCheck<60000)return;
    lastCheck=Date.now();await performSync({pushOnly});
  }
  function start(){if(started)return;started=true;
    for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{lastInteraction=Date.now();interaction++;},true);
    setInterval(()=>autoTick(),15000);
    setTimeout(()=>autoTick({force:true}),15000);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)autoTick({force:true,pushOnly:true});else autoTick({force:true});});
    window.addEventListener('online',()=>autoTick({force:true}));
  }
  window.MilkCloud={isBusy:()=>busy,requireSessions,decodeImport,config,meta,setConfig,context,signIn,signOut,capture,exportFile,list,backup,restore,remove,setAuto,start,beforeStart,sync:performSync,sharedHash,download,importLocal,getStatus};
})();
