import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../src/facebook-ads.js');
const dir=path.join(os.homedir(),'.opencli','clis','jade-facebook');fs.mkdirSync(dir,{recursive:true});
const adapter=`import {cli,Strategy} from '@jackwener/opencli/registry';
import {facebookAdsUrl,readAdsDocument} from ${JSON.stringify(pathToFileURL(source).href)};
cli({site:'jade-facebook',name:'ads-library',access:'read',description:'Read visible jade ads from Facebook Ads Library',domain:'www.facebook.com',strategy:Strategy.PUBLIC,browser:true,navigateBefore:false,args:[{name:'query',required:true,positional:true},{name:'limit',type:'int',default:10}],columns:['adId','text','author','status','startedAt','cta','format','url','searchUrl'],func:async(page,kwargs)=>{
 const limit=Number(kwargs.limit);if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('limit must be 1..20');
 await page.goto(facebookAdsUrl(String(kwargs.query)),{settleMs:5000});
 let value=null;
 for(let attempt=0;attempt<4;attempt++){
  value=await page.evaluate('('+readAdsDocument.toString()+')('+limit+')');value=value?.data||value;
  if(value?.status==='auth'||value?.rows?.length)break;
  if(attempt<3){await page.evaluate('window.scrollBy(0,600)');await new Promise(r=>setTimeout(r,3000));}
 }
 if(value?.status==='auth')throw Error('Open Facebook Ads Library in the selected browser first');
 if(!value?.rows?.length)throw Error('No visible ad cards extracted; check rendering, filters or platform challenge');
 return value.rows;
}});
`;
const target=path.join(dir,'ads-library.js');if(fs.existsSync(target))fs.copyFileSync(target,target+'.bak');fs.writeFileSync(target,adapter);console.log('Installed local read-only Facebook Ads Library adapter');
