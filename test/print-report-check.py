# Generic checker for the printed sample reports: blank pages, sparse pages, a section heading
# separated from its table, and a table header that does not repeat.
#   pdftotext -enc UTF-8 -layout report.pdf report.txt
#   python test/print-report-check.py test/report.txt
import re
import sys

raw = open(sys.argv[1], encoding="utf-8").read()
pages = raw.split("\f")
while pages and not pages[-1].strip():
    pages.pop()

HEADING = re.compile(r"^\s*\d{1,2}\.\s+\S")
ROW = re.compile(r"^\s*\d{1,4}\s+\S")
problems = []

for i, page in enumerate(pages, 1):
    lines = [l.rstrip() for l in page.splitlines() if l.strip()]
    if len(lines) < 3:
        problems.append(f"p{i}: nearly empty page ({len(lines)} lines) -> blank page")
    elif i < len(pages) and len(lines) < 10:
        problems.append(f"p{i}: sparse page ({len(lines)} lines) before the last page")
    for j, line in enumerate(lines):
        if HEADING.match(line) and len(lines) - (j + 1) < 2:
            problems.append(f"p{i}: heading {line.strip()[:48]!r} has no table rows on its page")
    rows = [l for l in lines if ROW.match(l) and len(l) >= 40]
    if rows and "ลำดับ" not in page:
        problems.append(f"p{i}: {len(rows)} table rows but the column header did not repeat")
    print(f"p{i}: {len(lines):3d} lines | rows={len(rows):2d} | header={'ลำดับ' in page} | "
          f"first={lines[0][:44] if lines else '(EMPTY)'}")

print()
print("PAGES:", len(pages))
print("RESULT:", "OK" if not problems else "PROBLEMS")
for p in problems:
    print(" -", p)
sys.exit(0 if not problems else 1)
