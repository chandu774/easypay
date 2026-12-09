@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv 2>nul
  if errorlevel 1 py -3.13 -m venv .venv
)
if not exist ".venv\Scripts\python.exe" (
  echo Python 3.12 or 3.13 is required.
  exit /b 1
)
".venv\Scripts\python.exe" -m pip install --upgrade pip
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 exit /b 1
if not exist ".env" copy ".env.example" ".env"
echo.
echo Printer discovery command:
".venv\Scripts\python.exe" agent.py --discover
echo.
echo Configure PRINTER_NAME in .env, then run run-agent.bat
