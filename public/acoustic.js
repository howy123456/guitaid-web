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
