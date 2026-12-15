import {$,icon} from './ui.js';
export function syncArtwork(){
  const light=document.documentElement.dataset.theme==='light';
  for(const el of document.querySelectorAll('.hero-photo source,.hero-photo img')){
    const attribute=el.tagName==='SOURCE'?'srcset':'src',previous=el.getAttribute(attribute);
    const next=previous.replace(/archive-reader-(night|day)-/,'archive-reader-'+(light?'day':'night')+'-');
    if(previous!==next)el.setAttribute(attribute,next);
  }
}
export function navigation(){
  const toggle=$('#menu-toggle'),menu=$('#mobile-menu'),shade=$('#nav-shade'),mast=$('#mast'),compact=matchMedia('(max-width:879px)');
  function theme(){
    const dark=document.documentElement.dataset.theme==='dark';
    syncArtwork();
    for(const b of document.querySelectorAll('[data-theme-switch]')){
      b.innerHTML=icon(dark?'sun':'moon',18)+(b.classList.contains('mobile-theme')?'<span>'+(dark?'Light appearance':'Dark appearance')+'</span>':'');
      b.ariaLabel=dark?'Switch to light theme':'Switch to dark theme';b.title=b.ariaLabel;
    }
    document.querySelector('meta[name="theme-color"]').content=dark?'#111511':'#f5f2e9';
  }
  for(const b of document.querySelectorAll('[data-theme-switch]'))b.onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('chainframe.theme',t);document.cookie='chainframe_theme='+t+'; Path=/; SameSite=Lax; Max-Age=31536000';}catch{}theme();};
  function close(restore=false){
    if(menu.hidden)return;
    menu.hidden=true;shade.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.ariaLabel='Open navigation menu';mast.classList.remove('menu-open');if(restore)toggle.focus();
  }
  toggle.onclick=()=>{if(!menu.hidden){close(true);return;}menu.hidden=false;shade.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.ariaLabel='Close navigation menu';mast.classList.add('menu-open');};
  menu.addEventListener('click',e=>{if(e.target.closest('a'))close();});shade.onclick=()=>close(true);
  document.addEventListener('keydown',e=>{if(!menu.hidden&&e.key==='Escape'){e.preventDefault();close(true);}});
  document.addEventListener('focusin',e=>{if(!menu.hidden&&!mast.contains(e.target))close();});
  document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!mast.contains(e.target))close();});
  compact.addEventListener('change',()=>close());theme();return close;
}
