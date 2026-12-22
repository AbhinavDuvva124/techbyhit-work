'use strict';
const $=id=>document.getElementById(id),form=$('login-form'),params=new URLSearchParams(location.hash.slice(1)),query=new URLSearchParams(location.search);
const tokenHash=params.get('activate')||'',resetTokenHash=params.get('reset')||'',recoveryAccess=params.get('type')==='recovery'?(params.get('access_token')||''):'',invitationToken=params.get('invite')||'';
const activate=!!tokenHash;
const resetMode=!!(resetTokenHash||recoveryAccess);
let initialPassword='',forgotMode=false;

function showStatus(){
  if(query.get('passwordChanged')==='1')$('message').textContent='Password updated. Please sign in with your new password.';
  else if(query.get('signedOutAll')==='1')$('message').textContent='Signed out from all devices. Please sign in again.';
}

fetch('/api/auth',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
  if(d&&d.environment==='staging'&&$('env-note')){$('env-note').hidden=false;document.title='Staging sign in | TechbyHIT One';}
}).catch(()=>{});

if(activate||resetMode){
  // Immediately strip sensitive tokens from the URL bar; keep only in memory.
  history.replaceState(null,'',location.pathname);
  $('heading').textContent=resetMode?'Reset your password':'Set your password';
  $('description').textContent='Create a strong, unique company password (at least 12 characters).';
  $('email').hidden=true;document.querySelector('label[for=email]').hidden=true;$('email').required=false;
  $('password').autocomplete='new-password';$('password').minLength=12;$('password').maxLength=128;
  $('confirm-field').hidden=false;$('confirm').required=true;
  $('submit').textContent=resetMode?'Update password':'Set password & sign in';
  if($('forgot-toggle'))$('forgot-toggle').hidden=true;
}else{
  showStatus();
}

const pwLabel=document.querySelector('label[for=password]');
const pwWrap=document.querySelector('.password-wrap');
if($('forgot-toggle')){
  $('forgot-toggle').addEventListener('click',()=>{
    forgotMode=!forgotMode;$('message').textContent='';
    if(forgotMode){
      $('heading').textContent='Reset your password';
      $('description').textContent='Enter your official company email to receive a secure password reset link.';
      if(pwLabel)pwLabel.hidden=true;if(pwWrap)pwWrap.hidden=true;$('password').required=false;
      $('confirm-field').hidden=true;$('confirm').required=false;
      $('submit').textContent='Send reset link';
      $('forgot-toggle').textContent='Back to sign in';
    }else{
      $('heading').textContent='Welcome back';
      $('description').textContent='Sign in using your official company account.';
      if(pwLabel)pwLabel.hidden=false;if(pwWrap)pwWrap.hidden=false;$('password').required=true;
      $('submit').textContent='Sign in';
      $('forgot-toggle').textContent='Forgot your password?';
    }
  });
}

$('show-password').addEventListener('click',()=>{const visible=$('password').type==='password';$('password').type=visible?'text':'password';$('show-password').textContent=visible?'Hide':'Show';$('show-password').setAttribute('aria-label',visible?'Hide password':'Show password')});

form.addEventListener('submit',async e=>{
  e.preventDefault();$('message').textContent='';
  const password=$('password').value;
  if((activate||resetMode||initialPassword)&&password!==$('confirm').value){$('message').textContent='Passwords do not match.';return}
  $('submit').disabled=true;
  try{
    let payload;
    if(forgotMode)payload={action:'forgot-password',email:$('email').value};
    else if(resetMode)payload={action:'reset-password',tokenHash:resetTokenHash,accessToken:recoveryAccess,password};
    else if(activate)payload={action:'activate',tokenHash,invitationToken,linkType:'magiclink',password};
    else if(initialPassword)payload={action:'complete-initial-password',email:$('email').value,initialPassword,password};
    else payload={action:'login',email:$('email').value,password};

    const response=await fetch('/api/auth',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Unable to sign in.');
    if(forgotMode){$('message').textContent=data.message||'If an active account exists, a reset link has been sent.';return}
    if(resetMode){$('password').value='';$('confirm').value='';location.replace('/login.html?passwordChanged=1');return}
    if(data.passwordChangeRequired){
      initialPassword=password;
      $('email').readOnly=true;
      $('heading').textContent='Change your initial password';
      $('description').textContent='Create your own password (at least 12 characters) before accessing the workspace.';
      $('password').value='';$('password').autocomplete='new-password';$('password').minLength=12;$('password').maxLength=128;
      $('confirm-field').hidden=false;$('confirm').required=true;$('submit').textContent='Set password & sign in';
      if($('forgot-toggle'))$('forgot-toggle').hidden=true;
      $('password').focus();return;
    }
    initialPassword='';$('password').value='';$('confirm').value='';
    location.replace(activate&&invitationToken?'/workspace.html#invite='+encodeURIComponent(invitationToken):data.securityRequired?'/security.html':'/workspace.html');
  }catch(e){$('message').textContent=e.message||'Unable to sign in.'}
  finally{$('submit').disabled=false}
});
