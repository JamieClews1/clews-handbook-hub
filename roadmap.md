# Roadmap
## P&L projections and CEO report (31 Dec 2026)
- [x] Unreported months (December) follow Skiptrak and Midweigh sales recorded in the portal by default; trading evidence follows the P&L year after year end; CEO report uses the same adjustment and rebuilds an unsent PDF when figures change. Real-data calculation and tests pass; the Jamie-only P&L screen and a live CEO PDF were not opened (Claude billing pause still in place).
## Sage 50 setup (stage 1, 31 Dec 2026)
- [x] Sage mapping tables, Settings & Sage mapping section with CSV upload preview, Match customers to Sage, shared server-side readiness check, safer CSV export (renamed Export to Sage 50 CSV). 30 tests; signed-in preview check: all 18 existing invoices held back with reasons, nothing exported or changed.
- [ ] New invoice lines do not get a Sage charge type automatically (staff set it per line in the invoice); needs a change to invoice creation, held for a later stage.
- [ ] No in-portal way to add a PO or zero-value reason to an existing invoice; the readiness check links to the invoice only.
- [ ] Finance-role users who are not admin or management cannot read the customer list (existing access rule), so Match customers to Sage is empty for them; needs the owner's decision on widening that rule.
- [x] Pricing Checker checks Skiptrak jobs dated 1 Dec 2026 onwards against the portal price lists, newest first: haulage charge vs customer/broker/residential/Trade list by postcode zone, container and EWC. Recurring skips are ignored when the same customer, site and container appears more than 3 times in this view; the preview shows 444 ignored and 338 checked from 782 December jobs, with no operational writes. Earlier jobs are excluded; uploaded-file checks retain their existing ordering. 888 app tests pass. Weight (per-tonne) charges are not compared: older Skiptrak rows carry no separate added cost and the waste-to-tonnage-rate mapping is ambiguous.
## Driver app field-mode refresh (21 Dec 2026)
- [x] Rebuild Driver jobs around next stops, grouped sites and To do / On the way / Done / Problem states using the RouteOne schedule palette.
- [x] Add site-first job details, saved address/access/contact presentation and quieter contamination actions; preserve photos, signatures and completion.
- [x] Combine contamination reports and Skip Tracker into a Me tab; phone and desktop mocked browser checks plus presentation tests pass.

## Customer portal review (17 Dec 2026)
- [x] Apply the WasteOne v2 customer shell: five sections, Overview home, one header site switcher, sentence-case wording and responsive navigation.
- [x] Rework invoices, documents and recycling reports around scannable tables, automatic loading, real skeleton/error states and linked paperwork.
- [x] Add the reviewed full-page booking flow with PO capture, status chips and pending-booking change/cancel actions.
- [x] Correct PO value presentation, hide unavailable rebate/setup errors, and add customer-scoped Ask One plus pre-filled Help links.
- [x] Verify calculations, permissions, desktop/mobile screens, downloads and booking/PO behaviour; publish remains a separate user action.

- [x] Make submitted Walk Around Checks editable by staff in an explicit edit mode, preserving the original submission timestamp and existing follow-up jobs; verified save/reload, Cancel, no new job creation and test-record cleanup.
- [x] Update buyer External View: estimated owned fleet, verified valuation plus 50% Good / 50% Fair assumptions per bin type, searchable profiles and Not office verified tab; preserved share permissions and verified real link. 301 estimated containers; partial £286,150 valuation, nine without configured rates and seven unmatched verified profiles flagged. Five valuation tests pass; mobile has no page overflow.
- [x] Keep customer Own bins excluded from Total Stock and marked in Live Jobs; align Own counts and filtered counts with collected-position exclusions.
- [x] Reconcile Stock Check Live, Total Stock and Inventory: shared Yard matching/refresh, Own-excluded fleet/coverage, unclassified report rows, full profile/auxiliary reads and explicit failure states; fixed excluded RoRo count. Signed-in every configured size agrees, outlook preserves Yard and booking maths, excluded profiles sum correctly; 40 tests pass. Verified 49 Yard + 252 Clews on site = 301 fleet; 238 active profiles (10 unmatched), 86 required by size. Tallies, jobs and profiles unchanged; estimates and duplicate/unmatched profiles still need physical confirmation.
- [x] Separate Skip and Weighbridge customers in Site History search and timelines; unlocated weighbridge visits stay separate from on-site container estimates. Signed-in Element search opens 922 recorded tickets; 15 tests pass and preview builds clean. No customer or operational records changed.
- [x] Ensure Site History searches list all matching company/address/postcode sites, including saved aliases, using lightweight paged reads before loading a chosen timeline. Signed-in NN11 search shows all 414 results; 13 tests pass and preview builds clean.
- [x] Add Live Jobs Site Map: one pin per site from the same on-site estimate the dashboard shows, searchable by company/site/postcode/address, opening the site's full history. Signed-in run placed 116 of 213 sites (99 postcodes cached, 97 resolved), and Amazon DB17's 5 × 40 yd Ro Ro opened into its 631-job timeline; 7 tests pass. Google map tiles themselves remain unverified — the sandbox origin is rejected by the browser key, so validate rendering on an authorised domain.
- [x] Add Live Jobs Site History: company/street/postcode searches verified against IPR/Royal Oak Way/NN11 8NT; Ford shows two 40yd bins plus its two skips and 271 retained jobs back to October 2020. Read-only timeline filters/order, 200-event expansion and ticket details verified signed-in; phone layout has no overflow, 34 tests pass. History covers retained Skiptrak records, not unavailable archives or inferred physical bin chains.
- [x] Review all 34 PDF pages (33 populated) against completed historical jobs; correct collection replenishment and unknown rental-age handling, add nine opening-position rules across Amazon/Budbrooke/Lawton/Pet Cremation/Colas, and replace future evidence references. Signed-in site rows and Total Stock verified; 49 tests pass. Yard tally unchanged. Site-history recommendation supplied, not built.
- [ ] Resolve PDF discrepancies before further quantity changes: Farnborough mixed 2 versus 3, Taylor Allard dormant-bin annotation scope, CERCONS surviving chain and Spitfire claimed 12yd; blocked on physical/driver confirmation or missing chain evidence.
- [x] Correct Inventory yard to preserve working-stock tally and replay completed movements only after its latest update; 21 tests pass and signed-in Total Report confirms 35/40yd = 4, without double-subtracting Scrapped / Yard Use profiles.
- [x] Make Stock Check live from the latest tally timestamp: completed collections add to Yard and leave To Collect; deliveries subtract, exchanges remain neutral. Fifteen-second refresh, full paged reads and nine tests pass. Signed-in real 12yd delivery reduces Yard 4→3; replayed collection response verifies Yard 3→4 and To Collect 5→4 without changing jobs. Skiptrak completion is known when uploaded, not before; native jobs use actual completion timestamps.
- [x] Waste Out: Clews operator signs Producer; receiving-site sign-off is final, with separate saved evidence, linked Route One PDF reads, and disposal sign-off in the driver app. Eight tests and signed-in form/print-role checks pass; no real disposal signature or live driver completion was submitted during verification.
- [x] Rename Duty of Care Waste Types and add searchable, shared product catalogue from the Midweigh export, with explicit review and admin-managed names/notes; preserve original products, codes and tickets.
- [x] Apply Insights reporting redesign: shared URL dates, Overview, Waste flows, Recovery & incentives, Revenue & forecast and admin settings; Data Uploads retains its route, first navigation position, original tabs and untouched operational code. Signed-in real totals, matched outgoing comparisons, destinations, measured recovery, settings and mobile layout verified; 34 tests pass. Actual tonnes/modelled costs and unknown unmatched rates are explicit. No database migrations, audited settings log, destination alias management or automatic archive-conflict checks introduced; those require a separate data-management implementation.
- [x] Add outgoing headline and destination year-on-year figures, highlighted waste in and out-to-in percentage; 13 tests pass and signed-in 2025 shows 18,612.4t out / 17,412.7t in = 106.9%, with 2024 figures verified.
- [ ] Monthly CEO reporting built with Jamie-only tab, private PDF history, first-of-month 08:00 UTC schedule, measured Midweigh YoY flows, financial forecasts and existing email PDF attachments to Richard/Jamie. Three tests and all three sample PDF layout pages checked (no overlaps/clipping). Blocked: live Claude request reports insufficient Anthropic account credit; automation is persistently paused, no email sent and final real PDF/delivery verification awaits restored billing and explicit Resume.
- [x] Audit all overdue skips/RoRos against 6,941 imported movements; customer-scoped numbered-address matching clears Loftus 51436/51437 with collection 51910, with no zero-balance overdue groups in the audit. Live Jobs rejects partial reads and shares agreement/own-container exclusions; both signed-in pages show 41 chase groups, 23 tests pass. No job records changed; missing/ambiguous collection evidence still needs staff confirmation; publish for the live portal.
- [x] Add admin Toolbox Talk PDF with all recorded signatures from both talk detail and builder print options; shared paginated read-only export, names, London signing dates and saved signature images. Two tests pass; real Daily tyre checks PDF downloaded with all nine signatures and every page visually inspected, no clipped signatures or overlapping rows found (PDF skill). Existing access and unsigned paper forms retained.
- [x] Correct shared Rentals/Live Jobs overdue calculations: replay completed imported movements, match physical container spellings, clear collections and replace exchange tickets; 19 tests pass, signed-in Rentals verified and actual RoRo spelling-match check passes. Missing or differently-addressed collection records still require staff confirmation; no jobs changed.
- [x] Remove Performance Hub branding and legacy staff-header logos; align page titles and actions with simplified WeighOne. Signed-in headings and controls verified, no page errors; navigation/calendar tests pass. Reporting pages and printed paperwork retained.
- [x] Apply Figma visual-system v2 and immediate audit fixes: accessible shared palette, neutral job cards with coloured edges/chips, tabular numbers, readable small text, navigation landmark/skip link/account labels, named job dialog, equal Diary columns/local today and 50-ticket pages defaulting to London today. Signed-in 1,396 tickets paginate across 28 pages; Monday's 39-job board and Sunday Diary highlighting verified with no page errors; 13 tests pass and preview builds clean. Existing booking/exchange haulage and tonnage, permission gates and operational actions retained. Audit’s future seven-workspace restructure, merged assistants, time windows, automated EWC suggestions and embedded route map are not implemented in this immediate update; existing requested nine navigation groups retained.
- [x] Reorganise sidebar to nine uploaded sections and three quick links; shared gated page search, integrated Pricing CMS and admin-only RAMS/Handbook edit views, existing WeighOne rates page. Four access/navigation tests pass; signed-in links, 66 rate rows, edit/view switching and collapse/reopen verified with no page errors. Existing unlisted pages remain available through page search; no records or prices changed.
- [x] Standardise shared vehicle choices across pricing, booking, RouteOne setup, native cards/tickets and WeighOne suggestions. Pickup and 7.5 Tonne are separate options; booking heading is Vehicle Type. Existing codes, historic records, prices, restrictions and allowances retained; missing choices added without invented prices. Signed-in selection verified, 11 targeted tests pass, preview healthy.
- [x] Update booking types (Pickup Truck, Third Party Booking, Waste Out; Waste hidden), active pricing sizes with Enclosed Skip and Own Container, saved rental terms and ticket hire wording. Own rentals blocked in UI and database. 13 tests pass; signed-in draft save/reopen verified and test draft removed. Rental terms stay on ticket; no automatic agreement creation or billing introduced.
- [x] Add rolling six-month booking site bank: 659 recent customer/site/postcode entries (556 with addresses), maintained on RouteOne/Skiptrak changes without recurring scans. Search and customer recent-site suggestions use bank; setup mappings retained. Six tests pass, rolled-back booking verifies trigger, signed-in SUEZ search/site-address selection verified with no job saved. Older entries automatically disappear from search at six months.
- [x] Redesign booking window from Figma: single-column numbered booking order, tinted job choices, compact container/size choices, collapsed considerations and fixed footer price; separate haulage/tonnage and exchange safeguards retained. Signed-in customer search, inherited exchange site, manual date retention and £110/£195 price edits verified without saving; 17 tests pass. Prototype-only time windows, autosave and suggested EWC are not introduced.
- [x] Replace driver job-count capacity with postcode travel, handling and yard-return estimates; 10-hour day including 45-minute break saved and reloaded in Driver settings. Nine tests pass, signed-in Monday totals verified; approximation excludes live traffic/waiting and uses fallback allowances for missing postcodes. No job assignments changed.
- [x] Restyle RouteOne Day scheduler from uploaded tinted-block brief; signed-in Monday cards, job opening, print/finalise menu and unchanged Week verified; 13 tests pass. Capacity uses 10-job fallback. Current data has no confirmation/time-window fields, so neither is inferred; no jobs changed.
- [x] Default exchanges to configured Skip/RoRo zone booking dates; four date-rule tests pass, signed-in RoRo selects 26 Oct and preserves manual 30 Oct across tabs, no job saved, preview clean.
- [x] Copy imported exchange explicit booking prices and add optional fuel surcharge; 13 tests pass, signed-in £811 haulage and £4.95 fuel add/remove verified without saving, preview clean. Skiptrak exports without separate per-tonne rates prompt staff review rather than guessing.
- [x] Streamline new exchanges: inherited-site summary, date/driver/PO first, optional considerations and rate lookup; signed-in imported exchange and tab retention verified without saving, shared native copying tests pass, preview clean.
- [x] Streamline RouteOne job workspace: fixed identity/actions and price summary, searchable site table, safe separate New exchange. Eleven tests pass; signed-in existing-job save/reopen, site search, unsaved exchange and current screen-size actions verified; no new job dispatched.
- [x] Correct RouteOne established site addresses from customer and Skiptrak data; add 81 sites and fill 98 missing addresses; booking/site/future business-cost tabs with POPs and extras before pricing; signed-in selection and tab retention verified without creating jobs.
## RouteOne + WeighOne go-live (plan approved 24 Oct)
- [x] 1. Driver app security: signed driver pass, job ownership checks, no PINs returned, exact imported-driver matching
- [x] 2. Save & send to driver + Draft/Sent badges
- [x] 3. WeighOne RouteOne arrival picker (today ±2 days) with prefill and booked rate
- [x] 4. Several weigh tickets per job; separate Weighed state
- [x] 5. Second-weigh validation (missing / negative net)
- [x] 6. Ready to invoice list in Finance
- [x] 7. Create invoice from job (atomic, no duplicates, kg→t, first tonne included, extras, zero-price reason)
- [x] 8. Create invoice buttons on RouteOne job and WeighOne ticket
- [x] 9. Cash/card priced ticket; paid time preserved
- [ ] 10. End-to-end test with a real booking (blocked: needs a real job booked, driven and weighed by your team)
- [x] Repair customer reset email requests and add public recovery page; request API returns 200, invalid links rejected, six tests pass, preview build clean, create-user deployed.
- [ ] Verify delivery and password saving from a real customer reset email (blocked: customer inbox/link unavailable; customer-facing page changes need publishing).
- [x] Keep the load report job/ticket number pinned small at the top while tallying items and reviewing; page header now stays on screen while scrolling and is opaque. Signed-in tally and review verified with no page errors.

- [x] Limit the P&L access list to active office staff; Jamie-only management and existing grants retained. Five authenticated tests pass and Jamie’s settings list verified.
- [x] Add Jamie-only P&L access management; signed-in grant/revoke save and reload verified, original permissions restored; staff read only, Jamie imports.
- [x] Add private P&L Year-on-Year tracker with revenue/cost selection, matched months and bar charts; 25 tests pass and signed-in Waste Income/Diesel, complete-year and missing-month controls verified against real worksheets.
- [x] Add private P&L Sales view with portal waste values and uploaded other revenue, keeping accounting totals distinct; 30 tests pass and signed-in actuals verified. Missing June Skiptrak evidence leaves complete combined totals unavailable.
- [x] Recognise Lee.Gane and Lee Gane as one RouteOne driver; 9 tests pass and signed-in Wednesday proposal shows 6 drivers working with Lee's 6 jobs. No plan applied.
- [x] Add read-only Skiptrak/Midweigh evidence and optional forecasts in P&L Settings; Clews January alignment fixed, 26 tests pass and Jamie views verified. Missing June completed-status evidence safely blocks adjustments.
- [x] Add read-only Company P&L year-end projections using the selected worksheet; 14 tests pass, Jamie's actual figures and RFS selection verified, preview clean.
- [x] Add month-by-month rest-of-year forecast to Projections, following the prior year's seasonal shape scaled by this year's growth; 10 tests pass, real-figure run verified (Dec follows 2025's pattern), preview clean.
- [x] Add Jamie-only P&L within Finance; restricted worksheet tests pass, Jamie import/save/reload and anonymous restrictions verified; synthetic verification data removed.
- [x] Import supplied 2023–2026 company P&L; every saved worksheet matches source, 2023–2024 contain Full set only, 2025–2026 include both EBITDA tabs; 2026 source errors preserved and flagged. Four tests pass and signed-in reload verified.
- [x] Simplify non-ferrous dispatch date/time and destination recording; save grade preferences atomically and include destinations in stock, history and reports. Five metals tests pass; preview builds clean.
- [ ] Verify metal dispatch saving and preference reuse through a signed-in screen (blocked: no preview session; requesting user has no matching account).
- [x] Apply residential selection in Pricing and Inbox drafts; VAT and material tests pass, personal-email quote verified in preview. Inbox draft end-to-end remains unverified because function authentication rejected the test request.

- [x] Add author-attributed rental notes and No Rental agreements, retaining on-site duration tracking; verify saved changes.

- [x] Correct shared postcode settings so all CV21 postcodes use Zone 1; verified saved coverage and CV21 7DT matching tests.

- [x] Stop unmatched email-quote postcodes such as CV21 7DT silently receiving Zone 3 prices; require a confirmed zone and test postcode matching.

- [x] State the rental charges in pricing quote emails: £18/week skip, £42/week RoRo plus VAT after the saved free period.


- [x] Non-ferrous metal tracking: PIN yard phone app + office section (dashboard, stock with 500 kg alerts, dispatches, prices, reports, audit). No storage locations.

- [x] Correct WeighOne tablet screen filling and retain tablet view when reopening; verify landscape and portrait.

- [x] Add installable WeighOne tablet view, touch-friendly contamination review and staff installation guide; verify tablet layouts.

- [x] Add RouteOne daily driver job sheets and imported-ticket printing, plus print actions on both Midweigh lists; verify real tickets.

- [x] Remove RouteOne driver vehicle icons, resolve groups from daily vehicles, and strengthen vehicle-type boundaries; verify Monday.

- [x] Add RouteOne truck icons and daily vehicle groups, six-driver scrolling, and collapsible groups above eight drivers; verify the board.

- [x] Add WeighOne full-screen mode and a combined RouteOne / Midweigh ticket list.

- [x] Apply presentation-only recommendations from the 2 Oct design brief without changing data management, reporting calculations, access, or DWT.
- [x] Assistant overhaul (history, saved prompts, progress steps, stop/retry, tables, tonnes) and live read-only dashboard figures.
- [ ] Scheduled reports and reporting fixes (deferred by user)
- [x] Add a top-right Help icon and team how-to guides for monthly rebates and skip count.
- [ ] Staci total weight must include every item (pallet entries, bales, dolavs, loose, good/scrap pallets)
- [ ] Green pallet value set to -10 is not being saved on the load report

- [x] Restore WasteOne login by restarting the unresponsive backend and verify sign-ins recover.
- [x] Shareable links for site inductions: staff create links per document; guests read and sign without a login; signatures saved as guest signatures.
- [x] Add reviewed waste-classification defaults and hazardous/POPs capture in Route One, driver sign-off and Weigh One, without changing DEFRA uploads.

- [x] Tidy RouteOne controls into one row; keep New Job prominent; move Driver App and Add Driver into Setup; remove the page Full Screen control.
- [x] Strengthen portal text contrast and refresh shared buttons, tabs, toggles, and key WeighOne icons with WasteOne and semantic colours.
- [x] CRM pipeline steps 3–7: suggested assignee, contract-number linking, price/fuel-surcharge lookups in drafts, extracted-details strip, one-click actions (prefilled New Job, awaiting customer, mark resolved).

- [x] Highlight rental notes waiting to be read.
- [x] Save changed rental chase email addresses to the customer contacts.
- [x] Finance review: show every customer name on invoice lists and in the New invoice list; verify all 18 rows and the full active customer list.
- [x] Show the date beside each Route One booking day (MON 19) on the bookings board; verify live board and day pickers.
- [x] Restore sidebar primary on selected links using the logo green #4DD289 (near-black text, 9.5:1 contrast), neutral hover kept, active section heading and wordmark same logo green; signed-in preview verified.
- [x] Apply WeighOne presentation: numbered first-weigh layout, prominent manual weight, segmented job/physical form, EWC override, fixed signatures/weight footer; Yard default with vehicle cards, quiet summary, urgent/recent reports and linked ticket/weigh-out evidence. Nine existing tests pass; preview compiles.
- [ ] Verify signed-in WeighOne desktop/tablet flows — blocked: no requesting-user account matched; sign-in needed.
- [ ] Live scale capture / saved tare — blocked: no connected scale feed or approved tare source.
- [ ] Banksman operational recommendations (persisted holding, sorting minutes/percentage handoff, approved charges on weigh-out and customer report email) — blocked: require approved operational rules; existing contamination approval/email workflow retained, no automatic charges or sends.
- [ ] Database resize Tiny→Mini offered (cost trade-off shown); approval card cancelled when user sent new message — re-offer when user is ready.

- [x] Container load photos save one-by-one with retries; warn before deleting loads with photos

- [x] Make test-mode tickets obvious: TEST mark on the WeighOne yard list, ticket popup, transaction log and ticket editor, RouteOne job cards and job dialogs, and on printed/downloaded tickets; verified on WB000002.
- [x] Rentals: searchable filter by customer over the over-rental, rental-agreement and own-skip lists (shared filterRentalBins helper + tests); rows keyed by bin key + customer so filtered lists stop showing stale bins; verified live (Conectiv 1 row, Clear back to 34/21/9).
- [x] Rentals/Live Jobs: a container with a collection or exchange booked for today or later is dropped from Over Rental (shared planned-service rule in the container replay; 10 new tests, 35 pass). Signed-in check: chase list 30 → 24 rows, matching the on-screen table exactly; six bins each had a booked Collect/Exchange in November. Under Rental Agreement and Customer Own Skip lists unchanged; Tip/Return bookings not treated as planned service.
- [ ] Weighbridge Waste In pricing: unpriced types show a clear 'No rate set' warning instead of £0; picker prefers priced duplicates. Mixed Municipal Waste (20 03 01) price awaits user decision.
- [x] Draft one standard waste-stream list (names + EWC) across Skiptrak, Midweigh, Route One, WeighOne and Duty of Care — spreadsheet delivered; awaiting user review before any renaming.
- [x] Waste stream standardisation (v5): apply fix list (skip 16 "Check" rows), note EWC changes post completion, protect corrections from re-upload, shared standard list + display names/hazardous *, rate card merge/rename, Duty of Care products, Route One standard waste picker incl. Haulage Only, WeighOne ranking, report of unchanged items.
- [x] Naming review (weighbridge pricing, Route One pricing, Duty of Care, Route One/WeighOne ticket creation): standard pickers everywhere, copied/linked wording standardised, customer price groups moved to standard lines, extra-item codes fixed, Trade/Reconomy/Papilo per-tonne lines and website list renamed (prices unchanged), Haulage Only job type, outgoing WEEE 20 01 35*, Collect/Tip & Return/7.5 Tonne bookings now save. Left as worded: Mixed Inert / RECOVERY lines, bespoke customer cards, commercial fridge/TV/tube item codes.
- [x] Wood split into four agreed codes (WOOD-PAA/PAC/CA/CC) and agreed reference codes shown on weighbridge prices, ticket pickers, Route One pricing/booking pickers and Duty of Care (new Agreed List); today's wood renames reviewed and corrected.
- [x] Apply reviewed container decisions (standard v2): shared names/codes on Route One booking/Setup, WeighOne picker, site timeline and Site History; bespoke asbestos/walk-in/bale choices without price lines; Stock Check renamed 12yd ENC Asbestos / 35yd Compactor; new Banksman jobs take the linked job's container. 142 tests pass; signed-in booking and Britvic history verified. Stored wording unchanged.
- [ ] Container data-error clean-up (14 Route One list entries, 170 Banksman jobs, 6 Midweigh tickets): blocked on the user's review of Container_Types_Standard_v2.xlsx Review tabs.
- [x] Figma legibility review applied portal-wide: darker muted text and brand green, readable sidebar footer, 16px body/14px minimum type scale (print unchanged), 28px titles, WeighOne stat cards, one 3 dp weight format, bold mono registrations.
- [x] Colas Rail reporting section (brief 16 Nov): own nav section; dashboard, monthly reports Jan–Nov 2026 from Skiptrak + linked Midweigh weights, Robert Hopkins hazardous jobs with scanned paperwork + consignment refs, Enva/B&M/Fortress entries (manual + CSV), Sage costs (CSV/manual, ex VAT, adjustments shown), completeness checks, approval with reasons, YTD with opening balances, PDF + Excel, integrations page, audit log. Customer login stays off.
- [x] Colas Rail: daily 5pm automatic QuickConsign reading of scanned paperwork, saving certain numbers and flagging unreadable/missing pages; status, Check now and history in Sources & settings.
- [x] Colas Rail report: click a waste stream to see each collection, its weighbridge ticket(s) or Enva/B&M/Fortress entry and where the weight came from.
- [x] Weighbridge minimum charge per waste type: every waste can be given its own minimum weight (e.g. 1000 kg) with 350 kg as the site default; blank uses the default, 0 means no minimum, soil/hardcore keep their own £ minimum. Prices & Rates has a "Min weight kg" box per type and the derived £ minimum refreshes immediately; WeighOne tickets charge a light load at that waste's weight. Three migrations, 14 pricing tests pass, signed-in set 1000 kg → £205.00 then cleared back to £71.75 / 350 kg verified end to end.
- [x] Load TBT-14 to TBT-37 (24 attached talks) into the Toolbox Talk Bank as Draft with their intended number as the reference; every talk checked for the five house sections, 5 key messages and 5 discussion questions. Not live; numbers removed from titles.
- [ ] Toolbox Talks rebuild per the 2 Dec 2026 brief (Phases 0–8): foundations and data built; approved design PDF and programme export received. Current pages and tables stay until migration is checked; Claude service needs available account credit.
- [ ] Toolbox Talks rebuild (brief 2 Dec 2026, phases 0–8). Foundations, data and Phase 2 Talk studio built. Members opening Toolbox Talks now see the new dashboard, with explicit links back to existing talks and bank. Existing records and signing remain separate until the checked migration. Next: Phase 3 Claude service; needs available account credit.
- [ ] Toolbox Talks Phase 8 migration: Jamie pasted tbt_export.json in chat on 2 Dec 2026 12:44 UTC (37 talks, 52 ideas, 11 law items, 12 plan months, 13 standard rows) — retrieve it verbatim with chat_search, run a dry run with counts and wait for Jamie's OK before writing. Figma frames arrived as "WasteOne-Toolbox-Talks-proposals (1).pdf" in uploads.
- [x] Continue the new design: Phase 2 Talk studio with structured editing, draft autosave, live house checks, measured two-page A4 preview/download, version history and named approval; real dashboard summaries and existing talk cards. Signed-in Jamie save/reload, PDF download, approval lock and new version verified; desktop/tablet/phone inspected, 12 tests pass. Claude controls intentionally disabled until Phase 3; migration not applied.

- [x] Toolbox Talks finish (2 Dec): all seven tabs live with real pages, Writing standard versions, studio Claude panel (suggestions with Accept/Discard, fact gate on approval), dashboard actions, and the approved Phase 8 copy run once: 37 talks, 52 ideas, 12 plan months, 11 law items, 15 draft translations, 6 earlier sessions, 42 sign-offs (totals match per talk on the Copied sign-offs page). Signed-in pages checked; 38 tests pass.
- [ ] Toolbox Talks switch-over, after Jamie has checked the copy: point /toolbox-talks at the new dashboard for everyone, move staff signing to My talks, remove Toolbox Talks from Mass Sign-Off, retire the old pages and old bank. Also outstanding: Claude actions need Anthropic credit (service answers "out of credit"); 13 copied talks are flagged for restructuring into house sections; TBT-14–37 were split by headings, not by Claude; law watch Confirmed/Check/Planned marks were inferred from the status notes.
- [x] Use DeepL for new Toolbox Talks translations, independently of Claude credit; preserve structured sections and immediate signing with no review step.
- [x] Health & Safety overview (/health-safety) and COSHH Assessments (/coshh): register seeded from the five 2020 Word files plus five not-yet-assessed substances; reviews, Word import, SDS attach, operative sign-off and tracker; signed-in create/sign/remove, Word import and PDF export verified; 14 new tests pass.
- [ ] COSHH: public share link / QR for guests and adding COSHH to Mass Sign-Off are not built; dashboard has no site filter (single site) or near-miss categories (reports carry no category).
- [ ] Paid invoices: Finance and My Portal show a Paid mark, with Mark as paid / not paid in Finance (18 Dec 2026). Still to build: upload of a Sage paid-invoice list; waits on a sample Sage file from Jamie.
- [x] Customer portal file sharing: private staff-to-customer uploads/downloads in Documents; Suez outstanding-invoices v2 report added; staff/customer access, isolation, download and phone layout verified.

- [x] RAMS: review rules, single list, record, bulk review and approved clean-up; existing sign-off overdue/shared-login blocks, version evidence, review/publish/archive/Undo and desktop/tablet/phone verified with temporary records only.
- [ ] RAMS retained RA 03: proper manual handling content waits for Jamie; new sign-off session and New RAMS flow are outside this round.

- [x] Rental chase emails now state the date the charges apply from: the coming Wednesday, worked out automatically for each email. 10 tests pass and the live draft on /performance-hub/rentals was checked signed-in.

## Pricing Checker (30 Dec 2026)
- [x] Add empty Rentals-style shared price-audit workspace: CSV/Excel uploads and saved matching, unreadable rows, exact/date-effective prices, separate extra flags, filtering, review notes and Excel export. Existing jobs/prices/logins unchanged.
- [x] Grant Sharon (sharon@clewsrecycling.co.uk), Jamie’s company account and Ryan use/access-management rights, enforced by dedicated Cloud policies and RPCs. Verified real empty page/access list and anonymous access RPC refusal; inspected RLS and grants. No live test records added.
- [x] Verify desktop/mobile and browser-intercepted uploads, matching reuse, reviews/reload, extras and Excel download; validate exported amounts/notes and 875 passing tests (8 skipped). Actual upload/review persistence was not exercised because no sample/test data may be created.
- [x] Pricing Checker: include the expected fuel surcharge in the price checked for each job (user choice 30 Dec 2026)
- [x] Pricing Checker: ignore bespoke-pricing customers (marked on Customer price lists; Forward Waste Management Ltd set) — 2 December jobs now ignored
- [x] Pricing Checker: NN6 7 uses Zone 1 for Crick/DIRFT addresses, Zone 3 otherwise. Preview job 53470 now shows Zone 1 and a £20 difference rather than Not recorded.
- [x] Pricing Checker: ignore jobs whose recorded waste type is absent from all portal price lists, with a visible exclusion count (26 in preview). Missing waste evidence remains checkable as an error. 894 tests pass; signed-in preview verified without writes.
- [x] Pricing Checker: ignore jobs whose customer, site and container have been done more than 3 times at the same haulage price across all Skiptrak history (agreed price by repetition); count shown on the page.
- [x] Pricing Checker: no fuel surcharge expected on Reconomy jobs; Biffa stays on the major broker list with fuel surcharge.
- [x] Pricing Checker: jobs Skiptrak marks Domestic are assumed Trade unless the charge is exactly the residential price.
- [x] Pricing Checker: accept an exact lift price shown on any relevant active matrix row for the same container, waste and movement, even when it is another customer/zone row; unrelated prices and fuel-surcharge differences still show. 900 tests pass; preview wrong prices reduced to 29.
- [x] Pricing Checker: when an accepted matrix price is in another zone, use that zone for fuel too; job 53735 now shows Correct at £389.86 including £6.53 Zone 2 fuel. Regression test added.
