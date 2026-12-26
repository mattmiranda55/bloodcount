"""Measures how long incoming events wait while the server is busy.

    python3 tools/pauses.py URL SITE_ID [--keep DAYS]

Sends events one after another, first with the server otherwise idle, then while the 90-day dashboard is asked for
over and over. With --keep it also deletes events older than DAYS, for good, and measures during that.
"""
import http.client, json, sys, threading, time
from urllib.parse import urlparse

url, site = urlparse(sys.argv[1]), sys.argv[2]
keep = int(sys.argv[sys.argv.index("--keep") + 1]) if "--keep" in sys.argv else None
AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"
sent = 0


def connect():
    return http.client.HTTPConnection(url.hostname, url.port, timeout=60)


def ask(c, method, path, body=None):
    began = time.perf_counter()
    c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json", "User-Agent": AGENT})
    r = c.getresponse()
    data = r.read()
    return r.status, data, (time.perf_counter() - began) * 1000


def send_for(seconds):
    global sent
    c, times, end = connect(), [], time.time() + seconds
    while time.time() < end:
        status, _, ms = ask(c, "POST", "/api/send", {"site": site, "url": f"https://demo.example/pause/{sent % 50}"})
        assert status == 202, status
        sent += 1
        times.append(ms)
        time.sleep(0.001)
    return sorted(times)


def show(what, times, extra=""):
    print(f"{what:<28}{len(times):>7,} events   middle {times[len(times) // 2]:7.2f} ms   99% {times[len(times) * 99 // 100]:7.2f} ms   worst {times[-1]:7.1f} ms   {extra}")


def busy(stop, times):
    c, now = connect(), int(time.time())
    points = [now - 86400 * (90 - i) for i in range(90)]
    while not stop.is_set():
        status, _, ms = ask(c, "POST", f"/api/stats/{site}", {"points": points, "to": now + 60, "before": now - 86400 * 180 - len(times) * 60})
        assert status == 200, status
        times.append(ms)


def stored():
    return next(s for s in json.loads(ask(connect(), "GET", "/api/sites")[1]) if s["id"] == site)["events"]


before = stored()
show("idle", send_for(3))
stop, queries = threading.Event(), []
asker = threading.Thread(target=busy, args=(stop, queries))
asker.start()
times = send_for(8)
stop.set()
asker.join()
queries.sort()
show("during 90-day queries", times, f"({len(queries)} queries, middle {queries[len(queries) // 2]:.0f} ms)")
time.sleep(0.5)
print("events stored:", "all" if stored() - before == sent else f"{stored() - before} of {sent}")
if keep is not None:
    assert ask(connect(), "PATCH", f"/api/sites/{site}", {"keep_days": keep})[0] == 204
    show(f"while deleting old events", send_for(5))
    print("events left:", f"{stored():,}")
