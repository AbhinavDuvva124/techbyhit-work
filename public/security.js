'use strict';
const $=id=>document.getElementById(id);
let status=null,busy=false;
async function call(action,body={}){
 const opts=action?{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}:{credentials:'same-origin',cache:'no-store'};
 const r=await fetch('/api/security',opts),d=await r.json();
 if(!r.ok){const err=Error(d.error||'Account security unavailable.');err.status=r.status;throw err}return d;
}
async function load(){
 try{status=await call();}
 catch(e){if(e.status!==401)throw e;const r=await fetch('/api/auth',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})});if(!r.ok){location.replace('/login.html');return}status=await call()}
 $('account').textContent=status.email+' · '+status.role;
 $('setup').hidden=true;$('setup-key').value='';$('qr').removeAttribute('src');$('code').value='';
 $('mfa').hidden=!status.mfaEnabled;$('enroll').hidden=true;$('verify').hidden=true;
 if(status.mfaEnabled&&(status.needsMfa||!status.factors.length)){
  $('mfa-info').textContent=status.factors.length?'Enter the current code from your authenticator app.':'Set up an authenticator app such as Google Authenticator or Microsoft Authenticator. Keep the setup key private.';
  if(status.factors.length){$('factor').replaceChildren(...status.factors.map(f=>new Option(f.label,f.id)));$('verify').hidden=false}else $('enroll').hidden=false;
 }else $('mfa-info').textContent='Authenticator verified for this session.';
 $('pw').hidden=status.needsMfa;$('pw-title').textContent=status.requiredRotation?'Required: replace your previous password':'Change your password';
 $('continue').hidden=status.needsMfa||status.requiredRotation;
}
async function run(fn){if(busy)return;busy=true;$('message').textContent='';try{await fn()}catch(e){$('message').textContent=e.message}finally{busy=false}}
$('enroll').onclick=()=>run(async()=>{
 const d=await call('enroll');$('factor').replaceChildren(new Option('TechbyHIT authenticator',d.factorId));$('setup-key').value=d.secret;
 TechbyHITQR.toDataURL(d.uri,{margin:2,width:220,errorCorrectionLevel:'M'},(err,url)=>{if(!err)$('qr').src=url});
 $('setup').hidden=false;$('verify').hidden=false;$('enroll').hidden=true;$('mfa-info').textContent='Scan this QR code privately or enter the setup key in your authenticator, then enter the six-digit code.';
});
$('verify').onsubmit=e=>{e.preventDefault();run(async()=>{await call('verify',{factorId:$('factor').value,code:$('code').value});$('code').value='';$('setup-key').value='';$('qr').removeAttribute('src');await load();$('message').textContent='Authenticator verified.'})};
$('password-form').onsubmit=e=>{e.preventDefault();run(async()=>{
 const password=$('new').value;if(password!==$('confirm-new').value)throw Error('New passwords do not match.');
 await call('change-password',{currentPassword:$('current').value,password});
 $('password-form').reset();location.replace('/login.html?passwordChanged=1');
})};
$('signout').onclick=()=>run(async()=>{try{await fetch('/api/auth',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})})}finally{location.replace('/login.html')}});
if($('signout-all'))$('signout-all').onclick=()=>run(async()=>{try{await call('signout-all')}finally{location.replace('/login.html?signedOutAll=1')}});
run(load);
