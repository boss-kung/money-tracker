const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
const src=fs.readFileSync(require.resolve('../app_v2.js'),'utf8')
function saveContext(future=false) {
 const card={id:'c',type:'credit',name:'Card'},source={id:'cash',type:'bank',balance:500}
 const fields={'cc-pay-wallet':{value:'cash'},'cc-pay-amount':{value:'1000'},'cc-pay-statement':{value:'selected-cycle'}}
 const errors=[]
 const ctx={S:{wallets:[card,source],transactions:future?[{id:'edit',type:'cc_payment',walletId:'cash',toWalletId:'c',amount:1000,date:'2026-07-01'}]:[],payingCardId:'c',editingCCPaymentId:future?'edit':null,page:'wallets'},App:{getCreditCardDueInfo:()=>({statement:{id:'oldest-cycle'}}),getCardStatement:()=>({id:'oldest-cycle'}),getCreditCardBillingState:()=>({statements:[{id:'selected-cycle'}]}),_isPostedTx:t=>t.date<='2026-06-03',getCCPaymentCashAmount:t=>t.amount,_showFieldError:(id,msg)=>errors.push(msg),getAvailableCashBalance:(id,{excludeTxId=''}={})=>{const w=id==='c'?card:source;const ex=ctx.S.transactions.find(t=>t.id===excludeTxId&&t.date<='2026-06-03');return Number(w.balance||0)+(ex&&ex.walletId===id?Number(ex.amount||0):0)},recalculateWalletBalances(){},closeOverlay(){},renderWallets(){}},walletById:id=>id==='c'?card:source,isCCPaymentSourceWallet:()=>true,Calc:{genId:()=> 'new'},document:{getElementById:id=>fields[id]||null,querySelector:()=>null},today:()=> '2026-06-03',localNow:()=>new Date().toISOString(),nextTransactionCreationSequence:()=>1,persist:()=>true,money:String,toast(){}}
 vm.runInNewContext(src.slice(src.indexOf('  App.saveCCPay = function()'),src.indexOf('  // ── Installment center + recurring due schedule')),ctx)
 return {ctx,fields,errors,source}
}
test('save uses explicitly selected statement',()=> {
 const {ctx,source}=saveContext();source.balance=5000;ctx.App.saveCCPay()
 assert.equal(ctx.S.transactions[0].statementId,'selected-cycle')
})
test('editing an unposted payment does not invent source balance',()=> {
 const {ctx,errors}=saveContext(true);ctx.App.saveCCPay()
 assert.equal(ctx.S.transactions[0].id,'edit')
 assert.ok(errors.some(e=>e.includes('ไม่เพียงพอ')))
})
test('persist failure rolls a newly saved payment back',()=> {
 const {ctx,source}=saveContext();source.balance=5000;ctx.persist=()=>false;ctx.App.saveCCPay()
 assert.equal(ctx.S.transactions.length,0)
})

test('new payment stores a real timestamp without a global nowISO helper',()=> {
 const {ctx,source}=saveContext();source.balance=5000
 assert.equal('nowISO' in ctx,false)
 assert.doesNotThrow(()=>ctx.App.saveCCPay())
 assert.ok(Number.isFinite(Date.parse(ctx.S.transactions[0].createdAt)))
})

test('insufficient funds error appears on visible amount when discount fields are hidden',()=> {
 const {ctx}=saveContext();let errorField=''
 ctx.App._showFieldError=id=>errorField=id
 ctx.App.saveCCPay()
 assert.equal(errorField,'cc-pay-amount')
})

test('a new payment hands the card detail its beam; an edit does not',()=> {
 const {ctx,source}=saveContext();source.balance=5000;ctx.App.saveCCPay()
 assert.deepEqual({...ctx.App._lastCCPay},{cardId:'c',fromId:'cash',amount:1000})
 const edit=saveContext(true);edit.source.balance=5000;edit.ctx.App.saveCCPay()
 assert.equal(edit.ctx.App._lastCCPay,null)
})

test('card detail plays the beam once, then rolls the due amount (spec §6.1)',()=> {
 const start=src.indexOf('  const _prevOpenCCDetail = App.openCCDetail?.bind(App)')
 const block=src.slice(start,src.indexOf('  // Showing hidden money',start))
 assert.ok(start>0)
 assert.match(block,/App\._lastCCPay = null/,'consumed so a later open stays still')
 assert.match(block,/m\.playFlow\(box\.querySelector\('\.cm-flow'\)\)\.then\(\(\) => \{\s*if \(amountEl\?\.isConnected\) m\.roll\(amountEl, target, \{ from: before \}\)/)
 assert.match(block,/fmt\(due \+ Number\(pay\.amount \|\| 0\)\)/,'spins from the amount before the payment')
 assert.match(block,/m\.leave\(box\)\.then\(\(\) => box\.remove\(\)\)/)
 assert.match(block,/if \(!m \|\| m\.reduced\(\) \|\| !ink/,'reduced motion and missing pieces skip the beam')
})
