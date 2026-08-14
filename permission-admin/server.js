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

// const USERS = {
//   harsh: {
//     username: "harsh",
//     label: "Harsh",
//   },
//   ravi: {
//     username: "ravi",
//     label: "Ravi",
//   },
//   tanisha: {
//     username: "tanisha",
//     label: "Tanisha",
//   },
// };

let USERS = {};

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

const USERS_FILE = path.join(
  DATA_ROOT,
  "users.json"
);

const PROVISIONER_URL =
  process.env.PROVISIONER_URL ||
  "http://provisioner:5000";

const PROVISIONER_TOKEN =
  process.env.PROVISIONER_TOKEN ||
  "";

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

function convertUsersToLookup(users) {
  const lookup = {};

  for (const user of users) {
    lookup[user.username] = {
      ...user,

      /*
       * Preserve compatibility with the existing UI,
       * which expects a label field.
       */
      label:
        user.displayName ||
        user.username,
    };
  }

  return lookup;
}

async function readUsersDocument() {
  try {
    const raw =
      await fs.readFile(
        USERS_FILE,
        "utf8"
      );

    const parsed =
      JSON.parse(raw);

    const users =
      Array.isArray(parsed.users)
        ? parsed.users
        : [];

    USERS =
      convertUsersToLookup(users);

    return {
      users,
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      const emptyDocument = {
        users: [],
      };

      await writeUsersDocument(
        emptyDocument
      );

      return emptyDocument;
    }

    if (
      error instanceof SyntaxError
    ) {
      throw new Error(
        "users.json contains invalid JSON."
      );
    }

    throw error;
  }
}

async function writeUsersDocument(
  document
) {
  await fs.mkdir(
    DATA_ROOT,
    {
      recursive: true,
    }
  );

  const temporaryFile =
    `${USERS_FILE}.tmp`;

  await fs.writeFile(
    temporaryFile,
    `${JSON.stringify(
      document,
      null,
      2
    )}\n`,
    "utf8"
  );

  await fs.rename(
    temporaryFile,
    USERS_FILE
  );

  USERS =
    convertUsersToLookup(
      document.users
    );

  return document;
}

function validateNewUsername(
  username
) {
  if (
    typeof username !== "string" ||
    !/^[a-z][a-z0-9_-]{2,31}$/.test(
      username
    )
  ) {
    throw new Error(
      "Username must start with a lowercase letter and contain only lowercase letters, numbers, underscores or hyphens."
    );
  }
}

function validateDisplayName(
  displayName
) {
  if (
    typeof displayName !== "string" ||
    displayName.trim().length < 2 ||
    displayName.trim().length > 80
  ) {
    throw new Error(
      "Display name must contain between 2 and 80 characters."
    );
  }
}

function validateUserPassword(
  password
) {
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 200
  ) {
    throw new Error(
      "Password must contain at least 8 characters."
    );
  }
}

function getNextUid(users) {
  const highestUid =
    users.reduce(
      (highest, user) =>
        Math.max(
          highest,
          Number(user.uid) || 1000
        ),
      1000
    );

  return highestUid + 1;
}

function getNextPort(users) {
  const highestPort =
    users.reduce(
      (highest, user) =>
        Math.max(
          highest,
          Number(user.hostPort) ||
            8085
        ),
      8085
    );

  return highestPort + 1;
}

async function callProvisioner({
  apiPath,
  method = "GET",
  body = null,
}) {
  if (!PROVISIONER_TOKEN) {
    throw new Error(
      "PROVISIONER_TOKEN is not configured."
    );
  }

  const response =
    await fetch(
      `${PROVISIONER_URL}${apiPath}`,
      {
        method,

        headers: {
          Authorization:
            `Bearer ${PROVISIONER_TOKEN}`,

          ...(body
            ? {
                "Content-Type":
                  "application/json",
              }
            : {}),
        },

        body:
          body
            ? JSON.stringify(body)
            : undefined,
      }
    );

  const text =
    await response.text();

  let data = null;

  if (text.trim()) {
    try {
      data =
        JSON.parse(text);
    } catch {
      data = {
        message: text,
      };
    }
  }

  if (!response.ok) {
    throw new Error(
      data?.error ||
      data?.message ||
      `Provisioner returned HTTP ${response.status}.`
    );
  }

  return data;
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
  async (req, res) => {
    try {
      const document =
        await readUsersDocument();

      const users =
        document.users.map(
          (user) => ({
            value:
              user.username,

            label:
              user.displayName ||
              user.username,

            username:
              user.username,

            displayName:
              user.displayName,

            uid:
              user.uid,

            gid:
              user.gid,

            hostPort:
              user.hostPort,

            containerName:
              user.containerName,

            workspacePath:
              user.workspacePath,

            status:
              user.status,

            managedDynamically:
              Boolean(
                user.managedDynamically
              ),
          })
        );

      res.json({
        users,
      });
    } catch (error) {
      console.error(
        "Unable to load users:",
        error
      );

      res.status(500).json({
        message:
          "Unable to load users.",
        error:
          error.message,
      });
    }
  }
);

app.post(
  "/api/users",
  async (req, res) => {
    try {
      const {
        username,
        displayName,
        password,
      } = req.body;

      validateNewUsername(
        username
      );

      validateDisplayName(
        displayName
      );

      validateUserPassword(
        password
      );

      const document =
        await readUsersDocument();

      const existingUser =
        document.users.find(
          (user) =>
            user.username ===
            username
        );

      if (existingUser) {
        return res
          .status(409)
          .json({
            message:
              "A user with this username already exists.",
          });
      }

      const uid =
        getNextUid(
          document.users
        );

      const gid = uid;

      /*
       * This produces:
       * 8086, 8087, 8088, 8089...
       */
      const hostPort =
        getNextPort(
          document.users
        );

      const provisioned =
        await callProvisioner({
          method: "POST",

          apiPath:
            "/api/users",

          body: {
            username,
            displayName:
              displayName.trim(),
            password,
            uid,
            gid,
            hostPort,
          },
        });

      const provisionedUser =
        provisioned.user;

      const userRecord = {
        username,

        displayName:
          displayName.trim(),

        uid,
        gid,
        hostPort,

        containerName:
          provisionedUser
            .containerName,

        containerId:
          provisionedUser
            .containerId,

        workspacePath:
          `/workspaces/${username}`,

        url:
          provisionedUser.url,

        status:
          provisionedUser.status ||
          "running",

        managedDynamically:
          true,

        createdAt:
          provisionedUser.createdAt ||
          new Date().toISOString(),
      };

      document.users.push(
        userRecord
      );

      await writeUsersDocument(
        document
      );

      res.status(201).json({
        message:
          "User created successfully.",

        user:
          userRecord,
      });
    } catch (error) {
      console.error(
        "User creation failed:",
        error
      );

      const message =
        error instanceof Error
          ? error.message
          : String(error);

      const statusCode =
        message.includes(
          "already exists"
        )
          ? 409
          : message.includes(
                "must"
              ) ||
              message.includes(
                "Invalid"
              )
            ? 400
            : 500;

      res.status(statusCode).json({
        message:
          "User creation failed.",
        error:
          message,
      });
    }
  }
);


app.post(
  "/api/users/:username/upgrade",
  async (req, res) => {
    try {
      const username =
        String(
          req.params.username || ""
        ).trim();

      validateNewUsername(username);

      const document =
        await readUsersDocument();

      const userExists =
        document.users.some(
          (user) =>
            user.username === username
        );

      if (!userExists) {
        return res.status(404).json({
          message:
            "User does not exist.",
        });
      }

      const result =
        await callProvisioner({
          method: "POST",

          apiPath:
            `/api/users/${encodeURIComponent(
              username
            )}/upgrade`,
        });

      res.json(result);
    } catch (error) {
      console.error(
        "Unable to upgrade user:",
        error
      );

      res.status(500).json({
        message:
          "Unable to upgrade user.",

        error:
          error.message,
      });
    }
  }
);


app.post(
  "/api/users/upgrade-selected",
  async (req, res) => {
    try {
      const users =
        req.body?.users;

      if (
        !Array.isArray(users) ||
        users.length === 0
      ) {
        return res.status(400).json({
          message:
            "Select at least one user.",
        });
      }

      if (users.length > 100) {
        return res.status(400).json({
          message:
            "A maximum of 100 users can be upgraded at once.",
        });
      }

      const document =
        await readUsersDocument();

      const existingUsernames =
        new Set(
          document.users.map(
            (user) =>
              user.username
          )
        );

      const cleanUsers = [
        ...new Set(
          users.map(
            (username) =>
              String(username).trim()
          )
        ),
      ];

      for (
        const username of cleanUsers
      ) {
        validateNewUsername(
          username
        );

        if (
          !existingUsernames.has(
            username
          )
        ) {
          return res.status(400).json({
            message:
              `Unknown user: ${username}`,
          });
        }
      }

      const result =
        await callProvisioner({
          method: "POST",

          apiPath:
            "/api/users/upgrade-selected",

          body: {
            users:
              cleanUsers,
          },
        });

      res.json(result);
    } catch (error) {
      console.error(
        "Unable to upgrade selected users:",
        error
      );

      res.status(500).json({
        message:
          "Unable to upgrade selected users.",

        error:
          error.message,
      });
    }
  }
);


app.post(
  "/api/users/upgrade-all",
  async (req, res) => {
    try {
      const result =
        await callProvisioner({
          method: "POST",

          apiPath:
            "/api/users/upgrade-all",
        });

      res.json(result);
    } catch (error) {
      console.error(
        "Unable to upgrade all users:",
        error
      );

      res.status(500).json({
        message:
          "Unable to upgrade all users.",

        error:
          error.message,
      });
    }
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

app.get(
  "/api/users/upgrade-status",
  async (req, res) => {
    try {
      const result =
        await callProvisioner({
          apiPath:
            "/api/users/upgrade-status",
        });

      res.json(result);
    } catch (error) {
      console.error(
        "Unable to load user upgrade status:",
        error
      );

      res.status(500).json({
        message:
          "Unable to load user upgrade status.",

        error:
          error instanceof Error
            ? error.message
            : String(error),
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
    
    await readUsersDocument();
    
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