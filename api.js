/* RG Calculator — RPC cross-origin tanpa pelayan/proksi pihak ketiga.
 * POST text/plain/no-cors + GET Fetch tanpa kuki. Hanya nama fungsi yang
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
  async function readCallback(url, cb, timeout=15000){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const response=await fetch(url.toString(),{
        method:'GET',mode:'cors',credentials:'omit',redirect:'follow',
        cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal
      });
      if(!response.ok)throw new Error('Backend Google mengembalikan HTTP '+response.status+'.');
      const text=(await response.text()).trim();
      const prefix=cb+'(';
      if(!text.startsWith(prefix)||!text.endsWith(');'))
        throw new Error('Format respons backend tidak sah. Semak deployment /exec.');
      let data;
      try{data=JSON.parse(text.slice(prefix.length,-2));}
      catch(_){throw new Error('Data respons backend tidak sah.');}
      return data;
    }catch(err){
      if(err&&err.name==='AbortError')throw new Error('Sambungan backend mengambil masa terlalu lama.');
      if(err instanceof TypeError)throw new Error('Fetch tanpa kuki gagal. Semak CORS, rangkaian atau pengalihan Google dalam tab Network.');
      throw err;
    }finally{clearTimeout(timer);}
  }
  function readReceipt(params, timeout=15000){
    assertConfig();
    const cb='SC_jsonp_'+requestId();
    const url=new URL(BASE);
    url.searchParams.set('sc_jsonp','v1');url.searchParams.set('callback',cb);
    for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,String(v));
    return readCallback(url,cb,timeout);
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
    let meta=null, transportFailures=0;
    while(Date.now()<deadline){
      await new Promise(r=>setTimeout(r,900));
      try{meta=await readReceipt(method==='calculateCommission'?{sc_id:id,sc_inline:'1'}:{sc_id:id},17000);transportFailures=0;}catch(err){
        if(++transportFailures>=2||Date.now()+2000>=deadline)throw err;
        continue;
      }
      if(meta && meta.ready)break;
    }
    if(!meta||!meta.ready)throw new Error('Tiada respons daripada backend. Semak sambungan dan deployment Apps Script.');
    if(meta.ok===false)throw new Error(meta.error||'Permintaan gagal.');
    if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>95)throw new Error('Format respons backend tidak sah.');
    // Ambil sehingga empat ketul serentak, tetapi kekalkan susunan asal.
    // Ini mengurangkan tempoh muat data besar tanpa mengubah format respons backend.
    const chunks=new Array(meta.parts);
    if(meta.parts===1 && typeof meta.inlinePart==='string') chunks[0]=meta.inlinePart;
    else for(let offset=0;offset<meta.parts;offset+=4){
      const indices=Array.from({length:Math.min(4,meta.parts-offset)},(_,i)=>offset+i);
      const batch=await Promise.all(indices.map(async i=>{
        const part=await readReceipt({sc_id:id,sc_part:i},17000);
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

  window.SC_API=Object.freeze({call,checkConnection:async()=>{const r=await readReceipt({sc_id:'00000000000000000000000000000000'},10000);return !!(r&&typeof r.ready==='boolean');},isReady:()=>VALID.test(BASE)});
})();
