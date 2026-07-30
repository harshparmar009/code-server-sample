import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const app = express();

const PORT = 4000;
const PROJECT_ROOT =
  "/home/coder/project/project_corona_tracker";

const ALLOWED_USERS = ["harsh"];

const ALLOWED_PERMISSIONS = {
  rw: "rwX",
  ro: "r-X",
  none: "---",
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/folders", async (req, res) => {
  try {
    const { stdout } = await execFileAsync("find", [
      PROJECT_ROOT,
      "-type",
      "d",
      "-maxdepth",
      "4",
    ]);

    const folders = stdout
      .split("\n")
      .filter(Boolean)
      .map((folder) =>
        folder.replace(`${PROJECT_ROOT}/`, "")
      )
      .filter((folder) => folder !== PROJECT_ROOT);

    res.json({ folders });
  } catch (error) {
    res.status(500).json({
      message: "Unable to read folders.",
      error: error.message,
    });
  }
});

app.post("/api/permissions", async (req, res) => {
  try {
    const { username, folder, permission } = req.body;

    if (!ALLOWED_USERS.includes(username)) {
      return res.status(400).json({
        message: "Invalid user.",
      });
    }

    if (!ALLOWED_PERMISSIONS[permission]) {
      return res.status(400).json({
        message: "Invalid permission.",
      });
    }

    const targetPath = path.resolve(PROJECT_ROOT, folder);
    const projectPath = path.resolve(PROJECT_ROOT);

    // Prevent paths such as ../../etc
    if (
      targetPath !== projectPath &&
      !targetPath.startsWith(`${projectPath}${path.sep}`)
    ) {
      return res.status(400).json({
        message: "Invalid folder path.",
      });
    }

    const aclPermission = ALLOWED_PERMISSIONS[permission];

    // Change permissions for existing files and folders
    await execFileAsync("setfacl", [
      "-R",
      "-m",
      `u:${username}:${aclPermission}`,
      targetPath,
    ]);

    // Set inherited permissions for future files and folders
    if (permission !== "none") {
      await execFileAsync("setfacl", [
        "-R",
        "-d",
        "-m",
        `u:${username}:${aclPermission}`,
        targetPath,
      ]);
    }

    res.json({
      message: `Permission changed successfully.`,
      username,
      folder,
      permission,
    });
  } catch (error) {
    res.status(500).json({
      message: "Permission change failed.",
      error: error.message,
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Permission Admin UI running on port ${PORT}`);
});