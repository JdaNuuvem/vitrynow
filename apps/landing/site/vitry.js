// Vitry • apresentação local. Nenhuma inscrição, pedido ou dado do formulário é transmitido.
import {createReceipt} from './recibo.js';

const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
const clamp = n => Math.max(0,Math.min(1,n));
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const icon = name => '<svg class="v-icon" aria-hidden="true"><use href="#'+name+'"/></svg>';
const money = (value, digits=2)=>value.toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:digits,maximumFractionDigits:digits});
const nav=$('#nav'), navButton=$('.toggle'), hero=$('.hero'), journey=$('.journey');
const scenes=[
  {name:'Hamburgueria',article:'Sua',id:'042',item:'Smash bacon',note:'Sem cebola',price:'34,90',kind:'Retirada',time:'19:42'},
  {name:'Restaurante',article:'Seu',id:'053',item:'Massa da casa',note:'Queijo à parte',price:'42,00',kind:'Mesa 06',time:'20:04'},
  {name:'Açaíteria',article:'Sua',id:'065',item:'Açaí com frutas',note:'Granola extra',price:'22,90',kind:'Delivery',time:'16:23'},
  {name:'Sorveteria',article:'Sua',id:'078',item:'Taça de gelato',note:'Mais pistache',price:'26,50',kind:'Mesa 04',time:'15:38'},
  {name:'Bar',article:'Seu',id:'092',item:'Caipirinha',note:'Pouco açúcar',price:'24,00',kind:'Mesa 12',time:'21:16'},
];
function menu(open){
  nav.classList.toggle('open',open);
  navButton.setAttribute('aria-label',open?'Fechar menu':'Abrir menu');
  navButton.setAttribute('aria-expanded',String(open));
}
navButton.addEventListener('click',()=>menu(!nav.classList.contains('open')));
document.addEventListener('click',e=>{if(!nav.contains(e.target)||e.target.closest('a'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav.classList.contains('open')){menu(false);navButton.focus()}});
document.addEventListener('focusin',e=>{if(!nav.contains(e.target))menu(false)});
matchMedia('(min-width:981px)').addEventListener('change',()=>menu(false));
const sections=$$('#links a').map(link=>({link,section:$(link.hash)}));
const photos=$$('.photo'), choices=$$('.types button'), pause=$('.play-toggle'), timer=$('.timer circle');
const business=$('.business'),orderCard=$('.notification'),index=$('.index');
const receiptHost=$('#recibo'), caption=$('.caption'),hint=$('.journey-note'),backText=$('.behind');
let receipt, receiptOrder=-1;
let current=0,auto=!reduce.matches,elapsed=0,last=0,raf=0,pausedOnHover=false,drag=null;
const interval=7100;
const ease='cubic-bezier(.22,1,.36,1)';
function animate(el,frames,duration=720){
  if(!reduce.matches&&el.animate){
    el.getAnimations().filter(anim=>!(anim instanceof CSSAnimation)).forEach(a=>a.cancel());
    el.animate(frames,{duration,easing:ease});
  }
}
function switchText(n){
  const data=scenes[n];
  business.replaceChildren(data.article+' ',document.createElement('b'));
  business.lastElementChild.textContent=data.name.toLocaleLowerCase('pt-BR')+',';
  $('#order-id').textContent='Pedido #'+data.id;
  $('#order-time').textContent=data.kind+' · '+data.time.replace(':','h');
  $('#order-item').textContent=data.item;
  $('#order-note').textContent=data.note;
  $('#order-price').textContent='R$ '+data.price;
  $('#detail').textContent=data.note.toLocaleLowerCase('pt-BR')+'?';
  index.dataset.type=data.name;
  $('b',index).textContent=String(n+1).padStart(2,'0');
  animate(business,[{opacity:0,transform:'translateY(107%) rotate(2deg)'},{opacity:1,transform:'translateY(0)'}],880);
  animate(orderCard,[{opacity:0,transform:'translateY(26px) rotate(3deg) scale(.95)'},{opacity:1,transform:'none'}],960);
}
function changeTo(i){
  elapsed=0;
  const next=(i+scenes.length)%scenes.length;
  if(next!==current){
    const previous=current;
    current=next;
    photos.forEach((el,k)=>{
      el.classList.toggle('leaving',k===previous);
      el.classList.toggle('current',k===current);
    });
    choices.forEach((el,k)=>el.setAttribute('aria-pressed',String(k===current)));
    switchText(current);
  }
  schedule();
}
function setAuto(value){
  auto=!!value;
  pause.setAttribute('aria-label',auto?'Pausar carrossel':'Reproduzir carrossel');
  $('use',pause).setAttribute('href',auto?'#pause':'#play');
  $('.scene').classList.toggle('paused',!auto);
  schedule();
}
choices.forEach((el,n)=>el.addEventListener('click',()=>changeTo(n)));
$('.prev').addEventListener('click',()=>changeTo(current-1));
$('.next').addEventListener('click',()=>changeTo(current+1));
pause.addEventListener('click',()=>setAuto(!auto));
for(const el of [$('.types'),orderCard]){
  el.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse') pausedOnHover=true});
  el.addEventListener('pointerleave',()=>{pausedOnHover=false;schedule()});
}
hero.addEventListener('touchstart',e=>{
  if(e.touches.length===1&&!e.target.closest('a,button'))drag=[e.touches[0].clientX,e.touches[0].clientY];
},{passive:true});
hero.addEventListener('touchend',e=>{
  if(!drag)return;
  const d=e.changedTouches[0],dx=d.clientX-drag[0],dy=d.clientY-drag[1];drag=null;
  if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.4)changeTo(current+(dx<0?1:-1));
},{passive:true});
hero.addEventListener('touchcancel',()=>drag=null);
const glow=$('.hero-glow'),copy=$('.hero-copy'),float=$('.floating'),stack=$('.photo-stack');
let mx=0,my=0,dx=0,dy=0;
hero.addEventListener('pointermove',e=>{
  if(reduce.matches||e.pointerType!=='mouse')return;
  mx=e.clientX/innerWidth-.5;my=e.clientY/innerHeight-.5;schedule();
},{passive:true});
hero.addEventListener('pointerleave',()=>{mx=my=0;schedule()});

// Profundidade, flutuação e giro sincronizados com a rolagem, como no Ferrolt.
const samples=[
  [.055,.24,.95,-12],[.217,.61,.8,9],[.015,.83,1.32,-7],[.305,.09,.64,12],[.164,.40,.57,-4],
  [.943,.75,.93,11],[.777,.38,.85,-7],[.995,.23,1.3,9],[.687,.78,.7,3],[.866,.12,.58,-16],
];
const posters=$$('.fly');
let eased=-1,lastOrderTime=0;
function paperFrame(raw,t,dt){
  const reduced=reduce.matches;
  if(!receipt)receipt=createReceipt(receiptHost);
  if(receiptOrder!==current){receipt.setOrder(scenes[current]);receiptOrder=current}
  if(eased<0||reduced)eased=reduced?1:raw;
  else eased+=(raw-eased)*(1-Math.exp(-dt/130));
  if(Math.abs(eased-raw)<.0006&&!reduced)eased=raw;
  const p=eased, nextTime=reduced?0:t/1000;
  const textProgress=1-Math.pow(1-clamp((p-.68)/.29),3);
  const show=clamp((p-.085)/.26), small=innerWidth<730;
  for(let i=0;i<posters.length;i++){
    const [x,y,size,angle]=samples[i],e=posters[i];
    const nx=small ? .5+(x-.5)*1.23 : .5+(x-.5)*(1+textProgress*.15);
    const xx=nx*100+Math.sin(nextTime*.34+2*i)*.35;
    const yy=(y+(.5-p)*size*.61)*100+Math.cos(nextTime*.35+i)*.7;
    const fade=(size<.72 ? .46 : size<1 ? .83 : .97)*(small ? .6 : 1);
    e.style.opacity=show*fade*(1-(small ? .79 : .48)*textProgress);
    e.style.transform='translate3d('+xx+'vw,'+yy+'svh,0) translate(-50%,-50%) rotate('+angle+'deg) scale('+size+')';
  }
  backText.style.transform='translate3d('+(p-.5)*-14+'vw,'+(-10*textProgress)+'%,0)';
  caption.style.opacity=textProgress;
  caption.style.transform='translateY('+(1-textProgress)*33+'px)';
  caption.style.filter=textProgress===1?'none':'blur('+(1-textProgress)*8+'px)';
  caption.inert=textProgress<.4;
  hint.style.opacity=reduced?0:1-clamp((p-.38)/.14);
  receipt.render(p,nextTime);
}
const endPhoto=$('.last-photo'),lastBlock=$('.last');
function schedule(){if(!raf&&!document.hidden)raf=requestAnimationFrame(loop)}
function loop(t){
  raf=0;
  const dt=last?Math.min(65,t-last):17;last=t;
  const motion=!reduce.matches,top=scrollY,h=innerHeight;
  const hr=hero.getBoundingClientRect(),r=journey.getBoundingClientRect(),foot=lastBlock.getBoundingClientRect();
  const track=clamp(top/hr.height);
  let more=false;
  if(hr.bottom>=0){
    const canPlay=auto&&!pausedOnHover&&!drag&&track<.24&&!document.querySelector('dialog[open]')&&!nav.classList.contains('open');
    if(canPlay){
      elapsed+=dt;
      if(elapsed>=interval)changeTo(current+1);
      more=true;
    }
    timer.style.strokeDashoffset=132*(1-elapsed/interval);
    dx+=(mx-dx)*.075;dy+=(my-dy)*.075;
    if(Math.abs(mx-dx)+Math.abs(my-dy)>.001)more=true;
    glow.style.setProperty('--px',(dx+.5)*100+'%');glow.style.setProperty('--py',(dy+.5)*100+'%');
    stack.style.transform=motion?'translate3d('+dx*-14+'px,'+(track*hr.height*.28-dy*11)+'px,0)':'none';
    copy.style.transform=motion?'translateY('+(track*-37)+'px)':'none';
    float.style.transform=motion?'translate3d('+dx*12+'px,'+(-track*hr.height*.28+dy*7+Math.sin(t/1130)*3)+'px,0) rotate('+(-5*track)+'deg)':'none';
    orderCard.style.setProperty('--ry',dx*5+'deg');orderCard.style.setProperty('--rx',dy*-6+'deg');
    if(motion&&auto)more=true;
  }
  if(r.top<h-1&&r.bottom>0){
    const p=clamp((h*.30-r.top)/Math.max(r.height-h*.70,1));
    if(!motion)eased=1;
    if(!motion||Math.abs(eased-p)>.0006||t-lastOrderTime>30||!receipt||receiptOrder!==current){
      paperFrame(p,t,dt);lastOrderTime=t;
    }
    if(motion)more=true;
  }else if(motion)eased=-1;
  if(foot.top<h+50&&foot.bottom>-50)endPhoto.style.transform=motion?'translateY('+(foot.top+foot.height/2-h/2)*.14+'px)':'none';
  nav.classList.toggle('scrolled',top>32);
  for(const {link,section} of sections){
    const bounds=section.getBoundingClientRect();
    if(bounds.top<=h*.36&&bounds.bottom>h*.36){if(!link.hasAttribute('aria-current'))link.setAttribute('aria-current','location')}
    else link.removeAttribute('aria-current');
  }
  if(more)schedule();else last=0;
}
window.addEventListener('scroll',schedule,{passive:true});
window.addEventListener('resize',schedule);
document.addEventListener('visibilitychange',()=>{last=0;schedule()});
reduce.addEventListener('change',()=>{eased=-1;setAuto(!reduce.matches)});
hero.classList.add('in');
index.dataset.type=scenes[0].name;
setAuto(auto);
animate(orderCard,[{opacity:0,transform:'translateY(37px) rotate(4deg)'},{opacity:1,transform:'none'}],1300);

// Interação com telas de demonstração isoladas da loja real.
const options=$$('[data-feature]'),mock=$('.showcase'),preview=$('#demo'),screen=$('#screen');
const demoNames={menu:'Abrir o cardápio',reels:'Explorar os Reels',painel:'Explorar o painel'};
function selectFeature(button){
  const key=button.dataset.feature;
  for(const b of options){
    b.setAttribute('aria-expanded',String(b===button));
    b.parentElement.classList.toggle('picked',b===button);
    $('#'+b.getAttribute('aria-controls')).hidden=b!==button;
  }
  mock.dataset.screen=key;
  $('.screen-desktop').setAttribute('aria-hidden',String(key!=='painel'));
  $$('.screen-phone img').forEach((img,i)=>img.setAttribute('aria-hidden',String(key!==['menu','reels'][i])));
  $('.try span').textContent=demoNames[key];
  for(const b of $$('.expand,.try'))b.dataset.demo=key==='menu'?'cardapio':key;
}
options.forEach(b=>b.addEventListener('click',()=>selectFeature(b)));
selectFeature(options[0]);
function launchDialog(el){
  if(!el.open)el.showModal();
  schedule();
}
function openDemo(which){
  const key=which==='reels'?'cardapio':which;
  $('.demo-note').textContent=which==='video'?'Pedido ilustrativo da hamburgueria Brasa.':'Jaloul · Nova Iguaçu. Vendas simuladas. Nenhum pedido é enviado.';
  for(const b of $$('.demo-nav button'))b.setAttribute('aria-pressed',String(b.dataset.view===which));
  screen.replaceChildren();
  if(key==='video'){
    const film=document.createElement('video');
    film.src='assets/pedido.mp4';film.controls=true;film.playsInline=true;
    film.setAttribute('aria-label','Demonstração de um pedido na Vitry');
    screen.append(film);
    film.play().catch(()=>{});
  }else{
    const frame=document.createElement('iframe');
    frame.title=which==='reels'?'Demonstração dos Reels':key==='painel'?'Demonstração do painel':'Demonstração do cardápio';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    if(key==='cardapio')frame.className='mobile-demo';
    frame.inert=true;
    const splash=document.createElement('div');
    splash.className='demo-loading';
    splash.setAttribute('role','status');
    splash.textContent='Abrindo '+({reels:'os Reels',cardapio:'o cardápio',painel:'o painel'})[which]+'…';
    screen.append(splash);
    let watch;
    const deadline=setTimeout(()=>{
      watch?.disconnect();
      if(!frame.isConnected)return;
      const retry=document.createElement('button');
      retry.className='cta ivory';
      retry.textContent='Tentar abrir de novo';
      retry.onclick=()=>openDemo(which);
      splash.replaceChildren(retry);
    },15000);
    frame.addEventListener('load',()=>{
      const doc=frame.contentDocument;
      if(!doc||!frame.isConnected)return;
      doc.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!doc.querySelector('[role="dialog"],dialog[open]'))preview.close();
      });
      let requested=false;
      const ready=()=>{
        if(which==='reels'){
          if(!doc.querySelector('.reels-menu__list-btn')){
            const button=doc.querySelector('button.reels-menu-return');
            if(button&&!requested){requested=true;button.click()}
            return;
          }
        }else if(!doc.querySelector(key==='painel'?'.inicio-revenue__value strong':'.jaloul-campanhas')&&!doc.body.innerText.includes(key==='painel'?'Faturamento':'Jaloul')){
          return;
        }
        watch.disconnect();
        clearTimeout(deadline);
        splash.remove();
        frame.inert=false;
      };
      watch=new MutationObserver(ready);
      watch.observe(doc.body,{childList:true,subtree:true,characterData:true});
      ready();
    },{once:true});
    frame.src='demo/'+key+'.html'+(which==='reels'?'?reels=1':which==='painel'?'?periodo=hoje':'');
    screen.append(frame);
  }
  launchDialog(preview);
}
$$('[data-demo]').forEach(b=>b.addEventListener('click',()=>openDemo(b.dataset.demo)));
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>openDemo(b.dataset.view)));
for(const dialog of $$('dialog')){
  $('.close',dialog).addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const box=dialog.getBoundingClientRect();
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dialog.close();
  });
  dialog.addEventListener('close',schedule);
}
preview.addEventListener('close',()=>screen.replaceChildren());
$('#how-much').addEventListener('click',()=>launchDialog($('#loss')));
function recalc(){
  const grams=$('#grams').valueAsNumber,price=$('#kilo').valueAsNumber,total=grams*price/1000;
  $('#cost').textContent=Number.isFinite(total)&&grams>=0&&price>=0?money(total):'—';
}
for(const field of $$('#loss input'))field.addEventListener('input',recalc);

// Cenários do kit comercial. A comissão só se realiza com os recebimentos.
const scenarios=[{name:'Básico',setup:500,fee:180},{name:'Premium',setup:800,fee:250}];
const range=$('#sales');
function calculate(plan){
  for(const b of $$('[data-plan]'))b.setAttribute('aria-pressed',String(Number(b.dataset.plan)===plan));
  const {setup,fee}=scenarios[plan];
  const sales=Number(range.value),stores=sales*4;
  const initial=stores*setup*.30,monthly=stores*fee*.05;
  $('#count').textContent=sales+(sales===1?' venda':' vendas')+' por semana';
  range.setAttribute('aria-valuetext',$('#count').textContent);
  range.style.setProperty('--amount',(sales-1)/9*100+'%');
  $('#stores-count').textContent=stores+' lojas';
  $('#setup-total').textContent=money(initial);
  $('#monthly-total').textContent=money(monthly);
  $('#earned').textContent=money(initial+monthly,0);
  $('#assumption').textContent='Exemplo com implantação de '+money(setup,0)+' e mensalidade de '+money(fee,0)+' por loja, ambas recebidas no período. Os valores variam. Não há renda garantida.';
}
range.addEventListener('input',()=>calculate(Number($('[data-plan][aria-pressed=true]').dataset.plan)));
$$('[data-plan]').forEach(b=>b.addEventListener('click',()=>calculate(Number(b.dataset.plan))));
calculate(1);
for(const li of $$('.prices li'))li.insertAdjacentHTML('afterbegin',icon('check'));

// Prévia do formulário. A integração de parceiros será feita no backend.
const invite=$('#invite'), lead=$('#lead'),thanks=$('#thanks');
const storeFields=$('.store-fields',lead);
function showRequest(isQuote,plan=''){
  menu(false);
  storeFields.hidden=!isQuote;
  for(const el of [lead.elements.loja,lead.elements.plano])el.disabled=!isQuote;
  lead.elements.loja.required=isQuote;
  lead.elements.plano.value=plan;
  $('#invite-title').textContent=isQuote?'Peça sua cotação':'Quero ser parceiro';
  $('#lead>p').textContent=isQuote?'Conte um pouco sobre a sua loja para a equipe da Vitry montar a proposta.':'Conte onde você atua para solicitar seu convite.';
  $('#thanks p').textContent=isQuote?'Sua cotação foi simulada. Nenhuma solicitação foi enviada à equipe comercial.':'Esta é uma prévia da solicitação de convite. Nenhum dado foi enviado à equipe de parceiros.';
  launchDialog(invite);
}
$('#apply').addEventListener('click',()=>showRequest(false));
$$('[data-quote]').forEach(button=>button.addEventListener('click',()=>showRequest(true,button.dataset.quote)));
for(const field of $$('input',lead))field.addEventListener('input',()=>field.setCustomValidity(''));
lead.addEventListener('submit',e=>{
  e.preventDefault();
  const phone=lead.elements.whatsapp;
  const digits=phone.value.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'');
  if(!/^[1-9]\d{9,10}$/.test(digits))phone.setCustomValidity('Confira o número e o DDD.');
  for(const field of $$("input[type=text]:enabled",lead)){
    if(field.value.trim().length<2)field.setCustomValidity('Complete este campo.');
  }
  if(!lead.reportValidity())return;
  lead.hidden=true;thanks.hidden=false;$('#again').focus();
});
function restoreLead(){lead.hidden=false;thanks.hidden=true}
$('#again').addEventListener('click',()=>{restoreLead();lead.elements.nome.focus()});
invite.addEventListener('close',()=>{lead.reset();restoreLead();for(const field of $$('input',lead))field.setCustomValidity('')});

const reveals=$$('.feature-copy,.showcase,.case-copy,.case-art,.case-action,.waste-inner>div:first-child,.plan-intro,.prices article,.partner-inner>div:first-child,.estimate,.questions .question-grid>div,.last>.wrap');
const enter=new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(entry.isIntersecting){
      animate(entry.target,[{opacity:.05,transform:'translateY(34px)'},{opacity:1,transform:'translateY(0)'}],840);
      enter.unobserve(entry.target);
    }
  }
},{threshold:.08});
reveals.forEach(el=>enter.observe(el));

// Peças originais de campanha, reunidas por tema.
const portfolio=[
 ['post-10','Victor Sampaio, comunicação da Vitry'],
 ['post-11','João Rodrigues, produto e tecnologia'],
 ['post-12','Sem cebola. A observação chega à cozinha.'],
 ['post-13','Como é pedir na sua casa?'],
 ['post-1','O cardápio da Jaloul de Nova Iguaçu na Vitry'],
 ['post-2','Vai um ovo extra?'],
 ['post-3','O pedido chegou. E agora?'],
 ['post-6','Você cuida do balcão e ainda faz a compra?'],
 ['post-7','No seu cardápio, quem manda é a casa.'],
 ['post-8','Já saiu pra entrega?'],
 ['post-9','O que saiu no último sábado?'],
 ['post-4','Quanto custa o que sua cozinha joga fora?'],
 ['post-5','O custo de 300 gramas de tomate, em um exemplo de pesagem'],
 ['banner-operacao','Quanto custou o descarte desta semana?'],
 ['banner-compra','Antes de repetir o pedido, confira quanto se perdeu na última compra.']
];
const campaign=[
  ['cartaz-crepe','Crepe especial da casa · Cartaz'],
  ['cartaz-pistache','Pausa de pistache · Cartaz'],
  ['jaloul/banner-crepe','Crepe especial da casa · Banner'],
  ['jaloul/banner-pistache','Pausa de pistache · Banner']
];
const formats=$$('.formats button'),sheets=$$('.case-sheet');
formats.forEach((button,i)=>button.addEventListener('click',()=>{
  if(!sheets[i].hidden)return;
  formats.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  sheets.forEach((el,j)=>el.hidden=i!==j);
  $$('button',sheets[i]).forEach((card,j)=>{
    animate(card,[{opacity:0,translate:(j?'-5%':'6%')+' 10%',rotate:j?'-8deg':'8deg'},{opacity:1,translate:'0 0',rotate:'0deg'}],650+j*120);
  });
}));
let story=0,album=portfolio;
const gallery=$('#gallery');
function selectStory(n){
  story=(n+album.length)%album.length;
  const [file,description]=album[story];
  const art=$('.story-stage img');
  art.src='assets/'+file+'.webp';
  art.alt=description;
  $('#story-label').textContent=(story+1)+' / '+album.length+' · '+description;
  animate(art,[{opacity:.1,transform:'translateY(10px) scale(.985)'},{opacity:1,transform:'none'}],420);
}
function openGallery(collection,start=0){
  album=collection;
  $('#story-title').textContent=collection===campaign?'Campanhas da Jaloul':'Conheça a Vitry';
  selectStory(start);
  launchDialog(gallery);
}
$('#stories').addEventListener('click',()=>openGallery(portfolio));
$$('[data-art]').forEach(b=>b.addEventListener('click',()=>openGallery(campaign,Number(b.dataset.art))));
$('#previous').addEventListener('click',()=>selectStory(story-1));
$('#following').addEventListener('click',()=>selectStory(story+1));
gallery.addEventListener('keydown',event=>{
  if(event.key==='ArrowRight')selectStory(story+1);
  if(event.key==='ArrowLeft')selectStory(story-1);
});
