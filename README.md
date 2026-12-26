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
anything clickable, or call `bloodcount.track("signup")`.

## What it shows

- Visitors, visits, page views, bounce rate and visit length, over any dates and next to the period before.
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

On Linux, start it with `MALLOC_ARENA_MAX=2` set. Otherwise every thread keeps memory it no longer needs. With 10 million
events and four 90-day questions at a time, that took it from 348 to 175 MB while busy and from 237 to 27 MB once quiet,
at the same speed.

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
  in a way that a power cut can't leave half done.
- **Side by side:** up to four questions are answered at once, so a quick look at today doesn't wait for someone's 90
  days. While others are running, an answer can miss the last few seconds of events. Each needs its own memory.
- **Shared answers:** people looking at the same dashboard share one answer, which is used again for ten times as long as
  it took, at most 5 seconds. So small sites are always up to date, and a crowd on a large one costs little more than one
  person. A change to a site's settings shows at once.
- **No waiting:** events are received on their own thread. With 50 million events stored and the dashboard asked for
  over and over, 99% of new events were still accepted within about 7 ms.

## Speed

Measured on an Apple M5 with 10 cores, using made-up traffic. Times are for everything on the dashboard at once,
including three goals, journeys and the comparison with the period before, and are the middle of several runs.

| Events stored | 7 days | 30 days | 90 days | Memory at start | Right after 90-day questions | Once quiet | Start-up | Disk |
|---|---|---|---|---|---|---|---|---|
| 1 million | 5 ms | 15 ms | 19 ms | 4 MB | 50 MB | 29 MB | under 0.1 s | 41 MB |
| 10 million | 16 ms | 36 ms | 98 ms | 23 MB | 151 MB | 94 MB | 0.1 s | 294 MB |
| 50 million | 46 ms | 170 ms | 478 ms | 98 MB | 474 MB | 231 MB | 0.4 s | 1.4 GB |

Most of the memory right after a question is already free, but macOS keeps it with the program for a while. With that
switched off (`MallocLargeCache=0`), 90-day questions about 50 million events peaked at 189 MB, and 101 MB was left
afterwards. That setting made them a little slower.

These are with the files already in the system's cache, which isn't counted as memory here because the system takes it
back when other programs need it. With nothing cached, the first question about 50 million events took 0.1 s for 7 days,
0.4 s for 30 and 1.0 s for 90, and starting took 1.6 s. A site with 200 million events, 5.8 GB on disk, also worked: it
started with 0.4 GB of memory and answered in 0.2, 0.8 and 2.3 s.

Each goal has to read the whole range. With 50 million events that adds about 10 ms for a goal with a few exact pages or
events, and 60 ms for one whose steps match most page views.

It received about 175,000 events a second from 64 connections on the same machine, with none lost; a real network will be
slower. On Linux with 4 cores and 10 million events, 32 connections asking a share link for 90 days over and over left the
owner's own 90-day dashboard at about 0.5 s, and 1 s at worst, close to its usual time. Without the limit it took 14 s.

On the same Linux computer, a question about one day took 17 ms while a 90-day one was always running, and 19 ms with
three of them. When questions waited for each other that was 349 and 691 ms. Three at once used 245 MB instead of 101 MB.

With 50 people on the same 90-day dashboard, each asking every 2 seconds, most answers there took 1 ms and the processor was
8% busy. Before answers were shared they took 12 s, and it was 95% busy.

On a real Vue site the script made no measurable difference to page load, even when the analytics server took
400 ms to answer.

### Next to Umami

The same made-up events in Bloodcount and in [Umami](https://github.com/umami-software/umami) 3.5.1 with PostgreSQL 18,
on the same Mac. Page views, views per day, visitors per page, goals and funnels matched exactly, and so did returning
visitors where both follow the same people.

| | Bloodcount | Umami | |
|---|---|---|---|
| 30-day dashboard, 1 million events | 14 ms | 755 ms | 54 times |
| 7-day dashboard, 10 million events | 21 ms | 1,642 ms | 80 times |
| 30-day dashboard, 10 million events | 38 ms | 7,517 ms | 196 times |
| Events received a second, 64 connections | 184,000 | 2,500 | 75 times |
| Disk for 10 million events | 0.28 GB | about 8.8 GB | 32 times |

Bloodcount's times are for its whole page. Umami's are for its overview page, which doesn't have goals, returning
visitors or journeys. Those are separate reports, with these times for 30 days of 10 million events:

| Umami report | Time |
|---|---|
| Goal with one step | 283 ms |
| Funnel with two exact steps | 154 ms |
| Funnel with three steps, two of them broad | 1,638 ms |
| Returning visitors | 5,893 ms |
| Journeys with three steps | 5,076 ms |

What to keep in mind:

- These were timed when Bloodcount still held every event in memory. Reading them from disk made little difference to
  its times or intake.
- Umami does more: revenue, session replay, heatmaps, teams and so on. It also stores more about each event, and its
  indexes, most of its disk use, serve those features too.
- Memory isn't in the table because PostgreSQL uses what it is given. Here that was between 2.5 and 6.2 GB while busy,
  against 0.15 GB for Bloodcount after a 90-day question.
- PostgreSQL was given 4 GB of cache and more parallel workers than usual. Umami ran as one process, and can run as several.
- Umami can use ClickHouse for large sites, which should be much faster than PostgreSQL. That wasn't tested.
- Umami saves each event before it replies. Bloodcount replies first and saves about 0.2 seconds later.

`tools/umami` has everything needed to repeat this.

## Work on it

```sh
blood test
python3 tools/embed.py    # after changing anything in web/
```
