# FruitGo withdrawal system
- [ ] Rename visible PowerBank branding to FruitGo without changing the established visual design.
- [ ] Add backend fee snapshots, pending wallet holds, bank-detail validation/encryption, and user request/history/timeline APIs.
- [ ] Add admin withdrawal management, confirmations, settings, filters, statistics, and audit logs.
- [ ] Send net payout only on admin approval; handle verified callbacks idempotently and reconcile uncertain payouts without automatic retries/refunds.
- [ ] Test accounting, refunds, duplicate protection, callback states, permissions, and mobile/admin flows.
- [ ] Deploy the PHP migration/backend on Hostinger, configure MXPay credentials, and Publish; live payout remains untested until credentials and callback verification are configured.

# Daily valid invite task
- [x] Replace deposit-only ₹50 bonus with automatic valid-invite purchase rewards and Task progress.
- [x] Verify 29 PHP invite assertions, 30 daily-commission regressions and 30 frontend tests; real local login/deposit/purchase/Task read-back confirms ₹150 then ₹200 and cycle reset at mobile/desktop sizes. Live Hostinger data is unverified.
- [ ] Activate on Hostinger (requires migration 010 and four PHP files) and Publish.

# Weekly referrals and Team navigation
- [x] Remove forced Team highlight on Team Levels.
- [x] Show per-user weekly direct invites, currently active referrals and invested members in admin.
- [x] Verify six weekly PHP rules, eight downline rules, eight frontend tests, and simulated signed-in screens/search; live Hostinger data is unverified.
- [ ] Activate weekly counts on Hostinger by uploading updated downline service and admin content controller; publish frontend (requires user deployment).

# Missing commissions
- [x] Simple admin page: list missed B/C/D commissions, credit to wallet per user or all.
- [ ] Upload new backend to Hostinger and Publish.

# Downline performance
- [x] Add shared plan-based referral activity and admin downline performance.
- [x] Move level commissions to a separate member page with manual WhatsApp reminders.
- [x] Test 8 PHP activity/traversal rules, 28 frontend tests and simulated signed-in user/admin level/member flows; live Hostinger data and actual WhatsApp delivery are unverified.
- [ ] Deploy updated PHP service/controllers on Hostinger (requires user upload); publish frontend changes.

# PowerBank visual matching
- [x] Redesign Plans with a two-column illustrated grid and wallet-only purchase details.
- [x] Verify balance checks and mobile/desktop layout; simulated signed-in purchase failure, deduction, activation and investment read-back passed. Live-money purchase was not performed.
- [x] Match shared palette, Inter type, controls, and navigation to references.
- [x] Match login and registration composition and illustrations.
- [x] Match dashboard and remaining seven screens, preserving actions and rules.
- [x] Check all ten pages at mobile and desktop widths and run existing tests.
# Full prototype
- [x] Admin panel (12 sections + logout) with shared demo state
- [x] User web dashboard (10 sections + logout)
- [x] Sign up without email, mandatory invite code; login with Remember Me

# Real backend (PHP + MySQL)
- [x] Phase 1: API foundation + 14-table schema + app API client
- [x] Phase 2: sign-up, SMS codes, log-in, reset
- [x] Phase 3: user panel data
- [x] Phase 4: admin login + users
- [x] Phase 5: plans, referrals, notifications
- [x] Phase 6: reports, logs, security tests

# Maintenance mode repair
- [x] Enforce saved maintenance setting in PHP and show maintenance on user screens.
- [x] Keep admin access and payment callbacks available; prevent misleading toggle saves.
- [x] Verify PHP rules, 18 frontend tests and simulated on/off screen transitions at mobile and desktop sizes.
- [ ] Activate on Hostinger (requires uploading the updated PHP API).

# Forgot password page
- [x] Add a mobile password recovery page linked from login, using existing SMS reset endpoints.
- [x] Verify signed-out access, validation, and reset transitions with simulated API responses; live SMS requires Hostinger configuration.

# Three-level referral commissions
- [x] Credit three uplines atomically when daily investment earnings accrue, with duplicate protection.
- [x] Test rates, catch-up earnings, missing uplines, cycles, repeat accrual, rollback, and concurrency (30 database assertions passed).
- [x] Document migration and cron deployment on Hostinger.
- [ ] Activate on Hostinger (requires importing migration 007 and uploading the updated PHP ledger; cron is needed for unattended accrual).
