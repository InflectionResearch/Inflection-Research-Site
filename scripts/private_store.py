#!/usr/bin/env python3
"""Moves the sync's private files between Supabase and the GitHub Actions runner.

  private_store.py pull <folder>   previous portfolio, ticker lookups, overrides and trade notes
  private_store.py push <folder>   the new portfolio and lookups

GitHub gives the workflow a short-lived identity token, so no key is stored anywhere.
Nothing about the portfolio is printed: the log is public.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

URL = "https://zudjyrrlapsttirjmadr.supabase.co/functions/v1/portfolio-sync"
AUDIENCE = "inflection-research-sync"
STATE = {"info": "security-info.json", "overrides": "overrides.json", "notes": "trade-notes.json"}


def call(method, body=None):
    ask = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=" + urllib.parse.quote(AUDIENCE)
    req = urllib.request.Request(ask, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        token = json.load(r)["value"]
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL, data=data, method=method, headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"ERROR: the private store answered {e.code}.")
    except urllib.error.URLError as e:
        sys.exit(f"ERROR: couldn't reach the private store ({type(e.reason).__name__}).")


def main():
    action, folder = sys.argv[1], sys.argv[2]
    os.makedirs(folder, exist_ok=True)
    path = lambda name: os.path.join(folder, name)  # noqa: E731

    def save(name, value):
        with open(path(name), "w", encoding="utf-8") as f:
            json.dump(value, f)

    def load(name):
        try:
            with open(path(name), encoding="utf-8") as f:
                return json.load(f)
        except FileNotFoundError:
            return {}

    if action == "pull":
        docs = call("GET")
        if docs.get("portfolio"):
            save("portfolio.json", docs["portfolio"])
        for key, name in STATE.items():
            if key in (docs.get("sync-state") or {}):
                save(name, docs["sync-state"][key])
        print("Fetched the previous data." if docs.get("portfolio") else "The private store is empty.")
    elif action == "push":
        call("PUT", {"portfolio": load("portfolio.json"), "sync-state": {k: load(n) for k, n in STATE.items()}})
        print("Saved the new data.")
    else:
        sys.exit("usage: private_store.py pull|push <folder>")


if __name__ == "__main__":
    main()
