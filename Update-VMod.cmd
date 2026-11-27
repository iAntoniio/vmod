@echo off
setlocal
cd /d "%~dp0"
node scripts\update.mjs & pause
