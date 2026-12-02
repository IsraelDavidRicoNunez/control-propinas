/*
  CONFIGURACIÓN:
  Reemplaza estos dos valores con los datos de tu proyecto Supabase.
  Usa la clave publicable/anon, NUNCA la service_role.
*/
const SUPABASE_URL = "https://ugmqcikssoodioikwkqc.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_kLCj3yFe4_Ee0I02gP1KNQ_PjestSTB";
const BUCKET = "facturas";

const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PEGA_AQUI");
const client = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

let currentPhoto = null;
let currentPhotoUrl = null;
let bills = [];
let currentDetail = null;

const $ = (id) => document.getElementById(id);
const money = (value) => new Intl.NumberFormat("es-CO", {style:"currency",currency:"COP",maximumFractionDigits:0}).format(Number(value)||0);
const dateText = (value) => new Intl.DateTimeFormat("es-CO",{dateStyle:"medium",timeStyle:"short"}).format(new Date(value));

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}
function setConnection(message, good=false) {
  $("connection").textContent = message;
  $("connection").style.background = good ? "#29433a" : "#60432b";
}
function openDialog(id){ $(id).showModal(); }
function closeDialog(id){ $(id).close(); }

document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>closeDialog(b.dataset.close)));
$("newBillBtn").addEventListener("click",()=>openDialog("billDialog"));
$("distributionBtn").addEventListener("click",showDistribution);
$("seeAllBtn").addEventListener("click",showHistory);
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===b));
  if(b.dataset.view==="history") showHistory();
  else if(b.dataset.view==="distribution") showDistribution();
  else window.scrollTo({top:0,behavior:"smooth"});
}));

$("photoInput").addEventListener("change", async (event)=>{
  const file = event.target.files?.[0];
  if(!file) return;
  if(!file.type.startsWith("image/")) { toast("Selecciona una imagen válida."); return; }
  currentPhoto = file;
  if(currentPhotoUrl) URL.revokeObjectURL(currentPhotoUrl);
  currentPhotoUrl = URL.createObjectURL(file);
  $("photoPreview").src = currentPhotoUrl;
  $("photoPreview").classList.remove("hidden");
  $("readPhotoBtn").classList.remove("hidden");
  $("tipAmount").value = "";
  $("saveBillBtn").disabled = false;
  $("ocrStatus").textContent = "Fotografía lista. Puedes leerla o escribir directamente el valor.";
});
$("readPhotoBtn").addEventListener("click", readPhoto);

async function readPhoto(){
  if(!currentPhoto) return;
  $("readPhotoBtn").disabled = true;
  $("ocrStatus").textContent = "Leyendo factura… esto puede tardar unos segundos.";
  try{
    const result = await Tesseract.recognize(currentPhoto, "spa", {
      logger: m => {
        const progreso = Math.round((m.progress || 0) * 100);
        if (m.status === "loading tesseract core") {
          $("ocrStatus").textContent = "Cargando motor OCR...";
        } else if (m.status === "loading language traineddata") {
          $("ocrStatus").textContent = "Descargando idioma español...";
        } else if (m.status === "initializing api" || m.status === "initializing tesseract") {
          $("ocrStatus").textContent = "Preparando reconocimiento...";
        } else if (m.status === "recognizing text") {
          $("ocrStatus").textContent = `Leyendo factura: ${progreso}%`;
        }
      }
    });
    const text = result.data.text || "";
    const amount = detectTip(text);
    if(amount !== null){
      $("tipAmount").value = amount;
      $("ocrStatus").textContent = `Posible propina detectada: ${money(amount)}. Verifica y corrige si es necesario.`;
    } else {
      $("ocrStatus").textContent = "No pude identificar con seguridad la propina. Escribe el valor manualmente.";
    }
  }catch(e){
    console.error(e); $("ocrStatus").textContent = "No se pudo leer la imagen. Puedes ingresar el valor manualmente.";
  }finally{$("readPhotoBtn").disabled=false;}
}

/* Busca únicamente el importe asociado a la etiqueta "Propina".
   Ignora líneas de total/subtotal y "total sin propina".
   La lectura OCR es orientativa: siempre se confirma manualmente. */
function detectTip(raw){
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const candidates = [];
  const propinaLabel = /\bpropina\b/i;
  const excludedLine = /\b(total|subtotal|sin\s+propina)\b/i;
  const amountPattern = /(?:\$\s*)?\d{1,3}(?:[.,]\d{3})+|(?:\$\s*)?\d{4,}/g;

  for(let i = 0; i < lines.length; i++){
    const line = lines[i];
    if(!propinaLabel.test(line) || excludedLine.test(line)) continue;

    const sameLine = line.match(amountPattern) || [];
    for(const value of sameLine){
      const amount = parseAmount(value);
      if(amount !== null) candidates.push(amount);
    }

    // Si etiqueta e importe están separados, revisar únicamente la línea siguiente.
    if(sameLine.length === 0 && lines[i + 1]){
      const nextLine = lines[i + 1];
      const nextAmounts = nextLine.match(amountPattern) || [];
      const remainder = nextLine.replace(amountPattern, "").replace(/[\s:.-]/g, "");
      if(nextAmounts.length === 1 && remainder === ""){
        const amount = parseAmount(nextAmounts[0]);
        if(amount !== null) candidates.push(amount);
      }
    }
  }

  if(!candidates.length) return null;
  return candidates[0];
}
function parseAmount(s){
  const digits=String(s).replace(/[^\d]/g,"");
  const n=Number(digits);
  return Number.isFinite(n) && n>0 ? n : null;
}

$("billForm").addEventListener("submit",async (e)=>{
  e.preventDefault();
  const amount=Number($("tipAmount").value);
  if(!currentPhoto){toast("Primero toma o selecciona la foto de la factura.");return;}
  if(!Number.isFinite(amount)||amount<0){toast("Ingresa un valor válido.");return;}
  $("saveBillBtn").disabled=true;
  $("saveBillBtn").textContent="Guardando…";
  try{
    const userId=(await ensureSession()).user.id;
    const id=crypto.randomUUID();
    const ext=(currentPhoto.name.split(".").pop()||"jpg").replace(/[^a-z0-9]/gi,"").toLowerCase();
    const path=`${userId}/${id}.${ext}`;
    const {error:uploadError}=await client.storage.from(BUCKET).upload(path,currentPhoto,{contentType:currentPhoto.type,upsert:false});
    if(uploadError) throw uploadError;
    const {error:insertError}=await client.from("tips").insert({
      id, owner_id:userId, amount:Math.round(amount), photo_path:path, created_at:new Date().toISOString()
    });
    if(insertError){
      await client.storage.from(BUCKET).remove([path]);
      throw insertError;
    }
    bills.unshift({id,amount:Math.round(amount),photo_path:path,created_at:new Date().toISOString()});
    render();
    resetBillForm();
    closeDialog("billDialog");
    toast("Factura guardada correctamente.");
  }catch(err){
    console.error(err); toast("No se pudo guardar. Revisa la conexión y la configuración.");
  }finally{
    $("saveBillBtn").disabled=false; $("saveBillBtn").textContent="Confirmar y guardar";
  }
});

function resetBillForm(){
  $("billForm").reset(); $("photoPreview").classList.add("hidden"); $("readPhotoBtn").classList.add("hidden");
  $("ocrStatus").textContent=""; currentPhoto=null;
  if(currentPhotoUrl) URL.revokeObjectURL(currentPhotoUrl);
  currentPhotoUrl=null;
}

async function ensureSession(){
  const {data:{session},error}=await client.auth.getSession();
  if(error) throw error;
  if(session) return session;
  const {data,error:signError}=await client.auth.signInAnonymously();
  if(signError) throw signError;
  return data.session;
}
async function loadBills(){
  const {data,error}=await client.from("tips").select("id,amount,photo_path,created_at").order("created_at",{ascending:false});
  if(error) throw error;
  bills=data||[];
  render();
}
function render(){
  const total=bills.reduce((s,b)=>s+Number(b.amount||0),0);
  $("grandTotal").textContent=money(total);
  $("billCount").textContent=bills.length;
  const list=bills.slice(0,5);
  $("recentList").innerHTML=list.length?list.map(billHTML).join(""):'<div class="empty-state">Todavía no hay facturas registradas.</div>';
  $("recentList").querySelectorAll("[data-id]").forEach(el=>el.addEventListener("click",()=>showDetail(el.dataset.id)));
}
function billHTML(b){
  return `<div class="bill-item" data-id="${escapeHtml(b.id)}"><div><strong>Factura</strong><small>${dateText(b.created_at)}</small></div><span class="bill-value">${money(b.amount)}</span></div>`;
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

async function showHistory(){
  $("historyList").innerHTML=bills.length?bills.map(billHTML).join(""):'<div class="empty-state">No hay registros todavía.</div>';
  $("historyList").querySelectorAll("[data-id]").forEach(el=>el.addEventListener("click",()=>showDetail(el.dataset.id)));
  openDialog("historyDialog");
}
function showDistribution(){
  const total=bills.reduce((s,b)=>s+Number(b.amount||0),0);
  $("distributionTotal").textContent=money(total);
  $("workers").value="";
  $("distributionResult").textContent="Ingresa cuántos meseros van a repartir el 60%.";
  openDialog("distributionDialog");
}

/* Reparte un monto entero en partes iguales. Los pesos sobrantes se asignan
   de uno en uno a las primeras personas para que la suma coincida exactamente. */
function splitEvenly(amount, names){
  const base=Math.floor(amount/names.length);
  const remainder=amount%names.length;
  return names.map((name,index)=>({
    name,
    amount:base+(index<remainder?1:0)
  }));
}

$("workers").addEventListener("input",()=>{
  const n=Math.floor(Number($("workers").value));
  const total=Math.round(bills.reduce((s,b)=>s+Number(b.amount||0),0));

  if(n>0){
    // Distribución general: 60% meseros y 40% cocina.
    const waitersPool=Math.round(total*0.60);
    const kitchenPool=total-waitersPool;

    // Distribución interna de cocina: 70% (28% total) y 30% (12% total).
    const brayanMarioPaulaPool=Math.round(kitchenPool*0.70);
    const kellyAyudantePool=kitchenPool-brayanMarioPaulaPool;

    const waiters=splitEvenly(waitersPool,Array.from({length:n},(_,i)=>`Mesero ${i+1}`));
    const kitchenGroupA=splitEvenly(brayanMarioPaulaPool,["Brayan","Mario","Paula"]);
    const kitchenGroupB=splitEvenly(kellyAyudantePool,["Kelly","Ayudante"]);

    const renderGroup=(title,items,pool)=>`
      <div style="margin-top:12px">
        <strong>${title} — ${money(pool)}</strong>
        ${items.map(person=>`<div style="display:flex;justify-content:space-between;gap:12px;margin-top:5px"><span>${person.name}</span><strong>${money(person.amount)}</strong></div>`).join("")}
      </div>`;

    $("distributionResult").innerHTML=
      `<div><strong>Distribución de ${money(total)}</strong></div>`+
      renderGroup("Meseros (60%)",waiters,waitersPool)+
      renderGroup("Brayan, Mario y Paula (28% del total)",kitchenGroupA,brayanMarioPaulaPool)+
      renderGroup("Kelly y ayudante (12% del total)",kitchenGroupB,kellyAyudantePool);
  } else {
    $("distributionResult").textContent="Ingresa cuántos meseros van a repartir el 60%.";
  }
});
async function showDetail(id){
  const b=bills.find(x=>x.id===id); if(!b)return;
  currentDetail=b;
  let photoMarkup='<p class="helper">La fotografía ya no está disponible.</p>';
  if(b.photo_path){
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(b.photo_path,300);
    if(!error&&data?.signedUrl) photoMarkup=`<img class="detail-photo" src="${data.signedUrl}" alt="Fotografía de factura">`;
  }
  $("detailContent").innerHTML=`<p class="muted">${dateText(b.created_at)}</p><div class="grand-total">${money(b.amount)}</div>${photoMarkup}<button id="deleteBillBtn" class="danger-button">Eliminar este registro</button>`;
  $("deleteBillBtn").addEventListener("click",()=>deleteBill(b));
  closeDialog("historyDialog");
  openDialog("detailDialog");
}
async function deleteBill(b){
  if(!confirm("¿Eliminar este registro y su fotografía?"))return;
  try{
    if(b.photo_path) await client.storage.from(BUCKET).remove([b.photo_path]);
    const {error}=await client.from("tips").delete().eq("id",b.id);
    if(error)throw error;
    bills=bills.filter(x=>x.id!==b.id); closeDialog("detailDialog");render();toast("Registro eliminado.");
  }catch(e){console.error(e);toast("No se pudo eliminar el registro.");}
}

/* La limpieza se ejecuta al abrir la app: fotos con más de 7 días se borran,
   pero los importes e historial permanecen. */
async function cleanupOldPhotos(){
  const cutoff=new Date(Date.now()-7*24*60*60*1000).toISOString();
  const old=bills.filter(b=>b.photo_path && b.created_at<cutoff);
  for(const b of old){
    const {error:storageError}=await client.storage.from(BUCKET).remove([b.photo_path]);
    if(!storageError){
      const {error:updateError}=await client.from("tips").update({photo_path:null}).eq("id",b.id);
      if(!updateError) b.photo_path=null;
    }
  }
}

async function start(){
  if(!configured){$("setupNotice").classList.remove("hidden");setConnection("Falta configuración");return;}
  try{
    await ensureSession();
    await loadBills();
    await cleanupOldPhotos();
    setConnection("Sincronizado",true);
  }catch(e){
    console.error(e);setConnection("Error de conexión");toast("No se pudo conectar con la base de datos.");
  }
}
start();

if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));}
