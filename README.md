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

## On a server

Set `BLOODCOUNT_PASSWORD`, run `./bloodcount serve --public`, and put Caddy or Cloudflare in front of it for HTTPS. The
proxy also has to pass on each visitor's address, in `X-Forwarded-For` or `CF-Connecting-IP`; without one, visitors who
use the same browser are counted as one person.

## How it works

- **Privacy:** no cookies. A visitor is a keyed hash of address and browser that changes every 30 days. The address
  itself is never stored.
- **Storage:** each fact is its own column. Facts that stay the same for a whole visit, such as country and browser, are
  stored once per visit, so an event takes 16 bytes.
- **Safety:** new events are written to a checksummed log and synced about five times a second, then packed into
  permanent column files. The tests cut the power before and after every disk write and check that no saved event is
  lost or counted twice.
- **Old events:** each site can keep everything or only the last 30 days to 2 years. Deleting old events also happens
  in a way that a power cut can't leave half done.
- **No waiting:** events are received on their own thread. With 50 million events stored and the dashboard asked for
  over and over, 99% of new events were still accepted within 9 ms.
- **Limits:** all events are held in memory, about 40 bytes each.

## Speed

Measured on an Apple M5 with 10 cores, using made-up traffic. Times are for everything on the dashboard at once,
including the comparison with the period before, and are the middle of several runs.

| Events stored | 7 days | 30 days | 90 days | Memory | Start-up |
|---|---|---|---|---|---|
| 1 million | 3 ms | 10 ms | 11 ms | 0.1 GB | under 0.1 s |
| 10 million | 12 ms | 24 ms | 49 ms | 0.5 GB | 0.2 s |
| 50 million | 34 ms | 104 ms | 234 ms | 2.0 GB | 1.2 s |

It received 185,000 events a second from 64 connections on the same machine, with none lost; a real network will be
slower. On a real Vue site the script made no measurable difference to page load, even when the analytics server took
400 ms to answer.

### Next to Umami

The same made-up events in Bloodcount and in [Umami](https://github.com/umami-software/umami) 3.5.1 with PostgreSQL 18,
on the same Mac. Page views, views per day and visitors per page matched exactly.

| | Bloodcount | Umami | |
|---|---|---|---|
| 30-day dashboard, 1 million events | 10 ms | 803 ms | 78 times |
| 7-day dashboard, 10 million events | 11 ms | 1,364 ms | 129 times |
| 30-day dashboard, 10 million events | 22 ms | 6,563 ms | 295 times |
| Events received a second, 64 connections | 184,000 | 2,400 | 76 times |
| Disk for 10 million events | 0.28 GB | about 8.8 GB | 32 times |
| Memory with 10 million events | 0.6 GB | 2.7 GB | 5 times |

What to keep in mind:

- Umami does far more: funnels, journeys, retention, revenue, session replay, teams and so on. It also stores more about
  each event, and its indexes, most of its disk use, serve those features too.
- PostgreSQL was given 4 GB of cache and more parallel workers than usual, which also raises its memory use. Umami ran as
  one process, and can run as several.
- Umami can use ClickHouse for large sites, which should be much faster than PostgreSQL. That wasn't tested.
- Umami saves each event before it replies. Bloodcount replies first and saves about 0.2 seconds later.

`tools/umami` has everything needed to repeat this.

## Work on it

```sh
blood test
python3 tools/embed.py    # after changing anything in web/
```
