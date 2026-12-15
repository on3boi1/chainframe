import {addressBytes,iso,nowIso,num,Problem} from './common.mjs';
import {createHash} from 'node:crypto';
const SYSTEM='11111111111111111111111111111111';
const TOKENS=new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);
const explorer=id=>'https://explorer.solana.com/address/'+id;
const txUrl=id=>'https://explorer.solana.com/tx/'+id;
const compact=s=>String(s??'').slice(0,180);
const verified=(label,url,at,detail,sha256)=>({kind:'verified',label,url,observedAt:at,detail,sha256});
const jupiterV6='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const routeInstructions=new Set(['route','route_with_token_ledger','shared_accounts_route','shared_accounts_route_with_token_ledger','exact_out_route','shared_accounts_exact_out_route'].map(name=>createHash('sha256').update('global:'+name).digest('hex').slice(0,16)));
function isSwapRoute(ix){
  if(ix.programId!==jupiterV6||typeof ix.data!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{8,1800}$/.test(ix.data))return false;
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';let bytes=0n;
  for(const c of ix.data)bytes=bytes*58n+BigInt(alphabet.indexOf(c));
  let hex=bytes.toString(16);if(hex.length%2)hex='0'+hex;
  hex='00'.repeat(ix.data.match(/^1*/)[0].length)+hex;
  return routeInstructions.has(hex.slice(0,16));
}
export function classify(account){
  if(!account)return 'undetected';
  if(account.executable)return 'program';
  if(TOKENS.has(account.owner))return account.data?.parsed?.type||'token-program account';
  if(account.owner===SYSTEM)return 'system account';
  return 'program-owned account';
}
export function dasAsset(a){
  const t=a.token_info,meta=a.content?.metadata||{};
  const fungible=['FungibleToken','FungibleAsset'].includes(a.interface);
  const standard=a.compression?.compressed?'Compressed NFT':a.interface==='MplCoreAsset'?'Metaplex Core':a.interface==='MplCoreCollection'?'Core collection':fungible?'Fungible token':compact(a.interface||'Unclassified');
  const amount=fungible&&num(t?.balance)!==null&&Number.isInteger(t?.decimals)&&t.decimals>=0&&t.decimals<=30?Number(t.balance)/10**t.decimals:(!fungible?1:null);
  return {name:compact(meta.name||t?.symbol||a.id),symbol:compact(t?.symbol||meta.symbol||''),mint:a.id,standard,fungible,amount,rawAmount:fungible?String(t?.balance??''):null,decimals:t?.decimals??null,usd:fungible?num(t?.price_info?.total_price):null,suspectedSpam:a.spam===true||a.is_spam===true,burnt:a.burnt===true};
}
async function priceInventory(api,holdings,balance,evidence,coverage){
  const tokens=holdings.filter(h=>h.fungible&&h.amount>0&&!h.suspectedSpam);
  for(const h of holdings)h.usd=null;
  const requests=[];
  if(tokens.length)requests.push((async()=>{
    const listing=await api.cg('coins/list',{include_platform:true},86400000);
    const wanted=new Set(tokens.map(h=>h.mint)),ids=new Map();
    for(const coin of listing.data||[]){
      const mint=coin.platforms?.solana;
      if(wanted.has(mint))ids.set(mint,ids.has(mint)?null:coin.id);
    }
    const listed=tokens.filter(h=>ids.get(h.mint));
    const evidence=[{kind:'observed',label:'CoinGecko Solana mint mappings',url:listing.url,observedAt:listing.at,sha256:listing.digest,detail:listed.length+' eligible positions matched unique CoinGecko IDs by exact Solana mint.'}];
    if(!listed.length)return evidence;
    const quote=await api.cg('simple/price',{ids:[...new Set(listed.map(h=>ids.get(h.mint)))].sort().join(','),vs_currencies:'usd'},60000);
    for(const h of listed){
      const usd=num(quote.data?.[ids.get(h.mint)]?.usd);
      if(usd>0)h.usd=h.amount*usd;
    }
    evidence.push({kind:'observed',label:'CoinGecko Solana token marks',url:quote.url,observedAt:quote.at,sha256:quote.digest,detail:listed.filter(h=>h.usd!==null).length+' matched token positions had USD prices.'});
    return evidence;
  })());
  let nativeUsd=null;
  if(balance!==null)requests.push((async()=>{
    const quote=await api.cg('simple/price',{ids:'solana',vs_currencies:'usd',include_last_updated_at:true},60000);
    const usd=num(quote.data?.solana?.usd);
    if(!(usd>0))throw new Problem(502,'CoinGecko returned no SOL mark.');
    nativeUsd=balance*usd;
    return {kind:'observed',label:'CoinGecko SOL spot mark',url:quote.url,observedAt:quote.at,sha256:quote.digest,detail:'SOL spot USD mark applied to the finalized balance.'};
  })());
  for(const result of await Promise.allSettled(requests)){
    if(result.status==='fulfilled')evidence.push(...[].concat(result.value));
    else coverage.push('A CoinGecko price lookup was unavailable. Affected balances are unpriced.');
  }
  if(tokens.length)coverage.push(tokens.filter(h=>h.usd!==null).length+' of '+tokens.length+' eligible fungible positions were priced. NFTs and flagged holdings are excluded from the subtotal.');
  return nativeUsd;
}
async function identifyTokenPrograms(api,holdings,evidence,at){
  const tokens=holdings.filter(h=>h.fungible);
  if(!tokens.length)return;
  const r=await api.helius('getMultipleAccounts',[tokens.map(h=>h.mint),{encoding:'base64',dataSlice:{offset:0,length:0},commitment:'finalized'}],1);
  if(!Array.isArray(r.data?.value)||r.data.value.length!==tokens.length)throw new Problem(502,'The mint program response was incomplete.');
  tokens.forEach((h,i)=>{
    const owner=r.data.value[i]?.owner;
    if(TOKENS.has(owner))h.standard=owner.startsWith('Tokenz')?'Token-2022':'SPL Token';
  });
  evidence.push(verified('Finalized token mint program ownership',explorer(tokens[0].mint),r.at||at,'The mint account owners identify the SPL Token and Token-2022 programs.',r.digest));
}
export function receipt(r,sig,address){
  const meta=r.meta||{},message=r.transaction?.message||{},keys=(message.accountKeys||[]).map(k=>typeof k==='string'?k:k.pubkey);
  const i=keys.indexOf(address), pre=Number(meta.preBalances?.[i]),post=Number(meta.postBalances?.[i]);
  const ix=[...(message.instructions||[]),...(meta.innerInstructions||[]).flatMap(group=>group.instructions||[])];
  const transfers=ix.filter(x=>['transfer','transferChecked'].includes(x.parsed?.type)).map(x=>({program:x.program,source:x.parsed.info?.source,destination:x.parsed.info?.destination,mint:x.parsed.info?.mint||null,amount:x.parsed.info?.lamports!==undefined?Number(x.parsed.info.lamports)/1e9:(x.parsed.info?.tokenAmount?.uiAmountString??x.parsed.info?.amount??null),unit:x.parsed.info?.lamports!==undefined?'SOL':x.parsed.info?.tokenAmount?'tokens':'raw units'}));
  const tokenAccounts=new Map([...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])].map(b=>[keys[b.accountIndex],b.owner]));
  for(const leg of transfers){const sends=address&&(leg.source===address||tokenAccounts.get(leg.source)===address),receives=address&&(leg.destination===address||tokenAccounts.get(leg.destination)===address);leg.direction=sends&&receives?'Within wallet':sends?'Outgoing':receives?'Incoming':'Transfer';}
  const swap=meta.err===null&&ix.some(isSwapRoute);
  const kind=meta.err?'Failed transaction':swap?'Jupiter v6 swap route':transfers.length?'Transfer activity':'Finalized activity';
  const detail=meta.err?'The transaction failed. Its fee can still appear in the balance change.':(swap?'A recognized Jupiter v6 swap route executed successfully. ':'')+transfers.length+' parsed transfer instruction(s) in the finalized receipt.';
  return {signature:sig,time:r.blockTime?iso(r.blockTime*1000):null,slot:r.slot,kind,detail,succeeded:meta.err===null,fee:num(meta.fee)!==null?meta.fee/1e9:null,netChange:i>=0&&Number.isFinite(pre)&&Number.isFinite(post)?(post-pre)/1e9:null,transfers:meta.err?[]:transfers,url:txUrl(sig)};
}
const receiptFields=row=>Number.isSafeInteger(row?.slot)&&row.slot>=0&&row.meta&&Object.hasOwn(row.meta,'err');
function involves(row,address){
  const keys=row.transaction?.message?.accountKeys||[];
  if(keys.some(key=>(typeof key==='string'?key:key?.pubkey)===address))return true;
  return [...(row.meta.preTokenBalances||[]),...(row.meta.postTokenBalances||[])].some(b=>b?.owner===address);
}
export async function transaction(a,api,stage){
  stage('Reading the finalized Solana receipt');
  const r=await api.helius('getTransaction',[a.address,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'finalized'}],1);
  if(!r.data?.transaction)throw new Problem(404,'Helius did not return this mainnet receipt.');
  if(r.data.transaction.signatures?.[0]!==a.address||!receiptFields(r.data))throw new Problem(502,'The finalized receipt did not match the requested signature.');
  if(a.explicit&&!Number.isFinite(r.data.blockTime))throw new Problem(422,'The finalized receipt has no block timestamp to verify against the selected interval.');
  const tx=receipt(r.data,a.address,''),at=tx.time||r.at;
  return {kind:'transaction',category:'Solana receipt',title:'A transaction on the record',subtitle:tx.detail,asset:{name:'Solana transaction',symbol:'SOL',network:'Solana',address:a.address},unit:'events',transactions:[tx],window:{start:at,end:at},observedAt:r.at,source:'Helius',evidence:[verified('Finalized transaction receipt',tx.url,at,'Slot '+tx.slot+'. '+tx.detail,r.digest)],coverage:['Solana mainnet, legacy, v0 and v1 receipts. Unparsed program interactions remain unclassified.']};
}
export async function wallet(a,api,stage){
  let address=a.address,evidence=[],domain=a.sns;
  if(domain){
    stage('Resolving the SNS destination');if(!/^(?:[a-z0-9-]{1,63}\.){1,3}(sns|sol)$/.test(domain))throw new Problem(422,'Enter a supported complete SNS name.');
    const url='https://sdk-proxy-v2.sns.id/safe-resolve/'+encodeURIComponent(domain);
    const ns=await api.request({url,provider:'context',ttl:60000});
    if(ns.data?.s!=='ok'||typeof ns.data.result!=='string'||addressBytes(ns.data.result)!==32)throw new Problem(422,'SNS did not resolve this exact name. Check its registered suffix.');
    address=ns.data.result;evidence.push({kind:'reported',label:'SNS resolved destination',url,observedAt:ns.at,detail:domain+' resolved to '+address+'. Resolution identifies a destination at lookup time.'});
  }
  stage('Checking the account type');
  const info=await api.helius('getAccountInfo',[address,{encoding:'jsonParsed',commitment:'finalized'}],1,0),account=info.data?.value;
  if(account===undefined||account!==null&&!(Number.isFinite(account.lamports)&&account.lamports>=0))throw new Problem(502,'The account lookup was incomplete. Try again later.');
  const type=classify(account);if(type==='program'||TOKENS.has(account?.owner))throw new Problem(422,'This is a '+type+'. Enter its owner wallet or choose a token investigation.');
  const balance=account&&num(account.lamports)!==null?Number(account.lamports)/1e9:null;
  evidence.push(verified('Solana account record',explorer(address),info.at,'Account type: '+type+'. Finalized slot '+(info.data?.context?.slot||'unspecified')+'.',info.digest));
  const coverage=['Current inventory is separate from the historical activity window. No DeFi position look-through. Unflagged assets may still be spam.'];
  let holdings=[],history=[],nativeUsd=null, inventoryKnown=false, historyKnown=false,inventoryAt=null;
  stage('Reading indexed holdings and recent transactions');
  const [assets,activity]=await Promise.allSettled([
    api.helius('getAssetsByOwner',{ownerAddress:address,page:1,limit:100,options:{showFungible:true,showNativeBalance:true}},10,0),
    api.helius('getTransactionsForAddress',[address,{limit:20,sortOrder:'desc',transactionDetails:'full',encoding:'jsonParsed',maxSupportedTransactionVersion:1,filters:{blockTime:{gte:Math.ceil(Date.parse(a.window.start)/1000),lte:Math.floor(Date.parse(a.window.end)/1000)},tokenAccounts:'balanceChanged'},commitment:'finalized'}],10)
  ]);
  if(assets.status==='fulfilled'&&Array.isArray(assets.value.data?.items)){
    const x=assets.value,data=x.data;inventoryKnown=true;inventoryAt=x.at;
    holdings=[...new Map(data.items.filter(a=>addressBytes(a?.id||'')===32&&(!a.ownership?.owner||a.ownership.owner===address)).map(a=>[a.id,a])).values()].map(dasAsset).filter(h=>!h.burnt);
    evidence.push({kind:'observed',label:'Indexed token and NFT ownership',url:explorer(address)+'/tokens',observedAt:x.at,sha256:x.digest,detail:'Helius DAS getAssetsByOwner, page one.'});
    coverage.push((data.items?.length===100?'Inventory reached the 100-asset cap. ':'')+'NFTs retain their DAS interface or compressed status. Unpriced positions are excluded from priced totals.');
  }else coverage.push('Asset inventory unavailable. '+(assets.reason instanceof Problem?assets.reason.message:'Helius did not return a usable ownership page.'));
  if(activity.status==='fulfilled'&&Array.isArray(activity.value.data?.data)){
    const r=activity.value;historyKnown=true;
    const receipts=new Map();let skipped=0;
    for(const row of r.data.data){
      const sig=row?.transaction?.signatures?.[0];
      if(!sig||addressBytes(sig)!==64||!receiptFields(row)||!Number.isSafeInteger(row.blockTime)||!involves(row,address)){skipped++;continue;}
      const t=iso(row.blockTime*1000);
      if(t>=a.window.start&&t<=a.window.end)receipts.set(sig,receipt(row,sig,address));
    }
    history=[...receipts.values()].sort((a,b)=>b.time.localeCompare(a.time)||b.slot-a.slot);
    if(skipped)coverage.push('Some returned transactions lacked a complete receipt or a clear link to this wallet. They were left out.');
    for(const tx of history.slice(0,12))evidence.push(verified(tx.kind,tx.url,tx.time||r.at,'Finalized slot '+tx.slot+'. '+tx.detail,r.digest));
    coverage.push('Returned '+history.length+' finalized transactions in the selected window. '+(r.data.paginationToken?'Older activity remains outside this 20-receipt page. ':'')+'Native balance changes include fees. Recognized Jupiter v6 routes identify swaps.');
  }else coverage.push('Activity history unavailable. '+(activity.reason instanceof Problem?activity.reason.message:'Helius did not return a usable transaction page.'));
  if(!account&&!holdings.length&&!history.length&&!inventoryKnown&&!historyKnown)throw new Problem(404,'No usable account or activity records were returned.');
  stage('Verifying token programs and valuing balances');
  const programEvidence=[];
  const [pricing,programs]=await Promise.allSettled([priceInventory(api,holdings,balance,evidence,coverage),identifyTokenPrograms(api,holdings,programEvidence,info.at)]);
  evidence.push(...programEvidence);
  if(pricing.status==='fulfilled')nativeUsd=pricing.value;
  if(programs.status==='rejected')coverage.push('Mint program ownership was unavailable for some fungible positions.');
  return {kind:'wallet',category:'Wallet activity',title:domain||address.slice(0,5)+'…'+address.slice(-5)+' · wallet record',subtitle:'A bounded account inventory and transaction record.',asset:{name:domain||'Public Solana wallet',symbol:'SOL',network:'Solana',address},unit:'events',nativeBalance:balance,nativeUsd,holdings,transactions:history,inventoryKnown,historyKnown,accountType:type,inventoryAt,window:a.window,observedAt:nowIso(),source:'Helius',chartUrl:explorer(address),evidence,coverage};
}
