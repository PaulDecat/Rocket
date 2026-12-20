@echo off
rem Ajoute (ou retire) le tableau de bord au demarrage de Windows :
rem il s'ouvrira tout seul chaque jour a l'allumage du PC.
cd /d "%~dp0"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Tableau de bord.lnk"
if exist "%LNK%" (
  del "%LNK%"
  echo Le tableau de bord ne se lancera plus au demarrage de Windows.
  pause
  exit /b
)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='%~dp0Lancer Tableau de bord.bat'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
echo C'est fait : le tableau de bord s'ouvrira a chaque demarrage de Windows.
echo (Relancez ce fichier pour annuler.)
pause
