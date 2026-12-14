const $=id=>document.getElementById(id);
const messages=$('messages'),input=$('chatInput'),send=$('sendBtn');
const sidebar=$('sidebar'),modelBtn=$('modelBtn'),modelPopup=$('modelPopup');
const statusBar=$('statusBar'),footerModel=$('footerModel'),levelLabel=$('levelLabel');
let chatType='ai',chatLevel='low',locked=false,msgs=[];
const levels=['low','high','max'];

$('sidebarToggle').onclick=()=>sidebar.classList.toggle('open');
$('settingsBtn').onclick=()=>$('settingsOverlay').style.display='flex';
$('closeSettings').onclick=()=>$('settingsOverlay').style.display='none';
$('winClose').onclick=()=>window.close();

modelBtn.onclick=()=>{if(!locked)modelPopup.style.display=modelPopup.style.display==='none'?'block':'none'};
modelPopup.querySelectorAll('.popup-opt').forEach(o=>o.onclick=()=>{if(!locked){chatType=o.dataset.type;updateLabel();modelPopup.style.display='none'}});
$('levelSlider').oninput=e=>{if(!locked){chatLevel=levels[e.target.value];levelLabel.textContent=chatLevel.charAt(0).toUpperCase()+chatLevel.slice(1);updateLabel()}};
document.onclick=e=>{if(!modelBtn.contains(e.target)&&!modelPopup.contains(e.target))modelPopup.style.display='none'};

function updateLabel(){const l=(chatType==='dev'?'Dev AI':'AI')+' · '+chatLevel.charAt(0).toUpperCase()+chatLevel.slice(1);modelBtn.textContent=l;footerModel.textContent=l}
function addMsg(text,user){const d=document.createElement('div');d.className='msg '+(user?'user':'ai');d.innerHTML='<div class="bubble">'+text.replace(/</g,'<')+'</div>';messages.appendChild(d);messages.scrollTop=messages.scrollHeight;msgs.push({text,user})}

async function sendMsg(){
  const t=input.value.trim();if(!t)return;input.value='';addMsg(t,true);locked=true;modelBtn.style.opacity='.6';
  statusBar.style.display='block';statusBar.textContent='Готовлю ответ...';
  try{const m=chatType==='dev'?'askDevAI':'askAI';const r=await window.api[m](t);addMsg(r.result||r.error||'Ошибка',false)}
  catch(e){addMsg('Ошибка: '+e.message,false)}
  statusBar.style.display='none';
}
send.onclick=sendMsg;input.onkeydown=e=>{if(e.key==='Enter')sendMsg()};
$('newChatBtn').onclick=()=>{msgs=[];messages.innerHTML='';locked=false;modelBtn.style.opacity='1';sidebar.classList.remove('open')};
