import express from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const app = express();

const PORT = 4000;

/*
 * Every cloned repository must be located directly under:
 *
 * /workspace/project_corona_tracker
 * /workspace/uptime-monitor
 * /workspace/ares-portolio
 */
const WORKSPACES_ROOT = "/workspaces";

const USERS = {
  harsh: {
    username: "harsh",
    label: "Harsh",
  },
  ravi: {
    username: "ravi",
    label: "Ravi",
  },
  tanisha: {
    username: "tanisha",
    label: "Tanisha",
  },
};

const VALID_PERMISSIONS = new Set([
  "rw",
  "ro",
  "none",
]);

const EXCLUDED_NAMES = new Set([
  ".git",
  "node_modules",
  "build",
  "dist",
  "coverage",
]);

const __filename =
  fileURLToPath(import.meta.url);

const __dirname =
  path.dirname(__filename);

/*
 * Permission JSON files will be stored here:
 *
 * /permission-admin/data/permissions/
 *   uptime-monitor/
 *     harsh.json
 */
const DATA_ROOT = path.join(
  __dirname,
  "data"
);

const PERMISSIONS_ROOT = path.join(
  DATA_ROOT,
  "permissions"
);

app.use(express.json());

app.use(
  express.static(
    path.join(
      __dirname,
      "public"
    )
  )
);

/*
 * Repository and user names are restricted so they
 * cannot be used for path traversal.
 */
function validateSimpleName(
  value,
  label
) {
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    !/^[a-zA-Z0-9._-]+$/.test(
      value
    )
  ) {
    throw new Error(
      `Invalid ${label}.`
    );
  }
}

function validateRepositoryName(
  repository
) {
  validateSimpleName(
    repository,
    "repository name"
  );
}

function validateUserKey(user) {
  validateSimpleName(
    user,
    "user"
  );

  if (!USERS[user]) {
    throw new Error(
      "Invalid user."
    );
  }
}

/*
 * Convert Windows-style separators to forward slashes.
 *
 * Permission JSON paths always use:
 *
 * src/index.js
 *
 * rather than:
 *
 * src\index.js
 */
function normalizeRelativePath(
  relativePath
) {
  return String(relativePath)
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
}

/*
 * Safely return the absolute repository path.
 */
function getUserWorkspaceRoot(user) {
  validateUserKey(user);

  const workspacesRoot =
    path.resolve(
      WORKSPACES_ROOT
    );

  const userWorkspaceRoot =
    path.resolve(
      WORKSPACES_ROOT,
      user
    );

  if (
    userWorkspaceRoot ===
      workspacesRoot ||
    !userWorkspaceRoot.startsWith(
      `${workspacesRoot}${path.sep}`
    )
  ) {
    throw new Error(
      "Invalid user workspace path."
    );
  }

  return userWorkspaceRoot;
}

function getRepositoryRoot(
  repository,
  user
) {
  validateRepositoryName(
    repository
  );

  validateUserKey(user);

  const userWorkspaceRoot =
    getUserWorkspaceRoot(user);

  const repositoryRoot =
    path.resolve(
      userWorkspaceRoot,
      repository
    );

  if (
    repositoryRoot ===
      userWorkspaceRoot ||
    !repositoryRoot.startsWith(
      `${userWorkspaceRoot}${path.sep}`
    )
  ) {
    throw new Error(
      "Invalid repository path."
    );
  }

  return repositoryRoot;
}
/*
 * Safely resolve one item inside a repository.
 */
function resolveSafePath(
  repositoryRoot,
  relativePath
) {
  const resolvedRoot =
    path.resolve(
      repositoryRoot
    );

  const targetPath =
    path.resolve(
      resolvedRoot,
      relativePath
    );

  if (
    targetPath !== resolvedRoot &&
    !targetPath.startsWith(
      `${resolvedRoot}${path.sep}`
    )
  ) {
    throw new Error(
      "Invalid project path."
    );
  }

  return targetPath;
}

/*
 * Check whether a directory is a cloned Git repository.
 */
async function isGitRepository(
  repositoryRoot
) {
  const gitPath = path.join(
    repositoryRoot,
    ".git"
  );

  try {
    const stats =
      await fs.stat(gitPath);

    return stats.isDirectory();
  } catch {
    return false;
  }
}

/*
 * Return all Git repositories directly inside /workspace.
 */
async function listRepositories(
  user
) {
  const userWorkspaceRoot =
    getUserWorkspaceRoot(user);

  const entries =
    await fs.readdir(
      userWorkspaceRoot,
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

    const repositoryRoot =
      getRepositoryRoot(
        entry.name,
        user
      );

    if (
      !(await isGitRepository(
        repositoryRoot
      ))
    ) {
      continue;
    }

    repositories.push({
      name: entry.name,
    });
  }

  return repositories.sort(
    (first, second) =>
      first.name.localeCompare(
        second.name
      )
  );
}

/*
 * Recursively collect repository files and folders.
 */
async function collectProjectItems(
  repositoryRoot
) {
  const items = [];

  async function walk(
    currentDirectory
  ) {
    const entries =
      await fs.readdir(
        currentDirectory,
        {
          withFileTypes: true,
        }
      );

    for (const entry of entries) {
      if (
        EXCLUDED_NAMES.has(
          entry.name
        )
      ) {
        continue;
      }

      const absolutePath =
        path.join(
          currentDirectory,
          entry.name
        );

      const relativePath =
        normalizeRelativePath(
          path.relative(
            repositoryRoot,
            absolutePath
          )
        );

      const type =
        entry.isDirectory()
          ? "folder"
          : "file";

      items.push({
        path: relativePath,
        type,
      });

      if (entry.isDirectory()) {
        await walk(
          absolutePath
        );
      }
    }
  }

  await walk(repositoryRoot);

  return items.sort(
    (first, second) => {
      const firstParts =
        first.path.split("/");

      const secondParts =
        second.path.split("/");

      /*
       * Parent folders appear before their children.
       */
      if (
        firstParts.length !==
        secondParts.length
      ) {
        return (
          firstParts.length -
          secondParts.length
        );
      }

      /*
       * Folders appear before files.
       */
      if (
        first.type !==
        second.type
      ) {
        return (
          first.type === "folder"
            ? -1
            : 1
        );
      }

      return first.path.localeCompare(
        second.path
      );
    }
  );
}

/*
 * Return the JSON permission-file path.
 *
 * Example:
 *
 * /permission-admin/data/permissions/
 *   uptime-monitor/
 *     harsh.json
 */
function getPermissionFilePath({
  repository,
  user,
}) {
  validateRepositoryName(
    repository
  );

  validateUserKey(user);

  return path.join(
    PERMISSIONS_ROOT,
    repository,
    `${user}.json`
  );
}

/*
 * Return a new permission document when no saved file
 * exists yet.
 *
 * Missing entries are treated as rw so the copied V1
 * repositories remain usable until Admin restricts them.
 */
function createEmptyPermissionDocument({
  repository,
  user,
}) {
  return {
    repository,
    user,
    permissions: {},
    savedAt: null,
  };
}

/*
 * Read saved JSON permissions.
 */
async function readPermissionDocument({
  repository,
  user,
}) {
  const permissionFile =
    getPermissionFilePath({
      repository,
      user,
    });

  try {
    const raw =
      await fs.readFile(
        permissionFile,
        "utf8"
      );

    const parsed =
      JSON.parse(raw);

    const permissions = {};

    if (
      parsed.permissions &&
      typeof parsed.permissions ===
        "object" &&
      !Array.isArray(
        parsed.permissions
      )
    ) {
      for (
        const [
          itemPath,
          permission,
        ] of Object.entries(
          parsed.permissions
        )
      ) {
        const normalizedPath =
          normalizeRelativePath(
            itemPath
          );

        if (
          normalizedPath &&
          VALID_PERMISSIONS.has(
            permission
          )
        ) {
          permissions[
            normalizedPath
          ] = permission;
        }
      }
    }

    return {
      repository,
      user,
      permissions,
      savedAt:
        typeof parsed.savedAt ===
        "string"
          ? parsed.savedAt
          : null,
    };
  } catch (error) {
    if (
      error.code === "ENOENT"
    ) {
      return (
        createEmptyPermissionDocument({
          repository,
          user,
        })
      );
    }

    if (
      error instanceof
      SyntaxError
    ) {
      throw new Error(
        `Permission file for "${user}" and "${repository}" contains invalid JSON.`
      );
    }

    throw error;
  }
}

/*
 * Save permissions atomically.
 *
 * A temporary file is created and then renamed so an
 * interrupted write does not leave broken JSON.
 */
async function writePermissionDocument({
  repository,
  user,
  permissions,
}) {
  const permissionFile =
    getPermissionFilePath({
      repository,
      user,
    });

  const permissionDirectory =
    path.dirname(
      permissionFile
    );

  await fs.mkdir(
    permissionDirectory,
    {
      recursive: true,
    }
  );

  const cleanPermissions = {};

  for (
    const [
      itemPath,
      permission,
    ] of Object.entries(
      permissions
    )
  ) {
    const normalizedPath =
      normalizeRelativePath(
        itemPath
      );

    if (
      normalizedPath &&
      VALID_PERMISSIONS.has(
        permission
      )
    ) {
      cleanPermissions[
        normalizedPath
      ] = permission;
    }
  }

  const document = {
    repository,
    user,
    permissions:
      cleanPermissions,
    savedAt:
      new Date().toISOString(),
  };

  const temporaryFile =
    `${permissionFile}.tmp`;

  await fs.writeFile(
    temporaryFile,
    JSON.stringify(
      document,
      null,
      2
    ),
    "utf8"
  );

  await fs.rename(
    temporaryFile,
    permissionFile
  );

  return document;
}

/*
 * Resolve the displayed permission for an item.
 *
 * Unsaved items default to rw so users can continue
 * cloning, editing, committing and pushing as before.
 */
function getSavedPermission(
  permissionDocument,
  itemPath
) {
  const normalizedPath =
    normalizeRelativePath(
      itemPath
    );

  const savedPermission =
    permissionDocument
      .permissions[
        normalizedPath
      ];

  return VALID_PERMISSIONS.has(
    savedPermission
  )
    ? savedPermission
    : "rw";
}

/*
 * Apply one permission choice to the JSON map.
 *
 * When the selected item is a folder, every existing
 * child file and subfolder receives the same permission.
 *
 * Individual children can still be overridden afterward.
 */
function applyPermissionToMap({
  items,
  permissions,
  targetPath,
  permission,
}) {
  const normalizedTarget =
    normalizeRelativePath(
      targetPath
    );

  const targetItem =
    items.find(
      (item) =>
        item.path ===
        normalizedTarget
    );

  if (!targetItem) {
    throw new Error(
      "The selected file or folder does not exist."
    );
  }

  const updatedPermissions = {
    ...permissions,
  };

  updatedPermissions[
    normalizedTarget
  ] = permission;

  if (
    targetItem.type ===
    "folder"
  ) {
    const childPrefix =
      `${normalizedTarget}/`;

    for (const item of items) {
      if (
        item.path.startsWith(
          childPrefix
        )
      ) {
        updatedPermissions[
          item.path
        ] = permission;
      }
    }
  }

  return updatedPermissions;
}

/*
 * Health check.
 */
app.get(
  "/api/health",
  (req, res) => {
    res.json({
      status: "ok",
      port: PORT,
      architecture:
        "json-permissions",
      workspaceRoot:
        WORKSPACES_ROOT,
      permissionsRoot:
        PERMISSIONS_ROOT,
    });
  }
);

/*
 * Return configured users.
 */
app.get(
  "/api/users",
  (req, res) => {
    const users =
      Object.entries(
        USERS
      ).map(
        ([value, user]) => ({
          value,
          label:
            user.label,
        })
      );

    res.json({
      users,
    });
  }
);

/*
 * Return all Git repositories inside /workspace.
 */
app.get(
  "/api/repositories",
  async (req, res) => {
    try {
      const user =
        req.query.user;

      validateUserKey(user);

      const repositories =
        await listRepositories(
          user
        );

      res.json({
        user,
        repositories,
      });
    } catch (error) {
      console.error(
        "Unable to list repositories:",
        error
      );

      res.status(400).json({
        message:
          "Unable to list repositories.",
        error:
          error.message,
      });
    }
  }
);

/*
 * Return repository items together with JSON permissions.
 *
 * Example:
 *
 * GET /api/permissions
 *   ?repository=uptime-monitor
 *   &user=harsh
 */
app.get(
  "/api/permissions",
  async (req, res) => {
    try {
      const repository =
        req.query.repository;

      const user =
        req.query.user;

      validateRepositoryName(
        repository
      );

      validateUserKey(user);

      const repositoryRoot =
        getRepositoryRoot(
          repository,
          user
        );

      if (
        !(await isGitRepository(
          repositoryRoot
        ))
      ) {
        return res
          .status(404)
          .json({
            message:
              "Repository does not exist.",
          });
      }

      const items =
        await collectProjectItems(
          repositoryRoot
        );

      const permissionDocument =
        await readPermissionDocument({
          repository,
          user,
        });

      const itemsWithPermissions =
        items.map((item) => ({
          ...item,
          permission:
            getSavedPermission(
              permissionDocument,
              item.path
            ),
        }));

      res.json({
        repository,
        user,
        savedAt:
          permissionDocument
            .savedAt,
        items:
          itemsWithPermissions,
      });
    } catch (error) {
      console.error(
        "Unable to load permissions:",
        error
      );

      const statusCode =
        error.message.includes(
          "Invalid"
        )
          ? 400
          : 500;

      res
        .status(statusCode)
        .json({
          message:
            "Unable to load permissions.",
          error:
            error.message,
        });
    }
  }
);

/*
 * Return only the raw JSON permission map.
 *
 * The code-server extension will use this endpoint later.
 *
 * Example:
 *
 * GET /api/permission-config
 *   ?repository=uptime-monitor
 *   &user=harsh
 */
app.get(
  "/api/permission-config",
  async (req, res) => {
    try {
      const repository =
        req.query.repository;

      const user =
        req.query.user;

      validateRepositoryName(
        repository
      );

      validateUserKey(user);

      const repositoryRoot =
        getRepositoryRoot(
          repository,
          user
        );

      if (
        !(await isGitRepository(
          repositoryRoot
        ))
      ) {
        return res
          .status(404)
          .json({
            message:
              "Repository does not exist.",
          });
      }

      const document =
        await readPermissionDocument({
          repository,
          user,
        });

      res.json({
        ...document,

        /*
         * Missing entries are considered rw.
         */
        defaultPermission:
          "rw",
      });
    } catch (error) {
      console.error(
        "Unable to load permission configuration:",
        error
      );

      res.status(400).json({
        message:
          "Unable to load permission configuration.",
        error:
          error.message,
      });
    }
  }
);

/*
 * Save one permission selection to JSON.
 *
 * Request body:
 *
 * {
 *   "repository": "uptime-monitor",
 *   "username": "harsh",
 *   "targetPath": "src",
 *   "permission": "ro"
 * }
 */
app.post(
  "/api/permissions",
  async (req, res) => {
    try {
      const {
        repository,
        username,
        targetPath,
        permission,
      } = req.body;

      validateRepositoryName(
        repository
      );

      validateUserKey(
        username
      );

      if (
        typeof targetPath !==
          "string" ||
        targetPath.trim() ===
          ""
      ) {
        return res
          .status(400)
          .json({
            message:
              "A file or folder path is required.",
          });
      }

      if (
        !VALID_PERMISSIONS.has(
          permission
        )
      ) {
        return res
          .status(400)
          .json({
            message:
              "Invalid permission.",
          });
      }

      const repositoryRoot =
        getRepositoryRoot(
          repository,
          username
        );

      if (
        !(await isGitRepository(
          repositoryRoot
        ))
      ) {
        return res
          .status(404)
          .json({
            message:
              "Repository does not exist.",
          });
      }

      const normalizedTargetPath =
        normalizeRelativePath(
          targetPath
        );

      const absolutePath =
        resolveSafePath(
          repositoryRoot,
          normalizedTargetPath
        );

      /*
       * Confirm the selected repository item exists.
       */
      await fs.access(
        absolutePath
      );

      const items =
        await collectProjectItems(
          repositoryRoot
        );

      const currentDocument =
        await readPermissionDocument({
          repository,
          user: username,
        });

      const updatedPermissions =
        applyPermissionToMap({
          items,
          permissions:
            currentDocument
              .permissions,
          targetPath:
            normalizedTargetPath,
          permission,
        });

      const savedDocument =
        await writePermissionDocument({
          repository,
          user: username,
          permissions:
            updatedPermissions,
        });

      res.json({
        message:
          "Permission saved successfully.",
        repository,
        username,
        targetPath:
          normalizedTargetPath,
        permission,
        savedAt:
          savedDocument.savedAt,
      });
    } catch (error) {
      console.error(
        "Permission save failed:",
        error
      );

      if (
        error.code === "ENOENT"
      ) {
        return res
          .status(404)
          .json({
            message:
              "The selected repository, file or folder does not exist.",
          });
      }

      const statusCode =
        error.message.includes(
          "Invalid"
        )
          ? 400
          : 500;

      res
        .status(statusCode)
        .json({
          message:
            "Permission save failed.",
          error:
            error.message,
        });
    }
  }
);

app.listen(
  PORT,
  "0.0.0.0",
  async () => {
    await fs.mkdir(
      PERMISSIONS_ROOT,
      {
        recursive: true,
      }
    );

    console.log(
      `Permission Admin UI running on port ${PORT}`
    );

    console.log(
      `Workspaces root: ${WORKSPACES_ROOT}`
    );

    console.log(
      `Permission storage: ${PERMISSIONS_ROOT}`
    );

    console.log(
      "Permission mode: JSON (Linux ACL disabled)"
    );
  }
);