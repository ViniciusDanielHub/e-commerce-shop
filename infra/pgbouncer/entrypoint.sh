#!/bin/sh
# Gera a configuração a partir do ambiente. A senha fica só em memória/tmp do contêiner.
set -eu
: "${DB_HOST:?falta DB_HOST}" "${DB_USER:?falta DB_USER}" "${DB_PASSWORD:?falta DB_PASSWORD}"
DIR=${PGBOUNCER_DIR:-/tmp/pgbouncer}
umask 077
mkdir -p "$DIR"

# no userlist, aspas são escapadas dobrando
esc() { printf '%s' "$1" | sed 's/"/""/g'; }
printf '"%s" "%s"\n' "$(esc "$DB_USER")" "$(esc "$DB_PASSWORD")" > "$DIR/userlist.txt"

cat > "$DIR/pgbouncer.ini" <<INI
[databases]
; qualquer banco pedido pelo cliente vai para o mesmo nome no servidor
* = host=$DB_HOST port=${DB_PORT:-5432}

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
unix_socket_dir =
auth_type = scram-sha-256
auth_file = $DIR/userlist.txt
; transaction: a conexão com o servidor volta ao pool no COMMIT. Nada de estado de sessão
; (SET, LISTEN, pg_advisory_lock sem "xact").
pool_mode = transaction
; por banco e por réplica do PgBouncer: some antes de aumentar (limite do servidor)
default_pool_size = ${DEFAULT_POOL_SIZE:-5}
max_db_connections = ${MAX_DB_CONNECTIONS:-10}
max_client_conn = ${MAX_CLIENT_CONN:-500}
server_tls_sslmode = ${SERVER_TLS_SSLMODE:-prefer}
server_tls_ca_file = ${SERVER_TLS_CA_FILE:-/etc/ssl/certs/ca-certificates.crt}
ignore_startup_parameters = extra_float_digits
stats_users = $DB_USER
log_connections = 0
log_disconnections = 0
INI
exec pgbouncer "$DIR/pgbouncer.ini"
