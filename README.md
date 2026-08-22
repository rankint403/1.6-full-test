# Scrap Yard Manager — Version 9 Intensive Test

## Added in V9
- Delete OPEN/draft tickets
- Void COMPLETED tickets with required reason, employee and timestamp
- Voided tickets stay in history/audit and automatically stop counting toward inventory
- Barcode scanner support for keyboard-wedge USB/Bluetooth scanners
- Customer, commodity and buyer barcodes
- TKT-#### ticket barcode lookup
- Buyers / destination companies
- Outbound sales and shipments
- PO number, load number, freight, sale price and notes
- Inventory reduction from outbound sales
- Estimated material cost and gross margin on outbound sales
- Professional receipt redesign
- Company name/address/phone/footer receipt settings
- Optional seller ID visibility on receipts
- Render Free blueprint
- Automated logic test command

## Barcode scanner setup
Use a scanner configured as a USB/Bluetooth keyboard wedge and configure it to send ENTER after each scan.
The app listens for fast barcode keystrokes when focus is not inside another input.

## Human error policy
- Open/draft ticket: Delete Draft
- Completed ticket: Void with required reason
- Voided tickets are never silently erased
This keeps inventory and audit records consistent.

## Run tests
npm install
npm test

## Run locally
npm start

## Demo sign-ins
Yard Admin / 1234
Counter User / 2468

## Free Render testing
Upload all files to GitHub, then create a Render Blueprint from the repo.
Use fake data only: Render Free filesystem is temporary, so SQLite data may reset on restarts/redeploys.

## Not included yet
Physical Weigh-Tronix integration is intentionally excluded from this build.
