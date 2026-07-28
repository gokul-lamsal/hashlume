# Hashdraw Spec

Hashdraw is a block-anchored draw for MDS deposits. This file is the working rulebook for the dashboard and backend implementation.

## Core Rules

- Dedicated Hashdraw deposit address only. Do not use the mining pool payout address.
- `1 gMDS` equals `1 roll` in production. Test config may use `0.01 gMDS` per roll.
- Only whole gMDS count toward rolls.
- Decimal deposits are floored:
  - `1.0 gMDS` -> `1 roll`
  - `3.2 gMDS` -> `3 rolls`
  - `3.8 gMDS` -> `3 rolls`
  - `<1 gMDS` -> `0 rolls`
- If a roll hits, the winner receives `90%` of the Hashdraw wallet balance.
- `5%` remains reserved for the next Hashdraw round.
- `5%` goes to the dev/pool address.
- If no roll hits, the pool stays open and keeps growing.
- After a win, the next round starts after `6` more blocks:
  - winning block `1200`
  - next round start block `1206`

## Round States

- `OPEN`: deposits are accepted for the current round.
- `COOLDOWN`: settlement is complete; waiting until `winning_block + 6`.

## Randomness

Before a round opens:

1. Generate a random `secret_seed`.
2. Publish `seed_commitment = BLAKE3(secret_seed)`.
3. Fix the round id and challenge start block.

Each deposit creates rolls. Every deposit resolves against a fixed future block:

```text
deposit_anchor_block = deposit_height + 6
roll_seed = BLAKE3(secret_seed || deposit_anchor_block_hash || round_id || coin_id || address || roll_index)
roll_value = first_8_bytes(roll_seed) % win_odds
win if roll_value == 0
```

The backend waits until the deposit anchor block has 6 confirmations before showing a final win/no-win result.

## Verification

The live round verification panel shows only:

- full seed commitment
- challenge block
- roll odds

After a round settles, the round history card shows:

- winning roll index
- winner
- payout tx
- revealed seed hash

Clicking a history card opens a confirmation modal showing:

- winning roll
- winner address
- payout tx
- revealed seed hash
- seed commitment
- winning deposit anchor block
- winning deposit anchor block hash

Users verify by:

1. Checking `BLAKE3(revealed_seed) == seed_commitment`.
2. Fetching the deposit anchor block hash from the Midstate chain.
3. Computing `BLAKE3(revealed_seed || anchor_block_hash || round_id || coin_id || address || roll_index)`.
4. Applying modulo `win_odds`.
5. Checking a hit means `roll_value == 0`.
6. Checking the payout tx sends `90% / 5% / 5%` correctly.

## Backend V1

V1 is backend-managed but transparent.

The backend must:

- watch the dedicated Hashdraw address
- store all deposits
- publish round data
- calculate rolls with `floor(amount_gmds)`
- publish the deposit order used for roll mapping
- reveal the seed after a winning roll
- broadcast payout tx
- store payout tx hash

Use SQLite for V1.

Suggested tables:

- `rounds`
- `deposits`
- `participants`
- `settlements`
- `seeds`

Suggested API:

- `GET /api/hashdraw/current`
- `GET /api/hashdraw/history`
- `GET /api/hashdraw/round/:id`
- `GET /api/hashdraw/verify/:id`

## Future Covenant Version

The fully trust-minimized version should use Midstate script/covenant rules to enforce settlement or refunds on-chain.

Until then, V1 users trust the backend to:

- include all deposits
- reveal the committed seed
- pay the winner
- reserve next-round funds
- pay the dev/pool share

The dashboard must make this transparency boundary clear before public launch.
