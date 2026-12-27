# Comparing with Plausible, Matomo and GoatCounter

Loads the same events into each and times the same dashboard. Umami has its own folder, `tools/umami`.

1. Make the events, and a copy with numbered lines for the two SQL scripts:

   ```sh
   bloodcount demo --events 1000000
   bloodcount export SITE_ID events.csv
   awk 'NR > 1 { print NR "," $0 }' events.csv > numbered.csv
   ```

2. Install a platform as its own instructions say, add a site that uses UTC and starts before the first event, and let anyone
   view it without a login.
3. Load the events, using the command at the top of each file:
   - **Plausible:** `load-plausible.sql`.
   - **Matomo:** `load-matomo.sql`. Then prepare its reports, which it does from a schedule in real use. This takes a while:

     ```sh
     ./console core:invalidate-report-data --dates=FIRST_DAY,LAST_DAY --sites=NUMBER --periods=day,week,month
     ./console core:archive --force-idsites=NUMBER
     ```
   - **GoatCounter:** `load-goatcounter.py`, which uses its API. Wait until it stops using the processor before measuring.
4. Restart Bloodcount and compare. With `COUNTRY=US` in front, both show only visits from there.

   ```sh
   python3 tools/others/compare.py http://localhost:4700 SITE_ID plausible http://localhost:8000 demo.example
   ```

5. Measure receiving events with `intake.lua` and [wrk](https://github.com/wg/wrk), then count what was stored.
6. Put the numbers in `results.json` and draw the charts in `docs/` with `node tools/others/charts.mjs`.

Run one platform at a time, with nothing else busy. Give PostgreSQL its memory back (`tools/umami/tune.sql`) when it is the one
being tested.
