/* Role/group directory, each with independent archive sessions. */
(() => {
  const $=id=>document.getElementById(id);
  const key=(id,suffix)=>`${APP_PREFIX}${id}_${suffix}`;
  const roleId=s=>s.roleId||s.id;
  const picker=$('milk-chat-sidebar'), dialog=$('milk-create-dialog'), form=$('milk-create-form');
  let ready=false,busy=false,creating=false,group=false,adding=false,archive=false,epoch=0;
  const current=()=>sessionList.find(s=>s.id===SESSION_ID);
  const currentArchives=()=>current()?sessionList.filter(s=>roleId(s)===roleId(current())):[];
  // Cache only small profile summaries for inactive archives, never history arrays.
  // Cache is page-local, so import/restore/reload cannot carry stale summaries over.
  const profileCache=new Map();
  const summarize=(last)=>last?String(last.text||(last.image?'[图片]':'[消息]')).slice(0,90):'暂无消息';
  const profile=async s=>{
    const active=s.id===SESSION_ID;
    if(active){const g=groupChatReady?groupChatSettings:null;return {...s,role:settings?.partnerName||s.name||'梦角',avatar:DOMElements.partner.avatar.querySelector('img')?.src||null,group:isGroupArchive(s,g),count:g?.members?.length||0,preview:summarize(messages?.[messages.length-1])};}
    let cached=profileCache.get(s.id);
    if(!cached){cached=(async()=>{const [cfg,avatar,g,msgs]=await Promise.all(['chatSettings','partnerAvatar','groupChatSettings','chatMessages'].map(k=>localforage.getItem(key(s.id,k))));return {role:cfg?.partnerName,avatar,groupConfigEnabled:!!g?.enabled,count:g?.members?.length||0,preview:summarize(msgs?.[msgs.length-1])};})();profileCache.set(s.id,cached);cached.catch(()=>{if(profileCache.get(s.id)===cached)profileCache.delete(s.id);});}
    const summary=await cached;return {...s,...summary,role:summary.role||s.name||'梦角',group:isGroupArchive(s,{enabled:summary.groupConfigEnabled})};
  };
  async function directory(){
    const rows=await Promise.all(sessionList.map(profile)), groups=new Map();
    for(const s of rows){const id=roleId(s);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(s);}
    return [...groups].map(([id,archives])=>{
      const chosen=archives.find(s=>s.id===SESSION_ID)||[...archives].sort((a,b)=>(b.lastOpenedAt||b.createdAt||0)-(a.lastOpenedAt||a.createdAt||0))[0];
      const identity=archives.find(s=>s.roleName)||chosen;
      return {...chosen,roleId:id,label:identity.roleName||chosen.role,group:identity.roleKind?identity.roleKind==='group':chosen.group,archives};
    });
  }
  const icon=name=>{const el=document.createElement('i');el.className='fas '+name;el.setAttribute('aria-hidden','true');return el;};
  function avatarEl(s){const a=document.createElement('span');a.className='milk-list-avatar';if(s.avatar&&/^(https?:|data:image\/|blob:)/i.test(s.avatar)){const img=document.createElement('img');img.src=s.avatar;img.alt='';a.append(img);}else a.append(icon(s.group?'fa-users':'fa-user'));return a;}
  async function refresh(){if(!ready)return;const n=++epoch;try{
    // With the picker closed only its current-role header needs refreshing.
    if(!picker.open){const owner=current();if(!owner)return;const active=await profile(owner);if(n!==epoch)return;const b=$('milk-chat-open');const label=document.createElement('span');label.textContent=(owner.roleName||active.role)+' · 人物/群聊';b.replaceChildren();b.append(avatarEl(active),label,icon('fa-chevron-down'));return;}
    const rows=await directory();if(n!==epoch)return;
    const list=$('milk-chat-list');list.replaceChildren();
    const active=rows.find(s=>s.roleId===roleId(current()));
    if(active){const b=$('milk-chat-open');b.replaceChildren();const label=document.createElement('span');label.textContent=active.label+' · 人物/群聊';b.append(avatarEl(active),label,icon('fa-chevron-down'));}
    for(const s of rows){const b=document.createElement('button');b.type='button';b.className='milk-chat-row'+(s.roleId===roleId(current())?' active':'');b.setAttribute('aria-current',s.roleId===roleId(current())?'true':'false');b.append(avatarEl(s));const info=document.createElement('span');info.className='milk-chat-info';const name=document.createElement('strong');name.textContent=s.label;const kind=document.createElement('small');kind.className='milk-chat-kind';kind.textContent=(s.group?'群聊':'单聊')+' · '+s.archives.length+' 个存档';const preview=document.createElement('span');preview.className='milk-chat-preview';preview.textContent=String(s.preview).slice(0,90);info.append(name,kind,preview);b.append(info);b.addEventListener('click',()=>{if(busy)return;if(picker.open)picker.close();switchTo(s.id);});
      const row=document.createElement('div');row.className='milk-directory-row';
      const remove=document.createElement('button');remove.type='button';remove.className='milk-role-delete';remove.title='删除'+(s.group?'群聊':'人物');remove.setAttribute('aria-label',remove.title+' '+s.label);remove.append(icon('fa-trash'));remove.addEventListener('click',async()=>{if(busy)return;const kind=s.group?'群聊':'人物';if(!confirm('确定删除'+kind+'「'+s.label+'」及其全部 '+s.archives.length+' 个存档？\n聊天记录、字卡及专属设置将从本地删除。历史云备份不会删除。'))return;try{await deleteRole(s.roleId);}catch(e){showNotification(e.message,'error');}});row.append(b,remove);list.append(row);}
  }catch(e){console.warn('人物列表读取失败',e);}}
  async function switchTo(id){if(busy||!ready||!sessionList.some(s=>s.id===id))return;if(id===SESSION_ID){hideModal(DOMElements.sessionModal.modal);return;}busy=true;try{clearTimeout(saveTimeout);if(await saveData()!==true)throw Error('当前会话保存失败，已取消切换');const next=sessionList.map(s=>s.id===id?{...s,lastOpenedAt:Date.now()}:s);await localforage.setItem(APP_PREFIX+'sessionList',next);sessionList=next;location.hash=id;location.reload();}catch(e){busy=false;showNotification(e.message,'error');}}
  async function openCreate(isGroup,addOnly=false,asArchive=false){if(!ready||busy||dialog.open||(addOnly&&(!groupChatReady||!groupChatSettings.enabled)))return;group=!!isGroup;adding=!!addOnly;archive=!!asArchive;creating=false;if(picker.open)picker.close();$('milk-create-title').textContent=archive?'新建当前人物的存档':adding?'从单聊添加群成员':group?'创建群聊':'新建单聊';$('milk-chat-name').value='';$('milk-chat-name').required=!adding;$('milk-chat-name').hidden=adding;document.querySelector('label[for="milk-chat-name"]').hidden=adding;$('milk-chat-name').placeholder=archive?'输入存档名称':group?'输入群聊名称':'输入角色名称';$('milk-create-error').textContent='';$('milk-create-submit').textContent=adding?'添加':'创建';$('milk-member-options').hidden=!group||archive;$('milk-member-list').replaceChildren();dialog.showModal();if(group&&!archive){try{const profiles=await directory();if(!dialog.open)return;for(const s of profiles.filter(x=>!x.group)){const label=document.createElement('label');label.className='milk-member-option';const input=document.createElement('input');input.type='checkbox';input.value=s.id;if(adding&&groupChatSettings.members.some(m=>m.sourceSessionId===s.id||m.sourceRoleId===s.roleId))input.disabled=true;label.append(input,avatarEl(s),document.createTextNode(s.label));$('milk-member-list').append(label);}}catch(e){$('milk-create-error').textContent='读取角色失败：'+e.message;}}}
  async function selectedMembers(){const ids=[...$('milk-member-list').querySelectorAll('input:checked')].map(i=>i.value);return Promise.all(ids.map(async id=>{const s=await profile(sessionList.find(x=>x.id===id));return {id:crypto.randomUUID(),sourceSessionId:id,sourceRoleId:roleId(s),name:s.roleName||s.role,avatar:s.avatar||null};}));}
  form.addEventListener('submit',async e=>{e.preventDefault();if(creating||busy)return;creating=true;$('milk-create-submit').disabled=true;let id=null,committed=false;const written=[];try{
    const members=group&&!archive?await selectedMembers():[];
    if(adding){if(!groupChatReady||!groupChatSettings.enabled)throw Error('请先进入群聊');if(!members.length)throw Error('请选择至少一个角色');freezeGroupMessageMembers();groupChatSettings.members.push(...members);if(!await saveGroupChatSettings()){groupChatSettings.members.splice(-members.length);throw Error('群成员保存失败');}updateGroupModeUI();renderMessages(true);dialog.close();return;}
    const name=$('milk-chat-name').value.trim();if(!name)throw Error('请输入名称');
    clearTimeout(saveTimeout);if(await saveData()!==true)throw Error('当前会话保存失败');
    id=crypto.randomUUID().replace(/-/g,'');const put=async(k,v)=>{const full=key(id,k);written.push(full);await localforage.setItem(full,v);};
    const owner=current(), src=archive?await profile(owner):null;
    const newRole=archive?roleId(owner):id;
    const roleName=archive?(owner.roleName||src.role):name;
    const roleKind=archive?(owner.roleKind||(src.group?'group':'private')):(group?'group':'private');
    await put('chatSettings',archive?structuredClone(settings):{...getDefaultSettings(),partnerName:name});
    await put('groupChatSettings',archive?structuredClone(groupChatSettings):{enabled:group,showAvatar:true,showName:true,members});
    await put('chatMessages',[]);
    if(archive){for(const k of ['partnerAvatar','myAvatar','customReplies','customReplyGroups','customEmojis','customPokes','customStatuses','customMottos','customIntros','stickerLibrary','myStickerLibrary','chatBackground','backgroundGallery','partnerPersonas','showPartnerNameInChat']){const v=await localforage.getItem(key(owner.id,k));if(v!==null&&v!==undefined)await put(k,v);}}
    const base=archive?sessionList.map(s=>roleId(s)===newRole?{...s,roleId:newRole,roleName,roleKind}:s):sessionList;
    const next=[...base,{id,name:archive?name:'默认存档',roleId:newRole,roleName,roleKind,createdAt:Date.now(),lastOpenedAt:Date.now()}];await localforage.setItem(APP_PREFIX+'sessionList',next);committed=true;sessionList=next;dialog.close();await switchTo(id);
  }catch(e){if(id&&!committed)await Promise.allSettled(written.map(k=>localforage.removeItem(k)));$('milk-create-error').textContent=e.message;showNotification(e.message,'error');}finally{creating=false;$('milk-create-submit').disabled=false;}});
  $('milk-create-cancel').addEventListener('click',()=>{if(!creating)dialog.close();});
  dialog.addEventListener('cancel',e=>{if(creating)e.preventDefault();});
  $('milk-new-private').addEventListener('click',()=>openCreate(false));$('milk-new-group').addEventListener('click',()=>openCreate(true));$('milk-add-existing').addEventListener('click',()=>openCreate(true,true));
  $('milk-chat-open').addEventListener('click',()=>{if(ready&&!picker.open){picker.showModal();refresh();}});$('milk-chat-close').addEventListener('click',()=>picker.close());
  function openArchive(){return openCreate(!!groupChatSettings.enabled,false,true);}
  // Explicitly move an old archive into an existing identity. No name-based merging.
  async function moveArchive(targetRoleId){if(busy||!ready)return false;const owner=current(), rows=await directory(), from=rows.find(s=>s.roleId===roleId(owner)), target=rows.find(s=>s.roleId===targetRoleId);if(!target||target.roleId===from.roleId||target.group!==from.group)throw Error('请选择同类型的其他人物或群聊');const next=sessionList.map(s=>s.id===owner.id||roleId(s)===target.roleId?{...s,roleId:target.roleId,roleName:target.label,roleKind:target.group?'group':'private'}:s);await localforage.setItem(APP_PREFIX+'sessionList',next);sessionList=next;renderSessionList();await refresh();return true;}
  $('milk-move-archive').addEventListener('click',async()=>{try{const rows=await directory(), from=rows.find(s=>s.roleId===roleId(current()));const options=rows.filter(s=>s.roleId!==from.roleId&&s.group===from.group);if(!options.length){showNotification('没有其他同类型人物或群聊','info');return;}const answer=prompt('将当前存档归入（不会删除或覆盖聊天记录）：\n'+options.map((s,i)=>(i+1)+'. '+s.label).join('\n')+'\n请输入序号');if(answer===null)return;const target=options[Number(answer)-1];if(!target)throw Error('无效序号');await moveArchive(target.roleId);showNotification('已归入 '+target.label,'success');}catch(e){showNotification(e.message,'error');}});
  // Explicit nickname edits update the role identity and all its archives. Automatic
  // persona changes still affect only the current archive, not the directory name.
  async function renameCurrentRole(value){
    const name=String(value||'').trim(),owner=current();
    if(!name||!owner||busy||window._milkDataLeaving||window._milkDataPreparing||window.MilkCloud?.isBusy())throw Error('当前无法修改人物名称，请稍后重试');
    busy=true;window._milkDataPreparing=true;
    const oldName=settings.partnerName, changed=[];
    try{
      clearTimeout(saveTimeout);
      if(await saveData()!==true)throw Error('当前存档保存失败，未修改名称');
      const id=roleId(owner),next=sessionList.map(s=>roleId(s)===id?{...s,roleId:id,roleName:name}:s);
      for(const a of currentArchives()){
        if(a.id===SESSION_ID)continue;
        const k=key(a.id,'chatSettings'),previous=await localforage.getItem(k);
        changed.push([k,previous]);await localforage.setItem(k,{...(previous||getDefaultSettings()),partnerName:name});
      }
      settings.partnerName=name;
      if(await saveData()!==true)throw Error('新昵称保存失败');
      await localforage.setItem(APP_PREFIX+'sessionList',next);sessionList=next;
      profileCache.clear();await refresh();return true;
    }catch(e){
      settings.partnerName=oldName;
      const results=await Promise.allSettled(changed.map(([k,v])=>v==null?localforage.removeItem(k):localforage.setItem(k,v)));
      let restored=true;try{restored=await saveData()===true;}catch{restored=false;}
      profileCache.clear();await refresh();
      if(!restored||results.some(r=>r.status==='rejected'))throw Error('改名失败，部分回滚未完成，请检查存档或从备份恢复');
      throw e;
    }finally{busy=false;window._milkDataPreparing=false;}
  }
  async function deleteRole(id){
    if(busy||!ready||window._milkDataPreparing||window._milkDataLeaving||window.MilkCloud?.isBusy())throw Error('正在保存或备份，请稍后重试');
    const doomed=sessionList.filter(s=>roleId(s)===id),next=sessionList.filter(s=>roleId(s)!==id);
    if(!doomed.length)throw Error('人物或群聊不存在');
    if(!next.length)throw Error('至少保留一个人物或群聊，请先新建一个再删除');
    busy=true;window._milkDataPreparing=true;
    const ids=new Set(doomed.map(s=>s.id)),active=ids.has(SESSION_ID);
    let committed=false;
    try{
      clearTimeout(saveTimeout);if(await saveData()!==true)throw Error('当前存档保存失败，未删除任何人物');
      // Stop new saves before removing an active archive. Commit the directory first:
      // a failed index write cannot destroy any archive data.
      if(active){window._milkDataLeaving=true;window._skipBackup=true;}
      const belongs=k=>doomed.some(a=>k.startsWith(key(a.id,'')))&&!next.some(a=>k.startsWith(key(a.id,'')));
      const lfKeys=(await localforage.keys()).filter(belongs),lsKeys=Object.keys(localStorage).filter(belongs);
      await localforage.setItem(APP_PREFIX+'sessionList',next);committed=true;sessionList=next;
      if(active)SESSION_ID=null;
      const results=await Promise.allSettled(lfKeys.map(k=>localforage.removeItem(k)));
      let cleanupFailed=results.some(r=>r.status==='rejected');
      for(const k of lsKeys)try{localStorage.removeItem(k);}catch{cleanupFailed=true;}
      try{const b=JSON.parse(localStorage.getItem('BACKUP_V1_critical')||'null');if(ids.has(b?.sessionId)){localStorage.removeItem('BACKUP_V1_critical');localStorage.removeItem('BACKUP_V1_timestamp');}}catch{cleanupFailed=true;}
      for(const a of doomed)profileCache.delete(a.id);
      if(cleanupFailed)showNotification('人物已移除，但部分本地数据清理失败；请保留备份','warning');
      else showNotification('已删除'+doomed.length+' 个存档','success');
      if(active){const target=[...next].sort((a,b)=>(b.lastOpenedAt||b.createdAt||0)-(a.lastOpenedAt||a.createdAt||0))[0];location.hash=target.id;location.reload();}
      else {renderSessionList();await refresh();}
      return true;
    }finally{
      if(!committed||!active){window._milkDataLeaving=false;window._skipBackup=false;window._milkDataPreparing=false;busy=false;}
    }
  }
  async function init(){if(!SESSION_ID)return;ready=true;$('milk-top-entry').hidden=false;await refresh();}
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){profileCache.clear();refresh();}});
  let timer;const queue=()=>{clearTimeout(timer);timer=setTimeout(refresh,500);};
  if(typeof MutationObserver!=='undefined'){
    new MutationObserver(queue).observe(DOMElements.chatContainer,{childList:true});
    new MutationObserver(queue).observe(DOMElements.partner.name,{childList:true,subtree:true,characterData:true});
    new MutationObserver(queue).observe(DOMElements.partner.avatar,{childList:true,subtree:true});
  }
  async function decorateModal(){const title=$('milk-archive-title');if(title)title.textContent='存档管理';}
  window.MilkChats={init,refresh,switchTo,openCreate,openArchive,decorateModal,currentArchives,directory,moveArchive,renameCurrentRole,deleteRole};
})();
