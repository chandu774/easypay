@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Virtual environment not found. Create it with setup-agent.bat.
  exit /b 1
)
".venv\Scripts\python.exe" agent.py
