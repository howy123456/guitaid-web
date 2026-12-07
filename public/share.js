(function () {
  const button = document.querySelector('#shareSite');
  button.addEventListener('click', async function () {
    const url = new URL(location.href); url.hash = ''; url.search = '';
    try {
      if (navigator.share) await navigator.share({title:'GuitAId 彈唱小幫手',text:'一起找到舒服的聲音，讀譜、轉調，跟著彈唱。',url:url.href});
      else { await navigator.clipboard.writeText(url.href); button.textContent='網址已複製'; }
    } catch (e) {
      if (e.name !== 'AbortError') { button.textContent='複製上方網址分享'; }
    }
    setTimeout(() => { button.textContent='分享給朋友'; }, 3500);
  });
})();
