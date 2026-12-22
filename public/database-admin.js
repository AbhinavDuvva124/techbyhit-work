const status=document.getElementById('status'),rotation=document.getElementById('rotation'),refresh=document.getElementById('refresh'),form=document.getElementById('rotate'),result=document.getElementById('result'),key=document.getElementById('key'),manage=document.getElementById('manage-key'),cancel=document.getElementById('cancel-rotation'),guidance=document.getElementById('guidance'),workspace=document.getElementById('continue-workspace');
function showRotation(open){
 rotation.hidden=!open;
 manage.setAttribute('aria-expanded',String(open));
 if(!open)key.value='';
}
async function check(){
 refresh.disabled=true;showRotation(false);manage.hidden=true;workspace.hidden=true;guidance.textContent='';status.textContent='Checking connection…';
 try{
  const r=await fetch('/api/database-setup',{credentials:'same-origin',cache:'no-store'}),d=await r.json();
  if(!r.ok)throw Error(d.error||'Database status unavailable.');
  if(d.healthy){
   status.textContent='Connected · '+(d.active?'Supabase PostgreSQL':'Cloudflare D1')+' · Revision '+d.revision+(d.lastBackup?' · Last completed backup '+new Date(d.lastBackup).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):' · No completed backup')+(d.latestBackupStatus==='Failed'?' · Latest backup failed':'')+(d.backupIntegrity?' · '+d.backupIntegrity:'');
   guidance.textContent=d.active?'Your existing portal connection is working. No new key is required. You can continue to your workspace.':'The local workspace is available. Supabase has not been activated; use workspace settings only if you intend to switch databases.';
   workspace.hidden=false;
  }else{
   status.textContent=d.error||'Connection unavailable.';
   guidance.textContent=d.statusCode==='access_rejected'?'Your saved connection has been rejected. Check the connection again, or use key maintenance if the saved key was revoked.':'Your existing configuration is preserved. Try checking again; creating a new key is not required for a temporary outage.';
  }
  manage.hidden=true;
  manage.textContent=d.statusCode==='access_rejected'?'Manage saved key':'Advanced: Manage key';
 }catch(e){status.textContent=e.message||'Connection unavailable.';guidance.textContent='No credential has been changed.'}finally{refresh.disabled=false}
}
manage.addEventListener('click',()=>showRotation(rotation.hidden));
cancel.addEventListener('click',()=>{showRotation(false);result.textContent=''});
refresh.addEventListener('click',check);
form.addEventListener('submit',async e=>{
 e.preventDefault();const submit=form.querySelector('button[type="submit"]');submit.disabled=true;refresh.disabled=true;manage.disabled=true;cancel.disabled=true;result.textContent='Verifying the new key…';const secret=key.value;key.value='';
 try{const r=await fetch('/api/database-setup',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'rotate',key:secret})});const d=await r.json();if(!r.ok)throw Error(d.error||'Replacement failed.');await check();guidance.textContent='Key replaced successfully. Revoke the previous key in Supabase after confirming the connection.'}catch(e){result.textContent=e.message||'Key replacement failed.'}finally{submit.disabled=false;refresh.disabled=false;manage.disabled=false;cancel.disabled=false}
});
check();
