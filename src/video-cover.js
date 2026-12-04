// Keep signed provider query strings intact; accept only known platform image CDNs.
export function videoCoverUrl(item){
 const candidates=[item.thumbnailUrl,item.thumbnail,item.coverUrl,item.cover,item.videoMeta?.coverUrl,item.videoMeta?.originalCoverUrl,item.video?.cover?.url_list?.[0],item.video?.cover,item.video?.originCover];
 for(const candidate of candidates){
  if(typeof candidate!=='string'||candidate.length>8192)continue;
  try{const u=new URL(candidate);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/(^|\.)(ytimg\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|tiktokcdn-eu\.net|byteoversea\.com|ibytedtos\.com|fbcdn\.net|douyinpic\.com|xhscdn\.com|hdslb\.com)$/.test(u.hostname))return u.href;}catch{}
 }
 if(item.platform==='YouTube')try{const u=new URL(item.url);const id=u.pathname.match(/^\/shorts\/([\w-]{11})\/?$/)?.[1]||(item.contentType==='video'&&u.pathname==='/watch'?u.searchParams.get('v')?.match(/^[\w-]{11}$/)?.[0]:null);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)&&id)return 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';}catch{}
 return '';
}
