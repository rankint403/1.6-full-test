const http=require("http");
const fs=require("fs");
const path=require("path");
const crypto=require("crypto");
const sqlite3=require("sqlite3").verbose();
const {computeInventory,normalizeBarcode,validBarcode,requireVoidReason}=require("./logic");

const ROOT=__dirname, PUBLIC=path.join(ROOT,"public");
const DATA_DIR=process.env.DATA_DIR||path.join(ROOT,"data");
const DB_FILE=path.join(DATA_DIR,"scrapyard-v9.sqlite");
const PORT=Number(process.env.PORT)||3000;
const sessions=new Map(), SESSION_TTL=12*60*60*1000;
fs.mkdirSync(DATA_DIR,{recursive:true});
const db=new sqlite3.Database(DB_FILE);

const run=(sql,p=[])=>new Promise((ok,no)=>db.run(sql,p,function(e){e?no(e):ok({lastID:this.lastID,changes:this.changes})}));
const get=(sql,p=[])=>new Promise((ok,no)=>db.get(sql,p,(e,r)=>e?no(e):ok(r)));
const all=(sql,p=[])=>new Promise((ok,no)=>db.all(sql,p,(e,r)=>e?no(e):ok(r)));

function json(v,f){try{return v?JSON.parse(v):f}catch{return f}}
function pinHash(pin,salt=crypto.randomBytes(16).toString("hex")){return salt+":"+crypto.scryptSync(String(pin),salt,64).toString("hex")}
function verifyPin(pin,stored){if(!stored||!stored.includes(":"))return false;const [s,h]=stored.split(":");const a=crypto.scryptSync(String(pin),s,64),b=Buffer.from(h,"hex");return a.length===b.length&&crypto.timingSafeEqual(a,b)}
function newToken(){return crypto.randomBytes(32).toString("hex")}
function now(){return new Date().toISOString()}
function send(res,status,data,type="application/json"){res.writeHead(status,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(type==="application/json"?JSON.stringify(data):data)}
function readBody(req){return new Promise((ok,no)=>{let b="";req.on("data",d=>{b+=d;if(b.length>10_000_000){no(Error("Request too large"));req.destroy()}});req.on("end",()=>{try{ok(b?JSON.parse(b):{})}catch(e){no(Error("Invalid JSON"))}})})}
function pubEmployee(e){return e?{id:e.id,name:e.name,role:e.role}:null}
async function currentUser(req){const a=req.headers.authorization||"";if(!a.startsWith("Bearer "))return null;const t=a.slice(7),s=sessions.get(t);if(!s||s.expires<Date.now()){sessions.delete(t);return null}return get(`SELECT id,name,role FROM employees WHERE id=?`,[s.employeeId])}
function need(user,res){if(!user){send(res,401,{error:"Unauthorized"});return false}return true}
function admin(user,res){if(!user||user.role!=="Admin"){send(res,403,{error:"Admin access required"});return false}return true}

async function init(){
  await run(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT)`);
  await run(`CREATE TABLE IF NOT EXISTS employees(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,role TEXT NOT NULL,pinHash TEXT NOT NULL,active INTEGER DEFAULT 1)`);
  await run(`CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY AUTOINCREMENT,firstName TEXT,lastName TEXT,company TEXT,phone TEXT,address TEXT,pricingNotes TEXT,idNumber TEXT,idExpiration TEXT,barcode TEXT UNIQUE,customPrices TEXT DEFAULT '{}')`);
  await run(`CREATE TABLE IF NOT EXISTS commodities(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT,unit TEXT NOT NULL,price REAL NOT NULL DEFAULT 0,favorite INTEGER DEFAULT 0,barcode TEXT UNIQUE)`);
  await run(`CREATE TABLE IF NOT EXISTS buyers(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,contactName TEXT,phone TEXT,email TEXT,address TEXT,barcode TEXT UNIQUE,notes TEXT,active INTEGER DEFAULT 1)`);
  await run(`CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT,status TEXT NOT NULL,customerId INTEGER,lines TEXT NOT NULL,payment TEXT,paymentDetails TEXT,notes TEXT,idNumber TEXT,idExpiration TEXT,plate TEXT,vehicle TEXT,photoAttached INTEGER DEFAULT 0,photoData TEXT,employeeId INTEGER,totalWeight REAL,total REAL,createdAt TEXT,updatedAt TEXT,completedAt TEXT,voidReason TEXT,voidedAt TEXT,voidedByEmployeeId INTEGER,audit TEXT DEFAULT '[]')`);
  await run(`CREATE TABLE IF NOT EXISTS outboundSales(id INTEGER PRIMARY KEY AUTOINCREMENT,status TEXT NOT NULL DEFAULT 'completed',buyerId INTEGER NOT NULL,commodityId INTEGER NOT NULL,weight REAL NOT NULL,salePrice REAL DEFAULT 0,freight REAL DEFAULT 0,poNumber TEXT,loadNumber TEXT,notes TEXT,employeeId INTEGER,createdAt TEXT,audit TEXT DEFAULT '[]')`);
  await run(`CREATE TABLE IF NOT EXISTS scale(id INTEGER PRIMARY KEY CHECK(id=1),current REAL DEFAULT 0,lastGross REAL DEFAULT 0,lastTare REAL DEFAULT 0)`);
  await run(`INSERT OR IGNORE INTO scale(id,current,lastGross,lastTare) VALUES(1,0,0,0)`);

  if(!(await get(`SELECT id FROM employees LIMIT 1`))){
    await run(`INSERT INTO employees(name,role,pinHash) VALUES(?,?,?)`,["Yard Admin","Admin",pinHash("1234")]);
    await run(`INSERT INTO employees(name,role,pinHash) VALUES(?,?,?)`,["Counter User","Counter",pinHash("2468")]);
  }
  if(!(await get(`SELECT id FROM commodities LIMIT 1`))){
    const rows=[
      ["Prepared Steel","Ferrous","ton",190,1,"STEEL-PREP"],
      ["Unprepared Steel","Ferrous","ton",150,1,"STEEL-UNPREP"],
      ["Cast Iron","Ferrous","ton",205,0,"CAST"],
      ["Aluminum Cans","Non-Ferrous","lb",.70,1,"AL-CANS"],
      ["#1 Copper","Non-Ferrous","lb",3.50,1,"CU1"],
      ["Yellow Brass","Non-Ferrous","lb",2.05,0,"BRASS-Y"]
    ];
    for(const r of rows)await run(`INSERT INTO commodities(name,category,unit,price,favorite,barcode) VALUES(?,?,?,?,?,?)`,r);
  }
  const defaults={
    companyName:"Scrap Yard Manager Demo",
    companyAddress:"Your Address",
    companyPhone:"Your Phone",
    receiptFooter:"Thank you for your business.",
    receiptShowSellerId:"0",
    dataVersion:"9"
  };
  for(const [k,v] of Object.entries(defaults))await run(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`,[k,v]);
}
function parseTicket(t){return {...t,lines:json(t.lines,[]),paymentDetails:json(t.paymentDetails,{}),photoAttached:!!t.photoAttached,audit:json(t.audit,[])}}
function parseCustomer(c){return {...c,customPrices:json(c.customPrices,{})}}
async function getSettings(){const rows=await all(`SELECT key,value FROM settings`);return Object.fromEntries(rows.map(x=>[x.key,x.value]))}
async function state(user){
  return {
    customers:(await all(`SELECT * FROM customers ORDER BY company,firstName,lastName`)).map(parseCustomer),
    commodities:(await all(`SELECT * FROM commodities ORDER BY category,name`)).map(x=>({...x,favorite:!!x.favorite})),
    buyers:(await all(`SELECT * FROM buyers WHERE active=1 ORDER BY name`)).map(x=>({...x,active:!!x.active})),
    employees:await all(`SELECT id,name,role,active FROM employees WHERE active=1 ORDER BY name`),
    tickets:(await all(`SELECT * FROM tickets ORDER BY id DESC`)).map(parseTicket),
    outboundSales:(await all(`SELECT * FROM outboundSales ORDER BY id DESC`)).map(x=>({...x,audit:json(x.audit,[])})),
    scale:await get(`SELECT current,lastGross,lastTare FROM scale WHERE id=1`),
    settings:await getSettings(), currentEmployee:pubEmployee(user), meta:{dataVersion:9}
  };
}
async function inventory(){
  const ts=(await all(`SELECT * FROM tickets`)).map(parseTicket);
  const os=(await all(`SELECT * FROM outboundSales`)).map(x=>({...x,audit:json(x.audit,[])}));
  return computeInventory(ts,os);
}
async function barcodeOwner(code){
  code=normalizeBarcode(code); if(!code)return null;
  let x=await get(`SELECT id,firstName,lastName,company,barcode FROM customers WHERE UPPER(barcode)=?`,[code]);
  if(x)return {type:"customer",id:x.id,label:x.company||`${x.firstName||""} ${x.lastName||""}`.trim(),barcode:x.barcode};
  x=await get(`SELECT id,name,barcode FROM commodities WHERE UPPER(barcode)=?`,[code]);
  if(x)return {type:"commodity",id:x.id,label:x.name,barcode:x.barcode};
  x=await get(`SELECT id,name,barcode FROM buyers WHERE UPPER(barcode)=? AND active=1`,[code]);
  if(x)return {type:"buyer",id:x.id,label:x.name,barcode:x.barcode};
  const mt=code.match(/^TKT-(\d+)$/);
  if(mt){x=await get(`SELECT id,status FROM tickets WHERE id=?`,[+mt[1]]);if(x)return {type:"ticket",id:x.id,label:`Ticket #${x.id}`,barcode:code,status:x.status}}
  return null;
}
async function ensureBarcodeUnique(code,excludeType=null,excludeId=null){
  code=normalizeBarcode(code); if(!code)return true;
  if(!validBarcode(code))throw Error("Barcode contains unsupported characters.");
  const owner=await barcodeOwner(code);
  if(owner && !(owner.type===excludeType&&Number(owner.id)===Number(excludeId)))throw Error(`Barcode already belongs to ${owner.type}: ${owner.label}`);
  return true;
}

async function api(req,res,p){
  if(req.method==="GET"&&p==="/api/health")return send(res,200,{ok:true,version:9,status:"healthy"});
  if(req.method==="GET"&&p==="/api/auth/employees")return send(res,200,await all(`SELECT id,name,role FROM employees WHERE active=1 ORDER BY name`));
  if(req.method==="POST"&&p==="/api/auth/login"){
    const b=await readBody(req),e=await get(`SELECT * FROM employees WHERE id=? AND active=1`,[b.employeeId]);
    if(!e||!verifyPin(b.pin,e.pinHash))return send(res,401,{error:"Invalid login"});
    const t=newToken();sessions.set(t,{employeeId:e.id,expires:Date.now()+SESSION_TTL});return send(res,200,{token:t,employee:pubEmployee(e)});
  }
  const user=await currentUser(req); if(!need(user,res))return;
  if(req.method==="POST"&&p==="/api/auth/logout"){const a=req.headers.authorization||"";sessions.delete(a.slice(7));return send(res,200,{ok:true})}
  if(req.method==="GET"&&p==="/api/state")return send(res,200,await state(user));
  if(req.method==="GET"&&p==="/api/inventory")return send(res,200,await inventory());
  if(req.method==="GET"&&p.startsWith("/api/barcode/"))return send(res,200,{result:await barcodeOwner(decodeURIComponent(p.slice(13)))});
  if(req.method==="PUT"&&p==="/api/scale"){const b=await readBody(req);await run(`UPDATE scale SET current=?,lastGross=?,lastTare=? WHERE id=1`,[+b.current||0,+b.lastGross||0,+b.lastTare||0]);return send(res,200,b)}

  if(req.method==="POST"&&p==="/api/customers"){
    const b=await readBody(req),bc=normalizeBarcode(b.barcode);await ensureBarcodeUnique(bc);
    const r=await run(`INSERT INTO customers(firstName,lastName,company,phone,address,pricingNotes,idNumber,idExpiration,barcode,customPrices) VALUES(?,?,?,?,?,?,?,?,?,?)`,
      [b.firstName||"",b.lastName||"",b.company||"",b.phone||"",b.address||"",b.pricingNotes||"",b.idNumber||"",b.idExpiration||"",bc,JSON.stringify({})]);
    return send(res,201,{id:r.lastID,...b,barcode:bc,customPrices:{}})
  }
  let m=p.match(/^\/api\/customers\/(\d+)$/);
  if(m&&req.method==="PUT"){
    const id=+m[1],b=await readBody(req),bc=normalizeBarcode(b.barcode);await ensureBarcodeUnique(bc,"customer",id);
    await run(`UPDATE customers SET firstName=?,lastName=?,company=?,phone=?,address=?,pricingNotes=?,idNumber=?,idExpiration=?,barcode=? WHERE id=?`,
      [b.firstName||"",b.lastName||"",b.company||"",b.phone||"",b.address||"",b.pricingNotes||"",b.idNumber||"",b.idExpiration||"",bc,id]);
    return send(res,200,parseCustomer(await get(`SELECT * FROM customers WHERE id=?`,[id])))
  }
  m=p.match(/^\/api\/customers\/(\d+)\/prices\/(\d+)$/);
  if(m){
    const c=await get(`SELECT customPrices FROM customers WHERE id=?`,[+m[1]]);if(!c)return send(res,404,{error:"Customer not found"});
    const cp=json(c.customPrices,{});
    if(req.method==="PUT")cp[m[2]]=+(await readBody(req)).price||0; else if(req.method==="DELETE")delete cp[m[2]]; else return send(res,405,{error:"Method not allowed"});
    await run(`UPDATE customers SET customPrices=? WHERE id=?`,[JSON.stringify(cp),+m[1]]);return send(res,200,{ok:true})
  }

  if(req.method==="POST"&&p==="/api/commodities"){
    if(!admin(user,res))return;const b=await readBody(req),bc=normalizeBarcode(b.barcode);await ensureBarcodeUnique(bc);
    const r=await run(`INSERT INTO commodities(name,category,unit,price,favorite,barcode) VALUES(?,?,?,?,?,?)`,
      [b.name,b.category,b.unit,+b.price||0,b.favorite?1:0,bc]);return send(res,201,{id:r.lastID,...b,barcode:bc})
  }
  m=p.match(/^\/api\/commodities\/(\d+)$/);
  if(m&&req.method==="PUT"){
    if(!admin(user,res))return;const id=+m[1],old=await get(`SELECT * FROM commodities WHERE id=?`,[id]);if(!old)return send(res,404,{error:"Commodity not found"});
    const b=await readBody(req),bc=normalizeBarcode(b.barcode??old.barcode);await ensureBarcodeUnique(bc,"commodity",id);
    await run(`UPDATE commodities SET name=?,category=?,unit=?,price=?,favorite=?,barcode=? WHERE id=?`,
      [b.name??old.name,b.category??old.category,b.unit??old.unit,b.price!=null?+b.price:old.price,b.favorite!=null?(b.favorite?1:0):old.favorite,bc,id]);
    return send(res,200,{ok:true})
  }

  if(req.method==="POST"&&p==="/api/buyers"){
    const b=await readBody(req),bc=normalizeBarcode(b.barcode);await ensureBarcodeUnique(bc);
    const r=await run(`INSERT INTO buyers(name,contactName,phone,email,address,barcode,notes) VALUES(?,?,?,?,?,?,?)`,
      [b.name,b.contactName||"",b.phone||"",b.email||"",b.address||"",bc,b.notes||""]);return send(res,201,{id:r.lastID,...b,barcode:bc})
  }
  m=p.match(/^\/api\/buyers\/(\d+)$/);
  if(m&&req.method==="PUT"){
    const id=+m[1],old=await get(`SELECT * FROM buyers WHERE id=?`,[id]);if(!old)return send(res,404,{error:"Buyer not found"});
    const b=await readBody(req),bc=normalizeBarcode(b.barcode??old.barcode);await ensureBarcodeUnique(bc,"buyer",id);
    await run(`UPDATE buyers SET name=?,contactName=?,phone=?,email=?,address=?,barcode=?,notes=? WHERE id=?`,
      [b.name??old.name,b.contactName??old.contactName,b.phone??old.phone,b.email??old.email,b.address??old.address,bc,b.notes??old.notes,id]);return send(res,200,{ok:true})
  }

  if(req.method==="POST"&&p==="/api/tickets"){
    const b=await readBody(req);if(!["open","completed"].includes(b.status))return send(res,400,{error:"Invalid ticket status"});
    const n=now(),audit=[{time:n,employeeId:user.id,employee:user.name,action:b.status==="completed"?"Purchase completed":"Open ticket created"}];
    const r=await run(`INSERT INTO tickets(status,customerId,lines,payment,paymentDetails,notes,idNumber,idExpiration,plate,vehicle,photoAttached,photoData,employeeId,totalWeight,total,createdAt,updatedAt,completedAt,audit) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [b.status,b.customerId,JSON.stringify(b.lines||[]),b.payment||"Cash",JSON.stringify(b.paymentDetails||{}),b.notes||"",b.idNumber||"",b.idExpiration||"",b.plate||"",b.vehicle||"",b.photoAttached?1:0,JSON.stringify(b.photoData||null),user.id,+b.totalWeight||0,+b.total||0,n,n,b.status==="completed"?n:null,JSON.stringify(audit)]);
    return send(res,201,parseTicket(await get(`SELECT * FROM tickets WHERE id=?`,[r.lastID])))
  }
  m=p.match(/^\/api\/tickets\/(\d+)$/);
  if(m&&req.method==="PUT"){
    const id=+m[1],old=await get(`SELECT * FROM tickets WHERE id=?`,[id]);if(!old)return send(res,404,{error:"Ticket not found"});
    if(old.status==="voided")return send(res,409,{error:"Voided tickets cannot be edited"});
    const b=await readBody(req);if(!["open","completed"].includes(b.status))return send(res,400,{error:"Invalid status"});
    const n=now(),audit=json(old.audit,[]);audit.push({time:n,employeeId:user.id,employee:user.name,action:b.status==="completed"?"Purchase completed/updated":"Open ticket updated"});
    await run(`UPDATE tickets SET status=?,customerId=?,lines=?,payment=?,paymentDetails=?,notes=?,idNumber=?,idExpiration=?,plate=?,vehicle=?,photoAttached=?,photoData=?,employeeId=?,totalWeight=?,total=?,updatedAt=?,completedAt=?,audit=? WHERE id=?`,
      [b.status,b.customerId,JSON.stringify(b.lines||[]),b.payment||"Cash",JSON.stringify(b.paymentDetails||{}),b.notes||"",b.idNumber||"",b.idExpiration||"",b.plate||"",b.vehicle||"",b.photoAttached?1:0,JSON.stringify(b.photoData||null),user.id,+b.totalWeight||0,+b.total||0,n,b.status==="completed"?(old.completedAt||n):old.completedAt,JSON.stringify(audit),id]);
    return send(res,200,parseTicket(await get(`SELECT * FROM tickets WHERE id=?`,[id])))
  }
  if(m&&req.method==="DELETE"){
    const id=+m[1],old=await get(`SELECT status FROM tickets WHERE id=?`,[id]);if(!old)return send(res,404,{error:"Ticket not found"});
    if(old.status!=="open")return send(res,409,{error:"Only open/draft tickets can be deleted. Void completed tickets instead."});
    await run(`DELETE FROM tickets WHERE id=?`,[id]);return send(res,200,{ok:true,deleted:id})
  }
  m=p.match(/^\/api\/tickets\/(\d+)\/void$/);
  if(m&&req.method==="POST"){
    const id=+m[1],old=await get(`SELECT * FROM tickets WHERE id=?`,[id]);if(!old)return send(res,404,{error:"Ticket not found"});
    if(old.status!=="completed")return send(res,409,{error:"Only completed tickets can be voided"});
    const b=await readBody(req);if(!requireVoidReason(b.reason))return send(res,400,{error:"Void reason must be at least 3 characters"});
    const n=now(),audit=json(old.audit,[]);audit.push({time:n,employeeId:user.id,employee:user.name,action:`Ticket voided: ${String(b.reason).trim()}`});
    await run(`UPDATE tickets SET status='voided',voidReason=?,voidedAt=?,voidedByEmployeeId=?,updatedAt=?,audit=? WHERE id=?`,
      [String(b.reason).trim(),n,user.id,n,JSON.stringify(audit),id]);return send(res,200,parseTicket(await get(`SELECT * FROM tickets WHERE id=?`,[id])))
  }

  if(req.method==="POST"&&p==="/api/outbound-sales"){
    const b=await readBody(req),inv=(await inventory()).find(x=>x.commodityId===+b.commodityId);
    if(!inv)return send(res,400,{error:"Commodity has no inventory"});
    if(+b.weight<=0||+b.weight>inv.weight+0.0001)return send(res,400,{error:`Shipment exceeds inventory. Available: ${inv.weight.toFixed(2)} lb`});
    if(!(await get(`SELECT id FROM buyers WHERE id=? AND active=1`,[+b.buyerId])))return send(res,400,{error:"Select a valid buyer"});
    const n=now(),audit=[{time:n,employeeId:user.id,employee:user.name,action:"Outbound sale recorded"}];
    const r=await run(`INSERT INTO outboundSales(status,buyerId,commodityId,weight,salePrice,freight,poNumber,loadNumber,notes,employeeId,createdAt,audit) VALUES('completed',?,?,?,?,?,?,?,?,?,?,?)`,
      [+b.buyerId,+b.commodityId,+b.weight,+b.salePrice||0,+b.freight||0,b.poNumber||"",b.loadNumber||"",b.notes||"",user.id,n,JSON.stringify(audit)]);
    return send(res,201,{id:r.lastID,status:"completed",...b,employeeId:user.id,createdAt:n,audit})
  }

  if(req.method==="PUT"&&p==="/api/settings"){
    if(!admin(user,res))return;const b=await readBody(req),allowed=["companyName","companyAddress","companyPhone","receiptFooter","receiptShowSellerId"];
    for(const k of allowed)if(k in b)await run(`INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)`,[k,String(b[k])]);return send(res,200,await getSettings())
  }

  if(req.method==="POST"&&p==="/api/employees"){
    if(!admin(user,res))return;const b=await readBody(req);if(!/^\d{4,6}$/.test(String(b.pin)))return send(res,400,{error:"PIN must be 4-6 digits"});
    const r=await run(`INSERT INTO employees(name,role,pinHash) VALUES(?,?,?)`,[b.name,b.role,pinHash(b.pin)]);return send(res,201,{id:r.lastID,name:b.name,role:b.role})
  }
  return send(res,404,{error:"Not found"});
}

function serve(req,res,p){
  const rel=p==="/"?"index.html":p.replace(/^\/+/,"");
  const clean=path.normalize(rel);if(clean.startsWith(".."))return send(res,404,{error:"Not found"});
  const file=path.join(PUBLIC,clean);if(!file.startsWith(PUBLIC)||!fs.existsSync(file)||fs.statSync(file).isDirectory())return send(res,404,{error:"Not found"});
  const ext=path.extname(file).toLowerCase(),type={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"application/javascript; charset=utf-8"}[ext]||"application/octet-stream";
  send(res,200,fs.readFileSync(file),type);
}
const server=http.createServer(async(req,res)=>{
  const p=new URL(req.url,`http://${req.headers.host||"localhost"}`).pathname;
  try{if(p.startsWith("/api/"))return await api(req,res,p);return serve(req,res,p)}
  catch(e){console.error(e);if(String(e.message).includes("UNIQUE constraint failed"))return send(res,409,{error:"That barcode is already in use."});return send(res,500,{error:e.message||"Server error"})}
});
if(require.main===module)init().then(()=>server.listen(PORT,"0.0.0.0",()=>console.log(`Scrap Yard Manager v9 intensive test running on port ${PORT}`)));
module.exports={init,server,db,inventory,barcodeOwner};
