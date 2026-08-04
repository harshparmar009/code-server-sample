# GitLab SSH Setup Guide for Permission Admin

This guide explains how another developer can configure **their own GitLab SSH key** after cloning this project.

The project uses SSH so the `permission-admin` container can clone private GitLab repositories. The code-server user containers do not receive GitLab keys.

## 1. Important security rule

Do not share or commit the existing private keys:

```text
ssh/gitlab_key
ssh/github_key
```

Each developer must create and register their own SSH key.

The repository should contain only an example SSH configuration, not real private keys.

Recommended `.gitignore` entries:

```gitignore
# Local SSH credentials
ssh/gitlab_key
ssh/gitlab_key.pub
ssh/github_key
ssh/github_key.pub
ssh/known_hosts
```

If a private key was already committed, remove it from Git history and revoke it in GitLab immediately.

---

## 2. Expected project structure

After setup, the relevant files should look like this:

```text
code-server-setup/
├── permission-admin/
├── repositories/
├── workspaces/
├── ssh/
│   ├── config
│   ├── gitlab_key
│   └── gitlab_key.pub
├── docker-compose.yml
├── Dockerfile.admin
└── Dockerfile.code-server
```

The private key remains only on the local machine and is mounted read-only into the `permission-admin` container.

---

## 3. Open the project in Ubuntu/WSL

```bash
cd ~/projects/code-server-setup
```

Create the SSH folder if it does not exist:

```bash
mkdir -p ssh
```

---

## 4. Generate a new GitLab SSH key

Run this command from the project root:

```bash
ssh-keygen -t ed25519 \
  -C "your-email@example.com" \
  -f ./ssh/gitlab_key
```

When asked for a passphrase, press **Enter** twice to leave it empty.

This project runs Git commands inside a container, so an encrypted key would require an SSH agent or another secret-handling mechanism.

The command creates:

```text
ssh/gitlab_key       private key — never share this
ssh/gitlab_key.pub   public key — add this to GitLab
```

Set safe permissions:

```bash
chmod 700 ssh
chmod 600 ssh/gitlab_key
chmod 644 ssh/gitlab_key.pub
```

---

## 5. Add the public key to GitLab

Print the public key:

```bash
cat ssh/gitlab_key.pub
```

Copy the complete output. It starts with:

```text
ssh-ed25519
```

In GitLab:

1. Sign in to GitLab.
2. Open the profile menu.
3. Open **Edit profile** or **Preferences**.
4. Open **SSH Keys**.
5. Click **Add new key**.
6. Paste the complete public key.
7. Give it a title such as `Permission Admin - Laptop`.
8. Save the key.

The GitLab account must already have access to the private repository that the project will clone.

----

## 6. Create the SSH configuration file

Create or replace:

```text
ssh/config
```

with:

```sshconfig
Host gitlab.com
    HostName gitlab.com
    User git
    IdentityFile /root/.ssh/gitlab_key
    IdentitiesOnly yes
    StrictHostKeyChecking accept-new
```

Set its permission:

```bash
chmod 600 ssh/config
```

### Self-hosted GitLab

For a company GitLab server, replace `gitlab.com` with the company hostname.

Example:

```sshconfig
Host uatgitlab.qzz.io
    HostName uatgitlab.qzz.io
    User git
    IdentityFile /root/.ssh/gitlab_key
    IdentitiesOnly yes
    StrictHostKeyChecking accept-new
```

The repository SSH URL must use the same hostname, for example:

```text
git@uatgitlab.qzz.io:group/project.git
```

---

## 7. Mount the GitLab key into Permission Admin

In `docker-compose.yml`, the `permission-admin` service should contain these mounts:

```yaml
services:
  permission-admin:
    volumes:
      - ./repositories:/data/repositories
      - ./workspaces:/data/workspaces
      - ./permission-admin/data:/data/config

      - ./ssh/gitlab_key:/root/.ssh/gitlab_key:ro
      - ./ssh/config:/root/.ssh/config:ro
```

Only `permission-admin` should receive this key.

Do not mount the key into:

```text
code-server-harsh
code-server-ravi
```

This preserves the project security model: users can edit permitted workspace files, but they cannot directly access private GitLab credentials.

> If the current Compose file mounts `./ssh/admin_config`, either rename `ssh/config` to `ssh/admin_config` or update the mount to use `./ssh/config`. The local filename and Compose source path must match.

---

## 8. Rebuild and restart Permission Admin

```bash
docker compose build permission-admin
docker compose up -d permission-admin
```

Check the container:

```bash
docker compose ps
docker compose logs --tail=50 permission-admin
```

---

## 9. Verify that the key is mounted

Run:

```bash
docker compose exec permission-admin sh -lc '
  ls -la /root/.ssh &&
  test -f /root/.ssh/gitlab_key &&
  test -f /root/.ssh/config &&
  echo "GitLab SSH files are mounted"
'
```

Do not print the private key contents.

---

## 10. Test GitLab SSH authentication

For GitLab.com:

```bash
docker compose exec permission-admin \
  ssh -T git@gitlab.com
```

For self-hosted GitLab:

```bash
docker compose exec permission-admin \
  ssh -T git@uatgitlab.qzz.io
```

A successful GitLab test usually confirms that authentication succeeded. GitLab does not provide a normal interactive shell, so a message saying shell access is unavailable is not an error.

If prompted to trust the host, answer:

```text
yes
```

With `StrictHostKeyChecking accept-new`, the host can also be accepted automatically on the first connection.

---

## 11. Test access to a private repository

Before using the web interface, test the exact repository URL:

```bash
docker compose exec permission-admin \
  git ls-remote git@gitlab.com:GROUP/PROJECT.git
```

Example:

```bash
docker compose exec permission-admin \
  git ls-remote git@gitlab.com:harshparmar009/test-scrapper.git
```

If access is correct, Git returns branch and commit references.

If it returns `Project not found` or `Repository not found`, verify:

- The repository path is correct.
- The GitLab account owns the project or has been added as a member.
- The public key was added to the correct GitLab account.
- The URL is the SSH clone URL, not the HTTPS URL.

---

## 12. Clone through the Permission Admin UI

Open:

```text
http://localhost:4000
```

Enter:

```text
Repository Name: test-scrapper
SSH Repository URL: git@gitlab.com:GROUP/PROJECT.git
```

Then click:

```text
Clone Repository
```

The backend clones the repository into:

```text
repositories/test-scrapper
```

Inside the container, the same location is:

```text
/data/repositories/test-scrapper
```

Verify on the host:

```bash
ls -la repositories/test-scrapper
```

Verify its remote:

```bash
git -C repositories/test-scrapper remote -v
```

---

## 13. Common errors

### `Permission denied (publickey)`

Check:

```bash
chmod 600 ssh/gitlab_key
chmod 600 ssh/config
```

Then verify the public key is registered in GitLab:

```bash
cat ssh/gitlab_key.pub
```

Also test verbose SSH output:

```bash
docker compose exec permission-admin \
  ssh -vT git@gitlab.com
```

Look for a line showing that SSH is offering:

```text
/root/.ssh/gitlab_key
```

### `Host key verification failed`

Ensure the SSH configuration contains:

```sshconfig
StrictHostKeyChecking accept-new
```

Then restart the container:

```bash
docker compose up -d --force-recreate permission-admin
```

### `Repository already exists`

The destination folder already exists:

```text
repositories/<repository-name>
```

Use a different repository name or remove the old test clone only when it is safe:

```bash
rm -rf repositories/test-scrapper
```

### `Repository not found`

Confirm the exact SSH URL from GitLab's **Code → Clone with SSH** option.

Correct format:

```text
git@gitlab.com:group/project.git
```

Incorrect for this SSH setup:

```text
https://gitlab.com/group/project.git
```

### Key works on the host but not in Docker

Check the container mounts:

```bash
docker compose exec permission-admin \
  ls -l /root/.ssh
```

The expected files are:

```text
config
gitlab_key
```

Then rebuild or recreate the service:

```bash
docker compose up -d --build --force-recreate permission-admin
```

---

## 14. What each developer must do after cloning this project

A new developer should complete this checklist:

```text
[ ] Clone this project
[ ] Create ssh/gitlab_key and ssh/gitlab_key.pub
[ ] Add ssh/gitlab_key.pub to their GitLab account
[ ] Create ssh/config
[ ] Confirm docker-compose mounts the key and config
[ ] Rebuild permission-admin
[ ] Test ssh -T from inside permission-admin
[ ] Test git ls-remote for the private repository
[ ] Clone the repository from localhost:4000
```

---

## Final security model

```text
Developer's GitLab account
        │
        │ public key registered
        ▼
Local ssh/gitlab_key
        │
        │ mounted read-only
        ▼
permission-admin container
        │
        │ clones private repository
        ▼
repositories/
        │
        │ permission-controlled copy
        ▼
workspaces/harsh or workspaces/ravi
```

The GitLab private key stays inside `permission-admin`. Harsh and Ravi code-server containers do not receive GitLab credentials.
