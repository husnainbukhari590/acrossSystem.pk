#!/usr/bin/env bash
# Enforces the zero-gradient design rule. Exits non-zero on any match.
set -euo pipefail
cd "$(dirname "$0")/.."
if grep -rInE --include='*.ts' --include='*.tsx' --include='*.css' --include='*.mdx' \
  --exclude-dir=node_modules --exclude-dir=.next --exclude=check-no-gradients.sh \
  -e '(linear|radial|conic|repeating-linear|repeating-radial)-gradient' \
  -e 'bg-gradient-' -e 'bg-linear-' -e 'bg-radial' -e 'bg-conic' \
  -e 'from-\[' -e 'via-\[' -e 'to-\[' .; then
  echo "✗ Gradient usage found. The design system forbids gradients." >&2
  exit 1
fi
echo "✓ No gradients found."
