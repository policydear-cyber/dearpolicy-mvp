# Unplanned test-stack spend, 15 to 17 Dec 2026

This is recorded once, here, and kept out of LEDGER.json. It was spent by local test stacks, not by the rag2 live exercise, so it does not count against that exercise's cap.

## What happened
- Local Test-engineer stacks read uploaded documents into the benefit table. They used synthetic households only, on many PR trees.
- A model key was in the stacks' environment, so those readings made real calls to claude-sonnet-5-5.
- Calls: 796, from 2026-12-15T04:18Z to 2026-12-17T09:20Z. Each took 1 to 13 seconds; the stand-in model records 0 to 1 ms.
- Tokens: 3,226,889 input, of which 1,600,282 were cached, and 297,300 output.
- Cost as the app priced it: **US$6.386353**.
  - 15 Dec: US$1.29
  - 16 Dec: US$3.43
  - 17 Dec: US$1.66
- Upper bound with no cache discount, at US$2 / US$10 per million tokens: US$9.43.
- The source is the local disposable database's model_usage rows (role reading, provider anthropic). This is not a provider bill.

## Status
- Stopped since 2026-12-17T09:20Z. The local stack now unsets ANTHROPIC_* and makes no real-model calls.
- Benefit readings and real-model chat are checked on prod through the Live tester.
- The separate 4-call simple-chat run (US$0.183735) is in LEDGER.json as te2-local-simple-chat-1. It is not repeated here.
