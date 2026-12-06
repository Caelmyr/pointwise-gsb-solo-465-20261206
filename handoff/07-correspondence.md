# Fixed seal correspondence (right-loss-zero Maple)

- Seal: `handoff-maple-four-00.01.02.03.10.11.12.13.2.3` from source card `MP-408`; left loss 120, right loss 0, 10 leaves.
- Row reader RR-3 (marks X+ / Y+): **reject**, 6 cells read, peak 3 slots; stopped before (6,0) needing leaf 11; live leaves 00, 01, 10.
- Column reader CR-3 (marks Y+ / X+): **accept**, 64 cells (positions 0..63 once), peak 3 slots.
- Covered reader CV-3: reads ["Y+",null] → pending; no cell stepped.

Every per-cell proof row on both working machines was checked against the fixed seal leaf bounds and its written floor mean; the three desk files replay from the same seal events and carry identical leaves and means.
