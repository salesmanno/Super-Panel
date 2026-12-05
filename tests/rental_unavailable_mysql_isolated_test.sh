#!/usr/bin/env bash
set -euo pipefail

# Disposable socket-only MySQL. Never use the app's database configuration.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MYSQLD="$(command -v mysqld || true)"
PDO_MYSQL_AVAILABLE="$(php -m | grep -i '^pdo_mysql$' || true)"
TEMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/rental-unavailable-mysql.XXXXXX")"
SERVER_PID=''
cleanup() {
    if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
        kill -TERM "$SERVER_PID" 2>/dev/null || true
        wait "$SERVER_PID" 2>/dev/null || true
    fi
    rm -rf "$TEMP_ROOT"
}
trap cleanup EXIT INT TERM
if [[ -z "$MYSQLD" ]] || [[ -z "$PDO_MYSQL_AVAILABLE" ]]; then
    echo "mysqld and PHP pdo_mysql are required for the isolated rental test" >&2
    exit 2
fi
BASEDIR="$(cd "$(dirname "$MYSQLD")/.." && pwd)"
mkdir -p "$TEMP_ROOT/data" "$TEMP_ROOT/sessions"
"$MYSQLD" --no-defaults --basedir="$BASEDIR" --initialize-insecure \
    --datadir="$TEMP_ROOT/data" --user="$(id -un)" --log-error="$TEMP_ROOT/initialize.log"
"$MYSQLD" --no-defaults --basedir="$BASEDIR" --datadir="$TEMP_ROOT/data" \
    --socket="$TEMP_ROOT/mysql.sock" --pid-file="$TEMP_ROOT/mysql.pid" --skip-networking \
    --mysqlx=OFF --user="$(id -un)" --log-error="$TEMP_ROOT/mysql.log" \
    --innodb-buffer-pool-size=64M >"$TEMP_ROOT/mysql.stdout" 2>&1 &
SERVER_PID=$!
ready=0
for _ in $(seq 1 600); do
    if [[ -S "$TEMP_ROOT/mysql.sock" ]] && php -r '
        try { new PDO("mysql:unix_socket=".$argv[1], "root", ""); exit(0); }
        catch (Throwable $e) { exit(1); }
    ' "$TEMP_ROOT/mysql.sock" >/dev/null 2>&1; then
        ready=1
        break
    fi
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then break; fi
    sleep 0.1
done
if [[ "$ready" != 1 ]]; then
    cat "$TEMP_ROOT/mysql.log" >&2
    exit 1
fi
if [[ "${1:-}" == "--registration-notices" ]]; then
    php "$ROOT/tests/registration_notices_mysql_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--audit-improvements" ]]; then
    php "$ROOT/tests/manual_event_participant_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/membership_renewals_mysql_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/tenant_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/event_checkin_mysql_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/sales_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT" --backend-only
elif [[ "${1:-}" == "--company-login" ]]; then
    php "$ROOT/tests/company_choice_mysql_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--codes" ]]; then
    php "$ROOT/tests/rental_reservation_codes_mysql_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--catalog" ]]; then
    php "$ROOT/tests/source_catalog_links_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/sales_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT" --backend-only
    php "$ROOT/tests/rental_workflow_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--rental-membership" ]]; then
    php "$ROOT/tests/rental_membership_pricing_test.php" "$TEMP_ROOT"
elif [[ "${1:-}" == "--workflow" ]]; then
    php "$ROOT/tests/rental_workflow_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--forms" ]]; then
    php "$ROOT/tests/entity_form_fields_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--sales" ]]; then
    php "$ROOT/tests/sales_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT" "${2:-}"
elif [[ "${1:-}" == "--sales-register-schema" ]]; then
    "$BASEDIR/bin/mysql" --no-defaults --protocol=SOCKET --host=localhost \
        --socket="$TEMP_ROOT/mysql.sock" --user=root --password= \
        -e 'CREATE DATABASE sales_register_schema_test CHARACTER SET utf8mb4 COLLATE utf8mb4_bin'
    "$BASEDIR/bin/mysql" --no-defaults --protocol=SOCKET --host=localhost \
        --socket="$TEMP_ROOT/mysql.sock" --user=root --password= \
        sales_register_schema_test < "$ROOT/sql/sales_register_setup.sql"
    php "$ROOT/tests/sales_register_schema_mysql_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--active-payments" ]]; then
    php "$ROOT/tests/active_payment_methods_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--email" ]]; then
    php "$ROOT/tests/rental_confirmation_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--email-audit" ]]; then
    php "$ROOT/tests/email_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--database-security" ]]; then
    php "$ROOT/tests/database_security_mysql_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/tenant_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--audit" ]]; then
    php "$ROOT/tests/tenant_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--event-payment-audit" ]]; then
    php "$ROOT/tests/event_payment_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--manual-event-participant" ]]; then
    php "$ROOT/tests/manual_event_participant_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--event-checkin" ]]; then
    php "$ROOT/tests/event_checkin_mysql_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ "${1:-}" == "--audit-all" ]]; then
    php "$ROOT/tests/tenant_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/rental_confirmation_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
    php "$ROOT/tests/event_payment_audit_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
elif [[ -z "${1:-}" ]]; then
    php "$ROOT/tests/rental_unavailable_mysql_isolated_test.php" "$ROOT" "$TEMP_ROOT"
else
    echo "Unknown isolated test option" >&2
    exit 2
fi