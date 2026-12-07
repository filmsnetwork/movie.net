// subs-find v2: subtitle search/download through Wyzie Subs, SubDL or OpenSubtitles.
// Admin passes their own provider key in the request. Without a key, falls back to the WYZIE_KEY / TMDB_KEY secrets (used by the player).
import { unzipSync } from "npm:fflate@0.8.2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(o:unknown,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...cors,"content-type":"application/json"}});
const UA="movies.net v1.0";
const dec=(b:Uint8Array)=>{try{return new TextDecoder("utf-8",{fatal:true}).decode(b)}catch(_){return new TextDecoder("windows-1252").decode(b)}};
async function tmdbId(key:string,j:any,tv:boolean){
  const q=new URLSearchParams({query:String(j.title)});
  if(j.year)q.set(tv?"first_air_date_year":"year",String(j.year));
  const h:Record<string,string>=key.startsWith("eyJ")?{Authorization:"Bearer "+key}:{};
  if(!h.Authorization)q.set("api_key",key);
  const r=await fetch(`https://api.themoviedb.org/3/search/${tv?"tv":"movie"}?${q}`,{headers:h});
  const t=await r.json();const x=(t.results||[])[0];
  return x?{id:x.id,title:x.title||x.name}:null;
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  try{
    const j=await req.json();
    const prov=String(j.provider||"wyzie");
    const key=String(j.key||(prov==="wyzie"?Deno.env.get("WYZIE_KEY")||"":""));
    const op=j.fetch?"get":(j.op||"search");
    const ref=String(j.ref||j.fetch||"");
    if(!key)return out({error:prov==="wyzie"?"not_configured":"no_key"});
    const tv=j.type==="series"||!!(j.season&&j.episode);
    const lang=String(j.languages||"en").slice(0,30);

    if(op==="search"){
      const title=String(j.title||"").trim().slice(0,120);
      if(!title)return out({error:"no_title"},400);
      j.title=title;
      if(prov==="wyzie"){
        const tk=String(j.tmdbKey||Deno.env.get("TMDB_KEY")||"");
        if(!tk)return out({error:"not_configured"});
        const hit=await tmdbId(tk,j,tv);if(!hit)return out({error:"title_not_found"});
        const w=new URLSearchParams({id:String(hit.id),language:lang.toLowerCase(),format:"srt,vtt"});
        if(tv&&j.season&&j.episode){w.set("season",String(j.season));w.set("episode",String(j.episode))}
        const r=await fetch(`https://sub.wyzie.io/search?${w}`,{headers:{"X-Wyzie-Key":key}});
        if(r.status===401||r.status===403)return out({error:"bad_key"});
        if(!r.ok)return out({error:"search_failed",status:r.status});
        const l=await r.json();
        return out({title:hit.title,rows:(Array.isArray(l)?l:[]).filter((x:any)=>x&&x.url).slice(0,40).map((x:any)=>({ref:x.url,url:x.url,lang:x.language,display:x.display||x.language,format:x.format,name:String(x.release||x.fileName||x.media||"").slice(0,80),hi:!!x.isHearingImpaired}))});
      }
      if(prov==="subdl"){
        const q=new URLSearchParams({api_key:key,film_name:title,type:tv?"tv":"movie",languages:lang.toUpperCase(),subs_per_page:"30"});
        if(j.year)q.set("year",String(j.year));
        if(tv&&j.season&&j.episode){q.set("season_number",String(j.season));q.set("episode_number",String(j.episode))}
        const r=await fetch(`https://api.subdl.com/api/v1/subtitles?${q}`);
        const d=await r.json().catch(()=>({}));
        if(r.status===401||r.status===403||/api.?key/i.test(String(d.error||"")))return out({error:"bad_key"});
        if(!d.status&&!d.subtitles)return out({error:"search_failed",detail:String(d.error||"")});
        return out({title,rows:(d.subtitles||[]).slice(0,40).map((x:any)=>({ref:x.url,lang:String(x.lang||"").toLowerCase(),display:x.language||x.lang,format:"zip",name:String(x.release_name||x.name||"").slice(0,80),hi:!!x.hi}))});
      }
      if(prov==="opensubtitles"){
        const q=new URLSearchParams({query:title,languages:lang.toLowerCase(),type:tv?"episode":"movie"});
        if(j.year&&!tv)q.set("year",String(j.year));
        if(tv&&j.season&&j.episode){q.set("season_number",String(j.season));q.set("episode_number",String(j.episode))}
        const r=await fetch(`https://api.opensubtitles.com/api/v1/subtitles?${q}`,{headers:{"Api-Key":key,"User-Agent":UA,"Content-Type":"application/json"}});
        if(r.status===401||r.status===403)return out({error:"bad_key"});
        if(!r.ok)return out({error:"search_failed",status:r.status});
        const d=await r.json();
        return out({title,rows:(d.data||[]).filter((x:any)=>x.attributes&&x.attributes.files&&x.attributes.files[0]).slice(0,40).map((x:any)=>{const a=x.attributes;return{ref:String(a.files[0].file_id),lang:a.language,display:a.language,format:"srt",name:String(a.release||a.files[0].file_name||"").slice(0,80),hi:!!a.hearing_impaired}})});
      }
      return out({error:"bad_provider"},400);
    }

    if(op==="get"){
      if(prov==="wyzie"){
        if(!/^https:\/\/([a-z0-9-]+\.)*wyzie\.(io|ru|pages\.dev)\//i.test(ref))return out({error:"bad_url"},400);
        const r=await fetch(ref,{headers:{"X-Wyzie-Key":key}});
        if(!r.ok)return out({error:"download_failed"});
        return out({text:(await r.text()).slice(0,3_000_000)});
      }
      if(prov==="subdl"){
        if(!/^\/subtitle\/[\w.\-\/]+$/.test(ref))return out({error:"bad_url"},400);
        const r=await fetch("https://dl.subdl.com"+ref);
        if(!r.ok)return out({error:"download_failed"});
        const files=unzipSync(new Uint8Array(await r.arrayBuffer()));
        const names=Object.keys(files);
        const pick=names.find(n=>/\.srt$/i.test(n))||names.find(n=>/\.vtt$/i.test(n));
        if(!pick)return out({error:"no_subtitle_in_zip"});
        return out({text:dec(files[pick]).slice(0,3_000_000)});
      }
      if(prov==="opensubtitles"){
        const h:Record<string,string>={"Api-Key":key,"User-Agent":UA,"Content-Type":"application/json",Accept:"application/json"};
        if(j.osUser&&j.osPass){
          const lr=await fetch("https://api.opensubtitles.com/api/v1/login",{method:"POST",headers:h,body:JSON.stringify({username:j.osUser,password:j.osPass})});
          const ld=await lr.json().catch(()=>({}));
          if(!lr.ok||!ld.token)return out({error:"bad_login"});
          h.Authorization="Bearer "+ld.token;
        }
        const dr=await fetch("https://api.opensubtitles.com/api/v1/download",{method:"POST",headers:h,body:JSON.stringify({file_id:+ref,sub_format:"srt"})});
        const dd=await dr.json().catch(()=>({}));
        if(dr.status===401||dr.status===403)return out({error:"need_login"});
        if(dr.status===406||!dd.link)return out({error:"quota_or_failed",detail:String(dd.message||"")});
        const fr=await fetch(dd.link);
        if(!fr.ok)return out({error:"download_failed"});
        return out({text:dec(new Uint8Array(await fr.arrayBuffer())).slice(0,3_000_000)});
      }
    }
    return out({error:"bad_request"},400);
  }catch(_e){return out({error:"failed"},500)}
});
