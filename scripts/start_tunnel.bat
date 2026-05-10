@echo off
REM start_tunnel.bat - Create SSH tunnel for browser control
REM
REM Usage: start_tunnel.bat [user@host] [ssh_port] [bridge_port]
REM Defaults: root@localhost 22 38401
REM
REM Example: start_tunnel.bat user@myserver 22 38401

set SSH_TARGET=%1
if "%SSH_TARGET%"=="" set SSH_TARGET=root@localhost

set SSH_PORT=%2
if "%SSH_PORT%"=="" set SSH_PORT=22

set BRIDGE_PORT=%3
if "%BRIDGE_PORT%"=="" set BRIDGE_PORT=38401

echo Starting SSH tunnel...
echo   Local localhost:%BRIDGE_PORT% -^> %SSH_TARGET%:%SSH_PORT% -^> remote localhost:%BRIDGE_PORT%

ssh -N -L %BRIDGE_PORT%:127.0.0.1:%BRIDGE_PORT% -p %SSH_PORT% %SSH_TARGET%
