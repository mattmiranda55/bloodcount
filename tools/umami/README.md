# Comparing with Umami

Loads the same events into both and times the same dashboard.

1. Install [Umami](https://github.com/umami-software/umami) with PostgreSQL and build it once, which creates its tables.
   Start it with `node server.js` from `.next/standalone`, as its Dockerfile does.
2. Give PostgreSQL more memory than its cautious defaults. `tune.sql` has the settings used for the published numbers.
   Restart PostgreSQL afterwards.
3. Copy the events across. Dropping Umami's indexes first and creating them again afterwards is much faster.

   ```sh
   bloodcount demo --events 1000000
   bloodcount export SITE_ID events.csv
   psql -d umami -v n=1 -f tools/umami/load.sql < events.csv
   psql -d umami -c 'vacuum analyze'
   ```

4. To compare with ClickHouse as well, create Umami's tables in it from `db/clickhouse/schema.sql`, load the events with
   `load-clickhouse.sql`, and start Umami with `CLICKHOUSE_URL` set. It still needs PostgreSQL for the list of websites, so
   do step 3 too.
5. Start both servers and compare. The loader makes a share link called `benchNAME`, so no login is needed.

   ```sh
   python3 tools/umami/compare.py http://localhost:4700 SITE_ID http://localhost:3000 bench1
   ```
6. To receive events through Kafka, create the topic `event`, run `kafka.sql` in ClickHouse, and start Umami with
   `KAFKA_URL=kafka://127.0.0.1:9092` and `KAFKA_BROKER=127.0.0.1:9092`. Measure with `../others/intake.lua`. After a restart
   of Kafka it can take a minute before events arrive in ClickHouse again.
