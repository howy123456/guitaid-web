// Presentation only. Read the existing account profile after sign-in and after editing.
(()=>{
  const caption=document.querySelector('#chatHome .chat-title small');
  const original=caption.textContent;
  function greet(){
    if(document.body.classList.contains('locked'))return;
    try{
      const name=JSON.parse(window.learningStore.getItem('guitaid.student'))?.name;
      caption.textContent=typeof name==='string' && name.trim()
        ? '嗨，'+Array.from(name.trim()).slice(0,6).join('')+'！一起練歌吧'
        : original;
    }catch{caption.textContent=original;}
  }
  new MutationObserver(greet).observe(document.body,{attributes:true,attributeFilter:['class']});
  document.addEventListener('close',greet,true);
  greet();
})();

// Keep frequent destinations one tap away. Expand only one tool group at a time.
(()=>{
  const menu=document.querySelector('.tools-menu');
  const panel=menu.querySelector('.tools-content');
  const switches=panel.querySelectorAll('button[aria-controls]');
  function expand(selected){
    for(const button of switches){
      const open=button===selected;
      button.setAttribute('aria-expanded',String(open));
      document.getElementById(button.getAttribute('aria-controls')).hidden=!open;
    }
  }
  panel.addEventListener('click',event=>{
    const button=event.target.closest('button,a');
    if(!button)return;
    if(!button.hasAttribute('aria-controls')){
      menu.open=false;
      return;
    }
    const opening=button.getAttribute('aria-expanded')!=='true';
    expand(opening?button:null);
    if(opening){
      const group=button.nextElementSibling;
      if(group.offsetTop+group.offsetHeight>panel.clientHeight+panel.scrollTop)
        panel.scrollTop=button.offsetTop-4;
    }
  });
  menu.addEventListener('toggle',()=>{
    if(!menu.open)expand(null);
    else panel.scrollTop=0;
  });
  document.addEventListener('click',e=>{
    if(menu.open&&!menu.contains(e.target))menu.open=false;
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&menu.open){
      menu.open=false;
      menu.querySelector('summary').focus();
    }
  });
})();
