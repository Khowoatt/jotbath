/* จดบาท service worker: ใช้งานออฟไลน์ + แสดงแจ้งเตือน */
var V='jb-v1.1.0';
var SHELL=['./','index.html','cloud.js','config.js','manifest.webmanifest','icons/icon-192.png','icons/apple-touch-icon.png'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(V).then(function(c){return c.addAll(SHELL)}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){
  var u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  /* network first: ได้เวอร์ชันใหม่เสมอเมื่อออนไลน์ ออฟไลน์ใช้แคช */
  e.respondWith(fetch(e.request).then(function(r){if(r.ok){var c=r.clone();caches.open(V).then(function(ca){ca.put(e.request,c)})}return r}).catch(function(){return caches.match(e.request,{ignoreSearch:true}).then(function(r){return r||caches.match('index.html')})}));
});
function readDue(){return new Promise(function(res){try{var rq=indexedDB.open('jotbath',1);rq.onupgradeneeded=function(){rq.result.createObjectStore('kv')};rq.onerror=function(){res(null)};
  rq.onsuccess=function(){var db=rq.result,g=db.transaction('kv').objectStore('kv').get('due');g.onsuccess=function(){res(g.result);db.close()};g.onerror=function(){res(null)}}}catch(e){res(null)}})}
function bkk(off){var d=new Date(Date.now()+7*3600e3+off*864e5);return d.toISOString().slice(0,10)}
var fm=function(n){return '฿'+Number(n).toLocaleString('en-US',{maximumFractionDigits:2})};
self.addEventListener('push',function(e){
  var p={};try{p=e.data?e.data.json():{}}catch(x){}
  e.waitUntil(readDue().then(function(snap){
    if(p.t==='test')return self.registration.showNotification('จดบาท',{body:'การแจ้งเตือนใช้งานได้แล้ว 🎉',icon:'icons/icon-192.png',badge:'icons/icon-192.png',tag:'jb-test'});
    var lead=+p.lead||0,today=bkk(0),until=bkk(lead),list=(snap&&snap.list||[]).filter(function(o){return o.d<=until});
    var late=list.filter(function(o){return o.d<today}),now=list.filter(function(o){return o.d>=today});
    var title,body;
    if(!list.length){title='จดบาท';body='มีรายการที่ครบกำหนดช่วงนี้ แตะเพื่อตรวจดูว่าจ่ายแล้วหรือยัง'}
    else{var tot=list.reduce(function(s,o){return s+o.a},0);
      title=(lead&&!now.some(function(o){return o.d===today})?'อีก '+lead+' วันครบกำหนดจ่าย':'วันนี้ครบกำหนดจ่าย')+' · '+fm(tot);
      body=list.slice(0,4).map(function(o){return (o.d<today?'⚠️ ':'')+o.n+' '+fm(o.a)}).join('\n')+(list.length>4?'\nและอีก '+(list.length-4)+' รายการ':'')}
    return self.registration.showNotification(title,{body:body,icon:'icons/icon-192.png',badge:'icons/icon-192.png',tag:'jb-due',data:{url:'./?tab=review'}});
  }));
});
self.addEventListener('notificationclick',function(e){
  e.notification.close();var url=(e.notification.data&&e.notification.data.url)||'./';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(cs){for(var i=0;i<cs.length;i++){if('focus' in cs[i]){cs[i].navigate(url);return cs[i].focus()}}return self.clients.openWindow(url)}));
});
