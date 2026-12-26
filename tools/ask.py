"""Times the dashboard's main question against a running server: ask.py URL [DAYS...]"""
import json, sys, time, urllib.request

url = sys.argv[1].rstrip("/")
site = max(json.load(urllib.request.urlopen(f"{url}/api/sites")), key=lambda s: s["events"])
now = int(time.time())
print(f"{site['events']:,} events in {site['name']}")
for days in [int(d) for d in sys.argv[2:]] or [1, 7, 30, 90]:
    n = 24 if days == 1 else days
    start = now - days * 86400
    ask = {"points": [start + i * (days * 86400 // n) for i in range(n)], "to": now, "before": start - days * 86400, "limit": 50, "journey": 3}
    # Each time asks for a slightly different comparison, or the server would hand out its last answer again.
    req = lambda i: urllib.request.Request(f"{url}/api/stats/{site['id']}", json.dumps({**ask, "before": ask["before"] - i * 60}).encode(), {"Content-Type": "application/json"})
    times = []
    for i in range(9):
        got = json.load(urllib.request.urlopen(req(i)))
        times.append(got["micros"] / 1000)
    times.sort()
    print(f"{days:>4} days  {got['now']['totals']['views']:>12,} views  middle {times[4]:8.2f} ms  best {times[0]:8.2f} ms")
