@echo off
chcp 65001 >nul
if not exist "%~dp0gagyeboo.ps1" goto unzip
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0gagyeboo.ps1"
pause
exit /b

:unzip
echo 압축을 먼저 풀어 주세요. ZIP 파일을 마우스 오른쪽 버튼으로 누르고 [압축 풀기]를 고르세요.
pause
