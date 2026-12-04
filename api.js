/* RG Calculator — RPC cross-origin tanpa pelayan/proksi pihak ketiga.
 * POST text/plain/no-cors + JSONP receipt. Hanya nama fungsi yang
 * dibenarkan di backend GAS boleh dipanggil.
 */
(()=>{'use strict';
  const BASE=String(window.SC_GAS_EXEC_URL||'').trim().replace(/\?.*$/,'').replace(/\/$/,'');
  const VALID=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
  const version='sc-web-v1';
  function assertConfig(){if(!VALID.test(BASE))throw new Error('URL Google Apps Script Calculator belum diisi dalam config.js.');}
  function requestId(){
    if(!window.crypto||!crypto.getRandomValues)throw new Error('Pelayar ini tidak menyokong pengesahan selamat.');
    const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);
    return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  }
  function jsonp(params, timeout=15000){
    assertConfig();
    return new Promise((resolve,reject)=>{
      const cb='SC_jsonp_'+requestId();
      const url=new URL(BASE);
      url.searchParams.set('sc_jsonp','v1');url.searchParams.set('callback',cb);
      for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,String(v));
      const el=document.createElement('script');let ended=false;
      const done=(err,obj)=>{
        if(ended)return;ended=true;clearTimeout(timer);el.remove();
        try{delete window[cb];}catch(_){window[cb]=undefined;}
        if(err)reject(err);else resolve(obj);
      };
      const timer=setTimeout(()=>done(new Error('Sambungan API mengambil masa terlalu lama.')),timeout);
      window[cb]=obj=>done(null,obj);
      el.onerror=()=>done(new Error('Tidak dapat menghubungi backend Calculator. Semak URL /exec dan deployment.'));
      el.src=url.toString();document.head.appendChild(el);
    });
  }
  async function call(method,args=[]){
    assertConfig();
    const id=requestId();
    const body=JSON.stringify({v:version,id,method,args});
    if(body.length>900000)throw new Error('Data terlalu besar untuk dihantar.');
    // Mode no-cors avoids OPTIONS preflight not supported by Google Apps Script.
    // The response itself is opaque, so poll for a private short-lived receipt.
    // Never automatically resend POST: prevent duplicate requests.
    fetch(BASE+'?sc_rpc=v1',{
      method:'POST',mode:'no-cors',credentials:'omit',redirect:'follow',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},body
    }).catch(()=>{/* A redirect may be opaque; poll for actual server receipt. */});
    const deadline=Date.now()+70000;
    let meta=null;
    while(Date.now()<deadline){
      await new Promise(r=>setTimeout(r,900));
      try{meta=await jsonp({sc_id:id},17000);}catch(err){
        if(Date.now()+2000>=deadline)throw err;
        continue;
      }
      if(meta && meta.ready)break;
    }
    if(!meta||!meta.ready)throw new Error('Tiada respons daripada backend. Semak sambungan dan deployment Apps Script.');
    if(meta.ok===false)throw new Error(meta.error||'Permintaan gagal.');
    if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>95)throw new Error('Format respons backend tidak sah.');
    // Ambil sehingga empat ketul serentak, tetapi kekalkan susunan asal.
    // Ini mengurangkan tempoh muat data besar tanpa mengubah protokol JSONP.
    const chunks=new Array(meta.parts);
    for(let offset=0;offset<meta.parts;offset+=4){
      const indices=Array.from({length:Math.min(4,meta.parts-offset)},(_,i)=>offset+i);
      const batch=await Promise.all(indices.map(async i=>{
        const part=await jsonp({sc_id:id,sc_part:i},17000);
        if(!part||!part.ready||typeof part.part!=='string')throw new Error('Sebahagian respons telah tamat tempoh. Sila cuba lagi.');
        return [i,part.part];
      }));
      for(const [index,piece] of batch)chunks[index]=piece;
    }
    const b64=chunks.join('').replace(/-/g,'+').replace(/_/g,'/');
    const bytes=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
    const reply=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!reply||!reply.ok)throw new Error(reply&&reply.error||'Permintaan ditolak oleh backend.');
    return reply.value;
  }

  window.SC_API=Object.freeze({call,checkConnection:async()=>{const r=await jsonp({sc_id:'00000000000000000000000000000000'},10000);return !!(r&&typeof r.ready==='boolean');},isReady:()=>VALID.test(BASE)});
})();
