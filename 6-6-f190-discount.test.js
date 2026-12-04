// f190: a discount must never create a remaining balance. remaining = final - paid, in every pay mode.
const X=require('../app/core.js');
const c=(d)=>({now:new Date(d+'T10:00:00+02:00'),rand:(n)=>require('crypto').randomBytes(n)});
let fail=0,pass=0;const ok=(l,v)=>{if(v)pass++;else{fail++;console.log('FAIL',l)}};
for(const pct of [5,10,20]){
 for(const mode of ['full','later-all','later-part','later-zero']){
  const S=X.newState();X.addMember(S,{name:'اختبار',phone:'01012345678'},c('2026-12-04'));
  X.openShiftOp(S,{type:'morning',cashier:'S3',open:'0'},c('2026-12-04'));
  const plan=S.plans[0],disc=Math.round(plan.price*pct)/100,fin=plan.price-disc;
  const paidIn={full:'','later-all':String(fin),'later-part':String(fin-50),'later-zero':'0'}[mode];
  const r=X.sell(S,{mem:S.mem[0].id,plan:plan.id,start:'2026-12-04',method:'نقدي',disc:String(disc),discWhy:'خصم',payMode:mode.startsWith('later')?'later':'full',paid:paidIn},c('2026-12-04'));
  ok(pct+'% '+mode+' sold',r.ok);if(!r.ok)continue;
  const sub=r.sub,owed=X.owed(S,sub),paid=X.paidOf(S,sub.id);
  const want={full:0,'later-all':0,'later-part':50,'later-zero':fin}[mode];
  ok(pct+'% '+mode+' final',sub.final===fin);
  ok(pct+'% '+mode+' owed='+owed+' want '+want,owed===want);
  ok(pct+'% '+mode+' owed==final-paid',Math.abs(owed-(fin-paid))<0.001);
  ok(pct+'% '+mode+' owed never equals discount unless truly unpaid',!(owed===disc&&want!==disc));
 }
}
{const S=X.newState();X.addMember(S,{name:'اختبار تاني',phone:'01012345678'},c('2026-12-04'));X.openShiftOp(S,{type:'morning',cashier:'S3',open:'0'},c('2026-12-04'));const pl=S.plans[0];const r=X.sell(S,{mem:S.mem[0].id,plan:pl.id,start:'2026-12-04',method:'نقدي',disc:String(pl.price*0.25),discWhy:'x',payMode:'full',paid:''},c('2026-12-04'));ok('25% over cap refused, nothing sold',!r.ok&&S.subs.length===0)}
{ // report counters: a refund is counted as refund, a plain stop is NOT called a refund
  const S=X.newState();X.addMember(S,{name:'عداد',phone:'01012345670'},c('2026-12-04'));X.addMember(S,{name:'عداد تاني',phone:'01012345671'},c('2026-12-04'));
  X.openShiftOp(S,{type:'morning',cashier:'S3',open:'1000'},c('2026-12-04'));
  const pl=S.plans[0];
  const a=X.sell(S,{mem:S.mem[0].id,plan:pl.id,start:'2026-12-04',method:'نقدي',disc:'0',payMode:'full',paid:''},c('2026-12-04'));
  const b=X.sell(S,{mem:S.mem[1].id,plan:pl.id,start:'2026-12-04',method:'نقدي',disc:'0',payMode:'full',paid:''},c('2026-12-04'));
  const rf=X.refund(S,{pay:S.pays[0].id,why:'اختبار'},c('2026-12-04'));
  const st=X.stopSub(S,{sub:b.sub.id,why:'اختبار'},c('2026-12-04'));
  const R=X.report(S,'2026-12-04','2026-12-04',c('2026-12-04').now);
  ok('refund ok + stop ok',rf.ok&&st.ok);
  ok('cancelledSubs counts only the refund',R.cancelledSubs===1);
  ok('stoppedSubs counts only the plain stop',R.stoppedSubs===1);
  ok('both cancelled subs owe 0',X.owed(S,a.sub)===0&&X.owed(S,b.sub)===0);
}
console.log('F190-DISCOUNT pass='+pass+' fail='+fail);process.exit(fail?1:0);
