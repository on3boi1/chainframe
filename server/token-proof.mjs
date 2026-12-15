import {classify} from './solana.mjs';
import {addressBytes,hash,iso,Problem} from './common.mjs';
import {client,unavailableReason} from './transport.mjs';

export function corroboratedReceipt(row,mint,window){
  const tx=row.transaction, signature=tx?.signatures?.[0];
  if(!signature||addressBytes(signature)!==64||!row.meta||row.meta.err!==null||!Number.isSafeInteger(row.slot)||row.slot<0||!Number.isSafeInteger(row.blockTime))return null;
  const time=iso(row.blockTime*1000);
  if(time<window.start||time>window.end)return null;
  const balances=[...(row.meta.preTokenBalances||[]),...(row.meta.postTokenBalances||[])];
  if(!balances.some(balance=>balance.mint===mint))return null;
  return {kind:'verified',label:'Finalized receipt involving this mint',url:'https://explorer.solana.com/tx/'+signature,observedAt:time,sha256:hash(row),detail:'Slot '+row.slot+'. The finalized transaction records a token balance for the exact mint. The receipt does not identify the cause of a market-wide price move.'};
}

export async function verifyMint(frame,store){
  if(frame.kind!=='market'||frame.asset.network?.toLowerCase()!=='solana'||addressBytes(frame.asset.address||'')!==32)throw new Problem(422,'Select a market Frame with a Solana mint.');
  const reason=unavailableReason({kind:'transaction'});
  if(reason)throw new Problem(503,reason);
  const key='mint-proof-v2:'+frame.digest,existing=store.resolve(key);
  if(existing)return {slug:existing};
  const api=client(store),mint=frame.asset.address;
  const account=await api.helius('getAccountInfo',[mint,{encoding:'jsonParsed',commitment:'finalized'}],1);
  if(classify(account.data?.value)!=='mint')throw new Problem(422,'The finalized account response did not identify this address as an SPL mint.');
  const evidence=[{kind:'verified',label:'Finalized SPL mint account',url:'https://explorer.solana.com/address/'+mint,observedAt:account.at,detail:'Helius returned a parsed mint at slot '+account.data.context.slot+' with '+account.data.value.data.parsed.info.decimals+' decimals. This is the account state at verification time.',sha256:account.digest}];
  const lookup=async address=>{
    const history=await api.helius('getTransactionsForAddress',[address,{limit:15,sortOrder:'desc',transactionDetails:'full',encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'finalized',filters:{status:'succeeded',blockTime:{gte:Math.ceil(Date.parse(frame.window.start)/1000),lte:Math.floor(Date.parse(frame.window.end)/1000)}}}],10);
    return (history.data?.data||[]).map(tx=>corroboratedReceipt(tx,mint,frame.window)).find(Boolean);
  };
  let match,attemptedAccounts=0,unavailable=false;
  try{match=await lookup(mint);}catch(error){if(!(error instanceof Problem))throw error;unavailable=true;}
  if(!match){
    try{
      const largest=await api.helius('getTokenLargestAccounts',[mint,{commitment:'finalized'}],1);
      for(const account of (largest.data?.value||[]).filter(x=>addressBytes(x.address||'')===32).slice(0,3)){
        attemptedAccounts++;
        try{match=await lookup(account.address);}catch(error){if(!(error instanceof Problem))throw error;unavailable=true;}
        if(match)break;
      }
    }catch(error){if(!(error instanceof Problem))throw error;unavailable=true;}
  }
  if(match)evidence.push(match);
  const note=match?'One finalized receipt matched the exact mint and selected window. '+(attemptedAccounts?'It was found through a token account for this mint.':'It was found through the mint address.'):'No matching receipt was established in the bounded mint and token-account searches.'+(unavailable?' Some lookups were unavailable.':'');
  const verified={...frame,sourceMode:'Provider investigation',observedAt:account.at,evidence:[...frame.evidence,...evidence],coverage:[...frame.coverage,note+' Mint-address history omits transactions indexed only under token accounts.'],parentSlug:frame.slug};
  verified.digest=hash([frame.digest,evidence,note]);verified.slug='mint-proof-'+verified.digest.slice(0,16);
  const slug=store.save(verified)?.slug||verified.slug;if(match)store.remember(key,slug,Date.now()+300000);
  return {slug};
}
