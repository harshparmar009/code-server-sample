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

const HOST_WORKSPACES_ROOT =
  process.env.HOST_WORKSPACES_ROOT ||
  "";

const PROVISIONER_TOKEN =
  process.env.PROVISIONER_TOKEN ||
  "";

const DOCKER_SOCKET =
  process.env.DOCKER_SOCKET ||
  "/var/run/docker.sock";

const USER_IMAGE =
  process.env.USER_IMAGE ||
  "code-server-v4-user-base:latest";

const USER_NETWORK =
  process.env.USER_NETWORK ||
  "code-server-v4-permission-network";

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

function getSafeHostWorkspacePath(
  username
) {
  validateUsername(username);

  if (!HOST_WORKSPACES_ROOT) {
    throw new Error(
      "HOST_WORKSPACES_ROOT is not configured."
    );
  }

  const hostRoot =
    path.resolve(
      HOST_WORKSPACES_ROOT
    );

  const hostWorkspace =
    path.resolve(
      HOST_WORKSPACES_ROOT,
      username
    );

  if (
    hostWorkspace === hostRoot ||
    !hostWorkspace.startsWith(
      `${hostRoot}${path.sep}`
    )
  ) {
    throw new Error(
      "Invalid host workspace path."
    );
  }

  return hostWorkspace;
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
    hostWorkspacePath:
      getSafeHostWorkspacePath(
        username
      ),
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
  hostWorkspacePath,
}) {
  const containerName =
    getContainerName(
      username
    );

  const containerConfiguration = {
    Image: USER_IMAGE,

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
        "v4",

      "code-server.managed":
        "true",

      "code-server.username":
        username,
    },

    HostConfig: {
      Binds: [
        `${hostWorkspacePath}:/workspace`,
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
      hostWorkspacesRoot:
        HOST_WORKSPACES_ROOT,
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
          hostWorkspacePath:
            workspace.hostWorkspacePath,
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

          hostWorkspacePath:
            workspace
              .hostWorkspacePath,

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
      `Host workspaces root: ${HOST_WORKSPACES_ROOT}`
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