/* จดบาท · Google login + Google Drive (appDataFolder) sync + web push
   ไม่มีเซิร์ฟเวอร์เก็บข้อมูลการเงิน: ข้อมูลอยู่ใน Google Drive ของผู้ใช้เท่านั้น */
(function(){
var CFG=window.JB_CONFIG||{};
var SCOPE='openid email profile https://www.googleapis.com/auth/drive.appdata';
var FILE='jotbath.json';
var LS_USER='jb:user',LS_TOK='jb:tok',LS_PUSH='jb:push';
var j=function(s){try{return JSON.parse(s)}catch(e){return null}};
var ls={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}},del:function(k){try{localStorage.removeItem(k)}catch(e){}}};

var C={user:j(ls.get(LS_USER)),status:'idle',lastSync:+ls.get('jb:last')||0,err:'',onChange:function(){}};
var tok=j(ls.get(LS_TOK));
function tokenOk(){return tok&&tok.t&&tok.exp>Date.now()+60000}
C.configured=!!CFG.GOOGLE_CLIENT_ID&&CFG.GOOGLE_CLIENT_ID.indexOf('YOUR_')<0;
C.redirectUri=function(){return location.origin+location.pathname};

/* ---------- OAuth (implicit redirect: ใช้ได้ทั้งเบราว์เซอร์และ PWA บน iPhone) ---------- */
C.login=function(silent){
  if(!C.configured){alert('ยังไม่ได้ใส่ GOOGLE_CLIENT_ID ใน config.js');return}
  var st=Math.random().toString(36).slice(2);try{sessionStorage.setItem('jb:state',st)}catch(e){}
  var p={client_id:CFG.GOOGLE_CLIENT_ID,redirect_uri:C.redirectUri(),response_type:'token',scope:SCOPE,include_granted_scopes:'true',state:st};
  if(silent){p.prompt='none';if(C.user)p.login_hint=C.user.email}else if(C.user)p.login_hint=C.user.email;else p.prompt='select_account';
  location.href='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams(p).toString();
};
function readRedirect(){
  if(!location.hash||location.hash.length<2)return null;
  var h=new URLSearchParams(location.hash.slice(1));
  if(!h.get('access_token')&&!h.get('error'))return null;
  history.replaceState(null,'',location.pathname+location.search);
  var st;try{st=sessionStorage.getItem('jb:state')}catch(e){}
  if(h.get('state')!==st)return {error:'state_mismatch'};
  if(h.get('error'))return {error:h.get('error')};
  return {t:h.get('access_token'),exp:Date.now()+(+h.get('expires_in')||3600)*1000};
}
C.logout=function(clearLocal){
  if(tok&&tok.t){fetch('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(tok.t),{method:'POST',mode:'no-cors'}).catch(function(){})}
  var email=C.user&&C.user.email;
  tok=null;ls.del(LS_TOK);ls.del(LS_USER);ls.del('jb:last');C.user=null;C.fileId=null;
  if(clearLocal&&email)ls.del('jb:data:'+email);
  C.unsubscribePush(true).catch(function(){});
};

async function api(url,opt){
  if(!tokenOk()){C.status='auth';C.onChange();throw new Error('auth')}
  opt=opt||{};opt.headers=Object.assign({Authorization:'Bearer '+tok.t},opt.headers||{});
  var r=await fetch(url,opt);
  if(r.status===401){tok=null;ls.del(LS_TOK);C.status='auth';C.onChange();throw new Error('auth')}
  if(!r.ok)throw new Error('http '+r.status+' '+(await r.text()).slice(0,200));
  return r;
}
async function loadUser(){
  var u=await (await api('https://www.googleapis.com/oauth2/v3/userinfo')).json();
  C.user={email:u.email,name:u.name||u.email,picture:u.picture||''};ls.set(LS_USER,JSON.stringify(C.user));
}
async function findFile(){
  var q=encodeURIComponent("name='"+FILE+"'");
  var d=await (await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q='+q+'&fields=files(id,modifiedTime)&pageSize=1')).json();
  return d.files&&d.files[0]||null;
}
async function readRemote(){
  var f=await findFile();if(!f){C.fileId=null;return null}
  C.fileId=f.id;
  var r=await api('https://www.googleapis.com/drive/v3/files/'+f.id+'?alt=media');
  return j(await r.text());
}
async function writeRemote(data){
  var body=JSON.stringify(data);
  if(!C.fileId){var f=await findFile();if(f)C.fileId=f.id}
  if(C.fileId){
    await api('https://www.googleapis.com/upload/drive/v3/files/'+C.fileId+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body:body});
  }else{
    var b='jb'+Math.random().toString(36).slice(2);
    var mp='--'+b+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify({name:FILE,parents:['appDataFolder']})+'\r\n--'+b+'\r\nContent-Type: application/json\r\n\r\n'+body+'\r\n--'+b+'--';
    var d=await (await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body:mp})).json();
    C.fileId=d.id;
  }
}

/* ---------- local cache per account ---------- */
C.key=function(){return C.user?'jb:data:'+C.user.email:'jb:data:demo'};
C.loadLocal=function(){return j(ls.get(C.key()))};
C.saveLocal=function(S){ls.set(C.key(),JSON.stringify(S))};

/* ---------- sync ---------- */
var timer=null,pushing=false,again=false;
C.queue=function(S){
  if(!C.user)return;
  S._dirty=true;C.saveLocal(S);
  clearTimeout(timer);timer=setTimeout(function(){C.push(S)},1500);
};
C.push=async function(S){
  if(!C.user)return;
  if(pushing){again=true;return}
  if(!tokenOk()){C.status='auth';C.onChange();return}
  if(!navigator.onLine){C.status='offline';C.onChange();return}
  pushing=true;C.status='syncing';C.onChange();
  try{
    var snap=JSON.parse(JSON.stringify(S));delete snap._dirty;
    await writeRemote(snap);
    S._dirty=false;C.saveLocal(S);C.lastSync=Date.now();ls.set('jb:last',String(C.lastSync));C.status='ok';C.err='';
  }catch(e){if(e.message!=='auth'){C.status='error';C.err=e.message}}
  pushing=false;C.onChange();
  if(again){again=false;C.push(S)}
};
/* ดึงข้อมูลจาก Drive แล้วตัดสินว่าใช้ชุดไหน: ชุดที่แก้ล่าสุด (_at) ชนะ */
C.pull=async function(local){
  C.status='syncing';C.onChange();
  var remote=await readRemote();
  var pick=local;
  if(remote&&(!local||(remote._at||0)>(local._at||0)&&!local._dirty))pick=remote;
  else if(remote&&local&&local._dirty&&(remote._at||0)>(local._at||0)){
    /* ทั้งสองฝั่งเปลี่ยน: เก็บชุดล่าสุด และเก็บอีกชุดไว้เป็นสำรองในเครื่อง */
    ls.set(C.key()+':conflict',JSON.stringify(local));pick=remote;
  }
  C.status='ok';C.lastSync=Date.now();ls.set('jb:last',String(C.lastSync));C.onChange();
  return {data:pick,remoteExists:!!remote,needPush:!remote||pick===local&&local&&local._dirty};
};

/* เริ่มต้นตอนเปิดแอป: คืนค่า {mode:'login'|'ready'|'redirecting'} */
C.boot=async function(){
  var r=readRedirect();
  if(r&&r.t){tok=r;ls.set(LS_TOK,JSON.stringify(tok));try{sessionStorage.removeItem('jb:silent')}catch(e){}}
  else if(r&&r.error){C.err=r.error;try{sessionStorage.setItem('jb:silent','done')}catch(e){}}
  if(!C.user&&tokenOk()){try{await loadUser()}catch(e){}}
  if(!C.user)return {mode:'login'};
  if(!tokenOk()){
    var tried;try{tried=sessionStorage.getItem('jb:silent')}catch(e){}
    if(!tried&&navigator.onLine&&C.configured){try{sessionStorage.setItem('jb:silent','1')}catch(e){}C.login(true);return {mode:'redirecting'}}
    C.status='auth';
  }
  return {mode:'ready'};
};
C.tokenOk=tokenOk;

/* ---------- Web push (Cloudflare Worker) ---------- */
C.pushSupported=function(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&!!CFG.PUSH_API&&!!CFG.VAPID_PUBLIC_KEY&&CFG.VAPID_PUBLIC_KEY.indexOf('YOUR_')<0};
C.isStandalone=function(){return window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true};
C.pushState=function(){return j(ls.get(LS_PUSH))};
function b64u(s){var p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
C.subscribePush=async function(days,lead,hour){
  var perm=await Notification.requestPermission();
  if(perm!=='granted')throw new Error('denied');
  var reg=await navigator.serviceWorker.ready;
  var sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(CFG.VAPID_PUBLIC_KEY)});
  var st={on:true,lead:lead,hour:hour,endpoint:sub.endpoint};
  await C.sendPushPrefs(days,st,sub);
  ls.set(LS_PUSH,JSON.stringify(st));return st;
};
C.sendPushPrefs=async function(days,st,sub){
  st=st||C.pushState();if(!st||!st.on)return;
  if(!sub){var reg=await navigator.serviceWorker.ready;sub=await reg.pushManager.getSubscription();if(!sub)return}
  var r=await fetch(CFG.PUSH_API.replace(/\/$/,'')+'/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sub:sub.toJSON(),days:days,lead:st.lead,hour:st.hour})});
  if(!r.ok)throw new Error('push api '+r.status);
};
C.unsubscribePush=async function(quiet){
  var st=C.pushState();ls.del(LS_PUSH);
  try{
    var reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();
    if(sub){if(CFG.PUSH_API)await fetch(CFG.PUSH_API.replace(/\/$/,'')+'/unsubscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})});await sub.unsubscribe()}
  }catch(e){if(!quiet)throw e}
};
C.testPush=async function(){
  var reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();if(!sub)throw new Error('nosub');
  var r=await fetch(CFG.PUSH_API.replace(/\/$/,'')+'/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})});
  if(!r.ok)throw new Error('push api '+r.status);
};

/* ส่งรายการที่ต้องจ่ายให้ service worker (เก็บในเครื่อง ใช้ตอนแสดงแจ้งเตือน) */
C.writeDueSnapshot=function(list){
  try{var rq=indexedDB.open('jotbath',1);rq.onupgradeneeded=function(){rq.result.createObjectStore('kv')};
    rq.onsuccess=function(){var db=rq.result,tx=db.transaction('kv','readwrite');tx.objectStore('kv').put({at:Date.now(),list:list},'due');tx.oncomplete=function(){db.close()}}}catch(e){}
};

window.addEventListener('online',function(){C.onChange('online')});
window.Cloud=C;
})();
