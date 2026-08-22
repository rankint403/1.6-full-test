# Version 9 Intensive Test Checklist

Use fake/test data only.

## 1. Employee/Login
- [ ] Sign in as Yard Admin / 1234.
- [ ] Sign out and sign in as Counter User / 2468.
- [ ] Try an incorrect PIN and confirm it is rejected.

## 2. Customers
- [ ] Add a customer with a name, phone, address and barcode.
- [ ] Edit that customer.
- [ ] Search by name.
- [ ] Search by barcode.
- [ ] Try assigning the same barcode to another customer and confirm it is rejected.

## 3. Commodity Barcodes
- [ ] Go to Prices and assign/change a commodity barcode.
- [ ] Try duplicating a customer/buyer/commodity barcode and confirm it is rejected.
- [ ] On a ticket, scan/type the commodity barcode and press Enter.
- [ ] Confirm the correct commodity becomes selected.

## 4. Purchase Ticket Math
- [ ] Create a per-pound ticket line and verify net = gross - tare.
- [ ] Verify amount = net × price.
- [ ] Create a per-ton line with 2,000 net lb and confirm it pays exactly one ton rate.
- [ ] Add several commodities and verify ticket total.
- [ ] Remove a line and verify total changes.

## 5. Draft Delete
- [ ] Save a ticket as Open.
- [ ] Resume and edit it.
- [ ] Delete the draft.
- [ ] Confirm it disappears from Open Tickets.
- [ ] Confirm deleting a completed ticket is not offered.

## 6. Completed Ticket Void / Human Error
- [ ] Complete a purchase ticket.
- [ ] Note inventory weight before voiding.
- [ ] Void the completed ticket with a reason.
- [ ] Confirm the ticket stays in History and says VOIDED.
- [ ] Confirm the void reason appears.
- [ ] Confirm the material from that ticket is removed from Inventory.
- [ ] Try to void the same ticket twice and confirm the server rejects it.
- [ ] Try a 1-character void reason and confirm it is rejected.

## 7. Inventory
- [ ] Complete two tickets for the same commodity.
- [ ] Verify weights combine.
- [ ] Verify cost basis combines.
- [ ] Void one ticket and verify only the other remains in inventory.

## 8. Buyers
- [ ] Add a buyer/company with contact details and barcode.
- [ ] Edit the buyer.
- [ ] Scan/type the buyer barcode and confirm Buyers & Sales opens/selects the buyer.

## 9. Outbound Sale
- [ ] Select a buyer and commodity.
- [ ] Enter weight, sale price, freight, PO and load number.
- [ ] Verify estimated revenue/cost/margin changes as values change.
- [ ] Record the sale.
- [ ] Verify inventory decreases by the shipped weight.
- [ ] Try shipping more weight than available and confirm it is rejected.

## 10. Receipts
- [ ] Set company name, address, phone and footer.
- [ ] Complete a ticket and open its receipt.
- [ ] Verify seller, ticket number, date, material, net weight, rates and total.
- [ ] Print/preview from iPhone/Android and desktop if available.
- [ ] Toggle seller-ID visibility and verify the receipt follows the setting.
- [ ] Open a voided ticket receipt and confirm VOIDED is obvious.

## 11. Barcode Scanner Hardware
Scanner should be configured as keyboard/HID and append ENTER.
- [ ] Plug/pair scanner.
- [ ] Scan customer with no text field focused.
- [ ] Scan commodity.
- [ ] Scan buyer.
- [ ] Scan `TKT-<ticket number>` and confirm ticket lookup.
- [ ] Rapidly scan several codes and watch for missed/doubled reads.

## 12. Mobile Stress Test
- [ ] Rotate phone portrait/landscape.
- [ ] Create a long ticket with 10+ material lines.
- [ ] Use very long customer/buyer/company names.
- [ ] Enter large weights and prices.
- [ ] Background Safari/Chrome and return.
- [ ] Let free Render service sleep, reopen it, and verify it wakes correctly.

## 13. Known Free-Render Limitation
The free test uses SQLite on temporary server storage.
- [ ] Do NOT use real customer IDs or sensitive information.
- [ ] Assume test data can disappear after restart/redeploy.
