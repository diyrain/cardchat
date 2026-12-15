(() => {
  'use strict';
  const PENDING='milkDataPending_v1', RESULT='milkDataResult_v1', TEMP='milkDataPendingImport_v1';
  const mounted=new WeakMap();
  const fmt=b=>(b/1000000).toFixed(2)+' MB';
  const mc=window.MilkCloud;
  // Restore/import must execute without live chat timers or stale in-memory data.
  async function handoff(op,raw){
    if(mc.isBusy())throw Error('云备份正在执行，请稍后再试');
    window._milkDataPreparing=true;
    let staged=null;
    try{
      if(raw!==undefined){staged=TEMP+'_'+crypto.randomUUID();await localforage.setItem(staged,raw);op.temp=staged;}
      clearTimeout(saveTimeout);
      if(await saveData()!==true)throw Error('本地数据尚未成功保存');
      sessionStorage.setItem(PENDING,JSON.stringify(op));
      window._milkDataLeaving=true;window._skipBackup=true;
      location.replace('cloud.html#handoff');
    }catch(e){
      window._milkDataPreparing=false;window._milkDataLeaving=false;window._skipBackup=false;
      sessionStorage.removeItem(PENDING);
      if(staged)try{await localforage.removeItem(staged)}catch{}
      throw e;
    }
  }
  async function finishHandoff(){
    let result,op;
    const main=document.querySelector('main');
    if(main){main.replaceChildren();const p=document.createElement('p');p.textContent='正在安全恢复数据，完成后将自动返回数据管理。';main.append(p);document.documentElement.classList.remove('milk-handoff');}
    try{
      op=JSON.parse(sessionStorage.getItem(PENDING)||'null');
      sessionStorage.removeItem(PENDING);
      if(!op)throw Error('未找到待执行的恢复操作，请重试');
      if(op.kind==='restore')result=await mc.restore({id:op.id},{backupBefore:op.backupBefore===true});
      else if(op.kind==='import'){
        if(typeof op.temp!=='string'||!op.temp.startsWith(TEMP+'_'))throw Error('待导入文件标识无效');
        const raw=await localforage.getItem(op.temp);
        if(!raw)throw Error('未找到待导入文件，请重新选择');
        result=await mc.importLocal(raw,{mode:op.mode});
      }else throw Error('未知恢复操作');
    }catch(e){result='操作未完成：'+e.message;}
    finally{
      if(typeof op?.temp==='string'&&op.temp.startsWith(TEMP+'_'))try{await localforage.removeItem(op.temp)}catch{}
      sessionStorage.setItem(RESULT,result);
      location.replace('index.html');
    }
  }
  function mount(root,{inline=false}={}){
    if(!root||mounted.has(root))return;
    const $=id=>root.querySelector('#'+id),msg=s=>$('status').textContent=s;
    let locked=false,opened=false;
    async function run(fn){
      if(locked)return;locked=true;
      const controls=[...root.querySelectorAll('button,input')];
      controls.forEach(e=>e.disabled=true);
      try{await fn()}catch(e){msg('操作未完成：'+e.message)}finally{locked=false;controls.forEach(e=>e.disabled=false);$('auto').checked=!!mc.meta().auto;}
    }
    async function refresh(){
      const ctx=await mc.context(),rows=await mc.list(ctx);$('usage').textContent=`${rows.length} 个版本 · ${fmt(rows.reduce((n,r)=>n+r.bytes,0))} / 700 MB 保护上限`;
      $('versions').replaceChildren();
      if(!rows.length)$('versions').textContent='暂无云存档，请先在原设备备份。';
      for(const [i,r] of rows.entries()){
        const div=document.createElement('div');div.className='version';const title=document.createElement('p');title.textContent=new Date(r.created_at).toLocaleString()+(i===0?' · 最新':'');const sub=document.createElement('p');sub.className='muted';sub.textContent=fmt(r.bytes);div.append(title,sub);
        const bar=document.createElement('div');bar.className='actions';
        function btn(label,cb){const b=document.createElement('button');b.textContent=label;b.onclick=()=>run(cb);bar.append(b)}
        btn('恢复此版本',async()=>{const backupBefore=$('restore-backup').checked;if(!confirm('请确认其他传讯标签页均已关闭。恢复会替换本地数据。'+(backupBefore?'将先下载恢复前备份。':'未选择下载恢复前备份，请确认已有可用备份。')+'继续吗？'))return;if(inline){msg('正在准备恢复…');await handoff({kind:'restore',id:r.id,backupBefore});}else msg(await mc.restore(r,{backupBefore}));});
        btn('下载',async()=>{mc.exportFile(await mc.download(r),`milk-cloud-${r.id}.json`);msg('已请求下载存档');});
        if(i>0)btn('删除',async()=>{if(!confirm('永久删除这份云端历史存档？'))return;msg(await mc.remove(r));await refresh();});
        div.append(bar);$('versions').append(div);
      }
      $('auto').checked=!!mc.meta().auto;
    }
    $('sync-status').textContent=mc.getStatus();
    const c=mc.config();if(c){$('url').value=c.url;$('key').value=c.key;}else if(inline){$('login').closest('details').open=true;}
    $('auto').checked=!!mc.meta().auto;
    $('login').onsubmit=e=>{e.preventDefault();run(async()=>{mc.setConfig($('url').value,$('key').value);await mc.signIn($('email').value,$('password').value);$('password').value='';await refresh();msg('登录成功');});};
    $('logout').onclick=()=>run(async()=>{await mc.signOut();$('versions').replaceChildren();$('usage').textContent='尚未读取云端容量';msg('已退出云端账号');});
    $('refresh').onclick=()=>run(async()=>{await refresh();msg('云端列表已刷新');});
    $('sync-now').onclick=()=>run(async()=>{msg(await mc.sync({manual:true}));if(!window._milkDataLeaving)await refresh();});
    $('backup').onclick=()=>run(async()=>{try{msg(await mc.backup());}catch(e){if(!e.message.includes('云端存在其他版本')||!confirm('当前设备不是最新云版本。是否将本地数据另存为一个新的云版本？原历史版本仍保留。'))throw e;msg(await mc.backup({allowBranch:true}));}await refresh();});
    $('export').onclick=()=>run(async()=>{if(inline){clearTimeout(saveTimeout);if(await saveData()!==true)throw Error('本地保存失败，未导出');}mc.exportFile(mc.requireSessions(await mc.capture()),`milk-local-${Date.now()}.json`);msg('已请求下载完整离线存档');});
    $('import').onclick=()=>$('import-file').click();
    $('import-file').onchange=()=>{const f=$('import-file').files[0];$('import-file').value='';if(!f)return;run(async()=>{
      let raw;try{raw=JSON.parse((await f.text()).replace(/^\uFEFF/,''));}catch(e){throw Error('无法解析 JSON，请确认下载完整且没有编辑文件。');}
      const info=mc.decodeImport(raw),mode=$('import-replace').checked?'replace':'new';
      const count=info.p.lf.find(([k])=>k==='CHAT_APP_V3_sessionList')[1].length;
      const detail=mode==='new'?`将新增 ${count} 个独立会话，保留原有会话及全局设置，不会额外下载文件。`:(info.legacy?'旧版备份：文件中的数据将覆盖同 ID 数据，未包含的数据将保留。':'完整备份：将替换本地传讯存档。')+' 恢复前会下载当前存档。';
      if(!confirm(detail+'\n请关闭同一浏览器内其他传讯标签页。'+(info.legacy?'\n旧版备份可能缺少图片。':'')+'\n继续吗？'))return;
      if(inline){msg('正在准备导入…');await handoff({kind:'import',mode},raw);}else msg(await mc.importLocal(raw,{mode}));
    });};
    $('auto').onchange=e=>{const enabled=e.target.checked;run(async()=>{await mc.setAuto(enabled);msg(enabled?'自动同步已启用':'自动同步已关闭');if(enabled){msg(await mc.sync({manual:true}));if(!window._milkDataLeaving)await refresh();}});};
    const open=()=>{
      if(locked)return;
      const result=inline?sessionStorage.getItem(RESULT):null;
      if(result){sessionStorage.removeItem(RESULT);msg(result);}
      $('sync-status').textContent=mc.getStatus();
      if(!opened||result){opened=true;if(mc.config())run(async()=>{try{await refresh();if(!result)msg('已连接 Supabase 云存档');}catch(e){if(inline)$('login').closest('details').open=true;msg((result?result+'\n':'')+'云端列表未能读取：'+e.message);}});}
    };
    mounted.set(root,{open});
    if(!inline){open();if(location.hash==='#restore')$('import').scrollIntoView({block:'center'});}
  }
  window.MilkDataPanel={mount,open:root=>mounted.get(root)?.open(),hasResult:()=>!!sessionStorage.getItem(RESULT)};
  if(document.body.classList.contains('milk-cloud-page')){
    if(location.hash==='#handoff')finishHandoff();else mount(document.querySelector('main'));
  }
})();
