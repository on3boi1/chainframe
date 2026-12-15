import {DAY,HOUR,iso,Problem} from './common.mjs';

const monthNames='january february march april may june july august september october november december'.split(' ');
const monthWord='(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const timeWord='(?:\\d{1,2}(?::\\d{2}(?::\\d{2})?)?\\s*(?:am|pm)|\\d{1,2}:\\d{2}(?::\\d{2})?)';
const isoDate='\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,3})?)?(?:Z|[+-]\\d{2}:\\d{2})?)?';
const namedDate='(?:'+monthWord+'\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+'+monthWord+')(?:,?\\s+\\d{4})?(?:\\s+(?:at\\s+)?'+timeWord+')?';
const dateToken=new RegExp('\\b(?:'+isoDate+'|'+namedDate+')\\b','gi');
const relative=/\b(?:last|past|previous)\s+(?:(\d{1,3}|one|seven|thirty|ninety)\s+)?(hours?|days?|weeks?|months?)\b/i;
const presets={'1h':HOUR,'24h':DAY,'7d':7*DAY,'30d':30*DAY,'90d':90*DAY};
const invalid=message=>{throw new Problem(422,message);};
const formats=new Map();
function formatter(zone){
  if(typeof zone!=='string'||zone.length>70)invalid('Select a valid IANA timezone.');
  if(!formats.has(zone)){
    try{const format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});if(formats.size>=64)formats.clear();formats.set(zone,format);}
    catch{invalid('Select a valid IANA timezone, such as Africa/Lagos.');}
  }
  return formats.get(zone);
}
function parts(stamp,zone){
  return Object.fromEntries(formatter(zone).formatToParts(stamp).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
}
const nominal=p=>Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0,p.second||0,p.ms||0);
function valid(p){
  const d=new Date(nominal(p));
  if(p.year<1970||p.year>2200||d.getUTCFullYear()!==p.year||d.getUTCMonth()+1!==p.month||d.getUTCDate()!==p.day||d.getUTCHours()!==(p.hour||0)||d.getUTCMinutes()!==(p.minute||0)||d.getUTCSeconds()!==(p.second||0))invalid('Enter a valid calendar date and time.');
}
function advance(p,days){const d=new Date(Date.UTC(p.year,p.month-1,p.day+days));return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate()};}
function wall(p,zone){
  valid(p);const guess=nominal(p),offsets=new Set();
  for(const sample of [guess-DAY,guess,guess+DAY])offsets.add(nominal(parts(sample,zone))-Math.floor(sample/1000)*1000);
  const matches=[...offsets].map(offset=>guess-offset).filter(t=>nominal(parts(t,zone))===guess-(p.ms||0));
  if(!matches.length)invalid('That local time falls in a daylight-saving gap. Choose another time or enter a timestamp with an offset.');
  if(matches.length>1)invalid('That local time occurs twice. Choose UTC or supply an ISO timestamp with its numeric offset.');
  return matches[0];
}
function clock(value){
  if(!value)return {};
  const m=value.trim().match(/^(\d{1,2})(?::(\d{2})(?::(\d{2}))?)?\s*(am|pm)?$/i);
  if(!m)invalid('Enter a time such as 14:00 or 2 PM.');
  let hour=Number(m[1]);if(m[4]){if(hour<1||hour>12)invalid('Enter a valid twelve-hour clock time.');hour=hour%12+(m[4].toLowerCase()==='pm'?12:0);}
  return {hour,minute:Number(m[2]||0),second:Number(m[3]||0)};
}
function readDate(value,zone,year){
  const s=String(value).trim(),m=s.match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?(Z|[+-]\d\d:\d\d)?)?$/i);
  if(m){
    const p={year:+m[1],month:+m[2],day:+m[3],hour:+(m[4]||0),minute:+(m[5]||0),second:+(m[6]||0),ms:Number((m[7]||'').padEnd(3,'0'))};valid(p);
    if(m[8]){const t=Date.parse(s.replace(' ','T'));if(!Number.isFinite(t))invalid('Enter a valid UTC offset.');return {t,p,timed:true};}
    return {t:wall(p,zone),p,timed:!!m[4]};
  }
  const re=new RegExp('^(?:('+monthWord+')\\s+(\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?\\s+('+monthWord+'))(?:,?\\s+(\\d{4}))?(?:\\s+(?:at\\s+)?('+timeWord+'))?$','i');
  const n=s.match(re);if(!n)invalid('Use an ISO date or spell out the month and day.');
  const p={year:Number(n[5]||year),month:monthNames.findIndex(x=>x.startsWith((n[1]||n[4]).slice(0,3).toLowerCase()))+1,day:Number(n[2]||n[3]),...clock(n[6])};
  return {t:wall(p,zone),p,timed:!!n[6]};
}
const endOfDate=(d,zone)=>d.timed?d.t:wall(advance(d.p,1),zone)-1;
function stated(q,zone,now){
  const today=parts(now,zone),day={year:today.year,month:today.month,day:today.day};
  const epochs=[...q.matchAll(/\b(\d{13}|\d{10})\b/g)];
  if(epochs.length&&/\b(between|from|until|through|to)\b/i.test(q)){
    if(epochs.length!==2)invalid('Provide both Unix timestamps in seconds or milliseconds.');
    const ms=m=>Number(m[1])*(m[1].length===10?1000:1);
    return {start:ms(epochs[0]),end:ms(epochs[1]),clean:epochs.reduce((s,m)=>s.replace(m[0],' '),q),note:'Unix timestamps are absolute instants.'};
  }
  const dates=[...q.matchAll(dateToken)];
  if(dates.length){
    if(dates.length>2)invalid('Choose one start and one end for this investigation.');
    const first=readDate(dates[0][0],zone,today.year),last=dates[1]?readDate(dates[1][0],zone,first.p.year):first;
    const rest=dates.reduce((s,m)=>s.replace(m[0],' '),q);
    if(dates.length===1&&/\b(?:between|until|through|to)\s+\d|\band\s+\d/i.test(rest))invalid('Write out both dates, including both month names.');
    return {start:first.t,end:endOfDate(last,zone),clean:rest,note:'Calendar dates include the entire final day unless an end time is specified.'};
  }
  const week=q.match(new RegExp('\\b(first|second|third|fourth)\\s+week\\s+of\\s+('+monthWord+')(?:\\s+(\\d{4}))?','i'));
  if(week){const p={year:Number(week[3]||today.year),month:monthNames.findIndex(x=>x.startsWith(week[2].slice(0,3).toLowerCase()))+1,day:1+7*['first','second','third','fourth'].indexOf(week[1].toLowerCase())};return {start:wall(p,zone),end:wall(advance(p,7),zone)-1,clean:q.replace(week[0],''),note:'Week of month uses seven calendar days beginning on day 1, 8, 15 or 22.'};}
  const relativeDay=q.match(/\b(yesterday|today)\b/i);
  if(relativeDay){
    const yesterday=relativeDay[0].toLowerCase()==='yesterday',base=yesterday?advance(day,-1):day,rest=q.replace(relativeDay[0],'');
    const clocks=[...rest.matchAll(new RegExp('\\b'+timeWord+'\\b','gi'))];
    if(clocks.length===1||clocks.length>2)invalid('Specify both a start and an end time.');
    return {start:wall({...base,...clock(clocks[0]?.[0])},zone),end:clocks.length?wall({...base,...clock(clocks[1][0])},zone):(yesterday?wall(day,zone)-1:now),clean:clocks.reduce((s,m)=>s.replace(m[0],' '),rest)};
  }
  if(/\bthis week\b/i.test(q)){const weekday=new Date(nominal(day)).getUTCDay();return {start:wall(advance(day,-((weekday+6)%7)),zone),end:now,clean:q.replace(/\bthis week\b/i,'')};}
  const r=q.match(relative);
  if(r){const n=Number(r[1]||1)||({one:1,seven:7,thirty:30,ninety:90}[r[1]?.toLowerCase()]);const factor=r[2].toLowerCase().startsWith('hour')?HOUR:r[2].toLowerCase().startsWith('week')?7*DAY:r[2].toLowerCase().startsWith('month')?30*DAY:DAY;return {start:now-n*factor,end:now,clean:q.replace(r[0],' ')};}
  if(/\b\d{1,4}\/\d{1,2}\/\d{1,4}\b|\b(?:yest|tomorrow|next week|last night|last year|between\s+\d|last\s+\w+\s+(?:days?|hours?|weeks?)|first week|since\s+\w+)\b/i.test(q)||new RegExp('\\b'+monthWord+'\\b','i').test(q))invalid('Choose a custom range or write out both dates and times so the intended window is clear.');
  return null;
}
export function resolveWindow(input,now=Date.now()){
  const query=input.query;
  const statedZone=query.match(/(?:^|\s)((?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[a-z_+-]+(?:\/[a-z_+-]+)?|UTC|GMT)(?=\s|[?.,!]|$)/i);
  const p=input.preset||'auto';
  if(!['auto','custom',...Object.keys(presets)].includes(p))invalid('Select a supported time preset.');
  const selected=Boolean(input.window||p!=='auto');let natural;
  const zone=(selected&&input.timeZone)||statedZone?.[1]||input.timeZone||'UTC';formatter(zone);
  const withoutZone=statedZone?query.replace(statedZone[0],' '):query;
  try{natural=stated(withoutZone,zone,now);}
  catch(e){
    if(!selected||!(e instanceof Problem))throw e;
    const clean=withoutZone.replace(/\b\d{1,4}\/\d{1,2}\/\d{1,4}\b/g,' ').replace(/\s+\b(?:between|from|since|during|on)\s+.*$/i,'');
    natural={clean};
  }
  let start,end,note=selected&&natural?'The selected interval takes precedence over the date wording in the question.':natural?.note||'',explicit=true;
  if(input.window||p==='custom'){
    const w=input.window;if(!w||typeof w.start!=='string'||typeof w.end!=='string')invalid('Choose both endpoints for the custom range.');
    const a=readDate(w.start,zone,parts(now,zone).year),b=readDate(w.end,zone,a.p.year);
    start=a.t;end=endOfDate(b,zone);
  }else if(presets[p]){start=now-presets[p];end=now;}
  else if(natural){({start,end}=natural);}
  else{const days=Number(input.days||7);if(![1,7,14,30,90,365].includes(days))invalid('Choose a supported time preset.');end=Math.floor(now/HOUR)*HOUR;start=end-days*DAY;explicit=Boolean(input.days);}
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)invalid('The end must follow the start of the investigation.');
  if(start>now||end>now)invalid('That range reaches into the future. Choose a completed interval, or use Today for the day so far.');
  if(end-start>366*DAY)invalid('Choose a range of up to 366 days to stay within the research budget.');
  return {start:iso(start),end:iso(end),explicit,zone,note,clean:(natural?.clean||withoutZone).replace(/\s+(?:(?:between|and|to|from|until|during|through|on|at|the|over|for)\s*)+[?.!]*$/gi,'').trim()};
}
