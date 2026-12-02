# Brow Beauty Hub — Owner's Guide

This guide shows you how to run your website yourself: products, prices, pictures, website wording, bookings, orders, stock and offers. You never need to touch code.

Pictures referred to below are in the `docs/screenshots` folder.

---

## 1. Two copies of the website

- **The live website** runs on a hosting server on the internet. Customers use it to book and buy. You manage it from any computer, tablet or phone by going to **https://your-website-address/admin**. Your computer does not need to stay on.
- **The office copy** runs on a computer with Docker Desktop, using the files in this folder. It is for setting up, practising and testing. Customers cannot reach it.

Everything in this guide works the same in both. Your developer sets up the live website using DEPLOYMENT.md.

---

## 2. Office copy: setting up, starting and stopping (Windows 10 or 11)

**First time**

1. Install **Docker Desktop** from docker.com (free). Restart the computer if asked, open Docker Desktop once and accept its terms.
2. Open this folder and double-click **SETUP.bat** (or START.bat: on the first start in a folder it runs the setup itself).
3. When asked, choose a username, enter your name, your email address (used if you ever forget your password) and a password of at least 10 characters with letters and numbers. Type the password twice. Nothing shows while you type: that is normal.
4. Wait until it says **Website** and **Admin dashboard** with their addresses. The first time takes a few minutes.

**Every day**

| To… | Double-click |
|---|---|
| Start the website | **START.bat** |
| Go straight to the admin | **START_ADMIN.bat** |
| Stop it (nothing is deleted) | **STOP.bat** |
| Make a backup | **BACKUP.bat** |
| Put a backup back | **RESTORE.bat** |
| Install a new version from your developer | **UPDATE.bat** |
| Bring over bookings and products from the previous website (once) | **IMPORT_PREVIOUS_WEBSITE.bat** |

The office copy's addresses are usually **http://localhost:8080** (website) and **http://localhost:8080/admin** (admin). If another program uses 8080, SETUP chooses the next free number and tells you.

**Already used the previous version of the website on this computer?** Its bookings, products, services, stock and reviews are not copied automatically. Right after SETUP, before you make changes in the new site, double-click **IMPORT_PREVIOUS_WEBSITE.bat**, type the number shown, then type `IMPORT`. It makes a safety backup first, keeps the sign-in you created in SETUP, and never changes the previous website. A copy of the previous data is kept in the `backups` folder.

---

## 3. Signing in to the admin dashboard

1. Go to your website address followed by **/admin**, for example `https://browbeautyhub.com.au/admin`.
2. Enter your username (or email) and password, then press **Sign in**.

![Sign in](docs/screenshots/admin-login.png)

You arrive at the **Dashboard**: today's appointments, takings, orders to send, stock alerts and figures for each location.

![Dashboard](docs/screenshots/admin-dashboard.png)

The menu on the left is grouped into Bookings, Shop, Services, People, Website and Business. On a phone, tap the ☰ button at the top left to open it.

You are signed out automatically after 12 hours. Press **Log out** at the top right when you finish on a shared computer.

---

## 4. Products

### Add a new product

1. Open **Shop → Products** and press **Add product**.
2. Fill in **Product name**, **Category**, **Description** and **Price**. Prices include GST.
3. If it comes in sizes or shades, type one in **Size or shade** (for example `200 mL`). After saving, press **Add another size or shade** for the next one. They show as one product with options.
4. Press **Add pictures** (see "Upload or replace a product picture" below).
5. Under **Stock**, leave **Yes, start a new stock count** and type how many you have at each location.
6. Tick **Feature on the homepage** if you want it on the homepage.
7. Press **Save product**. It is on the shop straight away.

![Product editor](docs/screenshots/admin-product-editor.png)

### Upload or replace a product picture

1. Open the product (**Products → Edit**).
2. Press **Add pictures**. Drag photos from your computer into the box, or tap the box to choose photos (on a phone you can take a new photo).
3. Check the preview, type a short description of the picture, and press **Upload and use**.
4. Under each picture: **Make main** chooses the picture shown in the shop; the arrows change the order; **×** removes it from this product.
5. Press **Save product**.

To swap a picture everywhere it is used, open **Website → Media library**, click the picture, press **Replace file** and choose the new photo.

![Uploading a picture](docs/screenshots/admin-media-upload.png)

Pictures: JPG, PNG or WebP up to 15 MB. Large photos are made smaller automatically so the website stays fast.

### Change a description or price

Open **Products**, press **Edit** on the product, change **Description**, **Price** or **Sale price**, and press **Save product**.

- **Sale price**: the price customers pay while it is on sale. The shop shows the old price crossed out. Clear it to end the sale.
- Price changes never alter orders already placed.

### Hide, archive or delete

- Untick **On sale in the online shop** to hide a product for a while.
- **Archive** removes it from the shop and the list but keeps it for past orders. **Restore** brings it back.
- **Delete** only removes products that were never ordered. Anything that was ordered is archived instead, so your records stay complete.

### Export

**Export to Excel (CSV)** downloads every product with its prices and stock at each location.

---

## 5. Categories

### Create a new category

1. Open **Shop → Product categories** (or **Services → Service categories**).
2. Press **Add category**, type the name and description, and choose a picture.
3. Press **Save category**. It appears on the website as soon as it has products or services in it.

![Categories](docs/screenshots/admin-product-categories.png)

- The arrows change the order on the website.
- Renaming a category keeps everything attached to it, including staff qualifications.
- A category with items in it cannot be archived; use **Move everything to another category** first.

---

## 6. Services and prices

### Add a service

1. Open **Services → Services** and press **Add service**.
2. Enter the name, choose the category, price, duration and description, and choose a picture.
3. Under **Offered at**, leave **All locations** ticked or choose the locations.
4. Press **Save service**.

For the new service to be bookable, at least one therapist must be qualified for its category: open **People → Staff management**, press **Edit** on the therapist, tick the category and save.

![Services](docs/screenshots/admin-treatments.png)

### Change service prices

On **Services**, type the new price in the price box and click anywhere else; it saves by itself. Or press **Edit** for everything about the service. Existing appointments keep the price they were booked at.

---

## 7. Website words and pictures

Open **Website → Website management**. On the left, choose the page: Homepage, About Us, Services page, Gallery & Lookbook, Contact & Locations, Shop page, Logo/header/footer, Announcement bar, Promotional popup, FAQ, Policies or SEO.

![Website management](docs/screenshots/admin-website-editor.png)

**How saving works**

| Button | What it does |
|---|---|
| **Save draft** | Keeps your changes. Visitors do not see them yet. |
| **Preview** | Opens the website in a new tab showing your draft. A yellow bar says you are previewing. |
| **Publish** | Puts your changes on the live website. They show within about 15 seconds. |
| **Cancel changes** | Throws away unpublished changes. |
| **Show earlier versions / Load original wording** | Brings back an earlier published version (or the original website text) into the editor. Publish to use it. |

### Update homepage images

Website management → **Homepage** → **Main banner**: press **Replace** under **Banner picture** or **Banner video**. The other homepage pictures are in the sections below (Treatment highlights, Who we are, Special offers). Publish when done.

### Update website text

Choose the page, click into any field, type, then **Publish**. Use **Sections: show, hide and reorder** at the top of the Homepage to hide a section or move it up or down. Add offers under **Special offers** to show a Special offers section.

### Change salon opening hours, addresses and phone numbers

Website management → **Contact & Locations**. Scroll to **Salon locations**, press **Edit** on the location, change **Opening hours**, address, phone, email, Google Maps link or picture, and press **Save location**. Location changes go live as soon as you save.

The times customers can book come from each therapist's working hours under **People → Staff roster**. Change those too if the hours change, and add holidays under **Bookings → Salon closures**.

### Gallery

Website management → **Gallery & Lookbook** → **Pictures** → **Add picture**. Each picture has a description, studio and category (which filter it appears under). Use the arrows to reorder and **×** to remove. Publish.

---

## 8. Bookings

### Manage bookings

- **Bookings → Appointment calendar**: the day's appointments by therapist. Click one to confirm, check in, move or cancel it. Scan a customer's QR pass with the scan button.
- **Bookings → Bookings**: every booking in a list, with filters for date, status and payment. Click a booking to see its payments.
- **Bookings → Requests to confirm**: bookings made with "pay in studio" that need confirming.

![Bookings](docs/screenshots/admin-bookings.png)

### How customers pay

When online payments are switched on, customers choose:

- **Pay in full now**: for example $99.
- **Pay a 20% deposit now**: for a $99 treatment, $19.80 now and $79.20 at the studio.

The time is held for them while they pay (30 minutes by default). The booking is confirmed only when the payment has gone through. If they do not pay, the time is released automatically.

### Check booking deposits

On **Bookings**, the **Payment** column shows **Unpaid**, **Deposit paid**, **Fully paid** or **Refunded**. Choose **Balance still due** in the payment filter to see who still owes money. The Dashboard shows **Booking deposits received** and **Still to collect at the studio**.

### Record remaining payments

1. Click the booking (on **Bookings**, or **Payments** in the calendar).
2. Under **Record payment taken at the studio**, the amount still owed is filled in. Choose **Card**, **EFTPOS** or **Cash**.
3. Press **Record**. The booking changes to **Fully paid**.

### Refund a booking

Click the booking and use **Refund the online payment**. The money goes back to the customer's card and they are emailed. When customers cancel online themselves, refunds follow your rules in **Business settings** automatically.

---

## 9. Orders

Open **Shop → Orders**. **To do** lists paid orders that still need packing, sending or handing over.

![Orders](docs/screenshots/admin-orders.png)

1. Click an order to see the items, the customer and the delivery address with any delivery instructions.
2. Under **Update status**, press the next step: **Processing**, **Packed**, **Shipped** and **Delivered** for deliveries; **Ready for pick-up** and **Collected** for pick-ups.
3. When you choose **Shipped**, add the courier and tracking number (and the tracking link if you have it).
4. Leave **Email the customer about this change** ticked, and press **Save status**.

**Cancel**: choose **Cancelled**, tick **Put the items back in stock** if they will be sold again, and save. Cancelling does not refund. **Refund** sends money back through Stripe (full amount, or type a part amount); tick **Items came back** to return them to stock.

---

## 10. Stock

Stock goes down automatically when an online order is paid. While a customer is paying, their items are held so nobody else can buy the last one.

**Update stock for a product**: **Products → Edit**, under **Stock** choose the location, choose **Set the count to** (stocktake), **Add new stock** (delivery) or **Correct by**, type the number and a reason, and press **Update stock**.

**Shop → Inventory** shows every stock line, including salon-use items, at each location:

- **In-store sale**: record products sold over the counter (enter the price if it differed). It updates stock and the in-store sales figures.
- **Receive**, **Transfer** between locations, **Stocktake**, **Damaged**, **Expired**, **Customer return**.
- **Needs attention** lists low and out-of-stock items. The level for each product is **Low-stock alert** on the product.

![Inventory](docs/screenshots/admin-inventory.png)

Which location sends online deliveries is set in **Business settings** ("Online orders are sent from").

---

## 11. Offers and discount codes

Open **Website → Offers & discounts** and press **New discount code**.

1. Type the code customers will enter (for example `SPRING20`).
2. Choose **Percentage off** or **Dollar amount off** and the amount.
3. Optionally set a minimum order, a maximum number of uses, start and end dates.
4. Under **Applies to**, choose the whole order, chosen products or chosen categories.
5. Press **Save offer**. Use **Switch off** to stop it.

![Offers](docs/screenshots/admin-offers.png)

For a banner across the top of the website, use **Promotional banner** (Website management → Announcement bar). The sign-up popup's wording is under **Sign-up popup**; people who signed up are listed at the bottom of this page.

---

## 12. Business settings

**Business → Business settings**:

- **Appointments and payments**: whether customers can pay in full, pay a deposit, or pay at the studio; how long an unpaid booking is held; reschedule cut-off; how far ahead bookings open.
- **Cancellation and refund policy**: how many hours' notice gets a full refund, and what happens to later cancellations. Keep the wording in Website management → Policies → Cancellation the same.
- **Online shop**: pick-up, standard and express delivery prices and times, free delivery threshold, states you deliver to, which location sends online orders.
- **Business details and GST**: business name, ABN and address on receipts; tick GST if you are registered.

![Business settings](docs/screenshots/admin-settings.png)

---

## 13. Staff and accounts

- **People → Staff management**: add therapists, set what they are qualified for, move them between locations, deactivate leavers. **Staff roster** sets their working hours.
- **Business → User management**: sign-in accounts for the admin. Give everyone their own. **Owner** sees everything; **Manager** runs one location (bookings, staff, stock, orders, reports); **Staff** handle appointments, check-in, payments at the counter and in-store sales at one location. You can reset someone's password, disable an account, or unlock one after too many wrong passwords. The bottom of the page lists recent changes and who made them.

![User management](docs/screenshots/admin-users.png)

---

## 14. Changing your password

Press your name at the top right (or **Business → My account**). Enter your current password, the new one twice, and press **Change password**. Other devices signed in to your account are signed out.

![My account](docs/screenshots/admin-account.png)

**Forgot your password?** On the sign-in page press **Forgot your password?**, enter your username or email, and follow the link in the email within one hour. (This needs your email address on your account and email switched on. Otherwise another owner can set a new password for you in User Management.)

---

## 15. Backing up

**Live website**: your developer sets up an automatic daily backup on the server (DEPLOYMENT.md). You can also download a copy any time: **Business → Backup & export → Database → Download** and **Pictures and videos → Download**. The same page downloads spreadsheets of orders, bookings, customers and stock for your accountant.

![Backup](docs/screenshots/admin-backup.png)

**Office copy**: double-click **BACKUP.bat**. Backups are saved in the `backups` folder, one folder per backup. Copy that folder to a USB drive or cloud storage regularly. To put one back, double-click **RESTORE.bat**, type the number of the backup, then type `RESTORE`. A safety backup of the current data is made first.

Backups contain customers' names, phone numbers and emails. Keep them private and never email them.

---

## 16. Email and payments

Your developer connects these once, using the instructions in DEPLOYMENT.md. **Business settings** shows whether they are on.

- **Email** (Resend): booking confirmations, deposit and payment receipts, cancellations, reschedules, order confirmations, shipping and tracking updates, refunds and password resets.
- **Payments** (Stripe): cards, Apple Pay, Google Pay and Afterpay. Stripe pays the money into your bank account. Refunds you make here are processed by Stripe.

If email is off, everything still works; customers just do not receive emails.

---

## 17. When something goes wrong

| Problem | What to do |
|---|---|
| "Cannot reach the server" in the admin | Check your internet connection. Office copy: run START.bat. |
| START.bat says Docker is not running | Open Docker Desktop from the Start menu, wait for "Engine running", try again. |
| A change does not show on the website | Did you press **Publish**? Wait 15 seconds and refresh the page. |
| A picture will not upload | Use JPG, PNG or WebP under 15 MB. |
| "This file is still in use" when deleting a picture | Remove it from the pages listed first, or use **Replace file**. |
| An account is locked | Wait 15 minutes, use Forgot your password, or ask another owner to unlock it. |
| Anything else | Contact your developer with a screenshot. Do not run STOP.bat, delete Docker or delete folders while a problem is being looked at. |
