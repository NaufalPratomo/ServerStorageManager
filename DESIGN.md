# DESIGN.md — Server Storage Manager (Indolakto UI Style)

## Direction & Design Read

> Reading this as: internal Windows Server storage console and file manager for IT/office LAN users, aligned with the **Indolakto** web suite visual language (`SAT-ILO-PWS` & `IPMS`), dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.

- **Dials:**
  - `ENERGY 1` (calm, reliable, focused on files and disk capacity)
  - `RHYTHM 2` (KPI summary strip + structured drive cards with `mt-3 pt-3 border-t` footer + tabular ledger views for files, trash, and activity)
  - `MOTION 1` (crisp hover/active feedback and subtle `active:scale-[0.98]` button press, respecting `prefers-reduced-motion: reduce`)

## Core Palette (Indolakto Steel-Blue `#3b75ad`, WCAG AA verified)

- **Light mode (default, matching `SAT-ILO-PWS` & `IPMS`):**
  - Canvas `#f8fafc`, Surface `#ffffff`, Subtle `#f1f5f9`, Hover `#f0f5fa`
  - Structural divider `#e2e8f0`; interactive control border `#708094` (`4.04:1` on `#ffffff`)
  - Primary text `#0f172a`, Secondary `#334155`, Muted `#526071` (`5.86:1` on `#f1f5f9`)
- **Dark mode (working toggle):**
  - Canvas `#0d131b`, Surface `#151d28`, Subtle `#1d2735`, Hover `#243143`
  - Structural divider `#2a3647`; interactive control border `#6c7d94` (`4.04:1` on `#151d28`)
  - Primary text `#eef2f6`, Secondary `#cbd5e1`, Muted `#96a5b8` (`6.01:1` on `#1d2735`)
- **Accent (Indolakto Steel-Blue):**
  - Light `#3b75ad` (hover `#2f5f8d`, white text `4.85:1`), Soft `#f0f7ff`, Text on soft `#2b5c8a` (`6.48:1`)
  - Dark `#6aa3dc` (hover `#8bb9e6`, dark text `6.73:1`), Soft `rgb(106 163 220 / 0.16)`, Text on soft `#93c5f5`
- **Semantic states (all >= 4.5:1 on soft backgrounds):**
  - Danger: `#be123c` on `#fff1f2` (dark `#fda4af` on `#3a1822`)
  - Warning: `#92400e` on `#fef3c7` (dark `#fcd34d` on `#342410`)
  - Success: `#047857` on `#ecfdf5` (dark `#6ee7b7` on `#103025`)

## Typography & Offline Constraint

- Primary typeface: `"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif` (100% offline, zero external Google Fonts CDN requests).
- Numbers, file sizes, percentages, timestamps, and IP addresses use `tabular-nums`.
- `font-mono` is reserved strictly for code/plain-text file preview inside `PreviewModal` and typed confirmation path strings.

## Indolakto Signature Elements

- **Sidebar & Header alignment:** matched `h-16 lg:h-[72px] border-b border-[var(--ssm-border)]` header band across both the sidebar brand area and top bar.
- **Active navigation marker:** soft blue fill `#f0f7ff`, blue text `#2b5c8a`, `font-semibold`, `rounded-lg`, and the signature **right-edge vertical `#3b75ad` indicator pill (`w-1 h-6 rounded-l-full`)**.
- **KPI & Drive Cards:** flat `rounded-xl` white cards with `border-[var(--ssm-border)]`, label + right-aligned icon, large bold `tabular-nums` metric, and `mt-3 pt-3 border-t` summary footer.
- **Primary buttons:** `rounded-lg bg-[#3b75ad] hover:bg-[#2f5f8d] text-white active:scale-[0.98]`.
