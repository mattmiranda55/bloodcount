"""Times the same dashboard in Bloodcount and Umami, and checks that both count the same.

    python3 tools/umami/compare.py BLOODCOUNT_URL SITE_ID UMAMI_URL SHARE_SLUG [DAYS...]

Both must hold the same events; see README.md in this folder. For Umami it sends the requests its overview page sends,
six at a time like a browser. Bloodcount answers its whole page, including the tabs Umami only loads on a click, with
one request, which also has goals, returning visitors and journeys. In Umami those are separate reports, so each is timed
on its own.

Views and visitors per page must match exactly. Bloodcount counts a visit that sent only custom events, and Umami does
not, so its visitors, visits and bounces are a little lower. PostgreSQL must use UTC, or Umami's days are shifted.
A goal, a funnel and returning visitors are checked as well, using the goals that `bloodcount demo` sets up. Umami only
follows a funnel for a limited time, so it is given longer than the range. It looks at the first events of a visit
for a journey, repeats included, while Bloodcount skips repeats first, so journeys are timed but not compared.
Set COUNTRY=US to see only visits from there, without the reports.
With ClickHouse, Umami estimates most visitor counts, so those can be about 1% off.
The first time a range is asked for is shown, and then the middle of several more runs after two to warm up. Restart Bloodcount
before each run, or its first isn't a first answer. RUNS=3 takes fewer runs, and REPORTS=no leaves out the separate reports.
"""
import http.client, json, os, statistics, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode, urlparse

blood, site, umami, slug = urlparse(sys.argv[1]), sys.argv[2], urlparse(sys.argv[3]), sys.argv[4]
RANGES = [int(d) for d in sys.argv[5:]] or [1, 7, 30, 90]
RUNS = int(os.environ.get("RUNS", 7))
REPORTS = os.environ.get("REPORTS", "yes") == "yes"
COUNTRY = os.environ.get("COUNTRY", "")
local = threading.local()


def ask(url, method, path, body=None, headers={}):
    # Connections are kept open, as a browser would, but Umami closes one that is idle for five seconds.
    if not hasattr(local, "open"):
        local.open = {}
    c, used = local.open.get(url.netloc, (None, 0))
    if c is None or time.monotonic() - used > 3:
        c = http.client.HTTPConnection(url.hostname, url.port, timeout=300)
    c.request(method, path, body and json.dumps(body), {"Content-Type": "application/json", **headers})
    r = c.getresponse()
    data = r.read()
    local.open[url.netloc] = (c, time.monotonic())
    if r.status >= 300:
        sys.exit(f"{method} {url.netloc}{path}: {r.status} {data[:200]}")
    return json.loads(data)


share = ask(umami, "GET", f"/api/share/{slug}")
LOGIN = {"x-umami-share-token": share["token"], "x-umami-share-context": "1"}
pool = ThreadPoolExecutor(6)


def umami_page(start, end):
    base = f"/api/websites/{share['websiteId']}/"
    span = {"startAt": start * 1000, "endAt": end * 1000 - 1, "unit": "day", "timezone": "UTC", **({"country": COUNTRY} if COUNTRY else {})}
    paths = {"stats": "stats", "pageviews": "pageviews", "week": "sessions/weekly"}
    asks = {k: base + p + "?" + urlencode(span) for k, p in paths.items()}
    for kind in ("path", "referrer", "browser", "country"):
        asks[kind] = base + "metrics?" + urlencode({**span, "type": kind, "limit": 10})
    began = time.perf_counter()
    jobs = {k: pool.submit(ask, umami, "GET", path, None, LOGIN) for k, path in asks.items()}
    answers = {k: j.result() for k, j in jobs.items()}
    return (time.perf_counter() - began) * 1000, answers


times_asked = 0


def blood_page(start, end, days):
    # A slightly different comparison each time, or the server would hand out its last answer again.
    global times_asked
    times_asked += 1
    began = time.perf_counter()
    points = [start + i * 86400 for i in range(days)]
    a = ask(blood, "POST", f"/api/stats/{site}", {"points": points, "to": end, "before": start - (end - start) - times_asked * 60, "limit": 50, "journey": 3, "filters": [{"by": "country", "value": COUNTRY}] if COUNTRY else []})
    return (time.perf_counter() - began) * 1000, a


iso = lambda at: time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(at))


def umami_report(kind, start, end, extra):
    span = {"startDate": iso(start) + ".000Z", "endDate": iso(end - 1) + ".999Z"}
    body = {"websiteId": share["websiteId"], "type": kind, "filters": {}, "parameters": {**span, **extra}}
    began = time.perf_counter()
    a = ask(umami, "POST", f"/api/reports/{kind}", body, LOGIN)
    return (time.perf_counter() - began) * 1000, a


def reports(a, start, end, days):
    """Umami's time for each report, and what it counts next to what Bloodcount does."""
    found, pairs = [], []
    for goal, ours in zip(a["goals"], a["insights"]["goals"]):
        steps = [{"type": "path" if s["by"] == "page" else "event", "value": s["value"]} for s in goal["steps"]]
        if len(steps) == 1:
            ms, r = middle(umami_report, "goal", start, end, steps[0], runs=3)
            theirs = [int(r["num"])]
        else:
            ms, r = middle(umami_report, "funnel", start, end, {"window": days * 1440 * 2, "steps": steps}, runs=3)
            theirs = [int(x["visitors"]) for x in r]
        found.append((f"goal: {goal['name']}", ms))
        pairs += [(f"{goal['name']}, step {i + 1}", x, y) for i, (x, y) in enumerate(zip(ours, theirs))]
    ms, r = middle(umami_report, "retention", start, end, {"timezone": "UTC"}, runs=3)
    found.append(("returning visitors", ms))
    theirs = {(x["date"][:10], int(x["day"])): int(x["returnVisitors"]) for x in r}
    # Umami calls everyone new on their first day in the range, so only a range with all events can match.
    if a["insights"]["returning"] and a["events"] and days >= 90:
        for c in a["insights"]["returning"]:
            pairs += [(f"back after {n + 1} days from {iso(c['at'])[:10]}", x, theirs.get((iso(c["at"])[:10], n + 1), 0)) for n, x in enumerate(c["back"])]
    ms, r = middle(umami_report, "journey", start, end, {"steps": 3}, runs=3)
    found.append(("journeys", ms))
    return found, pairs


def middle(page, *args, runs=RUNS):
    for _ in range(2 if runs == RUNS else 1):
        page(*args)
    done = [page(*args) for _ in range(runs)]
    return statistics.median(ms for ms, _ in done), done[-1][1]


# Whole days in UTC, ending last midnight, so both cut the days in the same places.
end = int(time.time()) // 86400 * 86400
for days in RANGES:
    first, _ = blood_page(end - days * 86400, end, days)
    ours, a = middle(blood_page, end - days * 86400, end, days)
    slow, _ = umami_page(end - days * 86400, end)
    theirs, b = middle(umami_page, end - days * 86400, end)
    print(f"{days:>4} days   Bloodcount {first:8.1f} ms at first, then {ours:8.1f} ms   Umami {slow:9.1f} ms at first, then {theirs:9.1f} ms   {slow / first:5.0f} and {theirs / ours:5.0f} times")
    t, u = a["now"]["totals"], b["stats"]
    pairs = [("views", t["views"], int(u["pageviews"]))]
    pairs += [(f"views on day {i + 1}", p["views"], 0) for i, p in enumerate(a["now"]["points"])]
    daily = [int(p["y"]) for p in b["pageviews"]["pageviews"]]
    pairs = pairs[:1] + [(k, x, daily[i] if i < len(daily) else 0) for i, (k, x, _) in enumerate(pairs[1:])]
    top = {r["name"]: r["visitors"] for r in a["now"]["panels"][0]}
    pairs += [(r["x"], top.get(r["x"], 0), int(r["y"])) for r in b["path"][:10]]
    found, more = ([], []) if COUNTRY or not REPORTS else reports(a, end - days * 86400, end, days)
    pairs += more
    if found:
        print("            Umami's reports: " + ", ".join(f"{name} {ms:,.0f} ms" for name, ms in found))
    off = [f"{k}: {x:,} and {y:,}" for k, x, y in pairs if x != y]
    print(f"            {len(pairs) - len(off)} of {len(pairs)} numbers match" + (". Different: " + "; ".join(off[:12]) if off else "") + ". Counted differently: "
        + ", ".join(f"{k} {t[k]:,} and {int(u[k]):,}" for k in ("visitors", "visits", "bounces")))
