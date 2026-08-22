function calcLineTotal(line){
  const net = Number(line.netWeight)||0;
  const price = Number(line.price)||0;
  return line.unit === "ton" ? (net/2000)*price : net*price;
}

function computeInventory(tickets, outboundSales){
  const inv={};
  for(const t of tickets||[]){
    if(t.status!=="completed") continue;
    for(const l of t.lines||[]){
      const id=Number(l.commodityId);
      inv[id] ||= {commodityId:id,name:l.name,weight:0,cost:0};
      inv[id].weight += Number(l.netWeight)||0;
      inv[id].cost += Number(l.total)||0;
    }
  }
  for(const s of outboundSales||[]){
    if(s.status!=="completed") continue;
    const r=inv[Number(s.commodityId)];
    if(!r) continue;
    const avg=r.weight>0?r.cost/r.weight:0;
    const w=Number(s.weight)||0;
    r.weight -= w;
    r.cost -= Math.min(r.cost,w*avg);
    if(r.weight<0)r.weight=0;
    if(r.cost<0)r.cost=0;
  }
  return Object.values(inv)
    .filter(x=>x.weight>0.0001)
    .map(x=>({...x,avgCost:x.weight?x.cost/x.weight:0}));
}

function normalizeBarcode(v){return String(v||"").trim().toUpperCase()}
function validBarcode(v){const x=normalizeBarcode(v);return x===""||(/^[A-Z0-9._\-\/]+$/.test(x)&&x.length<=80)}
function requireVoidReason(v){return String(v||"").trim().length>=3}

module.exports={calcLineTotal,computeInventory,normalizeBarcode,validBarcode,requireVoidReason};
