--

## IMPORTANT COMMAND AFTER CLONE

AFTER CLONE this.

--
cd your-repo
--

## This is important commands after cloning

--Step 1

docker compose --profile build \
  build user-image

 or 

docker compose --profile build build user-image 

--

--Step 2

docker compose up -d \
  --build \
  provisioner \
  permission-admin

  or .

docker compose up -d --build provisioner permission-admin  

--  

--Step 3 Admin UI
go to the http://localhost:4003


after creating new user container this store in inside docker data not in local compose file

## 1
you can see all users using this cmd

-----------------------
docker ps -a
-----------------------
docker ps \
  --filter label=code-server.managed=true \
  --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
-----------------------

## 2
you can see the generated pass 

---------------------------
docker inspect code-user-aman   --format '{{range .Config.Env}}{{println .}}{{end}}'   | grep '^PASSWORD='
----------------------------

change the code-user-aman container name to the new generate container name


-------------------------------------------

## 3
if you want to delete created user than 

--change the container name that you want to remove
docker rm -f -YOUR_CONTAINER_NAME-

--than remove workspace  for example remove rohit
sudo rm -rf workspaces/rohit

--than remove users from permission-admin/data/user.json manually

## 4
Rebuild any container 

docker compose up -d \
  --build \
  --force-recreate \
  permission-admin


# step 5

remove running container 
docker stop permission-admin-v5 code-server-provisioner-v5

remove users

docker rm -f code-user-yash code-user-aditi
docker rm permission-admin-v5 code-server-provisioner-v5


## Check all user in container 

docker ps --filter label=code-server.managed=true --format "table {{.Names}}\t{{.Status}}"


-----------------------------------------------------


## IMPORTANT Version upgrade

First we create version type start with 1.0.0 for our custom user container image

and we use use the actual version of codercom vs code browser the actual image not using latest

===
So suppose we change in our custom image like do some upgrade and than we change the version of it 

# 1
In - user-code-server/Dockerfile

We use the actual image so right it is in latest version but suppose we change in custom image so 
change in this version marker

ARG PLATFORM_VERSION=1.0.1    <- the version we want to upgrade

# 2 
In docker-compose.yml
In user-image

we upgrade the version like 1.0.0 to 1.0.1

------------------------
user-image:
  build:
    context: .
    dockerfile: user-code-server/Dockerfile
    args:
      PLATFORM_VERSION: "1.0.1"

  image: code-server-v5-user-base:1.0.1

  profiles:
    - build
--------------------------    

# 3 change the provisioner fallback
In provisioner/server.js

Find and upgrade

----------------
const USER_IMAGE =
  process.env.USER_IMAGE ||
  "code-server-v5-user-base:1.0.1";
----------------

# 4 build the image

If you update the actual base image codercom

-----------
docker compose --profile build build --pull user-image
-----------

And if you only change in user-image than 

--------
docker compose --profile build build --no-cache user-image
--------

Than check the versions

--------
docker images code-server-v5-user-base
--------

Also check this 

-----
docker run --rm \
  --entrypoint sh \
  code-server-v5-user-base:1.0.1 \
  -c 'echo $PLATFORM_VERSION && code-server --version'
-----

Expected
1.0.1
4.131.0 ...
with Code 1.131.0

# 5 update the running provisioner

-------
docker compose up -d --build --force-recreate provisioner
-------

Check

-----
docker compose exec provisioner printenv USER_IMAGE
-----

Expected
code-server-v5-user-base:1.0.1


# 6 Now upgrade the previous user container that uses the previous version 

Check like harsh container which version uses

---------
docker inspect code-user-harsh --format '{{.Config.Image}}'
---------

Expected
code-server-v5-user-base:1.0.0  <- Prev version


# IMPORTANT COMMAND

Check versions

1. check the container version
docker inspect code-user-ravi --format '{{.Config.Image}}'

2. check the custom user versions
docker exec code-user-ravi printenv PLATFORM_VERSION

3. check the code server user verison
docker exec code-user-ravi code-server --version

4. check the current custom image version
docker compose exec provisioner printenv USER_IMAGE

---------------------------------------------------------
                    WHAT CHANGED?

             ┌────────────┴────────────┐
             │                         │
      USER ENVIRONMENT           MANAGEMENT LOGIC
             │                         │
     Dockerfile                     Provisioner
     code-server                    server.js
     Ruby                           Docker API logic
     Node/npm                       upgrade logic
     entrypoint.sh
     extension
             │                         │
             ▼                         ▼
      BUILD USER IMAGE          BUILD PROVISIONER


https://github.com/arnab-datta/counter-app.git

export NODE_OPTIONS=--openssl-legacy-provider
npm start