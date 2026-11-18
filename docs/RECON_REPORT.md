# Frontend recon report: Let's Relax (2026-11-18)

Read-only analysis of the AI Studio frontend export, now at `F:\relax\frontend`. Decisions made after this report are recorded in `../AGENTS.md`.

## 1. Snapshot
- **Stack:** React 19, Vite 8, TypeScript (strict + `noUncheckedIndexedAccess`), Tailwind 4, React Router 7, Zustand 5, TanStack Query 5, react-hook-form + zod 4, Recharts 3.
- **Unused dependencies:** `@google/genai`, `express` and `dotenv` are installed but nothing in `src` uses them.
- **Size of `src`:** pages 57 files / 19.3k lines · components 51 / 8.5k · data 10 / 3.9k · lib 6 / 3.4k (`api.ts` alone is 2,941) · types 3 / 1.1k · hooks 12 · stores 4 · router 6.
- **Mock data:** about 240 seeded records persisted in one localStorage blob.

## 2. Architecture
- **Routing:** `router/routes/{public,client,staff,admin}.tsx`, guarded by `RoleGuard`, which checks the role only. About 37 admin routes.
- **Data layer:** `lib/api.ts` (about 150 async methods over an in-memory DB). 38 page/component files call `api.*` directly and 23 use the hooks, so **the swap point is `api.ts`**.
- **State:** Zustand stores `auth`, `cart`, `ui`, `notification`. Server state uses TanStack Query.
- **UI:** primitives in `components/ui/*`, shells in `components/layout/*`, feature folders `components/feature/{orders,clients,calendar,cart}`.
- **Pain points:**
  - 2,965 inline hex colour classes against 62 CSS variables, so retheming is slow.
  - Very large files: `NewOrderModal` (2,150 lines), `OrderDetailsModal` (1,352), `AdminWhatsAppPage` (1,157).

## 3. Domain model (from `types/domain.ts`)
Money is a plain number today, and naming is inconsistent (`price`, `priceSar`, `amountSar`). Dates are `YYYY-MM-DD` + `HH:mm` strings, plus ISO timestamps.

| Domain | Entities | Key enums |
|---|---|---|
| Auth / roles | UserAccount (not linked to Staff or Client), RolePermission (Arabic labels) | UserRole: ADMIN, STAFF, CLIENT |
| Cities | City (nameAr/En, deliveryFee, neighborhoods as text[]), Branch | — |
| Catalog | SpaService (+ embedded addons), SpaPackage (N-N services) | — |
| Staff | StaffMember (commissionRate, shifts, serviceIds), BlockedTime, OfficialHoliday | HolidayClosureMode |
| Clients | Client (+ addresses, notes, documents as data URLs) | ClientTag uses **Arabic strings as values** |
| Orders | Order (subtotal, discounts, VAT, delivery fee, total, paid; coupon/voucher, gift), OrderItem, OrderPayment, timeline, notes, documents, Booking, DeliveryDriver | BookingStatus: PENDING, CONFIRMED, ON_WAY, IN_PROGRESS, COMPLETED, NO_SHOW, CANCELLED · OrderStatus: PENDING, AWAITING_CLIENT, CONFIRMED, IN_PROGRESS, COMPLETED, CANCELLED · PaymentStatus: UNPAID, PARTIAL, PAID, REFUNDED · PaymentMethod: CASH, MADA, APPLE_PAY, BANK_TRANSFER, STC_PAY, LOYALTY, LINK · OrderSource: STOREFRONT, WHATSAPP, INSTAGRAM, CALL, ADMIN, POS |
| Reviews | Review | PUBLISHED, PENDING, HIDDEN |
| Marketing | Coupon (PERCENTAGE/FIXED, maxUsage, dates), Promotion, LoyaltyTransaction | EARNED, REDEEMED, EXPIRED |
| Messaging | WhatsApp config, campaigns, sequences, inbox, notification templates | segments ALL, CHAMPIONS, LOYAL, POTENTIAL, NEW, AT_RISK, DORMANT |
| CMS | CmsPage, FAQ, Banner, HomeSection, theme, gallery, BlogPost | blog and gallery categories are Arabic strings |
| Settings | StoreSettings (vatRate, slot interval, lead time, autoConfirm, payment toggles, loyalty settings) | OPEN, MAINTENANCE, CLOSED |
| Support | SupportTicket | OPEN, IN_PROGRESS, RESOLVED |
| Add-ons | billing, mobile app, marketplace, POS, inventory, purchases, expenses, courier, warranty, smart locks, commission tiers | most link by **branchName text, not ids** |

## 4. Business rules found (all move to the backend)
- **VAT is overstated:** the code computes `total × 0.15` on a VAT-inclusive total, in `api.ts` (`recalculateOrderTotals`, `createOrder`, POS checkout), `AdminPosPage.tsx:114` and `NewOrderModal.tsx:618`. Billing and Expenses use `/1.15` correctly. The 15% is hard-coded and `settings.vatRate` is ignored.
- **Coupons:**
  - Hard-coded fallback codes `RELAX20`, `WELCOME50`, `VIP100` and voucher `SPA100`.
  - Coupon dates and `maxUsage` are never checked.
  - `BookingPage.tsx:77` repeats the logic on a different base (including the delivery fee).
- **Loyalty:** `round(total)` points added when the order is created. The settings are ignored and nothing is written to the ledger.
- **Commission:** hard-coded 30% in `StaffDashboardPage.tsx:36,41`. Tier rules are seed data only.
- **Status transitions:** nothing is validated.
  - A booking status change overwrites the order and every item on it.
  - Bulk updates skip the order.
  - NO_SHOW is ignored for the order.
- **Slots:** fixed hourly slots 09:00–21:00. No conflict check against bookings, blocked times, shifts or holidays.
- **Cancellation:** the policy says 12 hours (`data/cms.ts:77`), but clients can cancel any time.
- **Order numbers:** `2807 + count`, which will collide.

## 5. API surface
The REST plan is per domain under `/api/v1`: auth, cities, branches, catalog, staff, availability, clients (+ notes/documents/addresses/import), orders (+ quote, status, payments, item reschedule/duplicate/remove), bookings (+ bulk-status), reviews, coupons, loyalty, tickets, settings, roles, CMS, blog, WhatsApp, search, and add-ons later. Order and booking list filters and sort keys are in `frontend/src/types/api.ts`.

## 6. Auth as found
- Default user is the admin (`SEED_USERS[0]`).
- Plaintext passwords in `data/users.ts`.
- Client login is phone-only with no OTP, and unknown numbers become guests.
- "My bookings" is matched by name or phone substring.
- Roles are Arabic labels and nothing enforces them.

## 7. i18n
- No i18n library. `lang="ar" dir="rtl"` is hard-coded. About 2,860 lines of JSX contain Arabic.
- RTL-safe Tailwind: 169 logical-property classes against 1 physical one.
- **Decision:** `xxxAr` + nullable `xxxEn` columns. Add `i18next` before the English launch, after the core waves.

## 8. Other risks
- Copied names everywhere (clientName, staffName, …).
- Files stored as data URLs.
- Fabricated report revenue (`AdminReportsPage.tsx:196`).
- AI Studio page is UI-only.
- Location URL is a hard-coded Riyadh pin.
- Segments are measured from a frozen date, 2026-11-17.
- Errors are thrown as Arabic sentences.

## 9. Scope tiers
- **Must have:** auth, cities/branches, catalog, staff + schedules, clients, availability, orders/bookings/payments with server pricing, coupons, loyalty earning, reviews, settings, basic CMS, WhatsApp utility notifications, roles, real reports.
- **Later:** campaigns/sequences, inbox, blog, pixels, mobile app, billing, marketplace add-ons (POS, inventory, purchases, expenses, courier, warranty, smart locks, AI Studio, commission tiers), loyalty redemption, vouchers, BNPL.

## 10. Waves
| Wave | Scope |
|---|---|
| W0 | Scaffold + admin auth + cities/branches |
| W1 | Catalog |
| W2 | Staff, schedules, holidays |
| W3 | Clients + OTP |
| W4 | Pricing/quote, availability (transactional), order/booking state machine, payments, coupons, loyalty |
| W5 | Portals, reviews, notifications |
| W6 | Settings, CMS, roles enforcement, reports |
| W7+ | Gateway go-live, marketing, add-ons |
