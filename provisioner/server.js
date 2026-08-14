import express from "express";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const app = express();

const PORT = Number(
  process.env.PORT || 5000
);

const WORKSPACES_ROOT =
  process.env.WORKSPACES_ROOT ||
  "/workspaces";

const USER_WORKSPACES_VOLUME =
  process.env.USER_WORKSPACES_VOLUME ||
  "code-server-v5-user-workspaces";
  
const PROVISIONER_TOKEN =
  process.env.PROVISIONER_TOKEN ||
  "";

const DOCKER_SOCKET =
  process.env.DOCKER_SOCKET ||
  "/var/run/docker.sock";

const USER_IMAGE =
  process.env.USER_IMAGE ||
  "code-server-v5-user-base:1.0.3";

const USER_NETWORK =
  process.env.USER_NETWORK ||
  "code-server-v5-permission-network";

const PERMISSION_API_URL =
  process.env.PERMISSION_API_URL ||
  "http://permission-admin:4000";

const USER_PORT_START = Number(
  process.env.USER_PORT_START ||
  8100
);

const USER_PORT_END = Number(
  process.env.USER_PORT_END ||
  8999
);

app.use(
  express.json({
    limit: "100kb",
  })
);

function validateProvisionerToken(
  req,
  res,
  next
) {
  if (!PROVISIONER_TOKEN) {
    return res.status(500).json({
      message:
        "Provisioner token is not configured.",
    });
  }

  const authorization =
    req.headers.authorization || "";

  const expectedAuthorization =
    `Bearer ${PROVISIONER_TOKEN}`;

  if (
    authorization !==
    expectedAuthorization
  ) {
    return res.status(401).json({
      message:
        "Unauthorized provisioner request.",
    });
  }

  next();
}

function validateUsername(username) {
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

function validateDisplayName(displayName) {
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

function validatePassword(password) {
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

function validateNumericId(
  value,
  label
) {
  const parsedValue =
    Number(value);

  if (
    !Number.isInteger(parsedValue) ||
    parsedValue < 1000 ||
    parsedValue > 60000
  ) {
    throw new Error(
      `${label} must be an integer between 1000 and 60000.`
    );
  }

  return parsedValue;
}

function validateHostPort(value) {
  const port = Number(value);

  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535
  ) {
    throw new Error(
      "Host port must be an integer between 1024 and 65535."
    );
  }

  return port;
}

function getContainerName(username) {
  validateUsername(username);

  return `code-user-${username}`;
}

function getSafeWorkspacePath(username) {
  validateUsername(username);

  const root =
    path.resolve(
      WORKSPACES_ROOT
    );

  const workspacePath =
    path.resolve(
      WORKSPACES_ROOT,
      username
    );

  if (
    workspacePath === root ||
    !workspacePath.startsWith(
      `${root}${path.sep}`
    )
  ) {
    throw new Error(
      "Invalid workspace path."
    );
  }

  return workspacePath;
}


async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function requestDockerApi({
  method = "GET",
  apiPath,
  body = null,
}) {
  return new Promise(
    (resolve, reject) => {
      const encodedBody =
        body === null
          ? null
          : JSON.stringify(body);

      const headers = {
        Accept:
          "application/json",
      };

      if (encodedBody !== null) {
        headers["Content-Type"] =
          "application/json";

        headers["Content-Length"] =
          Buffer.byteLength(
            encodedBody
          );
      }

      const request =
        http.request(
          {
            socketPath:
              DOCKER_SOCKET,

            path: apiPath,
            method,
            headers,
          },
          (response) => {
            let responseBody = "";

            response.setEncoding(
              "utf8"
            );

            response.on(
              "data",
              (chunk) => {
                responseBody += chunk;
              }
            );

            response.on(
              "end",
              () => {
                let parsedBody = null;

                if (
                  responseBody.trim()
                ) {
                  try {
                    parsedBody =
                      JSON.parse(
                        responseBody
                      );
                  } catch {
                    parsedBody =
                      responseBody;
                  }
                }

                const statusCode =
                  response.statusCode ||
                  500;

                resolve({
                  statusCode,
                  data: parsedBody,
                });
              }
            );
          }
        );

      request.on(
        "error",
        reject
      );

      if (encodedBody !== null) {
        request.write(
          encodedBody
        );
      }

      request.end();
    }
  );
}

async function ensureDockerRequest({
  method = "GET",
  apiPath,
  body = null,
  validStatusCodes = [
    200,
    201,
    204,
  ],
}) {
  const response =
    await requestDockerApi({
      method,
      apiPath,
      body,
    });

  if (
    !validStatusCodes.includes(
      response.statusCode
    )
  ) {
    const dockerMessage =
      response.data &&
      typeof response.data ===
        "object"
        ? response.data.message
        : response.data;

    throw new Error(
      dockerMessage ||
      `Docker API returned HTTP ${response.statusCode}.`
    );
  }

  return response;
}

async function dockerContainerExists(
  containerName
) {
  const encodedName =
    encodeURIComponent(
      containerName
    );

  const response =
    await requestDockerApi({
      apiPath:
        `/containers/${encodedName}/json`,
    });

  if (response.statusCode === 404) {
    return false;
  }

  if (response.statusCode !== 200) {
    throw new Error(
      `Unable to inspect container "${containerName}".`
    );
  }

  return true;
}

async function inspectDockerContainer(
  containerName
) {
  const encodedName =
    encodeURIComponent(
      containerName
    );

  const response =
    await requestDockerApi({
      apiPath:
        `/containers/${encodedName}/json`,
    });

  if (response.statusCode === 404) {
    throw new Error(
      `Container "${containerName}" does not exist.`
    );
  }

  if (response.statusCode !== 200) {
    throw new Error(
      `Unable to inspect container "${containerName}".`
    );
  }

  return response.data;
}

async function stopDockerContainer(
  containerName
) {
  const encodedName =
    encodeURIComponent(
      containerName
    );

  const response =
    await requestDockerApi({
      method: "POST",

      apiPath:
        `/containers/${encodedName}/stop?t=10`,
    });

  if (
    response.statusCode !== 204 &&
    response.statusCode !== 304
  ) {
    throw new Error(
      `Unable to stop container "${containerName}".`
    );
  }
}

async function removeDockerContainer(
  containerName
) {
  const encodedName =
    encodeURIComponent(
      containerName
    );

  await ensureDockerRequest({
    method: "DELETE",

    apiPath:
      `/containers/${encodedName}?force=true`,

    validStatusCodes: [
      204,
    ],
  });
}

function getEnvironmentValue(
  environment,
  key
) {
  if (!Array.isArray(environment)) {
    return null;
  }

  const prefix = `${key}=`;

  const entry =
    environment.find(
      (value) =>
        typeof value === "string" &&
        value.startsWith(prefix)
    );

  return entry
    ? entry.slice(prefix.length)
    : null;
}

async function ensureUserImageExists() {
  const encodedImage =
    encodeURIComponent(
      USER_IMAGE
    );

  const response =
    await requestDockerApi({
      apiPath:
        `/images/${encodedImage}/json`,
    });

  if (response.statusCode === 404) {
    throw new Error(
      `Required user image "${USER_IMAGE}" does not exist. Build it before creating users.`
    );
  }

  if (response.statusCode !== 200) {
    throw new Error(
      "Unable to inspect the reusable user image."
    );
  }
}

async function listDockerContainers() {
  const response =
    await ensureDockerRequest({
      apiPath:
        "/containers/json?all=1",
    });

  return Array.isArray(
    response.data
  )
    ? response.data
    : [];
}

function getUsedHostPorts(
  containers
) {
  const usedPorts =
    new Set();

  for (
    const container of containers
  ) {
    const ports =
      Array.isArray(
        container.Ports
      )
        ? container.Ports
        : [];

    for (const port of ports) {
      if (
        Number.isInteger(
          port.PublicPort
        )
      ) {
        usedPorts.add(
          port.PublicPort
        );
      }
    }
  }

  return usedPorts;
}

async function ensureHostPortAvailable(
  hostPort
) {
  const containers =
    await listDockerContainers();

  const usedPorts =
    getUsedHostPorts(containers);

  if (usedPorts.has(hostPort)) {
    throw new Error(
      `Host port ${hostPort} is already in use.`
    );
  }
}

async function findAvailableHostPort() {
  const containers =
    await listDockerContainers();

  const usedPorts =
    getUsedHostPorts(
      containers
    );

  for (
    let port = USER_PORT_START;
    port <= USER_PORT_END;
    port += 1
  ) {
    if (!usedPorts.has(port)) {
      return port;
    }
  }

  throw new Error(
    `No available host port exists between ${USER_PORT_START} and ${USER_PORT_END}.`
  );
}

async function createWorkspace({
  username,
  uid,
  gid,
}) {
  const workspacePath =
    getSafeWorkspacePath(
      username
    );

  await fs.mkdir(
    workspacePath,
    {
      recursive: false,
    }
  );

  await fs.chown(
    workspacePath,
    uid,
    gid
  );

  await fs.chmod(
    workspacePath,
    0o755
  );

  return {
    workspacePath,
  };
}

async function removeWorkspaceIfEmpty(
  workspacePath
) {
  try {
    const entries =
      await fs.readdir(
        workspacePath
      );

    if (entries.length === 0) {
      await fs.rmdir(
        workspacePath
      );
    }
  } catch (error) {
    console.warn(
      "Unable to clean temporary workspace:",
      error.message
    );
  }
}


async function createUserContainer({
  username,
  password,
  uid,
  gid,
  hostPort,
  image = USER_IMAGE,
}) {
  const containerName =
    getContainerName(
      username
    );

  const containerConfiguration = {
    Image: image,

    Hostname: username,

    Env: [
      `USERNAME=${username}`,
      `USER_UID=${uid}`,
      `USER_GID=${gid}`,
      "PROJECT_PATH=/workspace",
      `PASSWORD=${password}`,
      `PERMISSION_USER=${username}`,
      `PERMISSION_API_URL=${PERMISSION_API_URL}`,
    ],

    ExposedPorts: {
      "8081/tcp": {},
    },

    Labels: {
      "code-server.platform":
        "v5",

      "code-server.managed":
        "true",

      "code-server.username":
        username,
    },

    HostConfig: {
      Mounts: [
        {
          Type: "volume",
          Source:
            USER_WORKSPACES_VOLUME,

          Target:
            "/workspace",

          VolumeOptions: {
            Subpath:
              username,
          },
        },
      ],

      PortBindings: {
        "8081/tcp": [
          {
            HostIp: "0.0.0.0",
            HostPort:
              String(hostPort),
          },
        ],
      },

      NetworkMode:
        USER_NETWORK,

      RestartPolicy: {
        Name:
          "unless-stopped",
      },

      SecurityOpt: [
        "no-new-privileges:true",
      ],
    },
  };

  const createResponse =
    await ensureDockerRequest({
      method: "POST",

      apiPath:
        `/containers/create?name=${encodeURIComponent(
          containerName
        )}`,

      body:
        containerConfiguration,

      validStatusCodes: [
        201,
      ],
    });

  const containerId =
    createResponse.data?.Id;

  if (!containerId) {
    throw new Error(
      "Docker created the container but returned no container ID."
    );
  }

  await ensureDockerRequest({
    method: "POST",

    apiPath:
      `/containers/${encodeURIComponent(
        containerId
      )}/start`,

    validStatusCodes: [
      204,
      304,
    ],
  });

  return {
    containerId,
    containerName,
  };
}

async function upgradeUserContainer(
  username
) {
  validateUsername(username);

  const containerName =
    getContainerName(
      username
    );

  /*
   * Make sure target image exists BEFORE
   * touching the user's current container.
   */
  await ensureUserImageExists();

  const oldContainer =
    await inspectDockerContainer(
      containerName
    );

  const oldImage =
    oldContainer.Config?.Image;

  const environment =
    oldContainer.Config?.Env || [];

  const storedUsername =
    getEnvironmentValue(
      environment,
      "USERNAME"
    );

  const password =
    getEnvironmentValue(
      environment,
      "PASSWORD"
    );

  const uid =
    Number(
      getEnvironmentValue(
        environment,
        "USER_UID"
      )
    );

  const gid =
    Number(
      getEnvironmentValue(
        environment,
        "USER_GID"
      )
    );

  if (
    storedUsername !== username
  ) {
    throw new Error(
      "Container username does not match requested username."
    );
  }

  validatePassword(password);

  const numericUid =
    validateNumericId(
      uid,
      "UID"
    );

  const numericGid =
    validateNumericId(
      gid,
      "GID"
    );

  /*
   * Preserve user's current IDE host port.
   */
  const binding =
    oldContainer
      .HostConfig
      ?.PortBindings
      ?.["8081/tcp"]
      ?.[0];

  const numericHostPort =
    validateHostPort(
      Number(
        binding?.HostPort
      )
    );

  /*
   * User already has target image.
   */
  if (oldImage === USER_IMAGE) {
    return {
      username,

      containerName,

      previousImage:
        oldImage,

      currentImage:
        oldImage,

      hostPort:
        numericHostPort,

      upgraded:
        false,

      status:
        "up-to-date",
    };
  }

  console.log(
    `Upgrading ${containerName}: ${oldImage} -> ${USER_IMAGE}`
  );

  /*
   * IMPORTANT:
   * We remove the container only.
   *
   * /workspaces/<username> remains
   * inside the Docker named volume.
   */
  await stopDockerContainer(
    containerName
  );

  await removeDockerContainer(
    containerName
  );

  try {
    const newContainer =
      await createUserContainer({
        username,
        password,

        uid:
          numericUid,

        gid:
          numericGid,

        hostPort:
          numericHostPort,

        image:
          USER_IMAGE,
      });

    return {
      username,

      containerName:
        newContainer
          .containerName,

      containerId:
        newContainer
          .containerId,

      previousImage:
        oldImage,

      currentImage:
        USER_IMAGE,

      hostPort:
        numericHostPort,

      upgraded:
        true,

      status:
        "upgraded",
    };
  } catch (upgradeError) {
    console.error(
      `Upgrade failed for ${username}. Attempting rollback.`,
      upgradeError
    );

    /*
     * Try to restore old image.
     */
    try {
      await createUserContainer({
        username,
        password,

        uid:
          numericUid,

        gid:
          numericGid,

        hostPort:
          numericHostPort,

        image:
          oldImage,
      });
    } catch (rollbackError) {
      throw new Error(
        `Upgrade failed and rollback also failed for ${username}. Upgrade error: ${upgradeError.message}. Rollback error: ${rollbackError.message}`
      );
    }

    throw new Error(
      `Upgrade failed for ${username}. User was rolled back to ${oldImage}. Original error: ${upgradeError.message}`
    );
  }
}

app.get(
  "/api/health",
  async (req, res) => {
    const dockerSocketExists =
      await pathExists(
        DOCKER_SOCKET
      );

    res.json({
      status: "ok",
      service:
        "code-server-provisioner",
      port: PORT,
      workspacesRoot:
        WORKSPACES_ROOT,
      userWorkspacesVolume:
        USER_WORKSPACES_VOLUME,
      dockerSocket:
        DOCKER_SOCKET,
      dockerSocketExists,
      userImage:
        USER_IMAGE,
      userNetwork:
        USER_NETWORK,
    });
  }
);

app.get(
  "/api/docker/health",
  validateProvisionerToken,
  async (req, res) => {
    try {
      const response =
        await ensureDockerRequest({
          apiPath: "/_ping",
        });

      res.json({
        status: "ok",
        dockerResponse:
          response.data ||
          "OK",
      });
    } catch (error) {
      console.error(
        "Docker health check failed:",
        error
      );

      res.status(503).json({
        message:
          "Unable to communicate with Docker Engine.",
        error:
          error.message,
      });
    }
  }
);

app.get(
  "/api/workspaces",
  validateProvisionerToken,
  async (req, res) => {
    try {
      await fs.mkdir(
        WORKSPACES_ROOT,
        {
          recursive: true,
        }
      );

      const entries =
        await fs.readdir(
          WORKSPACES_ROOT,
          {
            withFileTypes: true,
          }
        );

      const workspaces =
        entries
          .filter(
            (entry) =>
              entry.isDirectory() &&
              !entry.name.startsWith(".")
          )
          .map(
            (entry) => ({
              username:
                entry.name,

              path:
                getSafeWorkspacePath(
                  entry.name
                ),
            })
          )
          .sort(
            (first, second) =>
              first.username.localeCompare(
                second.username
              )
          );

      res.json({
        workspaces,
      });
    } catch (error) {
      console.error(
        "Unable to list workspaces:",
        error
      );

      res.status(500).json({
        message:
          "Unable to list workspaces.",
        error:
          error.message,
      });
    }
  }
);

app.post(
  "/api/users",
  validateProvisionerToken,
  async (req, res) => {
    let workspacePath = null;

    try {
      const {
        username,
        displayName,
        password,
        uid,
        gid,
        hostPort,
      } = req.body;

      validateUsername(username);
      validateDisplayName(
        displayName
      );
      validatePassword(password);

      const numericUid =
        validateNumericId(
          uid,
          "UID"
        );

      const numericGid =
        validateNumericId(
          gid,
          "GID"
        );
      
      const numericHostPort =
        validateHostPort(
          hostPort
        );  

      const containerName =
        getContainerName(
          username
        );

      if (
        await dockerContainerExists(
          containerName
        )
      ) {
        return res.status(409).json({
          message:
            "A container already exists for this user.",
          containerName,
        });
      }

      const requestedWorkspace =
        getSafeWorkspacePath(
          username
        );

      if (
        await pathExists(
          requestedWorkspace
        )
      ) {
        return res.status(409).json({
          message:
            "A workspace already exists for this user.",
          workspacePath:
            requestedWorkspace,
        });
      }

      await ensureUserImageExists();

      
      await ensureHostPortAvailable(
          numericHostPort
        );  

      const workspace =
        await createWorkspace({
          username,
          uid:
            numericUid,
          gid:
            numericGid,
        });

      workspacePath =
        workspace.workspacePath;


      const container =
        await createUserContainer({
          username,
          password,
          uid: numericUid,
          gid: numericGid,
          hostPort:
            numericHostPort,
        });  

      res.status(201).json({
        message:
          "User workspace and code-server container created successfully.",

        user: {
          username,
          displayName,

          uid:
            numericUid,

          gid:
            numericGid,

          workspacePath:
            workspace.workspacePath,

          containerId:
            container.containerId,

          containerName:
            container.containerName,
          
          hostPort:
            numericHostPort,

          url:
            `http://localhost:${numericHostPort}`,  

          status:
            "running",

          createdAt:
            new Date().toISOString(),
        },
      });
    } catch (error) {
      console.error(
        "Dynamic user creation failed:",
        error
      );

      if (workspacePath) {
        await removeWorkspaceIfEmpty(
          workspacePath
        );
      }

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
                "Invalid"
              ) ||
              message.includes(
                "must"
              )
            ? 400
            : 500;

      res.status(statusCode).json({
        message:
          "Dynamic user creation failed.",
        error:
          message,
      });
    }
  }
);


//Helper
async function getManagedUsernames() {
  const containers =
    await listDockerContainers();

  const usernames =
    containers
      .filter(
        (container) =>
          container.Labels?.[
            "code-server.managed"
          ] === "true" &&
          container.Labels?.[
            "code-server.platform"
          ] === "v5"
      )
      .map(
        (container) =>
          container.Labels?.[
            "code-server.username"
          ]
      )
      .filter(
        (username) =>
          typeof username ===
            "string" &&
          username.length > 0
      );

  return [
    ...new Set(usernames),
  ].sort();
}

async function getManagedUserStatus() {
  const containers =
    await listDockerContainers();

  const users = [];

  for (const container of containers) {
    const managed =
      container.Labels?.[
        "code-server.managed"
      ] === "true";

    const platform =
      container.Labels?.[
        "code-server.platform"
      ];

    if (
      !managed ||
      platform !== "v5"
    ) {
      continue;
    }

    const username =
      container.Labels?.[
        "code-server.username"
      ];

    if (!username) {
      continue;
    }

    const containerName =
      container.Names?.[0]
        ?.replace(/^\//, "");

    if (!containerName) {
      continue;
    }

    try {
      const details =
        await inspectDockerContainer(
          containerName
        );

      const currentImage =
        details.Config?.Image || null;

      users.push({
        username,
        containerName,

        currentImage,

        targetImage:
          USER_IMAGE,

        upToDate:
          currentImage ===
          USER_IMAGE,

        status:
          details.State?.Status ||
          "unknown",
      });
    } catch (error) {
      users.push({
        username,
        containerName,

        currentImage:
          null,

        targetImage:
          USER_IMAGE,

        upToDate:
          false,

        status:
          "error",

        error:
          error.message,
      });
    }
  }

  return users.sort(
    (first, second) =>
      first.username.localeCompare(
        second.username
      )
  );
}

app.post(
  "/api/users/upgrade-selected",
  validateProvisionerToken,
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
            "At least one user must be selected.",
        });
      }

      /*
       * Prevent someone from sending an
       * extremely large request.
       */
      if (users.length > 100) {
        return res.status(400).json({
          message:
            "A maximum of 100 users can be upgraded at once.",
        });
      }

      const uniqueUsers =
        [
          ...new Set(users),
        ];

      const results = [];

      /*
       * Upgrade sequentially.
       *
       * Do NOT Promise.all() all containers.
       */
      for (
        const username of uniqueUsers
      ) {
        try {
          validateUsername(
            username
          );

          const result =
            await upgradeUserContainer(
              username
            );

          results.push({
            success:
              true,

            ...result,
          });
        } catch (error) {
          results.push({
            username,

            success:
              false,

            status:
              "failed",

            error:
              error instanceof Error
                ? error.message
                : String(error),
          });
        }
      }

      const upgraded =
        results.filter(
          (result) =>
            result.upgraded === true
        ).length;

      const failed =
        results.filter(
          (result) =>
            result.success === false
        ).length;

      const alreadyCurrent =
        results.filter(
          (result) =>
            result.status ===
            "up-to-date"
        ).length;

      res.json({
        message:
          "Selected user upgrade completed.",

        targetImage:
          USER_IMAGE,

        summary: {
          requested:
            uniqueUsers.length,

          upgraded,

          alreadyCurrent,

          failed,
        },

        results,
      });
    } catch (error) {
      console.error(
        "Selected user upgrade failed:",
        error
      );

      res.status(500).json({
        message:
          "Unable to upgrade selected users.",

        error:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
  }
);

app.post(
  "/api/users/upgrade-all",
  validateProvisionerToken,
  async (req, res) => {
    try {
      const users =
        await getManagedUsernames();

      if (
        users.length === 0
      ) {
        return res.json({
          message:
            "No managed users were found.",

          targetImage:
            USER_IMAGE,

          summary: {
            requested: 0,
            upgraded: 0,
            alreadyCurrent: 0,
            failed: 0,
          },

          results: [],
        });
      }

      const results = [];

      for (
        const username of users
      ) {
        try {
          const result =
            await upgradeUserContainer(
              username
            );

          results.push({
            success:
              true,

            ...result,
          });
        } catch (error) {
          results.push({
            username,

            success:
              false,

            status:
              "failed",

            error:
              error instanceof Error
                ? error.message
                : String(error),
          });
        }
      }

      const upgraded =
        results.filter(
          (result) =>
            result.upgraded === true
        ).length;

      const alreadyCurrent =
        results.filter(
          (result) =>
            result.status ===
            "up-to-date"
        ).length;

      const failed =
        results.filter(
          (result) =>
            result.success === false
        ).length;

      res.json({
        message:
          "All managed user upgrades completed.",

        targetImage:
          USER_IMAGE,

        summary: {
          requested:
            users.length,

          upgraded,

          alreadyCurrent,

          failed,
        },

        results,
      });
    } catch (error) {
      console.error(
        "Upgrade all users failed:",
        error
      );

      res.status(500).json({
        message:
          "Unable to upgrade users.",

        error:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
  }
);

app.post(
  "/api/users/:username/upgrade",
  validateProvisionerToken,
  async (req, res) => {
    try {
      const result =
        await upgradeUserContainer(
          req.params.username
        );

      res.json({
        message:
          result.upgraded
            ? "User container upgraded successfully."
            : "User container is already using the current image.",

        user:
          result,
      });
    } catch (error) {
      console.error(
        "User upgrade failed:",
        error
      );

      res.status(500).json({
        message:
          "User container upgrade failed.",

        error:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
  }
);

app.get(
  "/api/users/upgrade-status",
  validateProvisionerToken,
  async (req, res) => {
    try {
      const users =
        await getManagedUserStatus();

      res.json({
        targetImage:
          USER_IMAGE,

        users,
      });
    } catch (error) {
      console.error(
        "Unable to load upgrade status:",
        error
      );

      res.status(500).json({
        message:
          "Unable to load upgrade status.",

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
  () => {
    console.log(
      `Provisioner running on port ${PORT}`
    );

    console.log(
      `Workspaces root: ${WORKSPACES_ROOT}`
    );

    console.log(
      `User workspaces volume: ${USER_WORKSPACES_VOLUME}`
    );

    console.log(
      `Docker socket: ${DOCKER_SOCKET}`
    );

    console.log(
      `Dynamic user image: ${USER_IMAGE}`
    );

    console.log(
      `Dynamic user network: ${USER_NETWORK}`
    );
  }
);