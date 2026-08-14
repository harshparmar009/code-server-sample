# ---------------------------------------------------------
# Stage 1: Package the custom permission extension
# ---------------------------------------------------------
FROM node:20-bookworm-slim AS extension-builder

WORKDIR /extension-build

COPY permission-extension/package.json ./
COPY permission-extension/extension.js ./

RUN npm install --no-audit --no-fund \
    && npx @vscode/vsce package \
       --allow-missing-repository \
       --out /permission-manager.vsix

# ---------------------------------------------------------
# Stage 2: Generic code-server runtime image
# ---------------------------------------------------------
FROM codercom/code-server:4.132.0

USER root

ARG PLATFORM_VERSION=1.0.3
ENV PLATFORM_VERSION=${PLATFORM_VERSION}

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates \
       curl \
       git \
       openssh-client \
       gosu \
       nodejs \
       npm \
       jq \
    && node --version \
    && npm --version \
    && jq --version \
    && rm -rf /var/lib/apt/lists/*    

# This image is not tied to Harsh, Ravi or any other user.
# The actual Linux user is created by entrypoint.sh when
# the container starts.
RUN mkdir -p \
      /workspace \
      /opt/permission-extension-template \
      /opt/code-server-template

COPY --from=extension-builder \
  /permission-manager.vsix \
  /tmp/permission-manager.vsix

# Install the extension into a template directory.
# At startup it will be copied into the new user's home.
RUN code-server \
      --extensions-dir /opt/permission-extension-template \
      --install-extension /tmp/permission-manager.vsix \
    && rm -f /tmp/permission-manager.vsix

COPY user-code-server/entrypoint.sh /entrypoint.sh

RUN chmod 755 /entrypoint.sh

WORKDIR /workspace

EXPOSE 8081

ENTRYPOINT ["/entrypoint.sh"]