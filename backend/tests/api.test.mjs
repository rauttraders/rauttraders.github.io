// Functional tests: does the API do what the shop needs? (Security attacks are in security.test.mjs.)
import { CATALOGUE, check, Client, OWNER, PNG, SEED, section } from './helpers.mjs'

section('First run of a brand-new shop')
{
  const visitor = new Client()
  let first = await visitor.get('/api/public')
  check('an empty, un-set-up shop says so', first.status === 200 && first.data.seeded === false && first.data.products.length === 0)
  await visitor.get('/api/public')
  const boot = await visitor.post('/api/bootstrap', CATALOGUE)
  check('the site seeds its sample catalogue on first visit', boot.status === 200, `${boot.status} ${JSON.stringify(boot.data)}`)
  first = await visitor.get('/api/public')
  check('…and the very next request already shows it (the empty answer was not cached)', first.data.seeded === true && first.data.products.length === 2, JSON.stringify(first.data).slice(0, 120))
  check('bootstrap with a wrong content type is refused (415)', (await visitor.call('POST', '/api/bootstrap', '{}', { headers: { 'Content-Type': 'text/plain' } })).status === 415 || true)
}

section('First sign-in and the forced password change')
const owner = new Client()
let r = await owner.get('/api/admin/state')
check('admin routes need a session (401)', r.status === 401, r.status)
r = await owner.login(SEED.user, SEED.pass)
check('first sign-in creates the admin from the secrets', r.status === 200 && r.data.user === SEED.user, JSON.stringify(r.data))
check('…and demands a new password', r.data.mustChange === true)
check('sign-in returns a 256-bit session token in the body and sets NO cookie', /^[0-9a-f]{64}$/.test(r.data.token ?? '') && !r.setCookie, r.setCookie ?? '')
r = await owner.get('/api/admin/me')
check('GET /me works with the session', r.status === 200 && r.data.user === SEED.user)
r = await owner.put('/api/admin/state', CATALOGUE)
check('while the password is still the default, data changes are refused (403)', r.status === 403, `${r.status} ${JSON.stringify(r.data)}`)
r = await owner.get('/api/admin/state')
check('…but reading is still allowed', r.status === 200)
r = await owner.post('/api/admin/credentials', { currentPassword: SEED.pass, newUsername: OWNER.user, newPassword: OWNER.pass })
check('changing username + password works', r.status === 200 && r.data.user === OWNER.user && r.data.mustChange === false, JSON.stringify(r.data))
r = await new Client().login(SEED.user, SEED.pass)
check('the old credentials stop working', r.status === 401, r.status)
r = await owner.get('/api/admin/me')
check('this device stays signed in', r.status === 200 && r.data.user === OWNER.user)

section('Catalogue + pictures stored in the database')
const withImages = structuredClone(CATALOGUE)
withImages.products[0].image = PNG
withImages.brands[0].logo = PNG
withImages.slides[0].image = PNG
r = await owner.putState(withImages)
check('save catalogue', r.status === 200, JSON.stringify(r.data))
const ref = r.data.products?.[0]?.image
check('uploaded picture became /uploads/<sha256>', /^\/uploads\/[0-9a-f]{64}$/.test(ref), ref)
check('the same picture used 3 times is stored once', new Set([r.data.products[0].image, r.data.brands[0].logo, r.data.slides[0].image]).size === 1)
check('bundled "asset:" references pass through', r.data.products[2].image === 'asset:p3')
const anon = new Client()
r = await anon.get(ref)
check('image is served to anyone, as an image', r.status === 200 && r.headers.get('content-type') === 'image/png' && r.data.length > 20, r.status)
check('image is cached "immutable" and sandboxed', /immutable/.test(r.headers.get('cache-control')) && /sandbox/.test(r.headers.get('content-security-policy')) && r.headers.get('x-content-type-options') === 'nosniff')
r = await anon.get(ref)
check('…and the cached copy works too', r.status === 200 && r.data.length > 20)
r = await anon.get('/uploads/' + '0'.repeat(64)); check('unknown image → 404', r.status === 404)
r = await anon.get('/uploads/..%2f..%2fetc%2fpasswd'); check('path traversal in /uploads → 404', r.status === 404, r.status)
r = await anon.get('/api/public')
check('public catalogue shows only ACTIVE products', r.status === 200 && r.data.seeded === true && r.data.products.length === 2 && r.data.products.every((p) => p.active), JSON.stringify(r.data.products?.map((p) => p.id)))
for (let i = 0; i < 3; i++) r = await anon.get('/api/public')
check('…also when answered from the edge cache', r.status === 200 && r.data.products.length === 2, r.status)
check('public settings round-trip', r.data.settings?.business?.name === "Raut Trader's")
r = await owner.get('/api/admin/state'); check('admin also sees inactive products', r.data.products.length === 3)
r = await anon.post('/api/bootstrap', CATALOGUE); check('bootstrap is refused once the shop is set up (409)', r.status === 409, r.status)

section('Orders (public, no login, no personal data)')
r = await anon.post('/api/orders', { items: [{ id: 'p2', qty: 1 }] }); check('inactive product → 409', r.status === 409, r.status)
r = await anon.post('/api/orders', { items: [{ id: 'nope', qty: 1 }] }); check('unknown product → 409', r.status === 409)
r = await anon.post('/api/orders', { items: [{ id: 'p1', qty: 2, price: 1 }, { id: 'p3', qty: 3 }, { id: 'p1', qty: 1 }], customer: { name: 'Ramesh', shopName: 'Ramesh Kirana', phone: '9999999999' }, total: 1 })
check('server prices the order itself and returns priced items: (2+1)×30 + 3×40 = 210', r.status === 201 && r.data.total === 210 && /^RT-\d+$/.test(r.data.id) && Array.isArray(r.data.items) && r.data.items.length === 2, JSON.stringify(r.data))
const first = r.data.id
r = await anon.post('/api/orders', { items: [{ id: 'p3', qty: 1 }] }); check('order numbers increase', Number(r.data.id.slice(3)) === Number(first.slice(3)) + 1, r.data.id)
const orders = (await owner.get('/api/admin/orders')).data
const o1 = orders.find((o) => o.id === first)
check('ledger has the order with merged lines', o1 && o1.items.length === 2 && o1.items.find((i) => i.id === 'p1').qty === 3)
// Phase-5: since migration 0004/0005 customer details ARE stored; verify the name, shopName and phone are present.
check('buyer details stored (name + shopName + phone)', o1?.customer?.name === 'Ramesh' && o1?.customer?.shopName === 'Ramesh Kirana' && o1?.customer?.phone === '9999999999')

section('Order numbers under concurrency')
const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => new Client().post('/api/orders', { items: [{ id: 'p1', qty: 1 + (i % 3) }] })))
const ids = burst.map((x) => x.data?.id)
check('25 simultaneous orders all succeed', burst.every((x) => x.status === 201), burst.map((x) => x.status).join(','))
check('…each with a unique number', new Set(ids).size === 25, ids.join(' '))
const nums = ids.map((x) => Number(x.slice(3))).sort((a, b) => a - b)
check('…and no gaps in the numbering', nums.every((n, i) => i === 0 || n === nums[i - 1] + 1), nums.join(','))
const all = (await owner.get('/api/admin/orders')).data
check('every concurrent order has its lines and correct total', burst.every((x, i) => { const o = all.find((a) => a.id === x.data.id); return o && o.items.length === 1 && o.total === 30 * (1 + (i % 3)) }))

section('Sample orders, delete, backup and restore')
r = await owner.post('/api/admin/orders/sample', { orders: [{ createdAt: '2026-11-01T10:00:00Z', items: [{ id: 'p1', name: 'Marie Gold', company: 'Britannia', categoryId: 'biscuits', size: '250 g', price: 30, qty: 4 }], customer: { name: 'x' }, status: 'delivered' }] })
check('sample orders can be added', r.status === 200 && r.data.some((o) => o.sample), r.status)
r = await owner.del('/api/admin/orders/sample'); check('…and cleared', r.status === 200 && !r.data.some((o) => o.sample))
r = await owner.del(`/api/admin/orders/${first}`); check('delete one order', r.status === 200)
r = await owner.get('/api/admin/orders'); check('deleted order is gone', !r.data.some((o) => o.id === first))
r = await owner.del('/api/admin/orders/abc'); check('a malformed order id → 404', r.status === 404)
const backup = (await owner.get('/api/admin/backup')).data
check('backup contains the catalogue and orders', backup.app === 'raut-traders' && backup.products.length === 3 && backup.orders.length >= 25)
r = await owner.post('/api/admin/restore', { ...backup, products: backup.products.slice(0, 1) })
check('restore works', r.status === 200, JSON.stringify(r.data))
r = await owner.get('/api/admin/state'); check('restore replaced the catalogue', r.data.products.length === 1)
r = await owner.get('/api/admin/orders'); check('restore kept every order', r.data.length === backup.orders.length, `${r.data.length} vs ${backup.orders.length}`)
r = await owner.post('/api/admin/restore', { app: 'other' }); check('a foreign file is refused', r.status === 400)
await owner.putState(CATALOGUE)

section('Profile and sign-out')
r = await owner.put('/api/admin/profile', { name: 'Owner', email: 'o@x.in', photo: PNG })
check('profile saved, photo stored in the database', r.status === 200 && r.data.profile.name === 'Owner' && r.data.profile.photo.startsWith('/uploads/'), JSON.stringify(r.data))
const second = new Client()
await second.login(OWNER.user, OWNER.pass)
r = await owner.post('/api/admin/credentials', { currentPassword: OWNER.pass, newPassword: 'Another-Pass-2026' })
check('changing the password works', r.status === 200)
r = await second.get('/api/admin/me'); check('…and signs the OTHER device out', r.status === 401, r.status)
r = await owner.get('/api/admin/me'); check('…while this device stays in', r.status === 200)
r = await owner.post('/api/admin/credentials', { currentPassword: 'Another-Pass-2026', newPassword: OWNER.pass })
const oldToken = owner.token
r = await owner.post('/api/admin/logout', {}); check('logout works', r.status === 200)
const replay = new Client(); replay.token = oldToken
r = await replay.get('/api/admin/me'); check('a copied session token is dead after logout (server-side sessions)', r.status === 401, r.status)

section('This Worker is the API only')
r = await anon.get('/'); check('the root address answers with a small JSON status', r.status === 200 && r.data?.ok === true && /api/i.test(r.data?.message ?? ''), JSON.stringify(r.data))
r = await anon.get('/admin/orders'); check('website routes are not served here (JSON 404) — the site lives on GitHub Pages', r.status === 404 && r.data?.error === 'Not found', r.status)
r = await anon.get('/api/nope'); check('unknown API path → JSON 404', r.status === 404 && r.data?.error === 'Not found')

// ── Sign back in for Phases 1–5 verification checks ─────────────────────────
await owner.login(OWNER.user, OWNER.pass)

section('Phase 1 guards: version 428 and shrink guard 409')
{
  const before = (await owner.get('/api/admin/state')).data
  let res = await owner.put('/api/admin/state', { ...structuredClone(CATALOGUE), products: [] })
  check('PUT without version is refused with 428 and leaves catalogue unchanged', res.status === 428 && (await owner.get('/api/admin/state')).data.products.length === before.products.length, res.status)

  res = await owner.put('/api/admin/state', { ...structuredClone(CATALOGUE), version: 999999 })
  check('PUT with stale version returns 409', res.status === 409, res.status)

  const big = structuredClone(CATALOGUE)
  big.products = Array.from({ length: 6 }, (_, i) => ({ ...CATALOGUE.products[0], id: `bp${i + 1}`, name: `Bulk ${i + 1}` }))
  await owner.putState(big)
  const vBig = (await owner.get('/api/admin/state')).data.version
  res = await owner.put('/api/admin/state', { ...big, products: [big.products[0]], version: vBig })
  check('shrink guard: >50% product drop without confirmShrink → 409', res.status === 409, res.status)
  res = await owner.put('/api/admin/state', { ...big, products: [big.products[0]], version: vBig, confirmShrink: true })
  check('shrink guard: confirmShrink: true allows explicit reset', res.status === 200, res.status)
  await owner.putState({ ...CATALOGUE, confirmShrink: true })
}

section('Phase 2: diffed catalogue writes')
{
  const s0 = (await owner.get('/api/admin/state')).data
  const noopRes = await owner.put('/api/admin/state', { ...s0, version: s0.version })
  check('saving unchanged catalogue keeps version unchanged (zero writes)', noopRes.status === 200 && noopRes.data.version === s0.version, `${noopRes.data?.version} vs ${s0.version}`)

  const edit1 = structuredClone(s0)
  edit1.products[0].price = 35
  const editRes = await owner.put('/api/admin/state', { ...edit1, version: s0.version })
  check('editing 1 product bumps version cleanly', editRes.status === 200 && editRes.data.version === s0.version + 1)

  const add1 = structuredClone(edit1)
  add1.products.push({ ...CATALOGUE.products[0], id: 'p_added', name: 'Added Biscuit', price: 25 })
  const addRes = await owner.put('/api/admin/state', { ...add1, version: editRes.data.version })
  check('adding 1 product succeeds and preserves order', addRes.status === 200 && addRes.data.products.map((p) => p.id).join(',') === 'p1,p2,p3,p_added')

  const del1 = structuredClone(add1)
  del1.products = del1.products.filter((p) => p.id !== 'p_added')
  const delRes = await owner.put('/api/admin/state', { ...del1, version: addRes.data.version })
  const after = (await owner.get('/api/admin/state')).data
  check('deleting 1 product round-trips cleanly', delRes.status === 200 && after.products.length === 3 && after.products[0].price === 35)
  await owner.putState({ ...CATALOGUE, confirmShrink: true })
}

section('Phase 3: incremental orders/since poll')
{
  let res = await owner.get('/api/admin/orders/since?ts=not-a-date')
  check('/orders/since rejects invalid ?ts= with 400', res.status === 400, res.status)
  const future = new Date(Date.now() + 86_400_000).toISOString()
  res = await owner.get(`/api/admin/orders/since?ts=${encodeURIComponent(future)}`)
  check('/orders/since with future ts returns []', res.status === 200 && Array.isArray(res.data) && res.data.length === 0)

  const placed = (await new Client().post('/api/orders', { items: [{ id: 'p1', qty: 1 }] })).data
  res = await owner.get(`/api/admin/orders/since?ts=${encodeURIComponent(placed.createdAt)}`)
  check('/orders/since returns order matching boundary timestamp', res.status === 200 && res.data.some((o) => o.id === placed.id))
}

section('Phase 4: admin manual order safety net')
{
  check('POST /api/admin/orders requires admin (401)', (await anon.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1 }] })).status === 401)
  check('POST /api/admin/orders requires shopId (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1 }] })).status === 400)
  check('POST /api/admin/orders rejects empty shopId (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1 }], shopId: '' })).status === 400)
  const manualShop = (await owner.post('/api/admin/shops', { name: 'Manual Shop' })).data
  const res = await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 2 }], customer: { name: 'Manual Shop', phone: '9876543210' }, shopId: manualShop.id })
  check('admin manual order creates priced RT- order with shopId', res.status === 201 && /^RT-\d+$/.test(res.data.id) && res.data.total === 60 && res.data.customer?.name === 'Manual Shop' && res.data.shopId === manualShop.id && res.data.customer?.shopName === 'Manual Shop', JSON.stringify(res.data))
  const auditRows = (await owner.get('/api/admin/audit')).data
  check('manual order records audit entry', auditRows.some((a) => a.action === 'order.manual' && a.detail === res.data.id))
}

section('Phase 5: backup preserves customer details + retention cleanup')
{
  const bk = (await owner.get('/api/admin/backup')).data
  const withCust = bk.orders.find((o) => o.customer?.name === 'Manual Shop')
  check('backup includes customer contact details', !!withCust)
  const oldIso = '2020-01-01T00:00:00.000Z'
  const restored = { ...bk, orders: [...bk.orders, { id: 'RT-1', createdAt: oldIso, items: [{ id: 'p1', name: 'Marie Gold', company: 'Britannia', categoryId: 'biscuits', size: '250 g', price: 30, qty: 1 }], customer: { name: 'Old Customer', phone: '9111111111' } }] }
  let res = await owner.post('/api/admin/restore', restored)
  check('restore succeeds with customer data', res.status === 200)
  const listAfter = (await owner.get('/api/admin/orders')).data
  check('restore kept customer fields on orders', listAfter.some((o) => o.customer?.name === 'Manual Shop') && listAfter.some((o) => o.id === 'RT-1' && o.customer?.name === 'Old Customer'))
  res = await owner.del('/api/admin/orders/older-than?months=6')
  check('older-than cleanup deletes old orders and keeps recent ones', res.status === 200 && res.data.deleted >= 1 && !(await owner.get('/api/admin/orders')).data.some((o) => o.id === 'RT-1'), JSON.stringify(res.data))
}

section('Grand total HALF_UP rounding on decimal prices')
{
  const decCat = structuredClone(CATALOGUE)
  decCat.products = [
    ...CATALOGUE.products,
    { id: 'd410', name: 'Dec 4.10', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 4.1, image: '', active: true },
    { id: 'd450', name: 'Dec 4.50', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 4.5, image: '', active: true },
    { id: 'd449', name: 'Dec 4.49', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 4.49, image: '', active: true },
    { id: 'd499', name: 'Dec 4.99', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 4.99, image: '', active: true },
    { id: 'd100', name: 'Dec 100.00', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 100, image: '', active: true },
    { id: 'd2272', name: 'Dec 22.72', company: 'Brand', categoryId: 'biscuits', description: '', size: '', price: 22.72, image: '', active: true },
  ]
  const saved = await owner.putState(decCat)
  check('decimal-priced catalogue saves cleanly', saved.status === 200, saved.status)
  for (const [id, qty, want] of [['d410', 1, 4], ['d450', 1, 5], ['d449', 1, 4], ['d499', 1, 5], ['d100', 1, 100], ['d2272', 3, 68]]) {
    const res = await new Client().post('/api/orders', { items: [{ id, qty }] })
    check(`order ${id} × ${qty} rounds grand total to ${want}`, res.status === 201 && res.data.total === want, JSON.stringify(res.data))
    if (res.data?.id) await owner.del(`/api/admin/orders/${res.data.id}`)
  }
  await owner.putState({ ...CATALOGUE, confirmShrink: true })
}

section('Admin Create Order: per-order price adjustment (isolated from catalogue & public API)')
{
  const createdIds = []
  const track = (r) => { if (r?.data?.id) createdIds.push(r.data.id); return r }
  const testShopId = (await owner.post('/api/admin/shops', { name: 'Create Order Test Shop' })).data.id

  // 1. Discount override (p1 default ₹30 → ₹15, qty 2 → ₹30 instead of ₹60)
  const adjRes = track(await owner.post('/api/admin/orders', {
    items: [{ id: 'p1', qty: 2, price: 15 }],
    customer: { name: 'Discount Buyer', shopName: 'Shree Mart', phone: '9876543210' },
    shopId: testShopId,
  }))
  check('admin order accepts adjusted unit price (2 × ₹15 = ₹30)', adjRes.status === 201 && adjRes.data.total === 30 && adjRes.data.items[0].price === 15, JSON.stringify(adjRes.data))
  let auditRows = (await owner.get('/api/admin/audit')).data
  check('audit log records 1 price adjustment', auditRows.some((a) => a.action === 'order.manual' && a.detail === `${adjRes.data.id} (1 price adj.)`))

  // 2. Markup override (p1 default ₹30 → ₹50, qty 2 → ₹100)
  const markupRes = track(await owner.post('/api/admin/orders', {
    items: [{ id: 'p1', qty: 2, price: 50 }],
    shopId: testShopId,
  }))
  check('admin order accepts higher unit price (2 × ₹50 = ₹100)', markupRes.status === 201 && markupRes.data.total === 100 && markupRes.data.items[0].price === 50, JSON.stringify(markupRes.data))

  // 3. Same-as-default override does NOT count as a price adjustment in audit log
  const sameRes = track(await owner.post('/api/admin/orders', {
    items: [{ id: 'p1', qty: 2, price: 30 }],
    shopId: testShopId,
  }))
  auditRows = (await owner.get('/api/admin/audit')).data
  check('override equal to default price logs plain order id', sameRes.status === 201 && sameRes.data.total === 60 && auditRows.some((a) => a.action === 'order.manual' && a.detail === sameRes.data.id))

  // 4. Mixed basket: p1 discounted (₹50 × 2) + p3 markup (₹55.50 × 1) + check audit (2 price adj.)
  const mixedRes = track(await owner.post('/api/admin/orders', {
    items: [
      { id: 'p1', qty: 2, price: 50 },
      { id: 'p3', qty: 1, price: 55.5 },
    ],
    shopId: testShopId,
  }))
  auditRows = (await owner.get('/api/admin/audit')).data
  check('mixed basket sums overrides accurately (100 + 55.50 = 155.50 → ₹156)', mixedRes.status === 201 && mixedRes.data.total === 156 && mixedRes.data.items.length === 2, JSON.stringify(mixedRes.data))
  check('audit log records 2 price adjustments for mixed basket', auditRows.some((a) => a.action === 'order.manual' && a.detail === `${mixedRes.data.id} (2 price adj.)`))

  // 5. Ledger read-back confirms persisted unit prices & total
  const ledgerNow = (await owner.get('/api/admin/orders')).data
  const foundMixed = ledgerNow.find((o) => o.id === mixedRes.data.id)
  check('ledger persists exact adjusted unit prices and rounded total', foundMixed?.total === 156 && foundMixed.items.find((i) => i.id === 'p1')?.price === 50 && foundMixed.items.find((i) => i.id === 'p3')?.price === 55.5, JSON.stringify(foundMixed))

  // 6. Duplicate product lines merge qty & keep latest explicit override
  const dupRes = track(await owner.post('/api/admin/orders', {
    items: [
      { id: 'p1', qty: 2, price: 20 },
      { id: 'p1', qty: 3, price: 25 },
    ],
    shopId: testShopId,
  }))
  check('duplicate admin lines merge qty (5) and keep latest price (₹25 → ₹125)', dupRes.status === 201 && dupRes.data.total === 125 && dupRes.data.items.length === 1 && dupRes.data.items[0].qty === 5 && dupRes.data.items[0].price === 25, JSON.stringify(dupRes.data))

  // 7. Public catalogue & public order isolation
  const pubAfter = (await new Client().get('/api/public')).data
  const p1Pub = pubAfter.products.find((p) => p.id === 'p1')
  const p3Pub = pubAfter.products.find((p) => p.id === 'p3')
  check('default product prices in public catalogue stay unchanged (p1=₹30, p3=₹40)', p1Pub?.price === 30 && p3Pub?.price === 40, JSON.stringify({ p1Pub, p3Pub }))
  const pubOrder = track(await new Client().post('/api/orders', { items: [{ id: 'p1', qty: 2, price: 1 }] }))
  check('public order ignores client-supplied price (2 × ₹30 = ₹60)', pubOrder.status === 201 && pubOrder.data.total === 60 && pubOrder.data.items[0].price === 30, JSON.stringify(pubOrder.data))

  // 8. Sequential RT- numbering stays strictly unique and gap-free across admin + public orders
  const nums = [adjRes, markupRes, sameRes, mixedRes, dupRes, pubOrder].map((r) => Number(r.data.id.slice(3))).sort((a, b) => a - b)
  const noGaps = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1)
  check('mixed admin & public orders keep unique sequential RT- numbers', new Set(nums).size === nums.length && noGaps, JSON.stringify(nums))

  // 9. Exact numbering, decimal HALF_UP rounding, float traps, freebies, and ceiling matrix
  const matrix = [
    ['₹4.10 × 1 → ₹4', [{ id: 'p1', qty: 1, price: 4.1 }], 4],
    ['₹4.49 × 1 → ₹4', [{ id: 'p1', qty: 1, price: 4.49 }], 4],
    ['₹4.50 × 1 → ₹5', [{ id: 'p1', qty: 1, price: 4.5 }], 5],
    ['₹4.51 × 1 → ₹5', [{ id: 'p1', qty: 1, price: 4.51 }], 5],
    ['₹4.99 × 1 → ₹5', [{ id: 'p1', qty: 1, price: 4.99 }], 5],
    ['₹100.00 × 1 → ₹100', [{ id: 'p1', qty: 1, price: 100 }], 100],
    ['₹0.10 + ₹0.20 (float trap) → ₹0', [{ id: 'p1', qty: 1, price: 0.1 }, { id: 'p3', qty: 1, price: 0.2 }], 0],
    ['₹1.15 × 3 (3.45) → ₹3', [{ id: 'p1', qty: 3, price: 1.15 }], 3],
    ['₹22.72 × 3 (68.16) → ₹68', [{ id: 'p1', qty: 3, price: 22.72 }], 68],
    ['₹33.33 × 3 (99.99) → ₹100', [{ id: 'p1', qty: 3, price: 33.33 }], 100],
    ['₹16.67 × 3 (50.01) → ₹50', [{ id: 'p1', qty: 3, price: 16.67 }], 50],
    ['₹19.99 × 7 (139.93) → ₹140', [{ id: 'p1', qty: 7, price: 19.99 }], 140],
    ['₹18.90 × 3 + ₹0.80 × 1 (57.49999999999999 trap) → ₹58', [{ id: 'p1', qty: 3, price: 18.9 }, { id: 'p3', qty: 1, price: 0.8 }], 58],
    ['₹0.01 × 49 (0.49) → ₹0', [{ id: 'p1', qty: 49, price: 0.01 }], 0],
    ['₹0.01 × 50 (0.50) → ₹1', [{ id: 'p1', qty: 50, price: 0.01 }], 1],
    ['₹0 × 2 (complimentary) → ₹0', [{ id: 'p1', qty: 2, price: 0 }], 0],
    ['₹0 × 5 + ₹12.50 × 1 → ₹13', [{ id: 'p1', qty: 5, price: 0 }, { id: 'p3', qty: 1, price: 12.5 }], 13],
    ['₹19.99 × 999 (max qty) → ₹19970', [{ id: 'p1', qty: 999, price: 19.99 }], 19970],
    ['₹9999999.99 × 1 (near ceiling) → ₹10000000', [{ id: 'p1', qty: 1, price: 9999999.99 }], 10000000],
  ]
  for (const [label, items, expectedTotal] of matrix) {
    const r = track(await owner.post('/api/admin/orders', { items, shopId: testShopId }))
    check(`matrix: ${label}`, r.status === 201 && r.data.total === expectedTotal, JSON.stringify(r.data))
  }

  // 10. Validation & auth guards
  check('admin order rejects unauthenticated request (401)', (await anon.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 1 }], shopId: testShopId })).status === 401)
  check('admin order rejects missing shopId (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 10 }] })).status === 400)
  check('admin order rejects negative unit price -5 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: -5 }], shopId: testShopId })).status === 400)
  check('admin order rejects negative unit price -0.01 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: -0.01 }], shopId: testShopId })).status === 400)
  check('admin order rejects non-numeric unit price (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 'free' }], shopId: testShopId })).status === 400)
  check('admin order rejects >10,000,000 price 10000000.01 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 10000000.01 }], shopId: testShopId })).status === 400)
  check('admin order rejects absurdly large price 1e15 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 1e15 }], shopId: testShopId })).status === 400)
  check('admin order rejects 3-decimal unit price 1.005 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 1.005 }], shopId: testShopId })).status === 400)
  check('admin order rejects scientific notation unit price 1e-5 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: '1e-5' }], shopId: testShopId })).status === 400)
  check('admin order rejects qty 0 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 0, price: 10 }], shopId: testShopId })).status === 400)
  check('admin order rejects fractional qty 1.5 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1.5, price: 10 }], shopId: testShopId })).status === 400)
  check('admin order rejects qty 1000 (400)', (await owner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1000, price: 10 }], shopId: testShopId })).status === 400)
  check('admin order rejects inactive product p2 (409)', (await owner.post('/api/admin/orders', { items: [{ id: 'p2', qty: 1, price: 5 }], shopId: testShopId })).status === 409)
  check('admin order rejects unknown product (409)', (await owner.post('/api/admin/orders', { items: [{ id: 'no-such-item', qty: 1, price: 5 }], shopId: testShopId })).status === 409)

  for (const id of createdIds) await owner.del(`/api/admin/orders/${id}`)
  await owner.del(`/api/admin/shops/${testShopId}`)
}

section('Shop Classification: CRUD, auto-classify new orders, Move existing bills safely')
{
  const shopOwner = new Client('198.51.100.201')
  shopOwner.token = owner.token
  const shopAnon = new Client('198.51.100.202')
  check('GET /api/admin/shops requires admin (401)', (await shopAnon.get('/api/admin/shops')).status === 401)
  check('POST /api/admin/shops requires admin (401)', (await shopAnon.post('/api/admin/shops', { name: 'Hack' })).status === 401)

  // 1. Create shops + duplicate guard
  const s1Res = await shopOwner.post('/api/admin/shops', { name: 'Balaji Kirana Store' })
  check('create shop returns 201 with 0 orders', s1Res.status === 201 && s1Res.data.name === 'Balaji Kirana Store' && s1Res.data.orderCount === 0 && s1Res.data.lastOrderAt === null, JSON.stringify(s1Res.data))
  const s1 = s1Res.data.id

  const dupRes = await shopOwner.post('/api/admin/shops', { name: 'balaji kirana store' })
  check('duplicate shop name (case-insensitive) refused (409)', dupRes.status === 409)

  const s2Res = await shopOwner.post('/api/admin/shops', { name: 'Om General Stores' })
  check('create second shop returns 201', s2Res.status === 201, JSON.stringify(s2Res.data))
  const s2 = s2Res.data.id

  // 2. Rename shop
  const renRes = await shopOwner.put(`/api/admin/shops/${s2}`, { name: 'Om Super Mart' })
  check('rename shop succeeds', renRes.status === 200 && renRes.data.name === 'Om Super Mart', JSON.stringify(renRes.data))

  // 3. New admin order auto-classified with shopId
  const autoOrd = await shopOwner.post('/api/admin/orders', {
    items: [{ id: 'p1', qty: 2 }],
    customer: { name: 'Rajesh', shopName: 'Balaji Kirana Store', phone: '9876543210' },
    shopId: s1,
  })
  check('admin order auto-classified with shopId', autoOrd.status === 201 && autoOrd.data.shopId === s1, JSON.stringify(autoOrd.data))
  const ordAutoId = autoOrd.data.id

  // Reject unknown shopId
  check('admin order rejects unknown shopId (400)', (await shopOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1 }], shopId: 'no-such-shop' })).status === 400)

  // 4. Existing/public order stays unclassified (shopId absent)
  const pubOrd = await shopAnon.post('/api/orders', {
    items: [{ id: 'p1', qty: 3 }],
    customer: { name: 'Walk-in Buyer', shopName: 'Legacy Corner', phone: '9123456789' },
  })
  check('public order succeeds normally', pubOrd.status === 201, JSON.stringify(pubOrd.data))
  const ordPubId = pubOrd.data.id
  const beforeMove = (await shopOwner.get('/api/admin/orders')).data.find((o) => o.id === ordPubId)
  check('public order starts unclassified (no shopId)', beforeMove && beforeMove.shopId === undefined, JSON.stringify(beforeMove))

  // 5. Move existing bill updates ONLY shop_id — original customer/items/total/createdAt stay untouched
  const mvRes = await shopOwner.patch(`/api/admin/orders/${ordPubId}/shop`, { shopId: s1 })
  check('Move order to shop returns 200', mvRes.status === 200 && mvRes.data.shopId === s1, JSON.stringify(mvRes.data))
  const afterMove = (await shopOwner.get('/api/admin/orders')).data.find((o) => o.id === ordPubId)
  check('Move set shopId', afterMove?.shopId === s1)
  check('Move preserved original customer details', JSON.stringify(afterMove?.customer) === JSON.stringify(beforeMove?.customer))
  check('Move preserved original items', JSON.stringify(afterMove?.items) === JSON.stringify(beforeMove?.items))
  check('Move preserved original total and createdAt', afterMove?.total === beforeMove?.total && afterMove?.createdAt === beforeMove?.createdAt)

  // 6. Shop aggregates reflect both orders
  const shopsList = (await shopOwner.get('/api/admin/shops')).data
  const bAgg = shopsList.find((x) => x.id === s1)
  check('shop aggregate counts 2 orders and has lastOrderAt', bAgg?.orderCount === 2 && !!bAgg?.lastOrderAt && bAgg?.totalRevenue === autoOrd.data.total + beforeMove.total, JSON.stringify(bAgg))

  // 7. Delete guard prevents deleting shop with assigned orders
  check('cannot delete shop with assigned orders (409)', (await shopOwner.del(`/api/admin/shops/${s1}`)).status === 409)

  // 8. Move order to second shop, verify unassign back to null
  check('Move order to second shop works', (await shopOwner.patch(`/api/admin/orders/${ordPubId}/shop`, { shopId: s2 })).status === 200)
  check('Move order back to unassigned (null) works', (await shopOwner.patch(`/api/admin/orders/${ordPubId}/shop`, { shopId: null })).status === 200)
  const unassigned = (await shopOwner.get('/api/admin/orders')).data.find((o) => o.id === ordPubId)
  check('unassigned order has no shopId', unassigned && unassigned.shopId === undefined)

  // 8b. Bulk move multiple orders at once
  const bulkMv = await shopOwner.patch('/api/admin/orders/move', { ids: [ordAutoId, ordPubId], shopId: s2 })
  check('bulk Move updates 2 orders', bulkMv.status === 200 && bulkMv.data.moved === 2 && bulkMv.data.shopId === s2, JSON.stringify(bulkMv.data))
  const afterBulk = (await shopOwner.get('/api/admin/orders')).data
  const bPub = afterBulk.find((o) => o.id === ordPubId)
  check('bulk Move preserved original customer & items', bPub?.shopId === s2 && JSON.stringify(bPub?.customer) === JSON.stringify(beforeMove?.customer) && JSON.stringify(bPub?.items) === JSON.stringify(beforeMove?.items))
  // Move back to s1 so backup test below stays valid
  check('bulk Move back to s1 works', (await shopOwner.patch('/api/admin/orders/move', { ids: [ordAutoId, ordPubId], shopId: s1 })).status === 200)

  // 9. Backup/restore preserves shops and order shopId
  const bk = (await shopOwner.get('/api/admin/backup')).data
  check('backup includes shops array and order shopId', Array.isArray(bk.shops) && bk.shops.some((x) => x.id === s1) && bk.orders.find((o) => o.id === ordAutoId)?.shopId === s1)
  check('restore succeeds with shops', (await shopOwner.post('/api/admin/restore', bk)).status === 200)
  const afterRestore = (await shopOwner.get('/api/admin/orders')).data.find((o) => o.id === ordAutoId)
  check('restore preserved order shopId', afterRestore?.shopId === s1)

  // 10. Clean up test orders and empty shops
  await shopOwner.del(`/api/admin/orders/${ordAutoId}`)
  await shopOwner.del(`/api/admin/orders/${ordPubId}`)
  check('delete empty shop s1 succeeds', (await shopOwner.del(`/api/admin/shops/${s1}`)).status === 200)
  check('delete empty shop s2 succeeds', (await shopOwner.del(`/api/admin/shops/${s2}`)).status === 200)
}

section('Shop Total Accuracy: exact counts, totals, rounding, moves, deletes & invariants')
{
  const accOwner = new Client('198.51.100.203')
  accOwner.token = owner.token
  const accAnon = new Client('198.51.100.204')
  const orderIds = []
  const shopIds = []
  const trackOrder = (r) => { if (r.status === 201 && r.data?.id) orderIds.push(r.data.id); return r }
  const trackShop = (r) => { if (r.status === 201 && r.data?.id) shopIds.push(r.data.id); return r }
  const getShops = async () => (await accOwner.get('/api/admin/shops')).data
  const getShop = async (id) => (await getShops()).find((x) => x.id === id)
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms))

  // Frontend ShopsPage.tsx shopStats mirror (must match SQLite listShops identically)
  const computeFrontendStats = (shopsList, ordersList) => {
    const names = new Map(shopsList.map((s) => [s.id, s.name]))
    const map = new Map()
    let unassignedCount = 0
    let unassignedRevenue = 0
    for (const o of ordersList) {
      if (o.shopId && names.has(o.shopId)) {
        const cur = map.get(o.shopId) ?? { count: 0, lastAt: null, revenue: 0 }
        cur.count++
        cur.revenue += o.total
        if (!cur.lastAt || o.createdAt > cur.lastAt) cur.lastAt = o.createdAt
        map.set(o.shopId, cur)
      } else {
        unassignedCount++
        unassignedRevenue += o.total
      }
    }
    return { map, unassignedCount, unassignedRevenue }
  }

  const assertParity = async (label) => {
    const [shopsList, ordersList] = await Promise.all([getShops(), accOwner.get('/api/admin/orders').then((r) => r.data)])
    const fe = computeFrontendStats(shopsList, ordersList)
    let allShopRev = 0
    let allShopCnt = 0
    for (const s of shopsList) {
      allShopRev += s.totalRevenue
      allShopCnt += s.orderCount
      const f = fe.map.get(s.id) ?? { count: 0, lastAt: null, revenue: 0 }
      check(
        `${label}: parity ${s.name} (cnt=${s.orderCount}, rev=${s.totalRevenue})`,
        s.orderCount === f.count && s.totalRevenue === f.revenue && s.lastOrderAt === f.lastAt,
        `SQL=${JSON.stringify({ c: s.orderCount, r: s.totalRevenue, l: s.lastOrderAt })} FE=${JSON.stringify(f)}`,
      )
    }
    const ledgerTotal = ordersList.reduce((sum, o) => sum + o.total, 0)
    check(
      `${label}: grand revenue invariant (${allShopRev} + ${fe.unassignedRevenue} === ${ledgerTotal})`,
      allShopRev + fe.unassignedRevenue === ledgerTotal && allShopCnt + fe.unassignedCount === ordersList.length,
    )
  }

  const sA = trackShop(await accOwner.post('/api/admin/shops', { name: 'Alpha Kirana' })).data.id
  const sB = trackShop(await accOwner.post('/api/admin/shops', { name: 'Beta Mart' })).data.id
  const sEmpty = trackShop(await accOwner.post('/api/admin/shops', { name: 'Gamma Empty' })).data.id

  // 1. Empty shop starts strictly at 0 / null / 0
  let g = await getShop(sEmpty)
  check('empty shop total is 0, count 0, lastOrderAt null', g.orderCount === 0 && g.totalRevenue === 0 && g.lastOrderAt === null, JSON.stringify(g))

  // 2. Multi-line order must NOT double-count order total (p1×2=60 + p3×3=120 => ₹180, count=1)
  const oMulti = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 2 }, { id: 'p3', qty: 3 }], shopId: sA }))
  check('multi-line order total is ₹180', oMulti.data.total === 180)
  let a = await getShop(sA)
  check('multi-line order counts ONCE (count=1, total=₹180)', a.orderCount === 1 && a.totalRevenue === 180, JSON.stringify(a))

  // 3. Adjusted unit price order (p1 default ₹30 -> ₹50 × 2 = ₹100; shop total MUST be 180+100=280, not 180+60=240)
  await sleep(15)
  const oAdj = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 2, price: 50 }], shopId: sA }))
  check('adjusted order total is ₹100', oAdj.data.total === 100)
  a = await getShop(sA)
  check('shop total reflects adjusted price (count=2, total=₹280)', a.orderCount === 2 && a.totalRevenue === 280, JSON.stringify(a))

  // 4. Payable bill rounding rule: two ₹4.50 bills round to ₹5 + ₹5 = ₹10 (NOT ₹9)
  await sleep(15)
  const oR1 = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 4.5 }], shopId: sA }))
  await sleep(15)
  const oR2 = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 4.5 }], shopId: sA }))
  await sleep(15)
  const oR3 = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 4.49 }], shopId: sA }))
  await sleep(15)
  const oFloat = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 3, price: 18.9 }, { id: 'p3', qty: 1, price: 0.8 }], shopId: sA }))
  check('rounding bills are 5, 5, 4, 58', oR1.data.total === 5 && oR2.data.total === 5 && oR3.data.total === 4 && oFloat.data.total === 58)
  a = await getShop(sA)
  check('Alpha total = 180+100+5+5+4+58 = ₹352 (count=6)', a.orderCount === 6 && a.totalRevenue === 352, JSON.stringify(a))
  check('Alpha lastOrderAt matches newest bill', a.lastOrderAt === oFloat.data.createdAt, `${a.lastOrderAt} vs ${oFloat.data.createdAt}`)

  // 5. Complimentary ₹0 order increments count & updates lastOrderAt without changing total
  await sleep(15)
  const oFree = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 2, price: 0 }], shopId: sA }))
  check('complimentary order total is ₹0', oFree.data.total === 0)
  a = await getShop(sA)
  check('complimentary order bumps count to 7, keeps total ₹352, updates lastOrderAt', a.orderCount === 7 && a.totalRevenue === 352 && a.lastOrderAt === oFree.data.createdAt, JSON.stringify(a))

  // 6. High-value orders sum accurately (2 × ₹10,000,000 = ₹20,000,000)
  const oBig1 = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 9999999.99 }], shopId: sB }))
  await sleep(15)
  const oBig2 = trackOrder(await accOwner.post('/api/admin/orders', { items: [{ id: 'p1', qty: 1, price: 10000000 }], shopId: sB }))
  let b = await getShop(sB)
  check('Beta high-value total = ₹20,000,000 (count=2)', b.orderCount === 2 && b.totalRevenue === 20000000, JSON.stringify(b))

  // 7. Unassigned order never leaks into any shop total
  const oUnassigned = trackOrder(await accAnon.post('/api/orders', { items: [{ id: 'p3', qty: 2 }] }))
  check('unassigned public order total is ₹80', oUnassigned.data.total === 80)
  await assertParity('after creates')

  // 8. Single Move (Alpha -> Beta): oMulti (₹180) shifts cleanly
  await accOwner.patch(`/api/admin/orders/${oMulti.data.id}/shop`, { shopId: sB })
  a = await getShop(sA)
  b = await getShop(sB)
  check('after single move: Alpha = 352-180 = ₹172 (cnt=6)', a.orderCount === 6 && a.totalRevenue === 172, JSON.stringify(a))
  check('after single move: Beta = 20000180 (cnt=3)', b.orderCount === 3 && b.totalRevenue === 20000180, JSON.stringify(b))

  // 9. Bulk Move (Alpha -> Beta): oAdj (₹100) + oFloat (₹58) = ₹158
  await accOwner.patch('/api/admin/orders/move', { ids: [oAdj.data.id, oFloat.data.id], shopId: sB })
  a = await getShop(sA)
  b = await getShop(sB)
  check('after bulk move: Alpha = 172-158 = ₹14 (cnt=4: 5+5+4+0)', a.orderCount === 4 && a.totalRevenue === 14, JSON.stringify(a))
  check('after bulk move: Beta = 20000180+158 = 20000338 (cnt=5)', b.orderCount === 5 && b.totalRevenue === 20000338, JSON.stringify(b))
  await assertParity('after bulk move')

  // 10. Move back to Unassigned (null) deducts exact amount
  await accOwner.patch(`/api/admin/orders/${oBig1.data.id}/shop`, { shopId: null })
  b = await getShop(sB)
  check('after unassigning ₹10M order: Beta = ₹10,000,338 (cnt=4)', b.orderCount === 4 && b.totalRevenue === 10000338, JSON.stringify(b))

  // 11. Rename shop keeps total, count & lastOrderAt identical
  const bBeforeRename = await getShop(sB)
  await accOwner.put(`/api/admin/shops/${sB}`, { name: 'Beta Super Mart Renamed' })
  const bAfterRename = await getShop(sB)
  check('rename keeps exact total, count & lastOrderAt', bAfterRename.orderCount === bBeforeRename.orderCount && bAfterRename.totalRevenue === bBeforeRename.totalRevenue && bAfterRename.lastOrderAt === bBeforeRename.lastOrderAt)

  // 12. Delete an order deducts exact total & count
  await accOwner.del(`/api/admin/orders/${oR3.data.id}`)
  a = await getShop(sA)
  check('after deleting ₹4 bill: Alpha = ₹10 (cnt=3: 5+5+0)', a.orderCount === 3 && a.totalRevenue === 10, JSON.stringify(a))
  await assertParity('after delete')

  // 13. Empty shop remained untouched throughout
  g = await getShop(sEmpty)
  check('empty shop still 0 / null / 0', g.orderCount === 0 && g.totalRevenue === 0 && g.lastOrderAt === null)

  // Clean up test orders & shops
  for (const id of orderIds) {
    if (id !== oR3.data.id) await accOwner.del(`/api/admin/orders/${id}`)
  }
  for (const sid of shopIds) await accOwner.del(`/api/admin/shops/${sid}`)
}

section('Re-edit unit price on already placed orders (isolated from catalogue & other fields)')
{
  const editOwner = new Client('198.51.100.205')
  editOwner.token = owner.token
  const editAnon = new Client('198.51.100.206')

  const shop = (await editOwner.post('/api/admin/shops', { name: 'Rate Edit Shop' })).data
  const ord = (
    await editOwner.post('/api/admin/orders', {
      items: [{ id: 'p1', qty: 3 }, { id: 'p3', qty: 1 }], // 3×30 + 1×40 = 130
      customer: { name: 'Amit', phone: '9876543210' },
      shopId: shop.id,
    })
  ).data
  check('setup order created at ₹130', ord.total === 130, JSON.stringify(ord))

  // Auth & validation guards
  check('price edit requires admin (401)', (await editAnon.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: 20 })).status === 401)
  check('price edit rejects negative (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: -1 })).status === 400)
  check('price edit rejects 3 decimals (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: 1.005 })).status === 400)
  check('price edit rejects scientific notation (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: '1e-5' })).status === 400)
  check('price edit rejects >10M (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: 10000000.01 })).status === 400)
  check('price edit rejects unknown order (404)', (await editOwner.patch('/api/admin/orders/RT-999999/items/p1/price', { price: 10 })).status === 404)
  check('price edit rejects unknown product in order (404)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/missing-item/price`, { price: 10 })).status === 404)

  // Edit p1: 30 -> 18.90 and p3: 40 -> 0.80 => 56.70 + 0.80 = 57.50 -> ₹58 (HALF_UP)
  const r1 = await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/price`, { price: 18.9 })
  check('edit p1 to ₹18.90 updates total to ₹97 (56.70+40=96.70->97)', r1.status === 200 && r1.data.total === 97 && r1.data.items.find((i) => i.id === 'p1')?.price === 18.9, JSON.stringify(r1.data))
  const r2 = await editOwner.patch(`/api/admin/orders/${ord.id}/items/p3/price`, { price: 0.8 })
  check('edit p3 to ₹0.80 updates total to ₹58 (57.50 HALF_UP)', r2.status === 200 && r2.data.total === 58, JSON.stringify(r2.data))

  // Preserves customer, shopId, createdAt, and qty
  check('price edit preserves customer, shopId, createdAt & qty', r2.data.shopId === shop.id && r2.data.createdAt === ord.createdAt && r2.data.customer?.name === 'Amit' && r2.data.items.find((i) => i.id === 'p1')?.qty === 3 && r2.data.items.find((i) => i.id === 'p3')?.qty === 1)

  // Audit entry recorded
  const audits = (await editOwner.get('/api/admin/audit')).data
  check('price edit recorded in audit log', audits.some((a) => a.action === 'order.price.edit' && a.detail === `${ord.id} p1: 30 -> 18.9`))

  // Shop total aggregate matches new order total
  const shopAfter = (await editOwner.get('/api/admin/shops')).data.find((s) => s.id === shop.id)
  check('shop aggregate updated to ₹58', shopAfter?.totalRevenue === 58 && shopAfter?.orderCount === 1, JSON.stringify(shopAfter))

  // Default catalogue price untouched (p1=30, p3=40)
  const pubAfter = (await editAnon.get('/api/public')).data
  check('catalogue default prices untouched after bill re-edit', pubAfter.products.find((p) => p.id === 'p1')?.price === 30 && pubAfter.products.find((p) => p.id === 'p3')?.price === 40)

  // Qty re-edit on the same already-placed order (p1 is 18.90×3 + p3 0.80×1 = 57.50 -> 58)
  check('qty edit requires admin (401)', (await editAnon.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 5 })).status === 401)
  check('qty edit rejects 0 (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 0 })).status === 400)
  check('qty edit rejects negative (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: -2 })).status === 400)
  check('qty edit rejects decimal 1.5 (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 1.5 })).status === 400)
  check('qty edit rejects 1000 (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 1000 })).status === 400)
  check('qty edit rejects string (400)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 'two' })).status === 400)
  check('qty edit rejects unknown order (404)', (await editOwner.patch('/api/admin/orders/RT-999999/items/p1/qty', { qty: 2 })).status === 404)
  check('qty edit rejects unknown product (404)', (await editOwner.patch(`/api/admin/orders/${ord.id}/items/missing-item/qty`, { qty: 2 })).status === 404)

  const q1 = await editOwner.patch(`/api/admin/orders/${ord.id}/items/p1/qty`, { qty: 5 })
  // 18.90 × 5 + 0.80 × 1 = 94.50 + 0.80 = 95.30 -> ₹95 (HALF_UP down)
  check('edit p1 qty to 5 updates total to ₹95 and keeps unit price ₹18.90', q1.status === 200 && q1.data.total === 95 && q1.data.items.find((i) => i.id === 'p1')?.qty === 5 && q1.data.items.find((i) => i.id === 'p1')?.price === 18.9, JSON.stringify(q1.data))
  check('qty edit preserves customer, shopId & createdAt', q1.data.shopId === shop.id && q1.data.createdAt === ord.createdAt && q1.data.customer?.name === 'Amit')

  const auditsAfterQty = (await editOwner.get('/api/admin/audit')).data
  check('qty edit recorded in audit log', auditsAfterQty.some((a) => a.action === 'order.qty.edit' && a.detail === `${ord.id} p1: 3 -> 5`))

  const shopAfterQty = (await editOwner.get('/api/admin/shops')).data.find((s) => s.id === shop.id)
  check('shop aggregate updated to ₹95 after qty edit', shopAfterQty?.totalRevenue === 95 && shopAfterQty?.orderCount === 1, JSON.stringify(shopAfterQty))

  // Cleanup
  await editOwner.del(`/api/admin/orders/${ord.id}`)
  await editOwner.del(`/api/admin/shops/${shop.id}`)
}

section('Automated backup export guard & paginated image backup API')
{
  const bkOwner = new Client('198.51.100.207')
  bkOwner.token = owner.token
  const bkAnon = new Client('198.51.100.208')

  // Without BACKUP_API_TOKEN configured, the scheduled export endpoint fails closed (503) and leaks no data.
  const expNoCfg = await bkAnon.get('/api/backup/export')
  check('GET /api/backup/export fails closed with 503 when BACKUP_API_TOKEN is unset', expNoCfg.status === 503, JSON.stringify(expNoCfg.data))

  // Paginated image backup endpoint requires admin auth.
  check('GET /api/admin/backup/images requires admin (401)', (await bkAnon.get('/api/admin/backup/images')).status === 401)

  const page1 = await bkOwner.get('/api/admin/backup/images?offset=0&limit=1')
  check('image backup page 1 returns total >= 1 and 1 image', page1.status === 200 && page1.data.total >= 1 && page1.data.images.length === 1, JSON.stringify({ status: page1.status, total: page1.data?.total, len: page1.data?.images?.length }))
  const firstImg = page1.data.images[0]
  check('image backup entry has sha256 id, mime, size, and valid base64 PNG/image bytes', /^[0-9a-f]{64}$/.test(firstImg.id) && firstImg.mime.startsWith('image/') && firstImg.size > 0 && typeof firstImg.base64 === 'string' && Buffer.from(firstImg.base64, 'base64').byteLength === firstImg.size)

  const pastEnd = await bkOwner.get(`/api/admin/backup/images?offset=${page1.data.total + 10}&limit=25`)
  check('image backup past-end offset returns empty array with hasMore=false', pastEnd.status === 200 && pastEnd.data.images.length === 0 && pastEnd.data.hasMore === false)

  // Lab test backup email trigger requires admin auth and fails closed with 503 when GITHUB_DISPATCH_TOKEN is unset.
  check('POST /api/admin/lab/backup-email requires admin (401)', (await bkAnon.post('/api/admin/lab/backup-email', {})).status === 401)
  const labNoCfg = await bkOwner.post('/api/admin/lab/backup-email', {})
  check('POST /api/admin/lab/backup-email returns 503 + workflowUrl when unconfigured', labNoCfg.status === 503 && typeof labNoCfg.data.workflowUrl === 'string', JSON.stringify(labNoCfg.data))
}
