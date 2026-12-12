@echo off
REM Abre o app Talie no navegador do PC (precisa do Python instalado).
cd /d "%~dp0"
start "" http://localhost:8765/
python -m http.server 8765
