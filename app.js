'use strict';
const $=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

let db;
function openDB(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open('gear-db',1);
    r.onupgradeneeded=e=>{
      const d=e.target.result;
      d.createObjectStore('items',{keyPath:'id'});
      d.createObjectStore('meta',{keyPath:'k'});
    };
    r.onsuccess=()=>{db=r.result;res()};
    r.onerror=()=>rej(r.error);
  });
}
function dbPut(store,val){return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).put(val);t.oncomplete=res;t.onerror=()=>rej(t.error)})}
function dbGetAll(store){return new Promise((res,rej)=>{const t=db.transaction(store,'readonly');const rq=t.objectStore(store).getAll();rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error)})}
function dbDel(store,key){return new Promise((res,rej)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).delete(key);t.oncomplete=res;t.onerror=()=>rej(t.error)})}

const STATUS_COLORS={
  green:{bg:'#1d3324',fg:'#4ade80'},
  orange:{bg:'#3d2a14',fg:'#f59e42'},
  red:{bg:'#4a1518',fg:'#ffb4b4'},
  blue:{bg:'#15293d',fg:'#60a5fa'},
  purple:{bg:'#2d1e3f',fg:'#c084fc'},
  gray:{bg:'#2a2f36',fg:'#9aa4af'}
};
const DEF_TREE=[{name:'Спелео',children:[
  {name:'Обвязки',children:[{name:'нижняя'},{name:'верхняя'}]},
  {name:'Зажимы',children:[{name:'жумары'},{name:'кроли'},{name:'ножные зажимы'},{name:'другие'}]},
  {name:'Спусковые устройства',children:[{name:'десантёры'},{name:'решётки'}]},
  {name:'Усы',children:[{name:'усы самостраховки'},{name:'ус жумарный'}]},
  {name:'Карабины',children:[{name:'муфтованные'},{name:'без муфты'},{name:'автоматы'},{name:'рапиды'},{name:'вспомогательные'}]},
  {name:'Педали'},
  {name:'Транспортники'},
  {name:'Каски'},
  {name:'Верёвки'},
  {name:'Прочее'}
]}];
const DEF_STATUSES=[
  {name:'Дома',color:'green',askHolder:false},
  {name:'В Рапиде',color:'orange',askHolder:false},
  {name:'Отсутствует',color:'red',askHolder:true}
];

let items=[],tree=[],statuses=[];
let openCats=new Set();
let cur={si:0,ci:null,ui:null};
let search='';
let editingId=null,viewId=null,editPhotos=[],vPhotoIx=0;

async function load(){
  const it=await dbGetAll('items');
  const meta=await dbGetAll('meta');
  const mt=meta.find(m=>m.k==='tree');
  const ms=meta.find(m=>m.k==='statuses');
  const old=meta.find(m=>m.k==='cats');
  if(!mt&&old&&Array.isArray(old.cats)){
    tree=[{name:'Спелео',children:old.cats.map(n=>({name:n}))}];
  }else if(mt){tree=mt.tree}else{tree=JSON.parse(JSON.stringify(DEF_TREE))}
  if(!tree.length)tree=JSON.parse(JSON.stringify(DEF_TREE));
  statuses=(ms&&Array.isArray(ms.statuses)&&ms.statuses.length)?ms.statuses:JSON.parse(JSON.stringify(DEF_STATUSES));
  let migrated=false;
  for(const i of it){
    if(i.status==='home'){i.status=statuses[0]?statuses[0].name:'Дома';migrated=true}
    else if(i.status==='given'){i.status='Отсутствует';migrated=true}
    if(!i.sec){i.sec=(tree[0]||{}).name||'Спелео';migrated=true}
    if(i.photos===undefined){i.photos=[];migrated=true}
  }
  items=it.sort((a,b)=>(b.updated||0)-(a.updated||0));
  if(cur.si>=tree.length)cur={si:0,ci:null,ui:null};
  await saveTree();await saveStatuses();
  if(migrated)await Promise.all(items.map(i=>dbPut('items',i)));
  render();
  maybeNotify();
}
async function saveTree(){await dbPut('meta',{k:'tree',tree:tree});await dbPut('meta',{k:'cats',cats:[]})}
async function saveStatuses(){await dbPut('meta',{k:'statuses',statuses:statuses})}

function statusDef(name){return statuses.find(s=>s.name===name)||statuses[0]}
function daysBetween(d){const diff=Math.floor((Date.now()-new Date(d).getTime())/864e5);return Math.max(0,diff)}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function fmtDate(d){try{return new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'})}catch(e){return d}}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('show'),2400)}

function matchedItems(){
  if(search){
    return items.filter(i=>((i.name||'')+' '+(i.holder||'')+' '+(i.note||'')).toLowerCase().includes(search));
  }
  const sec=tree[cur.si];
  if(!sec)return[];
  if(cur.ci===null)return items.filter(i=>i.sec===sec.name);
  const cat=sec.children[cur.ci];
  if(!cat)return[];
  if(cur.ui===null)return items.filter(i=>i.sec===sec.name&&i.cat===cat.name);
  const sub=cat.children[cur.ui];
  return items.filter(i=>i.sec===sec.name&&i.cat===cat.name&&i.sub===(sub?sub.name:''));
}
function countOf(si,ci,ui){
  const sec=tree[si];
  let list=items.filter(i=>i.sec===sec.name);
  if(ci!==null){
    const cat=sec.children[ci];
    list=list.filter(i=>i.cat===cat.name);
    if(ui!==null){
      const sub=cat.children?cat.children[ui]:null;
      list=list.filter(i=>i.sub===(sub?sub.name:''));
    }
  }
  return list.length;
}

function renderSide(){
  const sec=tree[cur.si]||{name:'',children:[]};
  $('#sideSec').textContent=sec.name.toUpperCase();
  let h='';
  sec.children.forEach((c,ci)=>{
    const hasSub=c.children&&c.children.length;
    const on=(cur.ci===ci&&cur.ui===null);
    if(hasSub&&openCats.has(ci)){
      h+='<div class="cat '+(on?'on':'')+' open" data-si="'+cur.si+'" data-ci="'+ci+'"><span>'+esc(c.name)+'</span><span class="arr">›</span></div>';
      c.children.forEach((u,ui)=>{
        const on2=(cur.ci===ci&&cur.ui===ui);
        h+='<div class="sub show '+(on2?'on':'')+'" data-si="'+cur.si+'" data-ci="'+ci+'" data-ui="'+ui+'">'+esc(u.name)+'</div>';
      });
    }else{
      h+='<div class="cat '+(on?'on':'')+' '+(hasSub?'open':'')+'" data-si="'+cur.si+'" data-ci="'+ci+'"><span>'+esc(c.name)+'</span>'+(hasSub?'<span class="arr">›</span>':'')+'</div>';
    }
  });
  $('#sideList').innerHTML=h;
}
function renderContent(){
  let title,sub;
  if(search){title='Поиск «'+search+'»';sub=''}
  else{
    const sec=tree[cur.si]||{name:''};
    if(cur.ci===null){title=sec.name;sub=''}
    else{
      const cat=sec.children[cur.ci]||{name:''};
      if(cur.ui===null){title=cat.name;sub=''}
      else title=((cat.children||[])[cur.ui]||{}).name||'';
    }
  }
  const list=matchedItems();
  $('#curTitle').textContent=title;
  $('#curCnt').textContent=list.length?list.length+' ед.':'';
  $('#grid').innerHTML=list.map(cardHTML).join('');
  $('#empty').style.display=list.length?'none':'block';
  const g=items.filter(i=>statusDef(i.status).askHolder);
  $('#givenBanner').classList.toggle('show',g.length>0&&!search);
  $('#givenList').innerHTML=g.map(i=>{
    const d=i.givenDate?daysBetween(i.givenDate):null;
    return '<div class="bitem"><span>'+esc(i.name)+'</span><span class="who">'+esc(i.holder||'—')+(d!==null?' · '+d+' дн.':'')+'</span></div>';
  }).join('');
}
function render(){renderSide();renderContent()}

function emojiFor(i){
  const c=((i.cat||'')+' '+(i.sub||'')).toLowerCase();
  if(/обвязк/.test(c))return'🧗';
  if(/зажим|жумар|крол/.test(c))return'🧷';
  if(/спуск|десант|решёт|решет/.test(c))return'⬇️';
  if(/ус/.test(c))return'🪢';
  if(/карабин/.test(c))return'🔗';
  if(/педал/.test(c))return'🦶';
  if(/транспорт/.test(c))return'🧶';
  if(/каск/.test(c))return'⛑';
  if(/верёв|верев|шнур/.test(c))return'🧵';
  return'📦';
}
function cardHTML(i){
  const sd=statusDef(i.status);
  const ph=i.photos&&i.photos.length?
    '<img src="'+i.photos[0]+'" alt="" loading="lazy">'+(i.photos.length>1?'<span class="cnt">'+i.photos.length+' фото</span>':''):
    '<span class="emoji">'+emojiFor(i)+'</span>';
  return '<div class="card" data-id="'+i.id+'"><div class="ph">'+ph+'</div>'+
    '<div class="bd"><div class="nm">'+esc(i.name)+'</div>'+
    (i.sub?'<div class="subname">'+esc(i.cat)+' · '+esc(i.sub)+'</div>':'<div class="subname">'+esc(i.cat)+'</div>')+
    '<span class="tag" style="background:'+sd.color.bg+';color:'+sd.color.fg+'">'+esc(sd.name)+'</span></div></div>';
}


/* ---------- Модалы ---------- */
function openModal(id){$('#'+id).classList.add('show')}
function closeModal(id){$('#'+id).classList.remove('show')}

/* ---------- Форма ---------- */
function fillCatSelect(si,ci){
  const sel=$('#fCat');
  let h='';
  tree.forEach((s,si2)=>{
    s.children.forEach((c,ci2)=>{
      const v=si2+'|'+ci2;
      const lbl=(tree.length>1?s.name+' · ':'')+c.name;
      h+='<option value="'+esc(v)+'">'+esc(lbl)+'</option>';
    });
  });
  sel.innerHTML=h;
  if(si!=null&&ci!=null&&tree[si]&&tree[si].children[ci])sel.value=si+'|'+ci;
  fillSubSelect();
}
function fillSubSelect(){
  const v=$('#fCat').value.split('|').map(Number);
  const cat=tree[v[0]]&&tree[v[0]].children[v[1]];
  const subs=(cat&&cat.children)||[];
  $('#fSub').innerHTML='<option value="">— без подкатегории —</option>'+
    subs.map((u,ui)=>'<option value="'+ui+'">'+esc(u.name)+'</option>').join('');
}
function renderStatusSeg(selName){
  $('#fStatus').innerHTML=statuses.map(s=>'<button data-st="'+esc(s.name)+'" class="'+(s.name===selName?'on':'')+'">'+esc(s.name)+'</button>').join('');
  syncHolderFields();
}
function currentStatusName(){
  const b=document.querySelector('#fStatus button.on');
  return b?b.dataset.st:(statuses[0]?statuses[0].name:'');
}
function syncHolderFields(){
  const sd=statusDef(currentStatusName());
  $('#fHolderFields').style.display=sd&&sd.askHolder?'block':'none';
}
function openEdit(id,preset){
  editingId=id||null;
  const i=id?items.find(x=>x.id===id):null;
  editPhotos=i&&i.photos?i.photos.slice():[];
  $('#editTitle').textContent=i?'Редактировать':'Новая единица';
  const si=i?tree.findIndex(t=>t.name===i.sec):null;
  const ci=(i&&si!=null&&si>=0)?tree[si].children.findIndex(c=>c.name===i.cat):null;
  if(si==null||si<0){
    if(preset&&preset.ci!=null){fillCatSelect(preset.si,preset.ci)}
    else fillCatSelect(cur.si,cur.ci);
  }else fillCatSelect(si,ci);
  if(i&&i.cat){const si2=tree.findIndex(t=>t.name===i.sec);const ci2=si2>=0?tree[si2].children.findIndex(c=>c.name===i.cat):null;if(ci2!=null&&ci2>=0)$('#fCat').value=si2+'|'+ci2;fillSubSelect();
    if(i.sub){const c2=tree[si2].children[ci2];const ui2=(c2.children||[]).findIndex(u=>u.name===i.sub);if(ui2>=0)$('#fSub').value=String(ui2);else $('#fSub').value=''}
  }else if(preset&&preset.ui!=null){$('#fSub').value=String(preset.ui)}
  renderStatusSeg(i?i.status:(statuses[0]?statuses[0].name:''));
  $('#fName').value=i?(i.name||''):'';
  $('#fHolder').value=i?(i.holder||''):'';
  $('#fGivenDate').value=i?(i.givenDate||''):'';
  $('#fReturnDate').value=i?(i.returnDate||''):'';
  $('#fNote').value=i?(i.note||''):'';
  renderPhotos();
  openModal('mEdit');
}
function renderPhotos(){
  const el=$('#fPhotos');
  el.innerHTML=editPhotos.map((p,ix)=>'<div><img class="pimg" src="'+p+'" alt=""><button class="pdel" data-ix="'+ix+'" type="button">×</button></div>').join('')+
    (editPhotos.length<4?'<button class="padd" id="btnAddPhoto" type="button">＋</button>':'');
  const b=$('#btnAddPhoto');
  if(b)b.onclick=()=>$('#fileInput').click();
}
function resizeImg(file){
  return new Promise((res,rej)=>{
    const img=new Image();
    img.onload=()=>{
      const max=1024;
      const k=Math.min(1,max/Math.max(img.width,img.height));
      const w=Math.max(1,Math.round(img.width*k)),h=Math.max(1,Math.round(img.height*k));
      const c=document.createElement('canvas');
      c.width=w;c.height=h;
      c.getContext('2d').drawImage(img,0,0,w,h);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/jpeg',0.72));
    };
    img.onerror=rej;
    img.src=URL.createObjectURL(file);
  });
}
async function addPhotos(files){
  for(const f of files){
    if(editPhotos.length>=4){toast('Максимум 4 фото');break}
    if(!f.type.startsWith('image/'))continue;
    try{editPhotos.push(await resizeImg(f))}catch(e){toast('Не удалось обработать фото')}
  }
  renderPhotos();
}
async function saveItem(){
  const name=$('#fName').value.trim();
  if(!name){toast('Введите название');return}
  const cv=$('#fCat').value.split('|').map(Number);
  const sec=tree[cv[0]]?tree[cv[0]].name:'';
  const cat=tree[cv[0]]&&tree[cv[0]].children[cv[1]]?tree[cv[0]].children[cv[1]].name:'';
  const uiv=$('#fSub').value;
  const sub=uiv!==''?(tree[cv[0]].children[cv[1]].children[+uiv]||{}).name||'':'';
  const stn=currentStatusName();
  const sd=statusDef(stn);
  const base=editingId?(items.find(x=>x.id===editingId)||{}):{};
  const it=Object.assign({},base,{
    id:base.id||uid(),
    name:name,sec:sec,cat:cat,sub:sub,status:stn,
    holder:sd.askHolder?$('#fHolder').value.trim():'',
    givenDate:sd.askHolder?$('#fGivenDate').value:'',
    returnDate:sd.askHolder?$('#fReturnDate').value:'',
    note:$('#fNote').value.trim(),
    photos:editPhotos,
    updated:Date.now()
  });
  if(!it.created)it.created=Date.now();
  await dbPut('items',it);
  closeModal('mEdit');
  await load();
  toast('Сохранено');
}

/* ---------- Просмотр ---------- */
function openView(id){
  viewId=id;
  const i=items.find(x=>x.id===id);
  if(!i)return;
  const sd=statusDef(i.status);
  const photos=i.photos||[];
  const ph=photos.length?'<div class="bigph"><img id="bigimg" src="'+photos[0]+'">'+(photos.length>1?'<div class="dots">'+photos.map((_,n)=>'<i class="'+(n?'':'on')+'"></i>').join('')+'</div>':'')+'</div>':'';
  $('#viewBody').innerHTML=ph+
    '<h2>'+esc(i.name)+'</h2>'+
    '<div class="crumb">'+esc(i.sec)+' / '+esc(i.cat)+(i.sub?' / '+esc(i.sub):'')+'</div>'+
    '<span class="tag" style="background:'+sd.color.bg+';color:'+sd.color.fg+';font-size:12px">'+esc(sd.name)+'</span>'+
    '<div style="height:8px"></div>'+
    (sd.askHolder?(
      (i.holder?'<div class="vline"><span class="k">У кого</span><span class="v">'+esc(i.holder)+'</span></div>':'')+
      (i.givenDate?'<div class="vline"><span class="k">Выдано</span><span class="v">'+fmtDate(i.givenDate)+' ('+daysBetween(i.givenDate)+' дн.)</span></div>':'')+
      (i.returnDate?'<div class="vline"><span class="k">Вернуть до</span><span class="v">'+fmtDate(i.returnDate)+(overdue(i)?' ⚠️':'')+'</span></div>':'')
    ):'')+
    (i.note?'<div class="vline"><span class="k">Комментарий</span><span class="v">'+esc(i.note)+'</span></div>':'');
  vPhotoIx=0;
  openModal('mView');
}
function overdue(i){return i.status&&i.returnDate&&new Date(i.returnDate)<new Date(new Date().setHours(0,0,0,0))}
async function changeStatusTo(name){
  const i=items.find(x=>x.id===viewId);
  if(!i)return;
  i.status=name;
  const sd=statusDef(name);
  if(!sd.askHolder){i.holder='';i.givenDate='';i.returnDate=''}
  else if(!i.holder){
    closeModal('mView');
    const who=prompt('У кого сейчас вещь?');
    if(who===null){await load();return}
    i.holder=who.trim();
    i.givenDate=today();
  }
  i.updated=Date.now();
  await dbPut('items',i);
  closeModal('mView');
  await load();
  toast('Статус: '+name);
}
async function delItem(){
  const i=items.find(x=>x.id===viewId);
  if(!i)return;
  if(!confirm('Удалить «'+i.name+'»?'))return;
  await dbDel('items',i.id);
  closeModal('mView');
  await load();
  toast('Удалено');
}


/* ---------- Настройки: статусы ---------- */
let stEditIx=null;
function openSettings(){renderSettings();openModal('mSettings')}
function renderSettings(){renderStatusList();renderCatTree()}
function renderStatusList(){
  $('#stList').innerHTML=statuses.map((s,ix)=>'<div class="rowi"><span class="dot" style="background:'+STATUS_COLORS[s.color].fg+'"></span><span class="grow">'+esc(s.name)+'</span>'+
    '<button class="mini" data-stix="'+ix+'" data-act="edit">✎</button><button class="mini" data-stix="'+ix+'" data-act="del">✕</button></div>').join('');
}
function openStatusEdit(ix){
  stEditIx=(typeof ix==='number')?ix:null;
  const s=stEditIx!=null?statuses[stEditIx]:{name:'',color:'gray',askHolder:false};
  $('#stTitle').textContent=stEditIx!=null?'Статус':'Новый статус';
  $('#stName').value=s.name;
  $('#stAskHolder').checked=!!s.askHolder;
  $('#stPalette').innerHTML=Object.keys(STATUS_COLORS).map(k=>'<button data-col="'+k+'" class="'+(k===s.color?'on':'')+'" style="background:'+STATUS_COLORS[k].fg+'"></button>').join('');
  openModal('mStatusEdit');
}
async function saveStatusEdit(){
  const name=$('#stName').value.trim();
  if(!name){toast('Введите название статуса');return}
  const onBtn=document.querySelector('#stPalette button.on');
  const color=onBtn?onBtn.dataset.col:'gray';
  const askHolder=$('#stAskHolder').checked;
  if(stEditIx!=null){
    const old=statuses[stEditIx].name;
    statuses[stEditIx]={name:name,color:color,askHolder:askHolder};
    if(old!==name){for(const i of items){if(i.status===old){i.status=name;i.updated=Date.now();await dbPut('items',i)}}}
  }else{
    statuses.push({name:name,color:color,askHolder:askHolder});
  }
  await saveStatuses();
  closeModal('mStatusEdit');
  renderSettings();render();
  toast('Сохранено');
}
async function delStatus(ix){
  const s=statuses[ix];
  const used=items.filter(i=>i.status===s.name).length;
  if(used&&!confirm('Статус «'+s.name+'» у '+used+' ед. снаряжения. Удалить статус и перевести их в «'+statuses[0].name+'»?'))return;
  statuses.splice(ix,1);
  const fallback=statuses[0]?statuses[0].name:'Дома';
  for(const i of items){if(i.status===s.name){i.status=fallback;i.updated=Date.now();await dbPut('items',i)}}
  await saveStatuses();
  renderSettings();render();
}

/* ---------- Настройки: дерево категорий ---------- */
function renderCatTree(){
  let h='';
  tree.forEach((s,si)=>{
    h+='<div class="rowi"><span class="grow" style="font-weight:700">'+esc(s.name)+'</span>'+
      '<button class="mini" data-t="s:'+si+'" data-act="edit">✎</button>'+
      (tree.length>1?'<button class="mini" data-t="s:'+si+'" data-act="del">✕</button>':'')+'</div>';
    s.children.forEach((c,ci)=>{
      const hasSub=c.children&&c.children.length;
      h+='<div class="rowi"><span class="grow l1">'+esc(c.name)+'</span>'+
        (hasSub?'<button class="mini" data-t="c:'+si+':'+ci+'" data-act="addsub">＋</button>':'')+
        '<button class="mini" data-t="c:'+si+':'+ci+'" data-act="edit">✎</button>'+
        '<button class="mini" data-t="c:'+si+':'+ci+'" data-act="del">✕</button></div>';
      if(hasSub)c.children.forEach((u,ui)=>{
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
  if(kind==='s'){toast('Раздел нельзя удалить, пока он единственный');return}
  const fallbackName='Прочее';
  if(kind==='c'){
    const cat=tree[si].children[ci];
    if(!confirm('Удалить категорию «'+cat.name+'» вместе с подкатегориями? Вещи перейдут в «'+fallbackName+'» раздела.'))return;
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
  renderSettings();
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
async function addSec(){
  const n=(prompt('Название раздела:')||'').trim();
  if(!n)return;
  tree.push({name:n,children:[]});
  await saveTree();
  renderSettings();render();
  toast('Добавлено');
}

/* ---------- Экспорт и импорт ---------- */
function exportData(){
  const blob=new Blob([JSON.stringify({app:'gear-tracker',v:2,items:items,tree:tree,statuses:statuses},null,1)],{type:'application/json'});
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
      it.updated=Date.now();
      if(!it.photos)it.photos=[];
      map.set(it.id,it);
    }
    items=Array.from(map.values());
    if(Array.isArray(data.tree)&&data.tree.length)tree=data.tree;
    if(Array.isArray(data.statuses)&&data.statuses.length)statuses=data.statuses;
    await saveTree();await saveStatuses();
    await Promise.all(items.map(i=>dbPut('items',i)));
    await load();
    toast('Импортировано: '+data.items.length);
  }catch(e){toast('Не удалось прочитать файл')}
}

/* ---------- Напоминания ---------- */
async function maybeNotify(){
  if(!('Notification' in window))return;
  if(Notification.permission!=='granted')return;
  const g=items.filter(i=>statusDef(i.status).askHolder);
  if(!g.length)return;
  const body=g.slice(0,5).map(i=>i.name+' — '+(i.holder||'неизвестно')).join('\n');
  try{new Notification('Снаряга: на руках у других',{body:body,tag:'gear-given'})}catch(e){}
}

/* ---------- События ---------- */
$('#sideList').addEventListener('click',async e=>{
  const sub=e.target.closest('.sub');
  if(sub){
    cur={si:+sub.dataset.si,ci:+sub.dataset.ci,ui:+sub.dataset.ui};
    search='';$('#searchBox').value='';
    closeSide();
    render();return;
  }
  const cat=e.target.closest('.cat');
  if(cat){
    const si=+cat.dataset.si,ci=+cat.dataset.ci;
    const c=tree[si].children[ci];
    if(c.children&&c.children.length){
      if(openCats.has(ci))openCats.delete(ci);
      else openCats.add(ci);
      cur={si:si,ci:ci,ui:null};
      render();return;
    }
    cur={si:si,ci:ci,ui:null};
    search='';$('#searchBox').value='';
    closeSide();
    render();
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
$('#btnAddStatus').onclick=()=>openStatusEdit(null);
$('#btnAddCat').onclick=addCat;
$('#btnAddSec').onclick=addSec;
$('#stList').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const ix=+b.dataset.stix;
  if(b.dataset.act==='edit')openStatusEdit(ix);
  if(b.dataset.act==='del')delStatus(ix);
});
$('#stPalette').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  document.querySelectorAll('#stPalette button').forEach(x=>x.classList.toggle('on',x===b));
});
$('#btnSaveStatus').onclick=saveStatusEdit;
$('#btnCancelStatus').onclick=()=>closeModal('mStatusEdit');
$('#catTree').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const p=b.dataset.t.split(':');const act=b.dataset.act;
  if(p[0]==='s'){renameNode(tree[+p[1]],'s');}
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
$('#miNotify').onclick=async()=>{
  closeModal('mSettings');
  if(!('Notification' in window)){toast('Уведомления не поддерживаются');return}
  const p=await Notification.requestPermission();
  if(p==='granted')toast('Включено — напомню о выданном при каждом открытии');
  else if(p==='denied')toast('Запрещено — включите в настройках сайта в браузере');
  else toast('Напоминание отложено');
};
$('#fab').onclick=()=>{
  const sec=tree[cur.si];
  let preset=null;
  if(!search&&sec){
    if(cur.ci===null)preset={si:cur.si,ci:null};
    else if(cur.ui===null)preset={si:cur.si,ci:cur.ci};
    else preset={si:cur.si,ci:cur.ci,ui:cur.ui};
  }
  openEdit(null,preset&&preset.ci!=null?preset:null);
};
$('#fCat').addEventListener('change',()=>{fillSubSelect()});
$('#fStatus').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;document.querySelectorAll('#fStatus button').forEach(x=>x.classList.toggle('on',x===b));syncHolderFields()});
$('#fileInput').onchange=e=>{addPhotos(Array.from(e.target.files||[]));e.target.value=''};
$('#fPhotos').addEventListener('click',e=>{const d=e.target.closest('.pdel');if(d){editPhotos.splice(+d.dataset.ix,1);renderPhotos()}});
$('#btnSave').onclick=saveItem;
$('#btnCancelEdit').onclick=()=>closeModal('mEdit');
$('#btnEditFromView').onclick=()=>{const id=viewId;closeModal('mView');openEdit(id)};
$('#btnChangeStatus').onclick=async()=>{
  const i=items.find(x=>x.id===viewId);if(!i)return;
  const opts=statuses.filter(s=>s.name!==i.status).map(s=>'- '+s.name).join('\n');
  const pick=prompt('Выберите статус:\n'+opts+'\n\nВведите название:');
  if(!pick)return;
  const st=statuses.find(s=>s.name.toLowerCase()===pick.trim().toLowerCase());
  if(!st){toast('Нет такого статуса');return}
  await changeStatusTo(st.name);
};
$('#btnDelete').onclick=delItem;
$('#viewBody').addEventListener('click',e=>{
  if(!e.target.closest('.bigph'))return;
  const i=items.find(x=>x.id===viewId);
  const ph=i&&i.photos||[];
  if(ph.length<2)return;
  vPhotoIx=(vPhotoIx+1)%ph.length;
  $('#bigimg').src=ph[vPhotoIx];
  document.querySelectorAll('#viewBody .dots i').forEach((dd,n)=>dd.classList.toggle('on',n===vPhotoIx));
});
document.querySelectorAll('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal(m.id)}));

document.addEventListener('click',e=>{
  const card=e.target.closest('.card');
  if(card)openView(card.dataset.id);
});

/* ---------- Старт ---------- */
if('serviceWorker' in navigator&&/^https?:/.test(location.protocol)){
  addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
openDB().then(load);

