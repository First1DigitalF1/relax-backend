# PROGRESS

## Done
### W0: scaffold + admin auth + cities/branches (2026-11-18)
- **Backend:** NestJS 12, Prisma 7, embedded PostgreSQL 17 (`db:start`/`db:stop`), global JWT guard, `@Roles`, error-code filter, Swagger.
- **Tables:** `users`, `cities`, `neighborhoods`, `branches` (bilingual columns, Decimal money).
- **Endpoints:** `POST /auth/login`, `GET /auth/me`, `GET|POST /cities`, `GET|PATCH /cities/:id`, `GET|POST /branches` (`?cityId`), `GET|PATCH /branches/:id`.
- **Frontend** (behind `VITE_USE_REAL_API`): `src/lib/http.ts` (new); `api.getCitiesAndBranches` and `api.toggleBranchActive` use the API; admin login uses the API. In real mode there is no default admin and no demo shortcut for admin.
- **Verified:** `npm run typecheck`, `npm run build`, `db:seed`, and `npm run test:smoke` (11 checks). Frontend: `tsc --noEmit` and `npm run build`. CORS and env injection checked with curl.
- **Not verified:** clicking through the admin UI. The in-app browser refused to open localhost.

## Known issues / backlog (with target wave)
- **Frontend VAT bug** (do not fix until `/orders/quote` exists, W4): VAT is computed as `total × 0.15` on a VAT-inclusive total, which overstates it (should be ×15/115). Locations: `src/lib/api.ts` `recalculateOrderTotals` + `createOrder` + `checkoutPosOrder`, `AdminPosPage.tsx:114`, `NewOrderModal.tsx:~618`. Fix: show server-computed totals.
- `BookingPage.tsx:77` duplicates coupon logic client-side, including hard-coded codes (W4).
- `branches.staffCount` returns 0 until the staff module exists (W2). The cities page shows 0 in real mode.
- `GET /cities` and `GET /branches` are public and include inactive rows (same as the mock). Decide in W1 whether the storefront should only see active rows.
- **Auth hardening:**
  - Login rate limiting (needs `@nestjs/throttler`, not yet approved).
  - Refresh tokens or an httpOnly cookie (the token currently lives in localStorage).
  - Validate the session with `/auth/me` on app load.
- The plaintext mock passwords in `frontend/src/data/users.ts` stay until staff/client auth goes live (W2/W3). The mock admin entry stays for mock mode only.
- `.aistudio/` and the 386 MB of unused videos in `public/assets/aistudio/` were not committed.
- **Payment gateway:** verify SAR support before choosing the sandbox gateway (W4).

## Next
W1: catalog (services, add-ons, packages) + public pages.
