"""Times the same dashboard in Bloodcount and Umami, and checks that both count the same.

    python3 tools/umami/compare.py BLOODCOUNT_URL SITE_ID UMAMI_URL SHARE_SLUG [DAYS...]

Both must hold the same events; see README.md in this folder. For Umami it sends the requests its overview page sends,
six at a time like a browser. Bloodcount answers its whole page, including the tabs Umami only loads on a click, with
one request.

Views and visitors per page must match exactly. Bloodcount counts a visit that sent only custom events, and Umami does
not, so its visitors, visits and bounces are a little lower. PostgreSQL must use UTC, or Umami's days are shifted.
Each time is the middle of several runs after two warm-up runs.
"""
import http.client, json, statistics, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode, urlparse

blood, site, umami, slug = urlparse(sys.argv[1]), sys.argv[2], urlparse(sys.argv[3]), sys.argv[4]
RANGES = [int(d) for d in sys.argv[5:]] or [1, 7, 30, 90]
RUNS = 7
local = threading.local()


def ask(url, method, path, body=None, headers={}):
    # Connections are kept open, as a browser would.
    name = url.netloc
    if not hasattr(local, "open"):
        local.open = {}
    c = local.open.setdefault(name, http.client.HTTPConnection(url.hostname, url.port, timeout=300))
    c.request(method, path, body and json.dumps(body), {"Content-Type": "application/json", **headers})
    r = c.getresponse()
    data = r.read()
    if r.status >= 300:
        sys.exit(f"{method} {url.netloc}{path}: {r.status} {data[:200]}")
    return json.loads(data)


share = ask(umami, "GET", f"/api/share/{slug}")
LOGIN = {"x-umami-share-token": share["token"], "x-umami-share-context": "1"}
pool = ThreadPoolExecutor(6)


def umami_page(start, end):
    base = f"/api/websites/{share['websiteId']}/"
    span = {"startAt": start * 1000, "endAt": end * 1000 - 1, "unit": "day", "timezone": "UTC"}
    paths = {"stats": "stats", "pageviews": "pageviews", "week": "sessions/weekly"}
    asks = {k: base + p + "?" + urlencode(span) for k, p in paths.items()}
    for kind in ("path", "referrer", "browser", "country"):
        asks[kind] = base + "metrics?" + urlencode({**span, "type": kind, "limit": 10})
    began = time.perf_counter()
    jobs = {k: pool.submit(ask, umami, "GET", path, None, LOGIN) for k, path in asks.items()}
    answers = {k: j.result() for k, j in jobs.items()}
    return (time.perf_counter() - began) * 1000, answers


def blood_page(start, end, days):
    began = time.perf_counter()
    points = [start + i * 86400 for i in range(days)]
    a = ask(blood, "POST", f"/api/stats/{site}", {"points": points, "to": end, "before": start - (end - start), "limit": 10})
    return (time.perf_counter() - began) * 1000, a


def middle(page, *args):
    for _ in range(2):
        page(*args)
    runs = [page(*args) for _ in range(RUNS)]
    return statistics.median(ms for ms, _ in runs), runs[-1][1]


# Whole days in UTC, ending last midnight, so both cut the days in the same places.
end = int(time.time()) // 86400 * 86400
for days in RANGES:
    ours, a = middle(blood_page, end - days * 86400, end, days)
    theirs, b = middle(umami_page, end - days * 86400, end)
    print(f"{days:>4} days   Bloodcount {ours:8.1f} ms   Umami {theirs:9.1f} ms   {theirs / ours:5.0f} times")
    t, u = a["now"]["totals"], b["stats"]
    pairs = [("views", t["views"], int(u["pageviews"]))]
    pairs += [(f"views on day {i + 1}", p["views"], 0) for i, p in enumerate(a["now"]["points"])]
    daily = [int(p["y"]) for p in b["pageviews"]["pageviews"]]
    pairs = pairs[:1] + [(k, x, daily[i] if i < len(daily) else 0) for i, (k, x, _) in enumerate(pairs[1:])]
    top = {r["name"]: r["visitors"] for r in a["now"]["panels"][0]}
    pairs += [(r["x"], top.get(r["x"], 0), int(r["y"])) for r in b["path"][:10]]
    off = [f"{k}: {x:,} and {y:,}" for k, x, y in pairs if x != y]
    print(f"            {len(pairs) - len(off)} of {len(pairs)} numbers match" + (". Different: " + "; ".join(off) if off else "") + ". Counted differently: "
        + ", ".join(f"{k} {t[k]:,} and {int(u[k]):,}" for k in ("visitors", "visits", "bounces")))
