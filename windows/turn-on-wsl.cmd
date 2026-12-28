@echo off
rem Turns on the part of Windows that FieldDeal runs in. Run once, as administrator, by the installer.
title FieldDeal - preparing Windows
echo Turning on a part of Windows that FieldDeal needs (WSL).
echo This can take a few minutes. Please leave this window open.
echo.
set "W=%SystemRoot%\System32\wsl.exe"
if exist "%SystemRoot%\Sysnative\wsl.exe" set "W=%SystemRoot%\Sysnative\wsl.exe"
set "DISM=%SystemRoot%\System32\dism.exe"
if exist "%SystemRoot%\Sysnative\dism.exe" set "DISM=%SystemRoot%\Sysnative\dism.exe"
"%W%" --install --no-distribution
if not errorlevel 1 exit /b 0
"%DISM%" /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart
"%DISM%" /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart
if errorlevel 1 if not errorlevel 3010 exit /b 1
"%W%" --update
exit /b 0
