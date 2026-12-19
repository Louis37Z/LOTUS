#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -f "$work/content.html" "$work/input.css"; rmdir "$work"' EXIT
python3 - <<'PY' > "$work/content.html"
import re
for path in ['index.html','study.js']:
    for line in open(path, encoding='utf-8'):
        print(re.sub(r'[A-Za-z0-9+/=]{256,}', '', line))
PY
echo '@tailwind base; @tailwind components; @tailwind utilities;' > "$work/input.css"
if [[ -n "${TAILWIND_BIN:-}" ]]; then
  cli=("$TAILWIND_BIN")
else
  cli=(npx --yes tailwindcss@3.4.17)
fi
"${cli[@]}" -i "$work/input.css" --content "$work/content.html" -o utilities.css --minify
