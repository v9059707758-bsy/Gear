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

const DEF_CATS=['Палатки','Спальники','Рюкзаки','Обувь','Одежда','Кухня','Прочее'];
let items=[],cats=[],filterCat='all',filterStatus='all',search='';
let editingId=null,viewId=null,editPhotos=[],vPhotoIx=0;

async function load(){
  const it=await dbGetAll('items');
  items=it.sort((a,b)=>(b.updated||0)-(a.updated||0));
  const c=await dbGetAll('meta');
  cats=c.length?c[0].cats:[...DEF_CATS];
  render();
  maybeNotify();
}

function daysBetween(d){const diff=Math.floor((Date.now()-new Date(d).getTime())/864e5);return diff<0?0:diff}
function overdue(i){return i.status==='given'&&i.returnDate&&new Date(i.returnDate)<new Date(new Date().setHours(0,0,0,0))}
function tagFor(i){
  if(overdue(i))return['overdue','просрочен возврат'];
  if(i.status==='given')return['given','на руках'];
  return['home','дома'];
}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('show'),2200)}
function fmtDate(d){try{return new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'})}catch(e){return d}}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function emojiFor(i){
  const c=(i.cat||'').toLowerCase();
  if(/палат|тент/.test(c))return'⛺';
  if(/спальн/.test(c))return'🛏️';
  if(/рюкзак|сумк|мешок/.test(c))return'🎒';
  if(/обув|ботин|кроссов/.test(c))return'🥾';
  if(/одежд|куртк|штан/.test(c))return'🧥';
  if(/кухн|горел|котел|кружк/.test(c))return'🍳';
  return'📦';
}
function cardHTML(i){
  const t=tagFor(i);
  const ph=i.photos&&i.photos.length?
    '<img src="'+i.photos[0]+'" alt="" loading="lazy">'+(i.photos.length>1?'<span class="cnt">'+i.photos.length+' фото</span>':''):
    emojiFor(i);
  return '<div class="card" data-id="'+i.id+'"><div class="ph">'+ph+'</div>'+
    '<div class="bd"><div class="nm">'+esc(i.name)+'</div><div class="cat">'+esc(i.cat)+'</div>'+
    '<span class="tag '+t[0]+'">'+t[1]+'</span></div></div>';
}
function render(){
  const sf=[['all','Все'],['home','Дома'],['given','На руках']];
  $('#statusFilter').innerHTML=sf.map(x=>'<button class="chip '+(filterStatus===x[0]?'on':'')+'" data-st="'+x[0]+'">'+x[1]+'</button>').join('');
  $('#catChips').innerHTML='<button class="chip '+(filterCat==='all'?'on':'')+'" data-cat="all">Все виды</button>'+
    cats.map(c=>'<button class="chip '+(filterCat===c?'on':'')+'" data-cat="'+esc(c)+'">'+esc(c)+'</button>').join('');
  const list=items.filter(i=>
    (filterCat==='all'||i.cat===filterCat)&&
    (filterStatus==='all'||i.status===filterStatus)&&
    (!search||(i.name+' '+(i.holder||'')+' '+(i.note||'')).toLowerCase().includes(search))
  );
  $('#grid').innerHTML=list.map(cardHTML).join('');
  $('#empty').style.display=list.length?'none':'block';
  const g=items.filter(i=>i.status==='given');
  $('#givenBanner').classList.toggle('show',g.length>0);
  $('#givenList').innerHTML=g.map(i=>{
    const d=i.givenDate?daysBetween(i.givenDate):null;
    return '<div class="bitem"><span>'+esc(i.name)+'</span><span class="who">'+esc(i.holder||'—')+(d!==null?' · '+d+' дн.':'')+'</span></div>';
  }).join('');
}


/* ---------- Модалы ---------- */
function openModal(id){$('#'+id).classList.add('show')}
function closeModal(id){$('#'+id).classList.remove('show')}

/* ---------- Форма добавления/редактирования ---------- */
function fillCatSelect(sel){
  $('#fCat').innerHTML=cats.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('')+
    '<option value="__new">＋ новая категория…</option>';
  if(sel&&cats.includes(sel))$('#fCat').value=sel;else if(cats.length)$('#fCat').value=cats[0];
}
function setStatusBtn(s){
  document.querySelectorAll('#fStatus button').forEach(b=>b.classList.toggle('on',b.dataset.s===s));
  $('#givenFields').style.display=s==='given'?'block':'none';
}
function openEdit(id){
  editingId=id||null;
  const i=id?items.find(x=>x.id===id):null;
  editPhotos=i&&i.photos?i.photos.slice():[];
  $('#editTitle').textContent=i?'Редактировать':'Новое снаряжение';
  fillCatSelect(i?i.cat:null);
  $('#fName').value=i?i.name:'';
  setStatusBtn(i?i.status:'home');
  $('#fHolder').value=i?(i.holder||''):'';
  $('#fGivenDate').value=i?(i.givenDate||''):'';
  $('#fReturnDate').value=i?(i.returnDate||''):'';
  $('#fNote').value=i?(i.note||''):'';
  renderPhotos();
  openModal('mEdit');
}
function renderPhotos(){
  const el=$('#fPhotos');
  el.innerHTML=editPhotos.map((p,ix)=>'<div><img class="pimg" src="'+p+'" alt=""><button class="pdel" data-ix="'+ix+'" title="Убрать фото">×</button></div>').join('')+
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
  let cat=$('#fCat').value;
  if(cat==='__new'){
    cat=prompt('Название новой категории')||'';
    cat=cat.trim();
    if(!cat)return;
    if(!cats.includes(cat)){cats.push(cat);await dbPut('meta',{k:'cats',cats})}
  }
  if(!cats.includes(cat))cat=cats[0]||'Прочее';
  const status=document.querySelector('#fStatus button.on').dataset.s;
  const base=editingId?(items.find(x=>x.id===editingId)||{}):{};
  const it=Object.assign({},base,{
    id:base.id||uid(),
    name:name,cat:cat,status:status,
    holder:$('#fHolder').value.trim(),
    givenDate:$('#fGivenDate').value,
    returnDate:$('#fReturnDate').value,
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

/* ---------- Просмотр карточки ---------- */
function openView(id){
  viewId=id;
  const i=items.find(x=>x.id===id);
  if(!i)return;
  const t=tagFor(i);
  const rows=[['Категория',esc(i.cat)]];
  if(i.status==='given'){
    rows.push(['У кого',esc(i.holder||'—')]);
    if(i.givenDate)rows.push(['Выдано',fmtDate(i.givenDate)+' ('+daysBetween(i.givenDate)+' дн.)']);
    if(i.returnDate)rows.push(['Вернуть до',fmtDate(i.returnDate)+(overdue(i)?' ⚠️':'')]);
  }else{
    rows.push(['Где сейчас','дома']);
  }
  if(i.note)rows.push(['Комментарий',esc(i.note)]);
  const photos=i.photos||[];
  const ph=photos.length?'<div class="bigph"><img id="bigimg" src="'+photos[0]+'">'+(photos.length>1?'<div class="dots">'+photos.map((_,n)=>'<i class="'+(n?'':'on')+'"></i>').join('')+'</div>':'')+'</div>':'';
  $('#viewBody').innerHTML=ph+'<h2>'+esc(i.name)+'</h2><div class="cat">'+esc(i.cat)+'</div><span class="tag '+t[0]+'">'+t[1]+'</span>'+
    rows.map(r=>'<div class="vline"><span class="k">'+r[0]+'</span><span class="v">'+r[1]+'</span></div>').join('');
  vPhotoIx=0;
  openModal('mView');
}
async function toggleStatus(){
  const i=items.find(x=>x.id===viewId);
  if(!i)return;
  if(i.status==='home'){
    const who=prompt('Кому выдаёте?');
    if(who===null)return;
    i.status='given';
    i.holder=who.trim();
    i.givenDate=today();
    i.returnDate='';
  }else{
    i.status='home';
    i.holder='';
    i.givenDate='';
    i.returnDate='';
  }
  i.updated=Date.now();
  await dbPut('items',i);
  closeModal('mView');
  await load();
  toast(i.status==='given'?'Отмечено: на руках':'Отмечено: дома');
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


/* ---------- Категории ---------- */
function renderCatList(){
  $('#catList').innerHTML=cats.map((c,ix)=>'<button data-cix="'+ix+'">'+esc(c)+'<span style="float:right;color:var(--tx2)">✕</span></button>').join('');
}
async function addCat(){
  const n=$('#newCatName').value.trim();
  if(!n)return;
  if(!cats.includes(n)){
    cats.push(n);
    await dbPut('meta',{k:'cats',cats});
    $('#newCatName').value='';
    renderCatList();
    render();
  }
}
async function delCat(ix){
  const c=cats[ix];
  if(items.some(i=>i.cat===c)){toast('Сначала измените категорию у вещей');return}
  cats.splice(ix,1);
  await dbPut('meta',{k:'cats',cats});
  renderCatList();
  render();
}

/* ---------- Экспорт и импорт ---------- */
function exportData(){
  const blob=new Blob([JSON.stringify({app:'gear-tracker',v:1,items:items,cats:cats},null,1)],{type:'application/json'});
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
    if(Array.isArray(data.cats))cats=Array.from(new Set(cats.concat(data.cats)));
    await dbPut('meta',{k:'cats',cats});
    await Promise.all(items.map(i=>dbPut('items',i)));
    await load();
    toast('Импортировано: '+data.items.length);
  }catch(e){
    toast('Не удалось прочитать файл');
  }
}

/* ---------- Напоминания ---------- */
async function maybeNotify(){
  if(!('Notification' in window))return;
  if(Notification.permission!=='granted')return;
  const g=items.filter(i=>i.status==='given');
  if(!g.length)return;
  const body=g.slice(0,5).map(i=>i.name+' — '+(i.holder||'неизвестно')).join('\n');
  try{new Notification('Снаряга: на руках у других',{body:body,tag:'gear-given'})}catch(e){}
}

/* ---------- События ---------- */
document.addEventListener('click',e=>{
  const t=e.target;
  const card=t.closest('.card');
  if(card){openView(card.dataset.id);return}
  const st=t.closest('[data-st]');
  if(st){filterStatus=st.dataset.st;render();return}
  const ch=t.closest('[data-cat]');
  if(ch){filterCat=ch.dataset.cat;render();return}
});
$('#fab').onclick=()=>openEdit(null);
$('#btnSearch').onclick=()=>{
  const b=$('#searchBox');
  const show=b.style.display==='none';
  b.style.display=show?'block':'none';
  if(show)b.focus();
};
$('#searchBox').oninput=e=>{search=e.target.value.trim().toLowerCase();render()};
$('#btnMenu').onclick=()=>openModal('mMenu');
$('#btnCloseMenu').onclick=()=>closeModal('mMenu');
$('#miCats').onclick=()=>{closeModal('mMenu');renderCatList();openModal('mCats')};
$('#miNotify').onclick=async()=>{
  closeModal('mMenu');
  if(!('Notification' in window)){toast('Уведомления не поддерживаются');return}
  const p=await Notification.requestPermission();
  if(p==='granted')toast('Включено — напомню о выданном при каждом открытии');
  else if(p==='denied')toast('Запрещено — включите в настройках сайта в браузере');
  else toast('Напоминание отложено');
};
$('#miExport').onclick=()=>{closeModal('mMenu');exportData()};
$('#miImport').onclick=()=>{
  closeModal('mMenu');
  const inp=document.createElement('input');
  inp.type='file';inp.accept='.json,application/json';
  inp.onchange=()=>{if(inp.files[0])importData(inp.files[0])};
  inp.click();
};
$('#btnCloseCats').onclick=()=>closeModal('mCats');
$('#btnAddCat').onclick=addCat;
$('#newCatName').onkeydown=e=>{if(e.key==='Enter')addCat()};
$('#catList').addEventListener('click',e=>{const b=e.target.closest('button');if(b)delCat(+b.dataset.cix)});
$('#fStatus').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setStatusBtn(b.dataset.s)});
$('#btnNewCat').onclick=()=>{
  const n=(prompt('Название новой категории')||'').trim();
  if(!n)return;
  if(!cats.includes(n)){cats.push(n);dbPut('meta',{k:'cats',cats})}
  fillCatSelect(n);
};
$('#fCat').addEventListener('change',()=>{if($('#fCat').value==='__new')$('#btnNewCat').onclick()});
$('#fileInput').onchange=e=>{addPhotos(Array.from(e.target.files||[]));e.target.value=''};
$('#fPhotos').addEventListener('click',e=>{const d=e.target.closest('.pdel');if(d){editPhotos.splice(+d.dataset.ix,1);renderPhotos()}});
$('#btnSave').onclick=saveItem;
$('#btnCancelEdit').onclick=()=>closeModal('mEdit');
$('#btnEditFromView').onclick=()=>{const id=viewId;closeModal('mView');openEdit(id)};
$('#btnToggleStatus').onclick=toggleStatus;
$('#btnDelete').onclick=delItem;
$('#viewBody').addEventListener('click',e=>{
  if(!e.target.closest('.bigph'))return;
  const i=items.find(x=>x.id===viewId);
  const ph=i&&i.photos||[];
  if(ph.length<2)return;
  vPhotoIx=(vPhotoIx+1)%ph.length;
  $('#bigimg').src=ph[vPhotoIx];
  document.querySelectorAll('#viewBody .dots i').forEach((d,n)=>d.classList.toggle('on',n===vPhotoIx));
});
document.querySelectorAll('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal(m.id)}));

/* ---------- Старт ---------- */
if('serviceWorker' in navigator&&/^https?:/.test(location.protocol)){
  addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
openDB().then(load);
