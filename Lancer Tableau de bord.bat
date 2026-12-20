@echo off
cd /d "%~dp0"
title Tableau de bord
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Installez-le depuis https://nodejs.org ^(bouton LTS^), puis relancez.
  start "" https://nodejs.org
  pause
  exit /b
)
rem Aucune installation necessaire : le tableau de bord s'ouvre tout seul dans le navigateur.
node dashboard\server.js
pause
