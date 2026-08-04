#!/usr/bin/env bash

set -euo pipefail

USERNAME="${USERNAME:-harsh}"
USER_HOME="/home/${USERNAME}"
USER_GROUP="$(id -gn "${USERNAME}")"

PROJECT_PATH="${PROJECT_PATH:-/workspace}"

PERMISSION_API_URL="${PERMISSION_API_URL:-http://permission-admin:4000}"
PERMISSION_USER="${PERMISSION_USER:-${USERNAME}}"

CODE_SERVER_PASSWORD="${PASSWORD:-change-this-password}"

USER_DATA_DIR="${USER_HOME}/.local/share/code-server"
EXTENSIONS_DIR="${USER_DATA_DIR}/extensions"
USER_SETTINGS_DIR="${USER_DATA_DIR}/User"
USER_SETTINGS_FILE="${USER_SETTINGS_DIR}/settings.json"

echo "Preparing code-server container..."
echo "User:            ${USERNAME}"
echo "Group:           ${USER_GROUP}"
echo "Workspace:       ${PROJECT_PATH}"
echo "Permission API:  ${PERMISSION_API_URL}"
echo "Permission user: ${PERMISSION_USER}"

mkdir -p \
  "${PROJECT_PATH}" \
  "${USER_HOME}/.ssh" \
  "${USER_HOME}/.config/code-server" \
  "${USER_DATA_DIR}" \
  "${EXTENSIONS_DIR}" \
  "${USER_SETTINGS_DIR}"

# ---------------------------------------------------------
# Give this user ownership of their own workspace.
#
# This is required because the permission extension writes:
#
# /workspace/.vscode/settings.json
#
# In the final multi-user setup, every user must have a
# separate workspace mount.
# ---------------------------------------------------------
chown -R \
  "${USERNAME}:${USER_GROUP}" \
  "${PROJECT_PATH}"

chmod -R \
  u+rwX \
  "${PROJECT_PATH}"

# ---------------------------------------------------------
# Prepare code-server's home directories.
#
# Do not recursively chown .ssh because its files are
# mounted read-only from the host.
# ---------------------------------------------------------
chown \
  "${USERNAME}:${USER_GROUP}" \
  "${USER_HOME}" \
  "${USER_HOME}/.config" \
  "${USER_HOME}/.config/code-server" \
  "${USER_HOME}/.local" \
  "${USER_HOME}/.local/share" \
  "${USER_DATA_DIR}" \
  "${EXTENSIONS_DIR}" \
  "${USER_SETTINGS_DIR}"

chmod 700 \
  "${USER_HOME}/.ssh"

# ---------------------------------------------------------
# Create user-level code-server settings.
#
# The extension reads the Admin API address and username
# from environment variables first. These settings provide
# the same values as a fallback.
#
# The .vscode folder is hidden from the Explorer so users
# normally do not see or edit its generated settings file.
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
    const content =
      fs.readFileSync(
        settingsFile,
        "utf8"
      ).trim();

    if (content) {
      settings =
        JSON.parse(content);
    }
  }
} catch (error) {
  console.warn(
    `Unable to read existing code-server settings: ${error.message}`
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
 * Hide the internal workspace configuration directory
 * from the normal Explorer view.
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
  "${USERNAME}:${USER_GROUP}" \
  "${USER_SETTINGS_FILE}"

echo "Starting code-server..."
echo "Code-server internal URL: http://localhost:8081"

exec runuser \
  --user "${USERNAME}" \
  -- \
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