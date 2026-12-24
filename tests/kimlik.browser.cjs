// Run against an isolated Next preview with 3011 and 8007 as the wallet and API ports.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const origin='http://127.0.0.1:3007'
  const ctx=await browser.newContext({serviceWorkers:'block'})
  let calls=0
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin&&req.resourceType()==='script')return route.fulfill({contentType:'application/javascript',body:''})
    if(url.origin===origin&&req.method()==='GET')return route.continue()
    if(url.origin==='http://127.0.0.1:3011'){
      if(!url.pathname.endsWith('/authorize'))return route.fulfill({body:'Loading'})
      const dest=new URL(url.searchParams.get('redirect_uri'))
      assert.equal(dest.origin,origin)
      dest.searchParams.set('state',url.searchParams.get('state'))
      dest.searchParams.set('code','test-code')
      return route.fulfill({contentType:'text/html',body:'<button onclick="location.href=\''+dest.href+'\'">Approve fixture</button>'})
    }
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'content-type,authorization','access-control-allow-methods':'POST,GET,OPTIONS'}
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204})
    if(url.origin==='http://127.0.0.1:8007'&&url.pathname==='/api/auth/wallet/callback'){
      calls++
      const data=req.postDataJSON()
      assert(data.code_verifier&&data.code==='test-code')
      return route.fulfill({headers,json:{status:'success',data:{token:'fixture-session'}}})
    }
    return route.fulfill({headers,json:{data:[]}})
  })
  const p=await ctx.newPage()
  p.on('pageerror',e=>console.log(e.name,e.message.slice(0,80)))
  p.setDefaultTimeout(18000)
  await p.goto(origin+(process.env.TEST_ALERT_LOCALE==='en'?'/en':'/'),{waitUntil:'domcontentloaded',timeout:60000})
  const login=p.locator('header button:visible').filter({hasText:/daxil ol|sign in|log in|login/i}).first()
  await login.waitFor()
  await p.waitForFunction(()=>Object.keys(document.querySelector('header')).some(k=>k.startsWith('__reactProps')))
  const next=p.waitForEvent('popup')
  await login.click()
  const popup=await next
  popup.on('pageerror',e=>console.log('popup',e.name,e.message.slice(0,70)))
  await popup.getByText('Approve fixture').click()
  await p.locator('header a[href$="/settings"]:visible').first().waitFor()
  assert.equal(await login.count(),0)
  assert.equal(calls,1)
  await p.reload({waitUntil:'domcontentloaded'})
  await p.locator('header a[href$="/settings"]:visible').first().waitFor()
  await p.evaluate(()=>{localStorage.removeItem('token');window.dispatchEvent(new Event('focus'))})
  await login.waitFor()
  console.log('Kimlik popup, single exchange, header update, reload and logout passed using intercepted services')
 }finally{await browser.close()}
})().catch(e=>{console.log(e.name,e.message.slice(0,220));process.exitCode=1})
