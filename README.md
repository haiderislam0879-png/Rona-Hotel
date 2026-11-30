# Hotel Rona · Financial Back-Office & NTMP Readiness System

Financial management, double-entry accounting, Saudi VAT tracking, treasury reconciliation, and Saudi Ministry of Tourism (NTMP) Financial API preparation platform for **Hotel Rona, Al Khobar, Saudi Arabia**.

## Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (SAR currency, `Asia/Riyadh` timezone, EN/AR RTL-ready layout)
- **Backend**: Express.js (`server.ts`) with REST API (`/api/*`)
- **Database**: Cloud SQL for PostgreSQL via Drizzle ORM (`src/db/schema.ts`)
- **Authentication & RBAC**: Google Sign-In via Firebase Authentication (`src/lib/firebase.ts` / `src/lib/firebase-admin.ts`) paired with PostgreSQL roles (`Administrator`, `Manager`, `Accountant`, `Read-only user`) and granular module permissions

## Environment Variables

Configure these variables in your runtime environment / Secrets panel (never commit secrets):

- `SQL_HOST` — Cloud SQL Auth Proxy Unix socket path or host
- `SQL_DB_NAME` — PostgreSQL database name
- `SQL_USER` — Application read/write SQL user
- `SQL_PASSWORD` — Application SQL user password
- `SQL_ADMIN_USER` — Drizzle Kit migration admin SQL user
- `SQL_ADMIN_PASSWORD` — Drizzle Kit migration admin password
- `APP_ENCRYPTION_KEY` — 32+ character server-side encryption passphrase for Ministry NTMP API secrets
- `APP_URL` — Public application URL

## Running Locally

```bash
npm install
npm run lint
npm run build
npm run dev
```

Production server:

```bash
npm run build
NODE_ENV=production npm start
```

## Accounting & Compliance Principles

- **Double-Entry Integrity**: Every posted revenue, expense, cash adjustment, bank transfer, and manual journal entry generates balanced journal lines (`Total Debit === Total Credit`).
- **Immutability**: Posted transactions cannot be silently modified; corrections require offsetting reversal entries and are recorded in `audit_logs`.
- **Saudi VAT**: Rates and classifications (`Standard Rated 15%`, `Zero Rated`, `Exempt`, `Out of Scope`) are configurable in the VAT module. The system does not claim ZATCA e-invoicing compliance without verified integration.
- **Ministry of Tourism (NTMP)**: Live API transmission is blocked until official Ministry Developer Portal endpoints, credentials, and schemas are confirmed and configured.
- **Demo Data**: Sample records are tagged `is_demo_data = true` and can be cleared in **Settings -> Clear Demo Data** prior to live hotel operation.
