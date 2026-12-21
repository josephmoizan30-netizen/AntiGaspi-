'use strict';
// GitHub Pages serves index.html at the directory URL too. Retain old links,
// including Supabase callback query/fragment, while the PWA uses a narrow scope.
(()=>{
 const current=new URL(window.location.href);
 if(!current.pathname.endsWith('/'))return;
 const target=new URL('index.html',current);
 target.search=current.search;
 target.hash=current.hash;
 window.location.replace(target.href);
})();
