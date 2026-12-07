// subs-find: searches open subtitle sources (Wyzie Subs, which aggregates OpenSubtitles & others)
// Secrets needed: TMDB_KEY (v3 key or read token), WYZIE_KEY (free key from sub.wyzie.io/redeem)
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(o:unknown,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...cors,"content-type":"application/json"}});
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  try{
    const TM=Deno.env.get("TMDB_KEY"),WK=Deno.env.get("WYZIE_KEY");
    if(!TM||!WK)return out({error:"not_configured"});
    const j=await req.json();
    if(j.fetch){
      const u=String(j.fetch);
      if(!/^https:\/\/([a-z0-9-]+\.)*wyzie\.(io|ru|pages\.dev)\//i.test(u))return out({error:"bad_url"},400);
      const r=await fetch(u,{headers:{"X-Wyzie-Key":WK}});
      if(!r.ok)return out({error:"download_failed"});
      const t=await r.text();
      return out({text:t.slice(0,3_000_000)});
    }
    const title=String(j.title||"").trim().slice(0,120);
    if(!title)return out({error:"no_title"},400);
    const tv=j.type==="series"||(j.season&&j.episode);
    const q=new URLSearchParams({query:title});
    if(j.year)q.set(tv?"first_air_date_year":"year",String(j.year));
    const th:Record<string,string>=TM.startsWith("eyJ")?{Authorization:"Bearer "+TM}:{};
    if(!th.Authorization)q.set("api_key",TM);
    const tr=await fetch(`https://api.themoviedb.org/3/search/${tv?"tv":"movie"}?${q}`,{headers:th});
    const tj=await tr.json();
    const hit=(tj.results||[])[0];
    if(!hit)return out({error:"title_not_found"});
    const w=new URLSearchParams({id:String(hit.id),language:String(j.languages||"en").slice(0,30),format:"srt,vtt"});
    if(tv&&j.season&&j.episode){w.set("season",String(j.season));w.set("episode",String(j.episode))}
    const wr=await fetch(`https://sub.wyzie.io/search?${w}`,{headers:{"X-Wyzie-Key":WK}});
    if(!wr.ok)return out({error:"search_failed",status:wr.status});
    const list=await wr.json();
    const rows=(Array.isArray(list)?list:[]).filter((x:any)=>x&&x.url).slice(0,40).map((x:any)=>({
      url:x.url,lang:x.language,display:x.display||x.language,format:x.format,
      name:String(x.release||x.fileName||x.media||"").slice(0,80),hi:!!x.isHearingImpaired,dl:x.downloadCount||0}));
    return out({title:hit.title||hit.name,rows});
  }catch(e){return out({error:"failed"},500)}
});
