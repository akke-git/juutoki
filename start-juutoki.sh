#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -x "$SCRIPT_DIR/.venv/bin/python" ]; then
  echo "가상환경(.venv)을 찾지 못했습니다: $SCRIPT_DIR/.venv" >&2
  read -rp "엔터를 누르면 창이 닫힙니다..."
  exit 1
fi

set +e
"$SCRIPT_DIR/.venv/bin/python" "$SCRIPT_DIR/launcher.py" "$@"
STATUS=$?
set -e

if [ "$STATUS" -ne 0 ]; then
  echo ""
  echo "서버가 오류(코드 $STATUS)로 종료되었습니다."
  read -rp "엔터를 누르면 창이 닫힙니다..."
fi
exit "$STATUS"
