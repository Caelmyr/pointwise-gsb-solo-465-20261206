# Vacuum Tray

Serve this directory with `python3 -m http.server 8040` and visit its index in a browser. No package install is required. Run `node --test` to exercise the rules.

Fit either original carrier, choose a nozzle and draw or vent two units. The actual pipe links a pair of cups under the deck. A locked sleeve isolates only the indicated seat and leaves the current gauges in place. Later strokes equalize the actual connected group, assigning an odd unit to the nozzle.

Push the trolley once to move every piece on a cup below 3 to the pickup tray. Stroke and sleeve controls end at the receiving stop. The original piece letters stay with the pieces. Both PNGs have one pixel per original seat. The CSV includes every cup at every real action and its resulting placement. Archive slips for later export, save a shift to work on it elsewhere, or upload a receipt to replay its line-by-line evidence against its named original.

## Pickup transfer consignment (B and C only)

Only B and C that truly fell into the pickup tray can enter a new transfer carrier; A and D stay on the original carrier. One lockable woven pad sits under the tray. Its strong grain is one of `flat (1,0)`, `U (4/5,3/5)` or `V (3/5,4/5)`; the weak grain is that direction rotated a quarter turn. The strong and weak grains alone carry shear ratings 4 and 3, and a simultaneously loaded square shares that single capacity: project the signed pull onto both grains, take absolute values divided by the ratings, and sum them into the consumption.

- Pulls grow linearly with the normalized stroke `p` (0 to 1): B is `p·(3,4)`, C is `p·(-3,4)`.
- While consumption ≤ 1 the square does not move. Above 1, each small segment contributes `(consumption − 1) × segment stroke` to the accumulated ruler distance (`src/mat.mjs`, with an analytic integral and an independent segmented tally).
- B drops into the supplementary pickup box after sliding past its `1/4` lip; C's lip is `3/10`. Resting exactly on a lip still keeps the square on the carrier. The first crossing is recorded once with its lip ruler position and stroke; a boxed square never returns to the tray.
- A consignment locks exactly one grain. Previews move no square. A real run saves its shift at `p = 3/4`; reopening replays the ledger and resumes from the exact accumulated ruler distances.
- Grade results: the flat pad drops B (both squares reach `169/600`); U keeps both with lips `7/60` (B) and `1/6` (C) left; V keeps both with lips `9/40` (B) and `107/1560` (C) left. U is the adopted qualified grade because V would protect B more but C less.
- The receiving claws share one rod moving both claws to one ruler position in `[0, 1/2]`, each within `1/8` of the real along-slot target. The current on-site C-claw extra reach is added to the C target. The same retained set is trialled at extra reach 0 and `3/10`. No common position, a missing current measure, a boxed real piece, or broken provenance are each recorded separately. Consignment shifts and receiving receipts reopen independently and replay against their named original.

Run the full evidence chain with `node scripts/run-order.mjs`. The new rules are covered by `node --test test/workbench.test.mjs test/consignment.test.mjs` (65 tests).
