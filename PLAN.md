# Bloodcount plan

A web analytics engine in Blood: one program that receives events, stores them and serves the dashboard. It is a proof
of concept, and Umami (JavaScript on Postgres) is the one to beat. It replaces an earlier plan for a SQL engine.

## Decisions

- **Fixed questions, no SQL.** The dashboard's questions are known in advance, so each is a hand-written scan.
- **Facts per visit are stored per visit.** An event is only time, visit, page and event name: 16 bytes.
- **Visits and visitors are numbered from 0.** Counting distinct ones is an array lookup instead of a hash table.
- **Rows are in time order.** A range of time is a range of rows, found by binary search.
- **Log, then pack.** Events go to a log synced every 200 ms. Every 200,000 events, their rows become permanent.
- **One file per column, only ever added to.** A record with checksums says how much of each file counts, so a crash
  never needs a repair. Queries map the files while they run and let the system decide what stays in memory.
- **Nothing crosses a change of visitor numbers.** Visits and visitors belong to one 30-day period, so only the current
  period's visitors are kept in memory, and long ranges are worked out one period at a time.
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
10. Events on disk instead of in memory: done. Memory with 50 million events went from 2.0 GB to 0.13 GB.
11. Less memory for large queries: done. They work in rounds and the server hands memory back when it is quiet. With 50
    million events, what a 90-day question leaves behind went from about 0.5 GB to 0.23 GB, for about 10% more time.
12. A limit on share links: done. It counts time used, not requests, so it suits small and large sites alike.
13. Saving never waits for queries or deletion: done. They lend out the sites' logs, and a separate thread saves to those
    in the meantime. Killed at random during back-to-back 90-day questions about 10 million events, the server lost at
    most the last 0.2 s, where it used to lose up to 0.6 s, and more with longer questions.
14. Questions run side by side: done. They share stores that can't change while anyone reads them. Changes wait until
    nobody is, and keep new questions out while they wait. Questions join others for at most 2 s before that happens.
15. People who ask the same share an answer: done. Ranges that end "now" count as the same if they end within 10 s of each
    other. An answer can be up to 5 s old, on top of the 2 s in stage 14.
16. Less memory on Linux: done. The C library kept freed memory for each thread, and the program now tells it not to. After
    four 90-day questions at a time about 10 million events, 237 MB once quiet became 36 MB.
17. Deleting old events holds nobody up: done. The rest is copied from the column files, which only ever grow, while
    everything goes on. With 10 million events, the longest wait for a quick question went from 1.5 s to 0.04 s.
18. Faster long ranges: done. Each visitor has one main visit, which is counted for its names straight away, so only visits
    that differ from it need checking for visitors counted twice. Up to four goals share one read of the events, and
    journeys are counted in a simpler table. With 10 million events a 90-day question went from 411 to 298 ms, and one
    with 200 names in each panel from 542 to 352 ms.
19. Keeping what was found about finished periods: done, in `shelf.blood`. A question is answered in pieces that end when
    visitors get new numbers, and what is found in a finished piece is kept in memory. With 10 million events, asking
    again takes 93 instead of 317 ms for 90 days, and 49 instead of 328 ms for a year. The newest piece is always read again,
    and so is the last page of visits that could still go on.
20. CSV download, comparing with a year earlier, and tracking links and downloads: done. They run in the browser, and times for
    7, 30 and 90 days stayed the same.
21. Comparing with Plausible, Matomo, GoatCounter and Umami with Kafka: done, in `tools/others`. Platforms that prepare
    totals beforehand are as fast or faster for a plain overview, and slow or unable to answer anything else.
22. Faster first-time questions: done. Visitors of pages and events that will probably lead are counted in the first pass,
    main visits need no atomic operations, loops don't branch on what can't be foreseen, and the parts of a question run at
    the same time. With 10 million events, 90 days went from 385 to 251 ms, and 30 days from 219 to 101 ms. The
    comparison was measured again after that.

## Known gaps

- Share links have one limit between them, so someone who overuses one slows the shared pages of every site.
- Goals follow a visitor across visits, but not past the change of visitor numbers every 30 days.
- macOS keeps some of the memory a large query freed even after the server hands it back. On Linux nearly
  all of it goes back.
- Every distinct page, source and so on stays in memory for good.
- Data from before events moved to column files can't be read, and is refused.
- Answers are shared only between people in the same time zone, because their days start at the same moment.
- The web server package doesn't give handlers the visitor's address, so a proxy has to supply it.
