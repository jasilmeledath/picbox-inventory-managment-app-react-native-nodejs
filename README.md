# PICBOX — Quotations & Invoicing

A mobile app for a local sound and lighting rental business to make quotations, estimates and invoices, and share them as PDFs.

**Tech Stack:** React Native (Expo) · Node.js · Express.js · MongoDB · JWT Auth · Cloudinary

---

## What it does

- **Quotation → Estimate → Invoice.** Start with whichever you need. A quotation converts to an estimate or an invoice, and each conversion gets its own number (`QT-0001`, `EST-0001`, `INV-0001`) and remembers the old one as a reference.
- **Typed by hand.** Each item has a description, plus qty, rate and amount, all optional. The app never calculates line amounts or the total; the owner types the total himself. Only *balance = total − paid* is worked out.
- **Payments.** Record what has been paid on an invoice; the list shows what is still due.
- **Professional PDF**, made on the phone with `expo-print`: brand letterhead (Picbox or Echo), only the columns that were filled in, amount in words, bank details, and a UPI QR code for the balance on invoices. Share it to WhatsApp or email, or print it.
- **Two brands**, each with its own letterhead details, set up in Settings → Company Details.
- **Backup**: admins can download every collection as JSON (secrets excluded).

The earlier inventory, jobs, employee-wage and dashboard modules were removed at the owner's request (Dec 2026). Their data is still in MongoDB and still included in backups.

## Architecture

- **Backend** (`backend/`): Express REST API on Render. Routes: `auth`, `invoices` (CRUD + `POST /:id/convert`), `company-credentials`, `backup`. No PDF generation on the server.
- **Frontend** (`frontend/`): Expo app. Two tabs: Documents and Settings.

Final invoice numbers continue after the highest number issued by the old system, so no number a customer has already seen is reused.

## Development

```bash
cd backend && npm install && npm test   # API tests (in-memory MongoDB)
cd frontend && npm install && npx expo start
```
