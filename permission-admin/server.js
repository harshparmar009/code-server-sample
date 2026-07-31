import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const app = express();

const PORT = 4000;

const PROJECT_ROOT =
  "/home/coder/project/project_corona_tracker";

const USERS = {
  harsh: {
    username: "harsh",
    label: "Harsh",
  },
};

const PERMISSION_TO_ACL = {
  rw: "rwX",
  ro: "r-X",
  none: "---",
};

const EXCLUDED_NAMES = new Set([
  ".git",
  "node_modules",
  "build",
  "dist",
  "coverage",
]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json());

app.use(
  express.static(path.join(__dirname, "public"))
);

/**
 * Make sure the requested path remains inside PROJECT_ROOT.
 */
function resolveSafePath(relativePath) {
  const projectRoot = path.resolve(PROJECT_ROOT);

  const targetPath = path.resolve(
    PROJECT_ROOT,
    relativePath
  );

  if (
    targetPath !== projectRoot &&
    !targetPath.startsWith(
      `${projectRoot}${path.sep}`
    )
  ) {
    throw new Error("Invalid project path.");
  }

  return targetPath;
}

/**
 * Recursively collect files and folders.
 */
async function collectProjectItems() {
  const items = [];

  async function walk(currentDirectory) {
    const entries = await fs.readdir(
      currentDirectory,
      {
        withFileTypes: true,
      }
    );

    for (const entry of entries) {
      if (EXCLUDED_NAMES.has(entry.name)) {
        continue;
      }

      const absolutePath = path.join(
        currentDirectory,
        entry.name
      );

      const relativePath = path.relative(
        PROJECT_ROOT,
        absolutePath
      );

      const type = entry.isDirectory()
        ? "folder"
        : "file";

      items.push({
        path: relativePath,
        type,
      });

      if (entry.isDirectory()) {
        await walk(absolutePath);
      }
    }
  }

  await walk(PROJECT_ROOT);

  return items.sort((first, second) => {
    const firstParts = first.path.split(path.sep);
    const secondParts = second.path.split(path.sep);

    if (firstParts.length !== secondParts.length) {
      return firstParts.length - secondParts.length;
    }

    if (first.type !== second.type) {
      return first.type === "folder" ? -1 : 1;
    }

    return first.path.localeCompare(second.path);
  });
}

/**
 * Read the explicit ACL permission for a user.
 */
async function getUserPermission(
  targetPath,
  username
) {
  const { stdout } = await execFileAsync(
    "getfacl",
    ["-cp", targetPath]
  );

  const lines = stdout.split("\n");

  const aclLine = lines.find((line) =>
    line.startsWith(`user:${username}:`)
  );

  if (!aclLine) {
    return "none";
  }

  /*
   * Possible values:
   *
   * user:harsh:rwx
   *
   * or:
   *
   * user:harsh:rwx        #effective:r-x
   */
  const effectiveMatch = aclLine.match(
    /#effective:([rwx-]{3})/
  );

  let aclPermission;

  if (effectiveMatch) {
    aclPermission = effectiveMatch[1];
  } else {
    const permissionMatch = aclLine.match(
      /^user:[^:]+:([rwx-]{3})/
    );

    aclPermission =
      permissionMatch?.[1] || "---";
  }

  const canRead = aclPermission.includes("r");
  const canWrite = aclPermission.includes("w");

  if (canRead && canWrite) {
    return "rw";
  }

  if (canRead) {
    return "ro";
  }

  return "none";
}

/**
 * Return all directories under the selected folder.
 *
 * Default ACL entries can only be applied to directories.
 */
async function collectDirectories(rootDirectory) {
  const directories = [rootDirectory];

  async function walk(currentDirectory) {
    const entries = await fs.readdir(
      currentDirectory,
      {
        withFileTypes: true,
      }
    );

    for (const entry of entries) {
      if (
        !entry.isDirectory() ||
        EXCLUDED_NAMES.has(entry.name)
      ) {
        continue;
      }

      const directoryPath = path.join(
        currentDirectory,
        entry.name
      );

      directories.push(directoryPath);

      await walk(directoryPath);
    }
  }

  await walk(rootDirectory);

  return directories;
}

/**
 * Apply the selected ACL permission.
 */
async function applyPermission({
  username,
  targetPath,
  permission,
}) {
  const aclPermission =
    PERMISSION_TO_ACL[permission];

  if (!aclPermission) {
    throw new Error("Invalid permission.");
  }

  const stats = await fs.stat(targetPath);

  if (stats.isDirectory()) {
    // Apply permission recursively to existing content.
    await execFileAsync("setfacl", [
      "-R",
      "-m",
      `u:${username}:${aclPermission}`,
      targetPath,
    ]);

    /*
     * Apply default ACL to every directory.
     * New files and folders will inherit the permission.
     */
    const directories =
      await collectDirectories(targetPath);

    for (const directory of directories) {
      await execFileAsync("setfacl", [
        "-d",
        "-m",
        `u:${username}:${aclPermission}`,
        directory,
      ]);
    }
  } else {
    // A single file does not support default ACL.
    await execFileAsync("setfacl", [
      "-m",
      `u:${username}:${aclPermission}`,
      targetPath,
    ]);
  }
}

/**
 * Health check.
 */
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    port: PORT,
    projectRoot: PROJECT_ROOT,
  });
});

/**
 * Return configured users.
 */
app.get("/api/users", (req, res) => {
  const users = Object.entries(USERS).map(
    ([value, user]) => ({
      value,
      label: user.label,
    })
  );

  res.json({ users });
});

/**
 * Return files, folders and current permissions.
 */
app.get("/api/permissions", async (req, res) => {
  try {
    const userKey = req.query.user;

    if (!userKey || !USERS[userKey]) {
      return res.status(400).json({
        message: "Invalid user.",
      });
    }

    const username = USERS[userKey].username;

    const projectItems =
      await collectProjectItems();

    const items = [];

    /*
     * Read sequentially rather than running hundreds of
     * getfacl commands at the same time.
     */
    for (const item of projectItems) {
      const targetPath = resolveSafePath(
        item.path
      );

      const permission =
        await getUserPermission(
          targetPath,
          username
        );

      items.push({
        ...item,
        permission,
      });
    }

    res.json({
      user: userKey,
      items,
    });
  } catch (error) {
    console.error(
      "Unable to load permissions:",
      error
    );

    res.status(500).json({
      message: "Unable to load permissions.",
      error: error.message,
    });
  }
});

/**
 * Change permission for one file or folder.
 */
app.post("/api/permissions", async (req, res) => {
  try {
    const {
      username,
      targetPath,
      permission,
    } = req.body;

    if (!USERS[username]) {
      return res.status(400).json({
        message: "Invalid user.",
      });
    }

    if (
      typeof targetPath !== "string" ||
      targetPath.trim() === ""
    ) {
      return res.status(400).json({
        message:
          "A file or folder path is required.",
      });
    }

    if (!PERMISSION_TO_ACL[permission]) {
      return res.status(400).json({
        message: "Invalid permission.",
      });
    }

    const absolutePath = resolveSafePath(
      targetPath.trim()
    );

    await fs.access(absolutePath);

    const linuxUsername =
      USERS[username].username;

    await applyPermission({
      username: linuxUsername,
      targetPath: absolutePath,
      permission,
    });

    /*
     * Read the ACL again so the server returns
     * the permission confirmed by Linux.
     */
    const confirmedPermission =
      await getUserPermission(
        absolutePath,
        linuxUsername
      );

    res.json({
      message:
        "Permission changed successfully.",
      username,
      targetPath,
      permission: confirmedPermission,
    });
  } catch (error) {
    console.error(
      "Permission change failed:",
      error
    );

    if (error.code === "ENOENT") {
      return res.status(404).json({
        message:
          "The selected file or folder does not exist.",
      });
    }

    res.status(500).json({
      message: "Permission change failed.",
      error: error.message,
    });
  }
});

/*
 * Do not add app.get("*") here.
 * It may crash with Express 5 because wildcard
 * route syntax changed.
 */

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `Permission Admin UI running on port ${PORT}`
  );

  console.log(
    `Project root: ${PROJECT_ROOT}`
  );
});