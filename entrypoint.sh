#!/bin/bash

set -e

PROJECT_PATH="/home/coder/project"

chmod 711 /home/coder
chmod 755 "$PROJECT_PATH"

# Default: Harsh can read the project but cannot edit it
find "$PROJECT_PATH" -type d -exec chmod 755 {} \;
find "$PROJECT_PATH" -type f -exec chmod 644 {} \;

echo "Starting Permission Admin UI..."

cd /permission-admin
node server.js &

echo "Starting code-server for Harsh..."

su - harsh -c "
PASSWORD='${HARSH_PASSWORD}' code-server \
  --bind-addr 0.0.0.0:8081 \
  --auth password \
  --cert false \
  --user-data-dir /home/harsh/.local/share/code-server \
  --extensions-dir /home/harsh/.local/share/code-server/extensions \
  '$PROJECT_PATH'
" &

echo "Code-server:     http://localhost:8081"
echo "Permission UI:   http://localhost:4000"

wait