"""Times the same dashboard in Bloodcount and another web analytics platform, and checks that both count the same.

    python3 compare.py BLOODCOUNT_URL SITE_ID plausible URL DOMAIN [DAYS...]
    python3 compare.py BLOODCOUNT_URL SITE_ID matomo URL SITE_NUMBER [DAYS...]
    python3 compare.py BLOODCOUNT_URL SITE_ID goatcounter URL HOST [DAYS...]

Both must hold the same events; see README.md in this folder. Umami has its own script in tools/umami.

Bloodcount answers its whole page with one request. The others get the requests that their own overview pages send, for the
headline numbers, chart, pages, sources, countries and browsers, six at a time like a browser. GoatCounter sends its overview
as one page. Set COUNTRY=US to see only visits from there, which GoatCounter can't do. "At first" is the first time a range is asked for after a start, and "then" the middle of seven more.
"""
import http.client, json, os, re, statistics, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote, urlencode, urlparse

blood, site, kind, other, name = urlparse(sys.argv[1]), sys.argv[2], sys.argv[3], urlparse(sys.argv[4]), sys.argv[5]
RANGES = [int(d) for d in sys.argv[6:]] or [7, 30, 90]
RUNS = 7
COUNTRY = os.environ.get("COUNTRY", "")
local = threading.local()
pool = ThreadPoolExecutor(6)


def ask(url, method, path, body=None, headers={}):
    if not hasattr(local, "open"):
        local.open = {}
    c, used = local.open.get(url.netloc, (None, 0))
    if c is None or time.monotonic() - used > 3:
        c = http.client.HTTPConnection(url.hostname, url.port, timeout=1800)
    c.request(method, path, body and json.dumps(body), {"Content-Type": "application/json", "Accept": "application/json", **headers})
    r = c.getresponse()
    data = r.read()
    local.open[url.netloc] = (c, time.monotonic())
    if r.status >= 300:
        sys.exit(f"{method} {url.netloc}{path}: {r.status} {data[:300]}")
    return data


def together(paths):
    began = time.perf_counter()
    jobs = {k: pool.submit(ask, other, "GET", path) for k, path in paths.items()}
    answers = {k: json.loads(j.result()) for k, j in jobs.items()}
    return (time.perf_counter() - began) * 1000, answers


day = lambda at: time.strftime("%Y-%m-%d", time.gmtime(at))
times_asked = 0


def blood_page(start, end):
    # A slightly different comparison each time, or the server would hand out its last answer again.
    global times_asked
    times_asked += 1
    points = list(range(start, end, 86400))
    began = time.perf_counter()
    a = ask(blood, "POST", f"/api/stats/{site}", {"points": points, "to": end, "before": start - (end - start) - times_asked * 60, "limit": 50, "journey": 3, "filters": [{"by": "country", "value": COUNTRY}] if COUNTRY else []})
    return (time.perf_counter() - began) * 1000, json.loads(a)


def plausible(start, end):
    span = {"period": "custom", "from": day(start), "to": day(end - 1), "with_imported": "true", **({"filters": json.dumps([["is", "visit:country", [COUNTRY]]])} if COUNTRY else {})}
    path = lambda what, **more: f"/api/stats/{quote(name)}/{what}?" + urlencode({**span, **more})
    ms, a = together({
        "live": path("current-visitors"), "top": path("top-stats"), "graph": path("main-graph", metric="visitors", interval="day"),
        "sources": path("sources", limit=9), "pages": path("pages", limit=9), "countries": path("countries"), "browsers": path("browsers"),
    })
    top = {x["name"]: x["value"] for x in a["top"]["top_stats"]}
    return ms, {"views": top["Total pageviews"], "visitors": top["Unique visitors"], "visits": top["Total visits"], "pages": {r["name"]: r["visitors"] for r in a["pages"]["results"]}}


def matomo(start, end):
    span = f"{day(start)},{day(end - 1)}"
    earlier = f"{day(2 * start - end)},{day(start - 1)}"
    path = lambda method, **more: "/index.php?" + urlencode({"module": "API", "format": "JSON", "idSite": name, "period": "range", "date": span, "method": method, **({"segment": f"countryCode=={COUNTRY.lower()}"} if COUNTRY else {}), **more})
    ms, a = together({
        "live": path("Live.getCounters", lastMinutes=5), "top": path("VisitsSummary.get"), "before": path("VisitsSummary.get", date=earlier),
        "graph": path("VisitsSummary.get", period="day"), "views": path("Actions.get"), "sources": path("Referrers.getAll", filter_limit=10),
        "pages": path("Actions.getPageUrls", flat=1, filter_limit=10), "countries": path("UserCountry.getCountry", filter_limit=10), "browsers": path("DevicesDetection.getBrowsers", filter_limit=10),
    })
    for k, x in a.items():
        if isinstance(x, dict) and x.get("result") == "error":
            sys.exit(f"{k}: {x['message'][:300]}")
    return ms, {"views": a["views"]["nb_pageviews"], "visits": a["top"]["nb_visits"], "pages": {}, "page views": {r["label"]: r["nb_hits"] for r in a["pages"]}}


def goatcounter(start, end):
    began = time.perf_counter()
    text = ask(other, "GET", "/?" + urlencode({"period-start": day(start), "period-end": day(end - 1)}), None, {"Host": name, "Accept": "text/html"}).decode()
    ms = (time.perf_counter() - began) * 1000
    total = re.search(r'class="total">([^<]+)<', text)
    return ms, {"pages": {}, "visits per page, added up": total and int(re.sub(r"\D", "", total[1]))}


def runs(page, *args):
    first = page(*args)
    done = [page(*args) for _ in range(RUNS)]
    return first[0], statistics.median(ms for ms, _ in done), done[-1][1]


# Whole days in UTC, ending last midnight, so both cut the days in the same places.
end = int(time.time()) // 86400 * 86400
for days in RANGES:
    first, then, a = runs(blood_page, end - days * 86400, end)
    slow, later, b = runs({"plausible": plausible, "matomo": matomo, "goatcounter": goatcounter}[kind], end - days * 86400, end)
    print(json.dumps({"platform": kind, "events": a["events"], "days": days, "bloodcount": [round(first, 1), round(then, 1)], "theirs": [round(slow, 1), round(later, 1)]}))
    t, top = a["now"]["totals"], {r["name"]: r for r in a["now"]["panels"][0]}
    pairs = [(k, t[k], b[k]) for k in ("views", "visits", "visitors") if k in b]
    pairs += [(p, top[p]["visitors"], n) for p, n in b["pages"].items() if p in top]
    pairs += [(p, top[p]["count"], n) for p, n in b.get("page views", {}).items() if p in top]
    off = [f"{k}: {x:,} and {y:,}" for k, x, y in pairs if x != y]
    print(f"    {len(pairs) - len(off)} of {len(pairs)} numbers match" + (". Different: " + "; ".join(off[:8]) if off else ""), {k: v for k, v in b.items() if "added" in k} or "")
