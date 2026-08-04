const vscode = require("vscode");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const https = require("node:https");

const PREVIOUS_REPOSITORIES_KEY =
  "permissionManager.previousRepositories";

let extensionContext = null;
let refreshTimer = null;
let refreshRunning = false;
let statusBarItem = null;

/*
 * Current permissions loaded from the API.
 *
 * Structure:
 *
 * Map {
 *   "ares-portolio" => {
 *     "src/components/pages": "ro"
 *   }
 * }
 */
const permissionCache = new Map();

let lastStatus = {
  repositories: 0,
  readOnlyItems: 0,
  hiddenItems: 0,
  lastRefresh: null,
  lastError: null,
};

/*
 * Extension entry point.
 */
async function activate(context) {
  extensionContext = context;

  console.log(
    "Code Server Permission Manager activated."
  );

  statusBarItem =
    vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );

  statusBarItem.command =
    "permissionManager.showStatus";

  statusBarItem.tooltip =
    "Click to show current permission status";

  context.subscriptions.push(
    statusBarItem
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "permissionManager.refresh",
      async () => {
        await refreshPermissions({
          showNotification: true,
        });
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "permissionManager.showStatus",
      () => {
        showCurrentStatus();
      }
    )
  );

  /*
   * If extension settings change, restart polling.
   */
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(
      async (event) => {
        if (
          event.affectsConfiguration(
            "permissionManager"
          )
        ) {
          restartRefreshTimer();

          await refreshPermissions({
            showNotification: false,
          });
        }
      }
    )
  );

  /*
   * Refresh when workspace folders change.
   */
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(
      async () => {
        await refreshPermissions({
          showNotification: false,
        });
      }
    )
  );

  /*
   * Prevent opening files configured as none.
   *
   * files.exclude hides them from Explorer, but a user
   * may still know the path and try to open it.
   */
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(
      async (document) => {
        await protectOpenedDocument(
          document
        );
      }
    )
  );

  /*
   * Load permissions immediately when code-server starts.
   */
  await refreshPermissions({
    showNotification: false,
  });

  restartRefreshTimer();
}

/*
 * Extension shutdown.
 */
function deactivate() {
  if (refreshTimer) {
    clearInterval(
      refreshTimer
    );

    refreshTimer = null;
  }

  statusBarItem?.dispose();

  statusBarItem = null;
  extensionContext = null;

  permissionCache.clear();
}

/*
 * Read extension configuration.
 */
function getExtensionConfiguration() {
  const configuration =
    vscode.workspace.getConfiguration(
      "permissionManager"
    );

  /*
   * In V3, environment variables are the trusted source.
   *
   * They are configured by docker-compose.yml inside each
   * user's isolated code-server container.
   *
   * VS Code settings are used only as a fallback so an old
   * workspace settings.json cannot redirect the extension.
   */
  const environmentApiUrl =
    String(
      process.env.PERMISSION_API_URL ||
      ""
    ).trim();

  const configuredApiUrl =
    String(
      configuration.get(
        "apiUrl",
        "http://127.0.0.1:4000"
      )
    ).trim();

  const apiUrl =
    (
      environmentApiUrl ||
      configuredApiUrl
    ).replace(/\/+$/, "");

  const environmentUser =
    String(
      process.env.PERMISSION_USER ||
      ""
    ).trim();

  const configuredUser =
    String(
      configuration.get(
        "user",
        "harsh"
      )
    ).trim();

  const user =
    environmentUser ||
    configuredUser;

  const configuredInterval =
    Number(
      configuration.get(
        "refreshIntervalSeconds",
        5
      )
    );

  const refreshIntervalSeconds =
    Number.isFinite(
      configuredInterval
    )
      ? Math.max(
          2,
          configuredInterval
        )
      : 5;

  const showNotifications =
    Boolean(
      configuration.get(
        "showNotifications",
        true
      )
    );

  return {
    apiUrl,
    user,
    refreshIntervalSeconds,
    showNotifications,
  };
}

/*
 * Restart automatic permission polling.
 */
function restartRefreshTimer() {
  if (refreshTimer) {
    clearInterval(
      refreshTimer
    );

    refreshTimer = null;
  }

  const {
    refreshIntervalSeconds,
  } = getExtensionConfiguration();

  refreshTimer = setInterval(
    () => {
      refreshPermissions({
        showNotification: false,
      }).catch((error) => {
        console.error(
          "Automatic permission refresh failed:",
          error
        );
      });
    },
    refreshIntervalSeconds * 1000
  );
}

/*
 * Refresh permissions from Permission Admin.
 */
async function refreshPermissions({
  showNotification,
}) {
  if (refreshRunning) {
    return;
  }

  refreshRunning = true;

  try {
    const workspaceRoot =
      getWorkspaceRoot();

    if (!workspaceRoot) {
      throw new Error(
        "Open /workspace before loading permissions."
      );
    }

    const {
      apiUrl,
      user,
      showNotifications,
    } = getExtensionConfiguration();

    if (!user) {
      throw new Error(
        "Permission Manager user is empty."
      );
    }

    const repositories =
      await discoverRepositories(
        workspaceRoot
      );

    /*
     * Keep old repository names too.
     *
     * This lets the extension remove stale rules even
     * when a repository was deleted or renamed.
     */
    const previousRepositories =
      getPreviousRepositories();

    const repositoriesToClean =
      Array.from(
        new Set([
          ...previousRepositories,
          ...repositories,
        ])
      );

    const readonlyPatterns = {};
    const hiddenPatterns = {};

    permissionCache.clear();

    for (
      const repository of repositories
    ) {
      const permissionDocument =
        await fetchPermissionConfiguration({
          apiUrl,
          repository,
          user,
        });

      const permissions =
        normalizePermissionMap(
          permissionDocument
            .permissions
        );

      permissionCache.set(
        repository,
        permissions
      );

      buildRepositoryPatterns({
        repository,
        permissions,
        readonlyPatterns,
        hiddenPatterns,
      });
    }

    const changed =
      await updateWorkspaceSettings({
        repositoriesToClean,
        readonlyPatterns,
        hiddenPatterns,
      });

    await savePreviousRepositories(
      repositories
    );

    lastStatus = {
      repositories:
        repositories.length,

      readOnlyItems:
        Object.keys(
          readonlyPatterns
        ).length,

      hiddenItems:
        Object.keys(
          hiddenPatterns
        ).length,

      lastRefresh:
        new Date().toISOString(),

      lastError: null,
    };

    updateStatusBar();

    /*
     * Force Explorer to update after files.exclude changes.
     */
    if (changed) {
      await refreshExplorer();
    }

    if (
      showNotification ||
      (
        changed &&
        showNotifications
      )
    ) {
      vscode.window.showInformationMessage(
        [
          "Permissions updated.",
          `${repositories.length} repositories,`,
          `${
            Object.keys(
              readonlyPatterns
            ).length
          } read-only,`,
          `${
            Object.keys(
              hiddenPatterns
            ).length
          } no-access.`,
        ].join(" ")
      );
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String(error);

    lastStatus = {
      ...lastStatus,
      lastError: message,
    };

    updateStatusBar({
      error: message,
    });

    console.error(
      "Permission refresh failed:",
      error
    );

    if (showNotification) {
      vscode.window.showErrorMessage(
        `Permission refresh failed: ${message}`
      );
    }
  } finally {
    refreshRunning = false;
  }
}

/*
 * Return the opened workspace root.
 *
 * Expected:
 *
 * /workspace
 */
function getWorkspaceRoot() {
  const folders =
    vscode.workspace.workspaceFolders;

  if (
    !folders ||
    folders.length === 0
  ) {
    return null;
  }

  return folders[0].uri.fsPath;
}

/*
 * Discover Git repositories directly under /workspace.
 */
async function discoverRepositories(
  workspaceRoot
) {
  const entries =
    await fs.readdir(
      workspaceRoot,
      {
        withFileTypes: true,
      }
    );

  const repositories = [];

  for (const entry of entries) {
    if (
      !entry.isDirectory() ||
      entry.name.startsWith(".")
    ) {
      continue;
    }

    const repositoryPath =
      path.join(
        workspaceRoot,
        entry.name
      );

    const gitPath =
      path.join(
        repositoryPath,
        ".git"
      );

    if (
      await pathExists(gitPath)
    ) {
      repositories.push(
        entry.name
      );
    }
  }

  return repositories.sort(
    (first, second) =>
      first.localeCompare(
        second
      )
  );
}

/*
 * Check whether a file or directory exists.
 */
async function pathExists(
  targetPath
) {
  try {
    await fs.access(
      targetPath
    );

    return true;
  } catch {
    return false;
  }
}

/*
 * Fetch one repository permission document.
 */
async function fetchPermissionConfiguration({
  apiUrl,
  repository,
  user,
}) {
  const query =
    new URLSearchParams({
      repository,
      user,
    });

  const requestUrl =
    `${apiUrl}/api/permission-config?${query.toString()}`;

  return requestJson(
    requestUrl
  );
}

/*
 * Perform an HTTP JSON request without external packages.
 */
function requestJson(requestUrl) {
  return new Promise(
    (resolve, reject) => {
      let parsedUrl;

      try {
        parsedUrl =
          new URL(
            requestUrl
          );
      } catch {
        reject(
          new Error(
            `Invalid Permission Admin URL: ${requestUrl}`
          )
        );

        return;
      }

      const transport =
        parsedUrl.protocol ===
        "https:"
          ? https
          : http;

      const request =
        transport.get(
          parsedUrl,
          {
            headers: {
              Accept:
                "application/json",
            },
            timeout: 5000,
          },
          (response) => {
            let body = "";

            response.setEncoding(
              "utf8"
            );

            response.on(
              "data",
              (chunk) => {
                body += chunk;
              }
            );

            response.on(
              "end",
              () => {
                let data;

                try {
                  data =
                    JSON.parse(
                      body
                    );
                } catch {
                  reject(
                    new Error(
                      `Permission API returned invalid JSON for ${parsedUrl.pathname}.`
                    )
                  );

                  return;
                }

                const statusCode =
                  response.statusCode ||
                  500;

                if (
                  statusCode < 200 ||
                  statusCode >= 300
                ) {
                  reject(
                    new Error(
                      data.error ||
                      data.message ||
                      `Permission API returned HTTP ${statusCode}.`
                    )
                  );

                  return;
                }

                resolve(data);
              }
            );
          }
        );

      request.on(
        "timeout",
        () => {
          request.destroy(
            new Error(
              "Permission API request timed out."
            )
          );
        }
      );

      request.on(
        "error",
        reject
      );
    }
  );
}

/*
 * Validate and normalize permission JSON.
 */
function normalizePermissionMap(
  rawPermissions
) {
  const result = {};

  if (
    !rawPermissions ||
    typeof rawPermissions !==
      "object" ||
    Array.isArray(
      rawPermissions
    )
  ) {
    return result;
  }

  for (
    const [
      itemPath,
      permission,
    ] of Object.entries(
      rawPermissions
    )
  ) {
    if (
      permission !== "rw" &&
      permission !== "ro" &&
      permission !== "none"
    ) {
      continue;
    }

    const normalizedPath =
      normalizeRelativePath(
        itemPath
      );

    if (!normalizedPath) {
      continue;
    }

    result[
      normalizedPath
    ] = permission;
  }

  return result;
}

/*
 * Generate current VS Code patterns.
 *
 * Important:
 *
 * We create exact-path patterns only.
 *
 * We do not automatically add "/**" patterns.
 *
 * The backend already stores permission entries for every
 * existing child when a folder permission is changed.
 *
 * This allows:
 *
 * parent folder = rw
 * one child      = none
 * another child  = ro
 */
function buildRepositoryPatterns({
  repository,
  permissions,
  readonlyPatterns,
  hiddenPatterns,
}) {
  for (
    const [
      itemPath,
      permission,
    ] of Object.entries(
      permissions
    )
  ) {
    const pattern =
      normalizeRelativePath(
        `${repository}/${itemPath}`
      );

    if (!pattern) {
      continue;
    }

    if (permission === "ro") {
      readonlyPatterns[
        pattern
      ] = true;
    }

    if (permission === "none") {
      hiddenPatterns[
        pattern
      ] = true;
    }

    /*
     * rw intentionally creates no VS Code restriction.
     */
  }
}

/*
 * Update files.exclude, search.exclude and
 * files.readonlyInclude.
 *
 * Every refresh removes every old repository-specific
 * rule before adding current JSON rules.
 */
async function updateWorkspaceSettings({
  repositoriesToClean,
  readonlyPatterns,
  hiddenPatterns,
}) {
  const filesConfiguration =
    vscode.workspace.getConfiguration(
      "files"
    );

  const searchConfiguration =
    vscode.workspace.getConfiguration(
      "search"
    );

  const currentReadonly =
    cloneObject(
      filesConfiguration.get(
        "readonlyInclude",
        {}
      )
    );

  const currentFilesExclude =
    cloneObject(
      filesConfiguration.get(
        "exclude",
        {}
      )
    );

  const currentSearchExclude =
    cloneObject(
      searchConfiguration.get(
        "exclude",
        {}
      )
    );

  /*
   * Delete every old rule beginning with a managed
   * repository name.
   */
  const nextReadonly =
    removeRepositoryPatterns(
      currentReadonly,
      repositoriesToClean
    );

  const nextFilesExclude =
    removeRepositoryPatterns(
      currentFilesExclude,
      repositoriesToClean
    );

  const nextSearchExclude =
    removeRepositoryPatterns(
      currentSearchExclude,
      repositoriesToClean
    );

  /*
   * Add only the latest current rules.
   */
  Object.assign(
    nextReadonly,
    readonlyPatterns
  );

  Object.assign(
    nextFilesExclude,
    hiddenPatterns
  );

  Object.assign(
    nextSearchExclude,
    hiddenPatterns
  );

  const readonlyChanged =
    !objectsEqual(
      currentReadonly,
      nextReadonly
    );

  const filesExcludeChanged =
    !objectsEqual(
      currentFilesExclude,
      nextFilesExclude
    );

  const searchExcludeChanged =
    !objectsEqual(
      currentSearchExclude,
      nextSearchExclude
    );

  if (readonlyChanged) {
    await filesConfiguration.update(
      "readonlyInclude",
      nextReadonly,
      vscode.ConfigurationTarget.Workspace
    );
  }

  if (filesExcludeChanged) {
    await filesConfiguration.update(
      "exclude",
      nextFilesExclude,
      vscode.ConfigurationTarget.Workspace
    );
  }

  if (searchExcludeChanged) {
    await searchConfiguration.update(
      "exclude",
      nextSearchExclude,
      vscode.ConfigurationTarget.Workspace
    );
  }

  return (
    readonlyChanged ||
    filesExcludeChanged ||
    searchExcludeChanged
  );
}

/*
 * Remove every exact or descendant pattern belonging to
 * the supplied repository names.
 *
 * Examples removed:
 *
 * ares-portolio/src
 * ares-portolio/src/**
 * ares-portolio/public/logo.png
 */
function removeRepositoryPatterns(
  existingPatterns,
  repositories
) {
  const result = {
    ...existingPatterns,
  };

  for (
    const key of Object.keys(
      result
    )
  ) {
    const normalizedKey =
      normalizeRelativePath(
        key
      );

    const belongsToRepository =
      repositories.some(
        (repository) =>
          normalizedKey ===
            repository ||
          normalizedKey.startsWith(
            `${repository}/`
          )
      );

    if (
      belongsToRepository
    ) {
      delete result[key];
    }
  }

  return result;
}

/*
 * Store repository names from the previous refresh.
 */
function getPreviousRepositories() {
  if (!extensionContext) {
    return [];
  }

  const value =
    extensionContext.globalState.get(
      PREVIOUS_REPOSITORIES_KEY,
      []
    );

  return Array.isArray(value)
    ? value.filter(
        (repository) =>
          typeof repository ===
          "string" &&
          repository.length > 0
      )
    : [];
}

/*
 * Save current repository names.
 */
async function savePreviousRepositories(
  repositories
) {
  if (!extensionContext) {
    return;
  }

  await extensionContext
    .globalState.update(
      PREVIOUS_REPOSITORIES_KEY,
      repositories
    );
}

/*
 * Refresh VS Code Explorer automatically.
 */
async function refreshExplorer() {
  try {
    await vscode.commands.executeCommand(
      "workbench.files.action.refreshFilesExplorer"
    );
  } catch (error) {
    console.warn(
      "Unable to refresh Explorer:",
      error
    );
  }
}

/*
 * Close a document when its permission is none.
 */
async function protectOpenedDocument(
  document
) {
  if (
    document.uri.scheme !==
    "file"
  ) {
    return;
  }

  const location =
    getDocumentRepositoryLocation(
      document.uri.fsPath
    );

  if (!location) {
    return;
  }

  const permissions =
    permissionCache.get(
      location.repository
    );

  if (!permissions) {
    return;
  }

  const permission =
    permissions[
      location.relativePath
    ] || "rw";

  if (permission !== "none") {
    return;
  }

  vscode.window.showWarningMessage(
    `No access: ${location.repository}/${location.relativePath}`
  );

  const activeEditor =
    vscode.window.activeTextEditor;

  if (
    activeEditor &&
    activeEditor.document.uri.fsPath ===
      document.uri.fsPath
  ) {
    await vscode.commands.executeCommand(
      "workbench.action.revertAndCloseActiveEditor"
    );
  }
}

/*
 * Convert an absolute document path into repository and
 * repository-relative path.
 */
function getDocumentRepositoryLocation(
  documentPath
) {
  const workspaceRoot =
    getWorkspaceRoot();

  if (!workspaceRoot) {
    return null;
  }

  const relativePath =
    normalizeRelativePath(
      path.relative(
        workspaceRoot,
        documentPath
      )
    );

  const parts =
    relativePath.split("/");

  if (parts.length < 2) {
    return null;
  }

  const repository =
    parts.shift();

  const repositoryRelativePath =
    parts.join("/");

  if (
    !repository ||
    !repositoryRelativePath
  ) {
    return null;
  }

  return {
    repository,
    relativePath:
      repositoryRelativePath,
  };
}

/*
 * Normalize paths for VS Code glob matching.
 */
function normalizeRelativePath(
  value
) {
  return String(value)
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

/*
 * Clone a settings object.
 */
function cloneObject(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return {};
  }

  return {
    ...value,
  };
}

/*
 * Compare settings objects.
 */
function objectsEqual(
  first,
  second
) {
  return (
    JSON.stringify(
      sortObject(first)
    ) ===
    JSON.stringify(
      sortObject(second)
    )
  );
}

/*
 * Sort object keys for stable comparisons.
 */
function sortObject(value) {
  return Object.fromEntries(
    Object.entries(
      value || {}
    ).sort(
      (
        [firstKey],
        [secondKey]
      ) =>
        firstKey.localeCompare(
          secondKey
        )
    )
  );
}

/*
 * Update status-bar display.
 */
function updateStatusBar({
  error = null,
} = {}) {
  if (!statusBarItem) {
    return;
  }

  if (error) {
    statusBarItem.text =
      "$(error) Permissions";

    statusBarItem.tooltip =
      `Permission error: ${error}`;

    statusBarItem.show();

    return;
  }

  statusBarItem.text =
    `$(shield) Permissions: ${lastStatus.readOnlyItems} RO / ${lastStatus.hiddenItems} hidden`;

  statusBarItem.tooltip =
    [
      `Repositories: ${lastStatus.repositories}`,
      `Read-only items: ${lastStatus.readOnlyItems}`,
      `Hidden items: ${lastStatus.hiddenItems}`,
      `Last refresh: ${
        lastStatus.lastRefresh ||
        "Never"
      }`,
    ].join("\n");

  statusBarItem.show();
}

/*
 * Display permission status.
 */
function showCurrentStatus() {
  if (lastStatus.lastError) {
    vscode.window.showErrorMessage(
      `Permission Manager: ${lastStatus.lastError}`
    );

    return;
  }

  vscode.window.showInformationMessage(
    [
      `Repositories: ${lastStatus.repositories}.`,
      `Read-only: ${lastStatus.readOnlyItems}.`,
      `Hidden: ${lastStatus.hiddenItems}.`,
      `Last refresh: ${
        lastStatus.lastRefresh
          ? new Date(
              lastStatus.lastRefresh
            ).toLocaleString()
          : "Never"
      }.`,
    ].join(" ")
  );
}

module.exports = {
  activate,
  deactivate,
};