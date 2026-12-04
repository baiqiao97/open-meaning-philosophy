(function init(env) {
"use strict";
const {document,location,history,navigator}=env;
const $=x=>document.getElementById(x),form=$("feedback-form"),status=$("feedback-status"),top=$("feedback-top"),manual=$("manual-copy"),submit=$("submit-feedback"),copy=$("copy-draft"),clear=$("clear-draft"),retry=$("retry-feedback"),ds=$("draft-status");
const key="omp.feedback.draft.v2",receiptKey="omp.feedback.receipt.v2",fields=["kind","version","subject","content-text","credit","submission-kind","source-page","source-section"],controls=fields.map($),consents=[$("public-consent"),$("license-consent")];
let busy=false,storageOK=true,attempt=null,loadedRaw=null,conflict=false;
const plain=s=>s.replace(/[\r\n]+/g," ").trim(), values=()=>Object.fromEntries(fields.map(k=>[k,$(k).value])), fp=v=>JSON.stringify(fields.map(k=>v[k]||"")), has=v=>Boolean(v.kind||v.subject||v["content-text"]||v.credit);
function draftSay(s,warn=false){ds.textContent=s;ds.dataset.warning=String(warn)}
function say(state,s,focus=false){for(const e of [status,top]){e.dataset.state=state;e.textContent=s}retry.hidden=!["error","unknown"].includes(state);retry.disabled=busy;if(focus){try{status.focus({preventScroll:true});status.scrollIntoView({block:"nearest"})}catch(e){}}}
function get(k){try{return env.localStorage.getItem(k)}catch(e){storageOK=false;return null}}
function put(k,v){try{env.localStorage.setItem(k,v);return true}catch(e){storageOK=false;draftSay("本地存储不可用或已满，请复制草稿，关闭页面可能丢失内容。",true);return false}}
function remove(k){try{env.localStorage.removeItem(k);return true}catch(e){storageOK=false;return false}}
function save(){const v=values();if(attempt&&attempt.fp!==fp(v))attempt=null;if(!storageOK){draftSay("无法本地缓存，请复制草稿。",true);return false}if(conflict||get(key)!==loadedRaw){conflict=true;draftSay("其他标签页修改了草稿，未覆盖其内容；请复制当前草稿。",true);return false}if(!has(v)){if(remove(key)){loadedRaw=null;draftSay("暂无本地草稿");return true}return false}const r={v,attempt,updated:Date.now()},raw=JSON.stringify(r);if(put(key,raw)){loadedRaw=raw;draftSay("本地草稿已保存 · "+new Date(r.updated).toLocaleTimeString("zh-CN",{hour12:false}));return true}return false}
function fill(v){for(const k of fields){if(typeof v[k]==="string")$(k).value=v[k]}for(const c of consents)c.checked=false}
function reset(){form.reset();$("submission-kind").value="reader_contribution";$("source-page").value="";$("source-section").value="";manual.value="";manual.hidden=true}
function validate(){if(!form.reportValidity()||!consents.every(c=>c.checked)){say("error","请填写必填项并确认两项授权。");return false}if(!plain($("subject").value)||!$("content-text").value.trim()){say("error","题目和正文不能只含空白。",true);return false}return true}
function draftText(){return ["投稿类型："+$("kind").value,"理论版本："+$("version").value,"题目："+plain($("subject").value),"署名："+(plain($("credit").value)||"匿名读者"),"","具体内容：",$("content-text").value,"","公开整理授权："+(consents[0].checked?"已同意":"未同意"),"原创内容许可："+(consents[1].checked?"CC BY-SA 4.0（已同意）":"未同意")].join("\n")}
copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(draftText());draftSay("已复制草稿；不改变提交状态。")}catch(e){manual.hidden=false;manual.value=draftText();manual.focus();manual.select();draftSay("请手动复制下方草稿。",true)}});
clear.addEventListener("click",()=>{if(busy||!env.confirm("清空本页输入及本地草稿？不删除已提交的投稿或阅读页私密笔记。"))return;if(conflict||get(key)!==loadedRaw){draftSay("其他标签页有较新的草稿，未删除。请刷新后处理。",true);return}if(!remove(key)){draftSay("无法删除本地草稿，请检查浏览器存储。",true);return}loadedRaw=null;attempt=null;reset();draftSay("本地草稿已清除。");say("idle","尚未提交。")});
function lock(on){busy=on;for(const c of [...controls,...consents])c.disabled=on;for(const c of [submit,copy,clear,retry])c.disabled=on;submit.textContent=on?"正在提交…":"提交投稿 ↗";if(on)form.setAttribute("aria-busy","true");else form.removeAttribute("aria-busy")}
const sleep=ms=>new Promise(r=>env.setTimeout(r,ms));
function retrySeconds(r){const v=r.headers.get("Retry-After");if(!v)return null;const n=/^\d+$/.test(v)?Number(v):Math.ceil((Date.parse(v)-Date.now())/1000);return Number.isFinite(n)&&n>=0&&n<=15?Math.max(1,n):null}
async function send(){
if(busy||!validate())return;
const v=values(),fingerprint=fp(v);
if(attempt?.state==="unknown"&&attempt.fp===fingerprint&&!env.confirm("上次结果不明确，服务器可能已收到。再次提交可能重复。是否仍要重试？"))return;
if(navigator.onLine===false){save();say("error","设备当前离线，未发送。草稿仍保留；联网后点击重新尝试。",true);return}
if(!attempt||attempt.fp!==fingerprint)attempt={fp:fingerprint,id:env.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2),state:"ready"};
const data=new env.FormData(form);data.set("submission_title",plain(v.subject));data.set("message",v["content-text"].trim());data.set("nickname",plain(v.credit)||"匿名读者");data.set("submission_id",attempt.id);if(!v["source-page"])data.delete("source_page");if(!v["source-section"])data.delete("source_section");
attempt.state="unknown";save();const rid=attempt.id;lock(true);
try{
for(let i=1;i<=2;i++){
say("sending",`正在提交（第 ${i} 次尝试，最多 2 次）… 请勿关闭页面。`,i===1);
const ctrl=new env.AbortController(),timer=env.setTimeout(()=>ctrl.abort(),20000);let r,payload;
try{r=await env.fetch(form.action,{method:"POST",body:data,headers:{Accept:"application/json"},signal:ctrl.signal,credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});try{payload=await r.json()}catch(e){}}
catch(e){attempt.state="unknown";save();say("unknown",e.name==="AbortError"?"提交超时，无法确认是否已收到。草稿仍保留；不会自动重发。":"网络异常或接口不可达，无法确认是否送达。草稿仍保留；确认后可手动重试。",true);return}
finally{env.clearTimeout(timer)}
if(r.ok&&payload?.ok===true){
if(!conflict&&get(key)===loadedRaw){if(remove(key)){loadedRaw=null;draftSay("投稿成功，本地草稿已清除。")}else draftSay("投稿已成功，但草稿无法清除，请手动清理浏览器存储。",true)}else draftSay("投稿成功；其他标签页的新草稿未删除。",true);
put(receiptKey,JSON.stringify({id:rid,at:Date.now()}));attempt=null;reset();say("success","✓ 投稿成功！服务器已确认接收。投稿编号："+rid+"。原私密笔记不受影响。",true);return
}
if(r.status===429){attempt.state="rejected";save();const sec=retrySeconds(r);if(i===1&&sec!==null){for(let n=sec;n>0;n--){say("sending",`第 1 次遭服务器限流拒绝；${n} 秒后自动进行第 2 次尝试。`);await sleep(1000)}if(navigator.onLine===false){say("error","等待重试时已离线，未再发送。草稿仍保留。",true);return}attempt.state="unknown";save();continue}say("error","服务限流或额度不足，已停止重试。草稿仍保留，请稍后手动重试。",true);return}
if(r.status>=400&&r.status<500&&r.status!==408){attempt.state="rejected";save();say("error",`服务器拒绝投稿（HTTP ${r.status}）。草稿仍保留，请检查内容或稍后重试。`,true);return}
attempt.state="unknown";save();say("unknown",`服务未明确确认成功（HTTP ${r.status}）。草稿仍保留；不会自动重发。`,true);return
}
}finally{lock(false)}
}
form.addEventListener("submit",e=>{e.preventDefault();send()});retry.addEventListener("click",send);
for(const c of controls){for(const n of ["input","change"])c.addEventListener(n,()=>{if(!busy){save();if(status.dataset.state==="success")say("idle","正在填写新投稿。")}})}
form.addEventListener("invalid",()=>{if(!busy)say("error","请补全必填字段及两项授权。")},true);
env.addEventListener("pagehide",()=>{if(!busy&&has(values()))save()});
env.addEventListener("storage",e=>{if(e.key===key&&e.newValue!==loadedRaw){conflict=true;draftSay("其他标签页已修改草稿，当前页面不会覆盖其内容。请复制草稿后刷新。",true)}});
env.addEventListener("online",()=>{if(!busy)draftSay("网络已恢复；不会自动发送，请自行提交。")});
env.addEventListener("offline",()=>{if(!busy&&status.dataset.state!=="unknown")say("error","设备离线，请联网后手动提交。")});
loadedRaw=get(key);if(loadedRaw){try{const r=JSON.parse(loadedRaw);if(!r?.v)throw Error("invalid");fill(r.v);attempt=r.attempt||null;draftSay("已恢复本地草稿，请重新确认两项授权。");if(attempt?.state==="unknown")say("unknown","已恢复上次提交结果不明确的草稿。重试前请确认，避免重复。");else say("idle","已恢复草稿，尚未发送新投稿。")}catch(e){conflict=true;draftSay("旧草稿无法解析，未覆盖。请复制输入内容。",true);say("idle","旧草稿无法恢复。")}}
else{draftSay(storageOK?"暂无本地草稿":"本地存储不可用，请及时复制内容。",!storageOK);let r=null;try{r=JSON.parse(get(receiptKey)||"null")}catch(e){}if(r?.id)say("success","上次投稿已确认成功。投稿编号："+r.id+"。可填写新投稿。");else say("idle","填写后点击提交，不会自动发送。")}
if(/(?:^\?|&)note=1(?:&|$)/.test(location.search)){try{const k="omp.public-note-handoff",raw=env.sessionStorage.getItem(k);if(raw){const n=JSON.parse(raw);if(n&&typeof n.text==="string"){if(!has(values())||env.confirm("已有未提交草稿。是否用选中的阅读笔记替换？原阅读笔记仍保存在本地；如需保留当前草稿请取消并复制。")){attempt=null;fill({kind:"阅读札记",version:(["v1.html","about-departure.html","about-effort.html","letter-to-refined-egoists.html"].includes(n.page))?"V1.0 出走与意义重建":n.page==="v2.html"?"V2.0 意义保全与主体性生成":"不限 / 共同内核",subject:("阅读札记："+n.title).slice(0,90),"content-text":("阅读位置："+n.title+" / "+n.section+"\n"+(n.quote?"原文摘录："+n.quote+"\n":"")+"\n我的想法：\n"+n.text),credit:"","submission-kind":"reading_note","source-page":String(n.page||"").slice(0,80),"source-section":String(n.anchor||"").slice(0,80)});save();say("idle","已带入主动选择的单条笔记，尚未发送。")}}env.sessionStorage.removeItem(k)}history.replaceState(null,"",location.pathname)}catch(e){draftSay("无法带入阅读笔记，请从阅读页复制。",true)}}
for(const c of [submit,copy,clear,retry])c.disabled=false;
})(window);
