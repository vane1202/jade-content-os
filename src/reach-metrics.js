// Abbreviated platform observations are approximate, never exact engagement counts.
export function reachMetricObservation(item,key){
 const raw=item.rawMetrics?.[key==='views'&&item.platform==='TikTok'?'plays':key];
 const exact=item.metrics?.[key];
 if(typeof exact==='number'&&Number.isFinite(exact)&&exact>=0)return {value:exact,approximate:false};
 if(raw===null||raw===undefined)return {value:null,approximate:false};
 const text=String(raw).trim().replaceAll(',','');
 const match=text.match(/^(\d+(?:\.\d+)?)\s*(万|萬|亿|億|[KMB])?\s*(?:次观看|次觀看|次播放|观看次数|觀看次數|views?|likes?|次|播放|赞|讚)?$/i);
 if(!match)return {value:null,approximate:false};
 const unit=(match[2]||'').toUpperCase(),factor={'万':1e4,'萬':1e4,'亿':1e8,'億':1e8,K:1e3,M:1e6,B:1e9}[unit]||1;
 return {value:Number(match[1])*factor,approximate:!!unit};
}
