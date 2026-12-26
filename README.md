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

It has not been compared side by side with Umami or other analytics tools.

## Work on it

```sh
blood test
python3 tools/embed.py    # after changing anything in web/
```
