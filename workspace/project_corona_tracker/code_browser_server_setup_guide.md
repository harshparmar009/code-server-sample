# Code Browser Server — Clone and Setup Guide

This guide explains how to clone and run the complete **Code Browser Server** project on a new machine.

Repository:

```text
Given Repo ----
```

The project includes:

- code-server inside Docker
- Permission Admin application
- Linux ACL-based file permissions
- Corona Tracker React project inside the shared workspace (Demo)

---

## 1. System Requirements

Use a Linux environment for this setup.

Recommended options:

- Ubuntu Linux
- Windows 10/11 with WSL2 and Ubuntu
- A Linux virtual machine

> Important: Clone the project inside the Linux filesystem, such as `~/projects`. Do not use `/mnt/c/...`, because Linux ACL permissions may not work correctly there.

Required software:

- Git
- Docker
- Docker Compose
- ACL utilities

---

 ***IMPORTANT - If already installed skipped  -------

## 2. Install WSL2 and Ubuntu on Windows

Skip this section if Ubuntu or another Linux system is already installed.

Open PowerShell as Administrator and run:

```powershell
wsl --install
```

Restart the computer if Windows asks for a restart.

After restarting, open Ubuntu and create a Linux username and password.

Check WSL distributions:

```powershell
wsl -l -v
```

Expected example:

```text
NAME      STATE    VERSION
Ubuntu    Running  2
```

If Ubuntu uses version 1, change it:

```powershell
wsl --set-version Ubuntu 2
```

---

## 3. Update Ubuntu

Open Ubuntu and run:

```bash
sudo apt update
sudo apt upgrade -y
```

---


## 4. Install Docker

### Recommended on Windows

Install Docker Desktop and enable the WSL2 engine.

In Docker Desktop, open:

```text
Settings → Resources → WSL Integration
```

Enable integration for Ubuntu, apply the changes, and restart Docker Desktop.

Inside Ubuntu, verify Docker:

```bash
docker --version
docker compose version
```

Test it:

```bash
docker run hello-world
```

---

## 5. Clone the Repository

Create a project directory inside Ubuntu: (Optional)

```bash
mkdir -p ~/projects
cd ~/projects
```

Clone the repository:

```bash
git clone --given-repo--
```

Enter the project:

```bash
cd to your project dir
```

Check the files:

```bash
ls -la
```

Expected structure: Example Demo

```text
code-browser-server/
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── entrypoint.sh
├── permission-admin/
│   ├── package.json
│   ├── server.js
│   └── public/
└── workspace/
    └── project_corona_tracker/
```


---

## 6. Review the Configuration

Check the Docker Compose file:

```bash
cat docker-compose.yml
```

Check the Dockerfile:

```bash
cat Dockerfile
```

Check the startup script:

```bash
cat entrypoint.sh
```

---

## 7. Build the Project

From the repository root, run:

```bash
docker compose build
```

For a completely fresh build:

```bash
docker compose build --no-cache
```

The first build may take several minutes.

---

## 8. Start the Containers

```bash
docker compose up -d
```

Check the status:

```bash
docker compose ps
```

The container should show a status such as:

```text
Up
```

---

## 9. View Logs (Optional)

```bash
docker compose logs
```


## 10. Open the Applications

Check the ports configured in `docker-compose.yml`:

Look under the `ports:` section.

Typical URLs may be:

```text
code-server:      http://localhost:8081
Permission Admin: http://localhost:4000
```

Use the actual ports from `docker-compose.yml` if they are different.

---

## 11. Open the Shared Project

After openeing code-server in browser enter the pass mention in docker-compose.yml file

Inside code-server, open:

```text
/workspace/project_corona_tracker
```

The React project should contain:

```text
package.json
package-lock.json
public/
src/
README.md
```

---

## 12. Install React Dependencies(Optional)

Open a terminal inside code-server and run:

```bash
cd /workspace/project_corona_tracker
npm install
```

Start the React project:

```bash
npm start
```

If this command is different, check the available scripts:

```bash
cat package.json
```

---


## 13. Verify Linux Users (Optional)

Inside the container, run:

this is my container so harsh shows if you use other container you will see your name

```bash
whoami
id harsh
```

You can also inspect all users:

```bash
cat /etc/passwd
```

The Permission Admin backend may run as root because changing ACL permissions requires elevated access.

---

## 14. Test Permission Admin

Open Admin Ui port
Examlple - http://localhost:4000

Open Permission Admin in the browser and select a user.

Apply one of these permission levels with your files and folder

- Read/Write
- Read Only
- No Access

After applying the permission, verify it:

`
Go to code-server page and test try to edit the file that you have just gave read only access than
it will shows permission error 
---


---------
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMlo3iK+U/hV2ZxsVISqMqzPyIo/6pGClu7oAIma6BBs harsh-code-server-github