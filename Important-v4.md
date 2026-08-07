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

