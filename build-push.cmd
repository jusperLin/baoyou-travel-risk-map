@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
set "IMAGE_TAG=%~1"
set "APP_BUILD_MODE=%~2"
if not defined IMAGE_TAG set "IMAGE_TAG=20261130-pilot-1"
if not defined APP_BUILD_MODE set "APP_BUILD_MODE=pilot"
set "IMAGE=192.168.1.220:8083/baoxian-test/travel-risk-map:%IMAGE_TAG%"

rem Only load the public Mapbox build token; database credentials stay outside the image.
if not defined VITE_MAPBOX_ACCESS_TOKEN if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    if "%%A"=="VITE_MAPBOX_ACCESS_TOKEN" set "VITE_MAPBOX_ACCESS_TOKEN=%%B"
  )
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker is not running. Start Docker Desktop and retry.
  exit /b 1
)

docker login 192.168.1.220:8083 --username bxtest
if errorlevel 1 exit /b 1

docker build --platform linux/amd64 --build-arg VITE_MAPBOX_ACCESS_TOKEN --build-arg APP_BUILD_MODE -t "%IMAGE%" .
if errorlevel 1 exit /b 1

docker run --rm --entrypoint node "%IMAGE%" --import tsx -e "require('mssql'); if (!require('fs').existsSync('/app/dist/index.html')) process.exit(1); console.log('Image runtime check passed');"
if errorlevel 1 exit /b 1

docker push "%IMAGE%"
if errorlevel 1 exit /b 1

echo Pushed: %IMAGE%
docker image inspect "%IMAGE%" --format "{{json .RepoDigests}}"
exit /b %errorlevel%
