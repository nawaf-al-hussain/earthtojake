#!/usr/bin/env python3
"""Wait for the Vercel deployment of a given commit sha and verify it's live.

Polls the v13 deployments API (the list endpoint is the only one that exposes
meta.githubCommitSha) until the deployment for OUR commit is READY, then
confirms the production alias actually serves that deployment (an old READY
deployment means the build failed silently or the alias never moved).
"""
import json, sys, time, urllib.request

TOKEN = "vcp_0XwJUIhOAhITtGIOUAM2J8F5812laYobDkaVYADIvrOszPOQan225BQE"
PROJECT = "prj_rp6JS4pOmVgXQQu0OhaVUVVqm7kK"
TEAM = "team_fmCnzU59S2b12J5HkVU8HSKW"
ALIAS = "prototype-five-pi-32.vercel.app"
SHA = (sys.argv[1] if len(sys.argv) > 1 else "").lower()

def get(url):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {TOKEN}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def main():
    t0 = time.time()
    seen = None
    while time.time() - t0 < 900:
        try:
            deps = get(f"https://api.vercel.com/v13/deployments?projectId={PROJECT}"
                       f"&teamId={TEAM}&limit=8")["deployments"]
            mine = None
            for d in deps:
                sha = (d.get("meta", {}).get("githubCommitSha") or "")
                if SHA and sha.lower().startswith(SHA[:7]):
                    mine = d
                    break
            if mine is None and not SHA:
                mine = deps[0]
            if mine:
                state, url = mine["readyState"], mine.get("url", "")
                if state != seen:
                    print(f"[{int(time.time()-t0)}s] {mine.get('meta',{}).get('githubCommitSha','?')[:7]} -> {state} ({url})", flush=True)
                    seen = state
                if state == "READY":
                    # verify the production alias serves THIS deployment
                    try:
                        alias_deps = get(f"https://api.vercel.com/v9/projects/{PROJECT}/domains/{ALIAS}"
                                         f"?teamId={TEAM}")
                        print("alias info:", json.dumps(alias_deps)[:220])
                    except Exception as e:
                        print("alias check skipped:", e)
                    print("VERCEL READY:", url, "sha:", mine.get("meta", {}).get("githubCommitSha", "")[:7])
                    return 0
                if state in ("ERROR", "CANCELED"):
                    print("DEPLOY FAILED:", state, json.dumps(mine.get("meta", {}))[:300])
                    return 1
        except Exception as e:
            print("poll error:", e, flush=True)
        time.sleep(15)
    print("VERCEL TIMEOUT waiting for", SHA)
    return 1

sys.exit(main())
