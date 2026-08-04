FROM codercom/code-server:latest

USER root

ARG USERNAME=harsh
ARG USER_UID=1001
ARG USER_GID=1001

# Install Git, Node.js and required tools.
RUN apt-get update \
    && apt-get install -y \
       curl \
       git \
       ca-certificates \
    && curl -fsSL \
       https://deb.nodesource.com/setup_lts.x \
       | bash - \
    && apt-get install -y nodejs \
    && npm install -g npm@latest \
    && rm -rf /var/lib/apt/lists/*

# Create the user only if it does not already exist.
RUN if ! getent group "${USER_GID}" >/dev/null; then \
      groupadd \
        --gid "${USER_GID}" \
        "${USERNAME}"; \
    fi \
    && if ! id "${USERNAME}" >/dev/null 2>&1; then \
      useradd \
        --uid "${USER_UID}" \
        --gid "${USER_GID}" \
        --create-home \
        --shell /bin/bash \
        "${USERNAME}"; \
    fi

# Prepare code-server folders.
RUN mkdir -p \
      /workspace \
      /permission-extension-build \
      "/home/${USERNAME}/.ssh" \
      "/home/${USERNAME}/.config/code-server" \
      "/home/${USERNAME}/.local/share/code-server/User" \
      "/home/${USERNAME}/.local/share/code-server/extensions" \
    && chown -R \
      "${USER_UID}:${USER_GID}" \
      "/home/${USERNAME}" \
      /workspace \
    && chmod 700 \
      "/home/${USERNAME}/.ssh"

# Package the existing working permission extension.
WORKDIR /permission-extension-build

COPY permission-extension/package*.json ./
COPY permission-extension/extension.js ./

RUN npm install \
    && npx @vscode/vsce package \
       --allow-missing-repository \
       --out /permission-manager.vsix

# Install the extension for this user's code-server.
RUN code-server \
      --extensions-dir \
      "/home/${USERNAME}/.local/share/code-server/extensions" \
      --install-extension \
      /permission-manager.vsix \
    && rm -rf \
      /permission-extension-build \
      /permission-manager.vsix \
    && chown -R \
      "${USER_UID}:${USER_GID}" \
      "/home/${USERNAME}"

# User-container-only startup script.
COPY user-code-server/entrypoint.sh /entrypoint.sh

RUN chmod 755 /entrypoint.sh

USER root

WORKDIR /workspace

EXPOSE 8081

ENTRYPOINT ["/entrypoint.sh"]