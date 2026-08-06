#!/usr/bin/env bash

set -euo pipefail

# ---------------------------------------------------------
# Runtime user configuration
# ---------------------------------------------------------
USERNAME="${USERNAME:-developer}"
USER_UID="${USER_UID:-20001}"
USER_GID="${USER_GID:-${USER_UID}}"

PROJECT_PATH="${PROJECT_PATH:-/workspace}"

CODE_SERVER_PASSWORD="${PASSWORD:-change-this-password}"

PERMISSION_USER="${PERMISSION_USER:-${USERNAME}}"
PERMISSION_API_URL="${PERMISSION_API_URL:-http://permission-admin:4000}"

USER_HOME="/home/${USERNAME}"

USER_DATA_DIR="${USER_HOME}/.local/share/code-server"
EXTENSIONS_DIR="${USER_DATA_DIR}/extensions"
USER_SETTINGS_DIR="${USER_DATA_DIR}/User"
USER_SETTINGS_FILE="${USER_SETTINGS_DIR}/settings.json"

echo "Preparing dynamic code-server user..."
echo "Username:       ${USERNAME}"
echo "UID:            ${USER_UID}"
echo "GID:            ${USER_GID}"
echo "Workspace:      ${PROJECT_PATH}"
echo "Permission API: ${PERMISSION_API_URL}"

# ---------------------------------------------------------
# Validate runtime values
# ---------------------------------------------------------
if ! [[ "${USERNAME}" =~ ^[a-z][a-z0-9_-]{2,31}$ ]]; then
  echo "Invalid username: ${USERNAME}" >&2
  exit 1
fi

if ! [[ "${USER_UID}" =~ ^[0-9]+$ ]]; then
  echo "USER_UID must be numeric." >&2
  exit 1
fi

if ! [[ "${USER_GID}" =~ ^[0-9]+$ ]]; then
  echo "USER_GID must be numeric." >&2
  exit 1
fi

# ---------------------------------------------------------
# Create Linux group
# ---------------------------------------------------------
if getent group "${USER_GID}" >/dev/null 2>&1; then
  USER_GROUP="$(
    getent group "${USER_GID}" |
      cut -d: -f1
  )"
else
  USER_GROUP="${USERNAME}"

  groupadd \
    --gid "${USER_GID}" \
    "${USER_GROUP}"
fi

# ---------------------------------------------------------
# Create Linux user
# ---------------------------------------------------------
if id "${USERNAME}" >/dev/null 2>&1; then
  EXISTING_UID="$(
    id -u "${USERNAME}"
  )"

  if [ "${EXISTING_UID}" != "${USER_UID}" ]; then
    echo \
      "Existing user ${USERNAME} has UID ${EXISTING_UID}, expected ${USER_UID}." \
      >&2

    exit 1
  fi
else
  useradd \
    --uid "${USER_UID}" \
    --gid "${USER_GID}" \
    --create-home \
    --home-dir "${USER_HOME}" \
    --shell /bin/bash \
    "${USERNAME}"
fi

# ---------------------------------------------------------
# Prepare user directories
# ---------------------------------------------------------
mkdir -p \
  "${PROJECT_PATH}" \
  "${USER_HOME}/.ssh" \
  "${USER_HOME}/.config/code-server" \
  "${USER_DATA_DIR}" \
  "${EXTENSIONS_DIR}" \
  "${USER_SETTINGS_DIR}"

# Copy the custom permission extension into the user's
# private code-server extension directory.
if [ -d /opt/permission-extension-template ]; then
  cp -a \
    /opt/permission-extension-template/. \
    "${EXTENSIONS_DIR}/"
fi

# The workspace belongs to this runtime user.
chown -R \
  "${USER_UID}:${USER_GID}" \
  "${PROJECT_PATH}"

chmod -R \
  u+rwX \
  "${PROJECT_PATH}"

# Do not recursively chown SSH files because individual
# keys may be mounted read-only.
chown \
  "${USER_UID}:${USER_GID}" \
  "${USER_HOME}" \
  "${USER_HOME}/.ssh" \
  "${USER_HOME}/.config" \
  "${USER_HOME}/.config/code-server" \
  "${USER_HOME}/.local" \
  "${USER_HOME}/.local/share" \
  "${USER_DATA_DIR}" \
  "${EXTENSIONS_DIR}" \
  "${USER_SETTINGS_DIR}"

chmod 700 \
  "${USER_HOME}/.ssh"

# Apply secure permissions to mounted SSH files when they
# exist. Read-only mounts may reject chmod, so failures are
# intentionally ignored.
for private_key in \
  "${USER_HOME}/.ssh/id_ed25519" \
  "${USER_HOME}/.ssh/github_key" \
  "${USER_HOME}/.ssh/gitlab_key"
do
  if [ -f "${private_key}" ]; then
    chmod 600 "${private_key}" 2>/dev/null || true
  fi
done

if [ -f "${USER_HOME}/.ssh/config" ]; then
  chmod 600 \
    "${USER_HOME}/.ssh/config" \
    2>/dev/null || true
fi

# ---------------------------------------------------------
# Create code-server user settings
# ---------------------------------------------------------
PERMISSION_API_URL="${PERMISSION_API_URL}" \
PERMISSION_USER="${PERMISSION_USER}" \
USER_SETTINGS_FILE="${USER_SETTINGS_FILE}" \
node <<'NODE'
const fs = require("node:fs");

const settingsFile =
  process.env.USER_SETTINGS_FILE;

let settings = {};

try {
  if (fs.existsSync(settingsFile)) {
    const raw =
      fs.readFileSync(
        settingsFile,
        "utf8"
      ).trim();

    if (raw) {
      settings =
        JSON.parse(raw);
    }
  }
} catch (error) {
  console.warn(
    `Unable to read existing settings: ${error.message}`
  );

  settings = {};
}

settings["permissionManager.apiUrl"] =
  process.env.PERMISSION_API_URL;

settings["permissionManager.user"] =
  process.env.PERMISSION_USER;

settings[
  "permissionManager.refreshIntervalSeconds"
] = 5;

settings[
  "permissionManager.showNotifications"
] = true;

/*
 * Hide generated workspace configuration from the normal
 * code-server Explorer.
 */
const existingFilesExclude =
  settings["files.exclude"];

settings["files.exclude"] = {
  ...(
    existingFilesExclude &&
    typeof existingFilesExclude === "object" &&
    !Array.isArray(existingFilesExclude)
      ? existingFilesExclude
      : {}
  ),

  "**/.vscode": true,
};

fs.writeFileSync(
  settingsFile,
  `${JSON.stringify(
    settings,
    null,
    2
  )}\n`,
  "utf8"
);
NODE

chown \
  "${USER_UID}:${USER_GID}" \
  "${USER_SETTINGS_FILE}"

# ---------------------------------------------------------
# Start code-server as the dynamic Linux user
# ---------------------------------------------------------
echo "Starting code-server..."
echo "Internal URL: http://localhost:8081"

exec gosu \
  "${USER_UID}:${USER_GID}" \
  env \
    HOME="${USER_HOME}" \
    USER="${USERNAME}" \
    LOGNAME="${USERNAME}" \
    PASSWORD="${CODE_SERVER_PASSWORD}" \
    PERMISSION_API_URL="${PERMISSION_API_URL}" \
    PERMISSION_USER="${PERMISSION_USER}" \
  code-server \
    --bind-addr 0.0.0.0:8081 \
    --auth password \
    --cert false \
    --user-data-dir "${USER_DATA_DIR}" \
    --extensions-dir "${EXTENSIONS_DIR}" \
    "${PROJECT_PATH}"