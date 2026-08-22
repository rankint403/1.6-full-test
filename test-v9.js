const assert=require("assert");
const {calcLineTotal,computeInventory,normalizeBarcode,validBarcode,requireVoidReason}=require("./logic");

assert.strictEqual(calcLineTotal({netWeight:2000,price:190,unit:"ton"}),190);
assert.strictEqual(calcLineTotal({netWeight:10,price:3.5,unit:"lb"}),35);
assert.strictEqual(normalizeBarcode(" cu1 "),"CU1");
assert.strictEqual(validBarcode("ABC-123"),true);
assert.strictEqual(validBarcode("bad barcode"),false);
assert.strictEqual(requireVoidReason("duplicate"),true);
assert.strictEqual(requireVoidReason("x"),false);

const tickets=[
 {status:"completed",lines:[{commodityId:1,name:"Steel",netWeight:2000,total:190}]},
 {status:"voided",lines:[{commodityId:1,name:"Steel",netWeight:5000,total:500}]}
];
let inv=computeInventory(tickets,[]);
assert.strictEqual(inv.length,1);
assert.strictEqual(inv[0].weight,2000); // voided ticket must not count
assert.strictEqual(inv[0].cost,190);

inv=computeInventory(tickets,[{status:"completed",commodityId:1,weight:500}]);
assert.strictEqual(inv[0].weight,1500);
assert(Math.abs(inv[0].cost-142.5)<0.0001);

console.log("V9 logic tests passed: pricing, barcode validation, void reversal, outbound inventory.");
