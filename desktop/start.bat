@echo off
cd /d %~dp0
if not exist .env copy .env.example .env && notepad .env
if not exist node_modules call npm install
call npm start
