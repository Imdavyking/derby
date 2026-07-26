---
name: derby
description: Create, join, and settle trustless friendly-wager pools for World Cup matches on Injective, via the Derby MCP server. Use whenever the user wants to bet a friendly amount with friends on a football/World Cup fixture, check a pool's status, or find out if a match is final and who won a pool.
---

# Derby: friendly World Cup wagers, settled on-chain

Derby lets a group of friends stake a friendly amount (in USDC on Injective)
on the outcome of a World Cup match, with no organizer ever holding the
money. The whole pot is split evenly among whoever picked the winning side;
if nobody did, everyone gets refunded.

This skill assumes the Derby MCP server is connected and its tools
(`create_pool`, `join_pool`, `check_score`, `settle_pool`, `list_pools`,
`get_pool`) are available.

## When to use this

- "Set up a bet with my friends for tonight's match"
- "Create a pool for Nigeria vs Argentina, $10 a head"
- "Has anyone joined my pool yet?"
- "Is the match over? Did we settle the pool?"
- "Who won pool #3?"

## Custody model — say this if asked who's joining

This build derives four demo accounts (oracle + three demo participants:
alice, bob, carol) from one relayer mnemonic, purely so a full multi-person
flow can be run and judged without a separate wallet UI. When a user asks to
"join" or "create" a pool, ask which demo participant they want to act as
(alice, bob, or carol) unless they've already said. Don't silently pick one.

## Flow

1. **Finding the fixture.** You need a TheSportsDB event id for `fixtureId`.
   If the user only gives team names, use whatever search/browse tool you
   have to find the event id first (TheSportsDB's `searchevents.php`
   endpoint is free and keyless if you need to hit it directly). Don't guess
   an id.

2. **Creating a pool.** Call `create_pool` with `fixtureId`, `homeTeam`,
   `awayTeam`, `buyInUsdc` (a decimal string like `"10.00"`), `matchStartUnix`
   and `refundDeadlineUnix` (Unix seconds — default the refund deadline to a
   few days after the match if the user doesn't specify), and `creator`.
   Read back the pool's assigned id with `list_pools` or `get_pool` right
   after, since `create_pool` doesn't return it directly (it comes from
   on-chain sequence state).

3. **Joining.** Call `join_pool` with the `poolId`, the chosen `side`
   (`home` / `draw` / `away`), and `participant`. The tool reads the pool's
   exact buy-in and denom from chain state itself and attaches the matching
   funds — never ask the user to compute the amount themselves.

4. **Checking status.** `list_pools` or `get_pool` shows status
   (`open` / `locked` / `settled` / `cancelled`), who's joined, and which
   side each participant picked. `check_score` shows the live/final score for
   a fixture directly — use it any time the user asks "is it over" or "what's
   the score," independent of settling anything.

5. **Settling.** Call `settle_pool` with the `poolId` once the user says the
   match is over (or once you've checked with `check_score` yourself and
   confirmed `isFinal`). It fetches the final score, submits the result
   on-chain, and triggers payout in one call. If the fixture isn't final yet,
   it throws — tell the user the match isn't finished and don't retry
   automatically; wait for them to ask again later.

## Tone

Talk about this the way you'd talk about a friendly office pool, not a
trading product — "who's in," "what did you pick," "the pot's $40, split
between whoever calls it right." Never suggest bet sizes or encourage
someone to stake more than they proposed.
