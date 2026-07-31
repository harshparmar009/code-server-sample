FROM codercom/code-server:latest

USER root

RUN curl -fsSL https://deb.nodesource.com/setup_lts.x | bash - \
    && apt-get update \
    && apt-get install -y nodejs acl \
    && npm install -g npm@latest \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -s /bin/bash harsh \
    && mkdir -p \
       /home/harsh/.ssh \
       /home/harsh/.local/share/code-server \
       /home/harsh/.local/share/code-server/extensions \
    && chown -R harsh:harsh /home/harsh \
    && chmod 700 /home/harsh/.ssh

COPY permission-admin /permission-admin

RUN cd /permission-admin && npm install

COPY entrypoint.sh /entrypoint.sh

RUN chmod +x /entrypoint.sh

USER root

ENTRYPOINT ["/entrypoint.sh"]