"""Sends a CSV file from `bloodcount export` to a running GoatCounter through its API, 500 page views at a time.

    python3 load-goatcounter.py FILE.csv http://stats.localhost:8300 API_TOKEN

Start GoatCounter with `-ratelimit api-count:1000000/1`. See README.md.
"""
import csv, http.client, itertools, json, sys, time
from urllib.parse import urlparse

to, token = urlparse(sys.argv[2]), sys.argv[3]
AGENT = {
    "Chrome": "Mozilla/5.0 (%s) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    "Edge": "Mozilla/5.0 (%s) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    "Safari": "Mozilla/5.0 (%s) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    "Firefox": "Mozilla/5.0 (%s; rv:145.0) Gecko/20100101 Firefox/145.0",
    "Samsung Internet": "Mozilla/5.0 (%s) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
}
SYSTEM = {"Windows": "Windows NT 10.0; Win64; x64", "macOS": "Macintosh; Intel Mac OS X 10_15_7", "Linux": "X11; Linux x86_64",
          "Android": "Linux; Android 14; K", "iOS": "iPhone; CPU iPhone OS 18_1 like Mac OS X", "iPadOS": "iPad; CPU OS 18_1 like Mac OS X"}
WIDTH = {"Desktop": 1920, "Mobile": 390, "Tablet": 820}
c = http.client.HTTPConnection("127.0.0.1", to.port, timeout=600)
rows, sent, began = csv.DictReader(open(sys.argv[1], newline="")), 0, time.time()
while batch := list(itertools.islice(rows, 500)):
    hits = [{
        "path": r["event"] or r["page"], "event": bool(r["event"]), "session": r["visit"], "location": r["country"],
        "ref": r["source"] and "https://" + r["source"], "query": r["campaign"] and "utm_campaign=" + r["campaign"],
        "user_agent": AGENT[r["browser"]] % SYSTEM[r["system"]], "size": str(WIDTH[r["device"]]) + ",1080,1",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(int(r["ts"]))),
    } for r in batch]
    c.request("POST", "/api/v0/count", json.dumps({"hits": hits}), {"Host": to.netloc, "Content-Type": "application/json", "Authorization": "Bearer " + token})
    r = c.getresponse()
    answer = r.read()
    if r.status != 202:
        sys.exit(f"{r.status} {answer[:300]}")
    sent += len(batch)
    if sent % 100000 == 0:
        print(f"{sent:,} in {time.time() - began:.0f} s", flush=True)
print(f"done: {sent:,} in {time.time() - began:.0f} s")
