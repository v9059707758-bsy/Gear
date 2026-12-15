'use strict';
const $=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const APP_VER='v20';
let db;
function openDB(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open('gear-db',1);
    r.onupgradeneeded=e=>{
      const d=e.target.result;
      if(!d.objectStoreNames.contains('items'))d.createObjectStore('items',{keyPath:'id'});
      if(!d.objectStoreNames.contains('meta'))d.createObjectStore('meta',{keyPath:'k'});
    };
    r.onsuccess=()=>{db=r.result;res()};
    r.onerror=()=>rej(r.error);
  });
}
function dbPut(store,val){return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).put(val);t.oncomplete=res;t.onerror=()=>rej(t.error)})}
function dbGetAll(store){return new Promise((res,rej)=>{const t=db.transaction(store,'readonly');const rq=t.objectStore(store).getAll();rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error)})}
function dbDel(store,key){return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).delete(key);t.oncomplete=res;t.onerror=()=>rej(t.error)})}

const PLACE_COLORS={
  green:{bg:'#1d3324',fg:'#4ade80'},
  orange:{bg:'#3d2a14',fg:'#f59e42'},
  red:{bg:'#4a1518',fg:'#ff8f8f'},
  blue:{bg:'#15293d',fg:'#60a5fa'},
  purple:{bg:'#2d1e3f',fg:'#c084fc'},
  teal:{bg:'#10312b',fg:'#2dd4bf'},
  pink:{bg:'#3d1428',fg:'#f472b6'},
  indigo:{bg:'#1a2040',fg:'#818cf8'},
  lime:{bg:'#25301a',fg:'#a3e635'},
  amber:{bg:'#332a0e',fg:'#fbbf24'},
  gray:{bg:'#2a2f36',fg:'#9aa4af'}
};
const FREE_COLORS=['blue','purple','teal','pink','indigo','lime','amber'];
const GIVEN_ID='pl_given';
const DEF_PLACES=[
  {id:'pl_home',name:'Дома',color:'green'},
  {id:'pl_rapide',name:'В Рапиде',color:'orange'},
  {id:GIVEN_ID,name:'Выдано',color:'red',locked:true}
];
const DEF_TREE=[{name:'Спелео',children:[
  {name:'Обвязки',children:[{name:'нижняя'},{name:'верхняя'}]},
  {name:'Зажимы',children:[{name:'жумары'},{name:'кроли'},{name:'ножные зажимы'},{name:'другие'}]},
  {name:'Спусковые устройства',children:[{name:'десантёры'},{name:'решётки'}]},
  {name:'Усы и стропы',children:[{name:'усы самостраховки'},{name:'ус жумарный'},{name:'оттяжки'},{name:'локалки'}]},
  {name:'Карабины',children:[{name:'муфтованные'},{name:'без муфты'},{name:'автоматы'},{name:'рапиды'},{name:'вспомогательные'}]},
  {name:'Педали'},
  {name:'Транспортники'},
  {name:'Каски'},
  {name:'Верёвки'},
  {name:'Фонари и аккумуляторы'},
  {name:'Прочее'},
  {name:'Комплекты',kit:true}
]}];

let items=[],tree=[],places=[],kits=[];
let viewMode='grid';
let openCats=new Set();
let cur={si:0,ci:null,ui:null};
let search='';
let editingId=null,viewId=null,viewKitId=null,editPhotos=[],vPhotoIx=0;

function statusToColor(name){
  const n=(name||'').toLowerCase();
  if(n==='дома')return'green';
  if(n==='в рапиде')return'orange';
  if(n==='отсутствует'||n==='выдано')return'red';
  return null;
}
function ensurePlace(name,color,locked,forcedId){
  let p=places.find(x=>x.name.toLowerCase()===name.toLowerCase());
  if(p){if(!p.color)p.color=color;if(locked)p.locked=true;return p}
  p={id:forcedId||uid(),name:name,color:color||nextFreeColor()};
  if(locked)p.locked=true;
  places.push(p);
  return p;
}
function nextFreeColor(){
  const used=places.map(p=>p.color);
  for(const c in PLACE_COLORS)if(!used.includes(c))return c;
  return'gray';
}
function sortedPlaces(){return places.filter(p=>!p.locked).concat(places.filter(p=>p.locked))}
function repairTree(list){
  const byCat={};
  for(const i of list){if(i.sub){(byCat[i.cat]=byCat[i.cat]||{});byCat[i.cat][i.sub]=true}}
  let changed=false;
  for(const s of tree){
    if(!s.children)s.children=[];
    for(const c of s.children){
      const need=byCat[c.name];
      if(!need||c.kit)continue;
      if(!c.children)c.children=[];
      const have=new Set(c.children.map(u=>u.name));
      for(const sn in need){
        if(!have.has(sn)){c.children.push({name:sn});changed=true}
      }
    }
  }
  return changed;
}
async function load(){
  let mig=false;
  const it=await dbGetAll('items');
  const meta=await dbGetAll('meta');
  const mk=k=>meta.find(m=>m.k===k);
  const mt=mk('tree'),mp=mk('places'),mkits=mk('kits'),mv=mk('view'),mo=mk('cats'),mst=mk('statuses');
  if(mt&&Array.isArray(mt.tree))tree=mt.tree;
  else if(mo&&Array.isArray(mo.cats)&&mo.cats.length)tree=[{name:'Спелео',children:mo.cats.map(n=>({name:n}))}];
  else tree=JSON.parse(JSON.stringify(DEF_TREE));
  if(!tree.length)tree=JSON.parse(JSON.stringify(DEF_TREE));
  if(!tree.some(s=>(s.children||[]).some(c=>c.kit))){
    const kc={name:'Комплекты',kit:true};
    tree[0].children.push(kc);
  }else{
    tree.forEach(s=>{(s.children||[]).forEach(c=>{
      if(c.kit&&c.name==='Комплект')c.name='Комплекты';
    })});
    it.forEach(i=>{if(i.cat==='Комплект'){i.cat='Комплекты';mig=true}});
  }
  places=(mp&&Array.isArray(mp.places)&&mp.places.length)?mp.places:[];
  if(!places.length&&mst&&Array.isArray(mst.statuses)){
    for(const s of mst.statuses)ensurePlace(s.name,statusToColor(s.name));
  }
  ensurePlace('Дома','green',false,'pl_home');
  const homeP=places.find(p=>p.name.toLowerCase()==='дома');
  if(homeP&&homeP.id!=='pl_home'){
    const oldHomeId=homeP.id;
    homeP.id='pl_home';
    for(const i of it){if(i.placeId===oldHomeId){i.placeId='pl_home';mig=true}}
    for(const k of kits){if(k.placeId===oldHomeId)k.placeId='pl_home'}
    mig=true;
  }
  ensurePlace('В Рапиде','orange',false,'pl_rapide');
  ensurePlace('Выдано','red',true,GIVEN_ID);
  const lockedP=places.filter(p=>p.locked),freeP=places.filter(p=>!p.locked);
  const orderWas=places.map(p=>p.id).join('|');
  places=freeP.concat(lockedP);
  if(orderWas!==places.map(p=>p.id).join('|'))mig=true;
  const seen=new Set();
  for(const p of places){
    if(seen.has(p.color)){const c=nextFreeColor();if(c){p.color=c;mig=true}}
    seen.add(p.color);
  }
  kits=(mkits&&Array.isArray(mkits.kits))?mkits.kits:[];
  for(const k of kits){if(!k.placeId){k.placeId='pl_home';mig=true}}
  const mg=mk('glog');
  if(mg&&Array.isArray(mg.glog))glog=mg.glog;
  viewMode=(mv&&mv.view)||'grid';
  for(const i of it){
    if(!i.placeId){i.placeId='pl_home';mig=true}
    if(!i.qty||i.qty<1){i.qty=1;mig=true}
    if(i.lends===undefined){i.lends=[];mig=true}
    if(i.history===undefined){i.history=[];mig=true}
    if(i.kitId===undefined){i.kitId=null;mig=true}
    if(i.placeId===undefined||i.placeId===null||!places.some(p=>p.id===i.placeId)){
      if(i.status){
        const pl=places.find(p=>p.name.toLowerCase()===String(i.status).toLowerCase());
        i.placeId=pl?pl.id:null;
      }else i.placeId=null;
      mig=true;
    }
    if(i.status){
      if(i.status==='Отсутствует'&&i.holder&&!i.lends.length){
        i.lends=[{id:uid(),who:i.holder,note:i.holder,qty:i.qty,date:i.givenDate||''}];
        addHist(i,'Выдано: '+i.qty+' — '+i.holder+(i.givenDate?' ('+fmtDate(i.givenDate)+')':''));
        i.placeId=GIVEN_ID;
      }
      delete i.status;delete i.holder;delete i.givenDate;delete i.returnDate;
      mig=true;
    }
    if(!i.history.length&&i.created)i.history=[{ts:i.created,txt:'Создано'}];
  }
  for(const k of kits){
    if(k.lends===undefined){k.lends=[];mig=true}
    if(k.history===undefined){k.history=[];mig=true}
    if(k.placeId&&places.some(p=>p.id===k.placeId)){}
    else k.placeId=null;
  }
  for(const i of it){for(const k of kits){if(k.itemIds&&k.itemIds.includes(i.id))i.kitId=k.id}}
  for(const i of it){
    if(i.kitId){
      const k=kitById(i.kitId);
      if(k){
        if(!k.itemIds)k.itemIds=[];
        if(!k.itemIds.includes(i.id)){k.itemIds.push(i.id);mig=true}
      }else{i.kitId=null;mig=true}
    }
  }
  if(repairTree(it))mig=true;
  items=it.sort((a,b)=>(b.updated||0)-(a.updated||0));
  if(cur.si>=tree.length)cur={si:0,ci:null,ui:null};
  if(mig){await saveTree();await savePlaces();await saveKits();
    const rs=await Promise.allSettled(items.map(i=>dbPut('items',i)));
    const fail=rs.filter(r=>r.status==='rejected').length;
    if(fail)toast('Не удалось сохранить '+fail+' шт. — в хранилище телефона мало места. Сделайте экспорт (бэкап).')}
  if(mv)await dbPut('meta',{k:'view',view:viewMode});
  $('#appVer').textContent=APP_VER;
  applyViewMode();
  render();
  renderBanner();
}
async function saveTree(){await dbPut('meta',{k:'tree',tree:tree})}
async function savePlaces(){await dbPut('meta',{k:'places',places:places})}
async function saveKits(){await dbPut('meta',{k:'kits',kits:kits})}
async function saveView(){await dbPut('meta',{k:'view',view:viewMode})}

function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('show'),2400)}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function fmtDate(d){try{return new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'})}catch(e){return d||''}}
function fmtShort(ts){try{return new Date(ts).toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'})}catch(e){return''}}
function pluralCards(n){const a=n%10,b=n%100;return n+' карточ'+(b>=11&&b<=14?'ек':(a===1?'ка':(a>=2&&a<=4?'ки':'ек')))}
(function(){
  const KEY='gearErrLog';
  function pushErr(kind,msg){
    try{
      const arr=JSON.parse(localStorage.getItem(KEY)||'[]');
      arr.unshift({t:Date.now(),k:kind,m:String(msg||'').slice(0,220)});
      localStorage.setItem(KEY,JSON.stringify(arr.slice(0,8)));
    }catch(e){}
  }
  window.addEventListener('error',e=>pushErr('js',(e&&e.message||'?')+(e&&e.lineno?' @'+e.lineno:'')));
  window.addEventListener('unhandledrejection',e=>{let m='';try{m=(e&&e.reason&&(e.reason.message||e.reason))||'?'}catch(x){}pushErr('async',m)});
  window.__pushGearErr=pushErr;
})();
function daysBetween(d){const diff=Math.floor((Date.now()-new Date(d).getTime())/864e5);return Math.max(0,diff)}
function placeById(id){return places.find(p=>p.id===id)||null}
function placeName(id){const p=placeById(id);return p?p.name:''}
function kitById(id){return kits.find(k=>k.id===id)||null}
function addHist(x,txt){if(!x.history)x.history=[];x.history.unshift({ts:Date.now(),txt:txt});glogPush(x.name||'',txt)}
let glog=[];
function saveGlog(){dbPut('meta',{k:'glog',glog:glog.slice(0,500)}).catch(()=>{})}
function glogPush(name,txt){glog.unshift({ts:Date.now(),name:name||'',txt:txt});if(glog.length>500)glog.length=500;saveGlog()}
function activeLends(x){return (x.lends||[]).filter(l=>!l.returnedAt)}
function outCount(x){return activeLends(x).reduce((s,l)=>s+Math.max(1,+l.qty||1),0)}
function overdue(x){return activeLends(x).some(l=>l.returnDate&&new Date(l.returnDate)<new Date(new Date().setHours(0,0,0,0)))}

function sortedCats(ch){
  return ch.map((c,ci)=>({c:c,ci:ci})).sort((a,b)=>{
    const ka=/^проч/i.test(a.c.name)?1:(a.c.kit?2:0);
    const kb=/^проч/i.test(b.c.name)?1:(b.c.kit?2:0);
    return ka-kb;
  });
}
function statusBadgeInfo(x){
  const oc=outCount(x);
  if(oc>0){
    const g=PLACE_COLORS.red;
    return{bg:g.bg,fg:g.fg,txt:oc>=x.qty?'Выдано':('Выдано ('+oc+' из '+x.qty+')'),onHands:true};
  }
  const p=placeById(x.placeId);
  if(p){const c=PLACE_COLORS[p.color]||PLACE_COLORS.gray;return{bg:c.bg,fg:c.fg,txt:p.name,onHands:false}}
  return{bg:PLACE_COLORS.gray.bg,fg:PLACE_COLORS.gray.fg,txt:'Дома',onHands:false};
}

function matchedItems(){
  if(search)return items.filter(i=>((i.name||'')+' '+(i.note||'')+' '+(i.cat||'')+' '+(i.sub||'')).toLowerCase().includes(search));
  const sec=tree[cur.si];
  if(!sec)return[];
  if(cur.ci===null)return items.filter(i=>i.sec===sec.name);
  const cat=(sec.children||[])[cur.ci];
  if(!cat)return[];
  if(cur.ui===null)return items.filter(i=>i.sec===sec.name&&i.cat===cat.name);
  const sub=((cat.children||[])[cur.ui]);
  return items.filter(i=>i.sec===sec.name&&i.cat===cat.name&&i.sub===(sub?sub.name:''));
}

function renderSide(){
  const sec=tree[cur.si]||{name:'',children:[]};
  $('#sideSec').textContent=sec.name.toUpperCase();
  let h='';
  sortedCats(sec.children||[]).forEach(({c,ci})=>{
    const isKit=!!c.kit;
    const hasSub=c.children&&c.children.length;
    const on=(cur.ci===ci&&cur.ui===null);
    const cls='cat'+(isKit?' kit':'')+(on?' on':'')+(hasSub&&openCats.has(ci)?' open':'');
    if(hasSub&&openCats.has(ci)){
      h+='<div class="'+cls+'" data-ci="'+ci+'"><span>'+esc(c.name)+'</span><span class="arr">›</span></div>';
      c.children.forEach((u,ui)=>{
        const on2=(cur.ci===ci&&cur.ui===ui);
        h+='<div class="sub show '+(on2?'on':'')+'" data-ci="'+ci+'" data-ui="'+ui+'">'+esc(u.name)+'</div>';
      });
    }else{
      h+='<div class="'+cls+'" data-ci="'+ci+'"><span>'+esc(c.name)+'</span>'+(hasSub?'<span class="arr">›</span>':'')+'</div>';
    }
  });
  $('#sideList').innerHTML=h;
}

function emojiFor(i){
  const n=(i.name||'').toLowerCase();
  if(/ролик/.test(n))return'⚙️';
  const c=((i.cat||'')+' '+(i.sub||'')).toLowerCase();
  if(/(^|[^а-яёa-z])ус([^а-яёa-z]|$)|усы|строп|оттяжк|локал/.test(c))return'🎗';
  if(/обвязк/.test(c))return'👙';
  if(/зажим|жумар|крол|пантин/.test(c))return'📈';
  if(/спуск|десант|решёт|решет|стоппер|катал/.test(c))return'📉';
  if(/карабин|трапеция|овал|рапид/.test(c))return'🧷';
  if(/педал/.test(c))return'🦶';
  if(/транспорт|косметичк/.test(c))return'🎒';
  if(/каск/.test(c))return'⛑';
  if(/верёвк|верев/.test(c))return'🧶';
  if(/фонар|аккум|заряд/.test(c))return'🔦';
  return'📦';
}

function cardHTML(i){
  const b=statusBadgeInfo(i);
  const ph=i.photos&&i.photos.length?
    '<img src="'+i.photos[0]+'" alt="" loading="lazy">'+(i.photos.length>1?'<span class="cnt">'+i.photos.length+' фото</span>':''):
    '<span class="emoji">'+emojiFor(i)+'</span>';
  const badges=(i.qty>1?'<span class="qtybadge">×'+i.qty+'</span>':'')+
    (i.kitId&&kitById(i.kitId)?'<span class="kitbadge" title="В комплекте">🔗</span>':'');
  return '<div class="card" data-id="'+i.id+'"><div class="ph">'+ph+badges+'</div>'+
    '<div class="bd"><div class="nm">'+esc(i.name)+'</div>'+
    '<div class="subname">'+esc(i.cat)+(i.sub?' · '+esc(i.sub):'')+'</div>'+
    '<span class="tag" style="background:'+b.bg+';color:'+b.fg+'">'+esc(b.txt)+'</span></div></div>';
}
function kitCardHTML(k){
  const oc=outCount(k);
  const n=(k.itemIds||[]).length;
  const sub=oc>0?('Выдано: '+(activeLends(k).map(l=>l.note||'без комментария').join(', '))):(n?(placeName(k.placeId)||'Дома'):'пусто');
  return '<div class="card kitc" data-kit="'+k.id+'"><div class="ph"><span class="emoji">🧰</span>'+
    (n?'<span class="cnt">'+n+' ед.</span>':'')+(oc>0?'<span class="kitbadge">🔗</span>':'')+'</div>'+
    '<div class="bd"><div class="nm">'+esc(k.name)+'</div><div class="subname">'+esc(sub)+'</div></div></div>';
}
function renderContent(){
  let title='',list=null,showKits=false;
  if(search){title='Поиск «'+search+'»';list=matchedItems()}
  else{
    const sec=tree[cur.si]||{name:''};
    if(cur.ci===null){title=sec.name;list=matchedItems()}
    else{
      const cat=sec.children[cur.ci]||{name:''};
      if(cat.kit&&cur.ui===null){title=cat.name;showKits=true}
      else if(cur.ui===null){title=cat.name;list=matchedItems()}
      else{title=((cat.children||[])[cur.ui]||{}).name||'';list=matchedItems()}
    }
  }
  $('#curTitle').textContent=title;
  if(showKits){
    $('#curCnt').textContent=kits.length?kits.length+' компл.':'';
    $('#grid').innerHTML=kits.map(kitCardHTML).join('');
    $('#empty').style.display=kits.length?'none':'block';
    $('#empty').innerHTML='Комплектов пока нет.<br>Нажмите «Собрать комплект» внизу, чтобы собрать первый.';
  }else{
    const units=list.reduce((s,i)=>s+(+i.qty||1),0);
    $('#curCnt').textContent=list.length?(units+' ед. · '+pluralCards(list.length)):'';
    $('#grid').innerHTML=list.map(cardHTML).join('');
    $('#empty').style.display=list.length?'none':'block';
    $('#empty').innerHTML='Здесь пока пусто.<br>Нажмите «+», чтобы добавить первую единицу снаряжения.';
  }
}
function renderBanner(){
  const n=goneRows().reduce((s,r)=>s+r.qty,0);
  $('#givenBanner').classList.toggle('show',n>0&&!search);
  $('#goneCnt').textContent=n;
}
function goneRows(){
  const rows=[];
  for(const i of items){
    const al=activeLends(i);
    if(al.length){
      for(const l of al)rows.push({name:i.name,qty:Math.max(1,+l.qty||1),place:'Выдано',note:l.note||'',days:l.date?daysBetween(l.date):null,id:i.id,kit:false});
    }else{
      const p=placeById(i.placeId);
      if(p&&p.name.toLowerCase()!=='дома')rows.push({name:i.name,qty:i.qty||1,place:p.name,note:i.note||'',days:null,id:i.id,kit:false});
    }
  }
  for(const k of kits){
    for(const l of activeLends(k)){
      rows.push({name:k.name,qty:(k.itemIds||[]).length||1,place:'Выдано',note:l.note||'',days:l.date?daysBetween(l.date):null,id:k.id,kit:true});
    }
  }
  return rows;
}
function openGoneModal(){
  const rows=goneRows();
  $('#goneList').innerHTML=rows.map(r=>
    '<div class="ddi" data-gone="'+(r.kit?'k:':'i:')+r.id+'"><span>'+esc(r.name)+(r.qty>1?' ×'+r.qty:'')+'</span><span class="sub2">'+esc(r.place)+(r.note?' · '+esc(r.note):'')+(r.days!==null?' · '+r.days+' дн.':'')+'</span></div>'
  ).join('')||'<div style="padding:10px;color:var(--tx2)">Пусто</div>';
  openModal('mGone');
}
function render(){renderSide();renderContent();renderBanner()}
function applyViewMode(){
  const g=$('#grid');
  g.classList.toggle('grid',viewMode==='grid');
  g.classList.toggle('gridlist',viewMode==='list');
  g.classList.toggle('gridtable',viewMode==='table');
  document.querySelectorAll('#viewToggle .vt').forEach(b=>b.classList.toggle('on',b.dataset.v===viewMode));
}


function openModal(id){
  $('#'+id).classList.add('show');
  $('#'+id).style.zIndex=String(50+modalStack.length);
  document.body.style.overflow='hidden';
  modalStack.push(id);
  try{history.pushState({gm:id},'')}catch(e){}
}
function closeModal(id){
  $('#'+id).classList.remove('show');
  const i=modalStack.indexOf(id);
  if(i>=0)modalStack.splice(i,1);
  if(!document.querySelector('.modal.show'))document.body.style.overflow='';
}
window.addEventListener('popstate',()=>{
  const top=modalStack.filter(id=>{const m=document.getElementById(id);return m&&m.classList.contains('show')}).pop();
  if(top){closeModal(top);return}
  modalStack=[];
  document.body.style.overflow='';
  if(search||cur.ci!==null||cur.ui!==null){
    search='';cur={si:0,ci:null,ui:null};
    render();
  }
});

let modalStack=[];
function fillCatSelect(si,ci){
  let h='';
  tree.forEach((s,si2)=>{
    sortedCats(s.children||[]).forEach(({c,ci:ci2})=>{
      if(c.kit)return;
      h+='<option value="'+si2+'|'+ci2+'">'+esc((tree.length>1?s.name+' · ':'')+c.name)+'</option>';
    });
  });
  $('#fCat').innerHTML=h;
  if(si!=null&&ci!=null&&tree[si]&&tree[si].children[ci]&&!tree[si].children[ci].kit)$('#fCat').value=si+'|'+ci;
  fillSubSelect();
}
function fillSubSelect(){
  const v=$('#fCat').value.split('|').map(Number);
  const cat=tree[v[0]]&&tree[v[0]].children[v[1]];
  const subs=(cat&&cat.children)||[];
  $('#fSub').innerHTML=(!subs.length?'<option value="">нет подкатегорий</option>':'<option value="">— без подкатегории —</option>')+
    subs.map((u,ui)=>'<option value="'+ui+'">'+esc(u.name)+'</option>').join('');
}
function fillPlaceSelect(curId){
  const sel=$('#fPlace');
  const cur=placeById(curId);
  let opts=places.filter(p=>!p.locked);
  if(cur&&cur.locked&&!opts.some(p=>p.id===cur.id))opts=opts.concat([cur]);
  sel.innerHTML='<option value="pl_home">Дома</option>'+
    opts.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+(p.locked?' (служебное)':'')+'</option>').join('');
  if(curId&&opts.some(p=>p.id===curId))sel.value=curId;
}
function fillKitSelect(){
  $('#fKit').innerHTML='<option value="">— не в комплекте —</option>'+
    kits.map(k=>'<option value="'+esc(k.id)+'">'+esc(k.name)+'</option>').join('');
}
let fQty=1;
function setQty(n){fQty=Math.max(1,n);$('#fQty').textContent=fQty}
function openEdit(id,preset){
  editingId=id||null;
  const i=id?items.find(x=>x.id===id):null;
  editPhotos=i&&i.photos?i.photos.slice():[];
  $('#editTitle').textContent=i?'Редактировать':'Новая единица';
  let si=null,ci=null;
  if(i){
    si=tree.findIndex(t=>t.name===i.sec);
    if(si>=0)ci=tree[si].children.findIndex(c=>c.name===i.cat);
    if(ci<0)ci=null;
  }
  if(si===null||si<0){
    const p=preset&&preset.ci!=null?preset:null;
    fillCatSelect(p?p.si:cur.si,p?p.ci:cur.ci);
  }else fillCatSelect(si,ci);
  if(i&&i.sub&&si>=0&&ci!=null&&ci>=0){
    const c2=tree[si].children[ci];
    const ui2=(c2.children||[]).findIndex(u=>u.name===i.sub);
    $('#fSub').value=ui2>=0?String(ui2):'';
  }else if(!i&&preset&&preset.ui!=null)$('#fSub').value=String(preset.ui);
  else fillSubSelect();
  setQty(i?Math.max(1,i.qty||1):1);
  fillPlaceSelect(i?i.placeId:null);
  fillKitSelect();
  $('#fKit').value=i?(i.kitId||''):'';
  $('#fName').value=i?(i.name||''):'';
  $('#fNote').value=i?(i.note||''):'';
  renderPhotos();
  openModal('mEdit');
}
function renderPhotos(){
  const el=$('#fPhotos');
  el.innerHTML=editPhotos.map((p,ix)=>'<div><img class="pimg" src="'+p+'" alt=""><button class="pdel" data-ix="'+ix+'" type="button">×</button></div>').join('')+
    (editPhotos.length<4?'<button class="padd" id="btnShoot" type="button" title="Сделать фото">📷</button><button class="padd" id="btnGallery" type="button" title="Из галереи">🖼️</button>':'');
  const sh=$('#btnShoot'),gal=$('#btnGallery');
  if(sh)sh.onclick=()=>$('#fileCam').click();
  if(gal)gal.onclick=()=>$('#fileGal').click();
}
function loadToEditor(file){
  const rd=new FileReader();
  rd.onload=()=>openPhotoEditor(rd.result);
  rd.onerror=()=>{
    const msg=(rd.error&&rd.error.message)||'ошибка чтения файла';
    toast('Не удалось прочитать фото: '+msg);
    if(window.__pushGearErr)window.__pushGearErr('file','FileReader: '+msg);
  };
  try{rd.readAsDataURL(file)}
  catch(e){toast('Не удалось открыть фото: '+e.message);if(window.__pushGearErr)window.__pushGearErr('file',e.message)}
}
async function addPhotos(files){
  let started=false;
  for(const f of files){
    if(editPhotos.length>=4){toast('Максимум 4 фото');break}
    if(!f.type.startsWith('image/'))continue;
    if(!started){loadToEditor(f);started=true}
    else photoQueue.push(f);
  }
}
let photoQueue=[];
function processQueue(){
  if(photoQueue.length&&editPhotos.length<4)loadToEditor(photoQueue.shift());
  else photoQueue=[];
}
async function saveItem(){
  const name=$('#fName').value.trim();
  if(!name){toast('Введите название');return}
  const cv=$('#fCat').value.split('|').map(Number);
  const sec=tree[cv[0]]?tree[cv[0]].name:'';
  const cat=tree[cv[0]]&&tree[cv[0]].children[cv[1]]?tree[cv[0]].children[cv[1]].name:'';
  const uiv=$('#fSub').value;
  const sub=uiv!==''?((tree[cv[0]]&&tree[cv[0]].children[cv[1]]&&tree[cv[0]].children[cv[1]].children[+uiv]||{}).name||''):'';
  const old=editingId?(items.find(x=>x.id===editingId)||null):null;
  let pl=$('#fPlace').value||null;
  if(old&&old.placeId===GIVEN_ID&&pl===GIVEN_ID)pl=old.placeId;
  if(pl===GIVEN_ID&&!old)pl=null;
  const it=Object.assign({},old||{},{id:(old&&old.id)||uid(),name:name,sec:sec,cat:cat,sub:sub,
    qty:fQty,placeId:pl,kitId:$('#fKit').value||null,
    note:$('#fNote').value.trim(),photos:editPhotos,updated:Date.now()});
  if(old)delete it.status;
  if(!it.created){it.created=Date.now();addHist(it,'Создано')}
  if(old){
    if(old.name!==name)addHist(it,'Название: '+name);
    if(old.qty!==fQty)addHist(it,'Количество: '+fQty+' шт');
    if((old.placeId||'')!==(it.placeId||''))addHist(it,'Место: '+(placeName(it.placeId)||'не указано'));
    if((old.kitId||'')!==(it.kitId||''))addHist(it,it.kitId?('В комплекте «'+(kitById(it.kitId)||{name:''}).name+'»'):'Убрано из комплекта');
    if(old.cat!==cat||old.sub!==sub)addHist(it,'Перемещено: '+cat+(sub?' / '+sub:''));
  }
  let kitDirty=false;
  if(it.kitId){
    const k=kitById(it.kitId);
    if(k){
      if(!k.itemIds)k.itemIds=[];
      if(!k.itemIds.includes(it.id)){k.itemIds.push(it.id);kitDirty=true;addHist(it,'В комплекте «'+k.name+'»')}
      if(k.placeId){it.placeId=k.placeId;addHist(it,'Место: '+(placeName(k.placeId)||'')+' (с комплектом)')}
    }
  }
  if(old&&old.kitId&&old.kitId!==it.kitId){
    const ko=kitById(old.kitId);
    if(ko){ko.itemIds=(ko.itemIds||[]).filter(x=>x!==it.id);kitDirty=true;addHist(ko,'Убрано: '+name)}
  }
  try{await dbPut('items',it)}
  catch(e){
    console.error('save failed',e);
    let ok=false;
    try{
      for(let j=0;j<it.photos.length;j++){
        const sm=await shrinkDataURL(it.photos[j],512,0.55);
        if(sm&&sm.length<it.photos[j].length)it.photos[j]=sm;
      }
      await dbPut('items',it);ok=true;
    }catch(e2){}
    if(!ok){toast('Не удалось сохранить: не хватает места в хранилище. Сделайте экспорт (бэкап) и освободите память телефона.');return}
    if(kitDirty)await saveKits();
    closeModal('mEdit');
    await load();
    if(viewId===it.id)renderView(it.id);
    toast('Хранилище было на исходе — фото этой карточки сжато. Совет: сделайте экспорт (бэкап).');
    return;
  }
  if(kitDirty)await saveKits();
  closeModal('mEdit');
  await load();
  if(viewId===it.id)renderView(it.id);
  toast('Сохранено');
}
function shrinkDataURL(src,maxSide,quality){
  return new Promise(res=>{
    const img=new Image();
    img.onload=()=>{
      try{
        const k=Math.min(1,maxSide/Math.max(img.width,img.height));
        const c=document.createElement('canvas');
        c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
        c.getContext('2d').drawImage(img,0,0,c.width,c.height);
        res(c.toDataURL('image/jpeg',quality));
      }catch(e){res(null)}
    };
    img.onerror=()=>res(null);
    img.src=src;
  });
}

/* ---------- Редактор фото: поворот и кадрирование ---------- */
let pRot=0,pImg=null,pView=null,pCrop=null;
function openPhotoEditor(dataURL){
  const img=new Image();
  const go=()=>{
    pImg=img;pRot=0;
    openModal('mPhoto');
    setupPhotoView();
  };
  img.onload=()=>{if(img.decode)img.decode().then(go,go);else go()};
  img.onerror=()=>toast('Не удалось прочитать фото');
  img.src=dataURL;
}
function rotatedCanvas(){
  const r=pRot%4;
  const w=r%2?pImg.height:pImg.width;
  const h=r%2?pImg.width:pImg.height;
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  ctx.translate(w/2,h/2);ctx.rotate(r*Math.PI/2);
  ctx.drawImage(pImg,-pImg.width/2,-pImg.height/2);
  return c;
}
function setupPhotoView(){
  const c=rotatedCanvas();
  if(!c.width||!c.height){toast('Пустое фото — попробуйте ещё раз');return}
  const maxW=$('#cropwrap').clientWidth||600;
  const maxH=Math.round(window.innerHeight*0.52)||480;
  const k=Math.min(1,maxW/c.width,maxH/c.height);
  const cw=Math.max(1,Math.round(c.width*k)),ch=Math.max(1,Math.round(c.height*k));
  const vc=document.createElement('canvas');
  vc.width=cw;vc.height=ch;
  vc.getContext('2d').drawImage(c,0,0,cw,ch);
  pView=vc;
  const pc=$('#pcanvas');
  pc.width=cw;pc.height=ch;
  pc.getContext('2d').drawImage(vc,0,0);
  const m=Math.max(10,Math.round(Math.min(cw,ch)*0.08));
  pCrop={x:0,y:0,w:cw,h:ch};
  drawCrop();
}
function drawCrop(){
  const cv=$('#pcanvas'),cb=$('#cropbox');
  cb.style.left=(cv.offsetLeft+pCrop.x)+'px';
  cb.style.top=(cv.offsetTop+pCrop.y)+'px';
  cb.style.width=pCrop.w+'px';
  cb.style.height=pCrop.h+'px';
}
function resetCrop(){
  pRot=0;
  setupPhotoView();
  $('#cropwrap').classList.add('hint');
}
function hideHint(){$('#cropwrap').classList.remove('hint')}
function applyCrop(){
  try{
    const rc=rotatedCanvas();
    const k=rc.width/pView.width;
    const sx=Math.round(pCrop.x*k),sy=Math.round(pCrop.y*k);
    const sw=Math.max(1,Math.round(pCrop.w*k)),sh=Math.max(1,Math.round(pCrop.h*k));
    const out=document.createElement('canvas');
    out.width=sw;out.height=sh;
    const ctx=out.getContext('2d');
    ctx.translate(-sx,-sy);
    ctx.drawImage(rc,0,0);
    ctx.setTransform(1,0,0,1,0,0);
    let data=out;
    if(sw>1024||sh>1024){
      const kk=1024/Math.max(sw,sh);
      const w2=Math.round(sw*kk),h2=Math.round(sh*kk);
      const c2=document.createElement('canvas');
      c2.width=w2;c2.height=h2;
      c2.getContext('2d').drawImage(out,0,0,w2,h2);
      data=c2;
    }
    if(editPhotos.length<4){
      let url=data.toDataURL('image/jpeg',0.72);
      if(url.length>600000)url=data.toDataURL('image/jpeg',0.55);
      if(url.length>900000)url=data.toDataURL('image/jpeg',0.4);
      editPhotos.push(url);
    }
    renderPhotos();
    closeModal('mPhoto');
    processQueue();
    toast('Фото добавлено');
  }catch(e){
    toast('Не удалось обработать фото: '+e.message);
    if(window.__pushGearErr)window.__pushGearErr('crop',e.message);
  }
}
(function(){
  let drag=null;
  function pos(e){
    const r=$('#pcanvas').getBoundingClientRect();
    const t=e.touches?e.touches[0]:e;
    return{x:(t.clientX-r.left),y:(t.clientY-r.top)};
  }
  function start(e){
    hideHint();
    const r=$('#cropbox').getBoundingClientRect();
    const t=e.touches?e.touches[0]:e;
    const nearEdge=(t.clientX>r.right-26)||(t.clientY>r.bottom-26);
    drag={mode:(e.target.id==='croph'||nearEdge)?'size':'move',start:pos(e),orig:Object.assign({},pCrop)};
    e.preventDefault();
  }
  function move(e){
    if(!drag)return;
    const p=pos(e);
    const dx=p.x-drag.start.x,dy=p.y-drag.start.y;
    if(drag.mode==='move'){
      pCrop.x=Math.max(0,Math.min(pView.width-drag.orig.w,drag.orig.x+dx));
      pCrop.y=Math.max(0,Math.min(pView.height-drag.orig.h,drag.orig.y+dy));
    }else{
      pCrop.w=Math.max(40,Math.min(pView.width-pCrop.x,drag.orig.w+dx));
      pCrop.h=Math.max(40,Math.min(pView.height-pCrop.y,drag.orig.h+dy));
    }
    drawCrop();
    e.preventDefault();
  }
  function end(){drag=null}
  const cb=$('#cropbox');
  cb.addEventListener('mousedown',start);
  cb.addEventListener('touchstart',start,{passive:false});
  document.addEventListener('mousemove',move);
  document.addEventListener('touchmove',move,{passive:false});
  document.addEventListener('mouseup',end);
  document.addEventListener('touchend',end);
})();
$('#btnRotate').onclick=()=>{pRot=(pRot+1)%4;setupPhotoView();hideHint()};
$('#btnCropReset').onclick=resetCrop;
$('#btnCropApply').onclick=applyCrop;
$('#btnCropCancel').onclick=()=>{closeModal('mPhoto');processQueue()};
$('#fileCam').onchange=e=>{if(e.target.files[0])loadToEditor(e.target.files[0]);e.target.value=''};
$('#fileGal').onchange=e=>{addPhotos(Array.from(e.target.files||[]));e.target.value=''};
$('#fPhotos').addEventListener('click',e=>{const d=e.target.closest('.pdel');if(d){editPhotos.splice(+d.dataset.ix,1);renderPhotos()}});
$('#fCat').addEventListener('change',fillSubSelect);
$('#fQtyMinus').onclick=()=>setQty(fQty-1);
$('#fQtyPlus').onclick=()=>setQty(fQty+1);
$('#btnSave').onclick=saveItem;
$('#btnCancelEdit').onclick=()=>closeModal('mEdit');


/* ---------- Просмотр единицы ---------- */
function renderView(id){
  viewId=id;viewKitId=null;
  const i=items.find(x=>x.id===id);
  if(!i)return;
  const b=statusBadgeInfo(i);
  const photos=i.photos||[];
  if(vPhotoIx>=photos.length)vPhotoIx=0;
  const ph=photos.length?'<div class="bigph"><img id="bigimg" src="'+photos[vPhotoIx]+'">'+(photos.length>1?'<div class="dots">'+photos.map((_,n)=>'<i class="'+(n===vPhotoIx?'on':'')+'"></i>').join('')+'</div>':'')+'</div>'+
    (photos.length>1?'<div class="thumstrip">'+photos.map((p,n)=>'<div class="thumb'+(n===vPhotoIx?' on':'')+'" data-pix="'+n+'"><img src="'+p+'"></div>').join('')+'</div>':'')
    :'';
  const kit=kitById(i.kitId);
  const lends=activeLends(i);
  let h=ph+
    '<h2>'+esc(i.name)+(i.qty>1?' <span style="color:var(--tx2);font-size:14px">×'+i.qty+'</span>':'')+'</h2>'+
    '<div class="crumb">'+esc(i.sec)+' / '+esc(i.cat)+(i.sub?' / '+esc(i.sub):'')+'</div>'+
    '<span class="tag" style="background:'+b.bg+';color:'+b.fg+';font-size:12px">'+esc(b.txt)+'</span>'+
    '<div style="height:8px"></div>'+
    (i.qty>1?'<div class="vline"><span class="k">Количество</span><span class="v">'+i.qty+' шт'+(lends.reduce((s,l)=>s+(+l.qty||1),0)>0?' (на руках: '+lends.reduce((s,l)=>s+(+l.qty||1),0)+')':'')+'</span></div>':'')+
    (placeName(i.placeId)?'<div class="vline"><span class="k">Место</span><span class="v">'+esc(placeName(i.placeId))+'</span></div>':'')+
    (kit?'<div class="vline"><span class="k">В комплекте</span><span class="v kitlink" data-kitlink="'+kit.id+'" title="Открыть комплект">«'+esc(kit.name)+'» →</span></div>':'');
  lends.forEach(l=>{
    h+='<div class="vline"><span class="k">Выдано'+(l.qty>1?' ×'+l.qty:'')+'</span>'+
      '<span class="lendside"><span class="v">'+(l.date?fmtDate(l.date):'')+(l.note?' · '+esc(l.note):'')+'</span>'+
      '<button class="retbtn" data-lend="'+l.id+'">Вернуть</button></span></div>';
  });
  if(i.note)h+='<div class="vline"><span class="k">Комментарий</span><span class="v">'+esc(i.note)+'</span></div>';
  if(i.history&&i.history.length)h+=histBlock(i,'item');
  $('#viewBody').innerHTML=h;
  $('#viewBtns').innerHTML='<button class="btn" id="btnMoveFromView">Переместить</button>'+
    '<button class="btn" id="btnEditFromView">Редактировать</button>'+
    '<button class="btn danger" id="btnDelete">Удалить</button>';
}
let viewHistOpen=false,viewKitHistOpen=false;
function histBlock(x,ctx){
  const hs=(x.history||[]);
  if(!hs.length)return '';
  const open=(ctx==='kit')?viewKitHistOpen:viewHistOpen;
  const rows=open?hs.slice(0,50):hs.slice(0,2);
  let h='<div class="sec2">ИСТОРИЯ ('+hs.length+')</div><div class="hist">';
  rows.forEach(e=>{h+='<div class="hline"><span class="ts">'+fmtShort(e.ts)+'</span><span>'+esc(e.txt)+'</span></div>'});
  h+='</div>';
  h+='<button class="linkbtn" data-hist="'+ctx+'">'+(open?'Свернуть историю':'Показать всю историю ('+hs.length+')')+'</button>';
  return h;
}
function openView(id){vPhotoIx=0;viewHistOpen=false;renderView(id);openModal('mView')}
async function changePlaceTo(){
  const i=items.find(x=>x.id===viewId);
  if(!i)return;
  openMoveFor(i.id,false);
}
async function giveViaMove(x,isKit,note,count){
  if(isKit){
    const k=kitById(x.id);
    const lend={id:uid(),note:note,qty:1,date:today(),placeBefore:k.placeId||null};
    k.lends.push(lend);
    const prevPlace=k.placeId;
    k.placeId=GIVEN_ID;
    addHist(k,'Выдано целиком ('+fmtDate(lend.date)+')'+(note?' — '+note:''));
    for(const id of (k.itemIds||[])){
      const it=items.find(y=>y.id===id);
      if(it){
        it.lends.push({id:uid(),kitLendId:lend.id,note:note,qty:it.qty||1,date:today(),placeBefore:it.placeId||prevPlace||null});
        it.placeId=GIVEN_ID;
        addHist(it,'В составе комплекта «'+k.name+'» выдано'+(note?' — '+note:''));
        it.updated=Date.now();
        await dbPut('items',it);
      }
    }
    await saveKits();
  }else{
    x.lends.push({id:uid(),note:note,qty:count,date:today(),placeBefore:x.placeId});
    x.placeId=GIVEN_ID;
    addHist(x,'Выдано: '+count+' ('+fmtDate(today())+')'+(note?' — '+note:''));
    x.updated=Date.now();
    await dbPut('items',x);
  }
  await load();
  if($('#mView').classList.contains('show')){if(viewId)renderView(viewId);else if(viewKitId)renderKitView()}
  toast('Выдано'+(note?' — '+note:''));
}
async function applyPlaceMove(x,isKit,r){
  const nid=r.id;
  const nm=placeName(nid);
  if(isKit){
    const k=kitById(x.id);
    k.placeId=nid;
    addHist(k,'Место: '+(nm||'не указано'));
    for(const id of (k.itemIds||[])){
      const i=items.find(y=>y.id===id);
      if(i&&i.placeId!==nid){i.placeId=nid;addHist(i,'Место: '+(nm||'')+' (с комплектом)');i.updated=Date.now();await dbPut('items',i)}
    }
    await saveKits();
  }else{
    const i=x;
    const total=i.qty||1;
    let remain=Math.max(1,Math.min(r.count||total,total));
    const movedN=remain;
    for(const l of activeLends(i).slice()){
      if(remain<=0)break;
      const q=Math.max(1,+l.qty||1);
      if(q<=remain){l.returnedAt=today();remain-=q;addHist(i,'Вернулось (смена места)'+(l.note?' — '+l.note:''))}
      else{l.qty=q-remain;remain=0;addHist(i,'Часть вернулась при смене места: '+l.qty+' шт')}
    }
    i.placeId=nid;
    addHist(i,(movedN===total?'Место: ':'Перемещено '+movedN+' шт: ')+(nm||'не указано'));
    if(activeLends(i).length)i.placeId=GIVEN_ID;
    i.updated=Date.now();
    await dbPut('items',i);
  }
  await load();
  if($('#mView').classList.contains('show')){if(viewId)renderView(viewId);else if(viewKitId)renderKitView()}
  render();
  toast('Место: '+(nm||'не указано'));
}
function openMoveFor(id,isKit,presetCount){
  const x=isKit?kitById(id):items.find(y=>y.id===id);
  if(!x)return;
  movePickerModal(x,presetCount).then(async r=>{
    if(!r)return;
    if(r.give)await giveViaMove(x,isKit,r.note,r.count||1);
    else await applyPlaceMove(x,isKit,r);
  });
}
async function returnLend(itemId,lendId){
  const i=items.find(x=>x.id===itemId);
  if(!i)return;
  const l=i.lends.find(x=>x.id===lendId);
  if(!l)return;
  l.returnedAt=today();
  addHist(i,'Вернулось'+(l.note?' ('+l.note+')':''));
  if(!activeLends(i).length)i.placeId=l.placeBefore||null;
  i.updated=Date.now();
  await dbPut('items',i);
  closeModal('mView');
  await load();
  toast('Вернулось');
}
async function delItem(){
  const i=items.find(x=>x.id===viewId);
  if(!i)return;
  const raw=prompt('Удалить «'+i.name+'»? Куда делось (кому подарено, потеряно и т.п.):','');
  if(raw===null)return;
  const note=(raw||'').trim();
  glogPush(i.name,'Удалено'+(note?' — '+note:''));
  await dbDel('items',i.id);
  kits.forEach(k=>{k.itemIds=(k.itemIds||[]).filter(x=>x!==i.id)});
  await saveKits();
  closeModal('mView');
  await load();
  toast('Удалено');
}

/* ---------- Выдача (кнопка «Выдать») ---------- */
let giveTarget=null,giveIsKit=false,giveQtyN=1;
function availCount(){
  if(giveIsKit){const k=kitById(giveTarget);return outCount(k)>0?0:1}
  const i=items.find(x=>x.id===giveTarget);
  if(!i)return 0;
  return Math.max(0,i.qty-outCount(i));
}
function giveCandidates(){
  const q=$('#giveSearch').value.trim().toLowerCase();
  if(q){
    return{items:items.filter(i=>(i.name||'').toLowerCase().includes(q)).slice(0,8),
      kits:kits.filter(k=>(k.name||'').toLowerCase().includes(q)).slice(0,4)};
  }
  const cv=$('#gCat').value.split('|').map(Number);
  const sec=tree[cv[0]];
  if(!sec)return{items:[],kits:[]};
  const cat=(sec.children||[])[cv[1]];
  if(!cat)return{items:[],kits:[]};
  let list;
  if($('#gSub').value===''){
    list=items.filter(i=>i.sec===sec.name&&i.cat===cat.name);
  }else{
    const sub=(cat.children||[])[+$('#gSub').value];
    list=items.filter(i=>i.sec===sec.name&&i.cat===cat.name&&i.sub===(sub?sub.name:''));
  }
  return{items:list,kits:kits.slice()};
}
function renderGiveList(){
  const cands=giveCandidates();
  let h='';
  cands.items.forEach(i=>{
    const av=i.qty-outCount(i);
    h+='<div class="ddi" data-it="'+i.id+'"><span>'+esc(i.name)+'</span><span class="sub2">'+esc(i.cat)+(i.sub?' · '+esc(i.sub):'')+' · доступно '+av+'/'+i.qty+'</span></div>';
  });
  if(cands.kits.length){
    h+='<div style="padding:6px 12px;font-size:11px;color:var(--tx2);letter-spacing:.5px">КОМПЛЕКТЫ</div>';
    cands.kits.forEach(k=>{
      const av=outCount(k)>0?0:1;
      h+='<div class="ddi" data-kit="'+k.id+'"><span>🎒 '+esc(k.name)+'</span><span class="sub2">'+(av?'комплект целиком':'на руках')+'</span></div>';
    });
  }
  $('#gList').innerHTML=h||'<div style="padding:10px 12px;color:var(--tx2);font-size:12.5px">Ничего не найдено в этой категории</div>';
}
function selectGiveTarget(id,isKit){
  giveTarget=id;giveIsKit=!!isKit;
  giveQtyN=1;
  const it=isKit?kitById(id):items.find(x=>x.id===id);
  const name=it?it.name:'';
  $('#giveSearch').value=name;
  $('#giveDD').style.display='none';
  if(!isKit&&it){
    const si=tree.findIndex(s=>s.name===it.sec);
    if(si>=0){
      const ci=tree[si].children.findIndex(c=>c.name===it.cat);
      if(ci>=0){
        $('#gCat').value=si+'|'+ci;
        const subs=tree[si].children[ci].children||[];
        $('#gSub').innerHTML=(subs.length?'<option value="">— все —</option>':'<option value="">нет подкатегорий</option>')+subs.map((u,ui)=>'<option value="'+ui+'">'+esc(u.name)+'</option>').join('');
        const ui=subs.findIndex(u=>u.name===it.sub);
        $('#gSub').value=(it.sub&&ui>=0)?String(ui):'';
        renderGiveList();
      }
    }
  }
  renderGivePanel();
  document.querySelectorAll('#gList .ddi').forEach(d=>d.classList.toggle('sel',(d.dataset.it===id)||(d.dataset.kit===id)));
}
function renderGivePanel(){
  if(!giveTarget){$('#givePanel').style.display='none';return}
  $('#givePanel').style.display='block';
  const av=availCount();
  $('#giveAvail').textContent=giveIsKit?'комплект целиком':'доступно: '+av;
  giveQtyN=Math.min(Math.max(1,giveQtyN),Math.max(1,av||1));
  const ctl=$('#giveQty');
  ctl.textContent=giveQtyN;
  if(av<=0)ctl.style.color='var(--tx2)';else ctl.style.color='';
}


/* ---------- Комплекты ---------- */
function openKitView(id){
  viewKitId=id;viewId=null;
  const k=kitById(id);
  if(!k)return;
  renderKitView();
  openModal('mView');
}
function renderKitView(){
  const k=kitById(viewKitId);
  if(!k)return;
  const oc=outCount(k);
  const kcat=tree.map(s=>(s.children||[]).find(c=>c.kit)).filter(Boolean)[0];
  let h='<input id="kitName" value="'+esc(k.name)+'" autocomplete="off" style="margin:2px 0 4px">'+
    '<div class="crumb">'+(kcat?esc((tree.find(s=>(s.children||[]).includes(kcat))||{}).name||'')+' / ':'')+esc(kcat?kcat.name:'Комплекты')+'</div>'+
    (oc>0?'<span class="tag" style="background:'+PLACE_COLORS.red.bg+';color:'+PLACE_COLORS.red.fg+';font-size:12px">выдано: '+esc(activeLends(k).map(l=>l.note||'без комментария').join(', '))+'</span>':'')+
    '<div style="height:6px"></div>'+
    '<button class="addline" id="btnKitAddItem2" style="width:100%;text-align:left;border:1px dashed var(--kitc);border-radius:10px">＋ Добавить единицу</button>'+
    '<div class="vline" style="margin-top:8px"><span class="k">Место хранения</span>'+
      '<span class="lendside"><span class="v">'+esc(placeName(k.placeId)||'Дома')+'</span><button class="retbtn" id="btnKitMove">Переместить</button></span></div>';
  const ids=(k.itemIds||[]);
  if(ids.length){
    h+='<div class="sec2">СОСТАВ ('+ids.length+')</div><div class="kittiles">';
    ids.forEach(id2=>{
      const i=items.find(x=>x.id===id2);
      if(!i)return;
      const img=(i.photos&&i.photos[0])?'<img src="'+i.photos[0]+'">':'<span>'+emojiFor(i)+'</span>';
      h+='<div class="kittile"><span class="ktimg">'+img+'</span><span class="ktnm">'+esc(i.name)+'</span><button class="mini ktunlink" data-unkit="'+id2+'" title="Убрать">✕</button></div>';
    });
    h+='</div>';
  }else h+='<div class="sec2">СОСТАВ</div><div style="color:var(--tx2);font-size:13px;padding:2px 0 6px">Пока пусто — нажмите «＋ Добавить единицу» выше</div>';
  activeLends(k).forEach(l=>{
    h+='<div class="vline"><span class="k">Выдано целиком</span>'+
      '<span class="lendside"><span class="v">'+(l.date?fmtDate(l.date):'')+(l.note?' · '+esc(l.note):'')+'</span>'+
      '<button class="retbtn" data-kitlend="'+l.id+'">Вернуть</button></span></div>';
  });
  if(k.history&&k.history.length)h+=histBlock(k,'kit');
  $('#viewBody').innerHTML=h;
  $('#viewBtns').innerHTML='<button class="btn" id="btnKitGive">Переместить</button>'+
    '<button class="btn danger" id="btnKitDelete">Удалить комплект</button>';
  $('#btnKitMove').onclick=()=>openMoveFor(viewKitId,true);
  $('#btnKitAddItem2').onclick=()=>openPickItem();
  $('#kitName').addEventListener('change',async()=>{
    const n=$('#kitName').value.trim();
    if(!n||n===k.name)return;
    addHist(k,'Переименован: '+n);
    k.name=n;
    await saveKits();
    render();
    toast('Сохранено');
  });
}
async function kitDelete(){
  const k=kitById(viewKitId);
  if(!k)return;
  if(!confirm('Удалить комплект «'+k.name+'»? Сами единицы снаряжения останутся.'))return;
  for(const id of (k.itemIds||[])){
    const i=items.find(x=>x.id===id);
    if(i){i.kitId=null;addHist(i,'Убрано из комплекта «'+k.name+'»');await dbPut('items',i)}
  }
  kits=kits.filter(x=>x.id!==k.id);
  await saveKits();
  closeModal('mView');
  await load();
}
async function kitRemoveItem(id){
  const k=kitById(viewKitId);
  const i=items.find(x=>x.id===id);
  if(!k||!i)return;
  const ix=k.itemIds.indexOf(id);
  if(ix>=0)k.itemIds.splice(ix,1);
  if(!countInKit(k,id))i.kitId=null;
  addHist(i,'Убрано из комплекта «'+k.name+'»');
  addHist(k,'Убрано: '+i.name);
  await dbPut('items',i);
  await saveKits();
  renderKitView();
  await load();
  if($('#mView').classList.contains('show'))renderKitView();
  toast('Убрано из комплекта');
}
async function kitGiveFromView(){
  openMoveFor(viewKitId,true);
}
function openPickItem(){
  const k=kitById(viewKitId);
  if(!k)return;
  renderPickList(k,'');
  openModal('mPickItem');
}
function countInKit(k,id){return (k.itemIds||[]).filter(x=>x===id).length}
function renderPickList(k,q){
  const free=items.filter(i=>{
    if(i.kitId&&i.kitId!==k.id)return false;
    const av=(i.qty||1)-outCount(i)-countInKit(k,i.id);
    return av>0&&(!q||(i.name||'').toLowerCase().includes(q));
  });
  $('#pickList').innerHTML=free.slice(0,30).map(i=>{
    const av=(i.qty||1)-outCount(i)-countInKit(k,i.id);
    return '<div class="ddi" data-pick="'+i.id+'"><span>'+esc(i.name)+'</span><span class="sub2">'+esc(i.cat)+(i.sub?' · '+esc(i.sub):'')+' · доступно '+av+'/'+(i.qty||1)+'</span></div>';
  }).join('')||'<div style="padding:10px 12px;color:var(--tx2);font-size:12.5px">Нет подходящих единиц</div>';
}
let pickQtyCtx=null,pqN=1;
function openPickQty(k,id){
  const i=items.find(x=>x.id===id);
  if(!i)return;
  const max=(i.qty||1)-outCount(i)-countInKit(k,id);
  if(max<1)return;
  pickQtyCtx={k:k,id:id,max:max};
  pqN=1;
  $('#pqName').textContent=i.name;
  $('#pqN').textContent='1';
  $('#pqAvail').textContent='Доступно: '+max+' из '+(i.qty||1);
  openModal('mPickQty');
}
async function pickAddN(k,id,n){
  const i=items.find(x=>x.id===id);
  if(!i)return;
  n=Math.max(1,n|0);
  const max=(i.qty||1)-outCount(i)-countInKit(k,id);
  n=Math.min(n,max);
  if(n<1)return;
  for(let j=0;j<n;j++)k.itemIds.push(id);
  i.kitId=k.id;
  if(k.placeId){i.placeId=k.placeId;addHist(i,'Место: '+(placeName(k.placeId)||'')+' (с комплектом)')}
  addHist(i,'В комплекте «'+k.name+'»'+(n>1?' ×'+n:''));
  addHist(k,'Добавлено: '+i.name+(n>1?' ×'+n:''));
  await dbPut('items',i);
  await saveKits();
  $('#pickSearch').value='';
  renderPickList(k,'');
  await load();
  if($('#mView').classList.contains('show')&&viewKitId)renderKitView();
  toast(n>1?('Добавлено: '+n+' шт.'):'Добавлено в комплект');
}
function pickAdd(k,id){return pickAddN(k,id,1)}
async function saveKitNew(){
  const n=(prompt('Название комплекта:')||'').trim();
  if(!n)return;
  const k={id:uid(),name:n,placeId:'pl_home',itemIds:[],lends:[],history:[{ts:Date.now(),txt:'Создано'}]};
  kits.push(k);
  await saveKits();
  await load();
  openKitView(k.id);
}


/* ---------- Настройки ---------- */
function openSettings(){renderSettings();openModal('mSettings')}
function renderSettings(){renderPlaceList();renderKitList();renderCatTree();renderStorageRow()}
let settingsFold=new Set();
function renderStorageRow(){
  const el=document.getElementById('storageRow');
  if(!el)return;
  if(!navigator.storage||!navigator.storage.estimate){el.textContent='Хранилище: информация недоступна';return}
  navigator.storage.estimate().then(q=>{
    const used=q.usage?q.usage/1048576:0;
    const tot=q.quota?q.quota/1048576:0;
    let txt='Хранилище занято: '+used.toFixed(1)+' МБ'+(tot?' из '+Math.round(tot)+' МБ':'');
    if(tot&&used/tot>0.85)txt+=' — места мало, сделайте экспорт (бэкап)';
    el.textContent=txt;
  }).catch(()=>{el.textContent='Хранилище: информация недоступна'});
}
function openGLog(){
  $('#glogList').innerHTML=glog.slice(0,200).map(e=>{
    const it=e.name?items.find(x=>(x.name||'')===e.name):null;
    return '<div class="ddi"'+(it?' data-gi="'+it.id+'"':'')+'><span class="ts" style="white-space:nowrap">'+fmtShort(e.ts)+'</span><span>'+esc(e.name?e.name+' — ':'')+esc(e.txt)+'</span></div>';
  }).join('')||'<div style="padding:10px;color:var(--tx2)">Пока пусто</div>';
  openModal('mGLog');
}
function renderPlaceList(){
  $('#placeList').innerHTML=sortedPlaces().map(p=>{
    const c=PLACE_COLORS[p.color]||PLACE_COLORS.green;
    const locked=p.locked?'<span class="sub2" style="color:var(--tx2);font-size:11px">служебное</span>':
      '<button class="mini" data-pid="'+p.id+'" data-act="edit">✎</button><button class="mini" data-pid="'+p.id+'" data-act="del">✕</button>';
    return '<div class="rowi"><span class="dot" style="background:'+c.fg+'"></span><span class="grow">'+esc(p.name)+'</span>'+locked+'</div>';
  }).join('')||'<div class="rowi" style="color:var(--tx2)">Мест пока нет</div>';
}
function renderKitList(){
  $('#kitList').innerHTML=kits.map(k=>'<div class="rowi"><span class="dot" style="background:var(--kitc)"></span><span class="grow kitrow">'+esc(k.name)+'</span>'+
    '<button class="mini" data-kk="'+k.id+'" data-act="edit">✎</button><button class="mini" data-kk="'+k.id+'" data-act="del">✕</button></div>').join('')||
    '<div class="rowi" style="color:var(--tx2)">Комплектов нет — создаются кнопкой «Собрать комплект» внизу</div>';
}
function renderCatTree(){
  let h='';
  tree.forEach((s,si)=>{
    h+='<div class="rowi"><span class="grow" style="font-weight:700">'+esc(s.name)+'</span>'+
      '<button class="mini" data-t="s:'+si+'" data-act="addcat" title="Добавить категорию в этот раздел">＋</button>'+
      '<button class="mini" data-t="s:'+si+'" data-act="edit">✎</button>'+
      (tree.length>1?'<button class="mini" data-t="s:'+si+'" data-act="del">✕</button>':'')+'</div>';
    sortedCats(s.children||[]).forEach(({c,ci})=>{
      const key=si+':'+ci;
      const folded=settingsFold.has(key);
      const subs=(c.children||[]);
      const cls=c.kit?'kitrow l1':'l1';
      const arr=subs.length?'<span style="color:var(--tx2);font-size:10px;flex:0 0 auto">'+(folded?'▸':'▾')+'</span>':'';
      const cnt=subs.length?' <span style="color:var(--tx2);font-size:11px">('+subs.length+')</span>':'';
      h+='<div class="rowi"><span class="grow '+cls+'"'+(subs.length?' data-fold="'+key+'"':'')+'>'+esc(c.name)+cnt+'</span>'+arr+
        '<button class="mini" data-t="c:'+si+':'+ci+'" data-act="addsub">＋</button>'+
        '<button class="mini" data-t="c:'+si+':'+ci+'" data-act="edit">✎</button>'+
        '<button class="mini" data-t="c:'+si+':'+ci+'" data-act="del">✕</button></div>';
      if(!folded)(c.children||[]).forEach((u,ui)=>{
        h+='<div class="rowi"><span class="grow l2">'+esc(u.name)+'</span>'+
          '<button class="mini" data-t="u:'+si+':'+ci+':'+ui+'" data-act="edit">✎</button>'+
          '<button class="mini" data-t="u:'+si+':'+ci+':'+ui+'" data-act="del">✕</button></div>';
      });
    });
  });
  $('#catTree').innerHTML=h;
}
async function renameNode(node,kind,si,ci,ui){
  const n=(prompt('Новое название:',node.name)||'').trim();
  if(!n||n===node.name)return;
  const old=node.name;
  node.name=n;
  for(const i of items){
    let ch=false;
    if(kind==='s'&&i.sec===old){i.sec=n;ch=true}
    if(kind==='c'&&i.sec===tree[si].name&&i.cat===old){i.cat=n;ch=true}
    if(kind==='u'&&i.sec===tree[si].name&&i.cat===tree[si].children[ci].name&&i.sub===old){i.sub=n;ch=true}
    if(ch){i.updated=Date.now();await dbPut('items',i)}
  }
  await saveTree();
  renderSettings();render();
}
async function deleteNode(kind,si,ci,ui){
  if(kind==='s'){
    if(tree.length<=1){toast('Раздел нельзя удалить, пока он единственный');return}
    if(!confirm('Удалить раздел «'+tree[si].name+'»? Его категории будут перенесены в раздел «'+tree[0].name+'», вещи сохранятся.'))return;
    for(const i of items){if(i.sec===tree[si].name){i.sec=tree[0].name;i.updated=Date.now();await dbPut('items',i)}}
    tree.splice(si,1);
    await saveTree();
    openCats.clear();
    if(cur.si>=tree.length)cur={si:0,ci:null,ui:null};
    renderSettings();render();
    toast('Раздел удалён');
    return;
  }
  const fallbackName='Прочее';
  if(kind==='c'){
    const cat=tree[si].children[ci];
    if(!confirm('Удалить категорию «'+cat.name+'» вместе с подкатегориями? Вещи перейдут в «'+fallbackName+'».'))return;
    for(const i of items){if(i.sec===tree[si].name&&i.cat===cat.name){i.cat=fallbackName;i.sub='';i.updated=Date.now();await dbPut('items',i)}}
    tree[si].children.splice(ci,1);
  }
  if(kind==='u'){
    const cat=tree[si].children[ci];
    const u=cat.children[ui];
    if(!confirm('Удалить подкатегорию «'+u.name+'»? Вещи перейдут в «'+fallbackName+'».'))return;
    for(const i of items){if(i.sec===tree[si].name&&i.cat===cat.name&&i.sub===u.name){i.sub='';i.updated=Date.now();await dbPut('items',i)}}
    cat.children.splice(ui,1);
  }
  await saveTree();
  if(cur.si>=tree.length)cur={si:0,ci:null,ui:null};
  openCats.delete(ci);
  renderSettings();render();
}
async function addSub(si,ci){
  const n=(prompt('Название подкатегории:')||'').trim();
  if(!n)return;
  const cat=tree[si].children[ci];
  if(!cat.children)cat.children=[];
  cat.children.push({name:n});
  await saveTree();
  renderSettings();render();
  toast('Добавлено');
}
async function addCat(){
  const si=cur.si;
  const n=(prompt('Название категории в разделе «'+tree[si].name+'»:')||'').trim();
  if(!n)return;
  tree[si].children.push({name:n});
  await saveTree();
  renderSettings();render();
  toast('Добавлено');
}
async function addCatTo(si){
  const n=(prompt('Название категории в разделе «'+tree[si].name+'»:')||'').trim();
  if(!n)return;
  tree[si].children.push({name:n,children:[]});
  await saveTree();
  renderSettings();render();
  toast('Добавлено');
}
async function addSec(){
  const n=(prompt('Название раздела:')||'').trim();
  if(!n)return;
  tree.push({name:n,children:[]});
  await saveTree();
  renderSettings();render();
  toast('Добавлено');
}
async function createPlace(nameOrNull){
  let n=nameOrNull;
  if(!n)n=(prompt('Название места (шкаф, полка, дача…):')||'').trim();
  if(!n)return null;
  const ex=places.find(p=>p.name.toLowerCase()===n.toLowerCase());
  if(ex){toast('Такое место уже есть');return ex}
  const p={id:uid(),name:n,color:nextFreeColor()};
  places.push(p);
  await savePlaces();
  renderSettings();
  toast('Место добавлено');
  return p;
}
async function renamePlace(pid){
  const p=placeById(pid);
  if(!p||p.locked)return;
  const n=(prompt('Новое название места:',p.name)||'').trim();
  if(!n)return;
  p.name=n;
  await savePlaces();
  renderSettings();render();
}
async function delPlace(pid){
  const p=placeById(pid);
  if(!p)return;
  if(p.locked){toast('Это служебное место — его удалять нельзя');return}
  const home=placeById('pl_home')||places.find(x=>!x.locked&&x.id!==p.id);
  const homeName=(home&&home.id!==p.id)?home.name:'Дома';
  const unitRows=items.filter(i=>i.placeId===p.id);
  const units=unitRows.reduce((s,i)=>s+(i.qty||1),0);
  const kitsN=kits.filter(k=>k.placeId===p.id).length;
  let msg;
  if(units||kitsN){
    msg='В месте «'+p.name+'» находятся '+units+' ед. ('+unitRows.length+' карточек)'+(kitsN?' и комплектов: '+kitsN:'')+'\n\nТочно удалить место? Всё перейдёт в «'+homeName+'».';
  }else{
    msg='В этом месте пусто.\n\nУдалить «'+p.name+'»?';
  }
  if(!confirm(msg))return;
  const hid=(home&&home.id!==p.id)?home.id:null;
  places=places.filter(x=>x.id!==p.id);
  for(const i of unitRows){i.placeId=hid;await dbPut('items',i)}
  kits.forEach(k=>{if(k.placeId===p.id)k.placeId=hid});
  await savePlaces();await saveKits();
  renderSettings();render();
  toast(units||kitsN?('Место удалено — '+units+' ед. переехали в «'+homeName+'»'):'Место удалено');
}
async function renderDiag(){
  let s='';
  try{
    s+='Версия: '+APP_VER+'\n';
    if(navigator.storage&&navigator.storage.estimate){
      const q=await navigator.storage.estimate();
      s+='Хранилище занято: '+((q.usage||0)/1048576).toFixed(2)+' МБ из '+((q.quota||0)/1048576).toFixed(0)+' МБ\n';
    }else s+='navigator.storage: недоступен\n';
  }catch(e){s+='Ошибка опроса хранилища: '+e.message+'\n'}
  let photoN=0,bytes=0;
  items.forEach(i=>{(i.photos||[]).forEach(p=>{photoN++;bytes+=(p||'').length})});
  let ku=0;kits.forEach(k=>{ku+=(k.itemIds||[]).length});
  s+='Карточек: '+items.length+', фото: '+photoN+' (вес: '+(bytes/1048576).toFixed(2)+' МБ)\n';
  s+='Комплектов: '+kits.length+', единиц в составе: '+ku+'\n';
  s+='Мест: '+places.length+' (служебных: '+places.filter(p=>p.locked).length+')\n';
  s+='Разделов: '+tree.length+'\n';
  try{
    const errs=JSON.parse(localStorage.getItem('gearErrLog')||'[]');
    if(errs.length){
      s+='\nПоследние ошибки:\n';
      errs.forEach(e=>{s+='['+new Date(e.t).toLocaleString('ru-RU')+'] '+e.k+': '+e.m+'\n'});
    }else s+='\nЗаписанных ошибок нет\n';
  }catch(e){s+='\nЖурнал ошибок не читается\n'}
  const el=$('#diagText');if(el)el.textContent=s;
}
/* ---------- Окно «Переместить»: места или выдача с комментарием ---------- */
let plResolve=null,plCtx={},plCountN=1;
function movePickerModal(x,presetCount){
  return new Promise(res=>{
    plResolve=res;
    plCtx={x:x};
    const total=x.qty||1;
    const out=outCount(x);
    if(total>1){
      plCountN=Math.max(1,Math.min(total,presetCount||(out>0?out:total)));
      $('#plCnt').textContent=plCountN;
      $('#plCountRow').style.display='block';
    }else{
      plCountN=1;
      $('#plCountRow').style.display='none';
    }
    const list=sortedPlaces().filter(p=>!p.locked);
    let h=list.map(p=>'<div class="ddi" data-mid="'+esc(p.id)+'"><span><span class="dot" style="background:'+(PLACE_COLORS[p.color]||PLACE_COLORS.gray).fg+';display:inline-block;margin-right:8px;vertical-align:middle"></span>'+esc(p.name)+'</span></div>').join('');
    h+='<div class="ddi" data-mid="__new"><span style="color:var(--acc)">＋ Создать место…</span></div>';
    h+='<div class="ddi" data-mid="__give"><span style="color:var(--acc)">↗ Выдать…</span></div>';
    $('#moveList').innerHTML=h;
    $('#moveNoteRow').style.display='none';
    $('#moveNote').value='';
    $('#plTitle').textContent='Переместить';
    openModal('mPlace');
  });
}
function finishMove(r){
  if(plResolve){plResolve(r);plResolve=null}
  closeModal('mPlace');
}
async function renameKit(id){
  const k=kitById(id);
  const n=(prompt('Новое название комплекта:',k.name)||'').trim();
  if(!n)return;
  addHist(k,'Переименован: '+n);
  k.name=n;
  await saveKits();
  renderSettings();
}
async function delKit(id){
  const k=kitById(id);
  if(!confirm('Удалить комплект «'+k.name+'»? Единицы снаряжения останутся.'))return;
  for(const iid of (k.itemIds||[])){
    const i=items.find(x=>x.id===iid);
    if(i){i.kitId=null;await dbPut('items',i)}
  }
  kits=kits.filter(x=>x.id!==id);
  await saveKits();
  renderSettings();render();
}

/* ---------- События модалки перемещения ---------- */
$('#moveList').addEventListener('click',async e=>{
  const d=e.target.closest('.ddi');
  if(!d)return;
  const mid=d.dataset.mid;
  if(mid==='__new'){
    const p=await createPlace(null);
    if(p)finishMove({id:p.id,count:$('#plCountRow').style.display!=='none'?plCountN:1});
    return;
  }
  if(mid==='__give'){
    $('#moveNoteRow').style.display='block';
    $('#moveNote').focus();
    return;
  }
  const p=placeById(mid);
  if(p)finishMove({id:p.id,count:$('#plCountRow').style.display!=='none'?plCountN:1});
});
$('#btnMoveGive').onclick=()=>{
  const note=$('#moveNote').value.trim();
  if(!note){toast('Заполните комментарий (кому выдаёте)');$('#moveNote').focus();return}
  finishMove({give:true,note:note,count:$('#plCountRow').style.display!=='none'?plCountN:1});
};
$('#btnPlCancel').onclick=()=>{if(plResolve){plResolve(null);plResolve=null}closeModal('mPlace')};
$('#plCntMinus').onclick=()=>{plCountN=Math.max(1,plCountN-1);$('#plCnt').textContent=plCountN};
$('#plCntPlus').onclick=()=>{const t=(plCtx.x&&plCtx.x.qty||1);plCountN=Math.min(t,plCountN+1);$('#plCnt').textContent=plCountN};

/* ---------- Экспорт и импорт ---------- */
function exportData(){
  const blob=new Blob([JSON.stringify({app:'gear-tracker',v:4,items:items,tree:tree,places:places,kits:kits,view:viewMode},null,1)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='snaryaga-backup-'+today()+'.json';
  a.click();
}
async function importData(file){
  try{
    const data=JSON.parse(await file.text());
    if(!data||!Array.isArray(data.items))throw new Error('bad');
    const map=new Map(items.map(i=>[i.id,i]));
    for(const it of data.items){
      if(!it||!it.id)continue;
      if(!it.qty||it.qty<1)it.qty=1;
      if(it.lends===undefined)it.lends=[];
      if(it.history===undefined)it.history=[];
      if(it.kitId===undefined)it.kitId=null;
      if(it.placeId===undefined){
        const pl=places.find(p=>p.name.toLowerCase()===String(it.status||'').toLowerCase());
        it.placeId=pl?pl.id:null;
      }
      if(it.status==='Отсутствует'&&it.holder&&!it.lends.length){
        it.lends=[{id:uid(),who:it.holder,note:it.holder,qty:it.qty,date:it.givenDate||''}];
        it.placeId=GIVEN_ID;
      }
      delete it.status;delete it.holder;delete it.givenDate;delete it.returnDate;
      it.updated=Date.now();
      if(!it.photos)it.photos=[];
      map.set(it.id,it);
    }
    items=Array.from(map.values());
    if(Array.isArray(data.tree)&&data.tree.length){
      tree=data.tree;
      if(!tree.some(s=>(s.children||[]).some(c=>c.kit)))tree[0].children.push({name:'Комплект',kit:true});
    }
    if(Array.isArray(data.places)){
      places=data.places;
      ensurePlace('Дома','green',false,'pl_home');ensurePlace('В Рапиде','orange',false,'pl_rapide');ensurePlace('Выдано','red',true,GIVEN_ID);
      places.forEach(p=>{if(!p.color)p.color=nextFreeColor()});
    }
    kits=Array.isArray(data.kits)?data.kits:[];
    for(const k of kits){
      if(!k.lends)k.lends=[];
      if(!k.history)k.history=[];
      if(!k.placeId)k.placeId='pl_home';
    }
    await saveTree();await savePlaces();await saveKits();
    await Promise.all(items.map(i=>dbPut('items',i)));
    await load();
    glogPush('','Импортирован бэкап: '+data.items.length+' вещей');
    toast('Импортировано: '+data.items.length);
  }catch(e){toast('Не удалось прочитать файл')}
}


/* ---------- События ---------- */
$('#sideList').addEventListener('click',e=>{
  const sub=e.target.closest('.sub');
  if(sub){
    cur={si:cur.si,ci:+sub.dataset.ci,ui:+sub.dataset.ui};
    search='';$('#searchBox').value='';
    closeSide();
    try{history.pushState({gcat:1},'')}catch(err){}
    render();return;
  }
  const cat=e.target.closest('.cat');
  if(cat){
    const ci=+cat.dataset.ci;
    const c=(tree[cur.si].children||[])[ci];
    if(c&&c.children&&c.children.length){
      if(openCats.has(ci))openCats.delete(ci);else openCats.add(ci);
      cur={si:cur.si,ci:ci,ui:null};
      render();return;
    }
    if(c){
      cur={si:cur.si,ci:ci,ui:null};
      search='';$('#searchBox').value='';
      closeSide();
      try{history.pushState({gcat:1},'')}catch(err){}
      render();
    }
  }
});
$('#btnMenu').onclick=()=>{
  const s=$('#side');
  const willOpen=!s.classList.contains('open');
  s.classList.toggle('open',willOpen);
  $('#overlay').classList.toggle('show',willOpen);
};
$('#overlay').onclick=closeSide;
function closeSide(){$('#side').classList.remove('open');$('#overlay').classList.remove('show')}
$('#btnSearch').onclick=()=>{const b=$('#searchBox');const show=b.style.display==='none';b.style.display=show?'block':'none';if(show)b.focus()};
$('#searchBox').oninput=e=>{search=e.target.value.trim().toLowerCase();render()};
$('#btnSettings').onclick=openSettings;
$('#btnCloseSettings').onclick=()=>closeModal('mSettings');
let foldedAll=false;
function toggleFoldAll(){
  foldedAll=!foldedAll;
  [$('#placeList'),$('#kitList'),$('#catTree')].forEach(s=>{s.style.display=foldedAll?'none':''});
  $('#btnFoldSettings').textContent=foldedAll?'Показать':'Свернуть';
  $('#btnFoldCats').textContent=foldedAll?'развернуть':'свернуть';
}
$('#btnFoldSettings').onclick=toggleFoldAll;
$('#btnFoldCats').onclick=toggleFoldAll;
$('#viewToggle').addEventListener('click',async e=>{
  const b=e.target.closest('.vt');
  if(!b)return;
  viewMode=b.dataset.v;
  applyViewMode();renderContent();
  await saveView();
});
$('#btnAddCat').onclick=addCat;
$('#btnAddSec').onclick=addSec;
$('#btnAddPlace').onclick=async()=>{
  const p=await createPlace(null);
  if(p){
    fillPlaceSelect(p.id);
    $('#fPlace').value=p.id;
  }
};
$('#btnAddPlace2').onclick=()=>createPlace(null);
$('#placeList').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.act==='edit')renamePlace(b.dataset.pid);
  if(b.dataset.act==='del')delPlace(b.dataset.pid);
});
$('#kitList').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.act==='edit')renameKit(b.dataset.kk);
  if(b.dataset.act==='del')delKit(b.dataset.kk);
});
$('#catTree').addEventListener('click',e=>{
  const fold=e.target.closest('[data-fold]');
  if(fold){const k=fold.dataset.fold;if(settingsFold.has(k))settingsFold.delete(k);else settingsFold.add(k);renderCatTree();return}
  const b=e.target.closest('button');if(!b)return;
  const p=b.dataset.t.split(':');const act=b.dataset.act;
  if(p[0]==='s'){
    if(act==='addcat')addCatTo(+p[1]);
    else if(act==='del')deleteNode('s',+p[1]);
    else renameNode(tree[+p[1]],'s');
  }
  else if(p[0]==='c'){
    const si=+p[1],ci=+p[2];
    if(act==='addsub')addSub(si,ci);
    else if(act==='edit')renameNode(tree[si].children[ci],'c',si);
    else if(act==='del')deleteNode('c',si,ci);
  }
  else if(p[0]==='u'){
    const si=+p[1],ci=+p[2],ui=+p[3];
    if(act==='edit')renameNode(tree[si].children[ci].children[ui],'u',si,ci,ui);
    else if(act==='del')deleteNode('u',si,ci,ui);
  }
});
$('#miExport').onclick=()=>{closeModal('mSettings');exportData()};
$('#miImport').onclick=()=>{
  closeModal('mSettings');
  const inp=document.createElement('input');
  inp.type='file';inp.accept='.json,application/json';
  inp.onchange=()=>{if(inp.files[0])importData(inp.files[0])};
  inp.click();
};

/* ---------- FAB, Комплект, Выдача ---------- */
$('#fab').onclick=()=>{
  let preset=null;
  if(!search&&tree[cur.si]&&cur.ci!==null){
    const c=tree[cur.si].children[cur.ci];
    if(c&&c.kit){toast('Комплекты создаются кнопкой «🧰 Комплект» внизу');return}
    preset=cur.ui===null?{si:cur.si,ci:cur.ci}:{si:cur.si,ci:cur.ci,ui:cur.ui};
  }
  openEdit(null,preset);
};
$('#btnNewKit').onclick=saveKitNew;
$('#btnGive').onclick=()=>openGive(null,false);
function openGive(presetId,presetKit){
  giveTarget=null;giveIsKit=false;
  $('#giveSearch').value='';$('#giveDD').style.display='none';
  $('#gCat').innerHTML='<option value="">— категория —</option>';
  tree.forEach((s,si2)=>{
    sortedCats(s.children||[]).forEach(({c,ci:ci2})=>{
      $('#gCat').innerHTML+='<option value="'+si2+'|'+ci2+'">'+esc(c.name)+'</option>';
    });
  });
  $('#gSub').innerHTML='<option value="">— подкатегория —</option>';
  $('#gList').innerHTML='<div style="padding:10px 12px;color:var(--tx2);font-size:12.5px">Выберите через поиск или по категории выше</div>';
  $('#givePanel').style.display='none';
  openModal('mGive');
  if(presetId){selectGiveTarget(presetId,presetKit);$('#gList').innerHTML='';renderGivePanel()}
}
$('#giveSearch').addEventListener('input',()=>{
  const q=$('#giveSearch').value.trim().toLowerCase();
  if(!q){$('#giveDD').style.display='none';renderGiveList();return}
  const res=items.filter(i=>(i.name||'').toLowerCase().includes(q)).slice(0,8);
  const resK=kits.filter(k=>(k.name||'').toLowerCase().includes(q)).slice(0,4);
  let h='';
  res.forEach(i=>{
    const av=i.qty-outCount(i);
    h+='<div class="ddi" data-it="'+i.id+'"><span>'+esc(i.name)+'</span><span class="sub2">'+esc(i.cat)+(i.sub?' · '+esc(i.sub):'')+' · '+av+'/'+i.qty+'</span></div>';
  });
  resK.forEach(k=>{
    h+='<div class="ddi" data-kit="'+k.id+'"><span>'+esc(k.name)+'</span><span class="sub2">комплект</span></div>';
  });
  $('#giveDD').innerHTML=h||'<div class="ddi">Ничего не найдено</div>';
  $('#giveDD').style.display='block';
});
$('#giveDD').addEventListener('click',e=>{
  const d=e.target.closest('.ddi');
  if(!d)return;
  if(d.dataset.it)selectGiveTarget(d.dataset.it,false);
  else if(d.dataset.kit)selectGiveTarget(d.dataset.kit,true);
  $('#giveDD').style.display='none';
});
$('#gCat').addEventListener('change',()=>{
  const v=$('#gCat').value.split('|').map(Number);
  const cat=tree[v[0]]&&tree[v[0]].children[v[1]];
  const subs=(cat&&cat.children)||[];
  $('#gSub').innerHTML=(subs.length?'<option value="">— все —</option>':'<option value="">нет подкатегорий</option>')+
    subs.map((u,ui)=>'<option value="'+ui+'">'+esc(u.name)+'</option>').join('');
  $('#giveSearch').value='';giveTarget=null;giveQtyN=1;
  renderGivePanel();
  renderGiveList();
});
$('#gSub').addEventListener('change',()=>{
  giveTarget=null;giveQtyN=1;
  renderGivePanel();
  renderGiveList();
});
$('#gList').addEventListener('click',e=>{
  const d=e.target.closest('.ddi');
  if(!d)return;
  if(d.dataset.it)selectGiveTarget(d.dataset.it,false);
  else if(d.dataset.kit)selectGiveTarget(d.dataset.kit,true);
});
$('#giveMinus').onclick=()=>{giveQtyN=Math.max(1,giveQtyN-1);renderGivePanel()};
$('#givePlus').onclick=()=>{giveQtyN=Math.min(availCount()||1,giveQtyN+1);renderGivePanel()};
$('#btnGiveDo').onclick=()=>{
  if(!giveTarget){toast('Выберите единицу или комплект');return}
  if(availCount()<=0){toast('Нечего перемещать — всё на руках');return}
  const id=giveTarget,kit=giveIsKit,n=giveQtyN;
  closeModal('mGive');
  giveTarget=null;
  openMoveFor(id,kit,n);
};
$('#btnGiveCancel').onclick=()=>closeModal('mGive');

/* ---------- Просмотр: кнопки и строки ---------- */
$('#viewBody').addEventListener('click',e=>{
  const klink=e.target.closest('[data-kitlink]');
  if(klink){viewKitId=klink.dataset.kitlink;viewId=null;vPhotoIx=0;renderKitView();return}
  const hb=e.target.closest('[data-hist]');
  if(hb){
    if(hb.dataset.hist==='kit')viewKitHistOpen=!viewKitHistOpen;else viewHistOpen=!viewHistOpen;
    if(viewKitId)renderKitView();else if(viewId)renderView(viewId);
    return;
  }
  const th=e.target.closest('.thumb');
  if(th){
    const i=items.find(x=>x.id===viewId);
    const ph2=(i&&i.photos)||[];
    vPhotoIx=+th.dataset.pix;
    $('#bigimg').src=ph2[vPhotoIx];
    document.querySelectorAll('#viewBody .dots i').forEach((dd,n)=>dd.classList.toggle('on',n===vPhotoIx));
    document.querySelectorAll('#viewBody .thumb').forEach(t=>t.classList.toggle('on',+t.dataset.pix===vPhotoIx));
    return;
  }
  const r=e.target.closest('.retbtn');
  if(r&&r.dataset.lend)returnLend(viewId,r.dataset.lend);
  const uk=e.target.closest('button[data-unkit]');
  if(uk)kitRemoveItem(uk.dataset.unkit);
  const kl=e.target.closest('button[data-kitlend]');
  if(kl)returnKitLend(viewKitId,kl.dataset.kitlend);
  if(e.target.closest('.bigph')){
    const i=items.find(x=>x.id===viewId);
    const ph=(i&&i.photos)||[];
    if(ph.length<2)return;
    vPhotoIx=(vPhotoIx+1)%ph.length;
    $('#bigimg').src=ph[vPhotoIx];
    document.querySelectorAll('#viewBody .dots i').forEach((dd,n)=>dd.classList.toggle('on',n===vPhotoIx));
    document.querySelectorAll('#viewBody .thumb').forEach(t=>t.classList.toggle('on',+t.dataset.pix===vPhotoIx));
  }
});
$('#goneList').addEventListener('click',e=>{
  const d=e.target.closest('.ddi');
  if(!d)return;
  closeModal('mGone');
  const parts=(d.dataset.gone||'').split(':');
  if(parts[0]==='i')openView(parts[1]);
  else if(parts[0]==='k')openKitView(parts[1]);
});
$('#givenBanner').onclick=openGoneModal;
async function returnKitLend(kid,lid){
  const k=kitById(kid);
  if(!k)return;
  const l=k.lends.find(x=>x.id===lid);
  if(!l)return;
  l.returnedAt=today();
  addHist(k,'Вернулось'+(l.note?' ('+l.note+')':''));
  for(const id of (k.itemIds||[])){
    const i=items.find(x=>x.id===id);
    if(!i)continue;
    let ch=false;
    (i.lends||[]).forEach(il=>{
      if(il.kitLendId===lid&&!il.returnedAt){il.returnedAt=today();i.placeId=il.placeBefore||i.placeId;ch=true;addHist(i,'Вернулось из комплекта «'+k.name+'»')}
    });
    if(ch){i.updated=Date.now();await dbPut('items',i)}
  }
  if(!activeLends(k).length)k.placeId=l.placeBefore||null;
  await saveKits();
  await load();
  if($('#mView').classList.contains('show')){if(viewKitId)renderKitView();else if(viewId)renderView(viewId)}
  toast('Вернулось');
}
$('#viewBtns').addEventListener('click',e=>{
  const id=e.target.id;
  if(id==='btnEditFromView'){openEdit(viewId)}
  else if(id==='btnMoveFromView')changePlaceTo();
  else if(id==='btnDelete')delItem();
  else if(id==='btnKitGive')kitGiveFromView();
  else if(id==='btnKitDelete')kitDelete();
});
$('#btnPickSave').onclick=()=>closeModal('mPickItem');
$('#btnPickClose').onclick=()=>closeModal('mPickItem');
$('#btnGlog').onclick=openGLog;
$('#btnGlogClose').onclick=()=>closeModal('mGLog');
$('#btnDiag').onclick=()=>{openModal('mDiag');renderDiag()};
$('#btnDiagCopy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('#diagText').textContent);toast('Скопировано')}
  catch(e){toast('Выделите текст в окне и скопируйте вручную')}
};
$('#btnDiagClose').onclick=()=>closeModal('mDiag');
$('#glogList').addEventListener('click',e=>{
  const d=e.target.closest('.ddi');
  if(!d||!d.dataset.gi)return;
  closeModal('mGLog');
  const it=items.find(x=>x.id===d.dataset.gi);
  if(it)openView(it.id);
});
$('#pickSearch').addEventListener('input',()=>{
  const k=kitById(viewKitId);
  if(k)renderPickList(k,$('#pickSearch').value.trim().toLowerCase());
});
$('#pickList').addEventListener('click',e=>{
  const d=e.target.closest('.ddi');
  if(!d||!d.dataset.pick)return;
  const k=kitById(viewKitId);
  const i=items.find(x=>x.id===d.dataset.pick);
  if(!k||!i)return;
  const max=(i.qty||1)-outCount(i)-countInKit(k,i.id);
  if(max>1)openPickQty(k,i.id);
  else pickAddN(k,i.id,1);
});
$('#pqMinus').onclick=()=>{pqN=Math.max(1,pqN-1);$('#pqN').textContent=pqN};
$('#pqPlus').onclick=()=>{if(!pickQtyCtx)return;pqN=Math.min(pickQtyCtx.max,pqN+1);$('#pqN').textContent=pqN};
$('#pqAdd').onclick=()=>{const c=pickQtyCtx;if(!c)return;const n=pqN;pickQtyCtx=null;closeModal('mPickQty');pickAddN(c.k,c.id,n)};
$('#pqCancel').onclick=()=>{pickQtyCtx=null;closeModal('mPickQty')};
document.querySelectorAll('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal(m.id)}));
document.addEventListener('click',e=>{
  const card=e.target.closest('.card');
  if(card){
    if(card.dataset.kit)openKitView(card.dataset.kit);
    else if(card.dataset.id)openView(card.dataset.id);
  }
});

/* ---------- Старт ---------- */
if('serviceWorker' in navigator&&/^https?:/.test(location.protocol)){
  addEventListener('load',()=>navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).catch(()=>{}));
}
function hideLoading(){const l=document.getElementById('loading');if(l)l.style.display='none'}
openDB().then(load).then(hideLoading).catch(err=>{
  console.error(err);
  hideLoading();
  $('#empty').style.display='block';
  $('#empty').innerHTML='Ошибка загрузки данных. Обновите страницу.';
});

