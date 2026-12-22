(() => {
  const menu=document.getElementById('app-menu');
  if(!menu)return;
  const opener=menu.querySelector('summary');
  const settings=document.getElementById('preferences');
  settings?.addEventListener('click',()=>{
    menu.open=false;
    opener.focus({preventScroll:true});
  },{capture:true});
  document.addEventListener('click',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});
  menu.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&menu.open){
      event.preventDefault();
      menu.open=false;
      opener.focus({preventScroll:true});
    }
  });
})();
