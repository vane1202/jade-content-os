import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {socialDefaults,validateSocialConfig,normalizeSocial,mergeSocial} from '../src/social-data.js';
import {facebookAdsUrl,normalizeFacebookAd} from '../src/facebook-ads.js';
export function createSocialCollector(dir,fetcher=fetch){
 const configFile=path.join(dir,'social-private.json'),stateFile=path.join(dir,'social-feed.json');
 const read=(file,fallback)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):fallback;
 const write=(file,data)=>{fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2),{mode:0o600});fs.renameSync(file+'.tmp',file);};
 let busy=false;
 const config=()=>read(configFile,{...socialDefaults,token:''});
 const state=()=>read(stateFile,{items:[],jobs:[],lastAttempt:null,updatedAt:null,errors:[]});
 const status=()=>{const c=config(),s=state();const {token,...settings}=c;return {...s,items:s.items.filter(i=>i.platform==='Facebook'?i.contentType==='ad':!i.publishedAt||Date.parse(i.publishedAt)>=Date.now()-7*86400000),settings,configured:!!token,local:true,busy,nextRunAt:c.enabled&&s.lastAttempt?new Date(Date.parse(s.lastAttempt)+c.intervalHours*3600000).toISOString():null};};
 const call=async(endpoint,token,body)=>{let r;try{r=await fetcher('https://api.apify.com/v2/'+endpoint,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});}catch{throw Error('数据服务连接超时；启动请求不自动重试，请先检查Apify运行记录');}if(!r.ok)throw Error('数据服务返回 HTTP '+r.status);return r.json();};
 async function tick(manual=false){
  if(busy)return status();busy=true;
  try{
   const c=config(),s=state();if(!c.token){if(manual)throw Error('请先配置本地使用凭证');return status();}
   // Poll persisted runs before starting anything. Ambiguous starts block automatic retries.
   for(const job of s.jobs.filter(j=>!j.done&&!j.uncertain)){
    try{const run=(await call('actor-runs/'+encodeURIComponent(job.id),c.token)).data;
     if(run.status==='SUCCEEDED'){
      const data=await call('datasets/'+encodeURIComponent(run.defaultDatasetId)+'/items?clean=true&limit=150',c.token);
      if(!Array.isArray(data))throw Error('返回数据格式不正确');
      const items=data.map(r=>job.platform==='Facebook'?normalizeFacebookAd({adId:r.adArchiveID||r.adArchiveId||r.adId,text:typeof r.snapshot?.body?.text==='string'?r.snapshot.body.text:typeof r.snapshot?.body==='string'?r.snapshot.body:typeof r.text==='string'?r.text:'',author:r.pageName,status:r.isActive===true?'投放中':r.isActive===false?'已停止':null,startedAt:r.startDateFormatted,cta:r.snapshot?.cta_text},'珠宝翡翠'):normalizeSocial(r,job.platform)).filter(Boolean).map(i=>({...i,provider:job.platform==='Facebook'?'Facebook广告资料库 / Apify':'Apify',id:i.contentType==='ad'?i.id:'social-'+createHash('sha256').update(i.platform+'|'+i.url).digest('hex').slice(0,24)}));
      s.items=mergeSocial(s.items,items);job.done=true;job.status=run.status;s.updatedAt=new Date().toISOString();
     }else if(['FAILED','ABORTED','TIMED-OUT'].includes(run.status)){job.done=true;job.status=run.status;s.errors.push(job.platform+'采集未成功：'+run.status);}else job.status=run.status;
    }catch(e){s.errors=[...s.errors.slice(-5),job.platform+'：'+e.message];}write(stateFile,s);
   }
   if(s.jobs.some(j=>!j.done))return status();
   const due=!s.lastAttempt||Date.now()-Date.parse(s.lastAttempt)>=c.intervalHours*3600000;
   if(!manual&&(!c.enabled||!due))return status();
   if(manual&&!due)throw Error('本轮间隔内已启动过采集，请等待下次采集，避免重复费用');
   s.lastAttempt=new Date().toISOString();s.errors=[];s.jobs=[];write(stateFile,s);
   for(const platform of ['Facebook','TikTok']){
    const actor=platform==='Facebook'?'apify~facebook-ads-scraper':'clockworks~tiktok-scraper';
    const body=platform==='Facebook'?{startUrls:[{url:facebookAdsUrl()}],resultsLimit:c.limit,isDetailsPerAd:false,includeAboutPage:false}:{searchQueries:c.keywords,searchSection:'/video',resultsPerPage:c.limit,shouldDownloadVideos:false,shouldDownloadCovers:false,shouldDownloadAvatars:false,downloadSubtitlesOptions:'NEVER_DOWNLOAD_SUBTITLES'};
    const job={platform,status:'STARTING',uncertain:true,done:false};s.jobs.push(job);write(stateFile,s);
    try{const run=(await call('acts/'+actor+'/runs?timeout=300&maxItems='+c.limit+'&maxTotalChargeUsd='+c.maxRunUsd,c.token,body)).data;if(!run?.id)throw Error('启动响应缺少运行编号');Object.assign(job,{id:run.id,status:run.status,uncertain:false});}
    catch(e){s.errors.push(platform+'：'+e.message+'。请核查运行记录后解除待确认状态。');}
    write(stateFile,s);
   }
   return status();
  }finally{busy=false;}
 }
 return {status,tick,save(data){if(busy||state().jobs.some(j=>!j.done))throw Error('请等采集结束后再更改设置');const c=validateSocialConfig(data,config());write(configFile,c);return status();},resolve(){if(busy)throw Error('请等待当前查询结束');const s=state();for(const j of s.jobs)if(j.uncertain){j.done=true;j.status='待人工核查后关闭';}write(stateFile,s);return status();}};
}
