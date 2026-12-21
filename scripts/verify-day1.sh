#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${API_BASE_URL:-http://localhost:8080}"

echo "========================================================"
echo " Mirro Day 1 Live API & RBAC Verification"
echo " Target: ${BASE_URL}"
echo "========================================================"

extract_json_str() {
  local json="$1"
  local key="$2"
  printf '%s' "$json" | tr -d '\r\n' | sed -n 's/.*"'"${key}"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
}

assert_status() {
  local label="$1"
  local expected="$2"
  local actual="$3"
  local body="$4"
  if [ "$actual" != "$expected" ]; then
    echo "[FAIL] ${label} — expected HTTP ${expected}, got HTTP ${actual}"
    echo "       Response: ${body}"
    exit 1
  fi
  echo "[PASS] ${label} -> HTTP ${actual}"
}

assert_equals() {
  local label="$1"
  local expected="$2"
  local actual="$3"
  if [ "$actual" != "$expected" ]; then
    echo "[FAIL] ${label} — expected '${expected}', got '${actual}'"
    exit 1
  fi
  echo "[PASS] ${label} -> '${actual}'"
}

# 0. Health check
HEALTH_TMP=$(mktemp)
HEALTH_CODE=$(curl -s -o "$HEALTH_TMP" -w "%{http_code}" "${BASE_URL}/api/health")
HEALTH_BODY=$(cat "$HEALTH_TMP")
rm -f "$HEALTH_TMP"
assert_status "GET /api/health" "200" "$HEALTH_CODE" "$HEALTH_BODY"

# 1. POST /api/eval/session
EVAL_TMP=$(mktemp)
EVAL_CODE=$(curl -s -o "$EVAL_TMP" -w "%{http_code}" -X POST "${BASE_URL}/api/eval/session")
EVAL_BODY=$(cat "$EVAL_TMP")
rm -f "$EVAL_TMP"
assert_status "POST /api/eval/session" "200" "$EVAL_CODE" "$EVAL_BODY"

BOARD_ID=$(extract_json_str "$EVAL_BODY" "board_id")
OWNER_TOKEN=$(extract_json_str "$EVAL_BODY" "owner_token")
EDITOR_TOKEN=$(extract_json_str "$EVAL_BODY" "editor_token")
COMMENTER_TOKEN=$(extract_json_str "$EVAL_BODY" "commenter_token")
VIEWER_TOKEN=$(extract_json_str "$EVAL_BODY" "viewer_token")

for key_name in board_id owner_token editor_token commenter_token viewer_token; do
  val=$(extract_json_str "$EVAL_BODY" "$key_name")
  if [ -z "$val" ]; then
    echo "[FAIL] Missing required key '${key_name}' in /api/eval/session response"
    echo "       Response: ${EVAL_BODY}"
    exit 1
  fi
  echo "[PASS] /api/eval/session returned non-empty '${key_name}'"
done

# 2. All 4 tokens return 200 on GET /api/boards/{board_id} with exact myRole
check_get_board_role() {
  local role_name="$1"
  local token="$2"
  local tmp
  tmp=$(mktemp)
  local code
  code=$(curl -s -o "$tmp" -w "%{http_code}" \
    -H "Authorization: Bearer ${token}" \
    "${BASE_URL}/api/boards/${BOARD_ID}")
  local body
  body=$(cat "$tmp")
  rm -f "$tmp"

  assert_status "GET /api/boards/${BOARD_ID} as ${role_name}" "200" "$code" "$body"
  local actual_role
  actual_role=$(extract_json_str "$body" "myRole")
  assert_equals "myRole for ${role_name}" "$role_name" "$actual_role"
}

check_get_board_role "owner" "$OWNER_TOKEN"
check_get_board_role "editor" "$EDITOR_TOKEN"
check_get_board_role "commenter" "$COMMENTER_TOKEN"
check_get_board_role "viewer" "$VIEWER_TOKEN"

# 3. viewer_token and commenter_token get 403 on PATCH /api/boards/{board_id}
for entry in "viewer:${VIEWER_TOKEN}" "commenter:${COMMENTER_TOKEN}"; do
  r_name="${entry%%:*}"
  r_tok="${entry#*:}"
  TMP_FILE=$(mktemp)
  CODE=$(curl -s -o "$TMP_FILE" -w "%{http_code}" -X PATCH \
    -H "Authorization: Bearer ${r_tok}" \
    -H "Content-Type: application/json" \
    -d '{"title":"Blocked Rename"}' \
    "${BASE_URL}/api/boards/${BOARD_ID}")
  BODY=$(cat "$TMP_FILE")
  rm -f "$TMP_FILE"
  assert_status "PATCH /api/boards/${BOARD_ID} as ${r_name} (forbidden)" "403" "$CODE" "$BODY"
done

# 4. editor_token gets 200 on PATCH /api/boards/{board_id} and 403 on DELETE /api/boards/{board_id}
ED_PATCH_TMP=$(mktemp)
ED_PATCH_CODE=$(curl -s -o "$ED_PATCH_TMP" -w "%{http_code}" -X PATCH \
  -H "Authorization: Bearer ${EDITOR_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"title":"Eval Board Renamed By Editor"}' \
  "${BASE_URL}/api/boards/${BOARD_ID}")
ED_PATCH_BODY=$(cat "$ED_PATCH_TMP")
rm -f "$ED_PATCH_TMP"
assert_status "PATCH /api/boards/${BOARD_ID} as editor" "200" "$ED_PATCH_CODE" "$ED_PATCH_BODY"

ED_DEL_TMP=$(mktemp)
ED_DEL_CODE=$(curl -s -o "$ED_DEL_TMP" -w "%{http_code}" -X DELETE \
  -H "Authorization: Bearer ${EDITOR_TOKEN}" \
  "${BASE_URL}/api/boards/${BOARD_ID}")
ED_DEL_BODY=$(cat "$ED_DEL_TMP")
rm -f "$ED_DEL_TMP"
assert_status "DELETE /api/boards/${BOARD_ID} as editor (forbidden)" "403" "$ED_DEL_CODE" "$ED_DEL_BODY"

# 5. owner_token gets 200 on POST /api/boards/{board_id}/share-links
SHARE_TMP=$(mktemp)
SHARE_CODE=$(curl -s -o "$SHARE_TMP" -w "%{http_code}" -X POST \
  -H "Authorization: Bearer ${OWNER_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"role":"editor"}' \
  "${BASE_URL}/api/boards/${BOARD_ID}/share-links")
SHARE_BODY=$(cat "$SHARE_TMP")
rm -f "$SHARE_TMP"
assert_status "POST /api/boards/${BOARD_ID}/share-links as owner" "200" "$SHARE_CODE" "$SHARE_BODY"

echo "========================================================"
echo " ALL DAY 1 VERIFICATION CHECKS PASSED!"
echo "========================================================"
