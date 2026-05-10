@echo off
ssh -N -L 38401:127.0.0.1:38401 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null root@localhost -p 6262
