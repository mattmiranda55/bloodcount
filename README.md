# Bloodcount

Web analytics in one small program, written in [Blood](https://github.com/anomalyco/blood). It receives page views,
stores them and serves the dashboard, with no separate database to run.

> **Proof of concept.** Blood is pre-alpha, so don't rely on this for numbers you can't afford to lose.

## Run it

Needs Blood 0.0.24 and Clang 16 or newer.

```sh
blood build -o bloodcount
./bloodcount demo     # optional: adds a site full of made-up traffic
./bloodcount serve    # then open http://localhost:4700
```

Add a site in the dashboard, then put its script on your pages:

```html
<script async src="https://your-server/script.js" data-site="SITE_ID"></script>
```

Page changes in single-page apps are picked up automatically. To record a custom event, add `data-track="signup"` to
anything clickable, or call `bloodcount.track("signup")`. Add `data-links` to the script tag to also record links to other
sites and file downloads, as events like `Link: github.com` and `File: report.pdf`.

## What it shows

- Visitors, visits, page views, bounce rate and visit length, over any dates, next to the period before or a year earlier.
- Everything on the page as a **CSV file**, with one click.
- Pages, entry and exit pages, sources, campaigns, countries, browsers, systems, devices and custom events. Click any of
  them to see only the visits that match.
- **Goals:** pick a page or event and see how many visitors get there. Add up to 8 steps to see where they drop off. End
  a step with `*` to match everything that starts the same, like `/blog/*`.
- **Journeys:** the most common ways to start a visit, as paths of 2 to 5 pages and events.
- **Returning visitors:** of the people first seen on a day, how many came back 1 to 28 days later.
- **Busiest hours** of the week, in your own time zone, and who is on the site right now.

## On a server

Set `BLOODCOUNT_PASSWORD`, run `./bloodcount serve --public`, and put Caddy or Cloudflare in front of it for HTTPS. The
proxy also has to pass on each visitor's address, in `X-Forwarded-For` or `CF-Connecting-IP`; without one, visitors who
use the same browser are counted as one person.

**Share links:** under Set up, a site can get a link that shows its numbers without the password. People with the link
can't change anything or see other sites, and turning it off stops it at once. All share links together get at most a
quarter of the server's time, after a burst of 3 seconds, so nobody with a link can keep you from your own dashboard. If
one is used that hard, everyone looking at a shared page has to wait for their next update.

## How it works

- **Privacy:** no cookies. A visitor is a keyed hash of address and browser that changes every 30 days. The address
  itself is never stored.
- **Storage:** each fact is its own column. Facts that stay the same for a whole visit, such as country and browser, are
  stored once per visit, so an event takes 16 bytes.
- **Memory:** events stay on disk, and queries read just the columns and dates they need. What stays in memory is every
  distinct page, source and so on, and the visitors since hashes last changed, at most 30 days ago. Large queries work in
  small rounds, and most of the memory they used goes back to the system after about five quiet seconds.
- **Safety:** new events are written to a checksummed log and synced about five times a second, even while a long query
  or the deletion of old events is running, then packed into permanent column files. The tests cut the power before and
  after every disk write and check that no saved event is lost or counted twice.
- **Old events:** each site can keep everything or only the last 30 days to 2 years. Deleting old events also happens
  in a way that a power cut can't leave half done, and while the dashboard keeps working. With 10 million events, a
  quick question took at most 44 ms during it.
- **Side by side:** up to four questions are answered at once, so a quick look at today doesn't wait for someone's 90
  days. While others are running, an answer can miss the last few seconds of events. Each needs its own memory.
- **Shared answers:** people looking at the same dashboard share one answer, which is used again for ten times as long as
  it took, at most 5 seconds. So small sites are always up to date, and a crowd on a large one costs little more than one
  person. A change to a site's settings shows at once.
- **No waiting:** events are received on their own thread. With 50 million events stored and the dashboard asked for
  over and over, 99% of new events were still accepted within about 7 ms.

## Speed

Measured on an Apple M5 with 10 cores, using made-up traffic. Times are for everything on the dashboard at once,
including three goals, journeys and the comparison with the period before, and are the middle of several runs. They predate
changes that made questions about half as long on the Linux computer below, but take more memory while they run.

| Events stored | 7 days | 30 days | 90 days | Memory at start | Right after 90-day questions | Once quiet | Start-up | Disk |
|---|---|---|---|---|---|---|---|---|
| 1 million | 5 ms | 15 ms | 19 ms | 4 MB | 50 MB | 29 MB | under 0.1 s | 41 MB |
| 10 million | 16 ms | 36 ms | 98 ms | 23 MB | 151 MB | 94 MB | 0.1 s | 294 MB |
| 50 million | 46 ms | 170 ms | 478 ms | 98 MB | 474 MB | 231 MB | 0.4 s | 1.4 GB |

Those are the times for a range nobody has asked about yet. What is found out about months that have ended is kept, so
asking again, also hours later with new events, only reads the newest part. On a Linux computer with 4 cores at 2.1 GHz:

| Range | First time | After that |
|---|---|---|
| 90 days, 1 million events | 41 ms | 8 ms |
| 7 days, 10 million events in 90 days | 32 ms | 28 ms |
| 30 days, 10 million events in 90 days | 101 ms | 62 ms |
| 90 days, 10 million events in 90 days | 251 ms | 65 ms |
| A year, 10 million events in a year | 324 ms | 23 ms |

In the same runs, the version before took 64, 60, 219, 385 and 537 ms the first time. This one uses more memory while it
works: 139 instead of 80 MB for 90 days of 10 million events.

This takes at most 64 MB, for all sites together, and is dropped after ten minutes without use or when the program stops.
Other filters, goals or time zones count as a new question. Up to 30 days are read again, because months end when visitors
get new numbers.

Most of the memory right after a question is already free, but macOS keeps it with the program for a while. With that
switched off (`MallocLargeCache=0`), 90-day questions about 50 million events peaked at 189 MB, and 101 MB was left
afterwards. That setting made them a little slower.

These are with the files already in the system's cache, which isn't counted as memory here because the system takes it
back when other programs need it. With nothing cached, the first question about 50 million events took 0.1 s for 7 days,
0.4 s for 30 and 1.0 s for 90, and starting took 1.6 s. A site with 200 million events, 5.8 GB on disk, also worked: it
started with 0.4 GB of memory and answered in 0.2, 0.8 and 2.3 s.

Each goal had to read the whole range when this was measured; now up to four share one read. With 50 million events that
added about 10 ms for a goal with a few exact pages or events, and 60 ms for one whose steps match most page views.

It received about 175,000 events a second from 64 connections on the same machine, with none lost; a real network will be
slower. On Linux with 4 cores and 10 million events, 32 connections asking a share link for 90 days over and over left the
owner's own 90-day dashboard at about 0.5 s, and 1 s at worst, close to its usual time. Without the limit it took 14 s.

On the same Linux computer, a question about one day took 17 ms while a 90-day one was always running, and 19 ms with
three of them. When questions waited for each other that was 349 and 691 ms. Since questions became faster, by keeping the
cores busier, it is about 22 ms with one instead of 13 ms in the same test before. Three at once used 245 MB instead of 101 MB.

With 50 people on the same 90-day dashboard, each asking every 2 seconds, most answers there took 1 ms and the processor was
8% busy. Before answers were shared they took 12 s, and it was 95% busy.

On a real Vue site the script made no measurable difference to page load, even when the analytics server took
400 ms to answer.

### Next to other platforms

The same made-up events in Bloodcount, [Umami](https://github.com/umami-software/umami) 3.5.1,
[Plausible](https://github.com/plausible/analytics) CE 3.2.2, [Matomo](https://github.com/matomo-org/matomo) 6.0.1 and
[GoatCounter](https://github.com/arp242/goatcounter) 2.7.0, on the same Linux cloud computer with 4 cores at 2.1 GHz and
16 GB.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dashboard-dark.svg">
  <img src="docs/dashboard-light.svg" alt="Time to open a 90-day dashboard with 10 million events, for five platforms">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/filter-dark.svg">
  <img src="docs/filter-light.svg" alt="Time to show 30 days for visitors from one country, for five setups">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/intake-dark.svg">
  <img src="docs/intake-light.svg" alt="Page views received per second, for eight setups">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/disk-dark.svg">
  <img src="docs/disk-light.svg" alt="Disk space for 10 million events, for six setups">
</picture>

| 10 million events | Bloodcount | Plausible | Matomo | GoatCounter |
|---|---|---|---|---|
| 7 days, first time | 36 ms | 203 ms | 76 ms | 18 ms |
| 30 days, first time | 112 ms | 590 ms | 78 ms | 53 ms |
| 90 days, first time | 279 ms | 1,335 ms | 136 ms | 98 ms |
| 7 days, after that | 30 ms | 188 ms | 65 ms | 29 ms |
| 30 days, after that | 69 ms | 590 ms | 81 ms | 100 ms |
| 90 days, after that | 72 ms | 1,394 ms | 130 ms | 190 ms |

- **The first time, GoatCounter opens a plain overview faster, and so does Matomo from 30 days on,** because they read totals
  that were prepared before. After that Bloodcount is as fast or faster. Prepared totals have a price. Matomo spent 236 s on
  90 days of reports, which are only as new as their last run, and 20 s when asked for one country. One of its first answers
  took 45 s, because the reports for those days had to be made again. GoatCounter keeps no separate page views at all, so
  it can't filter by country, count a site's visitors, or show goals or journeys.
- Matomo's page views and visits matched exactly. It doesn't count visitors for a range unless told to. Plausible estimates
  visitors and visits, so those are up to about 1% off. GoatCounter's total matched what these events should add up to.
- Bloodcount's times are for its whole page, the others' for the requests their overview sends. Each platform was measured
  in three rounds with a freshly started Bloodcount next to it, and the middle is shown. For Bloodcount that is the middle of
  all 13 rounds, in which its first 90 days took 185 to 372 ms, because this cloud computer isn't equally fast all the time.
- Receiving events and disk use were measured earlier. Nothing about them has changed in Bloodcount since.
- Plausible stored its events in ClickHouse 25.8, Matomo in MariaDB 10.11 with a 4 GB cache, and GoatCounter in PostgreSQL
  18, where it was much faster than with its usual SQLite.
- Every received event was found in the database afterwards, for all but GoatCounter, whose totals don't allow an exact check.
- Bloodcount, Plausible and GoatCounter reply before an event is saved for good. Umami and Matomo save it first.

`tools/others` has everything needed to repeat this.

### Umami in detail

Umami 3.5.1 with PostgreSQL 18, on that same Linux computer. It is much slower than the Mac above, so don't compare
these times with those. Page views, views per day, visitors per page, goals and funnels matched exactly, and so did
returning visitors where both follow the same people.

| | Bloodcount, first time | After that | Umami, first time | After that | |
|---|---|---|---|---|---|
| 7-day dashboard, 1 million events | 11 ms | 5 ms | 427 ms | 423 ms | 40 and 80 times |
| 30-day dashboard, 1 million events | 26 ms | 15 ms | 1,476 ms | 1,433 ms | 58 and 96 times |
| 90-day dashboard, 1 million events | 48 ms | 10 ms | 4,172 ms | 4,088 ms | 88 and 393 times |
| 7-day dashboard, 10 million events | 36 ms | 30 ms | 2,436 ms | 2,385 ms | 67 and 78 times |
| 30-day dashboard, 10 million events | 112 ms | 69 ms | 11,513 ms | 10,590 ms | 103 and 153 times |
| 90-day dashboard, 10 million events | 279 ms | 72 ms | 31,574 ms | 31,172 ms | 113 and 434 times |
| Events received a second, 64 connections | about 128,000 | | about 340 | | 370 times |
| Disk for 10 million events | 0.29 GB | | 9.1 GB | | 31 times |

Bloodcount's times are for its whole page. Umami's are for its overview page, which doesn't have goals, returning
visitors or journeys. Those are separate reports, with these times for 30 days of 10 million events, measured earlier:

| Umami report | Time |
|---|---|
| Goal with one step | 601 ms |
| Funnel with two exact steps | 425 ms |
| Funnel with three steps, two of them broad | 3,523 ms |
| Returning visitors | 10,626 ms |
| Journeys with three steps | 8,041 ms |

Umami can also keep its events in ClickHouse, a database made for this kind of question. With version 25.8, the one Umami
is tested with, on the same computer:

| | Bloodcount, first time | After that | With ClickHouse, first time | After that | |
|---|---|---|---|---|---|
| 7-day dashboard, 1 million events | 11 ms | 5 ms | 148 ms | 147 ms | 14 and 28 times |
| 30-day dashboard, 1 million events | 26 ms | 15 ms | 262 ms | 266 ms | 10 and 18 times |
| 90-day dashboard, 1 million events | 48 ms | 10 ms | 391 ms | 386 ms | 8 and 37 times |
| 7-day dashboard, 10 million events | 36 ms | 30 ms | 322 ms | 296 ms | 9 and 10 times |
| 30-day dashboard, 10 million events | 112 ms | 69 ms | 893 ms | 808 ms | 8 and 12 times |
| 90-day dashboard, 10 million events | 279 ms | 72 ms | 1,640 ms | 1,691 ms | 6 and 24 times |
| Disk for 10 million events | 0.29 GB | | 1.6 GB | | 5 times |

Its separate reports took 0.1 to 2.5 s for 30 days of 10 million events. Umami estimates most visitor counts there, so
they are up to about 1% off. Counted exactly, ClickHouse gives the same numbers as Bloodcount. It received about 130 events a
second, because Umami then writes each on its own.

For busy sites Umami can put Kafka in between. With Kafka 4.0 on the same computer it received about 480 a second as one
process and 1,100 as four, and all of them reached ClickHouse. Umami's own work on each event is then what holds it back.
Umami took the tables for this out of its schema in 2023, so `tools/umami/kafka.sql` has them.

What to keep in mind:

- "First time" is right after Bloodcount started. "After that" is the same range asked again, which only reads the newest
  part; see Speed. Asked the same again within a few seconds, it takes about 1 ms, which isn't in the table.
- Umami's later times are the middle of seven runs after two to warm up, in three rounds. With PostgreSQL and 10 million
  events it was one round and three runs, because they take so long. Its servers had been in use before the first time.
- Umami does more: revenue, session replay, heatmaps, teams and so on. It also stores more about each event, and its
  indexes, most of its disk use, serve those features too.
- Memory isn't in the table because PostgreSQL uses what it is given, here 4 GB of cache, and Umami itself took about
  0.5 GB. Bloodcount used up to 139 MB for 90-day questions about 10 million events.
- PostgreSQL had the settings in `tools/umami/tune.sql`. Fewer parallel workers, to suit 4 cores, made about 4% difference.
- Umami ran as one process, which uses one core to receive events. Four at once with PostgreSQL received about 840 a
  second in an earlier test. Its events carried the token its own script sends, which saves it some work.
- Umami saves each event before it replies. Bloodcount replies first and saves about 0.2 seconds later.

`tools/umami` has everything needed to repeat this.

## Work on it

```sh
blood test
python3 tools/embed.py    # after changing anything in web/
```

## License

[MIT](LICENSE)
