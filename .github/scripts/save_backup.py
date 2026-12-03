"""Turn the Supabase 'docs' rows into a backup file the app can restore.

Writes backups/latest.json and backups/YYYY-MM-DD.json, but only when the
data changed since the last backup, so quiet days don't create commits.
"""
import datetime, json, os, sys

rows = json.load(open(sys.argv[1]))
docs = {r["id"]: r["data"] for r in rows}
backup = {"main": docs.get("main"), "fixtures": docs.get("fixtures")}
if backup["main"] is None and backup["fixtures"] is None:
    print("The database is empty - nothing to back up")
    sys.exit(0)

text = json.dumps(backup, ensure_ascii=False, indent=1, sort_keys=True)
os.makedirs("backups", exist_ok=True)
latest = "backups/latest.json"
if os.path.exists(latest) and open(latest, encoding="utf-8").read() == text:
    print("Unchanged since the last backup")
    sys.exit(0)

today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
for path in (latest, f"backups/{today}.json"):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
print(f"Saved backups/{today}.json")
