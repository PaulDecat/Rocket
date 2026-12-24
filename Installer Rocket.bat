@echo off
setlocal
title Installation de Rocket
cd /d "%~dp0"
if not exist "server.js" (
  echo Faites d'abord un clic droit sur le fichier ZIP, puis "Extraire tout".
  echo Relancez ensuite ce fichier depuis le dossier extrait.
  pause
  exit /b 1
)
call :trouver
if not defined NODE (
  echo Installation de Node.js, le moteur de Rocket. Acceptez si Windows le demande...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  call :trouver
)
if not defined NODE (
  echo.
  echo Node.js n'a pas pu etre installe tout seul.
  echo Installez-le depuis https://nodejs.org, bouton LTS, puis relancez ce fichier.
  start "" https://nodejs.org
  pause
  exit /b 1
)
set "ROCKET=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=$env:ROCKET.TrimEnd('\'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'Rocket.lnk')); $s.TargetPath=$env:NODE; $s.Arguments='launch.js'; $s.WorkingDirectory=$d; $s.IconLocation=$d+'\public\rocket.ico'; $s.WindowStyle=7; $s.Description='Rocket'; $s.Save()"
if errorlevel 1 (
  echo L'icone n'a pas pu etre creee sur le bureau.
  pause
  exit /b 1
)
echo.
echo C'est pret : l'icone Rocket est sur votre bureau.
"%NODE%" launch.js
if errorlevel 1 pause
exit /b 0

:trouver
set "NODE="
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE=%LocalAppData%\Programs\nodejs\node.exe"
exit /b 0
