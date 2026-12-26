# Bloodcount plan

A web analytics engine in Blood: one program that receives events, stores them and serves the dashboard. It is a proof
of concept, and Umami (JavaScript on Postgres) is the one to beat. It replaces an earlier plan for a SQL engine.

## Decisions

- **Fixed questions, no SQL.** The dashboard's questions are known in advance, so each is a hand-written scan.
- **Facts per visit are stored per visit.** An event is only time, visit, page and event name: 16 bytes.
- **Visits and visitors are numbered from 0.** Counting distinct ones is an array lookup instead of a hash table.
- **Rows are in time order.** A range of time is a range of rows, found by binary search.
- **Log, then pack.** Events go to a log synced every 200 ms. Every 200,000 events are packed into a permanent file.
- **Filters choose visits.** Filtering by a page shows everything about the visits that viewed it.
- **No cookies.** Visitor hashes rotate every 30 days, so longer ranges count returning visitors more than once.

## Carried over from the SQL engine tests

- Column scans in Blood ran within 1% of C on 9 of 12 timings.
- Halving a column's size doubled scan speed, while 10 cores made sums only 1.8 times faster.
- In hot loops, `if` inside a sum blocks SIMD; a mask does not.

## Stages

1. Storage: done, with power-cut tests.
2. Queries: done, checked against a slow recount and, on a million events, against DuckDB.
3. Server and tracking script: done.
4. Dashboard: done.
5. Benchmarks: done; results are in the README, including a side-by-side with Umami.
6. Queries on every core, exact memory on start-up, deleting old events, custom dates, live list: done.
7. Receiving events never waits for queries, saving or deletion: done. Measure it with `tools/pauses.py`.
8. Goals with steps, returning visitors, busiest hours and exit pages: done, checked against slow recounts.
9. Journeys and read-only share links: done. `tools/umami/compare.py` now times Umami's own reports as well.

## Known gaps

- Nothing limits how often someone with a share link can ask for numbers.
- Goals follow a visitor across visits, but not past the change of visitor numbers every 30 days.
- All events are held in memory.
- Queries wait for each other and for the daily deletion of old events, which takes about 1 s with 50 million events.
- A power cut during a long query can lose the events received since it began, not just the last 200 ms.
- After old events are deleted, their memory is reused but not handed back until a restart.
- The web server package doesn't give handlers the visitor's address, so a proxy has to supply it.
